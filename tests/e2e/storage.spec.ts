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
