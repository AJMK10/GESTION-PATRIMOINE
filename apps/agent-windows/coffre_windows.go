//go:build windows

package main

import (
	"fmt"
	"syscall"
	"unsafe"
)

// La clé de la machine est chiffrée par Windows (DPAPI, portée « machine ») : copiée sur un autre
// ordinateur, elle est illisible. Le dossier qui la contient n'est ouvert qu'au système et aux
// administrateurs (voir proteger dans installation_windows.go).

var (
	crypt32             = syscall.NewLazyDLL("crypt32.dll")
	kernel32            = syscall.NewLazyDLL("kernel32.dll")
	procProtectData     = crypt32.NewProc("CryptProtectData")
	procUnprotectData   = crypt32.NewProc("CryptUnprotectData")
	procLocalFree       = kernel32.NewProc("LocalFree")
	entropieSigp        = []byte("SIGP agent v1")
	cryptprotectMachine = uintptr(0x4) // CRYPTPROTECT_LOCAL_MACHINE
	cryptprotectSansIhm = uintptr(0x1) // CRYPTPROTECT_UI_FORBIDDEN
)

type blob struct {
	taille  uint32
	donnees *byte
}

func versBlob(b []byte) *blob {
	if len(b) == 0 {
		return &blob{}
	}
	return &blob{taille: uint32(len(b)), donnees: &b[0]}
}

func (b *blob) octets() []byte {
	resultat := make([]byte, b.taille)
	copy(resultat, unsafe.Slice(b.donnees, b.taille))
	return resultat
}

func chiffrer(clair []byte) ([]byte, error) {
	var sortie blob
	r, _, err := procProtectData.Call(
		uintptr(unsafe.Pointer(versBlob(clair))), 0, uintptr(unsafe.Pointer(versBlob(entropieSigp))),
		0, 0, cryptprotectMachine|cryptprotectSansIhm, uintptr(unsafe.Pointer(&sortie)))
	if r == 0 {
		return nil, fmt.Errorf("chiffrement Windows impossible : %v", err)
	}
	defer procLocalFree.Call(uintptr(unsafe.Pointer(sortie.donnees)))
	return sortie.octets(), nil
}

func dechiffrer(chiffre []byte) ([]byte, error) {
	var sortie blob
	r, _, err := procUnprotectData.Call(
		uintptr(unsafe.Pointer(versBlob(chiffre))), 0, uintptr(unsafe.Pointer(versBlob(entropieSigp))),
		0, 0, cryptprotectSansIhm, uintptr(unsafe.Pointer(&sortie)))
	if r == 0 {
		return nil, fmt.Errorf("déchiffrement Windows impossible : %v", err)
	}
	defer procLocalFree.Call(uintptr(unsafe.Pointer(sortie.donnees)))
	return sortie.octets(), nil
}
