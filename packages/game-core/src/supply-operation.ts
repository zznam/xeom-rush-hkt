import {
  ROOM_RECONNECT_MS,
  SUPPLY_CLAIM_MS,
  SUPPLY_COLD_MS,
  SUPPLY_DEPOT_CAP,
  SUPPLY_DEPOTS,
  SUPPLY_GOODS,
  SUPPLY_RANGE,
  SUPPLY_WAVES,
  supplyLandmark,
  type GameCommand,
  type SupplyGood,
  type SupplyPost,
  type SupplyState,
  type Vector2D,
} from '@xeom-rush/shared';

export interface SupplyRider {
  id: string;
  name: string;
  position?: Vector2D;
  connected: boolean;
  disconnectedAt: number;
}
const near = (a?: Vector2D, b?: Vector2D) => !!a && !!b && Math.hypot(a.x - b.x, a.y - b.y) <= SUPPLY_RANGE;
const isGood = (value: string): value is SupplyGood => Object.hasOwn(SUPPLY_GOODS, value);
const waiting = (post: SupplyPost) => post.receipts.length < post.needs.length;
const makePosts = (wave: number, now: number): SupplyPost[] =>
  SUPPLY_WAVES[wave].map((p, i) => ({
    site: p.site,
    needs: [...p.goods],
    receipts: [],
    due: now + (85 + i * 20) * 1000,
    reservation: null,
  }));

export class SupplyOperation {
  constructor(public state?: SupplyState) {}

  updateRoster(riders: SupplyRider[], now: number) {
    const state = this.state;
    if (state?.status !== 'running') return;
    for (const post of state.posts) if (post.reservation && post.reservation.until <= now) post.reservation = null;
    for (const id of Object.keys(state.volunteers)) {
      const rider = riders.find((r) => r.id === id);
      if (!rider || (!rider.connected && now - rider.disconnectedAt >= ROOM_RECONNECT_MS)) this.withdraw(id);
    }
  }

  withdraw(id: string) {
    const s = this.state;
    const member = s?.volunteers[id];
    if (!s || !member || s.status !== 'running') return;
    if (member.cargo) {
      const good = member.cargo.good;
      s.stock[good]++;
      s.recovered++;
    }
    delete s.volunteers[id];
    for (const p of s.posts) if (p.reservation?.id === id) p.reservation = null;
  }

