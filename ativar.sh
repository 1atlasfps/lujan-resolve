# Liga as ferramentas de edição desta pasta no terminal atual.
# Uso: source ~/.edicao/ativar.sh
# Para remover tudo do Mac, apague a pasta ~/.edicao e, se existir, a ~/.hyperframes
# (alguns comandos do HyperFrames gravam um arquivo pequeno nela).

export EDICAO="$HOME/.edicao"
export PATH="$EDICAO/env/bin:$EDICAO/hyperframes/node_modules/.bin:$PATH"
export MODELO_WHISPER="$EDICAO/modelos/whisper-large-v3-turbo"

# Arquivos temporários das ferramentas ficam aqui dentro, sem se espalhar pelo Mac.
export MAMBA_ROOT_PREFIX="$EDICAO/mamba"
export CONDA_PKGS_DIRS="$EDICAO/cache/conda"
export PIP_CACHE_DIR="$EDICAO/cache/pip"
export npm_config_cache="$EDICAO/cache/npm"
export HF_HOME="$EDICAO/cache/huggingface"
export NUMBA_CACHE_DIR="$EDICAO/cache/numba"
export HYPERFRAMES_CACHE_DIR="$EDICAO/cache/hyperframes"
export HYPERFRAMES_CONFIG_DIR="$EDICAO/config/hyperframes"

# Sem envio de estatísticas de uso, e transcrição só com o modelo local.
export HYPERFRAMES_NO_TELEMETRY=1
export DO_NOT_TRACK=1
export HF_HUB_DISABLE_TELEMETRY=1
export HF_HUB_OFFLINE=1
