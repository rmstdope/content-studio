# /// script
# requires-python = ">=3.11,<3.13"
# dependencies = [
#     "torch==2.8.0",
#     "torchvision==0.23.0",
#     "transformers==4.57.6",
#     "accelerate==1.12.0",
#     "bitsandbytes==0.48.2",
#     "pillow",
# ]
# ///
"""Content Studio's take checker on a Linux PC with an NVIDIA card: the Mac's vision model
(Qwen2.5-VL-7B-Instruct) in 4 bits, through transformers and bitsandbytes, asked the same way.

Speaks as worker/check_take.py does: one JSON request per line on stdin, {"id", "image", "prompt"},
one answer per line on stdout, {"id", "text"} or {"id", "error"}. The model (`checkerCuda` in
models.json) is loaded from disk once, on the first request, on the card with the most free
memory, and never on the processor in its place. After an error the worker says it is going and
ends, which gives the card its memory back; the next request starts a new one.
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
import torch  # noqa: E402
from PIL import Image  # noqa: E402
from transformers import AutoModelForImageTextToText, AutoProcessor  # noqa: E402


def answer(payload: dict) -> None:
    answers.write(json.dumps(payload) + "\n")
    answers.flush()


def read(repo: str) -> tuple:
    if not torch.cuda.is_available():
        raise RuntimeError("PyTorch cannot use the NVIDIA card; its driver may be missing or too old")
    card = max(range(torch.cuda.device_count()), key=lambda i: torch.cuda.mem_get_info(i)[0])
    model = AutoModelForImageTextToText.from_pretrained(
        repo, dtype=torch.bfloat16, device_map={"": card}, local_files_only=True
    )
    return model, AutoProcessor.from_pretrained(repo, local_files_only=True)


def look(request: dict) -> str:
    model, processor = local_models.load("checkerCuda", read)
    with Image.open(request["image"]) as source:
        picture = source.convert("RGB")
    content = [{"type": "image"}, {"type": "text", "text": request["prompt"]}]
    text = processor.apply_chat_template(
        [{"role": "user", "content": content}], tokenize=False, add_generation_prompt=True
    )
    inputs = processor(text=[text], images=[picture], return_tensors="pt").to(model.device)
    # The repository asks for a repetition penalty, which the Mac's model has none of: it would push
    # down the very words of the question, and the marks would differ.
    output = model.generate(**inputs, max_new_tokens=400, do_sample=False, repetition_penalty=1.0)
    written = output[0][inputs["input_ids"].shape[1] :]
    return processor.decode(written, skip_special_tokens=True)


for line in sys.stdin:
    if not line.strip():
        continue
    request = json.loads(line)
    try:
        answer({"id": request["id"], "text": look(request)})
    except Exception as error:  # the studio shows it
        answer({"id": request.get("id"), "error": f"{type(error).__name__}: {error}", "restart": True})
        break
