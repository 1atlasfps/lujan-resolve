#!/bin/zsh
# Installs a fresh copy into ~/.edicao and compiles the small macOS helpers. It never overwrites an existing install.
set -e; A="$(cd "$(dirname "$0")" && pwd)"; D="$HOME/.edicao"
[ -e "$D/lujan" ] && { echo "~/.edicao/lujan already exists, so nothing was changed."; exit 1; }
mkdir -p "$D/bin" "$D/scripts"; cp -R "$A/lujan" "$D/"; cp "$A"/scripts/* "$D/scripts/"; [ -e "$D/ativar.sh" ] || cp "$A/ativar.sh" "$D/"
mkdir -p "$D/lujan/app/media" "$D/lujan/app/exports" "$D/lujan/app/analysis"
for n in foco imagem nomes recorte rostos rostos_em textos; do echo "compiling $n"; swiftc -O "$D/scripts/$n.swift" -o "$D/bin/$n"; done
echo "compiling textos_foto"; swiftc -O -D FOTO "$D/scripts/textos.swift" -o "$D/bin/textos_foto"
echo "Done. Start it with: $D/lujan/iniciar.sh"
