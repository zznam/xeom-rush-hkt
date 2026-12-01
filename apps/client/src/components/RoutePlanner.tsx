import { useEffect, useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { DISTRICTS, LANDMARKS, type GameplayState, type Vector2D } from '@xeom-rush/shared';
import { readStored, writeStored } from '../game/preferences';
import {
  allowedDistance,
  cruisingSpeed,
  nextInstruction,
  nextStop,
  pathLength,
  previewRoute,
  readRouteDraft,
  routeCrossings,
  routeTargets,
  RouteRoads,
  sequenceStops,
  startPlan,
  stopById,
  trackRide,
  type RidePlan,
  type RouteDraft,
  type RouteStop,
  type StopId,
} from '../game/route-planner';
import { RoutePlannerMap } from './RoutePlannerMap';
import './RoutePlanner.css';

type PlannerProps = {
  player: Vector2D | null;
  gameplay: GameplayState | null;
  visible: boolean;
  visited?: readonly string[];
  speed?: number;
};
const meters = (distance: number) => `${Math.ceil(distance).toLocaleString('vi-VN')} m`;

function RouteEditor({
  player,
  roads,
  speed,
  visited,
  draft,
  setDraft,
  onStart,
}: {
  player: Vector2D;
  roads: RouteRoads;
  speed: number;
  visited: readonly string[];
  draft: RouteDraft;
  setDraft: Dispatch<SetStateAction<RouteDraft>>;
  onStart: (targets: RouteStop[]) => void;
}) {
  const [origin, setOrigin] = useState<Vector2D>({ x: player.x, y: player.y });
  const [district, setDistrict] = useState<string>(DISTRICTS[0].id);
  const [selected, setSelected] = useState<StopId>(LANDMARKS[0].id);
  const [message, setMessage] = useState('');
  const plan = useMemo(
    () => previewRoute(roads, origin, routeTargets(draft.stops, origin, draft.loop)),
    [roads, origin, draft.stops, draft.loop],
  );
  const crossings = useMemo(() => routeCrossings(plan.legs), [plan]);
  const limit = allowedDistance(draft, speed);
  const fits = plan.distance <= limit && Number.isFinite(plan.distance);
  const update = (settings: Partial<RouteDraft>) => {
    setDraft((value) => ({ ...value, ...settings }));
    setMessage('');
  };
  const add = (stops: StopId[]) => update({ stops: [...new Set([...draft.stops, ...stops])] });
  function move(index: number, delta: number) {
    const stops = [...draft.stops];
    [stops[index], stops[index + delta]] = [stops[index + delta], stops[index]];
    update({ stops });
  }
  function optimize(fit: boolean) {
    const stops = sequenceStops(roads, origin, draft.stops, draft.loop, fit ? limit : Infinity);
    if ((!fit && stops.length !== draft.stops.length) || !stops.length) {
      setMessage('Không tìm được lộ trình phù hợp. Thử tăng ngân sách hoặc chọn điểm khác.');
      return;
    }
    update({ stops });
    setMessage(
      fit
        ? `Giữ được ${stops.length}/${draft.stops.length} điểm trong ngân sách.`
        : 'Đã sắp xếp theo quãng đường phố ngắn nhất.',
    );
  }
  function start() {
    const targets = routeTargets(draft.stops, player, draft.loop);
    const actual = previewRoute(roads, player, targets).distance;
    if (!Number.isFinite(actual) || actual > limit) {
      setOrigin({ x: player.x, y: player.y });
      setMessage('Vị trí xe đã đổi. Hãy kiểm tra lại đường đi và ngân sách.');
      return;
    }
    onStart(targets);
  }

  return (
    <>
      <div className='route-fields'>
        <label>
          Địa danh
          <select value={selected} onChange={(e) => setSelected(e.target.value as StopId)}>
            {LANDMARKS.map((stop) => (
              <option key={stop.id} value={stop.id}>
                {stop.name}
                {visited.includes(stop.id) ? ' ✓' : ''}
              </option>
            ))}
          </select>
        </label>
        <button disabled={draft.stops.includes(selected)} onClick={() => add([selected])}>
          Thêm điểm dừng
        </button>
        <label>
          Khu phố
          <select value={district} onChange={(e) => setDistrict(e.target.value)}>
            {DISTRICTS.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
        <button onClick={() => add(LANDMARKS.filter((l) => l.district === district).map((l) => l.id))}>
          Thêm tuyến khu phố
        </button>
      </div>
      <button
        disabled={LANDMARKS.every((l) => visited.includes(l.id) || draft.stops.includes(l.id))}
        onClick={() => add(LANDMARKS.filter((l) => !visited.includes(l.id)).map((l) => l.id))}
      >
        Thêm điểm còn thiếu trong hộ chiếu
      </button>
      {!draft.stops.length && <p>Chọn địa danh hoặc thêm các điểm của một khu phố để lập lộ trình.</p>}
      {draft.stops.length > 0 && (
        <ol className='route-stops' aria-label='Thứ tự điểm dừng'>
          {draft.stops.map((id, i) => {
            const name = stopById(id).name;
            return (
              <li key={id}>
                <span>
                  {i + 1}. {name}
                </span>
                <div>
                  <button aria-label={`Đưa ${name} lên`} disabled={i === 0} onClick={() => move(i, -1)}>
                    ↑
                  </button>
                  <button
                    aria-label={`Đưa ${name} xuống`}
                    disabled={i === draft.stops.length - 1}
                    onClick={() => move(i, 1)}
                  >
                    ↓
                  </button>
                  <button
                    aria-label={`Bỏ ${name}`}
                    onClick={() => update({ stops: draft.stops.filter((stop) => stop !== id) })}
                  >
                    ×
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      <div className='route-options'>
        <label>
          <input type='checkbox' checked={draft.loop} onChange={(e) => update({ loop: e.target.checked })} />
          Quay về điểm xuất phát
        </label>
        <label>
          <input
            type='checkbox'
            checked={draft.avoidWorks}
            onChange={(e) => update({ avoidWorks: e.target.checked })}
          />
          Tránh cả đường sắp thi công
        </label>
      </div>
      <div className='route-fields'>
        <label>
          Giới hạn quãng đường (m)
          <input
            type='number'
            min='0'
            max='100000'
            placeholder='Không giới hạn'
            value={draft.distanceLimit || ''}
            onChange={(e) =>
              update({ distanceLimit: Math.min(100000, Math.max(0, Math.floor(Number(e.target.value) || 0))) })
            }
          />
        </label>
        <label>
          Thời gian lái (giây)
          <input
            type='number'
            min='0'
            max='3600'
            placeholder='Không giới hạn'
            value={draft.timeLimit || ''}
            onChange={(e) =>
              update({ timeLimit: Math.min(3600, Math.max(0, Math.floor(Number(e.target.value) || 0))) })
            }
          />
        </label>
      </div>
      {!!plan.legs.length && (
        <>
          <div className='route-actions'>
            <button disabled={draft.stops.length < 2} onClick={() => optimize(false)}>
              Tìm thứ tự ngắn nhất
            </button>
            <button disabled={!Number.isFinite(limit)} onClick={() => optimize(true)}>
              Giữ nhiều điểm nhất trong ngân sách
            </button>
          </div>
          <RoutePlannerMap origin={origin} legs={plan.legs} />
          {Number.isFinite(plan.distance) ? (
            <p className='route-estimate'>
              <strong>
                {meters(plan.distance)} · khoảng {Math.ceil(plan.distance / speed)} giây
              </strong>
              <br />
              Ước tính khi chạy đều {Math.round(speed)} m/s. Tuyến đi qua {crossings.lights} đèn giao thông và{' '}
              {crossings.crosswalks} vạch sang đường.
            </p>
          ) : (
            <p>Đang có chặng bị chặn. Thử đổi điểm dừng hoặc vị trí xuất phát.</p>
          )}
          <details>
            <summary>Chi tiết từng chặng</summary>
            <ol>
              {plan.legs.map((leg) => (
                <li key={leg.target.id}>
                  {leg.target.name} · {Number.isFinite(leg.distance) ? meters(leg.distance) : 'Không có đường'}
                </li>
              ))}
            </ol>
          </details>
          {!fits && Number.isFinite(plan.distance) && (
            <p role='status'>Lộ trình vượt ngân sách {meters(plan.distance - limit)}.</p>
          )}
          <div className='route-actions'>
            <button onClick={() => setOrigin({ x: player.x, y: player.y })}>Tính lại từ vị trí xe</button>
            <button disabled={!fits} onClick={start}>
              Bắt đầu dẫn đường
            </button>
          </div>
        </>
      )}
      {message && <p role='status'>{message}</p>}
    </>
  );
}

export function RoutePlanner({ player, gameplay, visible, visited = [], speed }: PlannerProps) {
  const [draft, setDraft] = useState(() => readRouteDraft(readStored('route-planner')));
  const [run, setRun] = useState<RidePlan | null>(null);
  useEffect(() => {
    writeStored('route-planner', JSON.stringify({ ...draft, version: 1 }));
  }, [draft]);
  const works = gameplay?.city?.enabled ? gameplay.city.closure : null;
  const rect = works && (works.active || draft.avoidWorks) ? works.rect : undefined;
  const cx = rect?.x,
    cy = rect?.y,
    cw = rect?.width,
    ch = rect?.height;
  const roads = useMemo(
    () => new RouteRoads(cx === undefined ? undefined : { x: cx, y: cy!, width: cw!, height: ch! }),
    [cx, cy, cw, ch],
  );
  const x = player?.x,
    y = player?.y;
  const index = run?.index,
    paused = run?.paused;
  useEffect(() => {
    if (x === undefined || y === undefined || index === undefined || paused) return;
    setRun((value) => value && trackRide(value, { x, y }, roads));
  }, [x, y, roads, index, paused]);
  const current = run?.targets[run.index];
  const instruction = run && current ? nextInstruction(run.path) || 'Tìm đường từ vị trí xe…' : '';
  if (!visible) {
    return run && current && !run.paused && player
      ? createPortal(
          <aside className='route-cue' aria-label='Dẫn đường địa danh'>
            <strong>{current.name}</strong>
            <span>{instruction}</span>
          </aside>,
          document.body,
        )
      : null;
  }
  return (
    <section className='route-planner' aria-label='Lộ trình địa danh'>
      <h3>Lộ trình địa danh</h3>
      {!player ? (
        <p>Đang đợi vị trí xe.</p>
      ) : !run ? (
        <RouteEditor
          player={player}
          roads={roads}
          speed={cruisingSpeed(!!gameplay?.city?.rain, speed)}
          visited={[...visited, ...(gameplay?.summary?.visited ?? [])]}
          draft={draft}
          setDraft={setDraft}
          onStart={(targets) => setRun(startPlan(targets))}
        />
      ) : (
        <>
          <p role='status'>
            <strong>{current ? (run.paused ? 'Đã tạm dừng' : current.name) : 'Đã kết thúc lộ trình'}</strong>
            <br />
            Đã ghé {run.index - run.skipped.length}/{run.targets.length} điểm · Bỏ qua {run.skipped.length}
          </p>
          {current && (
            <>
              <progress aria-label='Tiến độ lộ trình' max={run.targets.length} value={run.index} />
              <p>
                {instruction}
                {run.path.length > 0 && (
                  <>
                    {' '}
                    · Còn {meters(pathLength(run.path))} đến {current.name}
                  </>
                )}
              </p>
              <div className='route-actions'>
                <button onClick={() => setRun({ ...run, paused: !run.paused, sample: null, path: [] })}>
                  {run.paused ? 'Tiếp tục dẫn đường' : 'Tạm dừng dẫn đường'}
                </button>
                <button onClick={() => setRun(nextStop(run, true))}>Bỏ qua điểm này</button>
              </div>
            </>
          )}
          <ol>
            {run.targets.map((stop, i) => (
              <li key={stop.id}>
                {stop.name} ·{' '}
                {i >= run.index
                  ? i === run.index
                    ? 'Điểm kế tiếp'
                    : 'Sắp tới'
                  : run.skipped.includes(stop.id)
                    ? 'Đã bỏ qua'
                    : 'Đã ghé'}
              </li>
            ))}
          </ol>
          <button onClick={() => setRun(null)}>{current ? 'Kết thúc dẫn đường' : 'Lập tuyến tiếp theo'}</button>
        </>
      )}
    </section>
  );
}
