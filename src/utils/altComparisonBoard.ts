/**
 * 매스 대안 비교 도판 (A3 가로) — 대안 A/B/C를 같은 각도의 액소노메트릭과 같은 기준의 숫자로 나란히.
 * 패널에 바로 붙일 수 있게 흰 바탕·흑백 위주, 대안 매스만 진하게.
 */
import type { GisPoint, RealSiteGisDataset } from './realGisFetcher';
import type { MassVolumePart } from './koreanBuildingCodeEngine';

export interface AltBoardItem {
  title: string;
  typologyLabel: string;
  floors: number;
  heightMeters: number;
  footprintSqm: number;
  aboveGfaSqm: number;
  bcrPercent: number;
  farPercent: number;
  isCodeOk: boolean;
  infringedCount: number;
  maxLossMinutes?: number;
  parts: MassVolumePart[];
}

export interface AltBoardOptions {
  address: string;
  zoningName?: string;
  siteAreaSqm: number;
  siteAreaFromRegistry?: boolean;
  maxBcr?: number | null;
  maxFar?: number | null;
  sitePolygon: GisPoint[]; // siteOffset 기준 px
  siteOffset: GisPoint;
  gis: RealSiteGisDataset;
  alts: AltBoardItem[];
  activeIndex?: number;
}

const FONT = '"Pretendard Variable", Pretendard, -apple-system, "Helvetica Neue", sans-serif';
const COS = Math.cos(Math.PI / 6);
const SIN = Math.sin(Math.PI / 6);

type P3 = { x: number; y: number; z: number };

