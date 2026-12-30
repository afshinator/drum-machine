import { expect, type Page, test } from '@playwright/test';

async function waitForGridReady(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { name: 'Drum Machine' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save' })).toBeEnabled();
}

test('saves and reopens authored pattern through IndexedDB, reports induced failure and preserves prior committed state', async ({
  page,
}) => {
  await page.goto('./');
  await waitForGridReady(page);

  const kickBeat1 = page.getByRole('checkbox', { name: 'Kick beat 1' });
  const kickBeat2 = page.getByRole('checkbox', { name: 'Kick beat 2' });
  const snareBeat3 = page.getByRole('checkbox', { name: 'Snare beat 3' });

  await expect(kickBeat1).not.toBeChecked();
  await kickBeat1.click();
  await expect(kickBeat1).toBeChecked();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByTestId('save-status')).toHaveText('Saved');

  await page.reload();
  await waitForGridReady(page);
  await expect(kickBeat1).toBeChecked();
  await expect(kickBeat2).not.toBeChecked();
  await expect(snareBeat3).not.toBeChecked();
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Redo' })).toBeDisabled();

  // Unsaved in-memory edit, then induce a real IndexedDB write failure at the failing step.
  await snareBeat3.click();
  await expect(snareBeat3).toBeChecked();
  await page.evaluate(() => {
    IDBObjectStore.prototype.put = function put() {
      throw new DOMException('Quota exceeded during save test', 'QuotaExceededError');
    };
  });
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByTestId('save-status')).toContainText('Save failed:');
  await expect(page.getByTestId('save-status')).toContainText('Quota exceeded during save test');

  // In-memory project remains editable after failure.
  await expect(snareBeat3).toBeChecked();
  await kickBeat2.click();
  await expect(kickBeat2).toBeChecked();
  await kickBeat2.click();
  await expect(kickBeat2).not.toBeChecked();

  // Reopen restores the previously committed saved state only, with empty history.
  await page.reload();
  await waitForGridReady(page);
  await expect(kickBeat1).toBeChecked();
  await expect(kickBeat2).not.toBeChecked();
  await expect(snareBeat3).not.toBeChecked();
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Redo' })).toBeDisabled();
});

test('requests strict IndexedDB durability for explicit saves', async ({ page }) => {
  await page.goto('./');
  await waitForGridReady(page);
  await page.evaluate(() => {
    const originalTransaction = IDBDatabase.prototype.transaction;
    const globals = window as unknown as {
      __idbTransactionCalls: Array<{
        durability: string | undefined;
        mode: IDBTransactionMode | undefined;
      }>;
    };
    globals.__idbTransactionCalls = [];
    IDBDatabase.prototype.transaction = function patched(this: IDBDatabase, ...args: unknown[]) {
      const transaction = Reflect.apply(originalTransaction, this, args) as IDBTransaction;
      const options = args[2] as { durability?: string } | undefined;
      globals.__idbTransactionCalls.push({
        durability: options?.durability,
        mode: args[1] as IDBTransactionMode | undefined,
      });
      return transaction;
    } as unknown as IDBDatabase['transaction'];
  });

  await page.getByRole('checkbox', { name: 'Kick beat 1' }).click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByTestId('save-status')).toHaveText('Saved');

  const calls = await page.evaluate(() => {
    const globals = window as unknown as {
      __idbTransactionCalls: Array<{
        durability: string | undefined;
        mode: IDBTransactionMode | undefined;
      }>;
    };
    return globals.__idbTransactionCalls;
  });
  expect(calls).toContainEqual({ durability: 'strict', mode: 'readwrite' });
});

test('reports failure and preserves data when strict IndexedDB durability is unsupported', async ({
  page,
}) => {
  await page.goto('./');
  await waitForGridReady(page);
  await page.getByRole('checkbox', { name: 'Kick beat 1' }).click();
  await page.evaluate(() => {
    const originalTransaction = IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction = function patched(this: IDBDatabase, ...args: unknown[]) {
      if (args.length >= 3 && args[2] !== undefined) {
        throw new TypeError('durability options unsupported');
      }
      return Reflect.apply(originalTransaction, this, args) as IDBTransaction;
    } as unknown as IDBDatabase['transaction'];
  });

  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByTestId('save-status')).toContainText('Save failed:');
  await expect(page.getByTestId('save-status')).toContainText('strict durability is unsupported');

  await page.reload();
  await waitForGridReady(page);
  await expect(page.getByRole('checkbox', { name: 'Kick beat 1' })).not.toBeChecked();
});

test('aborts a staged overwrite inside the write success callback, preserves prior data, and allows a later save', async ({
  page,
}) => {
  await page.goto('./');
  await waitForGridReady(page);
  const kickBeat1 = page.getByRole('checkbox', { name: 'Kick beat 1' });
  const snareBeat3 = page.getByRole('checkbox', { name: 'Snare beat 3' });

  await kickBeat1.click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByTestId('save-status')).toHaveText('Saved');

  await snareBeat3.click();
  await expect(snareBeat3).toBeChecked();
  await page.evaluate(() => {
    const originalPut = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function patchedPut(
      this: IDBObjectStore,
      value: unknown,
      key?: IDBValidKey,
    ): IDBRequest<IDBValidKey> {
      const request =
        key === undefined ? originalPut.call(this, value) : originalPut.call(this, value, key);
      const transaction = this.transaction;
      request.addEventListener('success', () => {
        transaction.abort();
      });
      return request;
    };
  });

  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByTestId('save-status')).toContainText('Save failed:');
  await expect(snareBeat3).toBeChecked();

  await page.reload();
  await waitForGridReady(page);
  await expect(kickBeat1).toBeChecked();
  await expect(snareBeat3).not.toBeChecked();

  await snareBeat3.click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByTestId('save-status')).toHaveText('Saved');
  await page.reload();
  await waitForGridReady(page);
  await expect(kickBeat1).toBeChecked();
  await expect(snareBeat3).toBeChecked();
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
});
