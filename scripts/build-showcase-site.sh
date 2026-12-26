#!/usr/bin/env sh
# Build the complete deployable Vein Showcase website (`apps/showcase/dist/`)
# with all 21 interactive demos compiled sequentially (RAM-safe) and mounted
# under `apps/showcase/dist/demos/<slug>/`.
set -eu

ROOT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
SHOWCASE_DIR="$ROOT_DIR/apps/showcase"
DEMOS_OUT="$SHOWCASE_DIR/dist/demos"

echo "==> [1/22] Building apps/showcase"
(cd "$SHOWCASE_DIR" && nub run build)

rm -rf "$DEMOS_OUT"
mkdir -p "$DEMOS_OUT"

build_and_copy() {
  src_rel="$1"
  slug="$2"
  idx="$3"
  echo "==> [$idx/22] Building $src_rel -> apps/showcase/dist/demos/$slug/"
  (cd "$ROOT_DIR/$src_rel" && nub run build)
  rm -rf "$DEMOS_OUT/$slug"
  mkdir -p "$DEMOS_OUT/$slug"
  cp -R "$ROOT_DIR/$src_rel/dist/." "$DEMOS_OUT/$slug/"
  if [ ! -s "$DEMOS_OUT/$slug/index.html" ]; then
    echo "ERROR: missing $DEMOS_OUT/$slug/index.html" >&2
    exit 1
  fi
}

build_and_copy "apps/studio"                        "studio"                   2
build_and_copy "examples/agent-flow"                "agent-flow"               3
build_and_copy "examples/blood-compiler-explainer"  "blood-compiler-explainer" 4
build_and_copy "examples/city-builder"              "city-builder"             5
build_and_copy "examples/color-grade-nodes"         "color-grade-nodes"        6
build_and_copy "examples/cpu-fault-lab"             "cpu-fault-lab"            7
build_and_copy "examples/esp32-pcb"                 "esp32-pcb"                8
build_and_copy "examples/eurorack-synth"            "eurorack-synth"           9
build_and_copy "examples/git-dag-timetravel"        "git-dag-timetravel"       10
build_and_copy "examples/life-city"                 "life-city"                11
build_and_copy "examples/manim-graph"               "manim-graph"              12
build_and_copy "examples/mcp-workbench"             "mcp-workbench"            13
build_and_copy "examples/n8n-workflow"              "portal-workflow"          14
build_and_copy "examples/neural-transformer"        "neural-transformer"       15
build_and_copy "examples/react-flow-dropin"         "react-flow-dropin"        16
build_and_copy "examples/riemann-lean-graph"        "riemann-lean-graph"       17
build_and_copy "examples/shader-nodes"              "shader-nodes"             18
build_and_copy "examples/shaderball"                "shaderball"               19
build_and_copy "examples/state-markov"              "state-markov"             20
build_and_copy "examples/transitions-studio"        "transitions-studio"       21
build_and_copy "examples/vascular-intro"            "vascular-intro"           22

DEMO_COUNT=$(find "$DEMOS_OUT" -mindepth 2 -maxdepth 2 -name index.html | wc -l | tr -d ' ')
echo "==> Deployable Vein website ready at apps/showcase/dist/ ($DEMO_COUNT/21 live demos)"
if [ "$DEMO_COUNT" -ne 21 ]; then
  echo "ERROR: expected 21 demos, found $DEMO_COUNT" >&2
  exit 1
fi
