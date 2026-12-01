import { useEffect, useRef } from 'react';
import { CITY_MAP, MAP_SIZE, type Vector2D } from '@xeom-rush/shared';
import type { previewRoute } from '../game/route-planner';

export function RoutePlannerMap({ origin, legs }: { origin: Vector2D; legs: ReturnType<typeof previewRoute>['legs'] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const draw = () => {
      const width = Math.max(1, canvas.clientWidth),
        height = 165;
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = width * ratio;
      canvas.height = height * ratio;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.scale(ratio, ratio);
      ctx.fillStyle = '#edf4e7';
      ctx.fillRect(0, 0, width, height);
      const points = [origin, ...legs.map((leg) => leg.target), ...legs.flatMap((leg) => leg.path)];
      const minX = Math.min(...points.map((p) => p.x)),
        maxX = Math.max(...points.map((p) => p.x));
      const minY = Math.min(...points.map((p) => p.y)),
        maxY = Math.max(...points.map((p) => p.y));
      const scale = Math.min(
        (Math.max(width, 42) - 40) / Math.max(200, maxX - minX),
        (height - 40) / Math.max(200, maxY - minY),
      );
      const x = (v: number) => (v - (minX + maxX) / 2) * scale + width / 2;
      const y = (v: number) => (v - (minY + maxY) / 2) * scale + height / 2;
      ctx.strokeStyle = '#bed1be';
      ctx.strokeRect(x(0), y(0), MAP_SIZE * scale, MAP_SIZE * scale);
      ctx.fillStyle = '#cbd9c3';
      CITY_MAP.buildings.forEach((b) => ctx.fillRect(x(b.x), y(b.y), b.width * scale, b.height * scale));
      ctx.strokeStyle = '#17694c';
      ctx.lineWidth = 2;
      for (const leg of legs) {
        ctx.beginPath();
        leg.path.forEach((p, i) => (i ? ctx.lineTo(x(p.x), y(p.y)) : ctx.moveTo(x(p.x), y(p.y))));
        ctx.stroke();
      }
      ctx.font = 'bold 11px system-ui';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      function marker(p: Vector2D, label: string, color: string) {
        ctx!.fillStyle = color;
        ctx!.beginPath();
        ctx!.arc(x(p.x), y(p.y), 9, 0, 2 * Math.PI);
        ctx!.fill();
        ctx!.fillStyle = '#fff';
        ctx!.fillText(label, x(p.x), y(p.y));
      }
      marker(origin, 'S', '#314877');
      legs.forEach((leg, i) => {
        if (leg.target.id !== 'start') marker(leg.target, String(i + 1), '#17694c');
      });
    };
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [origin, legs]);
  return (
    <canvas
      ref={ref}
      className='route-map'
      aria-label='Sơ đồ các chặng, điểm xuất phát S và các điểm dừng theo thứ tự'
    />
  );
}
