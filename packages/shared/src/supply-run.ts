import { LANDMARKS } from './atlas';

export const SUPPLY_GOODS = { meals: 'Suất ăn', chilled: 'Thùng lạnh', pump: 'Máy bơm' } as const;
export type SupplyGood = keyof typeof SUPPLY_GOODS;
export const SUPPLY_DEPOTS: Record<SupplyGood, string> = {
  meals: 'ben-thanh',
  chilled: 'ben-thanh',
  pump: 'post-office',
};
export const SUPPLY_DEPOT_CAP = 2;
export const SUPPLY_RANGE = 85;
export const SUPPLY_COLD_MS = 55_000;
export const SUPPLY_CLAIM_MS = 30_000;
export const SUPPLY_WAVES = [
  [
    { site: 'duc-ba', goods: ['meals', 'chilled'] },
    { site: 'bach-dang', goods: ['meals', 'pump'] },
  ],
  [
    { site: 'thien-hau', goods: ['chilled', 'pump'] },
    { site: 'opera', goods: ['meals', 'pump'] },
  ],
] as const;

export interface SupplyCrate {
  good: SupplyGood;
  chilledUntil: number;
  handlers: string[];
}
export interface SupplyVolunteer {
  cargo: SupplyCrate | null;
  waypoint: string | null;
}
export interface SupplyCredit {
  deliveries: number;
  assists: number;
  points: number;
  name: string;
}
export interface SupplyPost {
  site: string;
  needs: SupplyGood[];
  receipts: { good: SupplyGood; driver: string }[];
  reservation: { id: string; until: number } | null;
  due: number;
}
export interface SupplyState {
  wave: number;
  status: 'running' | 'complete' | 'cancelled';
  volunteers: Record<string, SupplyVolunteer>;
  credits: Record<string, SupplyCredit>;
  stock: Record<SupplyGood, number>;
  posts: SupplyPost[];
  focus: string | null;
  streak: number;
  bestStreak: number;
  points: number;
  recovered: number;
}
export function supplyLandmark(id: string) {
  return LANDMARKS.find((landmark) => landmark.id === id);
}
