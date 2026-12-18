# One container: two fnn testnet nodes plus the Styca server, run by a small
# supervisor script. Node data, keys and the ledger live on the /data volume.

# The official node image, through Google's Docker Hub mirror (avoids Hub pull limits).
ARG NODE_IMAGE=mirror.gcr.io/library/node:22-bookworm-slim

FROM ${NODE_IMAGE} AS build
WORKDIR /app
COPY package.json package-lock.json ./
# extra_ca is an optional build secret for builds behind a TLS proxy; normal builds skip it.
RUN --mount=type=secret,id=extra_ca,required=false \
  if [ -f /run/secrets/extra_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/extra_ca; fi; \
  npm ci --no-audit --no-fund
COPY . .
RUN npm run build

FROM ${NODE_IMAGE}
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl openssl \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
# Download fnn v0.10.1 and refuse to build if the binary checksum is wrong.
COPY scripts/fiber/lib.sh scripts/fiber/make-config.sh scripts/fiber/
RUN --mount=type=secret,id=extra_ca,required=false \
  if [ -f /run/secrets/extra_ca ]; then export CURL_CA_BUNDLE=/run/secrets/extra_ca; fi; \
  bash -c 'source scripts/fiber/lib.sh && fetch_fnn /opt/fnn' && /opt/fnn/fnn --version
COPY --from=build /app/dist ./dist
COPY server/src ./server/src
COPY scripts/fiber ./scripts/fiber
COPY scripts/hosted ./scripts/hosted
COPY package.json ./
ENV NODE_ENV=production \
    PORT=8080 \
    STYCA_DATA_DIR=/data \
    FNN_BIN=/opt/fnn
EXPOSE 8080
CMD ["bash", "scripts/hosted/start.sh"]
