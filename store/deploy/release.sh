#!/usr/bin/env bash
set -Eeuo pipefail
release="${1:?Release ID required}"
[[ "$release" =~ ^[0-9]{8}-[0-9]{6}$ ]] || exit 64
stage="/root/DfusReuven-store.stage-$release"
live="/root/DfusReuven-live"
previous="/root/DfusReuven-live.rollback-$release"
backup="/root/dfus-reuven-deployments/$release"
store="/var/lib/dfus-reuven/store"
archive="/tmp/dfus-store-$release.tar.gz"
[[ "$(realpath "$stage")" == "$stage" && "$live" == '/root/DfusReuven-live' && ! -e "$previous" ]] || exit 64
exec 9>/var/lock/dfus-reuven-deploy.lock
flock -n 9 || { echo 'Another deployment is running'; exit 75; }
umask 077
mkdir -p "$backup" "$store/uploads"
preview_name=''
swapped=0
success=0
cleanup() {
  result=$?
  [[ -z "$preview_name" ]] || pm2 delete "$preview_name" > /dev/null 2>&1 || true
  if [[ "$success" != 1 && "$swapped" == 1 ]]; then
    echo 'Activation failed; restoring previous release'
    bash "$backup/rollback.sh" "$release" || echo 'ROLLBACK_FAILED: inspect PM2 immediately'
  fi
  exit "$result"
}
trap cleanup EXIT
[[ -d "$live" ]] || { echo 'Current live root missing'; exit 66; }
[[ "$(node -p 'Number(process.versions.node.split(".")[0])')" -ge 22 ]] || exit 65
pm2 jlist > "$backup/pm2-before.json"
cp -a /etc/nginx/sites-available/dfusreuven.co.il.conf "$backup/nginx-before.conf"
cp -a "$stage/deploy/rollback.sh" "$backup/rollback.sh"
cp -a /var/lib/dfus-reuven/quotes "$backup/legacy-quotes"
if [[ -f "$store/store.json" ]]; then cp -a "$store" "$backup/store-before"; fi
node - "$backup" <<'NODE'
const fs=require('fs'),path=require('path');const dir=process.argv[2];
const old=JSON.parse(fs.readFileSync(path.join(dir,'pm2-before.json'),'utf8')).find(app=>app.name==='dfus-reuven-live');
if(!old || old.pm2_env.pm_cwd!=='/root/DfusReuven-live')throw Error('Unexpected live PM2 process');
const config={apps:[{name:old.name,script:old.pm2_env.pm_exec_path,args:old.pm2_env.args||[],cwd:old.pm2_env.pm_cwd,interpreter:old.pm2_env.exec_interpreter,env:old.pm2_env.env||{}}]};
fs.writeFileSync(path.join(dir,'rollback-process.json'),JSON.stringify(config),{mode:0o600});
NODE
sha256sum /var/lib/dfus-reuven/quotes/quotes.jsonl > "$backup/legacy-quotes.sha256"
cd "$stage"
node - <<'NODE'
const fs=require('fs'),crypto=require('crypto');const manifest=JSON.parse(fs.readFileSync('release-manifest.json','utf8'));
for(const file of manifest.files){const hash=crypto.createHash('sha256').update(fs.readFileSync(file.path)).digest('hex');if(hash!==file.sha256)throw Error('Manifest mismatch '+file.path);}
console.log('Manifest verified:',manifest.files.length,'files');
NODE
NODE_ENV=production npm test
if [[ -f /etc/dfus-reuven/app.env ]]; then set -a; source /etc/dfus-reuven/app.env; set +a; fi
export NODE_ENV=production HOST=127.0.0.1 DATA_DIR="$store" LEGACY_QUOTE_DIR=/var/lib/dfus-reuven/quotes PUBLIC_SITE_URL=https://www.dfusreuven.co.il RELEASE_ID="$release"
preview_port=''
for candidate in {3190..3199}; do
  if ! ss -ltn | awk '{print $4}' | grep -q ":$candidate$"; then preview_port="$candidate"; break; fi
