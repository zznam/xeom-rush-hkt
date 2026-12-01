import { useState } from 'react';
import {
  CIRCUIT_FORMATS,
  GRID_COUNTDOWN,
  SERVICE_TICKS,
  TICK_RATE,
  VIOLATION_TICKS,
  circuitGate,
  isCircuitActive,
  type CircuitFormat,
  type CircuitRace,
  type CircuitState,
  type Vector2D,
} from '@xeom-rush/shared';
import { network } from '../game/network';

const descriptions: Record<CircuitFormat, string> = {
  sprint: 'Chạy một vòng qua bốn cổng theo thứ tự.',
  endurance: 'Hoàn tất ba vòng liên tiếp. Đồng hồ chạy suốt mười hai chặng.',
  precision: 'Đứng yên một giây trong mỗi cổng để xác nhận chặng.',
  elimination: 'Mỗi chặng có hạn giờ riêng. Quá hạn sẽ bị loại ngay.',
  regularity: 'Đến từng cổng đúng nhịp. Điểm bằng tổng số giây đến sớm hoặc muộn.',
};
const seconds = (ticks: number) => (ticks / TICK_RATE).toFixed(2) + ' s';
export function CircuitGuide({ race, tick, player }: { race: CircuitRace; tick: number; player: Vector2D }) {
  const target = circuitGate(race);
  const distance = Math.ceil(Math.hypot(target.x - player.x, target.y - player.y));
  const sector = race.splits.length % 4;
  const elapsed = Math.max(0, tick - race.startTick);
  const sectorTime = elapsed - (race.splits.at(-1) ?? 0);
  const rivalSplit = race.rival?.splits[race.splits.length - 1];
  return (
    <div className='trip-guide circuit-guide' aria-label='Hướng dẫn đường đua'>
      <small className='hud-label'>ĐƯỜNG ĐUA · {CIRCUIT_FORMATS[race.course.format]}</small>
      {race.phase === 'staging' ? (
        <>
          <h3>Đến vạch xuất phát</h3>
          <p>
            Theo cờ xanh · cách {distance} m{race.falseStarts > 0 && ` · xuất phát sớm ${race.falseStarts} lần`}
          </p>
        </>
      ) : race.phase === 'countdown' ? (
        <>
          <h3>Giữ xe trong vạch</h3>
          <p>Xuất phát sau {Math.max(0, Math.ceil((GRID_COUNTDOWN - (tick - race.gridTick)) / TICK_RATE))} giây</p>
        </>
      ) : (
        <>
          <h3>
            Vòng {Math.floor(race.splits.length / 4) + 1}/{race.course.laps} · Cổng {sector + 1}/4
          </h3>
          <p>
            {seconds(elapsed)} · cách {distance} m · phạt {seconds(race.violations * VIOLATION_TICKS)}
          </p>
          {race.course.format === 'precision' && (
            <p>
              Giữ xe trong cổng · {seconds(race.serviceTicks)} / {seconds(SERVICE_TICKS)}
            </p>
          )}
          {race.course.format === 'elimination' && (
            <p>Còn {seconds(Math.max(0, 2 * race.course.sectorTargets[sector] - sectorTime))} trước khi bị loại</p>
          )}
          {race.course.format === 'regularity' && (
            <p>
              Nhịp chặng {seconds(sectorTime)} / {seconds(race.course.sectorTargets[sector])}
            </p>
          )}
          {rivalSplit !== undefined && (
            <p>
              Qua cổng {seconds(Math.abs(race.splits.at(-1)! - rivalSplit))}{' '}
              {race.splits.at(-1)! <= rivalSplit ? 'trước' : 'sau'} {race.rival?.name}
            </p>
          )}
        </>
      )}
    </div>
  );
}

