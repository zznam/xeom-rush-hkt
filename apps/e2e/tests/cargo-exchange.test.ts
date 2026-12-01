import { test, expect } from '@playwright/test';
import { CARGO_DEPOTS, type GameplayState, type Vector2D } from '@xeom-rush/shared';

test('a freight driver books a consolidated manifest, physically collects and delivers it, then reads the receipt', async ({
  page,
  request,
}) => {
  test.setTimeout(60_000);
  await page.addInitScript(() => localStorage.setItem('xeom:tutorial', 'done'));
  await page.goto('/');
  await page.locator('#username').fill('GiaoHang');
  await page.locator('button[type="submit"]').click();
  await expect(page.locator('.hud-summary')).toBeVisible();
  const port = process.env.E2E_SERVER_PORT || '3003';
  const guest = await page.evaluate((host) => localStorage.getItem(`xeom:guest:${host}`), `localhost:${port}`);
  const post = (action: string, p?: Vector2D) =>
    request.post(`http://localhost:${port}/api/test/gameplay`, { data: { action, guest, ...p } });
  const read = async (action = 'state', p?: Vector2D) => {
    const response = await post(action, p);
    expect(response.ok()).toBe(true);
    return (await response.json()).gameplay as GameplayState;
  };
  // Clear incidental passenger trips before choosing a freight manifest.
  let ready = false;
  for (let i = 0; i < 15; i++) {
    const offers = await post('offers');
    if (offers.ok()) {
      ready = true;
      break;
    }
    expect(offers.status()).toBe(409);
    const trip = (await read()).trip;
    if (!trip) continue;
    await read('position', trip.stops[trip.stopIndex]);
    await expect
      .poll(async () => {
        const next = (await read()).trip;
        return next?.passenger.id !== trip.passenger.id || next.stopIndex !== trip.stopIndex;
      })
      .toBe(true);
  }
  expect(ready).toBe(true);
  await read('position', { x: 2050, y: 2050 });
  const open = async () => {
    await page.getByRole('button', { name: 'Hồ sơ', exact: true }).click();
    await page.getByRole('button', { name: 'Điều hành', exact: true }).click();
    await page.getByRole('button', { name: 'Bến hàng', exact: true }).click();
    return page.getByRole('region', { name: 'Sàn bến hàng' });
  };
  const board = await open();
  await board.getByRole('checkbox', { name: /Túi thư/ }).check();
  await board.getByRole('checkbox', { name: /Bình gốm/ }).check();
  await board.getByRole('button', { name: 'Chốt vận đơn' }).click();
  await board.getByRole('button', { name: 'Lái tới điểm hẹn' }).click();
  await expect(page.getByLabel('Chỉ đường bến hàng')).toContainText('Nhận tại kho');
  await read('position', CARGO_DEPOTS[0]);
  await expect
    .poll(async () => (await read()).cargo?.manifest?.items.map((i) => i.phase))
    .toEqual(['loaded', 'loaded']);
  await read('position', CARGO_DEPOTS[3]);
  await expect.poll(async () => (await read()).cargo?.receipt?.combined).toBe(400);
  await open();
  await board.getByText(/Phiếu quyết toán/).click();
  await expect(board.getByText(/thưởng gộp 400 tín/)).toBeVisible();
  await expect(board.getByText(/Túi thư.*Đúng hạn/)).toBeVisible();
});
