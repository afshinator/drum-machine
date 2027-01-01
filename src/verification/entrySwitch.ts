import { readFile, writeFile } from 'node:fs/promises';

/**
 * Build-entry main switching used by the verification branch to prove
 * production-bundle exclusion while keeping the committed "main" as the
 * verification entry. Guarantees the original "main" is restored even when the
 * build step between switch and restore throws (F1). Pure and testable.
 */
export async function withEntrySwitch<T>(
  pkgPath: string,
  originalMain: string,
  temporaryMain: string,
  run: () => Promise<T>,
): Promise<T> {
  const pkg: { main?: unknown } = JSON.parse(await readFile(pkgPath, 'utf8'));
  if (pkg.main !== originalMain) {
    throw new Error(
      `refusing: package.json "main" is "${String(pkg.main)}", expected "${originalMain}"`,
    );
  }
  pkg.main = temporaryMain;
  await writeFile(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
  try {
    return await run();
  } finally {
    pkg.main = originalMain;
    await writeFile(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
  }
}
