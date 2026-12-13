#!/usr/bin/env bash
set -Eeuo pipefail
release="${1:?Release ID required}"
[[ "$release" =~ ^[0-9]{8}-[0-9]{6}$ ]] || exit 64
live='/root/DfusReuven-live'
previous="/root/DfusReuven-live.rollback-$release"
failed="/root/DfusReuven-live.failed-$release"
backup="/root/dfus-reuven-deployments/$release"
[[ "$(realpath "$previous")" == "$previous" && -f "$backup/rollback-process.json" && ! -e "$failed" ]] || exit 64
pm2 delete dfus-reuven-live > /dev/null 2>&1 || true
if [[ -d "$live" ]]; then mv "$live" "$failed"; fi
mv "$previous" "$live"
pm2 start "$backup/rollback-process.json" > /dev/null
for attempt in {1..30}; do
  if curl -fsS --max-time 3 http://127.0.0.1:3106/ > /dev/null; then break; fi
  [[ "$attempt" != 30 ]] || exit 71
  sleep 1
done
pm2 save > /dev/null
echo "ROLLBACK_OK $release"
