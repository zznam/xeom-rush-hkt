import {
  ROOM_RECONNECT_MS,
  TERRITORY_CAPTURE,
  TERRITORY_ENTRIES,
  TERRITORY_FOCUS,
  TERRITORY_GOAL,
  TERRITORY_HOLD,
  TERRITORY_LANDMARKS,
  TERRITORY_LINKS,
  TERRITORY_POWER,
  TERRITORY_PULSE,
  TERRITORY_RADIUS,
  TERRITORY_SITES,
  TERRITORY_TEAMS,
  type GameCommand,
  type TerritoryPost,
  type TerritorySide,
  type TerritorySite,
  type TerritoryState,
  type TerritoryTeam,
  type Vector2D,
} from '@xeom-rush/shared';

export interface TerritoryMember {
  id: string;
  name: string;
  position?: Vector2D;
  connected: boolean;
}
const side = (): TerritorySide => ({
  points: 0,
  energy: 3,
  linked: [],
  depot: null,
  depotUntil: 0,
  domination: 0,
  missingSince: null,
});
const post = (): TerritoryPost => ({ owner: 0, challenger: 0, progress: 0, presence: [0, 0], shieldUntil: 0 });
const within = (position: Vector2D | undefined, site: TerritorySite) =>
  !!position &&
  Math.hypot(position.x - TERRITORY_LANDMARKS[site].x, position.y - TERRITORY_LANDMARKS[site].y) <= TERRITORY_RADIUS;
function link(state: TerritoryState, team: TerritoryTeam) {
  const s = state.sides[team];
  if (s.depot && (state.posts[s.depot].owner !== team || state.elapsed >= s.depotUntil)) s.depot = null;
  const roots = [...TERRITORY_ENTRIES[team], ...(s.depot ? [s.depot] : [])];
  const owned = new Set<TerritorySite>();
  for (const site of roots) if (state.posts[site].owner === team) owned.add(site);
  for (const site of owned)
    for (const next of TERRITORY_LINKS[site]) if (state.posts[next].owner === team) owned.add(next);
  s.linked = [...owned];
}
function frontier(state: TerritoryState, team: TerritoryTeam, site: TerritorySite) {
  return (
    TERRITORY_ENTRIES[team].includes(site) ||
    state.sides[team].linked.includes(site) ||
    TERRITORY_LINKS[site].some((n) => state.sides[team].linked.includes(n))
  );
}
export class TerritoryGame {
  constructor(public state?: TerritoryState) {}

  private open() {
    this.state = {
      phase: 'signup',
      riders: {},
      sides: { 1: side(), 2: side() },
      posts: Object.fromEntries(TERRITORY_SITES.map((id) => [id, post()])) as TerritoryState['posts'],
      elapsed: 0,
      priority: [...TERRITORY_FOCUS[0]],
      winner: 0,
      reason: null,
    };
  }

  command(command: GameCommand, id: string, host: boolean, members: TerritoryMember[]): string | null {
    const actor = members.find((m) => m.id === id && m.connected);
    if (!actor) return 'Hãy nối lại phòng trước.';
    if (command.action === 'territory-open') {
      if (!host || this.state) return 'Chủ phòng chỉ mở một giải mỗi vòng.';
      this.open();
      return null;
    }
    const st = this.state;
    if (!st) return 'Giải giữ địa bàn chưa mở.';
    if (st.phase === 'signup') {
      // A volunteer who left the room permanently no longer occupies a roster slot.
      for (const key of Object.keys(st.riders)) if (!members.some((m) => m.id === key)) delete st.riders[key];
      if (command.action === 'territory-enlist' && (command.target === '1' || command.target === '2')) {
        const team = Number(command.target) as TerritoryTeam;
        if (Object.entries(st.riders).filter(([key, r]) => key !== id && r.team === team).length >= 4)
          return 'Đội này đã đủ bốn tay lái.';
        st.riders[id] = { waypoint: null, team, name: actor.name, captures: 0, breaks: 0, support: 0 };
        return null;
      }
      if (command.action === 'territory-withdraw') {
        delete st.riders[id];
        return null;
      }
      if (host && command.action === 'territory-start') {
        const online = members.filter((m) => m.connected && st.riders[m.id]);
        const orange = online.filter((m) => st.riders[m.id].team === 1).length;
        if (!orange || orange * 2 !== online.length) return 'Hai đội cần cùng số tay lái đang kết nối.';
        for (const key of Object.keys(st.riders)) if (!online.some((m) => m.id === key)) delete st.riders[key];
        st.phase = 'playing';
        return null;
      }
    }
    if (host && command.action === 'territory-cancel' && st.phase === 'signup') {
      this.finish('cancelled', 0);
      return null;
    }
    if (st.phase !== 'playing') return 'Thao tác chỉ dùng được khi giải đang chạy.';
    const driver = st.riders[id];
    if (driver && command.action === 'territory-waypoint') {
      if (command.target && !Object.hasOwn(st.posts, command.target)) return 'Mốc địa bàn không hợp lệ.';
      driver.waypoint = (command.target as TerritorySite) || null;
      return null;
    }
    if (!driver || !command.target || !Object.hasOwn(st.posts, command.target)) return 'Chọn một trạm của giải.';
    const site = command.target as TerritorySite;
    if (!within(actor.position, site)) return 'Lái xe vào vòng 85 m của trạm trước.';
    if (TERRITORY_TEAMS.some((team) => !members.some((m) => m.connected && st.riders[m.id]?.team === team)))
      return 'Đang chờ đối thủ nối lại.';
    const own = st.sides[driver.team];
    const p = st.posts[site];
    if (command.action === 'territory-shield') {
      if (
        p.owner !== driver.team ||
        !own.linked.includes(site) ||
        p.shieldUntil > st.elapsed ||
        own.energy < TERRITORY_POWER.shield
      )
        return 'Cần trạm nối mạng, chưa có khiên và đủ 3 năng lượng.';
      p.shieldUntil = st.elapsed + 60;
      own.energy -= TERRITORY_POWER.shield;
    } else if (command.action === 'territory-jam') {
      if (
        !p.owner ||
        p.owner === driver.team ||
        !frontier(st, driver.team, site) ||
        p.shieldUntil <= st.elapsed ||
        own.energy < TERRITORY_POWER.jam
      )
        return 'Cần khiên đối thủ ở tuyến liền kề và 2 năng lượng.';
      p.shieldUntil = 0;
      own.energy -= TERRITORY_POWER.jam;
    } else if (command.action === 'territory-depot') {
      if (p.owner !== driver.team || own.linked.includes(site) || own.depot || own.energy < TERRITORY_POWER.depot)
        return 'Cần trạm bị cô lập, chưa có kho dã chiến và 4 năng lượng.';
      own.depot = site;
      own.depotUntil = st.elapsed + 100;
      own.energy -= TERRITORY_POWER.depot;
      link(st, driver.team);
    } else return 'Thao tác địa bàn không hợp lệ.';
    driver.support++;
    return null;
  }

