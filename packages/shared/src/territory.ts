import { LANDMARKS } from './atlas';
export type TerritoryTeam = 1 | 2;
export const TERRITORY_TEAMS = [1, 2] as const;
export const TERRITORY_NAMES = { 1: 'Đội Cam', 2: 'Đội Lam' } as const;
export const TERRITORY_SITES = ['tan-dinh', 'binh-tay', 'duc-ba', 'opera', 'thu-thiem'] as const;
export type TerritorySite = (typeof TERRITORY_SITES)[number];
export const TERRITORY_LINKS: Record<TerritorySite, TerritorySite[]> = {
  'tan-dinh': ['duc-ba', 'binh-tay'],
  'binh-tay': ['tan-dinh', 'thu-thiem'],
  'duc-ba': ['tan-dinh', 'opera'],
  opera: ['duc-ba', 'thu-thiem'],
  'thu-thiem': ['opera', 'binh-tay'],
};
export const TERRITORY_ENTRIES: Record<TerritoryTeam, TerritorySite[]> = {
  1: ['tan-dinh', 'binh-tay'],
  2: ['opera', 'thu-thiem'],
};
export const TERRITORY_LANDMARKS = Object.fromEntries(
  TERRITORY_SITES.map((id) => [id, LANDMARKS.find((l) => l.id === id)!]),
) as Record<TerritorySite, (typeof LANDMARKS)[number]>;
export const TERRITORY_FOCUS: TerritorySite[][] = [['duc-ba'], ['tan-dinh', 'opera'], ['binh-tay', 'thu-thiem']];
export const TERRITORY_RADIUS = 85;
export const TERRITORY_CAPTURE = 20; // Five authoritative presence samples per second.
export const TERRITORY_PULSE = 25;
export const TERRITORY_GOAL = 100;
export const TERRITORY_HOLD = 50;
export const TERRITORY_POWER = { shield: 3, jam: 2, depot: 4 } as const;
export interface TerritoryPost {
  owner: TerritoryTeam | 0;
  challenger: TerritoryTeam | 0;
  progress: number;
  presence: [number, number];
  shieldUntil: number;
}
export interface TerritorySide {
  points: number;
  energy: number;
  linked: TerritorySite[];
  depot: TerritorySite | null;
  depotUntil: number;
  domination: number;
  missingSince: number | null;
}
export interface TerritoryDriver {
  waypoint: TerritorySite | null;
  team: TerritoryTeam;
  name: string;
  captures: number;
  breaks: number;
  support: number;
}
export interface TerritoryState {
  phase: 'signup' | 'playing' | 'finished' | 'interrupted';
  riders: Record<string, TerritoryDriver>;
  sides: Record<TerritoryTeam, TerritorySide>;
  posts: Record<TerritorySite, TerritoryPost>;
  elapsed: number;
  priority: TerritorySite[];
  winner: TerritoryTeam | 0;
  reason: 'points' | 'domination' | 'time' | 'forfeit' | 'cancelled' | 'restart' | null;
}
