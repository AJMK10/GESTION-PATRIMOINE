//go:build windows

package main

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net"
	"os/exec"
	"strings"
	"time"
	"unicode/utf16"
)

// Script de relevé : il ne lit que l'état du matériel (identifiants, disques, batterie, sondes,
// journal Système de Windows). Jamais de fichiers, de navigation, d'écran ni de clavier.
const scriptReleve = `
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$bios = Get-CimInstance Win32_BIOS
$produit = Get-CimInstance Win32_ComputerSystemProduct
$systeme = Get-CimInstance Win32_ComputerSystem
$os = Get-CimInstance Win32_OperatingSystem
$disques = @(Get-PhysicalDisk | ForEach-Object {
  $f = $_ | Get-StorageReliabilityCounter
  [pscustomobject]@{
    nom = [string]$_.FriendlyName
    type = [string]$_.MediaType
    tailleGo = [math]::Round($_.Size / 1GB, 1)
    sante = [string]$_.HealthStatus
    predictionPanne = $false
    usurePourcent = $f.Wear
    temperatureC = $f.Temperature
    erreursLectureNonCorrigees = $f.ReadErrorsUncorrected
  }
})
foreach ($p in @(Get-CimInstance -Namespace root\wmi -ClassName MSStorageDriver_FailurePredictStatus | Where-Object { $_.PredictFailure })) {
  $disques += [pscustomobject]@{ nom = 'Alerte S.M.A.R.T. ' + [string]$p.InstanceName; predictionPanne = $true }
}
$volumes = @(Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' | ForEach-Object {
  [pscustomobject]@{ lettre = [string]$_.DeviceID; tailleGo = [math]::Round($_.Size / 1GB, 1); libreGo = [math]::Round($_.FreeSpace / 1GB, 1) }
})
$batterie = $null
$conception = (Get-CimInstance -Namespace root\wmi -ClassName BatteryStaticData | Measure-Object DesignedCapacity -Sum).Sum
$pleine = (Get-CimInstance -Namespace root\wmi -ClassName BatteryFullChargedCapacity | Measure-Object FullChargedCapacity -Sum).Sum
if ($conception -gt 0) { $batterie = [pscustomobject]@{ capaciteConcueMwh = $conception; capacitePleineMwh = $pleine } }
$temperature = $null
$zones = @(Get-CimInstance -Namespace root\wmi -ClassName MSAcpi_ThermalZoneTemperature | ForEach-Object { $_.CurrentTemperature / 10 - 273.15 })
if ($zones.Count -gt 0) { $temperature = [math]::Round(($zones | Measure-Object -Maximum).Maximum, 1) }
$depuis = (Get-Date).AddDays(-7)
function Compter($fournisseur, $id) {
  @(Get-WinEvent -FilterHashtable @{ LogName = 'System'; ProviderName = $fournisseur; Id = $id; StartTime = $depuis }).Count
}
[pscustomobject]@{
  identite = [pscustomobject]@{
    numeroSerie = [string]$bios.SerialNumber
    uuidMateriel = [string]$produit.UUID
    nomMachine = $env:COMPUTERNAME
    fabricant = [string]$systeme.Manufacturer
    modele = [string]$systeme.Model
    systeme = ([string]$os.Caption + ' ' + [string]$os.Version).Trim()
  }
  sante = [pscustomobject]@{
    disques = $disques
    volumes = $volumes
    batterie = $batterie
    temperatureC = $temperature
    memoireGo = [math]::Round($systeme.TotalPhysicalMemory / 1GB, 1)
    plantages7j = Compter 'Microsoft-Windows-WER-SystemErrorReporting' 1001
    arretsBrutaux7j = Compter 'Microsoft-Windows-Kernel-Power' 41
    erreursMemoire7j = Compter 'Microsoft-Windows-WHEA-Logger' 18
    demarreLe = if ($os.LastBootUpTime) { $os.LastBootUpTime.ToString('o') } else { $null }
  }
} | ConvertTo-Json -Depth 6 -Compress
`

