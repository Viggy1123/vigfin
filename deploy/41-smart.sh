#!/bin/sh
# Starts the picks service next to nginx, and again if it ever stops. Without it the TV apps only miss those rows.
(
  while :; do
    su -s /bin/sh nginx -c 'exec node --max-old-space-size=256 /opt/smart/server.mjs'
    sleep 2
  done
) &
