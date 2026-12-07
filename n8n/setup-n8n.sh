#!/usr/bin/env bash
# Sets up n8n on the Cleaniq VPS and loads the lead finder workflow.
# Run on the VPS:  bash ~/cleaniq/n8n/setup-n8n.sh
# It asks for your Companies House key (typed, not shown) and keeps every key on this server only.
set -euo pipefail

APP="$HOME/n8n-app"
SERVER_ENV="$HOME/cleaniq/server/.env"
WORKFLOW="$HOME/cleaniq/n8n/cleaniq-lead-finder.json"

echo "== Cleaniq n8n setup =="

# n8n needs Node.js 20.19 or newer.
NODE_MAJOR=$(node -p "process.versions.node.split('.')[0]")
NODE_MINOR=$(node -p "process.versions.node.split('.')[1]")
if [ "$NODE_MAJOR" -lt 20 ] || { [ "$NODE_MAJOR" -eq 20 ] && [ "$NODE_MINOR" -lt 19 ]; }; then
  echo "This server has Node $(node -v). n8n needs Node 20.19 or newer (22 is best). Update Node first, then run this again."
  exit 1
fi

# Build tools: one part of n8n (isolated-vm) is compiled during install and needs make + a C++ compiler.
if ! command -v make >/dev/null || ! command -v g++ >/dev/null; then
  if [ "$(id -u)" -eq 0 ] && command -v apt-get >/dev/null; then
    echo "Installing build tools (make, g++)…"
    apt-get update -qq && apt-get install -y -qq build-essential >/dev/null
  else
    echo "This server needs build tools first. Run:  sudo apt-get update && sudo apt-get install -y build-essential"
    exit 1
  fi
fi

# 1. Install n8n in its own folder (no sudo needed).
mkdir -p "$APP"
cd "$APP"
[ -f package.json ] || npm init -y >/dev/null
# The newest n8n needs Node 24; on Node 20/22 use n8n version 1 (same workflow boxes).
if [ "$NODE_MAJOR" -ge 24 ]; then N8N_VERSION=latest; else N8N_VERSION=1; fi
echo "Installing n8n ($N8N_VERSION, takes a few minutes)…"
npm install "n8n@$N8N_VERSION" --no-audit --no-fund --fetch-retries=5 >/dev/null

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
  [ -n "$CH_KEY" ] || { echo "No key given, stopping."; exit 1; }
  CH_AUTH="Basic $(printf '%s:' "$CH_KEY" | base64 | tr -d '\n')"
  umask 077
  printf 'COMPANIES_HOUSE_AUTH=%s\n' "$CH_AUTH" > "$APP/keys.env"
fi
CH_AUTH=$(grep '^COMPANIES_HOUSE_AUTH=' "$APP/keys.env" | cut -d= -f2-)

# 4. Run n8n with pm2, only reachable from this server (you open it through an SSH tunnel).
umask 077
cat > "$APP/ecosystem.config.js" <<EOF
module.exports = {
  apps: [{
    name: "n8n",
    cwd: "$APP",
    script: "$APP/node_modules/n8n/bin/n8n",
    args: "start",
    env: {
      N8N_PORT: "5678",
      N8N_LISTEN_ADDRESS: "127.0.0.1",
      N8N_SECURE_COOKIE: "false",
      N8N_DIAGNOSTICS_ENABLED: "false",
      N8N_PERSONALIZATION_ENABLED: "false",
      GENERIC_TIMEZONE: "Europe/London",
      TZ: "Europe/London",
      N8N_BLOCK_ENV_ACCESS_IN_NODE: "false",
      EXECUTIONS_DATA_PRUNE: "true",
      EXECUTIONS_DATA_MAX_AGE: "336",
      CLEANIQ_API: "http://127.0.0.1:${API_PORT}/api",
      LEAD_FEED_KEY: "${LEAD_FEED_KEY}",
      COMPANIES_HOUSE_AUTH: "${CH_AUTH}",
    },
  }],
};
EOF

# 5. Load the workflow (safe to run again: it updates the same workflow).
"$APP/node_modules/.bin/n8n" import:workflow --input="$WORKFLOW" >/dev/null 2>&1 && echo "Workflow loaded." || echo "Couldn't load the workflow automatically; import $WORKFLOW from the n8n menu instead."

pm2 delete n8n >/dev/null 2>&1 || true
pm2 start "$APP/ecosystem.config.js"
pm2 restart cleaniq-api --update-env >/dev/null
pm2 save >/dev/null

echo
echo "Done. n8n is running on this server (port 5678, not open to the internet)."
echo "To open it from your Mac, in a NEW Terminal window run:"
echo "    ssh -L 5678:127.0.0.1:5678 $(whoami)@<your VPS address, the same one you use to log in>"
echo "then open http://localhost:5678 in your browser."
