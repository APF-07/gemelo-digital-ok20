FROM node:24-bookworm-slim

ENV PATH="/opt/ok20/bin:${PATH}" \
    PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1

RUN apt-get update \
    && apt-get install -y --no-install-recommends python3-venv ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && python3 -m venv /opt/ok20 \
    && npm install --global --omit=dev --no-audit --no-fund node-red@5.0.6

WORKDIR /srv/ok20
COPY requirements.txt .
RUN python -m pip install --no-cache-dir -r requirements.txt
COPY app.py modelo_celda.py iniciar_capa2.py servidor_render.py ./
COPY templates/ ./templates/
COPY static/ ./static/
COPY --chown=node:node node-red/settings.js node-red/ok20.json ./node-red/

USER node
EXPOSE 10000
CMD ["python", "servidor_render.py"]
