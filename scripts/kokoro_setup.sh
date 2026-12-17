#!/usr/bin/env bash
# Sets up Kokoro (venv /tmp/kokoro, model /tmp/kokoro-model) when a story in the list reads with a Kokoro voice
# (a voice whose engine is "kokoro" in voices.json): the story's own "voice", else voices.json's default.
# Usage: scripts/kokoro_setup.sh stories/001-x.json lessons/lesson-062-y.json ...
# Kokoro needs numpy 2 and Chatterbox numpy 1, so Kokoro gets its own venv (scripts/refs.sh makes it too, for reference voices).
set -euo pipefail
default=$(jq -r .default voices.json)
need=""
for f in "$@"; do
  v=$(jq -r '.voice // empty' "$f")
  [ "$(jq -r --arg v "${v:-$default}" '.voices[$v].engine // empty' voices.json)" = kokoro ] && need=1
done
[ -z "$need" ] && exit 0
[ -x /tmp/kokoro/bin/python ] || python -m venv /tmp/kokoro
/tmp/kokoro/bin/python -c "import kokoro_onnx" 2>/dev/null || /tmp/kokoro/bin/pip install -q kokoro-onnx==0.4.9 soundfile==0.14.0
mkdir -p /tmp/kokoro-model
base=https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0
[ -f /tmp/kokoro-model/kokoro-v1.0.onnx ] || curl -sSfL -o /tmp/kokoro-model/kokoro-v1.0.onnx "$base/kokoro-v1.0.onnx"
[ -f /tmp/kokoro-model/voices-v1.0.bin ] || curl -sSfL -o /tmp/kokoro-model/voices-v1.0.bin "$base/voices-v1.0.bin"
echo "Kokoro is ready"
