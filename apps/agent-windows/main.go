//go:build windows

// Agent SIGP pour Windows : reconnaît la machine par son numéro de série, la compte pendant les
// inventaires et fait remonter ses pannes (disque, batterie, surchauffe, plantages) à SIGP.
//
// Utilisation (invite de commandes ouverte en administrateur) :
//
//	Installer-Agent-SIGP.exe         (assistant d'installation : icône « Agent SIGP »)
//	sigp-agent.exe installer --serveur https://sigp-web.onrender.com --jeton sigpi_…
//	sigp-agent.exe releve            (lancé toutes les 5 minutes par Windows, tâche « SIGP\Agent SIGP » :
//	                                  relevé une fois par heure, ou aussitôt qu'un inventaire l'attend)
//	sigp-agent.exe etat
//	sigp-agent.exe desinstaller
package main

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"math/rand"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"
	"unicode/utf16"
)

// version est fixée à la compilation (-ldflags "-X main.version=…").
var version = "dev"

var (
	dossierProgramme = filepath.Join(os.Getenv("ProgramFiles"), "SIGP", "Agent")
	dossierDonnees   = filepath.Join(os.Getenv("ProgramData"), "SIGP", "Agent")
	fichierConfig    = filepath.Join(dossierDonnees, "config.json")
	fichierJournal   = filepath.Join(dossierDonnees, "agent.log")
)

const nomTache = `SIGP\Agent SIGP`

// modeEssai (variable SIGP_AGENT_ESSAI=1) : données dans le dossier temporaire, ni copie dans
// Program Files, ni tâche planifiée. Sert aux vérifications sans droits d'administrateur.
var modeEssai = os.Getenv("SIGP_AGENT_ESSAI") == "1"

func init() {
	if modeEssai {
		dossierDonnees = filepath.Join(os.TempDir(), "sigp-agent-essai")
		fichierConfig = filepath.Join(dossierDonnees, "config.json")
		fichierJournal = filepath.Join(dossierDonnees, "agent.log")
	}
}

type configuration struct {
	Serveur      string `json:"serveur"`
	CleChiffree  string `json:"cleChiffree"`
	InscritLe    string `json:"inscritLe"`
	DernierEnvoi string `json:"dernierEnvoi,omitempty"`
	DernierEtat  string `json:"dernierEtat,omitempty"`
	// DernierInventaire : date du dernier inventaire complet envoyé (à la demande de SIGP).
	DernierInventaire string `json:"dernierInventaire,omitempty"`
	DerniereErreur    string `json:"derniereErreur,omitempty"`
}

func main() {
	if len(os.Args) < 2 {
		// Lancé par l'icône « Agent SIGP » (ou d'un double-clic) : la fenêtre d'état.
		if err := commandeFenetre(); err != nil {
			fmt.Fprintln(os.Stderr, "Erreur :", err)
			os.Exit(1)
		}
		return
	}
	var err error
	switch os.Args[1] {
	case "fenetre":
		err = commandeFenetre()
	case "aide", "--help", "-h", "/?":
		aide()
	case "installer":
		err = commandeInstaller(os.Args[2:])
	case "releve":
		err = commandeReleve(os.Args[2:])
	case "etat":
		err = commandeEtat()
	case "apercu":
		err = commandeApercu()
	case "desinstaller":
		err = commandeDesinstaller()
	case "securiser":
		// Lancé par l'assistant lors d'une mise à jour : remet les dossiers de l'agent en ordre.
		// La tâche planifiée est recréée : une mise à jour passe l'agent au rythme de 5 minutes.
		if !modeEssai {
			if err = securiserDossiers(); err == nil {
				err = creerTache()
			}
		}
	case "version":
		fmt.Println("Agent SIGP", version)
	default:
		aide()
		os.Exit(2)
	}
	if err != nil {
		journaliser("ERREUR " + err.Error())
		fmt.Fprintln(os.Stderr, "Erreur :", err)
		rapport = append(rapport, err.Error())
		ecrireRapport()
		os.Exit(1)
	}
	ecrireRapport()
}

// Pour l'assistant d'installation : les messages de l'inscription, écrits en UTF-16 (ce qu'il
// sait lire, accents compris) dans le fichier donné par --rapport.
var (
	fichierRapport string
	rapport        []string
)

