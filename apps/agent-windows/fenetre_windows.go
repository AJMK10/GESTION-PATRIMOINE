//go:build windows

package main

// Fenêtre « Agent SIGP » : ouverte par l'icône du bureau ou du menu Démarrer. Elle montre l'état
// de l'agent et propose d'envoyer un relevé ou l'inventaire tout de suite. Écrite directement sur
// les fonctions de Windows (user32, gdi32, shell32) : aucun composant à installer en plus.

import (
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"time"
	"unsafe"
)

var (
	user32  = dllSysteme("user32.dll")
	gdi32   = dllSysteme("gdi32.dll")
	shell32 = dllSysteme("shell32.dll")

	pRegisterClassExW    = user32.NewProc("RegisterClassExW")
	pCreateWindowExW     = user32.NewProc("CreateWindowExW")
	pDefWindowProcW      = user32.NewProc("DefWindowProcW")
	pGetMessageW         = user32.NewProc("GetMessageW")
	pIsDialogMessageW    = user32.NewProc("IsDialogMessageW")
	pTranslateMessage    = user32.NewProc("TranslateMessage")
	pDispatchMessageW    = user32.NewProc("DispatchMessageW")
	pPostQuitMessage     = user32.NewProc("PostQuitMessage")
	pPostMessageW        = user32.NewProc("PostMessageW")
	pSendMessageW        = user32.NewProc("SendMessageW")
	pShowWindow          = user32.NewProc("ShowWindow")
	pUpdateWindow        = user32.NewProc("UpdateWindow")
	pDestroyWindow       = user32.NewProc("DestroyWindow")
	pSetWindowTextW      = user32.NewProc("SetWindowTextW")
	pEnableWindow        = user32.NewProc("EnableWindow")
	pLoadCursorW         = user32.NewProc("LoadCursorW")
	pLoadImageW          = user32.NewProc("LoadImageW")
	pGetSystemMetrics    = user32.NewProc("GetSystemMetrics")
	pAdjustWindowRect    = user32.NewProc("AdjustWindowRect")
	pBeginPaint          = user32.NewProc("BeginPaint")
	pEndPaint            = user32.NewProc("EndPaint")
	pDrawIconEx          = user32.NewProc("DrawIconEx")
	pGetDC               = user32.NewProc("GetDC")
	pReleaseDC           = user32.NewProc("ReleaseDC")
	pMessageBoxW         = user32.NewProc("MessageBoxW")
	pFindWindowW         = user32.NewProc("FindWindowW")
	pSetForegroundWindow = user32.NewProc("SetForegroundWindow")
	pFillRect            = user32.NewProc("FillRect")
	pInvalidateRect      = user32.NewProc("InvalidateRect")

	pCreateFontW      = gdi32.NewProc("CreateFontW")
	pCreateSolidBrush = gdi32.NewProc("CreateSolidBrush")
	pSetTextColor     = gdi32.NewProc("SetTextColor")
	pSetBkMode        = gdi32.NewProc("SetBkMode")
	pGetDeviceCaps    = gdi32.NewProc("GetDeviceCaps")
	pDeleteObject     = gdi32.NewProc("DeleteObject")

	pShellExecuteExW = shell32.NewProc("ShellExecuteExW")
	pShellExecuteW   = shell32.NewProc("ShellExecuteW")

	pGetModuleHandleW    = kernel32.NewProc("GetModuleHandleW")
	pWaitForSingleObject = kernel32.NewProc("WaitForSingleObject")
	pGetExitCodeProcess  = kernel32.NewProc("GetExitCodeProcess")
	pCloseHandle         = kernel32.NewProc("CloseHandle")
)

