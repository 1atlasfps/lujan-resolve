#!/bin/zsh
# Monta "Lujan Resolve.app" em ~/Applications a partir do Electron original. Só é preciso rodar de novo se mudar
# o ícone, o nome ou a versão do Electron: o resto do código fica em ~/.edicao/lujan e vale na hora.
set -e
M="$HOME/.edicao/lujan/mac"; DEST="$HOME/Applications/Lujan Resolve.app"; T=$(mktemp -d); N="$T/Lujan Resolve.app"
[ -e "$DEST" ] && [ "$(plutil -extract CFBundleIdentifier raw "$DEST/Contents/Info.plist" 2>/dev/null)" != "com.lujan.resolve" ] && { echo "já existe outro app com esse nome; parei"; exit 1; }
cp -Rc "$HOME/.edicao/lujan/origem/electron/Electron.app" "$N"; C="$N/Contents"; P="$C/Info.plist"
mv "$C/MacOS/Electron" "$C/MacOS/Lujan Resolve"; rm -f "$C/Resources/default_app.asar" "$C/Resources/electron.icns"; cp "$M/icone/Lujan.icns" "$C/Resources/Lujan.icns"
for k v in CFBundleDisplayName "Lujan Resolve" CFBundleName "Lujan Resolve" CFBundleExecutable "Lujan Resolve" CFBundleIdentifier com.lujan.resolve CFBundleIconFile Lujan.icns CFBundleShortVersionString 1.0.0 CFBundleVersion 1.0.0 LSApplicationCategoryType public.app-category.video; do plutil -replace $k -string "$v" "$P"; done
plutil -insert NSDocumentsFolderUsageDescription -string "Your videos and your reference library are in the Documents folder." "$P"
for k in ElectronAsarIntegrity NSAudioCaptureUsageDescription NSBluetoothAlwaysUsageDescription NSBluetoothPeripheralUsageDescription NSCameraUsageDescription NSMicrophoneUsageDescription; do plutil -remove $k "$P" 2>/dev/null || true; done
mkdir "$C/Resources/app"
print -r -- '{"name":"lujan-resolve","productName":"Lujan Resolve","version":"1.0.0","main":"main.js"}' > "$C/Resources/app/package.json"
print -r -- 'require(require("path").join(require("os").homedir(), ".edicao/lujan/mac/principal.js"));' > "$C/Resources/app/main.js"
cp "$HOME/.edicao/lujan/origem/electron/LICENSE" "$C/Resources/LICENSE-electron.txt"; cp "$HOME/.edicao/lujan/app/LICENSE" "$C/Resources/LICENSE-fablecut.txt"
codesign --force --deep --sign - "$N" 2>&1 | tail -1; codesign --verify --deep --strict "$N" && echo "assinatura ok"
mkdir -p "$HOME/Applications"; [ -e "$DEST" ] && mv "$DEST" "$T/anterior.app"; mv "$N" "$DEST"; rm -rf "$T"
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$DEST"; touch "$DEST"; du -sh "$DEST"
