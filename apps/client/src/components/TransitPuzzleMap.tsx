import { useEffect, useRef } from 'react';
import { COLORS, LINES, STATIONS, corridor, type Layout, type Window } from '../game/transit-puzzle';

export function TransitPuzzleMap({
  plan,
  window,
  selected,
  onSelect,
}: {
  plan: Layout;
  window: Window;
  selected: number;
  onSelect: (s: number) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const draw = () => {
      const w = Math.max(canvas.clientWidth, 20),
        h = 190,
        dpr = Math.min(globalThis.devicePixelRatio || 1, 2);
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      const c = canvas.getContext('2d');
      if (!c) return;
      c.scale(dpr, dpr);
      const x = (v: number) => 12 + ((w - 24) * (v - 0.5)) / 9,
        y = (v: number) => 13 + ((h - 26) * (v - 0.4)) / 5.3;
      c.fillStyle = '#e9efde';
      c.fillRect(0, 0, w, h);
      c.fillStyle = window.rain ? '#99c9dc' : '#b1d5d9';
      c.fillRect(x(5.8), 0, w * 0.065, h);
      plan.lines.forEach((line, id) => {
        const path = line.loop && line.stops.length > 2 ? [...line.stops, line.stops[0]] : line.stops;
        c.lineWidth = 3;
        c.strokeStyle = COLORS[id];
        for (let i = 1; i < path.length; i++) {
          const a = STATIONS[path[i - 1]],
            b = STATIONS[path[i]],
            dx = x(b.x) - x(a.x),
            dy = y(b.y) - y(a.y),
            angle = Math.atan2(dy, dx);
          c.strokeStyle = corridor(path[i - 1], path[i]) === window.works ? '#8a7771' : COLORS[id];
          c.setLineDash(corridor(path[i - 1], path[i]) === window.works ? [4, 4] : []);
          c.beginPath();
          c.moveTo(x(a.x), y(a.y) + 2 * (id - 1));
          c.lineTo(x(b.x), y(b.y) + 2 * (id - 1));
          c.stroke();
          if (line.oneWay) {
            const cx = (x(a.x) + x(b.x)) / 2,
              cy = (y(a.y) + y(b.y)) / 2;
            c.beginPath();
            c.moveTo(cx - 7 * Math.cos(angle - 0.5), cy - 7 * Math.sin(angle - 0.5));
            c.lineTo(cx, cy);
            c.lineTo(cx - 7 * Math.cos(angle + 0.5), cy - 7 * Math.sin(angle + 0.5));
            c.stroke();
          }
        }
      });
      c.setLineDash([]);
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.font = 'bold 12px system-ui';
      STATIONS.forEach((s, i) => {
        const cx = x(s.x),
          cy = y(s.y);
        c.fillStyle = i === selected ? '#244b3e' : '#fffaf0';
        c.strokeStyle = '#355b49';
        c.lineWidth = plan.hubs.includes(i) ? 4 : 1.5;
        c.beginPath();
        c.arc(cx, cy, 11, 0, 2 * Math.PI);
        c.fill();
        c.stroke();
        c.fillStyle = i === selected ? 'white' : '#263c32';
        c.fillText(String.fromCharCode(65 + i), cx, cy);
      });
    };
    draw();
    const o = new ResizeObserver(draw);
    o.observe(canvas);
    return () => o.disconnect();
  }, [plan, selected, window]);
  return (
    <canvas
      ref={ref}
      className='transit-map'
      aria-label={`Sơ đồ ${LINES.length} tuyến. Mỗi trạm ứng với một chữ trong danh sách trạm bên dưới.`}
      onClick={(e) => {
        const rect = e.currentTarget.getBoundingClientRect(),
          mx = e.clientX - rect.left,
          my = e.clientY - rect.top;
        let min = 22,
          chosen = -1;
        STATIONS.forEach((s, i) => {
          const dx = mx - (12 + ((rect.width - 24) * (s.x - 0.5)) / 9),
            dy = my - (13 + ((190 - 26) * (s.y - 0.4)) / 5.3);
          const distance = Math.hypot(dx, dy);
          if (distance < min) {
            min = distance;
            chosen = i;
          }
        });
        if (chosen >= 0) onSelect(chosen);
      }}
    />
  );
}
