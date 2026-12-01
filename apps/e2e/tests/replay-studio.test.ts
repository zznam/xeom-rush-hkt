import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { cityAtTick, calculateFare, type TripRecord } from '@xeom-rush/shared';
import {
  MAX_SAMPLES,
  MAX_REPLAYS,
  ReplayRecorder,
  annotate,
  clipStats,
  decodeReplay,
  editReplay,
  listReplays,
  replayCsv,
  sampleAt,
  speedAt,
  writeReplay,
  type ReplayFeed,
} from '../../client/src/game/replay';

const summary = {
  distance: 0,
  cleanTrips: 0,
  baseFares: 0,
  bonuses: 0,
  tips: 0,
  fines: 0,
  fastestTripTicks: 0,
  visited: [],
};
const feed = (
  x: number,
  extra: Partial<ReplayFeed['player']> = {},
  recent: TripRecord[] = [],
  rain = false,
): ReplayFeed => ({
  connected: true,
  player: { x, y: 2050, passengerId: null, ...extra },
  gameplay: { city: { ...cityAtTick(400), rain }, summary: { ...summary, recentTrips: recent } },
});
const trip = (id: string): TripRecord => ({
  id,
  kind: 'passenger',
  completedAt: 3,
  durationTicks: 2,
  distance: 80,
  clean: true,
  fare: calculateFare(10000),
});

test('replay samples actual events once, preserves gaps, and measures only observed movement', () => {
  const recorder = new ReplayRecorder('career', 0, 1, 'demo'),
    old = trip('old'),
    fresh = trip('fresh');
  recorder.sample(0, { ...feed(1950), gameplay: null });
  recorder.sample(500, feed(1950, {}, [old]));
  recorder.sample(650, feed(1980));
  recorder.sample(
    1000,
    feed(2030, { passengerId: 'ride', lastViolation: { type: 'red-light', amount: 50, tick: 37 } }, [old], true),
  );
  recorder.sample(1500, feed(2100, { lastViolation: { type: 'red-light', amount: 50, tick: 37 } }, [fresh, old], true));
  recorder.sample(1700, { ...feed(2100), connected: false });
  recorder.sample(2000, feed(3000, {}, [fresh, old], true));
  const r = recorder.replay;
  expect(r.points).toHaveLength(5);
  expect(r.events.map((e) => e.kind)).toEqual(['pickup', 'incident', 'district', 'weather', 'delivery', 'gap']);
  expect(clipStats(r.points, 0, 4)).toMatchObject({
    distance: 150,
    seconds: 1.5,
    idle: 0.5,
    loaded: 0.5,
    peak: 160,
    average: 100,
  });
  expect(speedAt(r.points, 4)).toBeNull();
  expect(sampleAt(r.points, 1499)).toBe(2);
  expect(sampleAt(r.points, 5000, 1, 3)).toBe(3);
  expect(replayCsv(r, 2, 4).split('\r\n')).toEqual([
    'seconds,x_m,y_m,speed_m_s,on_trip,rain,signal_gap',
    '0,2030,2050,,1,1,0',
    '0.5,2100,2050,140.0,0,1,0',
    '1,3000,2050,,0,1,1',
  ]);
  const marked = annotate(r, 2, 'lap', 'Đoạn chợ');
  expect(marked.events.find((e) => e.kind === 'lap')?.sample).toBe(2);
  expect(annotate(marked, 2, 'lap', 'Đoạn chợ')).toBe(marked);
});

