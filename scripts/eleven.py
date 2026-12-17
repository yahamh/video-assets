"""Asks ElevenLabs the questions in a request file and writes the answers to a folder, for picking a voice.

Usage: python scripts/eleven.py voicetest/request.json out/

The request file is {"calls": [{"out": "voices.json", "path": "/v1/voices"},
{"out": "nora.mp3", "method": "POST", "path": "/v1/text-to-speech/<voice id>?output_format=mp3_44100_128",
"body": {"text": "...", "model_id": "eleven_multilingual_v2"}}]}. A call whose answer is JSON is written as it came; audio is
written as bytes. Only api.elevenlabs.io's /v1/ paths are ever called, with the run's ELEVENLABS_API_KEY (a GitHub
secret), and the key is never written anywhere. A call that fails writes its error to <out>.error.txt and the rest go on.
"""
import json
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path

BASE = "https://api.elevenlabs.io"


def main():
    req = json.loads(Path(sys.argv[1]).read_text())
    out = Path(sys.argv[2])
    out.mkdir(parents=True, exist_ok=True)
    key = os.environ.get("ELEVENLABS_API_KEY", "").strip()
    if not key:
        sys.exit("ELEVENLABS_API_KEY is not set")
    failed = 0
    for call in req["calls"]:
        path = call["path"]
        name = Path(call["out"]).name  # never a path outside the folder
        if not path.startswith("/v1/") or ".." in path:
            (out / f"{name}.error.txt").write_text("only /v1/ paths are called\n")
            failed += 1
            continue
        body = json.dumps(call["body"]).encode() if "body" in call else None
        r = urllib.request.Request(
            BASE + path,
            data=body,
            method=call.get("method", "POST" if body else "GET"),
            headers={"xi-api-key": key, "Content-Type": "application/json", "Accept": "*/*"},
        )
        try:
            with urllib.request.urlopen(r, timeout=180) as resp:
                data = resp.read()
            (out / name).write_bytes(data)
            print(f"{name}: {len(data)} bytes")
        except urllib.error.HTTPError as e:
            (out / f"{name}.error.txt").write_text(f"{e.code}: {e.read().decode('utf-8', 'replace')[:500]}\n")
            print(f"{name}: failed {e.code}")
            failed += 1
        except Exception as e:  # network trouble: say so and go on
            (out / f"{name}.error.txt").write_text(f"{type(e).__name__}: {e}\n")
            print(f"{name}: failed {type(e).__name__}")
            failed += 1
    sys.exit(1 if failed == len(req["calls"]) else 0)


if __name__ == "__main__":
    main()