const (
	wmDestroy        = 0x0002
	wmPaint          = 0x000F
	wmClose          = 0x0010
	wmSetFont        = 0x0030
	wmSetIcon        = 0x0080
	wmCommand        = 0x0111
	wmCtlColorStatic = 0x0138
	wmApp            = 0x8000
	wmReleveTermine  = wmApp + 1

	wsOverlapped  = 0x00000000
	wsCaption     = 0x00C00000
	wsSysMenu     = 0x00080000
	wsMinimizeBox = 0x00020000
	wsChild       = 0x40000000
	wsVisible     = 0x10000000
	wsTabStop     = 0x00010000
	wsExControlP  = 0x00010000
	bsPushButton  = 0x00000000
	bsDefPush     = 0x00000001
	ssLeft        = 0x00000000
	ssNoPrefix    = 0x00000080
	ssEndEllipsis = 0x00004000

	idcArrow       = 32512
	imageIcon      = 1
	lrDefaultColor = 0
	swShow         = 5
	swHide         = 0
	swShowNormal   = 1
	smCxScreen     = 0
	smCyScreen     = 1
	smCxIcon       = 11
	smCxSmIcon     = 49
	logPixelsY     = 90
	transparent    = 1
	diNormal       = 0x0003

	mbOk          = 0x00000000
	mbIconInfo    = 0x00000040
	mbIconWarning = 0x00000030

	seeMaskNoCloseProcess = 0x00000040
	infinite              = 0xFFFFFFFF
	erreurAnnulee         = 1223 // l'utilisateur a refusé la demande d'autorisation de Windows

	idEnvoyer    = 101
	idInventaire = 102
	idOuvrir     = 103
	idFermer     = 104
)

const classeFenetre = "SIGP.Agent.Fenetre"

type wndClassEx struct {
	cbSize        uint32
	style         uint32
	lpfnWndProc   uintptr
	cbClsExtra    int32
	cbWndExtra    int32
	hInstance     uintptr
	hIcon         uintptr
	hCursor       uintptr
	hbrBackground uintptr
	lpszMenuName  *uint16
	lpszClassName *uint16
	hIconSm       uintptr
}

type point struct{ x, y int32 }

type msg struct {
	hwnd     uintptr
	message  uint32
	wParam   uintptr
	lParam   uintptr
	time     uint32
	pt       point
	lPrivate uint32
}

type rect struct{ left, top, right, bottom int32 }

type paintStruct struct {
	hdc         uintptr
	fErase      int32
	rcPaint     rect
	fRestore    int32
	fIncUpdate  int32
	rgbReserved [32]byte
}

type shellExecuteInfo struct {
	cbSize       uint32
	fMask        uint32
	hwnd         uintptr
	lpVerb       *uint16
	lpFile       *uint16
	lpParameters *uint16
	lpDirectory  *uint16
	nShow        int32
	hInstApp     uintptr
	lpIDList     uintptr
	lpClass      *uint16
	hkeyClass    uintptr
	dwHotKey     uint32
	hIcon        uintptr
	hProcess     uintptr
}

// fenetre : état partagé de l'unique fenêtre (tout se passe sur le fil de la boucle de messages).
var fenetre struct {
	hwnd, instance       uintptr
	echelle              float64
	icone                uintptr
	policeTitre, police  uintptr
	policeGras           uintptr
	fond                 uintptr
	sousTitre            uintptr
	etiquettes, valeurs  [6]uintptr
	message              uintptr
	boutons              map[int]uintptr
	statut               *statutPublic
	enCours              bool
	inventaireDemande    bool
	couleurMessageAlerte bool
}

func u16(s string) *uint16 {
	p, _ := syscall.UTF16PtrFromString(s)
	return p
}

func px(v int) int32 { return int32(float64(v)*fenetre.echelle + 0.5) }

