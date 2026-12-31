# /// script
# requires-python = ">=3.11,<3.13"
# dependencies = [
#     "ace-step @ git+https://github.com/ace-step/ACE-Step-1.5.git@2e59c9d00d62c86ddb3d3b779203a20663f001f7",
#     # The torchcodec built for ACE-Step's torch 2.10: a newer one does not load beside it.
#     "torchcodec==0.10.0",
# ]
# [tool.uv]
# exclude-newer = "2026-10-27T00:00:00Z"
# ///
"""Content Studio's music worker on a Linux PC with an NVIDIA card: music.py, run on the card with
the most free memory, and never on the processor in its place.

Speaks as music.py does, but an error names its type ("OutOfMemoryError: …"), and after one the
worker says it is going and ends, which gives the card its memory back; the next request starts a
new one. The language model is PyTorch's, and the models take turns on the card: a 16 GB card does
not hold the XL diffusion model and the 4B language model at once. ACE-Step is pinned to one commit (the
Mac's worker follows its `main`), and its own project file names the PyTorch it needs on Linux (2.10, CUDA 12.8), which has what an
RTX 50 card needs.
"""

import music
import torch


def pick_card() -> None:
    """Makes the card with the most free memory the one the models are put on."""
    if not torch.cuda.is_available():
        raise RuntimeError("PyTorch cannot use the NVIDIA card; its driver may be missing or too old")
    card = max(range(torch.cuda.device_count()), key=lambda i: torch.cuda.mem_get_info(i)[0])
    torch.cuda.set_device(card)


if __name__ == "__main__":
    music.DEVICE = "cuda"
    music.LM_BACKEND = "pt"
    music.DIT_OPTIONS = {"offload_to_cpu": True, "offload_dit_to_cpu": True, "use_mlx_dit": False}
    music.LM_OPTIONS = {"offload_to_cpu": True}
    music.CHECK_LOADS = True
    load = music.load

    def on_the_card(dit_model: str, lm_model: str):
        # Asked before each load, so a card another program has filled since is passed over.
        if music.loaded != (dit_model, lm_model):
            pick_card()
        return load(dit_model, lm_model)

    music.load = on_the_card
    music.serve(card_errors=True)