func dire(ligne string) {
	fmt.Println(ligne)
	rapport = append(rapport, ligne)
}

func ecrireRapport() {
	if fichierRapport == "" {
		return
	}
	unites := utf16.Encode([]rune(strings.Join(rapport, "\r\n")))
	octets := make([]byte, 0, 2*len(unites))
	for _, u := range unites {
		octets = append(octets, byte(u), byte(u>>8))
	}
	_ = os.WriteFile(fichierRapport, octets, 0o600)
}

func aide() {
	fmt.Println(`Agent SIGP ` + version + `

  Agent SIGP.exe (ou sigp-agent.exe sans rien)                    ouvre la fenêtre de l'agent
  sigp-agent.exe installer --serveur https://… --jeton sigpi_…   installe et inscrit cette machine
  sigp-agent.exe releve [--maintenant] [--inventaire]             envoie l'état (et l'inventaire si SIGP le demande)
  sigp-agent.exe etat                                             affiche l'état de l'agent
  sigp-agent.exe apercu                                           montre ce qui serait envoyé, sans l'envoyer
  sigp-agent.exe desinstaller                                     retire l'agent de cette machine

L'agent relève la machine (état, matériel, logiciels) : jamais de fichiers, de navigation, d'écran ni de clavier.`)
}

func commandeInstaller(args []string) error {
	options := flag.NewFlagSet("installer", flag.ContinueOnError)
	serveur := options.String("serveur", "", "adresse de SIGP (https://…)")
	jeton := options.String("jeton", "", "jeton d'installation donné par SIGP (sigpi_…)")
	options.StringVar(&fichierRapport, "rapport", "", "fichier où écrire le résultat (assistant d'installation)")
	if err := options.Parse(args); err != nil {
		return err
	}
	adresse, err := verifierServeur(*serveur)
	if err != nil {
		return err
	}
	if *jeton == "" {
		// L'assistant d'installation passe le jeton par l'environnement : il n'apparaît pas dans
		// la liste des programmes en cours, visible des autres utilisateurs de la machine.
		*jeton = os.Getenv("SIGP_JETON_INSTALLATION")
	}
	if !strings.HasPrefix(strings.TrimSpace(*jeton), "sigpi_") {
		return errors.New("jeton d'installation manquant ou invalide (il commence par « sigpi_ »)")
	}
	if modeEssai {
		if err := os.MkdirAll(dossierDonnees, 0o700); err != nil {
			return err
		}
	} else if err := installerFichiers(); err != nil {
		return err
	}
	dire("Lecture de l'identité de la machine…")
	r, err := collecter()
	if err != nil {
		return err
	}
	var reponse struct {
		Cle               string `json:"cle"`
		BienReconnu       bool   `json:"bienReconnu"`
		IntervalleMinutes int    `json:"intervalleMinutes"`
	}
	corps := map[string]any{"jeton": strings.TrimSpace(*jeton), "identite": r.Identite, "versionAgent": version}
	if err := envoyer(adresse+"/api/v1/agent-sigp/inscription", "", corps, &reponse); err != nil {
		return err
	}
	chiffree, err := chiffrer([]byte(reponse.Cle))
	if err != nil {
		return err
	}
	c := configuration{Serveur: adresse, CleChiffree: base64.StdEncoding.EncodeToString(chiffree), InscritLe: time.Now().Format(time.RFC3339)}
	if err := enregistrerConfig(&c); err != nil {
		return err
	}
	if !modeEssai {
		if err := creerTache(); err != nil {
			return err
		}
	}
	journaliser("Machine inscrite auprès de " + adresse)
	dire(fmt.Sprintf("Ordinateur « %v » relié à SIGP.", r.Identite["nomMachine"]))
	if reponse.BienReconnu {
		dire("SIGP l'a reconnu par son numéro de série et l'a rattaché à sa fiche.")
	} else {
		dire("Aucun bien de SIGP n'a ce numéro de série. Dans SIGP (page « Agent SIGP »), décidez de l'ajouter aux biens, de le relier à un bien existant ou de ne pas l'ajouter.")
	}
	if err := envoyerReleve(&c, r); err != nil {
		dire("Premier relevé non envoyé : " + err.Error())
	} else {
		dire("Premier relevé envoyé. L'agent enverra ensuite l'état de l'ordinateur chaque heure, et le signalera aussitôt pendant un inventaire.")
	}
	return nil
}

