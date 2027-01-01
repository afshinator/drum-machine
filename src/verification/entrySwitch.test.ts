import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { withEntrySwitch } from './entrySwitch';

function pkgJson(main: string): string {
  return `${JSON.stringify({ name: 'dummy', main }, null, 2)}\n`;
}

describe('withEntrySwitch (T7A F1 restore-on-failure)', () => {
  it('switches main, runs, and restores the original main on success', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'entry-switch-'));
    const pkgPath = join(dir, 'package.json');
    await writeFile(pkgPath, pkgJson('index.ts'));
    const out = await withEntrySwitch(pkgPath, 'index.ts', './verification.ts', async () => {
      expect(JSON.parse(await readFile(pkgPath, 'utf8')).main).toBe('./verification.ts');
      return 42;
    });
    expect(out).toBe(42);
    expect(JSON.parse(await readFile(pkgPath, 'utf8')).main).toBe('index.ts');
    await rm(dir, { recursive: true, force: true });
  });

  it('restores the original main even when the run throws (F1)', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'entry-switch-'));
    const pkgPath = join(dir, 'package.json');
    await writeFile(pkgPath, pkgJson('index.ts'));
    await expect(
      withEntrySwitch(pkgPath, 'index.ts', './verification.ts', async () => {
        throw new Error('build failed');
      }),
    ).rejects.toThrow('build failed');
    expect(JSON.parse(await readFile(pkgPath, 'utf8')).main).toBe('index.ts');
    await rm(dir, { recursive: true, force: true });
  });

  it('refuses to switch when the current main is not the expected original', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'entry-switch-'));
    const pkgPath = join(dir, 'package.json');
    await writeFile(pkgPath, pkgJson('./other.ts'));
    await expect(
      withEntrySwitch(pkgPath, 'index.ts', './verification.ts', async () => undefined),
    ).rejects.toThrow(/refusing/);
    await rm(dir, { recursive: true, force: true });
  });
});
