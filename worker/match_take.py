# /// script
# requires-python = ">=3.12,<3.14"
# dependencies = ["librosa>=0.11", "numpy", "torch", "transformers>=4.50"]
# ///
"""Content Studio's matcher: how close a sound effect take is to its description (CLAP).

Reads one JSON request per line on stdin: {"id", "path": "take.wav", "text": "<the description>",
"model": "<Hugging Face repository of a CLAP model>"}. Writes one JSON answer per line on stdout:
{"id", "score"} or {"id", "error"}. `score` is the cosine of the sound's and the words' embeddings
(about 0 to 0.6; higher is closer). The model is loaded once, on the first request, and runs on
the processor. Anything the libraries print goes to stderr.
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
import torch  # noqa: E402
from transformers import ClapModel, ClapProcessor  # noqa: E402

loaded: dict = {}


def answer(payload: dict) -> None:
    answers.write(json.dumps(payload) + "\n")
    answers.flush()


def score(request: dict) -> float:
    repo = request["model"]
    if repo not in loaded:
        loaded[repo] = (
            ClapProcessor.from_pretrained(repo, local_files_only=True),
            ClapModel.from_pretrained(repo, local_files_only=True).eval(),
        )
    processor, model = loaded[repo]
    samples, _ = librosa.load(request["path"], sr=48000, mono=True)
    try:
        inputs = processor(text=[request["text"]], audio=[samples], sampling_rate=48000, return_tensors="pt", padding=True)
    except TypeError:  # older transformers name the keyword `audios`
        inputs = processor(text=[request["text"]], audios=[samples], sampling_rate=48000, return_tensors="pt", padding=True)
    # The whole model's own outputs: the projected embeddings, the same in every transformers version
    # (`get_text_features` returns them wrapped differently from one version to the next).
    with torch.no_grad():
        outputs = model(**inputs)
    text = torch.nn.functional.normalize(outputs.text_embeds, dim=-1)
    sound = torch.nn.functional.normalize(outputs.audio_embeds, dim=-1)
    return float((text * sound).sum())


for line in sys.stdin:
    if not line.strip():
        continue
    request = json.loads(line)
    try:
        answer({"id": request["id"], "score": score(request)})
    except Exception as error:  # the studio shows it; the worker stays for the next take
        answer({"id": request.get("id"), "error": f"{type(error).__name__}: {error}"})
