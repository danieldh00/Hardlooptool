# syntax=docker/dockerfile:1
# Web image: Caddy serves the built Vue SPA and forwards /api, /sanctum and /up to PHP-FPM (`app`).
# Build from the repo root: docker build -f ops/docker/web/Dockerfile .

FROM node:24-alpine@sha256:c20202e30389495313c0525dea9595a486ff2b09dda6bdf40bf95706e2498a54 AS build
WORKDIR /build
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build-only

# Caddy is rebuilt from source so Go dependencies can be bumped ahead of the official image
# (Trivy gate). Keep CADDY_VERSION equal to the runtime image's version; drop the --replace
# lines once the official image ships the fixed module versions.
FROM caddy:2-builder-alpine@sha256:86e132d1d6db8850352b2dbc15f82a4cb25363ac305ee41e11405873e5931f37 AS caddy
ARG CADDY_VERSION=v2.11.9
# XCADDY_SETCAP=0: the builder image would add cap_net_bind_service=+ep, which cannot exec under
# cap_drop ALL + no-new-privileges (port 8080 needs no capability).
RUN XCADDY_SETCAP=0 xcaddy build ${CADDY_VERSION} --output /usr/bin/caddy \
    --replace golang.org/x/net=golang.org/x/net@v0.62.0 \
    --replace github.com/klauspost/compress=github.com/klauspost/compress@v1.20.2

FROM caddy:2-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0 AS runtime
# Pick up Alpine security fixes released after the base image digest (Trivy gate in CI).
# APK_REFRESH (the build date, set by CI) changes daily, so the layer cache never keeps an old `apk upgrade`.
ARG APK_REFRESH=unset
RUN echo "apk refresh: ${APK_REFRESH}" && apk upgrade --no-cache
COPY --from=caddy /usr/bin/caddy /usr/bin/caddy
COPY ops/docker/web/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /build/dist /srv
# Caddy needs a writable data/config dir; run unprivileged on a high port (TLS is done by Cloudflare).
RUN mkdir -p /data /config && chown -R 1000:1000 /data /config
ENV XDG_DATA_HOME=/data XDG_CONFIG_HOME=/config
USER 1000:1000
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD wget -qO /dev/null http://127.0.0.1:8080/healthz || exit 1
