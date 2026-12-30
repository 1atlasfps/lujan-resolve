#!/bin/zsh
# O servidor chama este arquivo como se fosse um navegador quando exporta sem usar a janela aberta.
# Aqui a exportação roda numa janela escondida do próprio app, com a placa de vídeo do Mac.
for a in "$@"; do case "$a" in --user-data-dir=*) perfil="${a#*=}";; http://*) url="$a";; esac; done
APP="$HOME/Applications/Lujan Resolve.app/Contents/MacOS/Lujan Resolve"
unset ELECTRON_RUN_AS_NODE
if [ -x "$APP" ] && [ -n "$url" ]; then LUJAN_OCULTO="$url" LUJAN_PERFIL="$perfil" exec "$APP"; fi
CH=("$HOME"/.edicao/cache/hyperframes/chrome/chrome-headless-shell/*/chrome-headless-shell-mac-arm64/chrome-headless-shell(N[1])); exec "$CH" "$@"
