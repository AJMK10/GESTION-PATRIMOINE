//go:build windows

package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

func TestComposantsChargesDepuisLeDossierSysteme(t *testing.T) {
	if !strings.EqualFold(filepath.Base(dossierSysteme), "System32") {
		t.Fatalf("dossier système inattendu : %s", dossierSysteme)
	}
	for _, dll := range []*struct{ nom string }{{user32.Name}, {gdi32.Name}, {shell32.Name}, {crypt32.Name}, {advapi32.Name}} {
		if !filepath.IsAbs(dll.nom) || !strings.HasPrefix(strings.ToLower(dll.nom), strings.ToLower(dossierSysteme)) {
			t.Errorf("composant chargé hors du dossier système : %s", dll.nom)
		}
	}
	if err := crypt32.Load(); err != nil {
		t.Fatalf("crypt32 introuvable par son chemin complet : %v", err)
	}
	if _, err := os.Stat(cheminPowershell()); err != nil {
		t.Fatalf("PowerShell introuvable : %v", err)
	}
}

func TestDossierCreeParUnUtilisateurPasDeConfiance(t *testing.T) {
	dossier := t.TempDir()
	if dossierDeConfiance(dossier) {
		t.Fatal("un dossier créé par l'utilisateur ne doit pas être de confiance")
	}
	if sid, err := proprietaire(dossier); err != nil || !strings.HasPrefix(sid, "S-1-5-21-") {
		t.Fatalf("propriétaire attendu : le compte de l'utilisateur, obtenu %q (%v)", sid, err)
	}
}

func TestDossierDeWindowsDeConfiance(t *testing.T) {
	// C:\ProgramData appartient au compte système.
	if !dossierDeConfiance(os.Getenv("ProgramData")) {
		t.Fatal("C:\\ProgramData doit être de confiance")
	}
}

func TestJonctionRefusee(t *testing.T) {
	racine := t.TempDir()
	cible := filepath.Join(racine, "cible")
	lien := filepath.Join(racine, "lien")
	if err := os.Mkdir(cible, 0o755); err != nil {
		t.Fatal(err)
	}
	if sortie, err := exec.Command(filepath.Join(dossierSysteme, "cmd.exe"), "/C", "mklink", "/J", lien, cible).CombinedOutput(); err != nil {
		t.Skipf("jonction impossible ici : %v %s", err, sortie)
	}
	info, err := os.Lstat(lien)
	if err != nil || !estLien(info) {
		t.Fatalf("la jonction doit être vue comme un lien (%v)", err)
	}
	if err := retirerLien(lien); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(cible); err != nil {
		t.Fatal("retirer le lien ne doit jamais effacer sa cible")
	}
	if _, err := os.Lstat(lien); !os.IsNotExist(err) {
		t.Fatal("le lien aurait dû être retiré")
	}
}

func TestFichierAvecSecondNomRefuse(t *testing.T) {
	racine := t.TempDir()
	fichier := filepath.Join(racine, "config.json")
	if err := os.WriteFile(fichier, []byte("{}"), 0o600); err != nil {
		t.Fatal(err)
	}
	if !fichierSain(fichier) {
		t.Fatal("un fichier ordinaire doit être sain")
	}
	if err := os.Link(fichier, filepath.Join(racine, "autre-nom")); err != nil {
		t.Skipf("lien dur impossible ici : %v", err)
	}
	if fichierSain(fichier) {
		t.Fatal("un fichier qui a un second nom (lien dur) ne doit pas être gardé")
	}
}
