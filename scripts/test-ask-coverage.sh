#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
fixture="$PWD/scripts/coverage-fixture"
# UI 项目留在仓库根目录；独立 runner 和 worker 共用冻结的 V8 provider。
provider=$(node -p "require.resolve('@vitest/coverage-v8', { paths: [process.argv[1]] })" "$fixture")
"$fixture/node_modules/.bin/vitest" run --coverage \
  --coverage.provider=custom --coverage.customProviderModule="$provider" \
  --coverage.include='src/{core/ask-text,core/viewport,views/ask,views/ask-result}.ts' --coverage.reporter=text \
  --coverage.thresholds.perFile --coverage.thresholds.lines=85 --coverage.thresholds.branches=80 \
  tests/unit/ask-text.test.ts tests/unit/ask-view.test.ts tests/unit/ask-result.test.ts tests/unit/viewport.test.ts
