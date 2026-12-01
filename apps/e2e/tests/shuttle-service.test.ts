import { expect, test } from '@playwright/test';
import { shuttleTarget, type GameplayState, type Vector2D } from '@xeom-rush/shared';
test('a public shuttle boards passengers at the origin, serves their requested stop and settles at the terminus', async ({
  page,
  request,
}) => {
  test.setTimeout(75000);
  await page.addInitScript(() => localStorage.setItem('xeom:tutorial', 'done'));
  await page.goto('/');
  await page.locator('#username').fill('XeTuyen');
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
  let prepared = false;
  for (let i = 0; i < 15; i++) {
    const offers = await post('offers');
    if (offers.ok()) {
      prepared = true;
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
  expect(prepared).toBe(true);
  await read('position', { x: 2050, y: 2050 });
  const open = async () => {
    await page.getByRole('button', { name: 'Hồ sơ', exact: true }).click();
    await page.getByRole('button', { name: 'Điều hành', exact: true }).click();
    await page.getByRole('button', { name: 'Xe tuyến', exact: true }).click();
  };
  await open();
  const board = page.getByRole('region', { name: 'Điều độ xe tuyến' });
  // The later slot stays bookable even when the clock rolls over just before the click.
  await board.getByLabel('Suất xuất bến').selectOption('1');
  await board.getByRole('button', { name: 'Nhận lượt xe tuyến' }).click();
  await board.getByRole('button', { name: 'Lái tới trạm tuyến' }).click();
  const hud = page.getByLabel('Chỉ dẫn xe tuyến');
  const doors = hud.getByRole('button', { name: 'Mở cửa trạm', exact: true });
  const depart = hud.getByRole('button', { name: 'Rời trạm', exact: true });
  await expect(doors).toBeDisabled();
  const arrive = async () => {
    const run = (await read()).shuttle!.run!;
    await read('position', shuttleTarget(run)!);
    await doors.click();
  };
  const call = async (index: number) => {
    await expect.poll(async () => (await read()).shuttle?.run?.call).toBe(index);
  };
  await arrive();
  await hud.getByRole('button', { name: 'Đón khách chặng ngắn' }).click();
  await expect.poll(async () => (await read()).shuttle?.run?.riders.length).toBe(1);
  await depart.click();
  await call(1);
  await open();
  await expect(board.getByRole('button', { name: 'Bỏ trạm theo yêu cầu' })).toBeDisabled();
  await board.getByRole('button', { name: 'Lái tới trạm tuyến' }).click();
  await arrive();
  await depart.click();
  await call(2);
  await arrive();
  await depart.click();
  await call(3);
  await open();
  await board.getByRole('button', { name: 'Bỏ trạm theo yêu cầu' }).click();
  await call(4);
  await board.getByRole('button', { name: 'Lái tới trạm tuyến' }).click();
  await arrive();
  await expect.poll(async () => (await read()).shuttle?.last?.finished).toBe(true);
  await open();
  await board.getByText(/Phiếu lượt tuyến/).click();
  await expect(board.getByText(/Đã đến bến cuối · 1 khách xuống/)).toBeVisible();
});
