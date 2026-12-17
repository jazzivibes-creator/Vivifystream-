#!/usr/bin/env bash
# Links the CLI to your project, uploads function secrets, deploys the five Edge Functions, then runs the checks.
# Usage: PROJECT_REF=abcdefghijklmnop ./scripts/deploy-backend.sh
set -euo pipefail
: "${PROJECT_REF:?Set PROJECT_REF to your project reference (Dashboard > Project Settings > General)}"
[ -f supabase/functions/.env ] || { echo "Create supabase/functions/.env from supabase/functions/.env.example first"; exit 1; }

supabase link --project-ref "$PROJECT_REF"
echo "Migrations (Local and Remote columns should match for 0001 to 0008):"
supabase migration list

supabase secrets set --env-file supabase/functions/.env
# verify_jwt for each function comes from supabase/config.toml
supabase functions deploy livekit-token livekit-webhook create-tip-checkout stripe-webhook cleanup

echo "Running backend checks..."
node --env-file=.env.local scripts/check-backend.mjs
