#!/usr/bin/env bash
# Builds the client and uploads it to the server with rsync over SSH.
#
# Usage: npm run deploy [-- --allow-dirty]
#
# Settings come from deploy.env (copy deploy.env.example). Shows what would
# change and asks before touching the server. Only the files and folders that
# come from the build are managed: anything else in the web root (.htaccess,
# notas/, cgi-bin/, .well-known/acme-challenge...) is never touched.
set -euo pipefail
cd "$(dirname "$0")/.."

allow_dirty=false
for arg in "$@"; do
  case "$arg" in
    --allow-dirty) allow_dirty=true ;;
    *) echo "Unknown option: $arg" >&2; exit 1 ;;
  esac
done

if [ ! -f deploy.env ]; then
  echo 'Missing deploy.env: copy deploy.env.example and fill it in.' >&2
  exit 1
fi
# shellcheck source=/dev/null
. ./deploy.env
: "${DEPLOY_HOST:?Set DEPLOY_HOST in deploy.env}"
: "${DEPLOY_PATH:?Set DEPLOY_PATH in deploy.env}"

if [ "$allow_dirty" = false ] && [ -n "$(git status --porcelain)" ]; then
  echo 'There are uncommitted changes: commit them or pass --allow-dirty.' >&2
  exit 1
fi

# One SSH connection shared by every command, so the key passphrase is asked once.
control="/tmp/arbolado-deploy-$$"
ssh_opts=(-o ControlMaster=auto -o "ControlPath=$control" -o ControlPersist=120)
[ -n "${DEPLOY_SSH_KEY:-}" ] && ssh_opts+=(-i "$DEPLOY_SSH_KEY")
[ -n "${DEPLOY_SSH_PORT:-}" ] && ssh_opts+=(-p "$DEPLOY_SSH_PORT")
trap 'ssh "${ssh_opts[@]}" -O exit "$DEPLOY_HOST" 2>/dev/null || true' EXIT
rsh="ssh$(printf ' %q' "${ssh_opts[@]}")"

echo '==> Checking'
npm test
npm run typecheck
npm run lint

echo '==> Building'
npm run build

# -c compares contents, since every build gives all files a new mtime.
# No -p/-o/-g: existing files keep their server permissions and owner.
rsync_opts=(-rltc -e "$rsh")
dest="$DEPLOY_HOST:$DEPLOY_PATH/"

# Folders whose stale files get deleted: every top-level folder of the build.
# The glob skips .well-known, which on the server also holds cPanel's
# certificate files: its files are uploaded but nothing in it is deleted.
delete_dirs=()
for dir in dist/*/; do
  delete_dirs+=("${dir%/}")
done

echo '==> Changes on the server'
# Lines starting with '.' are timestamp-only updates: not worth listing.
changes=$(
  {
    rsync "${rsync_opts[@]}" -n --itemize-changes dist/ "$dest"
    rsync "${rsync_opts[@]}" -n --itemize-changes --delete "${delete_dirs[@]}" "$dest" | grep '^\*deleting' || true
  } | grep -v '^\.' | sort -u || true
)
if [ -z "$changes" ]; then
  echo 'Nothing to deploy.'
  exit 0
fi
echo "$changes"
read -rp 'Deploy these changes? [y/N] ' answer
[ "$answer" = y ] || [ "$answer" = Y ] || { echo 'Cancelled.'; exit 1; }

echo '==> Uploading'
# New assets first and index.html last, so the live page never references
# files that aren't there yet. --delay-updates swaps them in at the end.
rsync "${rsync_opts[@]}" --delay-updates --exclude=/index.html dist/ "$dest"
rsync "${rsync_opts[@]}" dist/index.html "$dest"
rsync "${rsync_opts[@]}" --delete "${delete_dirs[@]}" "$dest"

echo '==> Done'
