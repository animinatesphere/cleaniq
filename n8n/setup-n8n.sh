#!/usr/bin/env bash
# Sets up n8n on the Cleaniq VPS (in Docker, n8n's recommended way) and loads the lead finder workflow.
# Run on the VPS:  bash ~/cleaniq/n8n/setup-n8n.sh
# It asks for your Companies House key (typed, not shown) and keeps every key on this server only.
# Docker keeps n8n separate from the Cleaniq API: its own Node version, nothing to compile.
# Safe to run again (updates n8n to the newest version and reloads the workflow).
set -euo pipefail

APP="$HOME/n8n-app"
SERVER_ENV="$HOME/cleaniq/server/.env"
WF_DIR="$HOME/cleaniq/n8n"
IMAGE="docker.n8n.io/n8nio/n8n:latest"

echo "== Cleaniq n8n setup =="
mkdir -p "$APP"

# 1. Docker
if ! command -v docker >/dev/null; then
  if [ "$(id -u)" -eq 0 ] && command -v apt-get >/dev/null; then
    echo "Installing Docker…"
    apt-get install -y -qq docker.io >/dev/null
    systemctl enable --now docker >/dev/null
  else
    echo "This server needs Docker first. Run:  sudo apt-get install -y docker.io"
    exit 1
  fi
fi

# Clean up an earlier npm attempt (if any).
pm2 delete n8n >/dev/null 2>&1 || true
rm -rf "$APP/node_modules" "$APP/package.json" "$APP/package-lock.json" "$APP/ecosystem.config.js"

# 2. The key n8n uses to talk to the Cleaniq server (made here, saved in server/.env once).
if grep -q '^LEAD_FEED_KEY=' "$SERVER_ENV" 2>/dev/null; then
  LEAD_FEED_KEY=$(grep '^LEAD_FEED_KEY=' "$SERVER_ENV" | tail -1 | cut -d= -f2-)
else
  LEAD_FEED_KEY=$(openssl rand -hex 32)
  printf '\nLEAD_FEED_KEY=%s\n' "$LEAD_FEED_KEY" >> "$SERVER_ENV"
  echo "Added LEAD_FEED_KEY to server/.env"
fi
API_PORT=$(grep '^PORT=' "$SERVER_ENV" 2>/dev/null | tail -1 | cut -d= -f2- || true)
API_PORT=${API_PORT:-5000}

# 3. Companies House key (free: developer.company-information.service.gov.uk → Your applications → REST key).
if [ -f "$APP/keys.env" ] && grep -q '^COMPANIES_HOUSE_AUTH=' "$APP/keys.env"; then
  read -r -p "A Companies House key is already saved. Replace it? (y/N) " again
else
  again=y
fi
if [[ "$again" =~ ^[Yy]$ ]]; then
  read -r -s -p "Paste your Companies House REST API key and press Enter: " CH_KEY; echo
  CH_KEY=$(printf '%s' "$CH_KEY" | tr -d '[:space:]')
  [ -n "$CH_KEY" ] || { echo "No key given, stopping."; exit 1; }
  # Check it with Companies House straight away.
  CODE=$(curl -s -o /dev/null -w '%{http_code}' -u "$CH_KEY:" "https://api.company-information.service.gov.uk/company/00000006" || echo 000)
  if [ "$CODE" != "200" ]; then
    echo "Companies House didn't accept this key (answer $CODE). Make sure it's a REST key (not Stream/OAuth) from"
    echo "developer.company-information.service.gov.uk → Your applications, copied in full. Then run this script again."
    exit 1
  fi
  echo "Companies House key works."
  umask 077
  printf 'COMPANIES_HOUSE_AUTH=Basic %s\n' "$(printf '%s:' "$CH_KEY" | base64 | tr -d '\n')" > "$APP/keys.env"
fi
CH_AUTH=$(grep '^COMPANIES_HOUSE_AUTH=' "$APP/keys.env" | cut -d= -f2-)
# Older setup saved it as "Basic xxx" already; make sure it's written once.
case "$CH_AUTH" in Basic\ *) ;; *) CH_AUTH="Basic $CH_AUTH" ;; esac
# The server looks up each company's directors itself while finding the email (faster), so it
# needs the same key. Kept private: only this line of server/.env changes.
grep -v '^COMPANIES_HOUSE_AUTH=' "$SERVER_ENV" > "$SERVER_ENV.tmp" 2>/dev/null || true
printf 'COMPANIES_HOUSE_AUTH=%s\n' "$CH_AUTH" >> "$SERVER_ENV.tmp"
chmod 600 "$SERVER_ENV.tmp" && mv "$SERVER_ENV.tmp" "$SERVER_ENV"

# 4. n8n settings (only reachable from this server; you open it through an SSH tunnel).
umask 077
cat > "$APP/n8n.env" <<EOF
N8N_PORT=5678
N8N_LISTEN_ADDRESS=127.0.0.1
N8N_SECURE_COOKIE=false
N8N_HOST=localhost
N8N_EDITOR_BASE_URL=http://localhost:5678/
WEBHOOK_URL=http://localhost:5678/
N8N_DIAGNOSTICS_ENABLED=false
N8N_PERSONALIZATION_ENABLED=false
GENERIC_TIMEZONE=Europe/London
TZ=Europe/London
N8N_BLOCK_ENV_ACCESS_IN_NODE=false
EXECUTIONS_DATA_PRUNE=true
EXECUTIONS_DATA_MAX_AGE=336
CLEANIQ_API=http://127.0.0.1:${API_PORT}/api
LEAD_FEED_KEY=${LEAD_FEED_KEY}
COMPANIES_HOUSE_AUTH=${CH_AUTH}
EOF

# 5. Start n8n (restarts by itself after a reboot). "host" network so it can reach the API on this server.
echo "Downloading n8n (first time takes a few minutes)…"
docker pull -q "$IMAGE" >/dev/null
docker rm -f n8n >/dev/null 2>&1 || true
docker run -d --name n8n --restart unless-stopped --network host \
  --env-file "$APP/n8n.env" \
  -v n8n_data:/home/node/.n8n \
  -v "$WF_DIR":/cleaniq-n8n:ro \
  "$IMAGE" >/dev/null

echo -n "Starting n8n"
for _ in $(seq 1 60); do
  if curl -fs http://127.0.0.1:5678/healthz >/dev/null 2>&1; then break; fi
  echo -n "."; sleep 2
done
echo

# 6. Load the workflow (updates the same workflow if it's already there).
if docker exec n8n n8n import:workflow --input=/cleaniq-n8n/cleaniq-lead-finder.json >/dev/null 2>&1; then
  echo "Workflow loaded."
else
  echo "Couldn't load the workflow automatically; in n8n use ⋯ → Import from File with $WF_DIR/cleaniq-lead-finder.json."
fi

pm2 restart cleaniq-api --update-env >/dev/null

if curl -fs http://127.0.0.1:5678/healthz >/dev/null 2>&1; then
  echo
  echo "Done. n8n is running on this server (port 5678, not open to the internet)."
  echo "To open it from your Mac, in a NEW Terminal window run:"
  echo "    ssh -L 5678:127.0.0.1:5678 $(whoami)@<your VPS address, the same one you use to log in>"
  echo "then open http://localhost:5678 in your browser."
else
  echo "n8n didn't start. Show what went wrong with:  docker logs --tail 40 n8n"
  exit 1
fi
