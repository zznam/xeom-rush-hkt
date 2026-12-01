import { TICK_RATE } from './constants';

export const CARGO_WAVE = 180 * TICK_RATE;
export const CARGO_DEPOTS = [
  { name: 'Kho trung chuyển', x: 2050, y: 2250 },
  { name: 'Chợ đầu mối', x: 1650, y: 1850 },
  { name: 'Kho bờ sông', x: 2450, y: 2250 },
  { name: 'Trạm bưu chính', x: 2450, y: 1850 },
] as const;
export const CARGO_RIGS = {
  rack: { name: 'Giá chở rộng', capacity: 8 },
  cold: { name: 'Thùng lạnh', capacity: 5 },
  padded: { name: 'Thùng chống sốc', capacity: 6 },
} as const;
export type CargoRig = keyof typeof CARGO_RIGS;
interface CargoLot {
  name: string;
  origin: number;
  destination: number;
  weight: number;
  price: number;
  seconds: number;
  type: 'normal' | 'fresh' | 'fragile' | 'chemical';
  returns?: boolean;
}
const LOTS: CargoLot[] = [
  { name: 'Túi thư', origin: 0, destination: 3, weight: 2, price: 1800, seconds: 65, type: 'normal' },
  { name: 'Sữa tươi', origin: 0, destination: 1, weight: 3, price: 2600, seconds: 70, type: 'fresh', returns: true },
  { name: 'Bình gốm', origin: 0, destination: 3, weight: 3, price: 2900, seconds: 80, type: 'fragile' },
  { name: 'Chai tẩy rửa', origin: 2, destination: 1, weight: 4, price: 2400, seconds: 75, type: 'chemical' },
  { name: 'Khay rau', origin: 1, destination: 2, weight: 3, price: 2600, seconds: 85, type: 'fresh' },
  {
    name: 'Két linh kiện',
    origin: 3,
    destination: 0,
    weight: 5,
    price: 3100,
    seconds: 85,
    type: 'normal',
    returns: true,
  },
];
export const cargoLot = (index: number) => LOTS[index];
export const CARGO_COUNT = LOTS.length;
export const cargoPrice = (index: number, wave: number) => LOTS[index].price + (index === wave % LOTS.length ? 750 : 0);
export type CargoPhase = 'reserved' | 'loaded' | 'return' | 'done';
export interface CargoItem {
  lot: number;
  phase: CargoPhase;
  due: number;
  loaded: number;
  damage: number;
  condition: number;
  earned: number;
  late: boolean;
}
export interface CargoManifest {
  wave: number;
  rig: CargoRig;
  items: CargoItem[];
  focus: number;
  service: 'ready' | 'routing' | 'used';
  fees: number;
  combined: number;
}
export interface CargoReceipt {
  paid: number;
  fees: number;
  combined: number;
  cancelled: boolean;
  items: CargoItem[];
}
export interface CargoState {
  wave: number;
  stock: number[];
  manifest: CargoManifest | null;
  balance: number;
  receipt: CargoReceipt | null;
}
export function cargoProblem(indices: number[], rig: CargoRig) {
  if (
    !indices.length ||
    indices.length > 3 ||
    new Set(indices).size !== indices.length ||
    indices.some((i) => !Number.isInteger(i) || !LOTS[i])
  )
    return 'Chọn từ 1 đến 3 lô khác nhau.';
  if (indices.reduce((sum, i) => sum + LOTS[i].weight, 0) > CARGO_RIGS[rig].capacity)
    return 'Kiện hàng vượt sức chở của thùng.';
  if (indices.some((i) => LOTS[i].type === 'fresh') && indices.some((i) => LOTS[i].type === 'chemical'))
    return 'Thực phẩm phải tách khỏi hóa chất.';
  return '';
}
export function cargoStop(item: CargoItem) {
  const lot = LOTS[item.lot];
  return item.phase === 'loaded' ? lot.destination : lot.origin;
}
export function cargoTarget(manifest: CargoManifest): (typeof CARGO_DEPOTS)[number];
export function cargoTarget(manifest?: CargoManifest | null): (typeof CARGO_DEPOTS)[number] | null;
export function cargoTarget(manifest?: CargoManifest | null) {
  if (!manifest) return null;
  return CARGO_DEPOTS[manifest.service === 'routing' ? 0 : cargoStop(manifest.items[manifest.focus])];
}
export function cargoCondition(item: CargoItem, rig: CargoRig, tick: number) {
  if (item.phase !== 'loaded') return item.condition;
  const perishable = LOTS[item.lot].type === 'fresh';
  const decay = perishable ? Math.floor(Math.max(0, tick - item.loaded) / (TICK_RATE * (rig === 'cold' ? 6 : 2))) : 0;
  return Math.max(0, 100 - item.damage - decay);
}
