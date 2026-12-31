FROM node:24-bookworm-slim AS ui
WORKDIR /ui
ENV NEXT_TELEMETRY_DISABLED=1
COPY web/package*.json ./
RUN npm ci
COPY web/ ./
RUN NEXT_PUBLIC_DOCKER=1 npm run build
FROM ghcr.io/astral-sh/uv:0.12.17 AS uv
FROM python:3.12-slim
COPY --from=uv /uv /usr/local/bin/uv
WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev && useradd --create-home guard && mkdir /data && chown guard /data
COPY runtime.py settings.py policy.toml policy.py gateway.py audit.py schema.sql ./
COPY --from=ui /ui/out/ web/out/
ENV PATH="/app/.venv/bin:$PATH" AG_DATA=/data PYTHONDONTWRITEBYTECODE=1
USER guard
CMD ["sh","-c","python runtime.py && exec uvicorn gateway:app --host 0.0.0.0 --port 8765 --no-access-log"]
