# ---- build ----
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

# ---- serve ----
FROM nginx:1.27-alpine
RUN apk add --no-cache nodejs
COPY deploy/nginx.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist /usr/share/nginx/html
# watch parties: started next to nginx by its entrypoint
COPY --from=build /app/dist-party/server.mjs /opt/party/server.mjs
COPY --chmod=755 deploy/40-watch-party.sh /docker-entrypoint.d/40-watch-party.sh
# picks for the TV apps: the same way
COPY --from=build /app/dist-smart/server.mjs /opt/smart/server.mjs
COPY --chmod=755 deploy/41-smart.sh /docker-entrypoint.d/41-smart.sh
ENV JELLYFIN_URL=http://192.168.86.27:8096 \
    SEERR_URL=http://192.168.86.27:5055 \
    LAN_ORIGIN=http://192.168.86.27:8097 \
    PUBLIC_ORIGIN=
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1/healthz || exit 1
