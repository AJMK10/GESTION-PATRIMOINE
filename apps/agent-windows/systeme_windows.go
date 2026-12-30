//go:build windows

package main

// Sécurité Windows : l'agent tourne sous le compte système. Il ne charge donc aucun composant
// (DLL) ni aucun programme (PowerShell, icacls, schtasks) par son seul nom, ce qui laisserait
// Windows le chercher dans des dossiers où un simple utilisateur peut écrire : il les prend
// toujours dans le dossier système de Windows (C:\Windows\System32).

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"unsafe"
)

var (
	// kernel32 fait partie des « KnownDLLs » : Windows la charge toujours depuis son dossier.
	kernel32             = syscall.NewLazyDLL("kernel32.dll")
	pGetSystemDirectoryW = kernel32.NewProc("GetSystemDirectoryW")
	procLocalFree        = kernel32.NewProc("LocalFree")
	dossierSysteme       = lireDossierSysteme()

	advapi32                   = dllSysteme("advapi32.dll")
	pGetNamedSecurityInfoW     = advapi32.NewProc("GetNamedSecurityInfoW")
	pConvertSidToStringSidW    = advapi32.NewProc("ConvertSidToStringSidW")
	sidSysteme                 = "S-1-5-18"
	sidAdministrateurs         = "S-1-5-32-544"
	sidUtilisateurs            = "S-1-5-32-545"
	seFileObject               = uintptr(1)
	ownerSecurityInformation   = uintptr(1)
	erreurDossierSystemeVide   = errors.New("dossier système de Windows introuvable")
	dossierRacineDonnees       = filepath.Dir(dossierDonnees)
	proprietairesDeConfiance   = map[string]bool{sidSysteme: true, sidAdministrateurs: true}
	programmePowershellRelatif = filepath.Join("WindowsPowerShell", "v1.0", "powershell.exe")
)

func lireDossierSysteme() string {
	tampon := make([]uint16, 300)
	n, _, _ := pGetSystemDirectoryW.Call(uintptr(unsafe.Pointer(&tampon[0])), uintptr(len(tampon)))
	if n == 0 || int(n) >= len(tampon) {
		return filepath.Join(os.Getenv("SystemRoot"), "System32")
	}
	return syscall.UTF16ToString(tampon[:n])
}

// dllSysteme charge un composant de Windows par son chemin complet dans le dossier système.
func dllSysteme(nom string) *syscall.LazyDLL {
	return syscall.NewLazyDLL(filepath.Join(dossierSysteme, nom))
}

// commandeSysteme prépare un programme de Windows désigné par son chemin complet.
func commandeSysteme(nom string, arguments ...string) *exec.Cmd {
	return exec.Command(filepath.Join(dossierSysteme, nom), arguments...)
}

func cheminPowershell() string { return filepath.Join(dossierSysteme, programmePowershellRelatif) }

// proprietaire rend le propriétaire (SID) d'un fichier ou d'un dossier.
func proprietaire(chemin string) (string, error) {
	var sid, descripteur uintptr
	r, _, _ := pGetNamedSecurityInfoW.Call(uintptr(unsafe.Pointer(u16(chemin))), seFileObject,
		ownerSecurityInformation, uintptr(unsafe.Pointer(&sid)), 0, 0, 0, uintptr(unsafe.Pointer(&descripteur)))
	if r != 0 {
		return "", fmt.Errorf("propriétaire de %s illisible (%d)", chemin, r)
	}
	defer procLocalFree.Call(descripteur)
	var texte *uint16
	if ok, _, err := pConvertSidToStringSidW.Call(sid, uintptr(unsafe.Pointer(&texte))); ok == 0 {
		return "", err
	}
	defer procLocalFree.Call(uintptr(unsafe.Pointer(texte)))
	longueur := 0
	for p := unsafe.Pointer(texte); *(*uint16)(p) != 0; p = unsafe.Add(p, 2) {
		longueur++
	}
	return syscall.UTF16ToString(unsafe.Slice(texte, longueur)), nil
}

// estLien : lien symbolique ou jonction posés à la place d'un vrai dossier ou fichier.
func estLien(info os.FileInfo) bool { return info.Mode()&(os.ModeSymlink|os.ModeIrregular) != 0 }

// dossierDeConfiance : un vrai dossier (pas un lien vers ailleurs) dont le propriétaire est le
// système ou les administrateurs. securiserDossiers donne ce propriétaire aux dossiers de l'agent ;
// un dossier créé par un simple utilisateur garde son créateur et n'est donc pas de confiance.
func dossierDeConfiance(chemin string) bool {
	info, err := os.Lstat(chemin)
	if err != nil || !info.IsDir() || estLien(info) {
		return false
	}
	sid, err := proprietaire(chemin)
	return err == nil && proprietairesDeConfiance[sid]
}

