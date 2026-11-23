#!/usr/bin/env bash
# One-time setup of a fresh Ubuntu 24.04 VPS for GrowPin. Run as root: sudo bash setup-vps.sh
# Safe to run again. Installs Docker, creates the `deploy` user and /opt/growpin, and opens only
# SSH, HTTP and HTTPS in the firewall.
set -euo pipefail

if [ "$(id -u)" -ne 0 ]; then
  echo "Run as root: sudo bash setup-vps.sh" >&2
  exit 1
fi

echo "==> Installing Docker Engine and the Compose plugin"
apt-get update -y
apt-get install -y ca-certificates curl ufw
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
chmod a+r /etc/apt/keyrings/docker.asc
# shellcheck disable=SC1091
. /etc/os-release
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${VERSION_CODENAME} stable" \
  > /etc/apt/sources.list.d/docker.list
apt-get update -y
apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
systemctl enable --now docker

echo "==> Creating the deploy user"
if ! id deploy >/dev/null 2>&1; then
  adduser --disabled-password --gecos "" deploy
fi
usermod -aG docker deploy
install -d -m 700 -o deploy -g deploy /home/deploy/.ssh
touch /home/deploy/.ssh/authorized_keys
chown deploy:deploy /home/deploy/.ssh/authorized_keys
chmod 600 /home/deploy/.ssh/authorized_keys

echo "==> Creating /opt/growpin"
install -d -m 750 -o deploy -g deploy /opt/growpin

echo "==> Firewall: SSH, HTTP and HTTPS only"
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow 443/udp
ufw --force enable

cat <<'NEXT'

Done. Next steps (see README, "Production on a VPS"):
  1. Add the pipeline's public SSH key to /home/deploy/.ssh/authorized_keys
  2. Copy compose.yaml, Caddyfile and deploy.sh into /opt/growpin (owned by deploy)
  3. As deploy: create /opt/growpin/.env, web.env and worker.env (chmod 600)
  4. As deploy: docker login ghcr.io -u <github-user>   (a token with read:packages)
NEXT
