import { DISTRICTS } from '@xeom-rush/shared';
import type { ShiftRecord } from './shift-notebook';

export const SEASON_LENGTH = 12;
export const FLEET_LIMIT = 4;
export const SHOP = { scooter: 38, van: 55, workshop: 24, training: 8, service: 5, insurance: 4 };
export type Model = 'scooter' | 'van';
export type Fare = 'budget' | 'standard' | 'premium';
export type Order =
  'standby' | 'drive' | 'refuel' | 'service' | 'train' | 'tow' | 'move0' | 'move1' | 'move2' | 'move3';
export const FARES: Record<Fare, string> = { budget: 'Tiết kiệm', standard: 'Tiêu chuẩn', premium: 'Cao cấp' };
export const MODELS = {
  scooter: { label: 'Xe máy', tank: 8, capacity: 2, burn: 1 },
  van: { label: 'Xe nhiều chỗ', tank: 12, capacity: 4, burn: 2 },
};
export interface FleetVehicle {
  id: number;
  model: Model;
  district: number;
  fuel: number;
  wear: number;
  trained: boolean;
  order: Order;
}
interface FleetTransactions {
  purchases: number;
  sales: number;
  sponsorship: number;
}
const emptyTransactions = (): FleetTransactions => ({ purchases: 0, sales: 0, sponsorship: 0 });
export interface FleetEntry extends FleetTransactions {
  closingCash: number;
  turn: number;
  income: number;
  costs: number;
  rides: number;
  grants: number;
  lines: string[];
}
export interface Season {
  started: number;
  seed: number;
  turn: number;
  cash: number;
  stock: number;
  hubs: number[];
  vehicles: FleetVehicle[];
  nextVehicle: number;
  fare: Fare;
  insured: boolean;
  coverage: number[];
  bonusPaid: boolean;
  ledger: FleetEntry[];
  transactions: FleetTransactions;
}
export interface FleetBook {
  revision: number;
  season: Season | null;
  archive: { started: number; cash: number; riders: number; coverage: boolean }[];
  lastGrant: number;
}
export const emptyFleet = (): FleetBook => ({ revision: 0, season: null, archive: [], lastGrant: 0 });
export const fleetDay = (now: number) => Math.floor((now + 7 * 3600000) / 86400000);
function vehicle(id: number, model: Model, district = 0): FleetVehicle {
  return { id, model, district, fuel: MODELS[model].tank, wear: 0, trained: false, order: 'standby' };
}
export function startFleet(now: number): Season {
  return {
    started: now,
    seed: fleetDay(now),
    turn: 1,
    cash: 60,
    stock: 5,
    hubs: [0],
    vehicles: [vehicle(1, 'scooter')],
    nextVehicle: 2,
    fare: 'standard',
    insured: false,
    coverage: [0, 0, 0, 0],
    bonusPaid: false,
    ledger: [],
    transactions: emptyTransactions(),
  };
}
export function market(seed: number, turn: number) {
  let state = (Math.imul(seed, 2654435761) ^ Math.imul(turn, 1597334677)) >>> 0;
  const roll = (max: number) => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) % max;
  };
  return { fuelPrice: 1 + roll(4), rain: roll(4) === 0, demand: DISTRICTS.map(() => 2 + roll(5)) };
}
export function distance(a: number, b: number) {
  return Math.abs((a % 2) - (b % 2)) + Math.abs(Math.floor(a / 2) - Math.floor(b / 2));
}
export const shiftGrant = (shift: ShiftRecord) =>
  Math.min(12, shift.deliveries + Math.min(shift.deliveries, shift.cleanTrips));
export function eligibleGrant(book: FleetBook, shifts: ShiftRecord[]) {
  return shifts.find(
    (s) =>
      s.mode === 'career' &&
      s.deliveries >= 1 &&
      s.endedAt >= (book.season?.started ?? Infinity) &&
      s.endedAt > book.lastGrant,
  );
}

