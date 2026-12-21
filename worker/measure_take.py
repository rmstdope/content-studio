# /// script
# requires-python = ">=3.12,<3.14"
# dependencies = ["librosa>=0.11", "soundfile", "numpy", "torch", "transformers>=4.50"]
# ///
"""Content Studio's music measurer: the tempo, the key and whether a voice is heard in a take.

Reads one JSON request per line on stdin: {"id", "path": "take.wav", "model": "<Hugging Face repository
of an AudioSet classifier>"}. Writes one JSON answer per line on stdout: {"id", "bpm", "key", "voice"}
or {"id", "error"}. `bpm` is a number or null, `key` is "D major" or null when it cannot be told, and
`voice` is true when singing or speech scores 0.5 or more in any 10-second window. Libraries: librosa
(ISC) for tempo and key; the Audio Spectrogram Transformer (BSD-3-Clause) for voice. The classifier
is loaded once, on the first request. Anything the libraries print goes to stderr.
"""

import json
import os
import sys

# Answers go to a copy of the real stdout; file descriptor 1 itself now points at stderr, so
# nothing the libraries print, Python or native, can get mixed into the answers.
answers = os.fdopen(os.dup(1), "w")
os.dup2(2, 1)
sys.stdout = sys.stderr

import librosa  # noqa: E402  (after the redirect)
import numpy as np  # noqa: E402
import torch  # noqa: E402
from transformers import AutoFeatureExtractor, AutoModelForAudioClassification  # noqa: E402

NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
# Krumhansl-Kessler key profiles.
MAJOR = np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88])
MINOR = np.array([6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17])
VOICE_WORDS = ("singing", "speech", "vocal", "choir", "chant", "humming", "rapping", "yodel")
WINDOW = 10 * 16000
loaded: dict = {}


def answer(payload: dict) -> None:
    answers.write(json.dumps(payload) + "\n")
    answers.flush()


def tempo_and_key(samples: np.ndarray, rate: int) -> tuple[float | None, str | None]:
    tempo, _ = librosa.beat.beat_track(y=samples, sr=rate)
    bpm = float(np.atleast_1d(tempo)[0])
    chroma = librosa.feature.chroma_cqt(y=librosa.effects.harmonic(samples), sr=rate).mean(axis=1)
    if not np.isfinite(chroma).all() or chroma.sum() == 0:
        return (bpm if bpm > 0 else None), None
    best, name = -2.0, None
    for shift in range(12):
        rolled = np.roll(chroma, -shift)
        for mode, profile in (("major", MAJOR), ("minor", MINOR)):
            score = float(np.corrcoef(rolled, profile)[0, 1])
            if score > best:
                best, name = score, f"{NAMES[shift]} {mode}"
    return (bpm if bpm > 0 else None), name


def voice(path: str, repo: str) -> bool:
    if repo not in loaded:
        loaded[repo] = (
            AutoFeatureExtractor.from_pretrained(repo),
            AutoModelForAudioClassification.from_pretrained(repo).eval(),
        )
    extractor, model = loaded[repo]
    samples, _ = librosa.load(path, sr=16000, mono=True)
    ids = [i for i, label in model.config.id2label.items() if any(w in label.lower() for w in VOICE_WORDS)]
    for start in range(0, max(1, len(samples)), WINDOW):
        chunk = samples[start : start + WINDOW]
        if len(chunk) < 16000:
            continue
        inputs = extractor(chunk, sampling_rate=16000, return_tensors="pt")
        with torch.no_grad():
            scores = torch.sigmoid(model(**inputs).logits[0])
        if max(float(scores[i]) for i in ids) >= 0.5:
            return True
    return False


def measure(request: dict) -> dict:
    samples, rate = librosa.load(request["path"], sr=22050, mono=True)
    bpm, key = tempo_and_key(samples, rate)
    return {"bpm": bpm, "key": key, "voice": voice(request["path"], request["model"])}


for line in sys.stdin:
    if not line.strip():
        continue
    request = json.loads(line)
    try:
        answer({"id": request["id"], **measure(request)})
    except Exception as error:  # the studio shows it; the worker stays for the next take
        answer({"id": request.get("id"), "error": f"{type(error).__name__}: {error}"})
