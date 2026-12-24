//go:build windows

package main

import (
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
)

// installerFichiers copie l'agent dans Program Files et prépare son dossier de données, fermé à
// tous sauf au système et aux administrateurs.
func installerFichiers() error {
	if err := os.MkdirAll(dossierProgramme, 0o755); err != nil {
		return errors.New("installation refusée : ouvrez l'invite de commandes « en tant qu'administrateur »")
	}
	if err := os.MkdirAll(dossierDonnees, 0o700); err != nil {
		return err
	}
	if err := proteger(dossierDonnees); err != nil {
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
	sortie, err := exec.Command("icacls", dossier, "/inheritance:r",
		"/grant:r", "*S-1-5-18:(OI)(CI)F", "/grant:r", "*S-1-5-32-544:(OI)(CI)F").CombinedOutput()
	if err != nil {
		return fmt.Errorf("protection du dossier impossible : %v %s", err, strings.TrimSpace(string(sortie)))
	}
	return nil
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

// creerTache demande à Windows de lancer le relevé chaque heure, sous le compte système.
func creerTache() error {
	programme := filepath.Join(dossierProgramme, "sigp-agent.exe")
	sortie, err := exec.Command("schtasks", "/Create", "/F", "/TN", nomTache,
		"/TR", fmt.Sprintf(`"%s" releve`, programme),
		"/SC", "HOURLY", "/RU", "SYSTEM", "/RL", "HIGHEST").CombinedOutput()
	if err != nil {
		return fmt.Errorf("tâche planifiée non créée : %v %s", err, strings.TrimSpace(string(sortie)))
	}
	return nil
}

func commandeDesinstaller() error {
	if modeEssai {
		return os.RemoveAll(dossierDonnees)
	}
	_ = exec.Command("schtasks", "/Delete", "/F", "/TN", nomTache).Run()
	if err := os.RemoveAll(dossierDonnees); err != nil {
		return fmt.Errorf("suppression des données impossible (lancez en administrateur) : %v", err)
	}
	programme := filepath.Join(dossierProgramme, "sigp-agent.exe")
	if err := os.Remove(programme); err != nil && !errors.Is(err, os.ErrNotExist) {
		// Le programme en cours d'exécution ne peut pas s'effacer lui-même : Windows le fera ensuite.
		_ = exec.Command("cmd", "/C", "ping -n 3 127.0.0.1 >NUL & del /F /Q \""+programme+"\" & rmdir \""+dossierProgramme+"\"").Start()
	}
	fmt.Println("Agent SIGP retiré de cette machine. Pensez à la retirer aussi dans SIGP (page « Agent SIGP »).")
	return nil
}
