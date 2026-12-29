import { expect, test } from '@playwright/test';

test('renders the scaffold screen and loads its assets', async ({ page }) => {
  const failedResponses: string[] = [];
  page.on('response', (response) => {
    if (response.status() >= 400) failedResponses.push(`${response.status()} ${response.url()}`);
  });

  await page.goto('./');
  await expect(page.getByRole('heading', { name: 'Drum Machine' })).toBeVisible();
  await expect(page.getByText('Scaffold ready')).toBeVisible();
  expect(failedResponses).toEqual([]);
});
