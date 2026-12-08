import React, { useEffect, useRef } from 'react';

/**
 * 랜딩 화면용 3D 도시 애니메이션 (가상 블록 — 실제 자료가 아닌 장식).
 * 원판 위로 건물이 가운데부터 솟아오르고, 빨간 계획 대지와 분석 반경 링이 보이며 천천히 회전한다.
 * three.js 없이 2D 캔버스 등각 투영으로 그려서 가볍다.
 */
interface Props {
  seed?: number;
  className?: string;
}

interface Bldg {
  x: number;
  y: number;
  w: number;
  d: number;
  h: number;
  delay: number;
  site?: boolean;
}

function makeCity(seed0: number): Bldg[] {
  let seed = seed0;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const R = 260;
  const out: Bldg[] = [];
  for (let gx = -R; gx < R; gx += 34) {
    for (let gy = -R; gy < R; gy += 30) {
      if (Math.abs(gy - gx * 0.35) < 16) continue; // 대각 큰길
      if (Math.abs(gx + 8) < 10) continue; // 남북 길
      const n = 1 + Math.floor(rnd() * 2);
      for (let k = 0; k < n; k++) {
        const w = 9 + rnd() * 14;
        const d = 8 + rnd() * 12;
        const x = gx + 4 + rnd() * (30 - w);
        const y = gy + 3 + rnd() * (26 - d);
        const r = Math.hypot(x + w / 2, y + d / 2);
        if (r > R - 16) continue;
        const h = rnd() < 0.08 ? 50 + rnd() * 60 : 6 + rnd() * rnd() * 34;
        out.push({ x, y, w, d, h, delay: r * 4.2 + rnd() * 260 });
      }
    }
  }
  out.push({ x: -14, y: -12, w: 26, d: 22, h: 74, delay: 0, site: true });
  return out;
}

