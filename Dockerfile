# La UI, como contenedor: se compila y se sirve estática.
#
# Two stages, and the split is not cosmetic. The build needs Node, pnpm, the
# TypeScript compiler and about three hundred megabytes of node_modules; the
# result is a directory of files. Shipping the second without the first is the
# whole point — the image that runs in production has no Node in it at all, and
# nothing that could execute anything.
#
# There is deliberately no dev server here. `vite dev` recompiles on every
# request, watches the filesystem, and serves unminified source with a
# websocket for hot reload attached; none of that is something to expose.
#
# Why nginx and not "any static server": the app needs two things a plain file
# server does not do. Its routing is client-side, so a deep link has to be
# answered with index.html rather than a 404. And it talks to the monitor over
# *relative* paths (`/api`, `/ws`) on purpose — see `vite.config.ts`: the dev
# proxy exists so the request stays same-origin, which is what avoids CORS and
# what keeps the monitor's own server in its no-login mode. The same has to be
# true here, so this image is that proxy in production.
#
#   docker build -t scrapper-ui .
#   docker run --rm -p 8080:8080 -e MONITOR_API=http://monitor:8467 scrapper-ui

# --------------------------------------------------------------------------- #
# Stage 1: build
# --------------------------------------------------------------------------- #
FROM node:22-bookworm-slim AS build

# corepack ships with Node and pins pnpm to whatever the lockfile was made
# with, rather than to whatever happens to be latest on the day of the build.
RUN corepack enable

WORKDIR /app

# The manifest and the lockfile on their own layer: installing dependencies is
# the slow half, and it should not happen again because a component changed.
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

COPY . .

# The git tag that triggered this build, passed in by CI (see
# .github/workflows/docker.yml). `VITE_` is the prefix Vite embeds into the
# client bundle at build time — anything without it stays server-only and
# would just be missing from `import.meta.env`. Defaults to "dev" so a local
# `docker build` without --build-arg still produces something to show.
ARG APP_VERSION=dev
ENV VITE_APP_VERSION=$APP_VERSION

# `pnpm build` is `tsc -b && vite build`: the type check is part of it on
# purpose, so an image cannot be produced from source that does not compile.
RUN pnpm build

# --------------------------------------------------------------------------- #
# Stage 2: serve
# --------------------------------------------------------------------------- #
# nginx's own unprivileged image rather than the usual one plus a `USER` line.
# The difference is not the user, it is everywhere the master process writes:
# the pid file, /var/cache/nginx, and /etc/nginx/conf.d -- which the entrypoint
# has to write, because that is where it renders the template below. Adding
# `USER nginx` to the standard image gets a container that boots, fails to
# render its own config, and restarts for ever on
# `open() "/run/nginx.pid" failed (13: Permission denied)`. This image is the
# same nginx with all of that already pointed somewhere writable, and it
# listens on 8080 for the same reason: nothing under 1024 can be bound without
# the privilege that has been dropped.
FROM nginxinc/nginx-unprivileged:1.27-alpine AS runtime

# A template rather than a finished config, because one value in it is not
# known until the container starts: where the monitor is. nginx's own
# entrypoint expands ${...} in /etc/nginx/templates/*.template into
# /etc/nginx/conf.d/ before it starts.
COPY --from=build /app/dist /usr/share/nginx/html
COPY docker/nginx.conf.template /etc/nginx/templates/default.conf.template

# Where the monitor is, in Docker's terms.
#
# Not "localhost", and this is the mistake worth spelling out: inside a
# container, localhost is *that container*. The browser's localhost is the
# host machine, and neither of them is the monitor. On a compose network the
# monitor's address is its service name.
ENV MONITOR_API=http://monitor:8467 \
    NGINX_PORT=8080

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD wget -q -O /dev/null http://127.0.0.1:8080/ || exit 1
