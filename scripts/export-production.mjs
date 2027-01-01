// Production-bundle exclusion proof (F6) and main-restore guarantee (F1).
//
// On this verification branch package.json "main" is the committed verification
// entry (src/verification/verificationIndex.ts) so an EAS preview build bundles
// the verification app. To demonstrate the ordinary production bundle excludes
// the diagnostic harness, export-production temporarily points "main" at the
// production entry (index.ts), exports that bundle, then restores "main". The
// restore is guaranteed by withEntrySwitch (src/verification/entrySwitch.ts)
// even if the export throws (F1).
//
// Usage: node scripts/export-production.mjs [outputDir]

import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { withEntrySwitch } from '../src/verification/entrySwitch.ts';

const projectRoot = resolve(import.meta.dirname, '..');
const pkgPath = resolve(projectRoot, 'package.json');
const VERIFY_MAIN = './src/verification/verificationIndex.ts';
const PRODUCTION_MAIN = 'index.ts';

function exportAndroid(outputDir) {
  const r = spawnSync(
    'npx',
    ['expo', 'export', '--platform', 'android', '--output-dir', outputDir],
    { cwd: projectRoot, stdio: 'inherit', encoding: 'utf8' },
  );
  return r.status ?? 1;
}

const out = process.argv[2] ?? 'dist-production';
const rc = await withEntrySwitch(pkgPath, VERIFY_MAIN, PRODUCTION_MAIN, async () =>
  exportAndroid(out),
);
if (rc !== 0) process.exit(rc);
console.log(`Exported production bundle to ${out}; restored main to "${VERIFY_MAIN}".`);
