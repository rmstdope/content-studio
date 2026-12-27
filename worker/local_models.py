"""The one loader of the local models the person downloads (the table: models.json, beside this).

Import it before any model library: it takes the Hugging Face libraries offline, which they read
when they are imported, so a worker only ever reads what is on this computer and never fetches.
The studio judges what "on this computer" means from the same table (src/core/localModels.ts).
"""

import json
import os

os.environ["HF_HUB_OFFLINE"] = "1"
os.environ["TRANSFORMERS_OFFLINE"] = "1"

with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "models.json")) as file:
    TABLE = json.load(file)
loaded: dict = {}


def load(name: str, read):
    """The model `name` of the table: `read(repository)` on the first call, what it gave after that."""
    if name not in loaded:
        loaded[name] = read(TABLE[name]["repo"])
    return loaded[name]
