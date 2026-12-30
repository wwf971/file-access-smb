#!/bin/bash
# the local agent of file-remote removed WHOLE from its machine: its container and image (or its
# process and python environment), then this folder with everything the agent kept (its config
# with the passwords of its connections, its cache, its log). nothing of a disk it reached is touched:
# the agent mounts nothing, a server is only ever asked from user space.
#
#   ./agent-clean.sh --dry-run     what would be removed, nothing done
#   ./agent-clean.sh --yes         removed
#
# the space of the agent on aws is not touched: the agent is removed there in the portal Manage.

set -euo pipefail
DIR_SELF="$(cd "$(dirname "$0")" && pwd)"
cd "$DIR_SELF"
[ -f ./agent.env ] || { echo "no agent here: $DIR_SELF has no agent.env" >&2; exit 1; }
# shellcheck disable=SC1091
source ./agent.env

case "${1:-}" in
  --dry-run)
    echo "the agent in $DIR_SELF would be removed:"
    echo "  its ${RUN_MODE} ($NAME)"
    echo "  this folder: $(du -sh "$DIR_SELF" 2>/dev/null | cut -f1) (the program, data/ with its config and cache)"
    # a folder that holds a mounted disk is never deleted: this agent mounts none, so this says so if somebody did
    if command -v findmnt >/dev/null 2>&1 && findmnt -rn -o TARGET | grep -q "^$DIR_SELF/"; then
      echo "  REFUSED: something is mounted below this folder (findmnt): unmount it first" >&2
      exit 2
    fi
    ;;
  --yes)
    if command -v findmnt >/dev/null 2>&1 && findmnt -rn -o TARGET | grep -q "^$DIR_SELF/"; then
      echo "something is mounted below $DIR_SELF: nothing is removed. unmount it first" >&2
      exit 2
    fi
    ./agent-host.sh uninstall || true
    cd /
    rm -rf --one-file-system "$DIR_SELF"
    echo "removed: $DIR_SELF"
    ;;
  *) echo "usage: $0 --dry-run | --yes" >&2; exit 1 ;;
esac
