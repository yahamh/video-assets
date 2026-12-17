"""Reads the voice lab's passage in Kokoro's voices (Apache-2.0, kokoro-onnx), one wav each.

Usage: python scripts/kokoro_lab.py MODEL_DIR voicetest/lab.json OUT_DIR
MODEL_DIR holds kokoro-v1.0.onnx and voices-v1.0.bin (see scripts/refs.sh). Run in the Kokoro venv: Kokoro needs numpy 2
and Chatterbox numpy 1, so scripts/voice_lab.py brings the wavs to one loudness afterwards.
"""
import json
import sys
from pathlib import Path

import numpy as np
import soundfile as sf
from kokoro_onnx import Kokoro

model, lab, out = sys.argv[1:4]
cfg = json.loads(Path(lab).read_text())
Path(out).mkdir(parents=True, exist_ok=True)
k = Kokoro(f"{model}/kokoro-v1.0.onnx", f"{model}/voices-v1.0.bin")
for item in cfg.get("kokoro", []):
    v = item["voice"]
    audio, sr = k.create(cfg["text"], voice=v, speed=item.get("speed", 1.0), lang="en-gb" if v.startswith("b") else "en-us")
    loud = np.where(np.abs(audio) > 0.01)[0]
    audio = audio[max(loud[0] - int(0.05 * sr), 0) : loud[-1] + int(0.2 * sr)]
    sf.write(Path(out) / f"{item['id']}.wav", (audio / np.abs(audio).max() * 0.8).astype(np.float32), sr)
    print(f"{item['id']}: {v}, {len(audio) / sr:.1f} s")