test('sample and library limits, independent saved keys, and corrupt recordings are handled', () => {
  const recorder = new ReplayRecorder('friends', 0, 1, 'demo');
  for (let i = 0; i < MAX_SAMPLES + 2; i++) recorder.sample(i * 500, feed(2000));
  expect(recorder.replay.points).toHaveLength(MAX_SAMPLES);
  expect(recorder.full).toBeTruthy();
  const valid = { ...recorder.replay, points: recorder.replay.points.slice(0, 2) };
  expect(decodeReplay(JSON.stringify(valid))).toEqual(valid);
  for (const invalid of [
    { ...valid, version: 2 },
    { ...valid, points: [valid.points[1], valid.points[0]] },
    { ...valid, events: [{ sample: 8, kind: 'lap', label: 'x' }] },
  ])
    expect(decodeReplay(JSON.stringify(invalid))).toBeNull();
  const map = new Map<string, string>();
  const store: Storage = {
    get length() {
      return map.size;
    },
    key: (i) => [...map.keys()][i] ?? null,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
    clear: () => map.clear(),
  };
  store.setItem('other-data', 'keep');
  store.setItem('xeom:replay:v1:broken', '[]');
  for (let i = 0; i < MAX_REPLAYS + 2; i++) writeReplay(store, { ...valid, id: `ride-${i}`, startedAt: i });
  expect(listReplays(store).map((r) => r.id)).toEqual(['ride-7', 'ride-6', 'ride-5', 'ride-4', 'ride-3', 'ride-2']);
  expect(store.getItem('other-data')).toBe('keep');
  // Deliver a stale tab's title and note after the deleting tab has finished scanning.
  const orphan = 'xeom:replay-edit:v1:ride-0:';
  const live = 'xeom:replay-edit:v1:ride-7:name';
  store.setItem(live, 'Keep this name');
  // Preserve metadata beside an extant capture even if this reader cannot decode its legacy ID.
  const legacyId = 'ride:legacy_2026-01';
  store.setItem('xeom:replay:v1:' + legacyId, JSON.stringify({ ...valid, id: legacyId }));
  const legacyEdits = 'xeom:replay-edit:v1:' + legacyId + ':';
  store.setItem(legacyEdits + 'name', 'Legacy title');
  store.setItem(legacyEdits + 'mark:[0,"note","note:name"]', '1');
  store.setItem(orphan + 'name', 'Late rename');
  store.setItem(orphan + 'mark:[0,"note","late"]', '1');
  expect(listReplays(store)[0].name).toBe('Keep this name');
  expect([...map.keys()].filter((key) => key.startsWith(orphan))).toEqual([]);
  store.setItem(orphan + 'name', 'Even later');
  expect(editReplay(store, 'ride-0', { type: 'name', name: 'Still deleted' })).toBe(false);
  expect(store.getItem(orphan + 'name')).toBeNull();
  expect(store.getItem(live)).toBe('Keep this name');
  expect(store.getItem(legacyEdits + 'name')).toBe('Legacy title');
  expect(store.getItem(legacyEdits + 'mark:[0,"note","note:name"]')).toBe('1');
  const crowded = {
    ...valid,
    events: Array.from({ length: 250 }, () => ({ kind: 'note' as const, sample: 0, label: 'mốc' })),
  };
  expect(annotate(crowded, 0, 'lap', 'extra')).toBe(crowded);
});

