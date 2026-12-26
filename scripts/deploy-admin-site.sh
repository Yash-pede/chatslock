#!/usr/bin/env bash
#
# Builds apps/admin and deploys it to the admin/ folder of the static-site
# bucket behind the admin CloudFront distribution
# (infrastructure/modules/static-site).
#
# Prerequisites:
#   - `pnpm infra:apply` has been run once (bucket + distributions exist)
#   - AWS credentials for the target account are active
#
# Usage:
#   bash scripts/deploy-admin-site.sh
#
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DIST="$ROOT/apps/admin/dist"

echo "==> Reading Terraform outputs"
BUCKET="$(terraform -chdir="$ROOT/infrastructure" output -raw main_site_bucket)"
DISTRIBUTION_ID="$(terraform -chdir="$ROOT/infrastructure" output -raw admin_site_distribution_id)"

echo "==> Building admin"
pnpm --dir "$ROOT" --filter admin build

echo "==> Syncing admin to s3://$BUCKET/admin"
# Everything except hashed assets: revalidate on every load so HTML entry
# points are never stale.
aws s3 sync "$DIST" "s3://$BUCKET/admin" \
  --delete \
  --exclude "_expo/*" \
  --cache-control "no-cache"

# Expo fingerprints everything under _expo/, so cache it forever.
aws s3 sync "$DIST/_expo" "s3://$BUCKET/admin/_expo" \
  --delete \
  --cache-control "public, max-age=31536000, immutable"

echo "==> Invalidating CloudFront"
aws cloudfront create-invalidation \
  --distribution-id "$DISTRIBUTION_ID" \
  --paths "/index.html" > /dev/null

echo "==> Deployed"
