# /// script
# requires-python = ">=3.10"
# dependencies = ["speechbrain==1.0.3", "torch==2.8.0", "torchaudio==2.8.0", "numpy<2.4", "requests", "huggingface_hub<0.26"]
# ///
"""Content Studio's voice worker: a speaker embedding of a clip, with SpeechBrain's ECAPA-TDNN
(spkrec-ecapa-voxceleb, Apache-2.0), the model loaded once.

Reads one JSON request per line on stdin: {"id": "...", "path": "clip.mp3"} (any file ffmpeg reads).
Writes one JSON answer per line on stdout: {"id": "...", "print": [floats]} or {"id": "...",
"error": "..."}. Anything the libraries print goes to stderr, so stdout carries only answers.
"""

import json
import os
import subprocess
import sys

# Answers go to a copy of the real stdout; file descriptor 1 itself now points at stderr.
answers = os.fdopen(os.dup(1), "w")
os.dup2(2, 1)
sys.stdout = sys.stderr

import numpy as np  # noqa: E402
import torch  # noqa: E402
from speechbrain.inference.speaker import EncoderClassifier  # noqa: E402

model = None


def answer(payload: dict) -> None:
    answers.write(json.dumps(payload) + "\n")
    answers.flush()


def samples(path: str) -> torch.Tensor:
    """The clip as 16 kHz mono floats, decoded by ffmpeg."""
    raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", path, "-f", "f32le", "-ar", "16000", "-ac", "1", "-"],
        check=True,
        capture_output=True,
    ).stdout
    return torch.from_numpy(np.frombuffer(raw, dtype=np.float32).copy()).unsqueeze(0)


for line in sys.stdin:
    if not line.strip():
        continue
    request = json.loads(line)
    try:
        if model is None:
            model = EncoderClassifier.from_hparams(
                source="speechbrain/spkrec-ecapa-voxceleb",
                savedir=os.path.expanduser("~/.cache/content-studio/spkrec-ecapa-voxceleb"),
                run_opts={"device": "cpu"},
            )
        with torch.no_grad():
            embedding = model.encode_batch(samples(request["path"]))
        answer({"id": request["id"], "print": embedding.squeeze().tolist()})
    except Exception as error:  # report it to the studio, keep serving
        answer({"id": request["id"], "error": f"{type(error).__name__}: {error}"})
