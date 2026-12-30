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
  context: BaseAudioContext | null;
};

async function installAudioInstrumentation(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const state = {
      sources: [] as AudioSourceRecord[],
      context: null as BaseAudioContext | null,
    };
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
      state.context = this.context;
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

async function readAudioTime(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      (window as unknown as { __audioState: AudioInstrumentation }).__audioState.context
        ?.currentTime ?? 0,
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

test('Stop cancels all active voices and prevents post-stop scheduling across due windows', async ({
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

  // Cross both the beat-3 and next-cycle beat-1 scheduling windows (lookahead 250 + wake 50).
  await page.waitForTimeout(2200);
  const laterSources = (await readAudioSources(page)).filter((source) => source.when !== null);
  expect(laterSources).toHaveLength(beforeStop.length);
});

test('cancels active voices on pause and preserves musical phase on resume', async ({ page }) => {
  await installAudioInstrumentation(page);
  await page.goto('./');
  await waitForGridReady(page);
  await page.getByRole('checkbox', { name: 'Kick beat 1' }).click();
  await page.getByRole('checkbox', { name: 'Kick beat 3' }).click();
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.getByTestId('transport-status')).toHaveText('Playing');

  await page.waitForFunction(
    () => {
      const state = (window as unknown as { __audioState: AudioInstrumentation }).__audioState;
      return state.sources.filter((source) => source.when !== null).length >= 2;
    },
    undefined,
    { timeout: 5000 },
  );
  const beforePause = (await readAudioSources(page)).filter((source) => source.when !== null);
  expect(beforePause).toHaveLength(2);
  const firstWhen = beforePause[0]?.when ?? 0;
  const beat3When = beforePause[1]?.when ?? 0;
  expect(beat3When).toBeGreaterThan(firstWhen + 0.95);
  expect(beat3When).toBeLessThan(firstWhen + 1.05);

  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(page.getByTestId('transport-status')).toHaveText('Paused');
  const pauseTime = await readAudioTime(page);
  const afterPause = (await readAudioSources(page)).filter((source) => source.when !== null);
  expect(afterPause).toHaveLength(2);
  expect(afterPause[1]?.stopped).toBe(true);

  await page.waitForTimeout(900);
  const whilePaused = (await readAudioSources(page)).filter((source) => source.when !== null);
  expect(whilePaused).toHaveLength(2);

  const resumeRequestTime = await readAudioTime(page);
  await page.getByRole('button', { name: 'Resume' }).click();
  await expect(page.getByTestId('transport-status')).toHaveText('Playing');
  await page.waitForFunction(
    () => {
      const state = (window as unknown as { __audioState: AudioInstrumentation }).__audioState;
      return state.sources.filter((source) => source.when !== null).length >= 3;
    },
    undefined,
    { timeout: 4000 },
  );
  const afterResume = (await readAudioSources(page)).filter((source) => source.when !== null);
  expect(afterResume).toHaveLength(3);
  const resumedBeat3 = afterResume[2];
  const headroomSeconds = DEFAULT_STARTUP_HEADROOM_MS / 1000;
  const preservedPosition = Math.max(0, pauseTime - firstWhen);
  const expectedWhen = resumeRequestTime + headroomSeconds + (1 - preservedPosition);
  expect(Math.abs((resumedBeat3?.when ?? 0) - expectedWhen)).toBeLessThan(0.25);
  expect(resumedBeat3?.when ?? 0).toBeLessThan(resumeRequestTime + headroomSeconds + 1);

  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(page.getByTestId('transport-status')).toHaveText('Stopped');
});
