// Verifies the T7A verification bundle exports correctly through the committed
// entry src/verification/verificationIndex.ts. Because Expo/Metro resolve the
// bundle entry strictly from package.json "main", this points "main" at the
// verification entry for the export and restores it afterward. The production
// entry (index.ts) is left untouched otherwise. This is a local prep helper;
// it does not submit an EAS build.
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const projectRoot = resolve(import.meta.dirname, '..');
const pkgPath = resolve(projectRoot, 'package.json');
const PRODUCTION_MAIN = 'index.ts';
const VERIFY_ENTRY = './src/verification/verificationIndex.ts';

const pkg = JSON.parse(await readFile(pkgPath, 'utf8'));
if (pkg.main !== PRODUCTION_MAIN) {
  throw new Error(`Unexpected package.json main "${pkg.main}" (expected "${PRODUCTION_MAIN}").`);
}
pkg.main = VERIFY_ENTRY;
await writeFile(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
try {
  const out = process.argv[2] ?? 'dist-verify';
  const r = spawnSync(
    'npx',
    ['expo', 'export', '--platform', 'android', '--output-dir', out],
    { cwd: projectRoot, stdio: 'inherit', encoding: 'utf8' },
  );
  if (r.status !== 0) process.exit(r.status ?? 1);
} finally {
  pkg.main = PRODUCTION_MAIN;
  await writeFile(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
  console.log('Restored package.json "main" to "index.ts".');
}
