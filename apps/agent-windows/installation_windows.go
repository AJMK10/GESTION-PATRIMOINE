//go:build windows

package main

import (
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
)

// installerFichiers copie l'agent dans Program Files et prépare son dossier de données, fermé à
// tous sauf au système et aux administrateurs.
func installerFichiers() error {
	if err := os.MkdirAll(dossierProgramme, 0o755); err != nil {
		return errors.New("installation refusée : lancez-la en administrateur")
	}
	if err := securiserDossiers(); err != nil {
		return err
	}
	source, err := os.Executable()
	if err != nil {
		return err
	}
	cible := filepath.Join(dossierProgramme, "sigp-agent.exe")
	if !strings.EqualFold(filepath.Clean(source), filepath.Clean(cible)) {
		if err := copier(source, cible); err != nil {
			return fmt.Errorf("copie de l'agent impossible : %v", err)
		}
	}
	return nil
}

// proteger retire l'héritage des droits et n'ouvre le dossier qu'au système et aux administrateurs
// (identifiants de sécurité universels, valables quelle que soit la langue de Windows).
func proteger(dossier string) error {
	return icacls(dossier, "/inheritance:r",
		"/grant:r", "*"+sidSysteme+":(OI)(CI)F", "/grant:r", "*"+sidAdministrateurs+":(OI)(CI)F")
}

func copier(source, cible string) error {
	entree, err := os.Open(source)
	if err != nil {
		return err
	}
	defer entree.Close()
	temporaire := cible + ".nouveau"
	sortie, err := os.Create(temporaire)
	if err != nil {
		return err
	}
	if _, err := io.Copy(sortie, entree); err != nil {
		sortie.Close()
		return err
	}
	if err := sortie.Close(); err != nil {
		return err
	}
	return os.Rename(temporaire, cible)
}

// creerTache demande à Windows de lancer l'agent toutes les 5 minutes, sous le compte système.
// Il ne fait alors qu'un signal léger ; le relevé complet part une fois par heure, ou aussitôt
// qu'un inventaire lancé attend la machine.
func creerTache() error {
	programme := filepath.Join(dossierProgramme, "sigp-agent.exe")
	sortie, err := commandeSysteme("schtasks.exe", "/Create", "/F", "/TN", nomTache,
		"/TR", fmt.Sprintf(`"%s" releve`, programme),
		"/SC", "MINUTE", "/MO", "5", "/RU", "SYSTEM", "/RL", "HIGHEST").CombinedOutput()
	if err != nil {
		return fmt.Errorf("tâche planifiée non créée : %v %s", err, strings.TrimSpace(string(sortie)))
	}
	return nil
}

func commandeDesinstaller() error {
	if modeEssai {
		return os.RemoveAll(dossierDonnees)
	}
	_ = commandeSysteme("schtasks.exe", "/Delete", "/F", "/TN", nomTache).Run()
	_ = os.RemoveAll(dossierStatut)
	if err := os.RemoveAll(dossierDonnees); err != nil {
		return fmt.Errorf("suppression des données impossible (lancez en administrateur) : %v", err)
	}
	programme := filepath.Join(dossierProgramme, "sigp-agent.exe")
	if err := os.Remove(programme); err != nil && !errors.Is(err, os.ErrNotExist) {
		// Le programme en cours d'exécution ne peut pas s'effacer lui-même : Windows le fera ensuite.
		_ = commandeSysteme("cmd.exe", "/C", "ping -n 3 127.0.0.1 >NUL & del /F /Q \""+programme+"\" & rmdir \""+dossierProgramme+"\"").Start()
	}
	_ = os.Remove(dossierRacineDonnees) // seulement s'il est vide
	fmt.Println("Agent SIGP retiré de cette machine. Pensez à la retirer aussi dans SIGP (page « Agent SIGP »).")
	return nil
}
