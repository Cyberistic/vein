#!/bin/sh
# Top-level fail-closed repository verification gate for Vein.
# Runs all 6 release gates cleanly on both macOS and Linux CI:
#   Gate 1: Blood engine (check, lint, test across all 25 packages + 0 real `unsafe`)
#   Gate 2: Publishable TypeScript SDKs (`sh scripts/verify-packages.sh`, all 5 @vein/* packages)
#   Gate 3: Repo-wide Zero Three.js check across js/, apps/, examples/
#   Gate 4: Repo-wide Zero Hardcoded Local Paths / Secret Tokens check
#   Gate 5: Repo-wide Zero Third-Party Trademarks check across public app UI/HTML
#   Gate 6: All 24 web app `dist/index.html` build artifacts exist and are non-empty
set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$(CDPATH= cd -- "$SCRIPT_DIR/.." && pwd)"
cd "$REPO_ROOT"

if [ -d "$HOME/.blood/bin" ]; then
  PATH="$HOME/.blood/bin:$PATH"
  export PATH
fi

fail() {
  echo "FAIL: $1" >&2
  exit 1
}

echo "================================================================"
echo "VEIN CI VERIFICATION GATE (6 GATES)"
echo "================================================================"

echo "=== Gate 1: Blood Engine (check, lint, test, 0 unsafe in packages/) ==="
command -v blood >/dev/null 2>&1 || fail "blood CLI not found on PATH"
PKG_COUNT="$(ls -1d packages/*/package.blood | wc -l | tr -d ' ')"
echo "  Blood packages: $PKG_COUNT"
blood check
blood lint
blood test

UNSAFE_HITS="$(
  grep -rnE '(^|[^[:alnum:]_])unsafe([^[:alnum:]_]|$)' packages/ --include='*.blood' \
    | grep -vE '^[^:]+:[0-9]+:[[:space:]]*(//|///)' \
    | grep -vE '"[^"]*unsafe[^"]*"' \
    || true
)"
if [ -n "$UNSAFE_HITS" ]; then
  echo "$UNSAFE_HITS" >&2
  fail "Gate 1: real unsafe keyword found in packages/"
fi
echo "  PASS Gate 1 ($PKG_COUNT Blood packages: check, lint, test, 0 unsafe)"

echo "=== Gate 2: Publishable @vein/* SDKs (sh scripts/verify-packages.sh) ==="
sh scripts/verify-packages.sh
echo "  PASS Gate 2 (all 5 @vein/* packages built, tested, ESM smoke-imported, packed)"

echo "=== Gate 3: Repo-Wide Zero Three.js Check ==="
THREE_HITS="$(
  grep -rnE '"three"[[:space:]]*:|"@types/three"[[:space:]]*:|from[[:space:]]+["'\'']three(["'\''/])|import[[:space:]]+["'\'']three(["'\''/])' \
    js/ apps/ examples/ \
    --exclude-dir=node_modules --exclude-dir=dist --exclude=nub.lock \
    || true
)"
if [ -n "$THREE_HITS" ]; then
  echo "$THREE_HITS" >&2
  fail "Gate 3: Three.js dependency or import found"
fi
echo "  PASS Gate 3 (0 Three.js references across js/, apps/, examples/)"

echo "=== Gate 4: Repo-Wide Clean Hygiene Check (0 Local Paths / 0 Tokens) ==="
HYGIENE_HITS="$(
  grep -rnE '/Users/[[:alnum:]_.-]+/|ghp_[[:alnum:]]{20,}|gho_[[:alnum:]]{20,}|BEGIN [A-Z ]*PRIVATE KEY' \
    packages js apps examples specs README.md benchmarks docs .github scripts \
    --exclude-dir=node_modules --exclude-dir=dist --exclude=ci-verify-all.sh \
    || true
)"
if [ -n "$HYGIENE_HITS" ]; then
  echo "$HYGIENE_HITS" >&2
  fail "Gate 4: local path or secret token detected"
fi
echo "  PASS Gate 4 (0 hardcoded local paths or secret tokens)"

echo "=== Gate 5: Repo-Wide Zero Third-Party Trademarks in Public App UI/HTML ==="
TM_HITS="$(
  grep -rniE '(^|[^[:alnum:]_])(davinci|blender|octane|venom|telegram|openai|dall-e)([^[:alnum:]_]|$)' \
    apps/*/src apps/*/index.html examples/*/src examples/*/index.html \
    || true
)"
if [ -n "$TM_HITS" ]; then
  echo "$TM_HITS" >&2
  fail "Gate 5: third-party trademark string found in app UI/HTML"
fi
N8N_HITS="$(
  grep -rniE '(^|[^[:alnum:]_])n8n([^[:alnum:]_]|$)' \
    apps/*/src apps/*/index.html examples/*/src examples/*/index.html \
    | grep -v 'n8n-workflow' \
    || true
)"
if [ -n "$N8N_HITS" ]; then
  echo "$N8N_HITS" >&2
  fail "Gate 5: third-party workflow trademark found in app UI/HTML"
fi
echo "  PASS Gate 5 (0 third-party trademarks across apps/ and examples/ UI/HTML)"

echo "=== Gate 6: All 24 Web App dist/index.html Artifacts Present & Non-Empty ==="
APP_COUNT=0
MISSING=""
for dir in apps/*/ examples/*/; do
  if [ -f "${dir}package.json" ]; then
    APP_COUNT=$((APP_COUNT + 1))
    if [ ! -s "${dir}dist/index.html" ]; then
      MISSING="${MISSING}  - ${dir}dist/index.html\n"
    fi
  fi
done
if [ "$APP_COUNT" -ne 24 ]; then
  fail "Gate 6: expected 24 web apps (2 apps + 22 examples), found $APP_COUNT"
fi
if [ -n "$MISSING" ]; then
  printf '%b' "$MISSING" >&2
  fail "Gate 6: missing or empty dist/index.html artifacts"
fi
echo "  PASS Gate 6 ($APP_COUNT/$APP_COUNT web app dist/index.html artifacts verified non-empty)"

echo "================================================================"
echo "ALL 6 VEIN CI GATES VERIFIED GREEN"
echo "================================================================"
