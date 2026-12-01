import { useEffect, useRef } from 'react';
import { CITY_MAP } from '@xeom-rush/shared';
import { sampleAt, speedAt, type Replay } from '../game/replay';

export type Clip = { replay: Replay; start: number; end: number };
export function ReplayMap({
  clip,
  reference,
  cursor,
  zoom,
  onSeek,
}: {
  clip: Clip;
  reference: Clip | null;
  cursor: number;
  zoom: boolean;
  onSeek: (i: number) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const click = useRef<(x: number, y: number) => void>(() => {});
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const draw = () => {
      const w = Math.max(1, canvas.clientWidth),
        h = 225,
        chartTop = 176,
        ratio = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = w * ratio;
      canvas.height = h * ratio;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.scale(ratio, ratio);
      const { replay, start, end } = clip,
        points = replay.points;
      const selected = points.slice(start, end + 1);
      const bounds = zoom
        ? [...selected, ...(reference?.replay.points.slice(reference.start, reference.end + 1) ?? [])]
        : [
            { x: 0, y: 0 },
            { x: 4000, y: 4000 },
          ];
      const minX = Math.min(...bounds.map((p) => p.x)),
        maxX = Math.max(...bounds.map((p) => p.x));
      const minY = Math.min(...bounds.map((p) => p.y)),
        maxY = Math.max(...bounds.map((p) => p.y));
      const scale = Math.min(
        (Math.max(w, 24) - 20) / Math.max(90, maxX - minX),
        (chartTop - 20) / Math.max(90, maxY - minY),
      );
      const x = (v: number) => (v - (minX + maxX) / 2) * scale + w / 2,
        y = (v: number) => (v - (minY + maxY) / 2) * scale + chartTop / 2;
      ctx.fillStyle = '#edf3e7';
      ctx.fillRect(0, 0, w, chartTop);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, w, chartTop);
      ctx.clip();
      ctx.fillStyle = '#cbd7c7';
      for (const b of CITY_MAP.buildings) ctx.fillRect(x(b.x), y(b.y), b.width * scale, b.height * scale);
      const line = (c: Clip, ghost: boolean) => {
        const p = c.replay.points;
        ctx.lineWidth = ghost ? 2 : 3;
        ctx.setLineDash(ghost ? [4, 3] : []);
        for (let i = c.start + 1; i <= c.end; i++) {
          if (p[i].gap) continue;
          const v = speedAt(p, i) ?? 0;
          ctx.strokeStyle = ghost ? '#7d4892' : v < 3 ? '#64726d' : v < 120 ? '#167558' : '#b45413';
          ctx.beginPath();
          ctx.moveTo(x(p[i - 1].x), y(p[i - 1].y));
          ctx.lineTo(x(p[i].x), y(p[i].y));
          ctx.stroke();
        }
        ctx.setLineDash([]);
      };
      if (reference) line(reference, true);
      line(clip, false);
      for (const event of replay.events) {
        if (event.sample < start || event.sample > end || !['lap', 'incident', 'note'].includes(event.kind)) continue;
        const p = points[event.sample];
        ctx.fillStyle = event.kind === 'incident' ? '#b2312c' : '#435d7b';
        ctx.fillRect(x(p.x) - 2.5, y(p.y) - 2.5, 5, 5);
      }
      const dot = (px: number, py: number, color: string) => {
        ctx.beginPath();
        ctx.fillStyle = color;
        ctx.strokeStyle = 'white';
        ctx.lineWidth = 2;
        ctx.arc(x(px), y(py), 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      };
      if (reference) {
        const rp = reference.replay.points,
          i = sampleAt(rp, rp[reference.start].t + points[cursor].t - points[start].t, reference.start, reference.end);
        dot(rp[i].x, rp[i].y, '#7d4892');
      }
      dot(points[cursor].x, points[cursor].y, '#125742');
      ctx.restore();
      ctx.fillStyle = '#f8f4e8';
      ctx.fillRect(0, chartTop, w, h - chartTop);
      const duration = points[end].t - points[start].t;
      const timeX = (t: number) => 6 + ((t - points[start].t) / Math.max(1, duration)) * (w - 12);
      const peak = Math.max(1, ...selected.map((_, i) => (i ? (speedAt(points, start + i) ?? 0) : 0)));
      ctx.strokeStyle = '#17674e';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let i = start + 1; i <= end; i++) {
        const v = speedAt(points, i);
        if (v === null) continue;
        const px = timeX(points[i].t),
          py = h - 4 - ((h - chartTop - 13) * v) / peak;
        if (i === start + 1 || points[i - 1].gap) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.strokeStyle = '#9d4b22';
      ctx.beginPath();
      ctx.moveTo(timeX(points[cursor].t), chartTop);
      ctx.lineTo(timeX(points[cursor].t), h);
      ctx.stroke();
      click.current = (px, py) => {
        if (py >= chartTop) {
          onSeek(sampleAt(points, points[start].t + ((px - 6) / Math.max(1, w - 12)) * duration, start, end));
          return;
        }
        let best = Infinity,
          nearest = cursor;
        for (let i = start; i <= end; i++) {
          const d = Math.hypot(px - x(points[i].x), py - y(points[i].y));
          if (d < best) {
            best = d;
            nearest = i;
          }
        }
        onSeek(nearest);
      };
    };
    draw();
    const observe = new ResizeObserver(draw);
    observe.observe(canvas);
    return () => observe.disconnect();
  }, [clip, reference, cursor, zoom, onSeek]);
  return (
    <canvas
      className='replay-map'
      ref={ref}
      aria-label='Quỹ đạo xe và đồ thị tốc độ theo thời gian'
      onClick={(e) => {
        const box = e.currentTarget.getBoundingClientRect();
        click.current(e.clientX - box.left, e.clientY - box.top);
      }}
    />
  );
}