func commandeFenetre() error {
	runtime.LockOSThread()
	if h, _, _ := pFindWindowW.Call(uintptr(unsafe.Pointer(u16(classeFenetre))), 0); h != 0 {
		// Déjà ouverte : on la ramène au premier plan.
		pShowWindow.Call(h, swShowNormal)
		pSetForegroundWindow.Call(h)
		return nil
	}
	fenetre.instance, _, _ = pGetModuleHandleW.Call(0)
	fenetre.boutons = map[int]uintptr{}
	ecran, _, _ := pGetDC.Call(0)
	dpi, _, _ := pGetDeviceCaps.Call(ecran, logPixelsY)
	pReleaseDC.Call(0, ecran)
	if dpi == 0 {
		dpi = 96
	}
	fenetre.echelle = float64(dpi) / 96

	grandeIcone, _, _ := pLoadImageW.Call(fenetre.instance, uintptr(unsafe.Pointer(u16("APP"))), imageIcon, 0, 0, lrDefaultColor)
	cx, _, _ := pGetSystemMetrics.Call(smCxSmIcon)
	petiteIcone, _, _ := pLoadImageW.Call(fenetre.instance, uintptr(unsafe.Pointer(u16("APP"))), imageIcon, cx, cx, lrDefaultColor)
	taille := uintptr(px(48))
	fenetre.icone, _, _ = pLoadImageW.Call(fenetre.instance, uintptr(unsafe.Pointer(u16("APP"))), imageIcon, taille, taille, lrDefaultColor)
	curseur, _, _ := pLoadCursorW.Call(0, idcArrow)
	fenetre.fond, _, _ = pCreateSolidBrush.Call(rgb(255, 255, 255))

	classe := wndClassEx{
		lpfnWndProc:   syscall.NewCallback(procedureFenetre),
		hInstance:     fenetre.instance,
		hIcon:         grandeIcone,
		hCursor:       curseur,
		hbrBackground: fenetre.fond,
		lpszClassName: u16(classeFenetre),
		hIconSm:       petiteIcone,
	}
	classe.cbSize = uint32(unsafe.Sizeof(classe))
	if r, _, err := pRegisterClassExW.Call(uintptr(unsafe.Pointer(&classe))); r == 0 {
		return fmt.Errorf("fenêtre impossible : %v", err)
	}

	style := uintptr(wsOverlapped | wsCaption | wsSysMenu | wsMinimizeBox)
	zone := rect{0, 0, px(520), px(400)}
	pAdjustWindowRect.Call(uintptr(unsafe.Pointer(&zone)), style, 0)
	largeur, hauteur := zone.right-zone.left, zone.bottom-zone.top
	ecranL, _, _ := pGetSystemMetrics.Call(smCxScreen)
	ecranH, _, _ := pGetSystemMetrics.Call(smCyScreen)
	x, y := (int32(ecranL)-largeur)/2, (int32(ecranH)-hauteur)/3

	hwnd, _, err := pCreateWindowExW.Call(wsExControlP,
		uintptr(unsafe.Pointer(u16(classeFenetre))), uintptr(unsafe.Pointer(u16("Agent SIGP"))),
		style, uintptr(x), uintptr(y), uintptr(largeur), uintptr(hauteur), 0, 0, fenetre.instance, 0)
	if hwnd == 0 {
		return fmt.Errorf("fenêtre impossible : %v", err)
	}
	fenetre.hwnd = hwnd
	pSendMessageW.Call(hwnd, wmSetIcon, 1, grandeIcone)
	pSendMessageW.Call(hwnd, wmSetIcon, 0, petiteIcone)
	construire(hwnd)
	rafraichir()
	pShowWindow.Call(hwnd, swShow)
	pUpdateWindow.Call(hwnd)

	var m msg
	for {
		r, _, _ := pGetMessageW.Call(uintptr(unsafe.Pointer(&m)), 0, 0, 0)
		if int32(r) <= 0 {
			break
		}
		if d, _, _ := pIsDialogMessageW.Call(hwnd, uintptr(unsafe.Pointer(&m))); d != 0 {
			continue
		}
		pTranslateMessage.Call(uintptr(unsafe.Pointer(&m)))
		pDispatchMessageW.Call(uintptr(unsafe.Pointer(&m)))
	}
	return nil
}

func rgb(r, g, b byte) uintptr { return uintptr(r) | uintptr(g)<<8 | uintptr(b)<<16 }

func police(points int, gras bool) uintptr {
	poids := uintptr(400)
	if gras {
		poids = 600
	}
	hauteur := -int32(float64(points)*fenetre.echelle*96/72 + 0.5)
	h, _, _ := pCreateFontW.Call(uintptr(hauteur), 0, 0, 0, poids, 0, 0, 0, 1, 0, 0, 5, 0,
		uintptr(unsafe.Pointer(u16("Segoe UI"))))
	return h
}

