#!/usr/bin/env bash
# Deploys HIVE to Supabase (Free plan) + Vercel (Hobby). See docs/deployment.md.
#
# Required env:
#   SUPABASE_ACCESS_TOKEN   personal access token (supabase.com/dashboard/account/tokens)
#   SUPABASE_ORG            organization slug or id (Dashboard → Organization settings)
#   VERCEL_TOKEN            access token (vercel.com/account/tokens)
# Optional env:
#   HIVE_PROJECT_NAME       project name on both platforms (default: hive)
#   SUPABASE_REGION         default us-east-1
#   SUPABASE_PROJECT_REF    reuse an existing project instead of creating one
#   SUPABASE_DB_PASSWORD    required when reusing a project
#   HIVE_DEPLOY_STATE       where a new project's ref + DB password are saved
#                           (default: ~/.hive-deploy-state.env; source it to resume)
#   VERCEL_SCOPE            team slug, if the project should live in a team
#
# Safety: refuses to create a Supabase project unless the organization is on the free
# plan, and never prints secret keys. Secrets go straight from Supabase to Vercel.
set -euo pipefail
cd "$(dirname "$0")/.."

: "${SUPABASE_ACCESS_TOKEN:?set SUPABASE_ACCESS_TOKEN}"
: "${SUPABASE_ORG:?set SUPABASE_ORG}"
: "${VERCEL_TOKEN:?set VERCEL_TOKEN}"
NAME="${HIVE_PROJECT_NAME:-hive}"
REGION="${SUPABASE_REGION:-us-east-1}"
SB=(npx -y supabase@3.6.0)
VC=(npx -y vercel@latest --token "$VERCEL_TOKEN" ${VERCEL_SCOPE:+--scope "$VERCEL_SCOPE"})
SBAPI=https://api.supabase.com/v1
VAPI=https://api.vercel.com
TEAMQ=${VERCEL_SCOPE:+?slug=$VERCEL_SCOPE}
json() { node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const v=JSON.parse(s);const f=new Function("v","return "+process.argv[1]);const r=f(v);process.stdout.write(r==null?"":String(r))})' "$1"; }
sbapi() { curl -fsS -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" -H "Content-Type: application/json" "$@"; }
vapi() { curl -fsS -H "Authorization: Bearer $VERCEL_TOKEN" -H "Content-Type: application/json" "$@"; }
step() { printf '\n\033[1;33m==> %s\033[0m\n' "$*"; }

# ── 1. Supabase project ─────────────────────────────────────────────
if [ -n "${SUPABASE_PROJECT_REF:-}" ]; then
  REF=$SUPABASE_PROJECT_REF
  : "${SUPABASE_DB_PASSWORD:?set SUPABASE_DB_PASSWORD when reusing a project}"
  DB_PASS=$SUPABASE_DB_PASSWORD
  step "Using existing Supabase project $REF"
else
  step "Checking that organization $SUPABASE_ORG is on the free plan"
  PLAN=$(sbapi "$SBAPI/organizations/$SUPABASE_ORG" | json 'v.plan')
  if [ "$PLAN" != "free" ]; then
    echo "Organization plan is '$PLAN'. A new project there would be billed. Stopping." >&2
    echo "Use a free organization, or create the project yourself and set SUPABASE_PROJECT_REF." >&2
    exit 1
  fi
  DB_PASS=$(openssl rand -hex 20)
  step "Creating Supabase project '$NAME' in $REGION"
  REF=$("${SB[@]}" projects create "$NAME" --org-id "$SUPABASE_ORG" --db-password "$DB_PASS" --region "$REGION" --yes -o json | json 'v.id ?? v.ref')
  echo "project ref: $REF"
  # Never print the password. Save it so a re-run can resume with the same project.
  STATE="${HIVE_DEPLOY_STATE:-$HOME/.hive-deploy-state.env}"
  umask 077
  printf 'SUPABASE_PROJECT_REF=%s\nSUPABASE_DB_PASSWORD=%s\n' "$REF" "$DB_PASS" >> "$STATE"
  echo "Project ref and database password saved to $STATE (keep it private; source it to re-run)."
  step "Waiting for the project to become healthy"
  for _ in $(seq 1 60); do
    STATUS=$(sbapi "$SBAPI/projects/$REF" | json 'v.status')
    [ "$STATUS" = "ACTIVE_HEALTHY" ] && break
    sleep 10
  done
  echo "status: $STATUS"
fi

step "Applying migrations"
"${SB[@]}" db push --remote="$REF" -p "$DB_PASS" --include-all --yes

step "Reading API keys"
KEYS=$(sbapi "$SBAPI/projects/$REF/api-keys?reveal=true")
ANON=$(echo "$KEYS" | json 'v.find(k=>k.name==="anon").api_key')
SERVICE=$(echo "$KEYS" | json 'v.find(k=>k.name==="service_role").api_key')
SB_URL="https://$REF.supabase.co"
[ -n "$ANON" ] && [ -n "$SERVICE" ] || { echo "could not read API keys" >&2; exit 1; }

# ── 2. Vercel project ───────────────────────────────────────────────
step "Creating or updating Vercel project '$NAME' (root: apps/web)"
if ! vapi "$VAPI/v9/projects/$NAME$TEAMQ" >/dev/null 2>&1; then
  vapi -X POST "$VAPI/v11/projects$TEAMQ" -d "{\"name\":\"$NAME\",\"framework\":\"nextjs\",\"rootDirectory\":\"apps/web\"}" >/dev/null
fi
vapi -X PATCH "$VAPI/v9/projects/$NAME$TEAMQ" -d '{"framework":"nextjs","rootDirectory":"apps/web"}' >/dev/null
setenv() { # key value type
  local body
  body=$(node -e 'console.log(JSON.stringify({key:process.argv[1],value:process.argv[2],type:process.argv[3],target:["production","preview"]}))' "$1" "$2" "$3")
  local sep='?'; [ -n "$TEAMQ" ] && sep='&'
  vapi -X POST "$VAPI/v10/projects/$NAME/env${TEAMQ}${sep}upsert=true" -d "$body" >/dev/null
  echo "  set $1"
}
step "Setting environment variables"
setenv NEXT_PUBLIC_SUPABASE_URL "$SB_URL" plain
setenv NEXT_PUBLIC_SUPABASE_ANON_KEY "$ANON" plain
setenv SUPABASE_SERVICE_ROLE_KEY "$SERVICE" sensitive
if ! vapi "$VAPI/v9/projects/$NAME/env${TEAMQ}" | json 'v.envs.some(e=>e.key==="HIVE_TOKEN_PEPPER")' | grep -q true; then
  setenv HIVE_TOKEN_PEPPER "$(openssl rand -hex 32)" sensitive
fi

# ── 3. Deploy ───────────────────────────────────────────────────────
step "Deploying to Vercel (production)"
mkdir -p .vercel
PID=$(vapi "$VAPI/v9/projects/$NAME$TEAMQ" | json 'v.id')
OID=$(vapi "$VAPI/v9/projects/$NAME$TEAMQ" | json 'v.accountId')
printf '{"projectId":"%s","orgId":"%s"}\n' "$PID" "$OID" > .vercel/project.json
"${VC[@]}" deploy --prod --yes

# HIVE_PUBLIC_URL is left unset: HIVE then uses VERCEL_PROJECT_PRODUCTION_URL, the
# production domain Vercel assigns (which may carry a suffix if the name is taken).
DOMAIN=$(vapi "$VAPI/v9/projects/$NAME/domains${TEAMQ}" | json '(v.domains.find(d=>d.name.endsWith(".vercel.app"))||v.domains[0]||{}).name')
ORIGIN="https://$DOMAIN"

step "Pointing Supabase Auth at $ORIGIN"
sbapi -X PATCH "$SBAPI/projects/$REF/config/auth" \
  -d "{\"site_url\":\"$ORIGIN\",\"uri_allow_list\":\"$ORIGIN/auth/callback\"}" >/dev/null

step "Smoke test"
curl -fsS "$ORIGIN/api/health" && echo
curl -fsS -o /dev/null -w "OAuth metadata: %{http_code}\n" "$ORIGIN/.well-known/oauth-protected-resource/api/mcp"
echo
echo "Done. HIVE is live at $ORIGIN"
echo "MCP endpoint for connectors: $ORIGIN/api/mcp"