  private finish(reason: TerritoryState['reason'], winner: TerritoryTeam | 0) {
    if (!this.state) return;
    this.state.phase = 'finished';
    this.state.reason = reason;
    this.state.winner = winner;
  }
  end() {
    const st = this.state;
    if (st?.phase === 'signup') this.finish('cancelled', 0);
    if (st?.phase !== 'playing') return;
    const margin = st.sides[1].points - st.sides[2].points || st.sides[1].linked.length - st.sides[2].linked.length;
    this.finish('time', margin > 0 ? 1 : margin < 0 ? 2 : 0);
  }
  interrupt() {
    if (this.state?.phase === 'signup' || this.state?.phase === 'playing') {
      this.state.phase = 'interrupted';
      this.state.reason = 'restart';
    }
  }

  sample(members: TerritoryMember[], now: number) {
    const st = this.state;
    if (st?.phase !== 'playing') return;
    const online = members.filter((m) => m.connected && st.riders[m.id] && m.position);
    for (const t of TERRITORY_TEAMS) {
      const s = st.sides[t];
      if (online.some((m) => st.riders[m.id].team === t)) s.missingSince = null;
      else s.missingSince ??= now;
    }
    const absent = TERRITORY_TEAMS.filter((team) => st.sides[team].missingSince !== null);
    if (absent.length) {
      for (const p of Object.values(st.posts)) p.presence = [0, 0];
      if (absent.length === 1 && now - st.sides[absent[0]].missingSince! >= ROOM_RECONNECT_MS)
        this.finish('forfeit', absent[0] === 1 ? 2 : 1);
      return;
    }
    st.elapsed++;
    for (const t of TERRITORY_TEAMS) link(st, t);
    // Capture frontiers use the same pre-sample network for both teams, irrespective of landmark order.
    for (const site of TERRITORY_SITES) {
      const p = st.posts[site];
      const riders = online.filter((r) => within(r.position, site));
      const orange = riders.filter((r) => st.riders[r.id].team === 1).length;
      p.presence = [orange, riders.length - orange];
      const delta = p.presence[0] - p.presence[1];
      if (!delta && riders.length) continue; // Equal opposition freezes the capture meter.
      const team = delta > 0 ? 1 : 2;
      if (!delta || p.owner === team || !frontier(st, team, site) || p.shieldUntil > st.elapsed) {
        p.progress = Math.max(0, p.progress - 1);
        if (!p.progress) p.challenger = 0;
        continue;
      }
      if (p.challenger && p.challenger !== team) {
        p.progress = Math.max(0, p.progress - Math.min(2, Math.abs(delta)));
        if (!p.progress) p.challenger = 0;
        continue;
      }
      p.challenger = team;
      p.progress += Math.min(2, Math.abs(delta));
      if (p.progress < TERRITORY_CAPTURE) continue;
      const neutralized = p.owner !== 0;
      p.owner = neutralized ? 0 : team;
      p.challenger = 0;
      p.progress = 0;
      p.shieldUntil = 0;
      for (const rider of riders)
        if (st.riders[rider.id].team === team) st.riders[rider.id][neutralized ? 'breaks' : 'captures']++;
    }
    for (const t of TERRITORY_TEAMS) {
      link(st, t);
      const s = st.sides[t];
      s.domination = s.linked.length === TERRITORY_SITES.length ? s.domination + 1 : 0;
      if (s.domination >= TERRITORY_HOLD) {
        this.finish('domination', t);
        return;
      }
    }
    if (st.elapsed % TERRITORY_PULSE === 0) {
      for (const t of TERRITORY_TEAMS) {
        const s = st.sides[t];
        s.points += s.linked.length + 2 * st.priority.filter((site) => s.linked.includes(site)).length;
        s.energy = Math.min(8, s.energy + (s.linked.length ? 1 : 0));
      }
      const margin = st.sides[1].points - st.sides[2].points;
      if (margin && Math.max(st.sides[1].points, st.sides[2].points) >= TERRITORY_GOAL)
        this.finish('points', margin > 0 ? 1 : 2);
      // Both sides get four complete scoring pulses per rotating priority.
      if (st.elapsed % (TERRITORY_PULSE * 4) === 0)
        st.priority = [...TERRITORY_FOCUS[(st.elapsed / (TERRITORY_PULSE * 4)) % TERRITORY_FOCUS.length]];
    }
  }
}
