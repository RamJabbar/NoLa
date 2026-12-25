"""Build-time ONNX graph selector & CPU compatibility verifier for NoLa Prana."""

import os
import pathlib

import onnxruntime as ort
from huggingface_hub import hf_hub_download

MODEL_ID = os.environ.get("MODEL_ID", "onnx-community/wav2vec2-lv-60-espeak-cv-ft-ONNX")
CANDIDATES = [
    "onnx/model_uint8.onnx",
    "onnx/model_quantized.onnx",
    "onnx/model.onnx",
]


def main() -> None:
    hf_hub_download(MODEL_ID, "vocab.json")
    hf_hub_download(MODEL_ID, "config.json")

    chosen = None
    for candidate in CANDIDATES:
        try:
            print(f"[select_model] Trying {candidate}...", flush=True)
            path = hf_hub_download(MODEL_ID, candidate)
            opts = ort.SessionOptions()
            opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_BASIC
            ort.InferenceSession(path, sess_options=opts, providers=["CPUExecutionProvider"])
            chosen = candidate
            print(f"[select_model] VERIFIED CPU-COMPATIBLE GRAPH: {candidate}", flush=True)
            break
        except Exception as exc:
            print(f"[select_model] REJECTED {candidate}: {type(exc).__name__}: {exc}", flush=True)

    if not chosen:
        raise RuntimeError("No CPU-compatible ONNX model graph found.")

    pathlib.Path("/code/.selected_model").write_text(chosen, encoding="utf-8")


if __name__ == "__main__":
    main()