// Script d'inventaire (sur demande de SIGP) : matériel, système, sécurité et logiciels installés pour
// toute la machine. Jamais les fichiers, les documents, la navigation, ni les logiciels propres à un
// utilisateur.
const scriptInventaire = `
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
function Txt($a) { if ($a) { (($a | Where-Object { $_ -ne 0 }) | ForEach-Object { [char]$_ }) -join '' } else { $null } }
function Jour($d) { if ($d) { ([datetime]$d).ToString('yyyy-MM-dd') } else { $null } }
$cs = Get-CimInstance Win32_ComputerSystem
$os = Get-CimInstance Win32_OperatingSystem
$bios = Get-CimInstance Win32_BIOS
$carte = Get-CimInstance Win32_BaseBoard
$boitier = Get-CimInstance Win32_SystemEnclosure
$materiel = [pscustomobject]@{
  typeBoitier = @($boitier.ChassisTypes)[0]
  processeurs = @(Get-CimInstance Win32_Processor | ForEach-Object {
    [pscustomobject]@{ nom = ([string]$_.Name).Trim(); coeurs = $_.NumberOfCores; threads = $_.NumberOfLogicalProcessors; frequenceMhz = $_.MaxClockSpeed } })
  memoire = [pscustomobject]@{
    totaleOctets = $cs.TotalPhysicalMemory
    emplacements = (Get-CimInstance Win32_PhysicalMemoryArray | Measure-Object MemoryDevices -Sum).Sum
    barrettes = @(Get-CimInstance Win32_PhysicalMemory | ForEach-Object {
      [pscustomobject]@{ capaciteOctets = $_.Capacity; vitesseMhz = $_.ConfiguredClockSpeed; fabricant = ([string]$_.Manufacturer).Trim(); numeroSerie = ([string]$_.SerialNumber).Trim(); emplacement = [string]$_.DeviceLocator } })
  }
  carteMere = [pscustomobject]@{ fabricant = [string]$carte.Manufacturer; modele = [string]$carte.Product; numeroSerie = ([string]$carte.SerialNumber).Trim() }
  bios = [pscustomobject]@{ fabricant = [string]$bios.Manufacturer; version = [string]$bios.SMBIOSBIOSVersion; date = Jour $bios.ReleaseDate }
  disques = @(Get-PhysicalDisk | ForEach-Object {
    [pscustomobject]@{ nom = [string]$_.FriendlyName; type = [string]$_.MediaType; tailleOctets = $_.Size; numeroSerie = ([string]$_.SerialNumber).Trim(); bus = [string]$_.BusType } })
  cartesGraphiques = @(Get-CimInstance Win32_VideoController | Where-Object { $_.Name -notmatch 'Remote|Mirror|Virtual' } | ForEach-Object {
    [pscustomobject]@{ nom = [string]$_.Name; memoireMo = [math]::Round($_.AdapterRAM / 1MB); versionPilote = [string]$_.DriverVersion } })
  reseau = @(Get-NetAdapter -Physical | ForEach-Object {
    [pscustomobject]@{ nom = [string]$_.InterfaceDescription; mac = [string]$_.MacAddress; vitesseMbps = [math]::Round($_.Speed / 1000000) } })
  ecrans = @(Get-CimInstance -Namespace root\wmi -ClassName WmiMonitorID | ForEach-Object {
    [pscustomobject]@{ fabricant = Txt $_.ManufacturerName; modele = Txt $_.UserFriendlyName; numeroSerie = Txt $_.SerialNumberID; annee = $_.YearOfManufacture } })
  imprimantes = @(Get-CimInstance Win32_Printer | Where-Object { $_.Name -notmatch 'PDF|XPS|OneNote|Fax' -and $_.PortName -notmatch '^(PORTPROMPT|nul|SHRFAX|FILE)' } | ForEach-Object {
    [pscustomobject]@{ nom = [string]$_.Name; pilote = [string]$_.DriverName; port = [string]$_.PortName; reseau = [bool]$_.Network } })
}
$licence = @(Get-CimInstance SoftwareLicensingProduct -Filter "ApplicationID='55c92734-d682-4d71-983e-d6ec3f16059f' AND PartialProductKey IS NOT NULL")
$systeme = [pscustomobject]@{
  nom = [string]$os.Caption
  version = [string]$os.Version
  build = [int]$os.BuildNumber
  architecture = [string]$os.OSArchitecture
  installeLe = Jour $os.InstallDate
  domaine = [string]$cs.Domain
  active = if ($licence.Count -gt 0) { [bool]($licence | Where-Object { $_.LicenseStatus -eq 1 }) } else { $null }
  adressesIp = @(Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } | ForEach-Object { [string]$_.IPAddress })
}
$antivirus = $null
try {
  $antivirus = @(Get-CimInstance -Namespace root\SecurityCenter2 -ClassName AntiVirusProduct -ErrorAction Stop | ForEach-Object {
    $e = [int]$_.productState
    [pscustomobject]@{ nom = [string]$_.displayName; actif = (($e -band 0x1000) -ne 0); aJour = (($e -band 0x10) -eq 0) } })
} catch { $antivirus = $null }
$profils = @(Get-NetFirewallProfile | Where-Object { $_.Name -ne 'Domain' -or $cs.PartOfDomain })
$pareFeu = if ($profils.Count -gt 0) { -not ($profils | Where-Object { [string]$_.Enabled -ne 'True' }) } else { $null }
$chiffrement = $null
try { $chiffrement = ([string](Get-BitLockerVolume -MountPoint $env:SystemDrive -ErrorAction Stop).ProtectionStatus -eq 'On') } catch { }
$correctif = Get-HotFix | Where-Object { $_.InstalledOn } | Sort-Object InstalledOn -Descending | Select-Object -First 1
$securite = [pscustomobject]@{
  antivirus = $antivirus
  pareFeuActif = $pareFeu
  chiffrementDisque = $chiffrement
  derniereMiseAJourLe = if ($correctif) { Jour $correctif.InstalledOn } else { $null }
  redemarrageEnAttente = (Test-Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\WindowsUpdate\Auto Update\RebootRequired') -or (Test-Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Component Based Servicing\RebootPending')
}
$logiciels = @(Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*' |
  Where-Object { $_.DisplayName -and $_.SystemComponent -ne 1 -and -not $_.ParentKeyName -and -not $_.ReleaseType } | ForEach-Object {
    [pscustomobject]@{ nom = [string]$_.DisplayName; version = [string]$_.DisplayVersion; editeur = [string]$_.Publisher; installeLe = [string]$_.InstallDate } })
[pscustomobject]@{ materiel = $materiel; systeme = $systeme; securite = $securite; logiciels = $logiciels } | ConvertTo-Json -Depth 6 -Compress
`

