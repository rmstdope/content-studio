# /// script
# requires-python = ">=3.12,<3.14"
# dependencies = ["torch==2.15.0", "spandrel==0.4.2", "numpy", "pillow"]
# ///
"""Content Studio's upscaler worker: Real-ESRGAN, the weights named by each request loaded once.

Reads one JSON request per line on stdin: {"id", "weights": "x.pth", "input": "raw RGB file",
"width", "height", "output": "raw RGB file", "outWidth", "outHeight"}. The picture is upscaled
with the weights in tiles and brought to exactly the size asked (Lanczos). Writes one JSON answer
per line on stdout: {"id"} or {"id", "error"}. Anything the libraries print goes to stderr.
"""

import json
import os
import sys

# Answers go to a copy of the real stdout; file descriptor 1 itself now points at stderr, so
# nothing the libraries print, Python or native, can get mixed into the answers.
answers = os.fdopen(os.dup(1), "w")
os.dup2(2, 1)
sys.stdout = sys.stderr

import numpy as np  # noqa: E402  (after the redirect)
import torch  # noqa: E402
from PIL import Image  # noqa: E402
from spandrel import ModelLoader  # noqa: E402

TILE, OVERLAP = 512, 32
DEVICE = "mps" if torch.backends.mps.is_available() else "cuda" if torch.cuda.is_available() else "cpu"
models: dict = {}


def answer(payload: dict) -> None:
    answers.write(json.dumps(payload) + "\n")
    answers.flush()


def model_of(path: str):
    if path not in models:
        state = torch.load(path, map_location="cpu", weights_only=True)
        state = state.get("params_ema", state.get("params", state))
        models[path] = ModelLoader().load_from_state_dict(state).eval().to(DEVICE)
    return models[path]


def upscale(request: dict) -> None:
    model = model_of(request["weights"])
    scale = model.scale
    width, height = request["width"], request["height"]
    pixels = np.fromfile(request["input"], dtype=np.uint8).reshape(height, width, 3)
    x = torch.from_numpy(pixels.copy()).permute(2, 0, 1)[None].float() / 255
    result = np.zeros((height * scale, width * scale, 3), dtype=np.uint8)
    with torch.inference_mode():
        for top in range(0, height, TILE):
            for left in range(0, width, TILE):
                bottom, right = min(top + TILE, height), min(left + TILE, width)
                a, b = max(top - OVERLAP, 0), max(left - OVERLAP, 0)
                c, d = min(bottom + OVERLAP, height), min(right + OVERLAP, width)
                part = model(x[:, :, a:c, b:d].to(DEVICE)).clamp(0, 1)
                part = part[:, :, (top - a) * scale : (bottom - a) * scale, (left - b) * scale : (right - b) * scale]
                result[top * scale : bottom * scale, left * scale : right * scale] = (
                    (part[0] * 255).round().byte().permute(1, 2, 0).cpu().numpy()
                )
    size = (request["outWidth"], request["outHeight"])
    with open(request["output"], "wb") as out:
        out.write(Image.fromarray(result).resize(size, Image.LANCZOS).tobytes())


for line in sys.stdin:
    if not line.strip():
        continue
    request = json.loads(line)
    try:
        upscale(request)
        answer({"id": request["id"]})
    except Exception as error:  # the studio shows it; the worker stays for the next picture
        answer({"id": request.get("id"), "error": f"{type(error).__name__}: {error}"})