export function CityCircuit({ state, busy, onDrive }: { state?: CircuitState; busy: boolean; onDrive: () => void }) {
  const [format, setFormat] = useState<CircuitFormat>('sprint');
  const [reverse, setReverse] = useState(false);
  if (!state) return <p>Đường đua mở trong thành phố có hỗ trợ tính giờ.</p>;
  const race = state.race;
  const active = race && isCircuitActive(race.phase);
  return (
    <section aria-label='Đường đua thành phố'>
      <h3>Đường đua ngày {state.day}</h3>
      {active ? (
        <>
          <p>
            {CIRCUIT_FORMATS[race.course.format]} · đã qua {race.splits.length}/{4 * race.course.laps} cổng.{' '}
            {descriptions[race.course.format]}
          </p>
          {race.rival && (
            <p>
              Đối thủ dẫn đầu khi xuất phát: {race.rival.name} · {seconds(race.rival.scoreTicks)}.
            </p>
          )}
          <button onClick={onDrive}>Tiếp tục lái</button>{' '}
          <button onClick={() => network.command('circuit-leave')}>Rút khỏi lượt đua</button>
        </>
      ) : (
        <>
          {race && (
            <section className='circuit-results' aria-label='Kết quả đường đua'>
              <h4>
                {race.phase === 'finished'
                  ? 'Đã về đích'
                  : race.phase === 'interrupted'
                    ? 'Luật lái xe đã thay đổi. Hãy bắt đầu lượt mới.'
                    : 'Hết giờ ở chặng ' + (race.splits.length + 1)}
              </h4>
              {race.phase === 'finished' && (
                <p>
                  {CIRCUIT_FORMATS[race.course.format]} · {race.course.day} ·{' '}
                  {race.course.reverse ? 'chiều ngược' : 'chiều thuận'} · điểm {seconds(race.scoreTicks)} · phạt{' '}
                  {seconds(race.violations * VIOLATION_TICKS)}
                </p>
              )}
              {!!race.splits.length && (
                <details>
                  <summary>Thời gian từng chặng</summary>
                  <ol>
                    {race.splits.map((t, i) => (
                      <li key={i}>
                        Chặng {i + 1} · {seconds(t - (race.splits[i - 1] ?? 0))} · tích lũy {seconds(t)}
                      </li>
                    ))}
                  </ol>
                </details>
              )}
              {!!state.bestSectors.length && (
                <p>
                  Thời gian lý tưởng từ các chặng nhanh nhất thành phố:{' '}
                  {seconds(state.bestSectors.reduce((sum, t) => sum + t, 0))}.
                </p>
              )}
              {!!state.leaders.length && (
                <>
                  <h4>Xếp hạng thể thức này</h4>
                  <ol>
                    {state.leaders.map((s, i) => (
                      <li key={i}>
                        {s.name} · {seconds(s.scoreTicks)}
                      </li>
                    ))}
                  </ol>
                </>
              )}
            </section>
          )}
          <label>
            Thể thức{' '}
            <select value={format} onChange={(e) => setFormat(e.target.value as CircuitFormat)}>
              {Object.entries(CIRCUIT_FORMATS).map(([key, name]) => (
                <option key={key} value={key}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <p>{descriptions[format]}</p>
          <label>
            <input type='checkbox' checked={reverse} onChange={(e) => setReverse(e.target.checked)} /> Chạy chiều ngược
          </label>
          <p>
            Vào vòng tròn xanh ở trung tâm, chờ ba giây rồi theo cờ. Mỗi vi phạm cộng ba giây. Bảng xếp hạng lưu mười
            tài xế trong thành phố theo ngày, thể thức và chiều chạy.
          </p>
          {busy && <p>Hoàn thành chuyến đang chở hoặc chuyến tập để vào đường đua.</p>}
          <button
            disabled={busy}
            onClick={() => {
              network.command('circuit-enter', format, reverse ? 'reverse' : 'forward');
              onDrive();
            }}
          >
            Vào đường đua
          </button>
        </>
      )}
    </section>
  );
}
