; =============================================================================
; Agent SIGP — assistant d'installation Windows (NSIS 3)
;
; Double-clic : l'assistant demande le jeton d'installation (comme une clé de licence), inscrit
; l'ordinateur, pose l'icône « Agent SIGP » (bureau et menu Démarrer) et une entrée dans
; « Applications installées » pour la désinstallation.
; Ordinateur déjà relié : la page du jeton s'affiche aussi ; vide = simple mise à jour,
; nouveau jeton = l'ordinateur est relié à nouveau (par exemple à une autre organisation).
;
; Déploiement sur un parc (GPO, Intune…), sans fenêtre :
;   Installer-Agent-SIGP.exe /S /SERVEUR=https://… /JETON=sigpi_…
; Désinstallation sans fenêtre :
;   "C:\Program Files\SIGP\Agent\Desinstaller-Agent-SIGP.exe" /S
;
; Compilé dans les images web et site (Dockerfile) :
;   makensis -DVERSION=… -DSERVEUR_DEFAUT=… -DBINAIRES=<dossier des .exe> -DSORTIE=<fichier> agent-sigp.nsi
; =============================================================================

Unicode true
ManifestDPIAware true
SetCompressor /SOLID lzma

!include "MUI2.nsh"
!include "nsDialogs.nsh"
!include "LogicLib.nsh"
!include "x64.nsh"
!include "FileFunc.nsh"

!ifndef VERSION
  !define VERSION "1.0.0"
!endif
!ifndef SERVEUR_DEFAUT
  !define SERVEUR_DEFAUT "https://sigp-web.onrender.com"
!endif
!ifndef BINAIRES
  !define BINAIRES "build"
!endif
!ifndef SORTIE
  !define SORTIE "Installer-Agent-SIGP.exe"
!endif

!define NOM "Agent SIGP"
!define EDITEUR "Burinfort"
!define CLE_DESINSTALLATION "Software\Microsoft\Windows\CurrentVersion\Uninstall\AgentSIGP"
!define DESINSTALLEUR "Desinstaller-Agent-SIGP.exe"

Name "${NOM}"
Caption "Installation de l’${NOM}"
OutFile "${SORTIE}"
; Dossier fixe : l'agent, sa tâche planifiée et sa désinstallation s'y attendent.
InstallDir "$PROGRAMFILES64\SIGP\Agent"
RequestExecutionLevel admin
BrandingText "SIGP · ${EDITEUR}"
ShowInstDetails show
ShowUninstDetails show

VIProductVersion "${VERSION}.0"
VIAddVersionKey /LANG=1036 "ProductName" "${NOM}"
VIAddVersionKey /LANG=1036 "CompanyName" "${EDITEUR}"
VIAddVersionKey /LANG=1036 "FileDescription" "Installation de l’${NOM}"
VIAddVersionKey /LANG=1036 "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=1036 "ProductVersion" "${VERSION}"
VIAddVersionKey /LANG=1036 "LegalCopyright" "© ${EDITEUR}"

Var Serveur
Var Jeton
Var DejaRelie
Var ChampServeur
Var ChampJeton
Var PoliceJeton

!define MUI_ICON "..\winres\icone.ico"
!define MUI_UNICON "..\winres\icone.ico"
!define MUI_ABORTWARNING
!define MUI_ABORTWARNING_TEXT "Voulez-vous vraiment arrêter l’installation de l’${NOM} ?"

