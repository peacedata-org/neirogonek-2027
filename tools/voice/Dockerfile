# Движок Qwen3-TTS: программа на C++, собираем сами под свою видеокарту
FROM nvidia/cuda:12.9.2-devel-ubuntu22.04 AS engine
# 86: поколение RTX 30. Для другой карты своё число, список в docs/DOCKER.md движка
ARG ARCH=86
RUN apt-get update -qq && apt-get install -y -qq --no-install-recommends git ca-certificates cmake g++ make >/dev/null
WORKDIR /build
RUN git init -q . && git remote add origin https://github.com/ServeurpersoCom/qwentts.cpp.git \
  && git fetch -q --depth 1 origin f7e9ad57e01b2fb6a3f55785d683e09a19cc0153 && git checkout -q FETCH_HEAD \
  && git submodule update -q --init --recursive --depth 1
# Память под реплику до 1024 шагов вместо 4096: наши короткие, а видеокарта общая
RUN sed -i 's/head_dim, 4096, pt->max_batch/head_dim, 1024, pt->max_batch/' src/pipeline-tts.cpp && grep -q 'head_dim, 1024, pt->max_batch' src/pipeline-tts.cpp
RUN cmake -B out -DGGML_CUDA=ON -DGGML_NATIVE=OFF -DGGML_BACKEND_DL=ON -DGGML_CPU_ALL_VARIANTS=ON -DCMAKE_BUILD_TYPE=Release \
  -DCMAKE_CUDA_COMPILER=/usr/local/cuda/bin/nvcc -DCMAKE_CUDA_ARCHITECTURES=$ARCH \
  -DCMAKE_EXE_LINKER_FLAGS="-L/usr/local/cuda/lib64/stubs -lcuda" -DCMAKE_SHARED_LINKER_FLAGS="-L/usr/local/cuda/lib64/stubs -lcuda" >/dev/null \
  && cmake --build out --target tts-server -j8 && (cmake --build out -j8 >/dev/null || true)
RUN mkdir /engine && cp -P out/tts-server $(find out -name '*.so*') /engine/ \
  && cp -PL /usr/local/cuda/lib64/libcudart.so.12 /usr/local/cuda/lib64/libcublas.so.12 /usr/local/cuda/lib64/libcublasLt.so.12 /engine/

FROM python:3.12-slim-trixie
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg libgomp1 && rm -rf /var/lib/apt/lists/*
COPY requirements.txt /tmp/
RUN pip install --no-cache-dir -r /tmp/requirements.txt
COPY --from=engine /engine /engine
ENV LD_LIBRARY_PATH=/engine ENGINE=/engine/tts-server MODELS=/models HOME=/tmp ARKADY_VOICE_HOST=0.0.0.0 PYTHONUNBUFFERED=1
COPY serve.py sound.py /srv/
USER 1000:1000
CMD ["python", "/srv/serve.py"]
