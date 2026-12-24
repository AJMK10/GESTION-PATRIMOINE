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

// Releve est ce que l'agent envoie au serveur.
type Releve struct {
	Identite     map[string]any `json:"identite"`
	Sante        map[string]any `json:"sante"`
	VersionAgent string         `json:"versionAgent"`
}

// collecter lance le script de relevé (PowerShell intégré à Windows) et y ajoute les adresses MAC.
func collecter() (*Releve, error) {
	ctx, annuler := context.WithTimeout(context.Background(), 3*time.Minute)
	defer annuler()
	encode := utf16.Encode([]rune(scriptReleve))
	octets := make([]byte, len(encode)*2)
	for i, c := range encode {
		octets[2*i] = byte(c)
		octets[2*i+1] = byte(c >> 8)
	}
	cmd := exec.CommandContext(ctx, "powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
		"-EncodedCommand", base64.StdEncoding.EncodeToString(octets))
	var sortie, erreurs bytes.Buffer
	cmd.Stdout = &sortie
	cmd.Stderr = &erreurs
	if err := cmd.Run(); err != nil {
		return nil, fmt.Errorf("relevé impossible : %v %s", err, strings.TrimSpace(erreurs.String()))
	}
	texte := bytes.TrimPrefix(bytes.TrimSpace(sortie.Bytes()), []byte("\xef\xbb\xbf"))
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
