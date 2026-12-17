"""Voice lab: reads one passage in several voices and writes each as a wav and an mp3, to pick a voice by ear.

Usage: python scripts/voice_lab.py voicetest/lab.json out/

lab.json: {"text": "...", "seeds": [7, 8, 9], "chatterbox": [{"id": "nora-calm", "exaggeration": 0.35, "cfg": 0.3,
"temperature": 0.7}], "kokoro": [{"id": "heart", "voice": "af_heart", "speed": 0.95}]}.
The Chatterbox voices are read here (the best of the seeds by what whisper hears, like scripts/voice.py). The Kokoro ones
are read by scripts/kokoro_lab.py in its own venv, which has already put its wavs in the folder; this script then brings
every wav in the folder to the same loudness (the videos' -18 LUFS) so the voices compare fairly, and writes the mp3s.
"""
import json
import sys
from pathlib import Path

import soundfile as sf

sys.path.insert(0, str(Path(__file__).resolve().parent))
import voice  # noqa: E402


def main():
    cfg = json.loads(Path(sys.argv[1]).read_text())
    out = Path(sys.argv[2])
    out.mkdir(parents=True, exist_ok=True)
    text = cfg["text"]
    report = {}
    if cfg.get("chatterbox"):
        ear = voice.Ear()
        reader = voice.Reader({"engine": "chatterbox"})
        for item in cfg["chatterbox"]:
            reader.v = {"engine": "chatterbox", **item}
            best = None
            for seed in cfg.get("seeds", [7, 8, 9]):
                wav = voice.trim(reader.read(text, seed), reader.sr)
                tmp = out / "take.wav"
                sf.write(tmp, wav, reader.sr)
                heard, _ = ear.hear(tmp)
                s = voice.score(heard, text)
                secs = len(wav) / reader.sr
                rate = len(voice.words_of(text)) / secs
                ok = s >= voice.MIN_SCORE and voice.RATE[0] <= rate <= voice.RATE[1]
                print(f"{item['id']} seed {seed}: heard {s:.2f}, {rate:.1f} words/s, {secs:.1f} s {'ok' if ok else 'no'}", flush=True)
                if best is None or (ok, s) > (best[0], best[1]):
                    best = (ok, s, wav, seed, secs, rate)
            (out / "take.wav").unlink(missing_ok=True)
            sf.write(out / f"{item['id']}.wav", best[2], reader.sr)
            report[item["id"]] = {"engine": "chatterbox", "seed": best[3], "heard": round(best[1], 2), "seconds": round(best[4], 1), "words_per_s": round(best[5], 1), **{k: v for k, v in item.items() if k != "id"}}
    for k in cfg.get("kokoro", []):
        report.setdefault(k["id"], {"engine": "kokoro", **{a: b for a, b in k.items() if a != "id"}})
    # the same loudness for every voice, then the mp3s
    for path in sorted(out.glob("*.wav")):
        wav, sr = sf.read(path, dtype="float32")
        if wav.ndim > 1:
            wav = wav.mean(axis=1)
        wav = voice.loudness(wav, sr)
        sf.write(path, wav, sr)
        try:
            sf.write(path.with_suffix(".mp3"), wav, sr, format="MP3")
        except Exception as e:  # libsndfile without mp3: the wavs are still there
            print(f"{path.name}: no mp3 ({e})")
        report.setdefault(path.stem, {})["seconds"] = round(len(wav) / sr, 1)
    (out / "report.json").write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
