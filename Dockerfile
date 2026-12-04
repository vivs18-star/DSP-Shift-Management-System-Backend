# =========================
# Build Stage
# =========================
FROM node:20-slim AS builder

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    build-essential \
    python3 \
    git \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json ./
RUN npm pkg delete scripts.prepare && npm install --legacy-peer-deps

COPY . .

RUN npm run build

# =========================
# Runtime Stage
# =========================
FROM node:20-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    curl \
    unzip \
    ca-certificates \
    dumb-init \
    jq \
    && rm -rf /var/lib/apt/lists/*

# Install AWS CLI v2
RUN curl -sSL "https://awscli.amazonaws.com/awscli-exe-linux-x86_64.zip" -o awscliv2.zip \
    && unzip -q awscliv2.zip \
    && ./aws/install \
    && rm -rf aws awscliv2.zip

# RDS CA bundle, so the API verifies the database certificate
# (rejectUnauthorized: true). Production refuses to boot without it.
RUN mkdir -p /etc/ssl/rds \
    && curl -fsSL "https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem" \
       -o /etc/ssl/rds/global-bundle.pem \
    && grep -q "BEGIN CERTIFICATE" /etc/ssl/rds/global-bundle.pem \
    && chmod 0644 /etc/ssl/rds/global-bundle.pem
ENV DB_SSL_CA_PATH=/etc/ssl/rds/global-bundle.pem

WORKDIR /app

COPY package.json ./
RUN npm pkg delete scripts.prepare && npm install --omit=dev --legacy-peer-deps && npm cache clean --force && npm i -g pm2

COPY --from=builder /app/dist ./dist
COPY ecosystem.config.js ./ecosystem.config.js
COPY --chown=node:node docker-entrypoint.sh ./docker-entrypoint.sh

ENV UV_THREADPOOL_SIZE=8
ENV NODE_OPTIONS="--max-old-space-size=1536"

RUN chmod +x ./docker-entrypoint.sh \
    && mkdir -p uploads logs \
    && chown -R node:node /app

ARG BRANCH_NAME=testing
ENV BRANCH_NAME=${BRANCH_NAME}

USER node

EXPOSE 3000

ENTRYPOINT ["dumb-init", "--"]

CMD ["/app/docker-entrypoint.sh"]