export type FleetAction =
  | { type: 'start'; now: number }
  | { type: 'buy'; model: Model }
  | { type: 'stock' }
  | { type: 'hub'; district: number }
  | { type: 'fare'; fare: Fare }
  | { type: 'insurance'; insured: boolean }
  | { type: 'order'; id: number; order: Order }
  | { type: 'sell'; id: number }
  | { type: 'grant'; shift: ShiftRecord }
  | { type: 'advance' };

const closed = (s: Season) => s.turn > SEASON_LENGTH;
const districtName = (i: number) => DISTRICTS[i].name;
export function quoteTurn(current: Season) {
  const season = structuredClone(current);
  const day = market(season.seed, season.turn);
  const price = { budget: 4, standard: 6, premium: 9 }[season.fare];
  const remaining = day.demand.map((d) => Math.max(0, d + { budget: 2, standard: 0, premium: -2 }[season.fare]));
  const entry: FleetEntry = {
    ...season.transactions,
    closingCash: season.cash,
    turn: season.turn,
    income: 0,
    costs: season.insured ? SHOP.insurance : 0,
    rides: 0,
    grants: 0,
    lines: [],
  };
  const errors: string[] = [];
  for (const car of season.vehicles) {
    const spec = MODELS[car.model];
    const prefix = `Xe ${car.id}`;
    const report = (msg: string) => entry.lines.push(prefix + ' · ' + msg);
    const reject = (msg: string) => errors.push(prefix + ' · ' + msg);
    const atHub = season.hubs.includes(car.district);
    switch (car.order) {
      case 'drive': {
        if (car.wear >= 6) {
          reject('Cần bảo dưỡng trước khi đón khách.');
          break;
        }
        const perRide = spec.burn;
        const passengers = Math.min(
          spec.capacity + Number(car.trained),
          remaining[car.district],
          Math.floor(car.fuel / perRide),
        );
        if (!passengers) {
          report('Không có chuyến khả dụng.');
          break;
        }
        remaining[car.district] -= passengers;
        season.coverage[car.district] += passengers;
        car.fuel -= passengers * perRide;
        const damage = day.rain && car.wear >= 3;
        car.wear = Math.min(6, car.wear + 1 + Number(damage));
        entry.rides += passengers;
        entry.income += passengers * price;
        if (damage && !season.insured) entry.costs += 8;
        report(
          `${passengers} khách ở ${districtName(car.district)} · +${passengers * price} vốn${damage ? (season.insured ? ' · bảo hiểm chi trả sự cố' : ' · phí sự cố 8 vốn') : ''}`,
        );
        break;
      }
      case 'standby':
        report('Nghỉ lượt.');
        break;
      case 'refuel': {
        if (!atHub) {
          reject('Cần ở trạm để tiếp nhiên liệu.');
          break;
        }
        const units = Math.min(spec.tank - car.fuel, season.stock);
        if (units === 0) {
          reject('Bình đã đầy hoặc kho đã cạn.');
          break;
        }
        car.fuel += units;
        season.stock -= units;
        report(`Đã nạp ${units} đơn vị.`);
        break;
      }
      case 'service': {
        if (!atHub || car.wear === 0) {
          reject('Bảo dưỡng cần xe đã hao mòn tại trạm.');
          break;
        }
        entry.costs += SHOP.service;
        car.wear = 0;
        report('Đã khôi phục tình trạng xe.');
        break;
      }
      case 'train': {
        if (!atHub || car.trained) {
          reject('Chỉ đào tạo một lần tại trạm.');
          break;
        }
        entry.costs += SHOP.training;
        car.trained = true;
        report('Sức chở mỗi lượt tăng một khách.');
        break;
      }
      case 'tow': {
        if (atHub) {
          reject('Xe đang ở trạm.');
          break;
        }
        const destination = season.hubs.reduce((a, b) =>
          distance(car.district, a) <= distance(car.district, b) ? a : b,
        );
        entry.costs += 3;
        car.district = destination;
        report('Cứu hộ về ' + districtName(destination));
        break;
      }
      default: {
        const destination = Number(car.order.slice(4));
        const fuel = distance(car.district, destination) * spec.burn;
        if (!fuel || car.fuel < fuel) {
          reject('Không đủ nhiên liệu hoặc đã ở khu này.');
          break;
        }
        car.fuel -= fuel;
        car.district = destination;
        report('Điều chuyển đến ' + districtName(destination));
        break;
      }
    }
    car.order = 'standby';
  }
  if (!season.bonusPaid && season.coverage.every((n) => n >= 2)) {
    entry.grants = 25;
    season.bonusPaid = true;
    entry.lines.push('Thưởng phủ tuyến bốn khu · +25 vốn');
  }
  if (entry.costs > current.cash) errors.push('Vốn đầu lượt chưa đủ trả các lệnh và bảo hiểm.');
  season.cash += entry.income + entry.grants - entry.costs;
  season.insured = false;
  season.turn++;
  entry.closingCash = season.cash;
  season.transactions = emptyTransactions();
  season.ledger.push(entry);
  return { season, entry, errors };
}
export function resale(car: FleetVehicle) {
  return Math.max(1, Math.floor(SHOP[car.model] * 0.55) - 2 * car.wear);
}
export function applyFleet(book: FleetBook, action: FleetAction): FleetBook {
  const next = structuredClone(book);
  const s = next.season;
  if (action.type === 'start') {
    if (s && !closed(s)) throw new Error('Mùa đang diễn ra.');
    next.season = startFleet(action.now);
  } else {
    if (!s || closed(s)) throw new Error('Cần mở mùa hoạt động.');
    function pay(amount: number) {
      if (s!.cash < amount) throw new Error('Không đủ vốn.');
      s!.cash -= amount;
      s!.transactions.purchases += amount;
    }
    switch (action.type) {
      case 'buy':
        if (s.vehicles.length >= FLEET_LIMIT) throw new Error('Đội xe đã đầy.');
        pay(SHOP[action.model]);
        s.vehicles.push(vehicle(s.nextVehicle++, action.model));
        break;
      case 'sell': {
        const car = s.vehicles.find((c) => c.id === action.id);
        if (!car || s.vehicles.length < 2) throw new Error('Cần giữ ít nhất một xe.');
        s.cash += resale(car);
        s.transactions.sales += resale(car);
        s.vehicles = s.vehicles.filter((c) => c.id !== car.id);
        break;
      }
      case 'stock':
        if (s.stock + 4 > 24) throw new Error('Kho chứa tối đa 24 đơn vị.');
        pay(4 * market(s.seed, s.turn).fuelPrice);
        s.stock += 4;
        break;
      case 'hub':
        if (!Number.isInteger(action.district) || !DISTRICTS[action.district] || s.hubs.includes(action.district))
          throw new Error('Khu không hợp lệ hoặc đã có trạm.');
        pay(SHOP.workshop);
        s.hubs.push(action.district);
        break;
      case 'fare':
        s.fare = action.fare;
        break;
      case 'insurance':
        s.insured = action.insured;
        break;
      case 'order': {
        const car = s.vehicles.find((c) => c.id === action.id);
        if (!car) throw new Error('Không tìm thấy xe.');
        car.order = action.order;
        break;
      }
      case 'grant':
        if (!eligibleGrant(book, [action.shift])) throw new Error('Ca này chưa đủ điều kiện hoặc đã nhận.');
        s.cash += shiftGrant(action.shift);
        s.transactions.sponsorship += shiftGrant(action.shift);
        next.lastGrant = action.shift.endedAt;
        break;
      case 'advance': {
        const forecast = quoteTurn(s);
        if (forecast.errors.length) throw new Error(forecast.errors[0]);
        next.season = forecast.season;
        if (closed(forecast.season)) {
          next.archive.unshift({
            started: s.started,
            cash: forecast.season.cash,
            riders: forecast.season.coverage.reduce((sum, n) => sum + n, 0),
            coverage: forecast.season.bonusPaid,
          });
          next.archive = next.archive.slice(0, 8);
        }
        break;
      }
    }
  }
  next.revision++;
  return next;
}