!define MUI_WELCOMEPAGE_TITLE "Installer l’${NOM}"
!define MUI_WELCOMEPAGE_TEXT "L’${NOM} relie cet ordinateur à SIGP : il le reconnaît par son numéro de série, le compte pendant les inventaires et signale ses pannes (disque, batterie, surchauffe).$\r$\n$\r$\nIl ne lit jamais vos fichiers, votre navigation, votre écran ni votre clavier.$\r$\n$\r$\nGardez sous la main le jeton d’installation créé dans SIGP (page « Agent SIGP ») : l’assistant vous demandera de le coller, comme une clé de licence."
!insertmacro MUI_PAGE_WELCOME
Page custom PageJeton PageJetonValider
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_TITLE "L’${NOM} est installé"
!define MUI_FINISHPAGE_TEXT "Cet ordinateur est relié à SIGP. L’agent enverra son état chaque heure, tout seul, et le signalera aussitôt pendant un inventaire.$\r$\n$\r$\nL’icône « ${NOM} » est sur le bureau et dans le menu Démarrer."
!define MUI_FINISHPAGE_RUN
!define MUI_FINISHPAGE_RUN_TEXT "Ouvrir l’${NOM}"
!define MUI_FINISHPAGE_RUN_FUNCTION OuvrirAgent
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "French"

Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "L’${NOM} demande Windows 64 bits." /SD IDOK
    SetErrorLevel 3
    Abort
  ${EndIf}
  SetShellVarContext all
  SetRegView 64
  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "/SERVEUR=" $Serveur
  ${If} ${Errors}
  ${OrIf} $Serveur == ""
    StrCpy $Serveur "${SERVEUR_DEFAUT}"
  ${EndIf}
  ClearErrors
  ${GetOptions} $R0 "/JETON=" $Jeton
  Call NettoyerJeton
  ; Déjà relié : simple mise à jour du programme, sans redemander de jeton.
  ; ($APPDATA vaut C:\ProgramData après SetShellVarContext all.)
  StrCpy $DejaRelie "0"
  ${If} ${FileExists} "$APPDATA\SIGP\Agent\config.json"
    StrCpy $DejaRelie "1"
  ${EndIf}
FunctionEnd

Function PageJeton
  !insertmacro MUI_HEADER_TEXT "Jeton d’installation" "Collez le jeton donné par SIGP, comme une clé de licence."
  nsDialogs::Create 1018
  Pop $0
  ${If} $0 == error
    Abort
  ${EndIf}
  ${If} $DejaRelie == "1"
    ${NSD_CreateLabel} 0 0 100% 30u "Cet ordinateur est déjà relié à SIGP. Laissez la case vide pour simplement mettre l’agent à jour, ou collez un nouveau jeton pour le relier à nouveau (par exemple à une autre organisation)."
  ${Else}
    ${NSD_CreateLabel} 0 0 100% 30u "Dans SIGP : choisissez l’organisation en haut, ouvrez « Agent SIGP sur les ordinateurs », cliquez sur « Créer un jeton d’installation » puis « Copier le jeton ». L’ordinateur sera rattaché à cette organisation."
  ${EndIf}
  Pop $0
  ${NSD_CreateLabel} 0 34u 100% 10u "Jeton d’installation (il commence par « sigpi_ ») :"
  Pop $0
  ${NSD_CreateText} 0 46u 78% 16u "$Jeton"
  Pop $ChampJeton
  CreateFont $PoliceJeton "Consolas" 11 400
  SendMessage $ChampJeton ${WM_SETFONT} $PoliceJeton 1
  ${NSD_CreateButton} 80% 45u 20% 18u "Coller"
  Pop $0
  ${NSD_OnClick} $0 CollerJeton
  ${NSD_CreateLabel} 0 68u 100% 20u "Le jeton sert seulement à inscrire des ordinateurs : il n’ouvre aucun accès à vos biens. Il ne s’affiche qu’une fois dans SIGP : gardez-le pour les autres ordinateurs."
  Pop $0
  ${NSD_CreateLabel} 0 96u 100% 10u "Adresse de SIGP (ne la changez que si votre service informatique le demande) :"
  Pop $0
  ${NSD_CreateText} 0 108u 100% 13u "$Serveur"
  Pop $ChampServeur
  ${NSD_SetFocus} $ChampJeton
  nsDialogs::Show
FunctionEnd

; Bouton « Coller » : remplace le contenu de la case par le presse-papiers.
Function CollerJeton
  Pop $0
  SendMessage $ChampJeton ${WM_SETTEXT} 0 "STR:"
  SendMessage $ChampJeton ${WM_PASTE} 0 0
  ${NSD_GetText} $ChampJeton $Jeton
  Call NettoyerJeton
  ${NSD_SetText} $ChampJeton $Jeton
  ${NSD_SetFocus} $ChampJeton
FunctionEnd

; Retire les espaces et retours à la ligne collés avant ou après le jeton.
Function NettoyerJeton
  ${Do}
    StrCpy $1 $Jeton 1
    ${If} $1 == " "
    ${OrIf} $1 == "$\t"
    ${OrIf} $1 == "$\r"
    ${OrIf} $1 == "$\n"
      StrCpy $Jeton $Jeton "" 1
    ${Else}
      ${Break}
    ${EndIf}
  ${Loop}
  ${Do}
    StrCpy $1 $Jeton 1 -1
    ${If} $1 == " "
    ${OrIf} $1 == "$\t"
    ${OrIf} $1 == "$\r"
    ${OrIf} $1 == "$\n"
      StrCpy $Jeton $Jeton -1
    ${Else}
      ${Break}
    ${EndIf}
  ${Loop}
