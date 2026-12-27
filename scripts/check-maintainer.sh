#!/usr/bin/env bash
# For .github/workflows/release.yml: everybody with write access can start a workflow, or one of its jobs
# again, and a release is a maintainer's (ADR 0073).
set -euo pipefail

[ "$ON_DEFAULT_BRANCH" = true ] || { echo "::error::start this on the default branch"; exit 1; }
role=$(gh api "repos/$GITHUB_REPOSITORY/collaborators/$STARTED_BY/permission" --jq .role_name)
case "$role" in
  admin | maintain) echo "$STARTED_BY has the role $role" ;;
  *) echo "::error::$STARTED_BY has the role $role: a maintainer has to start this"; exit 1 ;;
esac
