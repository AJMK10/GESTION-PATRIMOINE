//go:build windows

package main

import (
	"encoding/json"
	"os"
	"path/filepath"
)

// Le dossier de l'agent (clé chiffrée, journal) n'est ouvert qu'au système et aux administrateurs.
// La fenêtre « Agent SIGP », ouverte par n'importe quel utilisateur de la machine, lit donc un
// résumé sans aucun secret, rangé à part et lisible par tous.
var dossierStatut = filepath.Join(os.Getenv("ProgramData"), "SIGP", "Statut")

func init() {
	if modeEssai {
		dossierStatut = dossierDonnees
	}
}

// statutPublic : ce que la fenêtre affiche. Jamais la clé de la machine.
type statutPublic struct {
	Version           string `json:"version"`
	Serveur           string `json:"serveur"`
	InscritLe         string `json:"inscritLe"`
	DernierEnvoi      string `json:"dernierEnvoi,omitempty"`
	DernierInventaire string `json:"dernierInventaire,omitempty"`
	DernierEtat       string `json:"dernierEtat,omitempty"`
	DerniereErreur    string `json:"derniereErreur,omitempty"`
}

func fichierStatut() string { return filepath.Join(dossierStatut, "agent.json") }

// ecrireStatut recopie le résumé de la configuration ; un échec n'empêche jamais un relevé.
func ecrireStatut(c *configuration) {
	s := statutPublic{
		Version:           version,
		Serveur:           c.Serveur,
		InscritLe:         c.InscritLe,
		DernierEnvoi:      c.DernierEnvoi,
		DernierInventaire: c.DernierInventaire,
		DernierEtat:       c.DernierEtat,
		DerniereErreur:    c.DerniereErreur,
	}
	contenu, err := json.MarshalIndent(s, "", "  ")
	if err != nil {
		return
	}
	if modeEssai {
		if err := os.MkdirAll(dossierStatut, 0o755); err != nil {
			return
		}
	} else if !dossierDeConfiance(dossierRacineDonnees) || !dossierDeConfiance(dossierStatut) {
		// Dossier absent ou posé par un simple utilisateur : le compte système n'y écrit pas.
		// L'installation (ou sa mise à jour) le recrée avec les bons droits.
		return
	}
	temporaire := fichierStatut() + ".nouveau"
	if err := os.WriteFile(temporaire, contenu, 0o644); err != nil {
		return
	}
	_ = os.Rename(temporaire, fichierStatut())
}

func lireStatut() (*statutPublic, error) {
	contenu, err := os.ReadFile(fichierStatut())
	if err != nil {
		return nil, err
	}
	var s statutPublic
	if err := json.Unmarshal(contenu, &s); err != nil {
		return nil, err
	}
	return &s, nil
}
