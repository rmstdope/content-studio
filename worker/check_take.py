# /// script
# requires-python = ">=3.12,<3.14"
# dependencies = ["mlx-vlm==0.8.5", "pillow"]
# ///
"""Content Studio's take checker: a small vision model that looks at a picture and answers a question.

Reads one JSON request per line on stdin: {"id", "image": "x.png", "prompt"}. Writes one JSON answer per line on stdout: {"id", "text"} or {"id", "error"}.
The model (`checker` in models.json) is loaded from disk once, on the first request. Anything the libraries print goes to stderr.
"""

import json
import os
import sys

# Answers go to a copy of the real stdout; file descriptor 1 itself now points at stderr, so
# nothing the libraries print, Python or native, can get mixed into the answers.
answers = os.fdopen(os.dup(1), "w")
os.dup2(2, 1)
sys.stdout = sys.stderr

import local_models  # noqa: E402  (offline before the model libraries)
from mlx_vlm import generate, load  # noqa: E402
from mlx_vlm.prompt_utils import apply_chat_template  # noqa: E402
from mlx_vlm.utils import load_config  # noqa: E402


def answer(payload: dict) -> None:
    answers.write(json.dumps(payload) + "\n")
    answers.flush()


def read(repo: str) -> tuple:
    model, processor = load(repo)
    return model, processor, load_config(repo)


def look(request: dict) -> str:
    model, processor, config = local_models.load("checker", read)
    prompt = apply_chat_template(processor, config, request["prompt"], num_images=1)
    result = generate(model, processor, prompt, image=[request["image"]], max_tokens=400, temperature=0.0, verbose=False)
    return result if isinstance(result, str) else result.text


for line in sys.stdin:
    if not line.strip():
        continue
    request = json.loads(line)
    try:
        answer({"id": request["id"], "text": look(request)})
    except Exception as error:  # the studio shows it; the worker stays for the next picture
        answer({"id": request.get("id"), "error": f"{type(error).__name__}: {error}"})