  /** Returns a localized explanation for a rejected action. The room owner serializes commands. */
  command(id: string, host: boolean, c: GameCommand, riders: SupplyRider[], now: number): string | null {
    this.updateRoster(riders, now);
    const rider = riders.find((r) => r.id === id && r.connected);
    if (!rider) return 'Hãy nối lại phòng trước.';
    if (c.action === 'supply-start') {
      if (!host || this.state) return 'Chủ phòng chỉ mở một đợt tiếp tế mỗi vòng.';
      this.state = {
        wave: 0,
        status: 'running',
        volunteers: {},
        credits: {},
        stock: { meals: 2, chilled: 1, pump: 1 },
        posts: makePosts(0, now),
        focus: null,
        streak: 0,
        bestStreak: 0,
        points: 0,
        recovered: 0,
      };
      return null;
    }
    const s = this.state;
    if (s?.status !== 'running') return 'Đợt tiếp tế chưa mở hoặc đã kết thúc.';
    if (c.action === 'supply-cancel') {
      if (!host) return 'Chỉ chủ phòng mới có thể kết thúc tiếp tế.';
      s.status = 'cancelled';
      return null;
    }
    if (c.action === 'supply-join') {
      s.volunteers[id] ??= { cargo: null, waypoint: null };
      s.credits[id] ??= { deliveries: 0, assists: 0, points: 0, name: rider.name };
      return null;
    }
    const target = c.target ?? '';
    const post = s.posts.find((p) => p.site === target);
    if (c.action === 'supply-focus') {
      if (!host || !post || !waiting(post) || s.focus) return 'Chủ phòng chọn một trạm ưu tiên mỗi đợt.';
      s.focus = post.site;
      return null;
    }
    const member = s.volunteers[id];
    if (!member) return 'Đăng ký tình nguyện trước khi nhận việc.';
    if (c.action === 'supply-withdraw') {
      this.withdraw(id);
      return null;
    }
    if (c.action === 'supply-waypoint') {
      if (target && !Object.values(SUPPLY_DEPOTS).includes(target) && !post) return 'Mốc tiếp tế không hợp lệ.';
      member.waypoint = target || null;
      return null;
    }
    if (c.action === 'supply-claim') {
      if (!post || !waiting(post) || (post.reservation && post.reservation.id !== id))
        return 'Trạm đã đủ hàng hoặc đã có người giữ chỗ.';
      if (post.receipts.some((r) => r.driver === id)) return 'Trạm cần người khác giao kiện tiếp theo.';
      for (const p of s.posts) if (p.reservation?.id === id) p.reservation = null;
      post.reservation = { id, until: now + SUPPLY_CLAIM_MS };
      member.waypoint = post.site;
      return null;
    }
    const helpers = riders.filter(
      (r) => r.id !== id && r.connected && s.volunteers[r.id] && near(r.position, rider.position),
    );
    if (c.action === 'supply-stock' || c.action === 'supply-load') {
      if (!isGood(target) || !near(rider.position, supplyLandmark(SUPPLY_DEPOTS[target])))
        return 'Hãy đến đúng kho hàng.';
      if (c.action === 'supply-stock') {
        if (!helpers.some((r) => near(r.position, supplyLandmark(SUPPLY_DEPOTS[target]))))
          return 'Hai tình nguyện viên cần gặp nhau ở kho để bổ sung hàng.';
        const inTransit = Object.values(s.volunteers).filter((v) => v.cargo?.good === target).length;
        if (s.stock[target] + inTransit >= SUPPLY_DEPOT_CAP) return 'Đã đủ hai kiện loại này ở kho và trên xe.';
        s.stock[target]++;
      } else {
        if (member.cargo || s.stock[target] < 1) return 'Hãy để trống xe và chọn hàng còn trong kho.';
        s.stock[target]--;
        member.cargo = { good: target, chilledUntil: target === 'chilled' ? now + SUPPLY_COLD_MS : 0, handlers: [id] };
      }
      return null;
    }
    const cargo = member.cargo;
    if (!cargo) return 'Xe chưa có kiện hàng.';
    if (c.action === 'supply-return' || c.action === 'supply-ice') {
      if (!near(rider.position, supplyLandmark(SUPPLY_DEPOTS[cargo.good]))) return 'Hãy quay lại kho xuất hàng.';
      if (c.action === 'supply-ice') {
        if (cargo.good !== 'chilled') return 'Chỉ thùng lạnh mới cần ướp đá.';
        cargo.chilledUntil = now + SUPPLY_COLD_MS;
      } else {
        s.stock[cargo.good]++;
        member.cargo = null;
      }
      return null;
    }
    if (c.action === 'supply-pass') {
      const recipient = helpers.find((r) => r.id === target);
      if (!recipient || s.volunteers[target].cargo) return 'Gặp tình nguyện viên còn trống xe để bàn giao.';
      s.volunteers[target].cargo = cargo;
      if (!cargo.handlers.includes(target)) cargo.handlers.push(target);
      member.cargo = null;
      return null;
    }
    if (c.action !== 'supply-deliver' || !post || !near(rider.position, supplyLandmark(post.site)))
      return 'Hãy tới đúng trạm nhận hàng.';
    if (!post.needs.includes(cargo.good) || post.receipts.some((r) => r.good === cargo.good))
      return 'Trạm không cần thêm loại hàng này.';
    if (post.receipts.some((r) => r.driver === id)) return 'Mỗi trạm cần hai người giao khác nhau.';
    if (post.reservation && post.reservation.id !== id) return 'Đồng đội đang giữ chỗ tại trạm.';
    if (cargo.good === 'chilled' && now >= cargo.chilledUntil) return 'Thùng đã hết lạnh. Quay về kho để ướp đá.';
    const lifter = helpers.find((r) => near(r.position, supplyLandmark(post.site)));
    if (cargo.good === 'pump' && !lifter) return 'Cần đồng đội ở cạnh để cùng dỡ máy bơm.';
    const onTime = now <= post.due;
    s.streak = onTime ? s.streak + 1 : 0;
    s.bestStreak = Math.max(s.bestStreak, s.streak);
    const points = 100 + (onTime ? 20 * Math.min(s.streak, 4) : 0) + (s.focus === post.site ? 30 : 0);
    s.points += points;
    s.credits[id].deliveries++;
    s.credits[id].points += points;
    const assisted = new Set(cargo.handlers);
    if (cargo.good === 'pump' && lifter) assisted.add(lifter.id);
    assisted.delete(id);
    for (const aide of assisted) {
      s.credits[aide].assists++;
      s.credits[aide].points += 25;
      s.points += 25;
    }
    member.cargo = null;
    post.receipts.push({ good: cargo.good, driver: id });
    post.reservation = null;
    if (s.posts.every((p) => !waiting(p))) {
      if (s.wave === SUPPLY_WAVES.length - 1) s.status = 'complete';
      else {
        s.wave++;
        s.posts = makePosts(s.wave, now);
        s.focus = null;
        for (const v of Object.values(s.volunteers)) v.waypoint = null;
      }
    }
    return null;
  }
}
