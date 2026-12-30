#!/bin/zsh
# Liga o Lujan Resolve (editor + biblioteca). Só responde neste Mac: http://localhost:4750
# Se ele já estiver ligado (pelo app ou pelo Claude), acompanha o que está ligado e só assume se ele parar.
source "$HOME/.edicao/ativar.sh"
export FABLECUT_DATA_DIR="${LUJAN_DADOS:-$HOME/Movies/Lujan Resolve}" PORT="${LUJAN_PORTA:-4750}" HOST=127.0.0.1
export FABLECUT_CHROME="$HOME/.edicao/lujan/mac/oculto.sh"
ligado() { curl -s -m 5 "http://localhost:$PORT/api/lujan/quem" | grep -q '"Lujan Resolve"'; }
if ligado; then echo "Lujan Resolve já está ligado em http://localhost:$PORT"; while ligado || { sleep 2; ligado; }; do sleep 5; done; fi
cd "$HOME/.edicao/lujan/app" && exec node server.js
