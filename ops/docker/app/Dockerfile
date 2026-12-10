# syntax=docker/dockerfile:1
# Laravel API image: PHP-FPM for `app`, and the same image runs `queue`, `scheduler` and `migrate`.
# Build from the repo root: docker build -f ops/docker/app/Dockerfile .
# Base images pinned by digest (refresh via Dependabot or by hand in a PR).

FROM php:8.5-fpm-alpine@sha256:51414d5291758fe27f58a64c7e8a078465d32cc7dcef7bda803f5b36019802e0 AS base
# OPcache is built into PHP 8.5; only the other extensions are compiled here. gd re-encodes uploaded screenshots (ADR 0028).
# apk upgrade: pick up Alpine security fixes released after the base image digest (Trivy gate in CI).
# APK_REFRESH (the build date, set by CI) changes daily, so the layer cache never keeps an old `apk upgrade`.
ARG APK_REFRESH=unset
RUN set -eux; \
    echo "apk refresh: ${APK_REFRESH}"; \
    apk upgrade --no-cache; \
    apk add --no-cache icu-libs libpq libpng libjpeg-turbo libwebp; \
    apk add --no-cache --virtual .build-deps $PHPIZE_DEPS icu-dev postgresql-dev linux-headers libpng-dev libjpeg-turbo-dev libwebp-dev; \
    docker-php-ext-configure gd --with-jpeg --with-webp; \
    docker-php-ext-install -j"$(nproc)" intl pcntl pdo_pgsql gd; \
    apk del .build-deps; \
    rm -rf /tmp/* /usr/src/php*
WORKDIR /var/www/html

FROM base AS vendor
COPY --from=composer:2@sha256:5b2137f112f939a92788ceb5e55f54859d9dbf467a44037cf7760bdda949f365 /usr/bin/composer /usr/bin/composer
ARG COMPOSER_PREFER=--prefer-dist
COPY backend/composer.json backend/composer.lock ./
RUN composer install --no-dev --no-interaction --no-progress ${COMPOSER_PREFER} --no-scripts --no-autoloader
COPY backend/ ./
RUN composer dump-autoload --no-dev --optimize --classmap-authoritative \
    && rm -f bootstrap/cache/*.php

FROM base AS runtime
ARG APP_VERSION=0.0.0
ENV APP_ENV=production \
    APP_DEBUG=false \
    APP_VERSION=${APP_VERSION} \
    LOG_CHANNEL=stderr
COPY ops/docker/app/php.ini /usr/local/etc/php/conf.d/zz-app.ini
COPY ops/docker/app/fpm.conf /usr/local/etc/php-fpm.d/zz-app.conf
COPY ops/docker/app/entrypoint.sh /usr/local/bin/app-entrypoint
COPY --from=vendor --chown=root:root /var/www/html /var/www/html
# Code is read-only for the runtime user; only storage/ and bootstrap/cache/ are writable.
RUN chmod 0755 /usr/local/bin/app-entrypoint \
    && chown -R www-data:www-data storage bootstrap/cache
USER www-data
EXPOSE 9000
ENTRYPOINT ["app-entrypoint"]
CMD ["app"]
