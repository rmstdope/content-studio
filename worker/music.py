# /// script
# requires-python = ">=3.11"
# dependencies = ["ace-step @ git+https://github.com/ace-step/ACE-Step-1.5.git"]
# ///
"""Content Studio's music worker: makes one take of a track with ACE-Step 1.5, the models loaded once.

Reads one JSON request per line on stdin: {"id": "...", "brief": "...", "kind": "loop|stinger",
"seconds": 100, "bpm": 84 | null, "key": "D major" | null, "seed": 123, "dit": "acestep-v15-xl-turbo", "lm": "acestep-5Hz-lm-4B", "steps": 8, "out": "take.wav"}.
Writes JSON lines on stdout: {"id": "...", "stage": "making"} once the models are loaded (at
once when they already were), then the answer, {"id": "...", "seed": 123} after writing the take to
`out` as a 16-bit WAV, or {"id": "...", "error": "..."}. Anything the libraries print goes to
stderr, so stdout carries only answers. The two models a request names (`dit` and `lm`, folders in
$ACESTEP_CHECKPOINTS) are loaded on the first request that needs them, and swapped for another pair
when a request names one. Always instrumental. A take that starts from another's sound also has
"init_audio": "like.wav" (as long as `seconds`) and "init_strength", how much of it is kept, 0 to 1:
ACE-Step's "cover" task, which skips the language model.
"""

import json
import os
import sys
import tempfile

# Answers go to a copy of the real stdout; file descriptor 1 itself now points at stderr, so
# nothing the libraries print, Python or native, can get mixed into the answers.
answers = os.fdopen(os.dup(1), "w")
os.dup2(2, 1)
sys.stdout = sys.stderr

CHECKPOINTS = os.environ["ACESTEP_CHECKPOINTS"]
handlers = None
loaded = None
root = None
# Where the models run and how they are loaded: a Mac's, unless music_cuda.py says a PC's NVIDIA card.
DEVICE = "mps"
LM_BACKEND = "mlx"
DIT_OPTIONS: dict = {}
LM_OPTIONS: dict = {}
# Whether a load that reports failure is raised: a PC's, where it says what became of the card.
CHECK_LOADS = False


def answer(payload: dict) -> None:
    answers.write(json.dumps(payload) + "\n")
    answers.flush()


def load(dit_model: str, lm_model: str):
    """The two handlers for these models, made on first use and again when another pair is asked for."""
    global handlers, loaded, root
    if loaded != (dit_model, lm_model):
        handlers = None  # let go of the old pair before the new one is read
        loaded = None  # so a failed load is tried again, never answered with nothing
        import gc

        gc.collect()
        try:
            import torch

            (torch.cuda if DEVICE == "cuda" else torch.mps).empty_cache()
        except Exception:
            pass
        from acestep.handler import AceStepHandler  # noqa: E402  (after the redirect)
        from acestep.llm_inference import LLMHandler  # noqa: E402

        # ACE-Step looks for its models in <project_root>/checkpoints: a folder that has one,
        # linking to wherever the models really are.
        if root is None:
            root = tempfile.mkdtemp(prefix="content-studio-ace-")
            os.symlink(CHECKPOINTS, os.path.join(root, "checkpoints"))
        dit = AceStepHandler()
        status, ok = dit.initialize_service(project_root=root, config_path=dit_model, device=DEVICE, **DIT_OPTIONS)
        if CHECK_LOADS and not ok:
            raise RuntimeError(status)
        lm = LLMHandler()
        status, ok = lm.initialize(
            checkpoint_dir=CHECKPOINTS, lm_model_path=lm_model, backend=LM_BACKEND, device=DEVICE, **LM_OPTIONS
        )
        if CHECK_LOADS and not ok:
            raise RuntimeError(status)
        handlers = (dit, lm)
        loaded = (dit_model, lm_model)
    return handlers


def make(request: dict) -> int:
    """Generates one take into request["out"]; returns the seed it was made from."""
    dit, lm = load(request["dit"], request["lm"])
    from acestep.inference import GenerationConfig, GenerationParams, generate_music

    answer({"id": request["id"], "stage": "making"})  # the studio's countdown starts here
    start = {}
    if request.get("init_audio"):
        start = {
            "task_type": "cover",
            "src_audio": request["init_audio"],
            "cover_noise_strength": float(request["init_strength"]),
        }
    params = GenerationParams(
        caption=request["brief"],
        lyrics="[Instrumental]",
        instrumental=True,
        bpm=request.get("bpm"),
        keyscale=request.get("key") or "",
        duration=request["seconds"],
        seed=request["seed"],
        inference_steps=request["steps"],
        thinking=not start,
        **start,
    )
    config = GenerationConfig(batch_size=1, use_random_seed=False, audio_format="wav")
    # MLX's DiT ignores cover_noise_strength, so every step would sound the same: a take from a
    # take runs on the PyTorch DiT.
    mlx = dit.use_mlx_dit
    if start:
        dit.use_mlx_dit = False
    with tempfile.TemporaryDirectory() as folder:
        try:
            result = generate_music(dit, lm, params, config, save_dir=folder)
        finally:
            dit.use_mlx_dit = mlx
        if not result.success:
            raise RuntimeError(result.error or result.status_message)
        take = result.audios[0]
        # ACE-Step writes 48 kHz stereo; the studio reads 16-bit PCM.
        import soundfile

        soundfile.write(request["out"], take["tensor"].cpu().T.numpy(), take["sample_rate"], subtype="PCM_16")
        return int(take["params"].get("seed", request["seed"]))


def serve(card_errors: bool = False) -> None:
    """Makes a take for each request line. With `card_errors` (a PC) an error is named by its type,
    so running out of the card's memory can be told apart, and the worker says it is going and
    ends, which gives the card its memory back."""
    for line in sys.stdin:
        if not line.strip():
            continue
        request = json.loads(line)
        try:
            answer({"id": request["id"], "seed": make(request)})
        except Exception as error:  # report it to the studio
            if card_errors:
                message = f"{type(error).__name__}: {error}"
                answer({"id": request["id"], "error": message, "restart": True})
                return
            # Keep serving.
            answer({"id": request["id"], "error": str(error) or type(error).__name__})


if __name__ == "__main__":
    serve()
