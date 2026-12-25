FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    HF_HOME=/code/.hf-cache \
    MODEL_ID=onnx-community/wav2vec2-lv-60-espeak-cv-ft-ONNX \
    MODEL_FILE=onnx/model_uint8.onnx \
    ALLOWED_ORIGINS=https://nola-study.vercel.app,http://localhost:3000,http://127.0.0.1:3000

WORKDIR /code

COPY requirements.txt /code/requirements.txt
RUN pip install --no-cache-dir -r /code/requirements.txt

# Pre-fetch and verify at build time that CPU onnxruntime can execute the selected ONNX graph.
COPY select_model.py /code/select_model.py
RUN python /code/select_model.py

COPY main.py /code/main.py

# Non-root runtime for HF Spaces best practice
RUN useradd -m -u 1000 user && chown -R user:user /code
USER user

EXPOSE 7860
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "7860", "--no-access-log"]