func commandeReleve(args []string) error {
	options := flag.NewFlagSet("releve", flag.ContinueOnError)
	maintenant := options.Bool("maintenant", false, "envoyer sans attendre")
	forcerInventaire := options.Bool("inventaire", false, "joindre l'inventaire complet")
	if err := options.Parse(args); err != nil {
		return err
	}
	c, err := lireConfig()
	if err != nil {
		return err
	}
	if !*maintenant && !*forcerInventaire {
		// Lancé par Windows toutes les 5 minutes : un signal léger demande d'abord à SIGP s'il faut
		// relever la machine (une fois par heure, ou aussitôt qu'un inventaire lancé l'attend).
		// Les envois d'un parc entier sont étalés sur 30 secondes.
		time.Sleep(time.Duration(rand.Intn(30)) * time.Second)
		if !releveAttendu(c) {
			return nil
		}
	}
	r, err := collecter()
	if err != nil {
		c.DerniereErreur = err.Error()
		_ = enregistrerConfig(c)
		return err
	}
	if *forcerInventaire {
		if r.Inventaire, err = collecterInventaire(); err != nil {
			return err
		}
		r.InventaireForce = true
	}
	return envoyerReleve(c, r)
}

// cleMachine rend la clé propre à la machine, gardée chiffrée sur le disque.
func cleMachine(c *configuration) (string, error) {
	chiffree, err := base64.StdEncoding.DecodeString(c.CleChiffree)
	if err != nil {
		return "", err
	}
	cle, err := dechiffrer(chiffree)
	if err != nil {
		return "", err
	}
	return string(cle), nil
}

// releveAttendu pose la question à SIGP. S'il ne répond pas (réseau coupé, SIGP plus ancien qui ne
// connaît pas ce signal), l'agent garde l'ancien rythme : un relevé par heure.
func releveAttendu(c *configuration) bool {
	cle, err := cleMachine(c)
	if err == nil {
		var reponse struct {
			ReleveAttendu bool `json:"releveAttendu"`
		}
		if err = envoyer(c.Serveur+"/api/v1/agent-sigp/battement", cle, struct{}{}, &reponse); err == nil {
			return reponse.ReleveAttendu
		}
	}
	dernier, errDate := time.Parse(time.RFC3339, c.DernierEnvoi)
	return errDate != nil || time.Since(dernier) >= 55*time.Minute
}

func envoyerReleve(c *configuration, r *Releve) error {
	cle, err := cleMachine(c)
	if err != nil {
		return err
	}
	var reponse struct {
		Etat              string `json:"etat"`
		InventaireAttendu bool   `json:"inventaireAttendu"`
	}
	err = envoyer(c.Serveur+"/api/v1/agent-sigp/releves", cle, r, &reponse)
	if err != nil {
		c.DerniereErreur = time.Now().Format(time.RFC3339) + " " + err.Error()
	} else {
		c.DernierEnvoi = time.Now().Format(time.RFC3339)
		c.DernierEtat = reponse.Etat
		c.DerniereErreur = ""
		if r.Inventaire != nil {
			c.DernierInventaire = c.DernierEnvoi
			journaliser("Relevé et inventaire complet envoyés, état " + reponse.Etat)
		} else {
			journaliser("Relevé envoyé, état " + reponse.Etat)
		}
	}
	_ = enregistrerConfig(c)
	if err == nil && reponse.InventaireAttendu && r.Inventaire == nil {
		// L'inventaire complet n'est fait que sur demande : installation, bouton
		// « Relever l'inventaire » dans SIGP ou inventaire lancé. Il part aussitôt.
		inventaire, errInv := collecterInventaire()
		if errInv != nil {
			journaliser("ERREUR " + errInv.Error())
			return nil
		}
		r.Inventaire = inventaire
		return envoyerReleve(c, r)
	}
	return err
}

// commandeApercu affiche le relevé tel qu'il serait envoyé : le service informatique vérifie
// lui-même qu'aucune donnée personnelle ne part.
func commandeApercu() error {
	r, err := collecter()
	if err != nil {
		return err
	}
	if r.Inventaire, err = collecterInventaire(); err != nil {
		return err
	}
	contenu, err := json.MarshalIndent(r, "", "  ")
	if err != nil {
		return err
	}
	fmt.Println(string(contenu))
	return nil
}

