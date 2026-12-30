import { expect, type Page, test } from '@playwright/test';
import { DEFAULT_STARTUP_HEADROOM_MS } from '../../src/audio/platformTransportEngine';

async function waitForGridReady(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { name: 'Drum Machine' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save' })).toBeEnabled();
}

type AudioSourceRecord = {
  id: number;
  when: number | null;
  calledAt: number | null;
  stopped: boolean;
};

type AudioInstrumentation = {
  sources: AudioSourceRecord[];
};

async function installAudioInstrumentation(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const state = { sources: [] as AudioSourceRecord[] };
    (window as unknown as { __audioState: AudioInstrumentation }).__audioState = state;
    let nextId = 1;
    const records = new WeakMap<AudioBufferSourceNode, AudioSourceRecord>();
    const originalStart = AudioBufferSourceNode.prototype.start;
    const originalStop = AudioBufferSourceNode.prototype.stop;
    AudioBufferSourceNode.prototype.start = function patchedStart(
      this: AudioBufferSourceNode,
      when?: number,
      offset?: number,
      duration?: number,
    ): void {
      const record: AudioSourceRecord = {
        id: nextId,
        when: typeof when === 'number' ? when : 0,
        calledAt: this.context.currentTime,
        stopped: false,
      };
      nextId += 1;
      state.sources.push(record);
      records.set(this, record);
      originalStart.call(this, when, offset, duration);
    };
    AudioBufferSourceNode.prototype.stop = function patchedStop(
      this: AudioBufferSourceNode,
      when?: number,
    ): void {
      const record = records.get(this);
      if (record) record.stopped = true;
      originalStop.call(this, when);
    };
  });
}

async function readAudioSources(page: Page): Promise<AudioSourceRecord[]> {
  return page.evaluate(
    () => (window as unknown as { __audioState: AudioInstrumentation }).__audioState.sources,
  );
}

test('schedules first beats with startup headroom and audio-clock-relative timestamps', async ({
  page,
}) => {
  await installAudioInstrumentation(page);
  await page.goto('./');
  await waitForGridReady(page);
  await page.getByRole('checkbox', { name: 'Kick beat 1' }).click();
  await page.getByRole('checkbox', { name: 'Snare beat 1' }).click();
  await page.getByRole('checkbox', { name: 'Kick beat 3' }).click();
  await page.getByRole('checkbox', { name: 'Snare beat 3' }).click();
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.getByTestId('transport-status')).toHaveText('Playing');

  await page.waitForFunction(
    () => {
      const state = (window as unknown as { __audioState: AudioInstrumentation }).__audioState;
      return state.sources.filter((source) => source.when !== null).length >= 4;
    },
    undefined,
    { timeout: 6000 },
  );

  const sources = (await readAudioSources(page)).filter((source) => source.when !== null);
  const headroomSeconds = DEFAULT_STARTUP_HEADROOM_MS / 1000;
  const firstWhen = sources[0]?.when ?? 0;
  const firstBeatSources = sources.filter(
    (source) => source.when !== null && Math.abs(source.when - firstWhen) < 0.05,
  );
  const thirdBeatSources = sources.filter(
    (source) => source.when !== null && Math.abs(source.when - (firstWhen + 1)) < 0.05,
  );
  expect(firstBeatSources).toHaveLength(2);
  expect(thirdBeatSources).toHaveLength(2);
  const firstLead = firstWhen - (sources[0]?.calledAt ?? 0);
  expect(firstLead).toBeGreaterThan(headroomSeconds * 0.5);
  expect(firstLead).toBeLessThan(headroomSeconds * 2);
  expect(thirdBeatSources[0]?.when ?? 0).toBeGreaterThan(firstWhen + 0.95);
  expect(thirdBeatSources[0]?.when ?? 0).toBeLessThan(firstWhen + 1.05);

  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(page.getByTestId('transport-status')).toHaveText('Stopped');
});

test('Stop cancels all active voices and prevents post-stop scheduling', async ({ page }) => {
  await installAudioInstrumentation(page);
  await page.goto('./');
  await waitForGridReady(page);
  await page.getByRole('checkbox', { name: 'Kick beat 1' }).click();
  await page.getByRole('checkbox', { name: 'Snare beat 1' }).click();
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.getByTestId('transport-status')).toHaveText('Playing');

  await page.waitForFunction(
    () => {
      const state = (window as unknown as { __audioState: AudioInstrumentation }).__audioState;
      return state.sources.filter((source) => source.when !== null).length >= 2;
    },
    undefined,
    { timeout: 4000 },
  );
  const beforeStop = (await readAudioSources(page)).filter((source) => source.when !== null);
  expect(beforeStop).toHaveLength(2);
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(page.getByTestId('transport-status')).toHaveText('Stopped');

  const afterStop = (await readAudioSources(page)).filter((source) => source.when !== null);
  expect(afterStop).toHaveLength(beforeStop.length);
  expect(afterStop.every((source) => source.stopped)).toBe(true);

  await page.waitForTimeout(700);
  const laterSources = (await readAudioSources(page)).filter((source) => source.when !== null);
  expect(laterSources).toHaveLength(beforeStop.length);
});
