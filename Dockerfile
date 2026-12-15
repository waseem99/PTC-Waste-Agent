FROM node:22-bookworm-slim AS ui
WORKDIR /ui
COPY frontend/package.json ./
RUN npm install --no-audit --no-fund
COPY frontend/ ./
RUN npm run build
FROM python:3.12-slim
WORKDIR /app
COPY infra/patch-runtime.sh /tmp/patch-runtime.sh
RUN sh /tmp/patch-runtime.sh && rm /tmp/patch-runtime.sh
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY backend backend
COPY alembic.ini .
COPY fixtures fixtures
COPY --from=ui /ui/dist frontend/dist
RUN mkdir /data && chown 10001:10001 /data
# Application files remain root-owned; only demo database directory is writable.
USER 10001
ENV PYTHONDONTWRITEBYTECODE=1 APP_MODE=synthetic DATABASE_URL=sqlite:////data/demo.db
EXPOSE 8000
CMD ["sh","-c","python -m alembic upgrade head && python -m backend.seed && exec uvicorn backend.main:app --host 0.0.0.0 --port 8000"]
