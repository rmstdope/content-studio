"""Runs the TRELLIS.2 Mac port's generator without its background remover.

The port loads RMBG-2.0, which is licensed for non-commercial use only. Images given to this
script must already have a transparent background (see cut_out.py), so the remover is replaced
by one that refuses to run. Usage, with the port's own Python:

    python trellis_generate.py <path to trellis-mac> <image.png> [the generator's options]
"""

import os
import runpy
import sys


class NoBackgroundRemover:
    def __init__(self, *_args: object, **_kwargs: object) -> None:
        pass

    def to(self, _device: object) -> "NoBackgroundRemover":
        return self

    def cpu(self) -> "NoBackgroundRemover":
        return self

    def cuda(self) -> "NoBackgroundRemover":
        return self

    def __call__(self, _image: object) -> object:
        raise RuntimeError("The image has no transparent background; run cut_out.py on it first.")


def main() -> None:
    port = os.path.abspath(sys.argv[1])
    sys.path.insert(0, os.path.join(port, "TRELLIS.2"))
    os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")
    os.environ.setdefault("ATTN_BACKEND", "sdpa")
    os.environ.setdefault("SPARSE_ATTN_BACKEND", "sdpa")
    try:
        import flex_gemm  # noqa: F401

        os.environ.setdefault("SPARSE_CONV_BACKEND", "flex_gemm")
    except (ImportError, RuntimeError):
        os.environ.setdefault("SPARSE_CONV_BACKEND", "none")
    from trellis2.pipelines import rembg

    for name in dir(rembg):
        if isinstance(getattr(rembg, name), type):
            setattr(rembg, name, NoBackgroundRemover)
    sys.argv = [os.path.join(port, "generate.py")] + sys.argv[2:]
    os.chdir(port)
    runpy.run_path(sys.argv[0], run_name="__main__")


if __name__ == "__main__":
    main()
