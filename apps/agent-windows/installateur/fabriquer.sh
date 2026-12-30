#!/bin/sh
# Fabrique l'Agent SIGP pour Windows (Intel/AMD et ARM) et son assistant d'installation.
# Utilisé par apps/web/Dockerfile et apps/site/Dockerfile (image golang bookworm + paquet nsis).
#   sh installateur/fabriquer.sh <version> <adresse SIGP par défaut> <dossier de sortie>
set -eu
VERSION="$1"
SERVEUR="$2"
SORTIE="$3"
BINAIRES=/tmp/agent-binaires
mkdir -p "$BINAIRES" "$SORTIE"
for ARCH in amd64 arm64; do
  SUFFIXE=""
  [ "$ARCH" = arm64 ] && SUFFIXE="-arm64"
  # Programme en ligne de commande (tâche planifiée, installation) et fenêtre « Agent SIGP ».
  CGO_ENABLED=0 GOOS=windows GOARCH="$ARCH" go build -trimpath \
    -ldflags "-s -w -X main.version=$VERSION" -o "$BINAIRES/sigp-agent$SUFFIXE.exe" .
  CGO_ENABLED=0 GOOS=windows GOARCH="$ARCH" go build -trimpath \
    -ldflags "-s -w -H windowsgui -X main.version=$VERSION" -o "$BINAIRES/Agent SIGP$SUFFIXE.exe" .
done
(cd installateur && makensis -V2 -DVERSION="$VERSION" -DSERVEUR_DEFAUT="$SERVEUR" \
  -DBINAIRES="$BINAIRES" -DSORTIE="$SORTIE/Installer-Agent-SIGP.exe" agent-sigp.nsi)
cp "$BINAIRES/sigp-agent.exe" "$BINAIRES/sigp-agent-arm64.exe" "$SORTIE/"
cd "$SORTIE"
sha256sum Installer-Agent-SIGP.exe sigp-agent.exe sigp-agent-arm64.exe > SHA256SUMS.txt