func controle(parent uintptr, classe, texte string, style uintptr, x, y, l, h int, id int, pol uintptr) uintptr {
	hwnd, _, _ := pCreateWindowExW.Call(0, uintptr(unsafe.Pointer(u16(classe))), uintptr(unsafe.Pointer(u16(texte))),
		wsChild|wsVisible|style, uintptr(px(x)), uintptr(px(y)), uintptr(px(l)), uintptr(px(h)),
		parent, uintptr(id), fenetre.instance, 0)
	pSendMessageW.Call(hwnd, wmSetFont, pol, 1)
	return hwnd
}

var libelles = [6]string{"Ordinateur", "Relié à", "Inscrit le", "Dernier envoi", "Dernier inventaire", "État"}

func construire(hwnd uintptr) {
	fenetre.policeTitre = police(15, true)
	fenetre.police = police(10, false)
	fenetre.policeGras = police(10, true)
	controle(hwnd, "STATIC", "Agent SIGP", ssLeft|ssNoPrefix, 88, 22, 400, 30, 0, fenetre.policeTitre)
	fenetre.sousTitre = controle(hwnd, "STATIC", "", ssLeft|ssNoPrefix, 88, 52, 410, 20, 0, fenetre.police)
	for i, l := range libelles {
		y := 96 + i*30
		fenetre.etiquettes[i] = controle(hwnd, "STATIC", l, ssLeft|ssNoPrefix, 24, y, 140, 22, 0, fenetre.police)
		fenetre.valeurs[i] = controle(hwnd, "STATIC", "", ssLeft|ssNoPrefix|ssEndEllipsis, 170, y, 330, 22, 0, fenetre.policeGras)
	}
	fenetre.message = controle(hwnd, "STATIC", "", ssLeft|ssNoPrefix, 24, 280, 476, 48, 0, fenetre.police)
	fenetre.boutons[idEnvoyer] = controle(hwnd, "BUTTON", "Envoyer maintenant", bsPushButton|wsTabStop, 24, 344, 142, 34, idEnvoyer, fenetre.police)
	fenetre.boutons[idInventaire] = controle(hwnd, "BUTTON", "Relever l’inventaire", bsPushButton|wsTabStop, 174, 344, 142, 34, idInventaire, fenetre.police)
	fenetre.boutons[idOuvrir] = controle(hwnd, "BUTTON", "Ouvrir SIGP", bsPushButton|wsTabStop, 324, 344, 96, 34, idOuvrir, fenetre.police)
	fenetre.boutons[idFermer] = controle(hwnd, "BUTTON", "Fermer", bsDefPush|wsTabStop, 428, 344, 72, 34, idFermer, fenetre.police)
}

func texte(hwnd uintptr, s string) {
	pSetWindowTextW.Call(hwnd, uintptr(unsafe.Pointer(u16(s))))
}

func activer(id int, oui bool) {
	v := uintptr(0)
	if oui {
		v = 1
	}
	pEnableWindow.Call(fenetre.boutons[id], v)
}

// rafraichir relit le résumé de l'agent et met la fenêtre à jour.
func rafraichir() {
	s, err := lireStatut()
	fenetre.statut = s
	nom, _ := os.Hostname()
	texte(fenetre.valeurs[0], nom)
	texte(fenetre.sousTitre, "Version "+version+" · relève l’état de cet ordinateur pour SIGP")
	installe := err == nil && s.Serveur != ""
	if !installe {
		for i := 1; i < len(fenetre.valeurs); i++ {
			texte(fenetre.valeurs[i], "—")
		}
		fenetre.couleurMessageAlerte = true
		texte(fenetre.message, "Cet ordinateur n’est pas encore relié à SIGP. Relancez « Installer-Agent-SIGP.exe » avec le code d’installation donné par SIGP.")
		activer(idEnvoyer, false)
		activer(idInventaire, false)
		activer(idOuvrir, false)
		pInvalidateRect.Call(fenetre.hwnd, 0, 1)
		return
	}
	hote := s.Serveur
	if u, err := url.Parse(s.Serveur); err == nil && u.Host != "" {
		hote = u.Host
	}
	texte(fenetre.valeurs[1], hote)
	texte(fenetre.valeurs[2], dateLisible(s.InscritLe, "—"))
	texte(fenetre.valeurs[3], dateLisible(s.DernierEnvoi, "aucun pour l’instant"))
	texte(fenetre.valeurs[4], dateLisible(s.DernierInventaire, "aucun pour l’instant"))
	texte(fenetre.valeurs[5], etatLisible(s.DernierEtat))
	if fenetre.enCours {
		fenetre.couleurMessageAlerte = false
		texte(fenetre.message, "Envoi en cours…")
	} else if s.DerniereErreur != "" {
		fenetre.couleurMessageAlerte = true
		texte(fenetre.message, "Dernier envoi en échec : "+sansDate(s.DerniereErreur))
	} else {
		fenetre.couleurMessageAlerte = false
		texte(fenetre.message, "L’agent envoie tout seul l’état de cet ordinateur chaque heure, et le signale aussitôt pendant un inventaire. Il ne lit jamais vos fichiers, votre écran ni votre clavier.")
	}
	activer(idEnvoyer, !fenetre.enCours)
	activer(idInventaire, !fenetre.enCours)
	activer(idOuvrir, true)
	pInvalidateRect.Call(fenetre.hwnd, 0, 1)
}

