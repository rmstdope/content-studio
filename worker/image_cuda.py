# /// script
# requires-python = ">=3.11,<3.13"
# dependencies = [
#     "torch==2.8.0",
#     "diffusers==0.39.0",
#     "transformers==4.57.6",
#     "accelerate==1.12.0",
#     "pillow",
# ]
# ///
"""Content Studio's image worker on a Linux PC with an NVIDIA card: FLUX.2 klein 4B through
diffusers, made the way mflux makes a klein take on a Mac (4 steps, guidance 1.0, reference
pictures at most 1024 x 1024 in area).

One process makes one take and leaves the card. Its one argument is JSON: {"prompt", "width",
"height", "seed", "out", "reference"?, "like"?, "startFrom"?, "strength"?}. `reference` is the
picture to change (a patch or a fine-tune), or on a new take the one to look like; `like` is what
a change should look like, given second, as mflux's `--image-paths` are. `startFrom` is a picture
the take starts from, for its layout, `strength` saying how much of it stays (mflux's
`--image-strength`). The PNG is written to `out`. The card
with the most free memory is used, and never the processor in its place. Exit code 3 says the card
ran out of memory; anything else that fails ends with its traceback.
"""

import json
import sys

import numpy as np
import torch
from diffusers import Flux2KleinPipeline
from diffusers.pipelines.flux2.pipeline_flux2_klein import compute_empirical_mu
from diffusers.utils.torch_utils import randn_tensor
from PIL import Image

REPO = "black-forest-labs/FLUX.2-klein-4B"
STEPS = 4
OUT_OF_MEMORY = 3


def load(device: str) -> Flux2KleinPipeline:
    """The pipeline on `device`, from what is downloaded: a take never downloads."""
    pipe = Flux2KleinPipeline.from_pretrained(REPO, torch_dtype=torch.bfloat16, local_files_only=True)
    if device == "cpu_offload":
        card = max(range(torch.cuda.device_count()), key=lambda i: torch.cuda.mem_get_info(i)[0])
        # The text encoder, the transformer and the VAE take turns on the card: a 16 GB card
        # does not hold the first two at once.
        pipe.enable_model_cpu_offload(gpu_id=card)
    else:
        pipe.to(device)
    # diffusers refuses a reference picture narrower than 8:1 or under 64 pixels a side, which
    # mflux takes: the window round a long, thin mark is such a picture.
    pipe.image_processor.check_image_input = lambda image, *args, **kwargs: image
    return pipe


def layout_start(pipe: Flux2KleinPipeline, request: dict, generator: torch.Generator) -> dict:
    """The arguments that start a take from a picture: its encoding with noise, and the steps left."""
    width, height = request["width"], request["height"]
    sigmas = np.linspace(1.0, 1 / STEPS, STEPS)
    skip = max(1, int(STEPS * request["strength"]))
    device = pipe._execution_device
    with Image.open(request["startFrom"]) as source:
        picture = source.convert("RGB").resize((width, height), Image.LANCZOS)
    tensor = pipe.image_processor.preprocess(picture, height=height, width=width)
    clean = pipe._encode_vae_image(tensor.to(device, pipe.vae.dtype), generator)
    noise = randn_tensor(clean.shape, generator=generator, device=device, dtype=clean.dtype)
    # The same shift the pipeline applies to these sigmas.
    mu = compute_empirical_mu(image_seq_len=clean.shape[2] * clean.shape[3], num_steps=STEPS)
    pipe.scheduler.set_timesteps(sigmas=sigmas, mu=mu, device=device)
    sigma = pipe.scheduler.sigmas[skip].to(device, clean.dtype)
    return {"latents": (1 - sigma) * clean + sigma * noise, "sigmas": list(sigmas[skip:])}


@torch.no_grad()
def make(pipe: Flux2KleinPipeline, request: dict) -> None:
    """Makes the take and writes it to `out`."""
    # On the processor, so a seed gives the same noise on any card.
    generator = torch.Generator("cpu").manual_seed(request["seed"])
    extra: dict = {}
    pictures = [request[key] for key in ("reference", "like") if request.get(key)]
    if pictures:
        extra["image"] = []
        for path in pictures:
            with Image.open(path) as source:
                extra["image"].append(source.convert("RGB"))
    if request.get("startFrom"):
        extra.update(layout_start(pipe, request, generator))
    picture = pipe(
        prompt=request["prompt"],
        width=request["width"],
        height=request["height"],
        num_inference_steps=STEPS,
        guidance_scale=1.0,
        generator=generator,
        **extra,
    ).images[0]
    picture.save(request["out"], format="PNG")


def main() -> None:
    request = json.loads(sys.argv[1])
    if not torch.cuda.is_available():
        raise RuntimeError("PyTorch cannot use the NVIDIA card; its driver may be missing or too old")
    try:
        make(load("cpu_offload"), request)
    except torch.cuda.OutOfMemoryError as error:
        print(f"{type(error).__name__}: {error}", file=sys.stderr)
        sys.exit(OUT_OF_MEMORY)
    except RuntimeError as error:
        if "out of memory" not in str(error).lower():
            raise
        print(f"{type(error).__name__}: {error}", file=sys.stderr)
        sys.exit(OUT_OF_MEMORY)


if __name__ == "__main__":
    main()
