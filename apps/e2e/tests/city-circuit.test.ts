import { expect, test } from '@playwright/test';
import { isRoadPoint, type Vector2D, type CircuitRace, type TripMetadata } from '@xeom-rush/shared';

test('a driver enters the daily circuit, clears four server checkpoints and sees the city classification', async ({
  page,
  request,
}) => {
  test.setTimeout(60_000);
  await page.addInitScript(() => localStorage.setItem('xeom:tutorial', 'done'));
  await page.goto('/');
  const username = `Circuit${test.info().repeatEachIndex}r${test.info().retry}`;
  await page.locator('#username').fill(username);
  await page.locator('button[type="submit"]').click();
  await expect(page.locator('.hud-summary')).toBeVisible();
  const port = process.env.E2E_SERVER_PORT || '3003';
  const guest = await page.evaluate((host) => localStorage.getItem(`xeom:guest:${host}`), `localhost:${port}`);
  const post = (action: string, p?: Vector2D) =>
    request.post(`http://localhost:${port}/api/test/gameplay`, {
      data: { guest, action, ...p },
    });
  const fixture = async (action: string, p?: Vector2D) => {
    const response = await post(action, p);
    expect(response.ok()).toBe(true);
    return (await response.json()).gameplay as { circuit: { race: CircuitRace | null }; trip: TripMetadata | null };
  };
  // A world tick can auto-pick up a fare between requests. Retry the actual setup operation.
  let seeded = false;
  for (let i = 0; i < 15; i++) {
    const response = await post('offers');
    if (response.ok()) {
      seeded = true;
      break;
    }
    expect(response.status()).toBe(409);
    const trip = (await fixture('state')).trip;
    if (!trip) continue;
    await fixture('position', trip.stops[trip.stopIndex]);
    await expect
      .poll(async () => {
        const current = (await fixture('state')).trip;
        return current?.passenger.id !== trip.passenger.id || current.stopIndex !== trip.stopIndex;
      })
      .toBe(true);
  }
  expect(seeded).toBe(true);
  const openCircuit = async () => {
    await page.getByRole('button', { name: 'Hồ sơ', exact: true }).click();
    await page.getByRole('button', { name: 'Điều hành', exact: true }).click();
    await page.getByRole('button', { name: 'Đường đua', exact: true }).click();
  };
  await openCircuit();
  await page.getByRole('button', { name: 'Vào đường đua' }).click();
  await expect(page.getByLabel('Hướng dẫn đường đua')).toBeVisible();
  await fixture('position', { x: 2050, y: 2050 });
  await expect.poll(async () => (await fixture('state')).circuit.race?.phase, { timeout: 8000 }).toBe('racing');
  const race = (await fixture('state')).circuit.race!;
  for (const [i, gate] of race.course.gates.slice(1).entries()) {
    const point = [gate, { x: gate.x + 50, y: gate.y }, { x: gate.x - 50, y: gate.y }].find((p) => isRoadPoint(p, 16))!;
    await fixture('position', point);
    await expect.poll(async () => (await fixture('state')).circuit.race?.splits.length).toBe(i + 1);
  }
  await openCircuit();
  const results = page.getByRole('region', { name: 'Kết quả đường đua' });
  await expect(results.getByText('Đã về đích')).toBeVisible();
  await expect(results.getByText(username, { exact: false })).toBeVisible();
  await results.getByText('Thời gian từng chặng').click();
  await expect(results.getByText(/^Chặng 4 ·/)).toBeVisible();
});
