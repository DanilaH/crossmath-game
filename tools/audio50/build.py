"""Reproduce either CC0 sound palette from the recorded source previews."""
import argparse
import array
import hashlib
import json
import math
from pathlib import Path
import subprocess
import wave

HERE = Path(__file__).resolve().parent
RATE = 22050
parser = argparse.ArgumentParser()
parser.add_argument("palette", choices=["A", "B"])
parser.add_argument("inputs", type=Path)
parser.add_argument("output", type=Path)
parser.add_argument("manifest", type=Path)
args = parser.parse_args()
sources = json.loads((HERE / "sources.json").read_text())
recipes = json.loads((HERE / "recipes.json").read_text())[args.palette]
samples = {}
for key, source in sources.items():
    if not any(part[0] == key for parts in recipes.values() for part in parts):
        continue
    path = args.inputs / f"{key}.mp3"
    if hashlib.sha256(path.read_bytes()).hexdigest() != source["sourceSha256"]:
        raise ValueError(f"Source does not match the licensed preview: {path}")
    pcm = subprocess.check_output(["ffmpeg", "-loglevel", "error", "-i", str(path), "-ar", str(RATE), "-ac", "1", "-f", "f32le", "-"])
    samples[key] = array.array("f", pcm)

def frames(ms):
    return round(ms * RATE / 1000)

args.output.mkdir(parents=True, exist_ok=True)
manifest = []
for key, parts in recipes.items():
    mixed = [0.] * max(frames(part[2]) + frames(part[3] if len(part) > 3 else 0) for part in parts)
    for source, at, length, *offset in parts:
        excerpt = samples[source][frames(at):frames(at) + frames(length)]
        if len(excerpt) != frames(length):
            raise ValueError(f"Truncated excerpt: {source} at {at} ms")
        peak = max(map(abs, excerpt))
        gain = (.42 if offset else .58) / peak
        fade_in = frames(2)
        fade_out = frames(12 if length < 125 else 38)
        for i, value in enumerate(excerpt):
            envelope = min(1, i / fade_in, (len(excerpt) - 1 - i) / fade_out)
            mixed[i + frames(offset[0] if offset else 0)] += value * gain * envelope
    peak = max(map(abs, mixed))
    rms = math.sqrt(sum(x*x for x in mixed) / len(mixed))
    gain = min(.76 / peak, .062 / rms)
    pcm = array.array("h", (round(value * gain * 32767) for value in mixed))
    path = args.output / f"{key}.wav"
    with wave.open(str(path), "wb") as stream:
        stream.setparams((1, 2, RATE, 0, "NONE", "not compressed"))
        stream.writeframes(pcm.tobytes())
    manifest.append({"file": path.name, "excerptsMs": parts, "durationMs": 1000 * len(pcm) / RATE,
                     "peakDbFS": 20 * math.log10(peak * gain), "rmsDbFS": 20 * math.log10(rms * gain),
                     "sha256": hashlib.sha256(path.read_bytes()).hexdigest()})
args.manifest.write_text(json.dumps({"palette": args.palette, "format": "mono PCM16 22050 Hz; linear trim and fades; no pitch processing",
                                     "samples": manifest}, indent=2) + "\n")
