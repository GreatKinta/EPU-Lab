FROM python:3.12-slim AS base-deps
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
COPY requirements.lock .
RUN --mount=type=cache,target=/root/.cache/pip pip install -r requirements.lock
RUN useradd --create-home labchain && mkdir -p /data/uploads /data/ocr && chown -R labchain:labchain /data /app

FROM base-deps AS base
COPY --chown=labchain:labchain . .
USER labchain
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--limit-concurrency", "100", "--timeout-keep-alive", "30"]

FROM base-deps AS ocr-deps
COPY requirements-ocr.lock .
RUN --mount=type=cache,target=/root/.cache/pip pip install torch==2.15.0+cpu torchvision==0.29.2+cpu --index-url https://download.pytorch.org/whl/cpu && pip install -r requirements-ocr.lock

FROM ocr-deps AS ocr
COPY --chown=labchain:labchain . .
ENV EASYOCR_MODULE_PATH=/data/ocr
USER labchain
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--limit-concurrency", "100", "--timeout-keep-alive", "30"]
