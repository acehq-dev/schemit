#!/usr/bin/env bash
# Builds release/v<version>/schemit-<version>.tgz and its checksum. With --publish, also makes GitHub
# release v<version> from the current commit (needs gh, signed in).
set -euo pipefail
cd "$(dirname "$0")/.."

version=$(node -p 'require("./package.json").version')
if ! git diff --quiet HEAD || [ -n "$(git ls-files --others --exclude-standard)" ]; then
  echo "Commit or remove local changes first: a release is exactly one commit" >&2
  exit 1
fi

npm run check
out="release/v$version"
rm -rf "$out"
mkdir -p "$out"
npm pack --silent --pack-destination "$out" >/dev/null
archive="$out/schemit-$version.tgz"
files=$(tar -tzf "$archive")
for required in package/dist/index.js package/dist/index.d.ts package/LICENSE \
  package/THIRD_PARTY_NOTICES.md; do
  grep -qx "$required" <<<"$files" || {
    echo "$archive is missing $required" >&2
    exit 1
  }
done
(cd "$out" && shasum -a 256 schemit-* > SHA256SUMS && cat SHA256SUMS)

if [ "${1:-}" = "--publish" ]; then
  gh release create "v$version" "$archive" "$out/SHA256SUMS" \
    --target "$(git rev-parse HEAD)" \
    --title "schemit $version" \
    --notes "$(awk -v v="## $version" '$0 == v { on = 1; next } /^## / { on = 0 } on' CHANGELOG.md)"
fi