export function renderAltComparisonBoard(canvas: HTMLCanvasElement, o: AltBoardOptions): void {
  const W = (canvas.width = 4961);
  const H = (canvas.height = 3508);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const u = W / 1000;
  const ppm = o.gis.pxPerMeter || 1;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);

  // 머리글
  const M = 40 * u;
  ctx.fillStyle = '#0a0a0a';
  ctx.font = `900 ${30 * u}px ${FONT}`;
  ctx.fillText('MASSING ALTERNATIVES', M, M + 26 * u);
  ctx.font = `600 ${11 * u}px ${FONT}`;
  ctx.fillStyle = '#525252';
  const lim = [
    o.zoningName,
    `대지 ${Math.round(o.siteAreaSqm).toLocaleString()}㎡${o.siteAreaFromRegistry === false ? ' (지적도 도형 계산값)' : ''}`,
    o.maxBcr != null ? `조례 건폐율 ${o.maxBcr}%` : null,
    o.maxFar != null ? `조례 용적률 ${o.maxFar}%` : null,
  ].filter(Boolean).join('  ·  ');
  ctx.fillText(`${o.address}   ${lim}`, M, M + 48 * u);
  ctx.fillRect(M, M + 60 * u, W - 2 * M, 1.5 * u);

  // 대지 주변 60m 안 건물 (회색 매스)
  const site = o.sitePolygon.map((p) => ({ x: (p.x + o.siteOffset.x) / ppm, y: (p.y + o.siteOffset.y) / ppm }));
  const sc = site.reduce((a, p) => ({ x: a.x + p.x / site.length, y: a.y + p.y / site.length }), { x: 0, y: 0 });
  const CTX_R = 50;
  const neighbors = o.gis.buildings
    .filter((b) => b.points && b.points.length >= 3 && Math.hypot(b.x / ppm - sc.x, b.y / ppm - sc.y) < CTX_R)
    .map((b) => ({
      pts: b.points!.map((q) => ({ x: (b.x + q.x) / ppm - sc.x, y: (b.y + q.y) / ppm - sc.y })),
      h: Math.max(3, b.heightMeters || b.floors * 3.3 || 3),
    }));
  const siteLocal = site.map((p) => ({ x: p.x - sc.x, y: p.y - sc.y }));

  const n = Math.max(1, o.alts.length);
  const colGap = 24 * u;
  const colW = (W - 2 * M - colGap * (n - 1)) / n;
  const top = M + 80 * u;
  const drawH = 330 * u;

  // 같은 축척으로: 가장 큰 범위를 기준으로
  // 축척은 대안 매스 기준 (아주 높은 주변 건물 때문에 매스가 작아지지 않게 — 넘치는 건 잘림)
  const maxH = Math.max(20, ...o.alts.flatMap((a) => a.parts.map((p) => p.zTopM)) ) * 1.25;
  const span = CTX_R * 2 * COS; // 수평 범위 (m)
  const scale = Math.min(colW * 0.92 / span, drawH / (CTX_R * 2 * SIN + maxH * 1.05));

  o.alts.forEach((alt, i) => {
    const x0 = M + i * (colW + colGap);
    const cx = x0 + colW / 2;
    const cy = top + drawH - CTX_R * SIN * scale - 12 * u;
    const proj = (p: P3) => ({ x: cx + (p.x - p.y) * COS * scale, y: cy + (p.x + p.y) * SIN * scale - p.z * scale });

    ctx.save();
    ctx.beginPath();
    ctx.rect(x0, top, colW, drawH);
    ctx.clip();

    // 바닥 원 (주변 범위)
    ctx.strokeStyle = '#d4d4d4';
    ctx.lineWidth = 1.2 * u;
    ctx.beginPath();
    for (let a = 0; a <= 64; a++) {
      const t = (a / 64) * Math.PI * 2;
      const q = proj({ x: Math.cos(t) * CTX_R, y: Math.sin(t) * CTX_R, z: 0 });
      if (a === 0) ctx.moveTo(q.x, q.y);
      else ctx.lineTo(q.x, q.y);
    }
    ctx.stroke();

    // 대지 경계
    ctx.fillStyle = 'rgba(239,68,68,0.14)';
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 2 * u;
    ctx.setLineDash([6 * u, 4 * u]);
    ctx.beginPath();
    siteLocal.forEach((p, k) => {
      const q = proj({ ...p, z: 0 });
      if (k === 0) ctx.moveTo(q.x, q.y);
      else ctx.lineTo(q.x, q.y);
    });
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);

    // 프리즘들 (주변 건물 + 대안 매스) — 깊이 순으로 그림
    type Prism = { pts: GisPoint[]; z0: number; z1: number; mass: boolean };
    const prisms: Prism[] = neighbors.map((b) => ({ pts: b.pts, z0: 0, z1: b.h, mass: false }));
    alt.parts.forEach((p) => {
      prisms.push({
        pts: p.points.map((q) => ({ x: (q.x + o.siteOffset.x) / ppm - sc.x, y: (q.y + o.siteOffset.y) / ppm - sc.y })),
        z0: p.zBaseM,
        z1: p.zTopM,
        mass: true,
      });
    });
    const depth = (pr: Prism) => {
      const c = pr.pts.reduce((a, p) => a + p.x + p.y, 0) / pr.pts.length;
      return c + pr.z0 * 0.01;
    };
    // 그리는 순서: 대지보다 뒤쪽 건물(실선) → 대안 매스 → 앞쪽 건물(투명 외곽선만, 매스를 가리지 않게)
    const siteDepth = Math.max(...siteLocal.map((p) => p.x + p.y));
    const back = prisms.filter((pr) => !pr.mass && depth(pr) <= siteDepth).sort((a, b) => depth(a) - depth(b));
    const massP = prisms.filter((pr) => pr.mass).sort((a, b) => depth(a) - depth(b));
    const front = prisms.filter((pr) => !pr.mass && depth(pr) > siteDepth).sort((a, b) => depth(a) - depth(b));

    const ghost = (pr: Prism) => {
      ctx.strokeStyle = 'rgba(120,113,108,0.55)';
      ctx.lineWidth = 0.7 * u;
      ctx.setLineDash([3 * u, 2.5 * u]);
      const ring = (z: number) => {
        ctx.beginPath();
        pr.pts.forEach((p, k) => {
          const q = proj({ ...p, z });
          if (k === 0) ctx.moveTo(q.x, q.y);
          else ctx.lineTo(q.x, q.y);
        });
        ctx.closePath();
        ctx.stroke();
      };
      ring(pr.z0);
      ring(pr.z1);
      ctx.beginPath();
      pr.pts.forEach((p) => {
        const a = proj({ ...p, z: pr.z0 }), b = proj({ ...p, z: pr.z1 });
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
      });
      ctx.stroke();
      ctx.setLineDash([]);
    };

    [...back, ...massP].forEach((pr) => {
      const faces: { d: number; q: { x: number; y: number }[]; shade: number }[] = [];
      for (let k = 0; k < pr.pts.length; k++) {
        const a = pr.pts[k], b = pr.pts[(k + 1) % pr.pts.length];
        // 보는 쪽(남동 → +x,+y)을 향한 면만
        const nx = b.y - a.y, ny = -(b.x - a.x);
        const area = pr.pts.reduce((s, p, j) => {
          const q = pr.pts[(j + 1) % pr.pts.length];
          return s + p.x * q.y - q.x * p.y;
        }, 0);
        const sgn = area > 0 ? 1 : -1;
        const facing = (nx + ny) * sgn;
        if (facing <= 0) continue;
        faces.push({
          d: a.x + a.y + b.x + b.y,
          q: [proj({ ...a, z: pr.z0 }), proj({ ...b, z: pr.z0 }), proj({ ...b, z: pr.z1 }), proj({ ...a, z: pr.z1 })],
          shade: (nx * sgn) / (Math.hypot(nx, ny) || 1) > 0 ? 0 : 1,
        });
      }
      faces.sort((a, b) => a.d - b.d);
      faces.forEach((f) => {
        ctx.fillStyle = pr.mass ? (f.shade ? '#262626' : '#404040') : f.shade ? '#e7e5e4' : '#f5f5f4';
        ctx.strokeStyle = pr.mass ? '#0a0a0a' : '#a8a29e';
        ctx.lineWidth = (pr.mass ? 1.4 : 0.8) * u;
        ctx.beginPath();
        f.q.forEach((q, k) => (k === 0 ? ctx.moveTo(q.x, q.y) : ctx.lineTo(q.x, q.y)));
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      });
      ctx.fillStyle = pr.mass ? '#ef4444' : '#ffffff';
      ctx.strokeStyle = pr.mass ? '#7f1d1d' : '#a8a29e';
      ctx.lineWidth = (pr.mass ? 1.4 : 0.8) * u;
      ctx.beginPath();
      pr.pts.forEach((p, k) => {
        const q = proj({ ...p, z: pr.z1 });
        if (k === 0) ctx.moveTo(q.x, q.y);
        else ctx.lineTo(q.x, q.y);
      });
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    });
    front.forEach(ghost);
    ctx.restore();

    // 방위 (북쪽 = 화면 오른쪽 위)
    const nb = proj({ x: 0, y: -CTX_R * 0.95, z: 0 });
    ctx.fillStyle = '#0a0a0a';
    ctx.font = `800 ${12 * u}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText('N', nb.x, nb.y - 6 * u);
    ctx.textAlign = 'left';

    // 제목
    const ty = top + drawH + 30 * u;
    ctx.fillStyle = i === o.activeIndex ? '#ef4444' : '#0a0a0a';
    ctx.font = `900 ${18 * u}px ${FONT}`;
    ctx.fillText(alt.title, x0, ty);
    ctx.fillStyle = '#525252';
    ctx.font = `600 ${11 * u}px ${FONT}`;
    ctx.fillText(`${alt.typologyLabel} · 지상 ${alt.floors}층 · 높이 ${alt.heightMeters}m`, x0, ty + 20 * u);

    // 숫자 표
    const rows: [string, string, boolean?][] = [
      ['건축면적', `${Math.round(alt.footprintSqm).toLocaleString()}㎡`],
      ['지상 연면적', `${Math.round(alt.aboveGfaSqm).toLocaleString()}㎡`],
      ['건폐율', `${alt.bcrPercent}%${o.maxBcr != null ? ` / ${o.maxBcr}%` : ''}`, o.maxBcr != null && alt.bcrPercent > o.maxBcr],
      ['용적률', `${alt.farPercent}%${o.maxFar != null ? ` / ${o.maxFar}%` : ''}`, o.maxFar != null && alt.farPercent > o.maxFar],
      ['동지 일조 영향 (주변)', alt.infringedCount > 0 ? `${alt.infringedCount}동${alt.maxLossMinutes ? ` · 최대 ${Math.round(alt.maxLossMinutes)}분 감소` : ''}` : '없음', alt.infringedCount > 0],
    ];
    let ry = ty + 48 * u;
    ctx.lineWidth = u;
    rows.forEach(([k, v, warn]) => {
      ctx.strokeStyle = '#e5e5e5';
      ctx.beginPath();
      ctx.moveTo(x0, ry + 8 * u);
      ctx.lineTo(x0 + colW, ry + 8 * u);
      ctx.stroke();
      ctx.fillStyle = '#737373';
      ctx.font = `600 ${12 * u}px ${FONT}`;
      ctx.fillText(k, x0, ry);
      ctx.fillStyle = warn ? '#dc2626' : '#0a0a0a';
      ctx.font = `800 ${13 * u}px ${FONT}`;
      ctx.textAlign = 'right';
      ctx.fillText(v, x0 + colW, ry);
      ctx.textAlign = 'left';
      ry += 24 * u;
    });
    ctx.fillStyle = alt.isCodeOk ? '#047857' : '#dc2626';
    ctx.font = `900 ${13 * u}px ${FONT}`;
    ctx.fillText(alt.isCodeOk ? '● 조례 건폐율·용적률 이내' : '● 조례 건폐율·용적률 초과', x0, ry + 6 * u);
  });

  // 바닥글
  ctx.fillStyle = '#737373';
  ctx.font = `500 ${9 * u}px ${FONT}`;
  ctx.fillText(
    '주변 건물: 반경 50m (대지 앞쪽 건물은 점선 외곽만) · 높이 원자료 없는 건물은 층수×3.3m로 표현 · 일조 영향: 동지 08~16시 실제 태양 위치로 주변 건물 일조 시간 감소를 계산 · 조례 한도는 참고값(지구단위계획 등은 토지이음에서 확인) · LCB SITE',
    M,
    H - M * 0.6
  );
}
