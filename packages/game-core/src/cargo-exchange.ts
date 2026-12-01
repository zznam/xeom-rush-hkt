import {
  CARGO_COUNT,
  CARGO_DEPOTS,
  CARGO_RIGS,
  CARGO_WAVE,
  TICK_RATE,
  cargoCondition,
  cargoLot,
  cargoPrice,
  cargoProblem,
  cargoStop,
  cargoTarget,
  type CargoManifest,
  type CargoReceipt,
  type CargoRig,
  type CargoState,
  type Vector2D,
} from '@xeom-rush/shared';

interface Account {
  manifest: CargoManifest | null;
  balance: number;
  receipt: CargoReceipt | null;
}

export class CargoExchange {
  private accounts = new Map<string, Account>();
  private wave = -1;
  private stock: number[] = [];
  private refresh(tick: number) {
    const wave = Math.floor(tick / CARGO_WAVE);
    if (wave === this.wave) return;
    this.wave = wave;
    this.stock = Array(CARGO_COUNT).fill(8);
  }
  view(id: string, tick: number): CargoState {
    this.refresh(tick);
    const account = this.accounts.get(id);
    return {
      wave: this.wave,
      stock: this.stock,
      manifest: account?.manifest ?? null,
      balance: account?.balance ?? 0,
      receipt: account?.receipt ?? null,
    };
  }
  active(id: string) {
    return !!this.accounts.get(id)?.manifest;
  }
  book(id: string, rig: string, booking: string, tick: number) {
    this.refresh(tick);
    if (!Object.hasOwn(CARGO_RIGS, rig) || this.active(id) || !/^\d+:[0-9](,[0-9]){0,2}$/.test(booking))
      return 'Phiếu nhận hàng không hợp lệ.';
    const [wave, list] = booking.split(':');
    const indices = list.split(',').map(Number);
    const problem = cargoProblem(indices, rig as CargoRig);
    if (problem) return problem;
    if (Number(wave) !== this.wave || indices.some((i) => this.stock[i] < 1))
      return 'Đợt hàng đã đổi hoặc lô này đã hết.';
    const account = this.accounts.get(id) ?? { manifest: null, balance: 0, receipt: null };
    indices.forEach((i) => this.stock[i]--);
    account.manifest = {
      wave: this.wave,
      rig: rig as CargoRig,
      items: indices.map((lot) => ({
        lot,
        phase: 'reserved',
        loaded: 0,
        due: tick + cargoLot(lot).seconds * TICK_RATE,
        damage: 0,
        condition: 100,
        earned: 0,
        late: false,
      })),
      focus: 0,
      service: 'ready',
      fees: 0,
      combined: 0,
    };
    this.accounts.set(id, account);
    return '';
  }
  command(id: string, action: string, target: string, tick: number) {
    const manifest = this.accounts.get(id)?.manifest;
    if (!manifest) return 'Chưa có vận đơn.';
    if (action === 'cargo-cancel') {
      this.finish(id, tick, true);
      return '';
    }
    if (action === 'cargo-service') {
      if (manifest.service !== 'ready' || !manifest.items.some((i) => i.phase === 'loaded' && i.damage > 0))
        return 'Chỉ đóng gói lại hàng đang chở bị va đập, một lần mỗi vận đơn.';
      manifest.service = 'routing';
      return '';
    }
    if (!/^\d$/.test(target)) return 'Không tìm thấy kiện.';
    const index = manifest.items.findIndex((item) => item.lot === Number(target));
    const item = manifest.items[index];
    if (!item || item.phase === 'done') return 'Kiện không còn trong lộ trình.';
    if (action === 'cargo-focus') {
      if (manifest.service === 'routing') manifest.service = 'ready';
      manifest.focus = index;
      return '';
    }
    if (action === 'cargo-waive' && item.phase === 'return') {
      item.phase = 'done';
      this.next(id, tick);
      return '';
    }
    return 'Lệnh bến hàng không hợp lệ.';
  }
  damage(id: string) {
    const manifest = this.accounts.get(id)?.manifest;
    if (!manifest) return;
    for (const item of manifest.items)
      if (item.phase === 'loaded') {
        const hit = cargoLot(item.lot).type === 'fragile' ? 25 : 10;
        item.damage = Math.min(100, item.damage + (manifest.rig === 'padded' ? Math.ceil(hit / 3) : hit));
      }
  }
  advance(id: string, p: Vector2D, tick: number) {
    const manifest = this.accounts.get(id)?.manifest;
    if (!manifest) return;
    const stop = cargoTarget(manifest);
    if (Math.hypot(p.x - stop.x, p.y - stop.y) > 55) return;
    if (manifest.service === 'routing') {
      for (const item of manifest.items) if (item.phase === 'loaded') item.damage = Math.max(0, item.damage - 35);
      manifest.fees += 250;
      manifest.service = 'used';
      return;
    }
    const depot = cargoStop(manifest.items[manifest.focus]);
    let delivered = 0;
    for (const item of manifest.items) {
      if (item.phase === 'done' || cargoStop(item) !== depot) continue;
      const lot = cargoLot(item.lot);
      if (item.phase === 'reserved') {
        item.loaded = tick;
        item.phase = 'loaded';
      } else if (item.phase === 'return') {
        item.earned += 450;
        item.phase = 'done';
      } else {
        item.condition = cargoCondition(item, manifest.rig, tick);
        item.late = tick > item.due;
        item.earned = Math.floor(cargoPrice(item.lot, manifest.wave) * (item.condition / 100) * (item.late ? 0.65 : 1));
        item.phase = lot.returns ? 'return' : 'done';
        delivered++;
      }
    }
    if (delivered >= 2) manifest.combined += 400 * (delivered - 1);
    this.next(id, tick, p);
  }
  private next(id: string, tick: number, position?: Vector2D) {
    const manifest = this.accounts.get(id)!.manifest!;
    const choices = manifest.items.map((item, index) => ({ item, index })).filter((x) => x.item.phase !== 'done');
    if (!choices.length) {
      this.finish(id, tick, false);
      return;
    }
    if (position) {
      const distance = (item: (typeof choices)[number]['item']) => {
        const depot = CARGO_DEPOTS[cargoStop(item)];
        return Math.hypot(position.x - depot.x, position.y - depot.y);
      };
      choices.sort((a, b) => distance(a.item) - distance(b.item));
    }
    manifest.focus = choices[0].index;
  }
  private finish(id: string, tick: number, cancelled: boolean) {
    const account = this.accounts.get(id)!;
    const manifest = account.manifest!;
    this.refresh(tick);
    for (const item of manifest.items) {
      if (item.phase === 'reserved' && manifest.wave === this.wave) this.stock[item.lot]++;
      if (item.phase === 'loaded') item.condition = cargoCondition(item, manifest.rig, tick);
    }
    const paid = Math.max(0, manifest.items.reduce((sum, i) => sum + i.earned, 0) + manifest.combined - manifest.fees);
    account.balance += paid;
    account.receipt = { paid, fees: manifest.fees, combined: manifest.combined, cancelled, items: manifest.items };
    account.manifest = null;
  }
  remove(id: string, tick: number) {
    if (this.active(id)) this.finish(id, tick, true);
    this.accounts.delete(id);
  }
}