export const CityIntroCanvas: React.FC<Props> = ({ seed = 7, className }) => {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const g = canvas.getContext('2d');
    if (!g) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const blds = makeCity(seed);
    const R = 260;
    let w = 0;
    let h = 0;
    let dpr = 1;
    let visible = true;
    let raf = 0;
    const t0 = performance.now();

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      dpr = Math.min(2, window.devicePixelRatio || 1);
      w = rect.width;
      h = rect.height;
      canvas.width = Math.max(1, Math.round(w * dpr));
      canvas.height = Math.max(1, Math.round(h * dpr));
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
    });
    io.observe(canvas);

    const ease = (f: number) => 1 - Math.pow(1 - f, 4);

    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      if (!visible || w === 0) return;
      const t = reduce ? 99999 : now - t0;
      // 화면 크기에 맞춰 원판이 꽉 차게: 지름(가상 520m)이 너비의 ~92%
      const k = Math.min((w * 0.92) / (2 * R * 0.866 * 1.414), (h * 0.95) / (R * 1.414 + 120)) * dpr;
      const ox = (w / 2) * dpr;
      const oy = (h * 0.56) * dpr;
      const th = -0.6 + (reduce ? 0 : t * 0.00006);
      const c = Math.cos(th);
      const s = Math.sin(th);
      const P = (x: number, y: number, z: number): [number, number] => {
        const rx = x * c - y * s;
        const ry = x * s + y * c;
        return [ox + (rx - ry) * 0.866 * k, oy + (rx + ry) * 0.5 * k - z * k * 1.05];
      };
      const depth = (x: number, y: number) => x * c - y * s + (x * s + y * c);

      g.clearRect(0, 0, canvas.width, canvas.height);

      // 원판
      const disc = ease(Math.min(1, t / 900));
      g.beginPath();
      for (let a = 0; a <= 72; a++) {
        const ang = (a / 72) * Math.PI * 2;
        const [px, py] = P(Math.cos(ang) * R * disc, Math.sin(ang) * R * disc, 0);
        if (a) g.lineTo(px, py);
        else g.moveTo(px, py);
      }
      g.closePath();
      g.fillStyle = 'rgba(255,255,255,0.045)';
      g.fill();
      g.lineWidth = 1.5 * dpr;
      g.strokeStyle = 'rgba(255,255,255,0.18)';
      g.stroke();

      // 분석 반경 링
      if (!reduce) {
        const ringT = (t % 3200) / 3200;
        g.beginPath();
        for (let a = 0; a <= 72; a++) {
          const ang = (a / 72) * Math.PI * 2;
          const [px, py] = P(Math.cos(ang) * R * ringT, Math.sin(ang) * R * ringT, 0);
          if (a) g.lineTo(px, py);
          else g.moveTo(px, py);
        }
        g.strokeStyle = `rgba(220,38,38,${0.55 * (1 - ringT)})`;
        g.lineWidth = 2 * dpr;
        g.stroke();
      }

      // 건물: 뒤에서 앞으로
      const order = blds
        .map((b) => ({ b, z: depth(b.x + b.w / 2, b.y + b.d / 2) }))
        .sort((p, q) => p.z - q.z);
      for (const { b } of order) {
        const f = Math.max(0, Math.min(1, (t - 500 - b.delay) / 900));
        if (f <= 0) continue;
        const bh = b.h * ease(f);
        const pts: [number, number][] = [
          [b.x, b.y],
          [b.x + b.w, b.y],
          [b.x + b.w, b.y + b.d],
          [b.x, b.y + b.d],
        ];
        const base = pts.map(([x, y]) => P(x, y, 0));
        const top = pts.map(([x, y]) => P(x, y, bh));
        // 화면 좌표에서 바닥 사각형의 감김 방향 → 각 벽의 바깥 법선이 아래(보는 쪽)를 향하면 그린다
        let area = 0;
        for (let q = 0; q < 4; q++) {
          const a = base[q];
          const bb = base[(q + 1) % 4];
          area += a[0] * bb[1] - bb[0] * a[1];
        }
        const sgn = area > 0 ? 1 : -1;
        for (let q = 0; q < 4; q++) {
          const a = base[q];
          const bb = base[(q + 1) % 4];
          const dx = bb[0] - a[0];
          const dy = bb[1] - a[1];
          const len = Math.hypot(dx, dy) || 1;
          const nx = (sgn * dy) / len;
          const ny = (-sgn * dx) / len;
          if (ny <= 0) continue; // 뒤쪽 벽
          g.beginPath();
          g.moveTo(a[0], a[1]);
          g.lineTo(bb[0], bb[1]);
          g.lineTo(top[(q + 1) % 4][0], top[(q + 1) % 4][1]);
          g.lineTo(top[q][0], top[q][1]);
          g.closePath();
          // 왼쪽 위에서 빛: 왼쪽을 향한 벽이 밝고 오른쪽 벽이 어둡다
          const lit = Math.max(0, Math.min(1, 0.5 - 0.5 * nx));
          const v = Math.round(78 + 92 * lit);
          g.fillStyle = b.site ? `rgb(${Math.round(150 + 70 * lit)},${Math.round(24 + 18 * lit)},${Math.round(28 + 18 * lit)})` : `rgb(${v},${v},${v + 3})`;
          g.fill();
          g.lineWidth = 0.6 * dpr;
          g.strokeStyle = b.site ? 'rgba(80,0,0,0.35)' : 'rgba(17,17,17,0.35)';
          g.stroke();
        }
        g.beginPath();
        top.forEach(([x, y], q) => (q ? g.lineTo(x, y) : g.moveTo(x, y)));
        g.closePath();
        g.fillStyle = b.site ? '#ef4444' : '#e8e6e1';
        g.fill();
        g.lineWidth = 0.75 * dpr;
        g.strokeStyle = b.site ? '#fecaca' : 'rgba(17,17,17,0.25)';
        g.stroke();
      }

      // 대지 핀
      if (t > 1400) {
        const a = Math.min(1, (t - 1400) / 600);
        const bob = reduce ? 0 : Math.sin(t / 380) * 4;
        const [px, py] = P(-1, -1, 104 + bob);
        const [, topY] = P(-1, -1, 74);
        g.globalAlpha = a;
        // 건물 꼭대기까지 이어지는 지시선
        g.strokeStyle = 'rgba(239,68,68,0.9)';
        g.lineWidth = 1.2 * dpr;
        g.beginPath();
        g.moveTo(px, py);
        g.lineTo(px, topY);
        g.stroke();
        g.fillStyle = '#dc2626';
        g.beginPath();
        g.arc(px, py, 5 * dpr, 0, Math.PI * 2);
        g.fill();
        // 어두운 라벨 바탕
        g.font = `800 ${12 * dpr}px Pretendard, sans-serif`;
        const label = 'SITE';
        const tw = g.measureText(label).width;
        const lx = px + 10 * dpr;
        const ly = py - 10 * dpr;
        g.fillStyle = 'rgba(17,17,17,0.92)';
        g.fillRect(lx, ly, tw + 12 * dpr, 20 * dpr);
        g.fillStyle = '#dc2626';
        g.fillRect(lx, ly, 3 * dpr, 20 * dpr);
        g.fillStyle = '#fff';
        g.fillText(label, lx + 7 * dpr, ly + 14.5 * dpr);
        g.globalAlpha = 1;
      }
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
    };
  }, [seed]);

  return <canvas ref={ref} className={className} aria-hidden="true" />;
};

export default CityIntroCanvas;
