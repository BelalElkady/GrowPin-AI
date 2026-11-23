#!/usr/bin/env bash
# Deploys one image tag on the VPS. Run by the pipeline over SSH: /opt/growpin/deploy.sh <tag>
# Pulls the image, restarts the stack, waits for the website to be healthy and prunes old images.
# A restart lets the worker finish its current stage first, so a deploy can take up to ~6 minutes.
set -euo pipefail

TAG="${1:?usage: deploy.sh <image-tag>}"
if ! printf '%s' "$TAG" | grep -Eq '^[A-Za-z0-9._-]{1,128}$'; then
  echo "Refusing an invalid image tag" >&2
  exit 1
fi

cd /opt/growpin
touch .env
# Record the tag in .env (keeps SITE_DOMAIN and GHCR_OWNER).
grep -v '^IMAGE_TAG=' .env > .env.next || true
printf 'IMAGE_TAG=%s\n' "$TAG" >> .env.next
mv .env.next .env
chmod 600 .env

docker compose pull web worker
docker compose up -d --remove-orphans

echo "Waiting for the website to be healthy..."
for _ in $(seq 1 45); do
  status="$(docker inspect --format '{{.State.Health.Status}}' "$(docker compose ps -q web)" 2>/dev/null || echo starting)"
  if [ "$status" = "healthy" ]; then
    echo "Healthy: $TAG"
    # Unused images older than a week go (rollbacks pull from GHCR again if needed).
    docker image prune -af --filter "until=168h" >/dev/null
    exit 0
  fi
  sleep 2
done

echo "The website did not become healthy. Recent logs:" >&2
docker compose logs --tail 50 web >&2
exit 1
