# /// script
# requires-python = ">=3.10,<3.11"
# dependencies = [
#     "stable-audio-tools==0.0.20",
#     "pytorch-lightning==2.5.5",
#     "numpy<2",
#     "soundfile",
#     "torch==2.7.1",
#     "torchaudio==2.7.1",
#     "torchvision==0.22.1",
# ]
# [tool.uv]
# exclude-newer = "2026-10-27T00:00:00Z"
# [tool.uv.sources]
# torch = { index = "pytorch-cu128" }
# torchaudio = { index = "pytorch-cu128" }
# torchvision = { index = "pytorch-cu128" }
# [[tool.uv.index]]
# name = "pytorch-cu128"
# url = "https://download.pytorch.org/whl/cu128"
# explicit = true
# ///
"""Content Studio's Stable Audio Open worker on a Linux PC with an NVIDIA card: stable_audio.py,
run on the card with the most free memory, and never on the processor in its place.

Speaks as stable_audio.py does, but an error names its type ("OutOfMemoryError: …"), and after one
the worker says it is going and ends, which gives the card its memory back; the next request starts
a new one. The libraries are stable_audio.py's, with PyTorch's CUDA 12.8 build: the ones on PyPI
(CUDA 12.6) have nothing for an RTX 50 card.
"""

import stable_audio
import torch


def pick_card() -> None:
    """Makes the card with the most free memory the one the model is put on."""
    if not torch.cuda.is_available():
        raise RuntimeError("PyTorch cannot use the NVIDIA card; its driver may be missing or too old")
    card = max(range(torch.cuda.device_count()), key=lambda i: torch.cuda.mem_get_info(i)[0])
    torch.cuda.set_device(card)


if __name__ == "__main__":
    stable_audio.DEVICE = "cuda"
    load = stable_audio.load

    def on_the_card(model_dir: str):
        # Asked before each load, so a card another program has filled since is passed over.
        if stable_audio.loaded != model_dir:
            pick_card()
        return load(model_dir)

    stable_audio.load = on_the_card
    stable_audio.serve(card_errors=True)