FunctionEnd

Function PageJetonValider
  ${NSD_GetText} $ChampServeur $Serveur
  ${NSD_GetText} $ChampJeton $Jeton
  Call NettoyerJeton
  ${If} $Serveur == ""
    MessageBox MB_ICONEXCLAMATION "Indiquez l’adresse de SIGP (elle commence par https://)."
    Abort
  ${EndIf}
  ${If} $DejaRelie == "1"
  ${AndIf} $Jeton == ""
    Return
  ${EndIf}
  StrCpy $0 $Jeton 6
  ${If} $0 != "sigpi_"
    MessageBox MB_ICONEXCLAMATION "Collez le jeton d’installation donné par SIGP : il commence par « sigpi_ »."
    Abort
  ${EndIf}
FunctionEnd

; Ouvre la fenêtre de l'agent avec les droits de la personne connectée (pas en administrateur).
Function OuvrirAgent
  Exec '"$WINDIR\explorer.exe" "$INSTDIR\Agent SIGP.exe"'
FunctionEnd

; Lit le fichier de résultat écrit par l'agent (UTF-16) dans $R9.
Function LireRapport
  StrCpy $R9 ""
  ClearErrors
  FileOpen $R8 "$PLUGINSDIR\rapport.txt" r
  ${If} ${Errors}
    Return
  ${EndIf}
  ${Do}
    ClearErrors
    FileReadUTF16LE $R8 $R7
    ${If} ${Errors}
      ${Break}
    ${EndIf}
    StrCpy $R9 "$R9$R7"
  ${Loop}
  FileClose $R8
FunctionEnd

