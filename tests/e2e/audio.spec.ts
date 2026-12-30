import { expect, type Page, test } from '@playwright/test';

async function waitForGridReady(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { name: 'Drum Machine' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save' })).toBeEnabled();
}

type AudioCalls = {
  starts: Array<{ when: number }>;
  stops: number;
};

test('schedules and stops real web audio voices from the audio clock', async ({ page }) => {
  await page.addInitScript(() => {
    const globals = window as unknown as {
      __audioCalls: { starts: Array<{ when: number }>; stops: number };
    };
    globals.__audioCalls = { starts: [], stops: 0 };
    const originalCreateBufferSource = window.AudioContext.prototype.createBufferSource;
    window.AudioContext.prototype.createBufferSource = function patchedCreateBufferSource(
      this: AudioContext,
    ): AudioBufferSourceNode {
      const source = originalCreateBufferSource.call(this);
      const originalStart = source.start.bind(source);
      const originalStop = source.stop.bind(source);
      source.start = (when?: number, offset?: number, duration?: number): void => {
        globals.__audioCalls.starts.push({ when: typeof when === 'number' ? when : 0 });
        originalStart(when, offset, duration);
      };
      source.stop = (when?: number): void => {
        globals.__audioCalls.stops += 1;
        originalStop(when);
      };
      return source;
    } as AudioContext['createBufferSource'];
  });

  await page.goto('./');
  await waitForGridReady(page);
  await page.getByRole('checkbox', { name: 'Kick beat 1' }).click();
  await page.getByRole('checkbox', { name: 'Kick beat 3' }).click();
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.getByTestId('transport-status')).toHaveText('Playing');

  await page.waitForFunction(
    () => {
      const globals = window as unknown as { __audioCalls: { starts: unknown[] } };
      return globals.__audioCalls.starts.length >= 2;
    },
    undefined,
    { timeout: 6000 },
  );
  const calls = await page.evaluate(
    () => (window as unknown as { __audioCalls: AudioCalls }).__audioCalls,
  );
  expect(calls.starts.length).toBeGreaterThanOrEqual(2);
  const firstStart = calls.starts[0]?.when ?? 0;
  const secondStart = calls.starts[1]?.when ?? 0;
  expect(secondStart - firstStart).toBeGreaterThan(0.9);
  expect(secondStart - firstStart).toBeLessThan(1.1);

  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(page.getByTestId('transport-status')).toHaveText('Stopped');
  const stops = await page.evaluate(
    () => (window as unknown as { __audioCalls: AudioCalls }).__audioCalls.stops,
  );
  expect(stops).toBeGreaterThan(0);
});
