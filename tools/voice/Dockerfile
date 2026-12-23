FROM python:3.12-slim-trixie
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg libsndfile1 && rm -rf /var/lib/apt/lists/*
COPY --from=ghcr.io/astral-sh/uv:0.11 /uv /usr/local/bin/
COPY requirements.txt /tmp/
RUN uv pip install --system --no-cache --torch-backend cu126 -r /tmp/requirements.txt
ENV HF_HOME=/models HOME=/tmp ARKADY_VOICE_HOST=0.0.0.0 PYTHONUNBUFFERED=1
COPY serve.py /srv/tools/voice/serve.py
USER 1000:1000
CMD ["python", "/srv/tools/voice/serve.py"]
