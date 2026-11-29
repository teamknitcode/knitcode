#!/bin/sh
# Start the local-only model server in the foreground. Ctrl+C stops it.
set -eu
KNITCODE_ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
if [ -x "$KNITCODE_ROOT/out/local-tools/ollama/ollama" ]; then
  KNITCODE_OLLAMA="$KNITCODE_ROOT/out/local-tools/ollama/ollama"
  export OLLAMA_MODELS="$KNITCODE_ROOT/out/local-tools/ollama/models"
elif command -v ollama >/dev/null 2>&1; then
  KNITCODE_OLLAMA=$(command -v ollama)
else
  echo 'Ollama 실행 파일이 없습니다. https://ollama.com/download 에서 설치하세요.' >&2
  exit 1
fi
export OLLAMA_HOST=127.0.0.1:11434
export OLLAMA_NO_CLOUD=1
exec "$KNITCODE_OLLAMA" serve