Section "Agent SIGP" SecAgent
  SectionIn RO
  InitPluginsDir
  ${If} $DejaRelie != "1"
  ${AndIf} $Jeton == ""
    ; Installation sans fenêtre sans /JETON= : rien n'est posé.
    MessageBox MB_ICONSTOP "Jeton d’installation manquant (option /JETON=sigpi_…)." /SD IDOK
    SetErrorLevel 2
    Abort
  ${EndIf}

  ; La fenêtre de l'agent ouverte bloquerait la mise à jour de son programme.
  nsExec::Exec '"$SYSDIR\taskkill.exe" /F /IM "Agent SIGP.exe"'
  Pop $0

  SetOutPath "$INSTDIR"
  ${If} ${IsNativeARM64}
    File "/oname=sigp-agent.exe" "${BINAIRES}\sigp-agent-arm64.exe"
    File "/oname=Agent SIGP.exe" "${BINAIRES}\Agent SIGP-arm64.exe"
  ${Else}
    File "/oname=sigp-agent.exe" "${BINAIRES}\sigp-agent.exe"
    File "/oname=Agent SIGP.exe" "${BINAIRES}\Agent SIGP.exe"
  ${EndIf}

  ${If} $DejaRelie != "1"
  ${OrIf} $Jeton != ""
    DetailPrint "Inscription de cet ordinateur auprès de SIGP…"
    ; Le jeton passe par l'environnement, pas par la ligne de commande (visible des autres comptes).
    System::Call 'kernel32::SetEnvironmentVariable(t "SIGP_JETON_INSTALLATION", t "$Jeton") i'
    nsExec::ExecToLog '"$INSTDIR\sigp-agent.exe" installer --serveur "$Serveur" --rapport "$PLUGINSDIR\rapport.txt"'
    Pop $0
    System::Call 'kernel32::SetEnvironmentVariable(t "SIGP_JETON_INSTALLATION", p 0) i'
    Call LireRapport
    ${If} $0 != "0"
      ${If} $R9 == ""
        StrCpy $R9 "SIGP n’a pas pu être joint."
      ${EndIf}
      ${If} $DejaRelie == "1"
        ; Déjà relié : l'ancien lien n'a pas été touché (la clé n'est remplacée qu'après succès).
        MessageBox MB_ICONEXCLAMATION "Le nouveau jeton n’a pas été accepté :$\r$\n$\r$\n$R9$\r$\n$\r$\nL’ordinateur reste relié à SIGP comme avant. Vérifiez le jeton, puis relancez l’installation." /SD IDOK
        SetErrorLevel 2
        Abort "Nouveau jeton refusé : l’ordinateur reste relié comme avant."
      ${EndIf}
      ; Inscription refusée : on retire ce qui vient d'être posé.
      Delete "$INSTDIR\sigp-agent.exe"
      Delete "$INSTDIR\Agent SIGP.exe"
      RMDir "$INSTDIR"
      RMDir "$PROGRAMFILES64\SIGP"
      MessageBox MB_ICONSTOP "L’ordinateur n’a pas pu être relié à SIGP :$\r$\n$\r$\n$R9$\r$\n$\r$\nVérifiez l’adresse et le jeton d’installation, puis relancez l’installation." /SD IDOK
      SetErrorLevel 2
      Abort "Installation arrêtée : ordinateur non relié à SIGP."
    ${EndIf}
  ${Else}
    DetailPrint "Cet ordinateur est déjà relié à SIGP : mise à jour du programme."
    nsExec::ExecToLog '"$INSTDIR\sigp-agent.exe" securiser'
    Pop $0
    ${If} $0 != "0"
      MessageBox MB_ICONSTOP "Les dossiers de l’agent n’ont pas pu être sécurisés. Relancez l’installation ; si le problème continue, contactez le support SIGP." /SD IDOK
      SetErrorLevel 2
      Abort "Installation arrêtée : dossiers de l’agent non sécurisés."
    ${EndIf}
    nsExec::ExecToLog '"$INSTDIR\sigp-agent.exe" releve --maintenant'
    Pop $0
  ${EndIf}

  WriteUninstaller "$INSTDIR\${DESINSTALLEUR}"
  CreateShortcut "$SMPROGRAMS\${NOM}.lnk" "$INSTDIR\Agent SIGP.exe" "" "$INSTDIR\Agent SIGP.exe" 0 SW_SHOWNORMAL "" "État de l’agent SIGP sur cet ordinateur"
  CreateShortcut "$DESKTOP\${NOM}.lnk" "$INSTDIR\Agent SIGP.exe" "" "$INSTDIR\Agent SIGP.exe" 0 SW_SHOWNORMAL "" "État de l’agent SIGP sur cet ordinateur"

  WriteRegStr HKLM "${CLE_DESINSTALLATION}" "DisplayName" "${NOM}"
  WriteRegStr HKLM "${CLE_DESINSTALLATION}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKLM "${CLE_DESINSTALLATION}" "Publisher" "${EDITEUR}"
  WriteRegStr HKLM "${CLE_DESINSTALLATION}" "DisplayIcon" "$INSTDIR\Agent SIGP.exe"
  WriteRegStr HKLM "${CLE_DESINSTALLATION}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKLM "${CLE_DESINSTALLATION}" "UninstallString" '"$INSTDIR\${DESINSTALLEUR}"'
  WriteRegStr HKLM "${CLE_DESINSTALLATION}" "QuietUninstallString" '"$INSTDIR\${DESINSTALLEUR}" /S'
  WriteRegDWORD HKLM "${CLE_DESINSTALLATION}" "NoModify" 1
  WriteRegDWORD HKLM "${CLE_DESINSTALLATION}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  IntFmt $0 "0x%08X" $0
  WriteRegDWORD HKLM "${CLE_DESINSTALLATION}" "EstimatedSize" "$0"

  ${If} $R9 != ""
    DetailPrint "$R9"
  ${EndIf}
SectionEnd

Function un.onInit
  SetShellVarContext all
  SetRegView 64
FunctionEnd

Section "Uninstall"
  nsExec::Exec '"$SYSDIR\taskkill.exe" /F /IM "Agent SIGP.exe"'
  Pop $0
  ; Retire la tâche planifiée, la clé de la machine et le résumé d'état.
  nsExec::ExecToLog '"$INSTDIR\sigp-agent.exe" desinstaller'
  Pop $0
  Delete "$DESKTOP\${NOM}.lnk"
  Delete "$SMPROGRAMS\${NOM}.lnk"
  Delete /REBOOTOK "$INSTDIR\sigp-agent.exe"
  Delete /REBOOTOK "$INSTDIR\Agent SIGP.exe"
  Delete "$INSTDIR\${DESINSTALLEUR}"
  RMDir /REBOOTOK "$INSTDIR"
  RMDir "$PROGRAMFILES64\SIGP"
  DeleteRegKey HKLM "${CLE_DESINSTALLATION}"
  DetailPrint "Pensez à retirer aussi cet ordinateur dans SIGP (page « Agent SIGP »)."
SectionEnd
