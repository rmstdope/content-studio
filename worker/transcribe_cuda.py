# /// script
# requires-python = ">=3.10,<3.13"
# dependencies = ["openai-whisper==20250625", "torch==2.8.0"]
# ///
"""Content Studio's Whisper worker on a Linux PC with an NVIDIA card: openai-whisper, which the
Mac's mlx-whisper is a port of, with the same defaults, the model loaded once.

Speaks as worker/transcribe.py does: one JSON request per line on stdin, {"id", "path", "model",
"language"?}, one answer per line on stdout, {"id", "segments"} or {"id", "error"}. The model is
named as openai-whisper names it. The card with the most free memory is used, and never the
processor in its place.
"""

import json
import os
import sys

# Answers go to a copy of the real stdout; file descriptor 1 itself now points at stderr, so
# nothing the libraries print, Python or native, can get mixed into the answers.
answers = os.fdopen(os.dup(1), "w")
os.dup2(2, 1)
sys.stdout = sys.stderr

import torch  # noqa: E402  (after the redirect)
import whisper  # noqa: E402

loaded = None  # (name, model)


def answer(payload: dict) -> None:
    answers.write(json.dumps(payload) + "\n")
    answers.flush()


def model_named(name: str):
    global loaded
    if loaded and loaded[0] == name:
        return loaded[1]
    if not torch.cuda.is_available():
        raise RuntimeError("PyTorch cannot use the NVIDIA card; its driver may be missing or too old")
    release()
    card = max(range(torch.cuda.device_count()), key=lambda i: torch.cuda.mem_get_info(i)[0])
    loaded = (name, whisper.load_model(name, device=f"cuda:{card}"))
    return loaded[1]


def release() -> None:
    """Gives the card's memory back."""
    global loaded
    loaded = None
    if torch.cuda.is_available():
        torch.cuda.empty_cache()


for line in sys.stdin:
    if not line.strip():
        continue
    request = json.loads(line)
    out_of_memory = False
    broken = False
    try:
        result = model_named(request["model"]).transcribe(
            request["path"],
            word_timestamps=True,
            verbose=None,
            # The language spoken when the studio knows it; else Whisper recognises it itself.
            **({"language": request["language"]} if request.get("language") else {}),
        )
        segments = [
            {
                "start": float(segment["start"]),
                "end": float(segment["end"]),
                "words": [
                    {"word": word["word"], "start": float(word["start"]), "end": float(word["end"])}
                    for word in segment.get("words", [])
                ],
            }
            for segment in result["segments"]
        ]
        answer({"id": request["id"], "segments": segments})
    except Exception as error:  # report it to the studio, keep serving
        message = f"{type(error).__name__}: {error}"
        out_of_memory = "out of memory" in str(error).lower()
        # Anything else may have left CUDA unusable in this process, however it is worded.
        broken = not out_of_memory
        answer({"id": request["id"], "error": message, **({"restart": True} if broken else {})})
    # Outside the handler: the error's traceback still held the model's tensors inside it.
    if out_of_memory:
        release()
    # The studio was told: it sends the next clip to a new process.
    if broken:
        break
