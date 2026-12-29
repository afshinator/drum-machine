import { expect, test } from '@playwright/test';
import { normalizeBasePath } from '../../src/config/basePath';

test('renders the scaffold screen and loads its assets', async ({ page }) => {
  const failedResponses: string[] = [];
  const failedRequests: string[] = [];
  const pageErrors: string[] = [];
  page.on('response', (response) => {
    if (response.status() >= 400) failedResponses.push(`${response.status()} ${response.url()}`);
  });
  page.on('requestfailed', (request) => {
    failedRequests.push(`${request.url()} ${request.failure()?.errorText ?? ''}`);
  });
  page.on('pageerror', (error) => {
    pageErrors.push(error.message);
  });

  await page.goto('./');
  await page.waitForLoadState('load');
  await expect(page.getByRole('heading', { name: 'Drum Machine' })).toBeVisible();
  await expect(page.getByText('Scaffold ready')).toBeVisible();

  const expectedBase = normalizeBasePath(process.env.EXPO_BASE_PATH);
  const scriptSrc = await page.locator('script[src]').first().getAttribute('src');
  expect(scriptSrc).toBeTruthy();
  expect(scriptSrc?.startsWith(`${expectedBase}_expo/`)).toBe(true);

  expect(failedResponses).toEqual([]);
  expect(failedRequests).toEqual([]);
  expect(pageErrors).toEqual([]);
});
