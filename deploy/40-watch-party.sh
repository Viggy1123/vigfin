#!/bin/sh
# Starts the watch party service next to nginx, and again if it ever stops. Without it the rest of Vigfin still works.
mkdir -p /data && chown nginx:nginx /data
(
  while :; do
    PARTY_FILE=/data/parties.json su -s /bin/sh nginx -c 'exec node --max-old-space-size=128 /opt/party/server.mjs'
    sleep 2
  done
) &