// sansDate retire l'horodatage placé en tête des erreurs enregistrées par l'agent.
func sansDate(s string) string {
	if i := strings.IndexByte(s, ' '); i > 0 {
		if _, err := time.Parse(time.RFC3339, s[:i]); err == nil {
			return s[i+1:]
		}
	}
	return s
}

func dateLisible(s, defaut string) string {
	if s == "" {
		return defaut
	}
	t, err := time.Parse(time.RFC3339, s)
	if err != nil {
		return s
	}
	t = t.Local()
	texte := fmt.Sprintf("%02d/%02d/%d à %02d:%02d", t.Day(), int(t.Month()), t.Year(), t.Hour(), t.Minute())
	ecart := time.Since(t)
	switch {
	case ecart < time.Minute:
		return texte + " (à l’instant)"
	case ecart < time.Hour:
		return texte + fmt.Sprintf(" (il y a %d min)", int(ecart.Minutes()))
	case ecart < 48*time.Hour:
		return texte + fmt.Sprintf(" (il y a %d h)", int(ecart.Hours()))
	}
	return texte
}

func etatLisible(etat string) string {
	switch etat {
	case "BON":
		return "Bon"
	case "ATTENTION":
		return "À surveiller"
	case "PANNE":
		return "En panne : voir la fiche dans SIGP"
	case "":
		return "pas encore connu"
	}
	return etat
}

func procedureFenetre(hwnd uintptr, message uint32, wParam, lParam uintptr) uintptr {
	switch message {
	case wmCommand:
		switch int(wParam & 0xFFFF) {
		case idEnvoyer:
			lancerReleve(false)
		case idInventaire:
			lancerReleve(true)
		case idOuvrir:
			ouvrirSigp()
		case idFermer:
			pDestroyWindow.Call(hwnd)
		}
		return 0
	case wmReleveTermine:
		fenetre.enCours = false
		rafraichir()
		annoncerResultat(uint32(wParam))
		return 0
	case wmCtlColorStatic:
		pSetBkMode.Call(wParam, transparent)
		switch lParam {
		case fenetre.message:
			if fenetre.couleurMessageAlerte {
				pSetTextColor.Call(wParam, rgb(180, 35, 24))
			} else {
				pSetTextColor.Call(wParam, rgb(71, 84, 103))
			}
		case fenetre.sousTitre, fenetre.etiquettes[0], fenetre.etiquettes[1], fenetre.etiquettes[2],
			fenetre.etiquettes[3], fenetre.etiquettes[4], fenetre.etiquettes[5]:
			pSetTextColor.Call(wParam, rgb(102, 112, 133))
		default:
			pSetTextColor.Call(wParam, rgb(16, 24, 40))
		}
		return fenetre.fond
	case wmPaint:
		var ps paintStruct
		hdc, _, _ := pBeginPaint.Call(hwnd, uintptr(unsafe.Pointer(&ps)))
		// Bandeau bleu SIGP sous l'en-tête.
		bande := rect{0, px(84), px(520), px(86)}
		bleu, _, _ := pCreateSolidBrush.Call(rgb(37, 99, 235))
		pFillRect.Call(hdc, uintptr(unsafe.Pointer(&bande)), bleu)
		pDeleteObject.Call(bleu)
		if fenetre.icone != 0 {
			pDrawIconEx.Call(hdc, uintptr(px(24)), uintptr(px(20)), fenetre.icone, uintptr(px(48)), uintptr(px(48)), 0, 0, diNormal)
		}
		pEndPaint.Call(hwnd, uintptr(unsafe.Pointer(&ps)))
		return 0
	case wmClose:
		pDestroyWindow.Call(hwnd)
		return 0
	case wmDestroy:
		pPostQuitMessage.Call(0)
		return 0
	}
	r, _, _ := pDefWindowProcW.Call(hwnd, uintptr(message), wParam, lParam)
	return r
}