func commandeEtat() error {
	c, err := lireConfig()
	if err != nil {
		return err
	}
	fmt.Println("Agent SIGP", version)
	fmt.Println("Serveur          :", c.Serveur)
	fmt.Println("Inscrite le      :", c.InscritLe)
	fmt.Println("Dernier envoi    :", valeurOu(c.DernierEnvoi, "aucun"))
	fmt.Println("Dernier inventaire complet :", valeurOu(c.DernierInventaire, "aucun"))
	fmt.Println("État de la machine :", valeurOu(c.DernierEtat, "inconnu"))
	if c.DerniereErreur != "" {
		fmt.Println("Dernière erreur  :", c.DerniereErreur)
	}
	return nil
}

func valeurOu(v, defaut string) string {
	if v == "" {
		return defaut
	}
	return v
}

// verifierServeur exige HTTPS (sauf pour un SIGP local d'essai).
func verifierServeur(texte string) (string, error) {
	u, err := url.Parse(strings.TrimRight(strings.TrimSpace(texte), "/"))
	if err != nil || u.Host == "" {
		return "", errors.New("adresse du serveur manquante ou invalide (--serveur https://…)")
	}
	local := u.Hostname() == "localhost" || u.Hostname() == "127.0.0.1"
	if u.Scheme != "https" && !(u.Scheme == "http" && local) {
		return "", errors.New("l'adresse du serveur doit commencer par https://")
	}
	return u.Scheme + "://" + u.Host, nil
}

var client = &http.Client{Timeout: 60 * time.Second}

// envoyer poste du JSON et lit la réponse ; les messages d'erreur de SIGP sont rendus tels quels.
func envoyer(adresse, cle string, corps any, reponse any) error {
	donnees, err := json.Marshal(corps)
	if err != nil {
		return err
	}
	requete, err := http.NewRequest(http.MethodPost, adresse, bytes.NewReader(donnees))
	if err != nil {
		return err
	}
	requete.Header.Set("Content-Type", "application/json")
	requete.Header.Set("User-Agent", "AgentSIGP/"+version)
	if cle != "" {
		requete.Header.Set("Authorization", "Bearer "+cle)
	}
	resultat, err := client.Do(requete)
	if err != nil {
		return fmt.Errorf("SIGP injoignable : %v", err)
	}
	defer resultat.Body.Close()
	contenu, _ := io.ReadAll(io.LimitReader(resultat.Body, 1<<20))
	if resultat.StatusCode >= 300 {
		var probleme struct {
			Detail string `json:"detail"`
		}
		if json.Unmarshal(contenu, &probleme) == nil && probleme.Detail != "" {
			return errors.New(probleme.Detail)
		}
		return fmt.Errorf("SIGP a refusé (%d)", resultat.StatusCode)
	}
	if reponse != nil && len(contenu) > 0 {
		return json.Unmarshal(contenu, reponse)
	}
	return nil
}

func lireConfig() (*configuration, error) {
	contenu, err := os.ReadFile(fichierConfig)
	if err != nil {
		return nil, errors.New("agent non installé sur cette machine (lancez « Installer-Agent-SIGP.exe »)")
	}
	var c configuration
	if err := json.Unmarshal(contenu, &c); err != nil {
		return nil, err
	}
	return &c, nil
}

func enregistrerConfig(c *configuration) error {
	contenu, err := json.MarshalIndent(c, "", "  ")
	if err != nil {
		return err
	}
	if err := os.WriteFile(fichierConfig, contenu, 0o600); err != nil {
		return err
	}
	ecrireStatut(c)
	return nil
}

// journaliser garde une trace courte (1 Mo au plus) de ce que fait l'agent.
func journaliser(ligne string) {
	if info, err := os.Stat(fichierJournal); err == nil && info.Size() > 1<<20 {
		_ = os.Rename(fichierJournal, fichierJournal+".1")
	}
	f, err := os.OpenFile(fichierJournal, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600)
	if err != nil {
		return
	}
	defer f.Close()
	fmt.Fprintf(f, "%s %s\n", time.Now().Format(time.RFC3339), ligne)
}
