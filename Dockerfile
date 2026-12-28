# syntax=docker/dockerfile:1

# --------------------------------------------------------------------------- #
# Stage 1: build the web interface
# --------------------------------------------------------------------------- #
FROM node:20-alpine AS web

WORKDIR /src

COPY . .

# The interface is built from frontend/ when its sources are present. Without
# them the stage produces an empty static directory and the image still ships
# the API, which answers /api/* and reports frontend_not_built on /.
RUN set -e; \
    mkdir -p /src/static; \
    if [ -f frontend/package.json ]; then \
      cd frontend; \
      npm ci; \
      npm run build; \
      cp -r dist/. /src/static/; \
    fi


# --------------------------------------------------------------------------- #
# Stage 2: the runtime image: the JSON API and the built web interface
# --------------------------------------------------------------------------- #
FROM python:3.11-slim AS runtime

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app

# Bounded ranges in requirements.txt let pip pick the release that has wheels
# for the interpreter in the image.
COPY backend/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

COPY backend/app ./app
COPY --from=web /src/static ./static

# The service keeps datasets in memory and never writes to disk, so it runs as
# an unprivileged user.
RUN useradd --system --uid 10001 --create-home --shell /usr/sbin/nologin appuser \
    && chown -R appuser:appuser /app
USER appuser

EXPOSE 8000

HEALTHCHECK --interval=10s --timeout=3s --start-period=10s --retries=5 \
  CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/api/health').status==200 else 1)"

# One worker: the dataset store lives in process memory.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1"]