// cheminAgent : le programme en ligne de commande, posé à côté de la fenêtre par l'installation.
func cheminAgent() string {
	if exe, err := os.Executable(); err == nil {
		voisin := filepath.Join(filepath.Dir(exe), "sigp-agent.exe")
		if _, err := os.Stat(voisin); err == nil {
			return voisin
		}
		if modeEssai {
			return exe
		}
	}
	return filepath.Join(dossierProgramme, "sigp-agent.exe")
}

// lancerReleve demande l'autorisation de Windows (le dossier de l'agent est réservé aux
// administrateurs), lance l'envoi sans fenêtre et prévient la fenêtre quand il est fini.
func lancerReleve(inventaire bool) {
	if fenetre.enCours {
		return
	}
	parametres := "releve --maintenant"
	if inventaire {
		parametres += " --inventaire"
	}
	verbe := "runas"
	if modeEssai {
		verbe = "open"
	}
	info := shellExecuteInfo{
		fMask:        seeMaskNoCloseProcess,
		hwnd:         fenetre.hwnd,
		lpVerb:       u16(verbe),
		lpFile:       u16(cheminAgent()),
		lpParameters: u16(parametres),
		nShow:        swHide,
	}
	info.cbSize = uint32(unsafe.Sizeof(info))
	if r, _, err := pShellExecuteExW.Call(uintptr(unsafe.Pointer(&info))); r == 0 {
		var code syscall.Errno
		if errors.As(err, &code) && code == erreurAnnulee {
			return // autorisation refusée : rien ne change
		}
		boite("Envoi impossible : "+err.Error(), mbIconWarning)
		return
	}
	fenetre.enCours = true
	fenetre.inventaireDemande = inventaire
	rafraichir()
	processus, hwnd := info.hProcess, fenetre.hwnd
	go func() {
		pWaitForSingleObject.Call(processus, infinite)
		var code uint32
		pGetExitCodeProcess.Call(processus, uintptr(unsafe.Pointer(&code)))
		pCloseHandle.Call(processus)
		pPostMessageW.Call(hwnd, wmReleveTermine, uintptr(code), 0)
	}()
}

func annoncerResultat(code uint32) {
	if code != 0 {
		raison := "l’envoi n’a pas abouti."
		if fenetre.statut != nil && fenetre.statut.DerniereErreur != "" {
			raison = sansDate(fenetre.statut.DerniereErreur)
		}
		boite("Envoi en échec : "+raison, mbIconWarning)
		return
	}
	if fenetre.inventaireDemande {
		boite("L’inventaire de cet ordinateur a été envoyé à SIGP.", mbIconInfo)
	} else {
		boite("L’état de cet ordinateur a été envoyé à SIGP.", mbIconInfo)
	}
}

func ouvrirSigp() {
	if fenetre.statut == nil {
		return
	}
	adresse, err := verifierServeur(fenetre.statut.Serveur)
	if err != nil {
		boite(err.Error(), mbIconWarning)
		return
	}
	pShellExecuteW.Call(fenetre.hwnd, uintptr(unsafe.Pointer(u16("open"))), uintptr(unsafe.Pointer(u16(adresse))), 0, 0, swShowNormal)
}

func boite(s string, icone uintptr) {
	pMessageBoxW.Call(fenetre.hwnd, uintptr(unsafe.Pointer(u16(s))), uintptr(unsafe.Pointer(u16("Agent SIGP"))), mbOk|icone)
}
