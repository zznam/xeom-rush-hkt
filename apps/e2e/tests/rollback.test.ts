import { test, expect } from '@playwright/test';
import type { GameplayState } from '@xeom-rush/shared';
test('content rollback advertises its supported modes and quotes the actual passenger payout', async ({
  page,
  request,
}) => {
  let capabilities: Record<string, boolean> | undefined;
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('websocket', (socket) =>
    socket.on('framereceived', ({ payload }) => {
      if (typeof payload !== 'string' || !payload.startsWith('control:')) return;
      const message = JSON.parse(payload.slice(8));
      if (message.kind === 'capabilities') capabilities = message.data;
    }),
  );
  await page.goto('/');
  await page.locator('#username').fill('RollbackDriver');
  await page.locator('button[type="submit"]').click();
  await expect.poll(() => capabilities).toMatchObject({ trips: false, practice: false, progression: false });
  const guest = (await page.evaluate(() => localStorage.getItem('xeom:guest:localhost:3196')))!;
  const post = (data: Record<string, unknown>) =>
    request.post('http://localhost:3196/api/test/gameplay', { data: { guest, ...data } });
  const fixture = async (data: Record<string, unknown>): Promise<GameplayState> => {
    const response = await post(data);
    expect(response.status()).toBe(200);
    return (await response.json()).gameplay;
  };

  let seeded: GameplayState | undefined;
  await expect
    .poll(
      async () => {
        const response = await post({ action: 'job', kind: 9, x: 2050, y: 2200 });
        if (response.status() === 409) {
          // Joining can auto-pick an ambient passenger before the authored offer is installed.
          const { trip } = await fixture({ action: 'state' });
          if (trip) await fixture({ action: 'position', ...trip.stops[trip.stopIndex] });
          return false;
        }
        expect(response.status()).toBe(200);
        seeded = (await response.json()).gameplay;
        return true;
      },
      { timeout: 7000, intervals: [100, 200] },
    )
    .toBe(true);
  const { selectedPickup, offers, summary: before } = seeded!;
  const quote = offers.find((offer) => offer.id === selectedPickup)!;
  expect(quote).toMatchObject({ kind: 'passenger', stops: 1, fare: { base: 10000, environment: 0, clean: 0, tip: 0 } });
  expect(quote.fare.total).toBe(10000 + quote.fare.combo);

  await page.getByRole('button', { name: /^Chọn khách/ }).click();
  const offer = page.locator(`[data-pickup-id="${selectedPickup}"]`);
  await expect(offer).toContainText(`Chở khách · ${quote.fare.total.toLocaleString('vi-VN')}đ`);
  await expect(offer).toContainText('1 điểm');
  await page.getByRole('button', { name: 'Đóng', exact: true }).click();
  await page.keyboard.down('s');
  let trip: GameplayState['trip'] = null;
  await expect
    .poll(
      async () => {
        trip = (await fixture({ action: 'state' })).trip;
        // Capture the pickup before another read can observe this short trip's completion.
        if (trip?.passenger.id === selectedPickup) await page.keyboard.up('s');
        return trip?.passenger.id;
      },
      { timeout: 7000, intervals: [50, 100, 100] },
    )
    .toBe(selectedPickup);
  await page.keyboard.up('s');
  expect(trip).toMatchObject({ kind: 'passenger', fare: quote.fare });
  const [dropoff] = trip!.stops;
  expect(trip!.stops).toHaveLength(1);
  await expect(page.locator('.passenger-story')).toHaveCount(0);
  await expect(page.locator('.trip-timing')).toContainText('Chuyến thường');
  await fixture({ action: 'position', x: dropoff.x, y: dropoff.y - 55 });
  await page.keyboard.down('s');
  await expect
    .poll(
      async () =>
        (await fixture({ action: 'state' })).summary.recentTrips?.find((record) => record.id === selectedPickup)?.fare,
      { timeout: 7000 },
    )
    .toEqual(quote.fare);
  await page.keyboard.up('s');
  const { summary } = await fixture({ action: 'state' });
  expect(summary.baseFares - before.baseFares).toBe(10000);
  expect(summary.bonuses - before.bonuses).toBe(quote.fare.combo);
  expect(summary.tips - before.tips).toBe(0);
  expect(errors).toEqual([]);
});
