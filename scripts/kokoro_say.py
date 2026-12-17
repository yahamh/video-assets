"""Reads a text in one of Kokoro's voices (Apache-2.0, kokoro-onnx) and writes it as a wav. Run in the Kokoro venv.

Usage: echo "text" | python scripts/kokoro_say.py MODEL_DIR VOICE SPEED OUT.wav
scripts/voice.py calls this for a voice whose engine is "kokoro" in voices.json (Kokoro needs numpy 2 and Chatterbox
numpy 1, so it can't run in the same process). The model is kokoro-v1.0.onnx and voices-v1.0.bin in MODEL_DIR.
"""
import sys

import numpy as np
import soundfile as sf
from kokoro_onnx import Kokoro

model, voice, speed, out = sys.argv[1:5]
text = sys.stdin.read().strip()
k = Kokoro(f"{model}/kokoro-v1.0.onnx", f"{model}/voices-v1.0.bin")
audio, sr = k.create(text, voice=voice, speed=float(speed), lang="en-gb" if voice.startswith("b") else "en-us")
loud = np.where(np.abs(audio) > 0.01)[0]
if len(loud):
    audio = audio[max(loud[0] - int(0.05 * sr), 0) : loud[-1] + int(0.2 * sr)]
sf.write(out, audio.astype(np.float32), sr)
