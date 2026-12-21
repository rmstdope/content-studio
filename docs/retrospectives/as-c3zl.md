# as-c3zl — the matching model was never recognised, and its worker never ran

## A fake that invented the model's files

**What happened.** The delivery (#899) judged the CLAP download by `.safetensors` weights.
`laion/clap-htsat-unfused` publishes only `pytorch_model.bin`, so no real machine ever ranked a
take. The test faked a `model.safetensors`, so it passed. Behind it, the worker failed on every
take with the current transformers (`get_text_features` returns an output object, not a tensor).

**Why.** The fake download was written from the code's assumption, not from the repository's file
list, and the worker was never run: the delivery noted the live run as not done and merged.

**Cost.** A failed verification and a second pass.

**Prevent by.** In the producer's plan for a new local model: fake its download with the file names
the repository publishes, and run the worker once against the real model before delivery, or ask
the navigator for the download rather than shipping it unrun.

**Seen before.** Not found.

## A live run of a worker wrote to the shared model cache

**What happened.** Running the worker before it passed `local_files_only` made transformers fetch a
converted `model.safetensors` (about 0.6 GB) into the Hugging Face cache, beside the download.

**Why.** For a repository with only `.bin` weights, transformers looks for a converted copy.

**Cost.** About 0.6 GB of disk, left in place.

**Prevent by.** Load with `local_files_only=True` in every worker whose model is downloaded outside
the studio (`worker/measure_take.py` does not).

**Seen before.** Not found.
