#!/usr/bin/env bash
# Netlify asks this before every build. Exit 0 = skip the build, exit 1 = build.
# The site was paused on 6 Dec 2026 for using too many build minutes, so:
# - Only main (production) builds. Pull request previews and branch deploys are skipped:
#   GitHub runs the tests and a build on every pull request instead (.github/workflows/check.yml).
#   Put [preview] in the latest commit message to get a preview anyway.
# - Main builds only when something that ends up in the app changed (not docs, tests or database files).
if [ "$CONTEXT" != "production" ]; then
  if git log -1 --pretty=%B | grep -q '\[preview\]'; then exit 1; fi
  echo "Skipping $CONTEXT build: GitHub checks pull requests. Add [preview] to the commit message for a preview."
  exit 0
fi
[ -z "$CACHED_COMMIT_REF" ] && exit 1
git diff --quiet "$CACHED_COMMIT_REF" "$COMMIT_REF" -- src public index.html package.json package-lock.json vite.config.ts tsconfig.json tsconfig.app.json tsconfig.node.json netlify.toml
