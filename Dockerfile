FROM node:22-bookworm-slim AS ui
WORKDIR /ui
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build
FROM mcr.microsoft.com/azurelinux/base/python:3.12
ENTRYPOINT []
USER root
WORKDIR /app
RUN . /etc/os-release && test "$ID" = azurelinux && test "$VERSION_ID" = 3.0 && \
    tdnf upgrade -y && tdnf clean all
# Update the installer seeded by venv before resolving application packages.
COPY infra/api-bootstrap.txt /tmp/api-bootstrap.txt
RUN python3 -m venv /opt/venv && \
    /opt/venv/bin/python -m pip install --no-cache-dir --only-binary=:all: --no-deps \
    --require-hashes -r /tmp/api-bootstrap.txt && /opt/venv/bin/python -m pip --version
ENV PATH="/opt/venv/bin:$PATH" PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 PIP_DISABLE_PIP_VERSION_CHECK=1
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY backend backend
COPY alembic.ini .
COPY fixtures fixtures
COPY --from=ui /ui/dist frontend/dist
RUN mkdir /data && chown 10001:10001 /data && chmod -R a-w /app
USER 10001
ENV APP_MODE=synthetic DATABASE_URL=sqlite:////data/demo.db
EXPOSE 8000
CMD ["sh","-c","python -m alembic upgrade head && python -m backend.seed && exec uvicorn backend.main:app --host 0.0.0.0 --port 8000"]
