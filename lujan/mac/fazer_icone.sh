#!/bin/zsh
# Desenha o ícone do app: estrela branca numa placa preta com linha branca em volta, no estilo do
# DaVinci Resolve (pedido do Kevin). Os tamanhos de 16 e 32 pontos usam linhas mais grossas.
set -e; source "$HOME/.edicao/ativar.sh"; cd "$(dirname "$0")/icone"
CH=("$HOME"/.edicao/cache/hyperframes/chrome/chrome-headless-shell/*/chrome-headless-shell-mac-arm64/chrome-headless-shell(N[1]))
T=$(mktemp -d); for n in estrela estrela-pequena; do
  print -r -- "<style>html,body{margin:0;background:transparent}svg{display:block}</style>$(cat $n.svg)" > "$T/$n.html"
  "$CH" --no-sandbox --user-data-dir="$T/p_$n" --default-background-color=00000000 --window-size=1024,1024 --screenshot="$T/$n.png" "file://$T/$n.html" >/dev/null 2>&1 &
done; wait
I="$T/Lujan.iconset"; mkdir "$I"
for t in 16 32 128 256 512; do for e in 1 2; do p=$((t*e)); n=estrela; [ $p -le 32 ] && n=estrela-pequena; s=""; [ $e = 2 ] && s="@2x"
  ffmpeg -y -v error -i "$T/$n.png" -vf "scale=${p}:${p}:flags=lanczos,format=rgba" -frames:v 1 "$I/icon_${t}x${t}$s.png"; done; done
iconutil -c icns "$I" -o Lujan.icns; cp "$T/estrela.png" estrela.png; [ -n "$GUARDAR" ] && cp -R "$I" "$GUARDAR"; rm -rf "$T"; ls -la Lujan.icns
