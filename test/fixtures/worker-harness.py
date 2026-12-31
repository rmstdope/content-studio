"""Runs a worker of worker/ with stand-ins for its model libraries, for localWorkers.test.ts.

Usage: worker-harness.py <worker.py> <log>. The worker reads its requests from stdin as usual. Each
import of a stand-in library is logged with HF_HUB_OFFLINE as it stood then, and each model load
with what was asked for, and each take's diffusion steps, one JSON object per line of <log>.
With FAIL_LOAD set, every model load raises instead.
"""

import importlib.abc
import importlib.machinery
import json
import os
import runpy
import sys
from types import SimpleNamespace
from unittest.mock import DEFAULT, MagicMock

worker, log = sys.argv[1], sys.argv[2]
LIBRARIES = {"librosa", "numpy", "torch", "soundfile", "transformers", "mlx_vlm", "stable_audio_3", "stable_audio_tools", "einops", "acestep", "PIL"}
LOADERS = {"from_pretrained", "load", "load_config", "initialize", "initialize_service", "load_ckpt_state_dict"}


def record(entry: dict) -> None:
    with open(log, "a") as file:
        file.write(json.dumps(entry) + "\n")


class Stub(MagicMock):
    def _get_child_mock(self, **kwargs):
        child = Stub(**kwargs)
        name = kwargs.get("name")
        owner = self.__dict__.get("path", "")
        child.__dict__["path"] = f"{owner}.{name}" if name and name != "()" else owner
        if name in LOADERS and not owner.startswith("librosa"):

            def load(*args, **options):
                if os.environ.get("FAIL_LOAD"):
                    raise RuntimeError("the model could not be loaded")
                record({"load": child.__dict__["path"], "what": args[0] if args else None})
                # ACE-Step's two loads answer how it went, and are told where the model goes.
                if name in {"initialize_service", "initialize"}:
                    keys = ("device", "backend", "offload_to_cpu", "offload_dit_to_cpu", "use_mlx_dit")
                    record({"init": name, **{k: options[k] for k in keys if k in options}})
                    return ("out of memory", False) if os.environ.get("FAIL_INIT") else ("ready", True)
                return (MagicMock(), MagicMock()) if owner == "mlx_vlm" else Stub()

            child.side_effect = load
        # What a checking model is told when it writes an answer.
        if name == "generate":

            def generate(*args, **options):
                if "max_new_tokens" in options:
                    record({"penalty": options.get("repetition_penalty")})
                return DEFAULT

            child.side_effect = generate
        # Which chip a take's diffusion runs on.
        if name == "generate_diffusion_cond":

            def diffuse(*args, **options):
                record({"device": options.get("device")})
                return DEFAULT

            child.side_effect = diffuse
        # librosa's answers that a worker unpacks into two.
        if name in {"load", "beat_track"} and owner.startswith("librosa"):
            child.side_effect = lambda *args, **options: (Stub(), Stub())
        return child


class Stand(importlib.abc.MetaPathFinder, importlib.abc.Loader):
    def find_spec(self, name, path=None, target=None):
        if name.split(".")[0] in LIBRARIES:
            return importlib.machinery.ModuleSpec(name, self, is_package=True)
        return None

    def create_module(self, spec):
        if "." not in spec.name:
            record({"import": spec.name, "offline": os.environ.get("HF_HUB_OFFLINE")})
        module = Stub()
        module.__dict__["path"] = spec.name
        module.__path__ = []
        # The library's own names for its repositories, under an alias no worker could guess.
        if spec.name == "stable_audio_3.model_configs":
            repo = SimpleNamespace(repo_id="stabilityai/stable-audio-3-small-sfx")
            module.__dict__["models"] = {"sfx-alias": repo}
        # ACE-Step's settings for a take, where the number of steps it is made at is told.
        if spec.name == "acestep.inference":
            module.__dict__["GenerationParams"] = lambda **params: record(
                {"steps": params["inference_steps"]}
            )
        return module

    def exec_module(self, module):
        pass


sys.meta_path.insert(0, Stand())
sys.path.insert(0, os.path.dirname(os.path.abspath(worker)))
runpy.run_path(worker, run_name="__main__")
