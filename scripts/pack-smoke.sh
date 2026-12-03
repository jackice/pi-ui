#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
sandbox=$(mktemp -d)
trap 'rm -rf "$sandbox"' EXIT
archive=$(npm pack --pack-destination "$sandbox" --quiet)
cd "$sandbox"
npm install --ignore-scripts --no-audit --no-fund "./$archive"
node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const root = 'node_modules/@jackice/pi-ui';
const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
for (const key of ['peerDependencies', 'peerDependenciesMeta']) assert(!Object.hasOwn(manifest, key), key);
assert.deepEqual(Object.keys(manifest.dependencies), ['get-east-asian-width']);
assert(!existsSync('node_modules/@earendil-works'));
assert(!existsSync(join(root, 'compatibility')));
for (const file of readdirSync(join(root, 'dist'), { recursive: true })) {
  if (!file.endsWith('.js') && !file.endsWith('.d.ts')) continue;
  const source = readFileSync(join(root, 'dist', file), 'utf8');
  assert(!/['"`]@earendil-works\/pi-/.test(source), `宿主导入: ${file}`);
}
for (const [key, entry] of Object.entries(manifest.exports)) {
  assert(existsSync(join(root, entry.types)), `${key}: 缺少类型声明`);
  await import(manifest.name + key.slice(1));
}
console.log(`${Object.keys(manifest.exports).length} 个入口通过无宿主安装验证`);
JS
