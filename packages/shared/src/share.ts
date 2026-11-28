/** Text a player shares after a shift. Sandbox rounds say so, since they do not count. */
export interface ShiftShareInput {
  score: number;
  deliveries: number;
  cleanTrips?: number;
  sandbox?: boolean;
}

const vnd = (amount: number) => `${Math.max(0, Math.round(amount)).toLocaleString('vi-VN')}đ`;

export function formatShiftShare(input: ShiftShareInput, url: string): string {
  const deliveries = Math.max(0, Math.floor(input.deliveries));
  const parts = [`🛵 Xe Ôm Rush: ${vnd(input.score)}`, `${deliveries} chuyến`];
  if (input.cleanTrips !== undefined) parts.push(`${Math.max(0, Math.floor(input.cleanTrips))} chuyến an toàn`);
  const headline = parts.join(' · ') + (input.sandbox ? ' (chơi thử)' : '');
  return `${headline}\nChạy thử một ca ở Sài Gòn: ${url}`;
}