// Releve est ce que l'agent envoie au serveur.
type Releve struct {
	Identite   map[string]any `json:"identite"`
	Sante      map[string]any `json:"sante"`
	Inventaire map[string]any `json:"inventaire,omitempty"`
	// InventaireForce : inventaire relancé à la main sur la machine (releve --inventaire).
	InventaireForce bool   `json:"inventaireForce,omitempty"`
	VersionAgent    string `json:"versionAgent"`
}

// powershell lance un script avec le PowerShell intégré à Windows et rend sa sortie JSON.
func powershell(script string, delai time.Duration) ([]byte, error) {
	ctx, annuler := context.WithTimeout(context.Background(), delai)
	defer annuler()
	encode := utf16.Encode([]rune(script))
	octets := make([]byte, len(encode)*2)
	for i, c := range encode {
		octets[2*i] = byte(c)
		octets[2*i+1] = byte(c >> 8)
	}
	cmd := exec.CommandContext(ctx, cheminPowershell(), "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
		"-EncodedCommand", base64.StdEncoding.EncodeToString(octets))
	var sortie, erreurs bytes.Buffer
	cmd.Stdout = &sortie
	cmd.Stderr = &erreurs
	if err := cmd.Run(); err != nil {
		return nil, fmt.Errorf("%v %s", err, strings.TrimSpace(erreurs.String()))
	}
	return bytes.TrimPrefix(bytes.TrimSpace(sortie.Bytes()), []byte("\xef\xbb\xbf")), nil
}

// collecter lit l'état de santé de la machine et y ajoute les adresses MAC.
func collecter() (*Releve, error) {
	texte, err := powershell(scriptReleve, 3*time.Minute)
	if err != nil {
		return nil, fmt.Errorf("relevé impossible : %v", err)
	}
	var r Releve
	if err := json.Unmarshal(texte, &r); err != nil {
		return nil, fmt.Errorf("relevé illisible : %v", err)
	}
	if r.Identite == nil || r.Sante == nil {
		return nil, fmt.Errorf("relevé incomplet")
	}
	r.Identite["adressesMac"] = adressesMac()
	r.VersionAgent = version
	return &r, nil
}

// collecterInventaire lit l'inventaire complet (matériel, système, sécurité, logiciels).
func collecterInventaire() (map[string]any, error) {
	texte, err := powershell(scriptInventaire, 5*time.Minute)
	if err != nil {
		return nil, fmt.Errorf("inventaire impossible : %v", err)
	}
	var inventaire map[string]any
	if err := json.Unmarshal(texte, &inventaire); err != nil {
		return nil, fmt.Errorf("inventaire illisible : %v", err)
	}
	return inventaire, nil
}

// adressesMac : cartes réseau physiques (Ethernet, Wi-Fi), sans les cartes virtuelles connues.
func adressesMac() []string {
	cartes, err := net.Interfaces()
	if err != nil {
		return []string{}
	}
	macs := []string{}
	for _, c := range cartes {
		nom := strings.ToLower(c.Name)
		if len(c.HardwareAddr) != 6 || c.Flags&net.FlagLoopback != 0 ||
			strings.Contains(nom, "vethernet") || strings.Contains(nom, "virtual") ||
			strings.Contains(nom, "vmware") || strings.Contains(nom, "virtualbox") || strings.Contains(nom, "bluetooth") {
			continue
		}
		macs = append(macs, strings.ToUpper(c.HardwareAddr.String()))
		if len(macs) == 20 {
			break
		}
	}
	return macs
}
