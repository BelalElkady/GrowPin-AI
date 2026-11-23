# deploy/

Files for running GrowPin on one VPS. The full first-time guide is in the main README, "Production on a VPS".

| File | Where it goes | What it is |
| --- | --- | --- |
| `setup-vps.sh` | run once on the VPS as root | installs Docker, creates the `deploy` user and `/opt/growpin`, opens only 22/80/443 |
| `compose.yaml` | `/opt/growpin/compose.yaml` | the website, the worker and Caddy |
| `Caddyfile` | `/opt/growpin/Caddyfile` | HTTPS for `SITE_DOMAIN`, proxying to the website |
| `deploy.sh` | `/opt/growpin/deploy.sh` (executable) | run by the pipeline: pull a tag, restart, wait until healthy |
| `web.env.example` | `/opt/growpin/web.env` (chmod 600) | website secrets; never the service-role key |
| `worker.env.example` | `/opt/growpin/worker.env` (chmod 600) | worker secrets; the only place for the service-role key |

`/opt/growpin/.env` holds `SITE_DOMAIN`, `GHCR_OWNER` and `IMAGE_TAG` (the last one is written by `deploy.sh`).

Everyday commands, as `deploy` in `/opt/growpin`:

```bash
docker compose ps                     # what is running
docker compose logs -f worker         # follow the worker
./deploy.sh <tag>                     # deploy (or roll back to) a specific image tag
docker compose restart worker         # restart the worker; passes finish their current stage (up to ~5 min) and give runs back
```
