import { test, expect } from '@playwright/test';
import {
  applyField,
  emptyFieldBook,
  edition,
  possible,
  recommendStation,
  siteFor,
  surveyDay,
  measure,
  type FieldAction,
  type FieldBook,
} from '../../client/src/game/radio-hunt';
import type { Vector2D } from '@xeom-rush/shared';

const day = surveyDay(Date.UTC(2026, 11, 1));
const start = (mode: 'assisted' | 'expert' = 'assisted') => applyField(emptyFieldBook(), { type: 'start', mode, day });
const apply = (book: FieldBook, ...actions: FieldAction[]) => actions.reduce(applyField, book);
const a = { x: 2050, y: 600 },
  b = { x: 2050, y: 2250 };

test('daily signals occupy separate districts and measurement intersections never discard the real signal', () => {
  expect(surveyDay(Date.UTC(2026, 11, 1, 16, 59))).toBe(day);
  expect(surveyDay(Date.UTC(2026, 11, 1, 17))).toBe(day + 1);
  for (let n = day; n < day + 150; n++) {
    const sequence = edition(n);
    expect(new Set([sequence.beacon, ...sequence.targets].map((id) => siteFor(id).district)).size).toBe(4);
    const book = apply(
      emptyFieldBook(),
      { type: 'start', day: n, mode: 'assisted' },
      { type: 'scan', sensor: 'range', at: a },
      { type: 'scan', sensor: 'echo', at: b },
      { type: 'scan', sensor: 'bearing', at: b },
    );
    expect(possible(book.run!).map((s) => s.id)).toContain(sequence.targets[0]);
    const recommended = recommendStation(book.run!);
    if (recommended) {
      const rows = possible(book.run!).map((site) =>
        measure(site, { at: recommended.site, precision: 500, kind: 'range', previous: null }),
      );
      expect(Math.max(...rows.map((v) => rows.filter((r) => r === v).length))).toBe(recommended.largest);
    }
  }
});
test('range calibration, echo baseline, assisted analysis, wrong field fixes and manual notes respect budgets', () => {
  const { beacon, targets } = edition(day);
  let book = start();
  const baseline = structuredClone(book);
  expect(() => apply(book, { type: 'scan', sensor: 'echo', at: a })).toThrow(/250/);
  expect(() => apply(book, { type: 'calibrate', at: a })).toThrow(/trạm/);
  book = apply(
    book,
    { type: 'scan', sensor: 'range', at: a },
    { type: 'calibrate', at: siteFor(beacon) },
    { type: 'scan', sensor: 'range', at: b },
  );
  expect(book.run!.leg.readings.map((r) => r.precision)).toEqual([500, 100]);
  expect(() => apply(book, { type: 'calibrate', at: siteFor(beacon) })).toThrow();
  expect(() => apply(book, { type: 'scan', sensor: 'range', at: b })).toThrow(/150/);
  expect(() => apply(book, { type: 'scan', sensor: 'bearing', at: { x: NaN, y: 0 } })).toThrow();
  const prior = book.run!.battery;
  book = apply(
    book,
    { type: 'intersect' },
    { type: 'hint' },
    { type: 'mark', site: targets[0] },
    { type: 'pin', site: beacon },
    { type: 'verify', at: siteFor(beacon) },
  );
  expect(book.run!.battery).toBe(prior - 7);
  expect(possible(book.run!).map((s) => s.id)).toContain(targets[0]);
  expect(book.run!.leg.rejected).toEqual([beacon]);
  expect(baseline).toEqual(start());
  expect(() => apply(start('expert'), { type: 'scan', sensor: 'range', at: a }, { type: 'intersect' })).toThrow(
    /chuyên gia/,
  );
});
test('three physical fixes advance the chain, archive itemized scores and support same-edition replay', () => {
  let book = start('expert');
  const { targets } = edition(day);
  for (const [i, id] of targets.entries()) {
    book = apply(book, { type: 'pin', site: id }, { type: 'scan', sensor: 'range', at: a });
    expect(() => apply(book, { type: 'verify', at: siteFor(id) })).toThrow(/hai vị trí/);
    book = apply(book, { type: 'scan', sensor: 'echo', at: b });
    expect(() => apply(book, { type: 'verify', at: { x: 0, y: 0 } })).toThrow(/85/);
    book = apply(book, { type: 'verify', at: siteFor(id) });
    if (i < 2)
      expect(book.run).toMatchObject({ stage: i + 1, battery: 7, leg: { readings: [], rejected: [], pin: null } });
  }
  expect(book.run).toBeNull();
  expect(book.results[0].reports.map((s) => s.target)).toEqual(targets);
  expect(book.results[0].points).toBe(book.results[0].reports.reduce((t, r) => t + r.points, 0));
  expect(apply(book, { type: 'start', day: book.results[0].day, mode: 'expert' }).run?.stage).toBe(0);
});
test('a driver takes real field readings, returns to a map pin and recovers the case after a new shift', async ({
  page,
  request,
}) => {
  test.setTimeout(55000);
  await page.addInitScript(() => localStorage.setItem('xeom:tutorial', 'done'));
  async function join() {
    await page.locator('#username').fill('DoSong');
    await page.locator('button[type=submit]').click();
    await expect(page.locator('.connection-cover')).toHaveCount(0);
    await page.getByRole('button', { name: 'Hồ sơ', exact: true }).click();
    await page.getByRole('button', { name: 'Khám phá', exact: true }).click();
    await page.getByRole('button', { name: 'Dò sóng', exact: true }).click();
  }
  await page.goto('/');
  await join();
  const port = process.env.E2E_SERVER_PORT || '3003';
  const guest = await page.evaluate((host) => localStorage.getItem('xeom:guest:' + host), 'localhost:' + port);
  const panel = page.getByRole('region', { name: 'Trạm dò sóng' });
  const place = async (p: Vector2D) => {
    const response = await request.post('http://localhost:' + port + '/api/test/gameplay', {
      data: { guest, action: 'position', x: p.x, y: p.y },
    });
    expect(response.ok()).toBe(true);
    await expect(panel.getByLabel('Vị trí máy thu')).toContainText('(' + p.x + ', ' + p.y + ')');
  };
  await panel.getByRole('button', { name: 'Mở hồ sơ hôm nay' }).click();
  await place(a);
  await panel.getByRole('button', { name: 'Đo khoảng cách · 1 pin' }).click();
  await expect(panel.getByRole('list', { name: 'Nhật ký đo' }).getByRole('listitem')).toHaveCount(1);
  await panel.getByLabel('Địa danh nghi vấn').selectOption('opera');
  await panel.getByRole('button', { name: 'Đi đến địa danh' }).click();
  await expect(panel).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Bỏ mốc dò sóng/ })).toBeVisible();
  await page.getByRole('button', { name: 'Hồ sơ', exact: true }).click();
  await expect(panel.getByLabel('Địa danh nghi vấn')).toHaveValue('opera');
  await panel.getByRole('button', { name: 'Xóa mốc khỏi bản đồ' }).click();
  await expect(page.getByRole('button', { name: /Bỏ mốc dò sóng/ })).toHaveCount(0);
  await place(b);
  await panel.getByRole('button', { name: 'So độ vọng · miễn phí' }).click();
  await expect(panel.getByRole('list', { name: 'Nhật ký đo' }).getByRole('listitem')).toHaveCount(2);
  const localDay = await page.evaluate(() => Math.floor((Date.now() + 7 * 3600000) / 86400000));
  const target = siteFor(edition(localDay).targets[0]);
  await panel.getByLabel('Địa danh nghi vấn').selectOption(target.id);
  await panel.getByRole('button', { name: 'Ghim giả thuyết' }).click();
  await panel.getByRole('button', { name: 'Đi đến địa danh' }).click();
  await page.getByRole('button', { name: /Bỏ mốc dò sóng/ }).click();
  await page.getByRole('button', { name: 'Hồ sơ', exact: true }).click();
  await page.getByRole('button', { name: 'Khám phá', exact: true }).click();
  await page.getByRole('button', { name: 'Dò sóng', exact: true }).click();
  await expect(panel.getByLabel('Địa danh nghi vấn')).toHaveValue(target.id);
  await place(target);
  await panel.getByRole('button', { name: 'Thu nguồn tại chỗ' }).click();
  await expect(panel.getByText(/Nguồn 2\/3/)).toBeVisible();
  await page.reload();
  await join();
  await expect(panel.getByText(/Nguồn 2\/3/)).toBeVisible();
});