test('a driver opts in, records while steering, scrubs, bookmarks, compares, downloads and reopens a replay', async ({
  page,
  request,
}) => {
  test.setTimeout(60_000);
  await page.addInitScript(() => localStorage.setItem('xeom:tutorial', 'done'));
  const join = async () => {
    await page.goto('/');
    await page.locator('#username').fill('ReplayRider');
    await page.locator('button[type="submit"]').click();
    await expect(page.locator('.hud-summary')).toBeVisible();
  };
  const studio = page.getByRole('region', { name: 'Phòng xem lại' });
  const open = async () => {
    await page.getByRole('button', { name: 'Hồ sơ', exact: true }).click();
    await page.getByRole('button', { name: 'Điều hành', exact: true }).click();
    await page.getByRole('button', { name: 'Xem lại', exact: true }).click();
  };
  await join();
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('xeom:replay:')))).toHaveLength(
    0,
  );
  const port = process.env.E2E_SERVER_PORT || '3003',
    guest = await page.evaluate((host) => localStorage.getItem(`xeom:guest:${host}`), `localhost:${port}`);
  const fixture = async (data: Record<string, unknown>) => {
    const r = await request.post(`http://localhost:${port}/api/test/gameplay`, { data: { guest, ...data } });
    expect(r.ok()).toBeTruthy();
    return r.json();
  };
  await fixture({ action: 'position', x: 2050, y: 2050 });
  await open();
  await studio.getByRole('button', { name: 'Bắt đầu ghi hành trình' }).click();
  await expect(studio.getByText(/Đang ghi/)).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.down('s');
  try {
    await expect
      .poll(async () => (await fixture({ action: 'state' })).player.y, { intervals: [100] })
      .toBeGreaterThan(2230);
  } finally {
    await page.keyboard.up('s');
  }
  await open();
  await expect
    .poll(async () => Number((await studio.getByText(/Đang ghi/).innerText()).match(/(\d+) mẫu/)?.[1]))
    .toBeGreaterThan(2);
  await studio.getByRole('button', { name: 'Dừng và lưu bản ghi' }).click();
  const cursor = studio.getByRole('slider');
  await cursor.focus();
  await page.keyboard.press('End');
  await studio.getByLabel('Nội dung mốc').fill('Vòng thử');
  await studio.getByRole('button', { name: 'Thêm mốc vòng' }).click();
  await studio.getByLabel('Loại sự kiện').selectOption('lap');
  await expect(studio.getByRole('button', { name: /s · Vòng thử/ })).toBeVisible();
  await studio.getByRole('button', { name: 'Ghim đoạn đối chiếu' }).click();
  await expect(studio.getByText(/Đối chiếu với/)).toBeVisible();
  await cursor.focus();
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowRight');
  await studio.getByRole('button', { name: 'Đặt đầu đoạn' }).click();
  await expect(cursor).toHaveAttribute('min', '1');
  await studio.getByLabel('Tốc độ phát').selectOption('4');
  await studio.getByRole('button', { name: 'Phát lại' }).click();
  await expect(studio.getByRole('button', { name: 'Phát lại' })).toBeVisible();
  const download = page.waitForEvent('download');
  await studio.getByRole('button', { name: 'Tải CSV đoạn' }).click();
  const csv = await download;
  expect(csv.suggestedFilename()).toMatch(/^xeom-replay-.*-1-\d+\.csv$/);
  const text = await readFile((await csv.path())!, 'utf8');
  expect(text).toContain('on_trip,rain,signal_gap');
  await studio.getByLabel('Tên bản ghi').fill('Ca bến xe');
  await studio.getByRole('button', { name: 'Lưu tên' }).click();
  await join();
  await open();
  await expect(studio.getByLabel('Tên bản ghi')).toHaveValue('Ca bến xe');
  await studio.getByRole('button', { name: 'Xóa bản ghi', exact: true }).click();
  await studio.getByRole('button', { name: 'Xác nhận xóa bản ghi' }).click();
  await expect(studio.getByText(/Chưa có bản ghi/)).toBeVisible();
});

test('ending a shift flushes the local recording once and a temporary quota failure can be retried after rejoining', async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.addInitScript(() => {
    localStorage.setItem('xeom:tutorial', 'done');
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith('xeom:replay:v1:')) {
        if (sessionStorage.getItem('simulate-replay-quota') === 'yes')
          throw new DOMException('Full', 'QuotaExceededError');
        original.call(sessionStorage, 'replay-writes', String(Number(sessionStorage.getItem('replay-writes')) + 1));
      }
      return original.call(this, key, value);
    };
  });
  await page.goto('/');
  const join = async () => {
    await page.locator('#username').fill('ReplayArchive');
    await page.locator('button[type="submit"]').click();
    await expect(page.locator('.hud-summary')).toBeVisible();
  };
  const open = async () => {
    await page.getByRole('button', { name: 'Hồ sơ', exact: true }).click();
    await page.getByRole('button', { name: 'Điều hành', exact: true }).click();
    await page.getByRole('button', { name: 'Xem lại', exact: true }).click();
  };
  const studio = page.getByRole('region', { name: 'Phòng xem lại' }),
    end = page.getByRole('button', { name: 'Kết thúc', exact: true });
  const writes = () => page.evaluate(() => Number(sessionStorage.getItem('replay-writes')));
  const saved = () =>
    page.evaluate(() =>
      Object.keys(localStorage)
        .filter((k) => k.startsWith('xeom:replay:v1:'))
        .map((k) => JSON.parse(localStorage.getItem(k)!)),
    );
  for (const blocked of [false, true]) {
    await join();
    await open();
    if (blocked) await page.evaluate(() => sessionStorage.setItem('simulate-replay-quota', 'yes'));
    await studio.getByRole('button', { name: 'Bắt đầu ghi hành trình' }).click();
    await expect
      .poll(async () => Number((await studio.getByText(/Đang ghi/).innerText()).match(/(\d+) mẫu/)?.[1]))
      .toBeGreaterThanOrEqual(3);
    expect(await writes()).toBe(blocked ? 1 : 0);
    await page.keyboard.press('Escape');
    await end.click();
    await expect(page.getByRole('dialog', { name: 'Kết quả ca xe' })).toBeVisible();
    await expect.poll(writes).toBe(1);
    const archive = await saved();
    expect(archive).toHaveLength(1);
    expect(archive[0].points.length).toBeGreaterThanOrEqual(3);
    await page.getByRole('button', { name: 'Chơi tiếp ↗' }).click();
  }
  await page.reload();
  await join();
  await open();
  await expect(studio.getByLabel('Bản ghi đã lưu').locator('option')).toHaveCount(2);
  await page.evaluate(() => sessionStorage.removeItem('simulate-replay-quota'));
  await studio.getByRole('button', { name: 'Thử lưu lại bản ghi' }).click();
  await expect.poll(writes).toBe(2);
  expect(await saved()).toHaveLength(2);
});

