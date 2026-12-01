import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { GameplayState, PlayerState } from '@xeom-rush/shared';
import {
  MAX_REPLAYS,
  MAX_EVENTS,
  REPLAY_INTERVAL,
  ReplayRecorder,
  applyReplayEdit,
  decodeReplay,
  editReplay,
  clipStats,
  deleteReplay,
  eventLabels,
  isReplayKey,
  listReplays,
  replayCsv,
  sampleAt,
  speedAt,
  writeReplay,
  type EventKind,
  type Replay,
  type ReplayMode,
  type ReplayEdit,
} from '../game/replay';
import { ReplayMap, type Clip } from './ReplayMap';
import './ReplayStudio.css';

const modes: Record<ReplayMode, string> = { career: 'Nghề nghiệp', sandbox: 'Chơi thử', friends: 'Phòng bạn' };
const seconds = (ms: number) => (ms / 1000).toFixed(1) + ' s';
const title = (r: Replay) =>
  r.name || new Date(r.startedAt).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'medium' });
function ReplayPlayer({
  replay,
  reference,
  onReference,
  onEdit,
}: {
  replay: Replay;
  reference: Clip | null;
  onReference: (clip: Clip | null) => void;
  onEdit: (r: Replay, change: ReplayEdit) => boolean;
}) {
  const points = replay.points,
    last = points.length - 1;
  const [cursor, setCursor] = useState(0),
    [start, setStart] = useState(0),
    [end, setEnd] = useState(last);
  const [playing, setPlaying] = useState(false),
    [rate, setRate] = useState(1),
    [loop, setLoop] = useState(false),
    [zoom, setZoom] = useState(true);
  const [filter, setFilter] = useState<EventKind | 'all'>('all'),
    [annotation, setAnnotation] = useState('');
  const [nameDraft, setName] = useState<string | null>(null);
  const name = nameDraft ?? replay.name;
  const currentTime = useRef(points[0].t);
  const seek = useCallback(
    (i: number) => {
      const n = Math.max(start, Math.min(end, i));
      currentTime.current = points[n].t;
      setCursor(n);
    },
    [points, start, end],
  );
  useEffect(() => {
    if (!playing) return;
    let lastUpdate = performance.now();
    const timer = window.setInterval(() => {
      const now = performance.now();
      currentTime.current += (now - lastUpdate) * rate;
      lastUpdate = now;
      if (currentTime.current >= points[end].t) {
        if (!loop || start === end) {
          seek(end);
          setPlaying(false);
          return;
        }
        currentTime.current =
          points[start].t + ((currentTime.current - points[start].t) % Math.max(1, points[end].t - points[start].t));
      }
      setCursor(sampleAt(points, currentTime.current, start, end));
    }, 100);
    return () => clearInterval(timer);
  }, [playing, rate, loop, points, start, end, seek]);
  const clip = useMemo(() => ({ replay, start, end }), [replay, start, end]);
  const stats = useMemo(() => clipStats(points, start, end), [points, start, end]);
  const comparison = useMemo(
    () => reference && clipStats(reference.replay.points, reference.start, reference.end),
    [reference],
  );
  const events = replay.events.filter(
    (e) => e.sample >= start && e.sample <= end && (filter === 'all' || e.kind === filter),
  );
  const nextMark = events.find((e) => e.sample > cursor),
    prevMark = events.findLast((e) => e.sample < cursor);
  const speed = speedAt(points, cursor);
  function mark(kind: 'lap' | 'note') {
    if (onEdit(replay, { type: 'mark', sample: cursor, kind, label: annotation })) setAnnotation('');
  }
  function exportClip() {
    const url = URL.createObjectURL(new Blob([replayCsv(replay, start, end)], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `xeom-replay-${replay.id}-${start}-${end}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <div className='replay-playback'>
      <div className='replay-row'>
        <label>
          Tên bản ghi
          <input maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <button
          disabled={name.trim() === replay.name}
          onClick={() => {
            if (onEdit(replay, { type: 'name', name })) setName(null);
          }}
        >
          Lưu tên
        </button>
      </div>
      <p>
        {modes[replay.mode]} · {points.length} mẫu · {seconds(points[last].t - points[0].t)}
      </p>
      <ReplayMap clip={clip} reference={reference} cursor={cursor} zoom={zoom} onSeek={seek} />
      <small>Quỹ đạo xanh, đoạn nhanh màu cam · Tốc độ ở dải dưới. Chạm để tua đến vị trí hoặc thời điểm.</small>
      <label>
        <input type='checkbox' checked={zoom} onChange={(e) => setZoom(e.target.checked)} /> Phóng theo đoạn đã chọn
      </label>
      <label>
        Vị trí phát · {seconds(points[cursor].t - points[0].t)}
        <input type='range' min={start} max={end} value={cursor} onChange={(e) => seek(Number(e.target.value))} />
      </label>
      <p>
        {points[cursor].x}, {points[cursor].y} · {speed === null ? 'Chưa có vận tốc' : `${Math.round(speed)} m/s`} ·{' '}
        {points[cursor].aboard ? 'Đang chở khách' : 'Xe trống'} · {points[cursor].rain ? 'Trời mưa' : 'Trời khô'}
      </p>
      <div className='replay-row'>
        <button
          disabled={start === end}
          onClick={() => {
            if (!playing && cursor === end) seek(start);
            setPlaying(!playing);
          }}
        >
          {playing ? 'Dừng phát' : 'Phát lại'}
        </button>
        <label>
          Tốc độ phát
          <select value={rate} onChange={(e) => setRate(Number(e.target.value))}>
            {[0.5, 1, 2, 4].map((n) => (
              <option key={n} value={n}>
                {n}×
              </option>
            ))}
          </select>
        </label>
        <label>
          <input type='checkbox' checked={loop} onChange={(e) => setLoop(e.target.checked)} /> Lặp đoạn
        </label>
      </div>
      <fieldset>
        <legend>Phân tích đoạn</legend>
        <p>
          {seconds(points[start].t - points[0].t)} – {seconds(points[end].t - points[0].t)} ·{' '}
          {Math.round(stats.distance)} m · {stats.average.toFixed(1)} m/s trung bình · đỉnh {stats.peak.toFixed(1)} m/s
        </p>
        <p>
          {stats.seconds.toFixed(1)} s có tín hiệu · {stats.idle.toFixed(1)} s đứng chờ · {stats.loaded.toFixed(1)} s
          chở khách
        </p>
        <div className='replay-row'>
          <button
            disabled={cursor === start}
            onClick={() => {
              setPlaying(false);
              setStart(cursor);
            }}
          >
            Đặt đầu đoạn
          </button>
          <button
            disabled={cursor === end}
            onClick={() => {
              setPlaying(false);
              setEnd(cursor);
            }}
          >
            Đặt cuối đoạn
          </button>
          <button
            disabled={start === 0 && end === last}
            onClick={() => {
              setStart(0);
              setEnd(last);
            }}
          >
            Toàn hành trình
          </button>
          <button onClick={() => onReference(clip)}>Ghim đoạn đối chiếu</button>
          <button onClick={exportClip}>Tải CSV đoạn</button>
        </div>
        {reference && comparison && (
          <aside>
            <p>
              <strong>Đối chiếu với {title(reference.replay)}</strong> ·{' '}
              {seconds(reference.replay.points[reference.start].t - reference.replay.points[0].t)} –{' '}
              {seconds(reference.replay.points[reference.end].t - reference.replay.points[0].t)}
            </p>
            <p>
              Chênh lệch {Math.round(stats.distance - comparison.distance)} m ·{' '}
              {(stats.seconds - comparison.seconds).toFixed(1)} s · {(stats.average - comparison.average).toFixed(1)}{' '}
              m/s. Xe tím chạy từ đầu đoạn ghim.
            </p>
            <button onClick={() => onReference(null)}>Bỏ đối chiếu</button>
          </aside>
        )}
      </fieldset>
      <fieldset>
        <legend>Nhật ký hành trình</legend>
        <div className='replay-row'>
          <label>
            Loại sự kiện
            <select value={filter} onChange={(e) => setFilter(e.target.value as EventKind | 'all')}>
              <option value='all'>Tất cả</option>
              {Object.entries(eventLabels).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <button disabled={!prevMark} onClick={() => prevMark && seek(prevMark.sample)}>
            Mốc trước
          </button>
          <button disabled={!nextMark} onClick={() => nextMark && seek(nextMark.sample)}>
            Mốc sau
          </button>
        </div>
        <div className='replay-row'>
          <label>
            Nội dung mốc
            <input maxLength={100} value={annotation} onChange={(e) => setAnnotation(e.target.value)} />
          </label>
          <button disabled={replay.events.length >= MAX_EVENTS} onClick={() => mark('lap')}>
            Thêm mốc vòng
          </button>
          <button disabled={!annotation.trim() || replay.events.length >= MAX_EVENTS} onClick={() => mark('note')}>
            Ghi chú tại đây
          </button>
        </div>
        {!events.length && <small>Chưa có sự kiện phù hợp trong đoạn này.</small>}
        <ol className='replay-events'>
          {events.map((e, i) => (
            <li key={`${e.sample}:${i}`}>
              <button onClick={() => seek(e.sample)}>
                {seconds(points[e.sample].t - points[0].t)} · {e.label}
              </button>
            </li>
          ))}
        </ol>
      </fieldset>
    </div>
  );
}

type Props = {
  visible: boolean;
  player: PlayerState | null;
  gameplay: GameplayState | null;
  mode: ReplayMode;
  connected: boolean;
  sampleSource: RefObject<{ receivedAt: number; player: PlayerState } | null>;
};
const BACKUP = 'xeom:pending-replays:v1';
const temporaryReplays = new Map<string, Replay>();
try {
  const raw: unknown = JSON.parse(sessionStorage.getItem(BACKUP) ?? '[]');
  if (Array.isArray(raw))
    for (const value of raw.slice(0, MAX_REPLAYS)) {
      const replay = decodeReplay(JSON.stringify(value));
      if (replay) temporaryReplays.set(replay.id, replay);
    }
} catch {
  /* Storage can be unavailable in a restricted tab. */
}
function persistTemporary() {
  try {
    if (temporaryReplays.size) sessionStorage.setItem(BACKUP, JSON.stringify([...temporaryReplays.values()]));
    else sessionStorage.removeItem(BACKUP);
    return true;
  } catch {
    return false;
  }
}
function readLibrary() {
  try {
    return listReplays(localStorage).slice(0, MAX_REPLAYS);
  } catch {
    return [];
  }
}
export function ReplayStudio({ visible, player, gameplay, mode, connected, sampleSource }: Props) {
  const recorder = useRef<ReplayRecorder | null>(null);
  const feed = useRef({ gameplay, connected });
  feed.current = { gameplay, connected };
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const [recording, setRecording] = useState(false),
    [count, setCount] = useState(0);
  const [library, setLibrary] = useState<Replay[]>([]),
    [selected, setSelected] = useState(''),
    [pendingDelete, setPendingDelete] = useState('');
  const [reference, setReference] = useState<Clip | null>(null),
    [notice, setNotice] = useState('');
  const refresh = useCallback(() => {
    const all = new Map(readLibrary().map((r) => [r.id, r]));
    for (const [k, v] of temporaryReplays) if (!all.has(k)) all.set(k, v);
    setReference((ref) => (ref && !all.has(ref.replay.id) ? null : ref));
    setLibrary(
      [...all.values()].sort((a, b) => b.startedAt - a.startedAt || b.id.localeCompare(a.id)).slice(0, MAX_REPLAYS),
    );
  }, []);
  const save = useCallback(
    (r: Replay) => {
      try {
        writeReplay(localStorage, r);
        if (temporaryReplays.delete(r.id)) persistTemporary();
        setNotice('Đã lưu trên trình duyệt này.');
      } catch {
        temporaryReplays.set(r.id, r);
        if (temporaryReplays.size > MAX_REPLAYS) temporaryReplays.delete(temporaryReplays.keys().next().value!);
        setNotice(
          persistTemporary()
            ? 'Bộ nhớ chính đã đầy. Bản tạm còn trong thẻ này sau khi tải lại.'
            : 'Bộ nhớ trình duyệt bị chặn. Tải lại sẽ làm mất bản ghi tạm.',
        );
      }
      refresh();
    },
    [refresh],
  );
  const changeReplay = useCallback(
    (r: Replay, change: ReplayEdit) => {
      if (temporaryReplays.has(r.id)) {
        const updated = applyReplayEdit(temporaryReplays.get(r.id)!, change);
        temporaryReplays.set(r.id, updated);
        persistTemporary();
        refresh();
        return true;
      }
      try {
        const found = editReplay(localStorage, r.id, change);
        if (!found) setNotice('Bản ghi đã bị xóa ở thẻ khác.');
        refresh();
        return found;
      } catch {
        setNotice('Không thể lưu thay đổi. Hãy thử lại.');
        return false;
      }
    },
    [refresh],
  );
  const takeSample = useCallback(
    (r: ReplayRecorder, now: number) => {
      const snapshot = sampleSource.current;
      r.sample(now, { ...feed.current, player: snapshot?.player ?? null }, snapshot?.receivedAt ?? NaN);
    },
    [sampleSource],
  );
  const finish = useCallback(() => {
    const r = recorder.current;
    if (!r) return;
    recorder.current = null;
    setRecording(false);
    if (r.replay.points.length) {
      save(r.replay);
      setSelected(r.replay.id);
    }
  }, [save]);
  useEffect(() => {
    window.addEventListener('pagehide', finish);
    return () => {
      window.removeEventListener('pagehide', finish);
      finish();
    };
  }, [finish]);
  useEffect(() => {
    if (!recording) return;
    const handle = window.setInterval(() => {
      const r = recorder.current;
      if (!r) return;
      takeSample(r, performance.now());
      if (visibleRef.current) setCount(r.replay.points.length);
      if (r.full) finish();
    }, REPLAY_INTERVAL);
    return () => clearInterval(handle);
  }, [recording, finish, takeSample]);
  useEffect(() => {
    if (!visible) return;
    refresh();
    setCount(recorder.current?.replay.points.length ?? 0);
    const storage = (e: StorageEvent) => {
      if (isReplayKey(e.key)) refresh();
    };
    window.addEventListener('storage', storage);
    return () => window.removeEventListener('storage', storage);
  }, [visible, refresh]);
  function start() {
    if (!connected || !player || recorder.current) return;
    const now = performance.now(),
      r = new ReplayRecorder(mode, now);
    takeSample(r, now);
    if (!r.replay.points.length) {
      setNotice('Đang chờ vị trí xe mới từ thành phố.');
      return;
    }
    recorder.current = r;
    setRecording(true);
    setCount(r.replay.points.length);
    setNotice('');
  }
  if (!visible) return null;
  const active = library.find((r) => r.id === selected) ?? library[0];
  function remove() {
    if (!active) return;
    try {
      deleteReplay(localStorage, active.id);
    } catch {
      if (!temporaryReplays.has(active.id)) {
        setNotice('Chưa thể xóa bản ghi.');
        return;
      }
    }
    if (temporaryReplays.delete(active.id)) persistTemporary();
    if (reference?.replay.id === active.id) setReference(null);
    setPendingDelete('');
    setNotice('Đã xóa bản ghi.');
    refresh();
  }
  return (
    <section className='replay-studio' aria-label='Phòng xem lại'>
      <h3>Phòng xem lại</h3>
      <p>
        Ghi quỹ đạo trong trò chơi mỗi nửa giây. Mỗi bản tối đa 1.201 mẫu hoặc 250 mốc. Trình duyệt giữ sáu bản gần
        nhất.
      </p>
      <div className='replay-row'>
        {recording ? (
          <>
            <button onClick={finish}>Dừng và lưu bản ghi</button>
            <span>Đang ghi · {count} mẫu</span>
            <button
              onClick={() => {
                recorder.current?.mark('lap', 'Mốc vòng khi lái');
                setNotice('Đã thêm mốc vòng.');
              }}
            >
              Đánh dấu vòng
            </button>
          </>
        ) : (
          <button disabled={!player || !connected} onClick={start}>
            Bắt đầu ghi hành trình
          </button>
        )}
      </div>
      {notice && <p role='status'>{notice}</p>}
      {active ? (
        <>
          <div className='replay-row'>
            <label>
              Bản ghi đã lưu
              <select
                value={active.id}
                onChange={(e) => {
                  setSelected(e.target.value);
                  setPendingDelete('');
                }}
              >
                {library.map((r) => (
                  <option key={r.id} value={r.id}>
                    {title(r)} · {modes[r.mode]}
                  </option>
                ))}
              </select>
            </label>
            {temporaryReplays.has(active.id) && <button onClick={() => save(active)}>Thử lưu lại bản ghi</button>}
            {pendingDelete === active.id ? (
              <>
                <button onClick={remove}>Xác nhận xóa bản ghi</button>
                <button onClick={() => setPendingDelete('')}>Giữ bản ghi</button>
              </>
            ) : (
              <button onClick={() => setPendingDelete(active.id)}>Xóa bản ghi</button>
            )}
          </div>
          <ReplayPlayer
            key={active.id}
            replay={active}
            reference={reference}
            onReference={setReference}
            onEdit={changeReplay}
          />
        </>
      ) : (
        <p>Chưa có bản ghi. Bấm bắt đầu rồi đóng bảng để lái xe.</p>
      )}
    </section>
  );
}
