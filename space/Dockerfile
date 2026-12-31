FROM ghcr.io/astral-sh/uv:0.12.17 AS uv
FROM python:3.12-slim-bookworm
COPY --from=uv /uv /usr/local/bin/uv
RUN apt-get update && apt-get install -y --no-install-recommends postgresql-15 && rm -rf /var/lib/apt/lists/* && useradd -m -u 1000 guest
WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev
COPY runtime.py policy.py policy.toml settings.py gateway.py schema.sql audit.py public_demo.py ./
COPY space/ ./space/
ENV PATH="/app/.venv/bin:/usr/lib/postgresql/15/bin:$PATH" PYTHONDONTWRITEBYTECODE=1
USER guest
CMD ["bash","space/start.sh"]