done
[[ -n "$preview_port" ]] || { echo 'No free preview port'; exit 69; }
preview_name="dfus-reuven-preview-$release"
AUTOMATIONS=off PORT="$preview_port" pm2 start npm --name "$preview_name" --cwd "$stage" -- start > "$backup/preview-start.log"
for attempt in {1..20}; do
  if curl -fsS --max-time 3 "http://127.0.0.1:$preview_port/api/health" 2>/dev/null | grep -q '"mode":"production"'; then break; fi
  [[ "$attempt" != 20 ]] || exit 70
  sleep 1
done
curl -fsS --max-time 5 "http://127.0.0.1:$preview_port/" > "$backup/preview-home.html"
grep -q 'data-try2-grid' "$backup/preview-home.html"
for route in category.html product.html cart.html checkout.html orders.html contact.html help.html terms.html privacy.html accessibility.html robots.txt sitemap.xml; do curl -fsS --max-time 5 "http://127.0.0.1:$preview_port/$route" > /dev/null; done
[[ "$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$preview_port/api/admin/requests")" =~ ^(401|503)$ ]]
pm2 delete "$preview_name" > /dev/null; preview_name=''
mv "$live" "$previous"
swapped=1
mv "$stage" "$live"
pm2 delete dfus-reuven-live > /dev/null
PORT=3106 pm2 start npm --name dfus-reuven-live --cwd "$live" --time -- start > "$backup/start.log"
for attempt in {1..30}; do
  if curl -fsS --max-time 3 http://127.0.0.1:3106/api/health 2>/dev/null | grep -q "\"release\":\"$release\""; then break; fi
  [[ "$attempt" != 30 ]] || exit 71
  sleep 1
done
for attempt in {1..15}; do
  if curl -fsS --max-time 8 "https://www.dfusreuven.co.il/api/health?release=$release" | grep -q "\"release\":\"$release\""; then break; fi
  [[ "$attempt" != 15 ]] || exit 72
  sleep 1
done
curl -fsS --max-time 10 https://www.dfusreuven.co.il/ > "$backup/public-home.html"
grep -q 'data-try2-grid' "$backup/public-home.html"
expected="$(sha256sum "$live/assets/js/store.js" | cut -d' ' -f1)"
actual="$(curl -fsS --max-time 10 https://www.dfusreuven.co.il/assets/js/store.js | sha256sum | cut -d' ' -f1)"
[[ "$expected" == "$actual" ]] || { echo 'Public asset hash mismatch'; exit 73; }
sha256sum -c "$backup/legacy-quotes.sha256"
pm2 save > /dev/null
# the site-down alert every 5 minutes and the nightly data copy (deploy/watchdog.mjs, deploy/snapshot.mjs)
cron_path="$(dirname "$(command -v node)"):$(dirname "$(command -v pm2)"):/usr/local/bin:/usr/bin:/bin"
printf '%s\n' 'SHELL=/bin/bash' "PATH=$cron_path" "DATA_DIR=$store" 'LEGACY_QUOTE_DIR=/var/lib/dfus-reuven/quotes' \
  "*/5 * * * * root cd $live && node deploy/watchdog.mjs >> /var/log/dfus-reuven-watchdog.log 2>&1" \
  "30 3 * * * root cd $live && node deploy/snapshot.mjs >> /var/log/dfus-reuven-snapshot.log 2>/dev/null" > /etc/cron.d/dfus-reuven.new
chmod 644 /etc/cron.d/dfus-reuven.new && mv /etc/cron.d/dfus-reuven.new /etc/cron.d/dfus-reuven
# the copy kept for rollback shares its unchanged files with the copy before it (deploy/dedupe.mjs)
node "$live/deploy/dedupe.mjs" || true
printf '%s\n' "$release" > "$backup/SUCCESS"
success=1
rm -f -- "$archive"
echo "DEPLOYMENT_OK $release"
echo "Rollback: bash /root/DfusReuven-live/deploy/rollback.sh $release"
