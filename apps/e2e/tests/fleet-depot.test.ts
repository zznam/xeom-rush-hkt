import { expect, test } from '@playwright/test';
import {
  applyFleet,
  emptyFleet,
  market,
  quoteTurn,
  resale,
  SEASON_LENGTH,
  shiftGrant,
  type FleetAction,
  type FleetBook,
} from '../../client/src/game/fleet';
import type { ShiftRecord } from '../../client/src/game/shift-notebook';
const seasonTime = Date.UTC(2026, 11, 1);
const start = () => applyFleet(emptyFleet(), { type: 'start', now: seasonTime });
const perform = (state: FleetBook, ...actions: FleetAction[]) => actions.reduce(applyFleet, state);

test('fare demand is shared across vehicles and each resolved ride uses fuel and pays the quoted price', () => {
  let book = perform(
    start(),
    { type: 'buy', model: 'scooter' },
    { type: 'fare', fare: 'premium' },
    { type: 'order', id: 1, order: 'drive' },
    { type: 'order', id: 2, order: 'drive' },
  );
  const planned = quoteTurn(book.season!);
  const passengers = Math.min(4, Math.max(0, market(book.season!.seed, 1).demand[0] - 2));
  expect(planned.entry.rides).toBe(passengers);
  expect(planned.entry.income).toBe(passengers * 9);
  expect(book.season!.vehicles.every((c) => c.fuel === 8)).toBe(true);
  book = applyFleet(book, { type: 'advance' });
  expect(book.season!.vehicles.reduce((sum, c) => sum + c.fuel, 0)).toBe(16 - passengers);
  expect(book.season!.ledger[0]).toEqual(planned.entry);
  expect(planned.entry.purchases).toBe(38);
  expect(planned.entry.closingCash).toBe(60 - 38 + 9 * passengers);
  expect(book.season!.vehicles.map((c) => c.order)).toEqual(['standby', 'standby']);
});
test('fuel trading, expansion, repair and towing respect inventory, distance, condition and cash', () => {
  const base = start();
  const price = market(base.season!.seed, 1).fuelPrice;
  const stock = applyFleet(base, { type: 'stock' });
  expect(stock.season!.cash).toBe(60 - price * 4);
  expect(stock.season!.stock).toBe(9);
  const moved = perform(stock, { type: 'order', id: 1, order: 'move3' }, { type: 'advance' });
  expect(moved.season!.vehicles[0]).toMatchObject({ district: 3, fuel: 6 });
  const remote = applyFleet(moved, { type: 'order', id: 1, order: 'refuel' });
  expect(() => applyFleet(remote, { type: 'advance' })).toThrow(/trạm/);
  const refilled = perform(remote, { type: 'hub', district: 3 }, { type: 'advance' });
  expect(refilled.season!.vehicles[0].fuel).toBe(8);
  expect(refilled.season!.stock).toBe(7);
  const tow = perform(moved, { type: 'order', id: 1, order: 'tow' }, { type: 'advance' });
  expect(tow.season!.vehicles[0]).toMatchObject({ district: 0, fuel: 6 });
  expect(tow.season!.cash).toBe(moved.season!.cash - 3);
  expect(() => applyFleet(tow, { type: 'sell', id: 1 })).toThrow();
});
test('wet-weather insurance settles real damage fees, maintenance removes wear, and training increases capacity', () => {
  const b = start();
  const s = b.season!;
  let seed = s.seed;
  while (!market(seed, 1).rain) seed++;
  s.seed = seed;
  s.vehicles[0].wear = 3;
  s.vehicles[0].order = 'drive';
  expect(quoteTurn(s).entry.costs).toBe(8);
  const insured = perform(b, { type: 'insurance', insured: true }, { type: 'advance' });
  expect(insured.season!.ledger[0].costs).toBe(4);
  expect(insured.season!.insured).toBe(false);
  expect(insured.season!.vehicles[0].wear).toBe(5);
  const serviced = perform(
    insured,
    { type: 'order', id: 1, order: 'service' },
    { type: 'advance' },
    { type: 'order', id: 1, order: 'train' },
    { type: 'advance' },
  );
  expect(serviced.season!.vehicles[0]).toMatchObject({ wear: 0, trained: true });
  expect(() => perform(serviced, { type: 'order', id: 1, order: 'train' }, { type: 'advance' })).toThrow(/đào tạo/);
});
test('district subsidy, realistic shift grants, asset sales and seasonal settlements are bounded', () => {
  const b = start();
  b.season!.coverage = [2, 2, 2, 1];
  b.season!.vehicles[0].district = 3;
  const paid = perform(
    b,
    { type: 'fare', fare: 'budget' },
    { type: 'order', id: 1, order: 'drive' },
    { type: 'advance' },
  );
  expect(paid.season!.ledger[0].grants).toBe(25);
  expect(quoteTurn(paid.season!).entry.grants).toBe(0);
  const shift: ShiftRecord = {
    id: 'shift',
    endedAt: seasonTime + 1,
    deliveries: 9,
    cleanTrips: 8,
    fines: 0,
    distance: 10,
    score: 2000,
    mode: 'career',
  };
  expect(shiftGrant(shift)).toBe(12);
  expect(() => applyFleet(paid, { type: 'grant', shift: { ...shift, mode: 'sandbox' } })).toThrow();
  const credited = applyFleet(paid, { type: 'grant', shift });
  expect(credited.season!.cash).toBe(paid.season!.cash + 12);
  expect(() => applyFleet(credited, { type: 'grant', shift })).toThrow();
  const bought = applyFleet(credited, { type: 'buy', model: 'van' });
  let book = applyFleet(bought, { type: 'sell', id: 2 });
  expect(book.season!.cash).toBe(bought.season!.cash + resale(bought.season!.vehicles[1]));
  while (book.season!.turn <= SEASON_LENGTH) book = applyFleet(book, { type: 'advance' });
  const settlement = book.season!.ledger[1];
  expect(settlement.sponsorship).toBe(12);
  expect(settlement.purchases).toBe(55);
  expect(settlement.sales).toBeGreaterThan(0);
  let cash = 60;
  for (const turn of book.season!.ledger) {
    cash += turn.income + turn.grants + turn.sales + turn.sponsorship - turn.costs - turn.purchases;
    expect(turn.closingCash).toBe(cash);
  }
  expect(book.archive).toHaveLength(1);
  expect(book.archive[0].coverage).toBe(true);
  expect(() => applyFleet(book, { type: 'advance' })).toThrow();
  expect(applyFleet(book, { type: 'start', now: seasonTime + 2 }).archive).toEqual(book.archive);
});
test('a fleet manager previews and commits dispatch, then recovers the funded season in a fresh game', async ({
  page,
}) => {
  const join = async () => {
    await page.goto('/');
    await page.locator('#username').fill('DieuXe');
    await page.locator('button[type="submit"]').click();
    await expect(page.locator('.hud-summary')).toBeVisible();
    await page.getByRole('button', { name: 'Hồ sơ', exact: true }).click();
    await page.getByRole('button', { name: 'Hợp tác xã', exact: true }).click();
  };
  await join();
  const depot = page.getByRole('region', { name: 'Hợp tác xã vận tải' });
  await depot.getByRole('button', { name: 'Mở mùa vận tải' }).click();
  await depot.getByLabel('Biểu giá').selectOption('budget');
  await depot.getByLabel('Lệnh xe 1').selectOption('drive');
  await expect(depot.getByRole('region', { name: 'Dự toán lượt' })).toContainText('2 khách · Thu 8');
  await depot.getByRole('button', { name: 'Chốt lượt 1', exact: true }).click();
  await expect(depot).toContainText('Lượt 2/12 · 68 vốn');
  await join();
  await expect(depot).toContainText('Lượt 2/12 · 68 vốn');
  await depot.getByText('Sổ thu chi từng lượt', { exact: true }).click();
  await expect(depot.getByText('Lượt 1 · 2 khách · Thu 8 · Chi 0 · Thưởng 0')).toBeVisible();

  const other = await page.context().newPage();
  await other.goto('/');
  await other.evaluate(() => {
    const shift = {
      id: 'sponsored',
      mode: 'career',
      endedAt: Date.now(),
      deliveries: 2,
      cleanTrips: 1,
      distance: 680,
      score: 8500,
      fines: 0,
    };
    localStorage.setItem('xeom:shift-history', JSON.stringify({ version: 1, shifts: [shift] }));
  });
  await depot.getByText('Trợ cấp và phủ tuyến', { exact: true }).click();
  await depot.getByRole('button', { name: 'Nhận trợ cấp ca thành phố · 3 vốn' }).click();
  await expect(depot).toContainText('Lượt 2/12 · 71 vốn');
  await expect(depot.getByRole('button', { name: /Nhận trợ cấp ca thành phố/ })).toHaveCount(0);
  await other.close();
});