func icacls(arguments ...string) error {
	sortie, err := commandeSysteme("icacls.exe", arguments...).CombinedOutput()
	if err != nil {
		return fmt.Errorf("droits du dossier non posés : %v %s", err, strings.TrimSpace(string(sortie)))
	}
	return nil
}

// retirerLien supprime un lien posé à la place d'un dossier (le lien seul, jamais sa cible).
func retirerLien(chemin string) error {
	if info, err := os.Lstat(chemin); err == nil && estLien(info) {
		return os.Remove(chemin)
	}
	return nil
}

// fichierSain : un fichier ordinaire, sans second nom (lien « dur ») vers un autre fichier.
func fichierSain(chemin string) bool {
	info, err := os.Lstat(chemin)
	if err != nil || !info.Mode().IsRegular() {
		return false
	}
	f, err := os.Open(chemin)
	if err != nil {
		return false
	}
	defer f.Close()
	var d syscall.ByHandleFileInformation
	if err := syscall.GetFileInformationByHandle(syscall.Handle(f.Fd()), &d); err != nil {
		return false
	}
	return d.NumberOfLinks == 1
}

// nettoyerDossierAgent ne garde que les fichiers de l'agent, s'ils sont sains.
func nettoyerDossierAgent() error {
	entrees, err := os.ReadDir(dossierDonnees)
	if err != nil {
		return err
	}
	gardes := map[string]bool{"config.json": true, "agent.log": true, "agent.log.1": true}
	for _, e := range entrees {
		chemin := filepath.Join(dossierDonnees, e.Name())
		if gardes[e.Name()] && fichierSain(chemin) {
			continue
		}
		if info, err := os.Lstat(chemin); err == nil && estLien(info) {
			if err := os.Remove(chemin); err != nil {
				return err
			}
			continue
		}
		if err := os.RemoveAll(chemin); err != nil {
			return err
		}
	}
	return nil
}

// securiserDossiers pose les dossiers de l'agent avec des droits stricts. Lancé en administrateur
// à l'installation et à chaque mise à jour :
//
//	C:\ProgramData\SIGP          système et administrateurs : tout ; utilisateurs : lecture
//	C:\ProgramData\SIGP\Agent    système et administrateurs seulement (clé chiffrée, journal)
//	C:\ProgramData\SIGP\Statut   hérite : les utilisateurs lisent l'état affiché par la fenêtre
//
// Par défaut, C:\ProgramData laisse les utilisateurs créer des dossiers et des fichiers : sans ce
// verrou, l'un d'eux pourrait préparer un piège (lien vers un fichier de Windows) là où le compte
// système vient écrire. Tout l'arbre est donc repris (propriétaire : administrateurs), ses droits
// remis à zéro, et ce qui n'est pas un fichier attendu de l'agent est retiré.
func securiserDossiers() error {
	if dossierSysteme == "" {
		return erreurDossierSystemeVide
	}
	if err := retirerLien(dossierRacineDonnees); err != nil {
		return err
	}
	if err := os.MkdirAll(dossierRacineDonnees, 0o755); err != nil {
		return errors.New("installation refusée : lancez-la en administrateur")
	}
	admins := "*" + sidAdministrateurs
	if err := icacls(dossierRacineDonnees, "/setowner", admins, "/T", "/C", "/Q"); err != nil {
		return err
	}
	if err := icacls(dossierRacineDonnees, "/reset", "/T", "/C", "/Q"); err != nil {
		return err
	}
	if err := icacls(dossierRacineDonnees, "/inheritance:r",
		"/grant:r", "*"+sidSysteme+":(OI)(CI)F",
		"/grant:r", admins+":(OI)(CI)F",
		"/grant:r", "*"+sidUtilisateurs+":(OI)(CI)RX"); err != nil {
		return err
	}
	for _, sous := range []string{dossierDonnees, dossierStatut} {
		if err := retirerLien(sous); err != nil {
			return err
		}
	}
	// Le résumé d'état est refait à chaque envoi : on repart d'un dossier vide.
	if err := os.RemoveAll(dossierStatut); err != nil {
		return err
	}
	if err := os.MkdirAll(dossierDonnees, 0o700); err != nil {
		return err
	}
	if err := proteger(dossierDonnees); err != nil {
		return err
	}
	if err := nettoyerDossierAgent(); err != nil {
		return err
	}
	if err := os.MkdirAll(dossierStatut, 0o755); err != nil {
		return err
	}
	if err := icacls(dossierRacineDonnees, "/setowner", admins, "/T", "/C", "/Q"); err != nil {
		return err
	}
	for _, d := range []string{dossierRacineDonnees, dossierDonnees, dossierStatut} {
		if !dossierDeConfiance(d) {
			return fmt.Errorf("le dossier %s n'a pas pu être sécurisé", d)
		}
	}
	return nil
}