test('only fresh, distinct authoritative snapshots add samples or connected time', () => {
  const recorder = new ReplayRecorder('career', 0);
  recorder.sample(0, { ...feed(2000), player: null }, NaN);
  recorder.sample(500, feed(2000), 490);
  recorder.sample(1000, feed(2000), 490);
  recorder.sample(2100, feed(2000), 490);
  recorder.sample(2600, feed(2010), 2590);
  recorder.sample(3100, feed(2060), 3090);
  expect(recorder.replay.points.map((p) => p.t)).toEqual([500, 2600, 3100]);
  expect(recorder.replay.events.map((e) => e.kind)).toEqual(['gap']);
  expect(clipStats(recorder.replay.points, 0, 2)).toMatchObject({ seconds: 0.5, distance: 50, idle: 0 });
});

test('two browser tabs keep separate captures and concurrent annotations; deletion wins over stale edits', async ({
  page,
  context,
}) => {
  const second = await context.newPage();
  await Promise.all([page.goto('/'), second.goto('/')]);
  const modulePath = '/src/game/replay.ts';
  const create = async (tab: typeof page, id: string) =>
    tab.evaluate(
      async ({ modulePath, id }) => {
        const { ReplayRecorder, writeReplay } = await import(modulePath);
        const recorder = new ReplayRecorder('career', 0, 1, id);
        recorder.sample(0, { connected: true, player: { x: 2050, y: 2050, passengerId: null }, gameplay: null });
        writeReplay(localStorage, recorder.replay);
      },
      { modulePath, id },
    );
  await Promise.all([create(page, 'first'), create(second, 'second')]);
  const edit = async (tab: typeof page, changes: import('../../client/src/game/replay').ReplayEdit[]) =>
    tab.evaluate(
      async ({ changes, modulePath }) => {
        const { editReplay } = await import(modulePath);
        return changes.map((change) => editReplay(localStorage, 'first', change));
      },
      { changes, modulePath },
    );
  await Promise.all([
    edit(page, [
      { type: 'name', name: 'Trung tâm' },
      { type: 'mark', kind: 'note', sample: 0, label: 'Qua cầu' },
    ]),
    edit(second, [{ type: 'mark', kind: 'lap', sample: 0, label: 'Vòng đầu' }]),
  ]);
  const list = () => page.evaluate(async (path) => (await import(path)).listReplays(localStorage), modulePath);
  const rows = await list();
  expect(rows).toHaveLength(2);
  const edited = rows.find((r: { id: string }) => r.id === 'first');
  expect(edited.name).toBe('Trung tâm');
  expect(edited.events.map((e: { label: string }) => e.label).sort()).toEqual(['Qua cầu', 'Vòng đầu'].sort());
  await Promise.all([
    second.evaluate(async (path) => (await import(path)).deleteReplay(localStorage, 'first'), modulePath),
    edit(page, [{ type: 'name', name: 'Stale' }]),
  ]);
  expect(await edit(page, [{ type: 'mark', kind: 'lap', sample: 0, label: 'Muộn' }])).toEqual([false]);
  expect((await list()).map((r: { id: string }) => r.id)).toEqual(['second']);
  expect(
    await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('xeom:replay-edit:v1:first:'))),
  ).toEqual([]);
});
