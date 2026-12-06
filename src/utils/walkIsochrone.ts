/**
 * 도보 등시선 (Walkshed) — 직선 원이 아니라 실제 도로망을 따라 걸어서 닿는 거리.
 *
 * - 도로 중심선(gis.roads)을 그래프로 만들고, 대상 필지 경계에서 출발하는 다중 출발 다익스트라로
 *   각 지점까지의 보행 거리를 구한다.
 * - 보행 속도는 4.8km/h(분당 80m). 횡단보도·신호 대기·계단·경사는 반영하지 않는다.
 * - 화면(도판) 범위 안에 받아 온 도로만 계산하므로, 범위 밖으로 돌아가는 길은 빠질 수 있다.
 */
import type { GisPoint, RealSiteGisDataset } from './realGisFetcher';
import { isPointInPolygon } from './realGisFetcher';

export const WALK_SPEED_M_PER_MIN = 80;

export interface WalkEdge {
  a: GisPoint; // 도판 px 좌표
  b: GisPoint;
  da: number; // 대지 경계에서 a까지 보행 거리 (m), 닿지 않으면 Infinity
  db: number;
}

export interface WalkshedResult {
  ok: boolean;
  edges: WalkEdge[];
  bandsMin: number[];
  speedMPerMin: number;
  /** 대지에서 가장 가까운 도로까지의 직선 거리 (m) */
  accessGapM: number;
  /** 각 정류장·역까지의 보행 거리(m) — gis.transits와 같은 순서, 닿지 않으면 Infinity */
  transitWalkM: number[];
  /** 권역별로 닿는 도로 길이 (m) */
  reachLengthM: number[];
}

/** 도판 반경에 맞춘 권역 (분) — 250m 도판에 15분권을 그리면 전부 화면 밖이라 반경에 맞춘다 */
export function walkBandsForRadius(radiusMeters: number): number[] {
  if (radiusMeters < 400) return [1, 2, 3];
  if (radiusMeters < 800) return [2, 4, 6];
  return [5, 10, 15];
}

export const WALK_BAND_COLORS = ['#b91c1c', '#f97316', '#facc15'];

export function walkshedLegendLabels(radiusMeters: number, bandsMin?: number[]): string[] {
  return (bandsMin || walkBandsForRadius(radiusMeters)).map(
    (m) => `도보 ${m}분 (${m * WALK_SPEED_M_PER_MIN}m)`
  );
}

const cache = new WeakMap<RealSiteGisDataset, WalkshedResult>();

function segDist(p: GisPoint, a: GisPoint, b: GisPoint): { d: number; t: number; q: GisPoint } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const L2 = dx * dx + dy * dy || 1e-9;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2));
  const q = { x: a.x + dx * t, y: a.y + dy * t };
  return { d: Math.hypot(p.x - q.x, p.y - q.y), t, q };
}

class MinHeap {
  private k: number[] = [];
  private v: number[] = [];
  get size() {
    return this.k.length;
  }
  push(key: number, val: number) {
    const k = this.k, v = this.v;
    k.push(key);
    v.push(val);
    let i = k.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= k[i]) break;
      [k[p], k[i]] = [k[i], k[p]];
      [v[p], v[i]] = [v[i], v[p]];
      i = p;
    }
  }
  pop(): [number, number] {
    const k = this.k, v = this.v;
    const top: [number, number] = [k[0], v[0]];
    const lk = k.pop()!, lv = v.pop()!;
    if (k.length) {
      k[0] = lk;
      v[0] = lv;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < k.length && k[l] < k[m]) m = l;
        if (r < k.length && k[r] < k[m]) m = r;
        if (m === i) break;
        [k[m], k[i]] = [k[i], k[m]];
        [v[m], v[i]] = [v[i], v[m]];
        i = m;
      }
    }
    return top;
  }
}

export function computeWalkshed(gis: RealSiteGisDataset): WalkshedResult {
  const hit = cache.get(gis);
  if (hit) return hit;

  const ppm = gis.pxPerMeter || 1;
  // 실제로 그려지는 축척(도판 반지름 340px)에 맞춘 권역
  const bandsMin = walkBandsForRadius(340 / ppm);
  const empty: WalkshedResult = {
    ok: false,
    edges: [],
    bandsMin,
    speedMPerMin: WALK_SPEED_M_PER_MIN,
    accessGapM: Infinity,
    transitWalkM: gis.transits.map(() => Infinity),
    reachLengthM: bandsMin.map(() => 0),
  };

  const site = (gis.targetParcelPolygon || []).map((p) => ({
    x: p.x + gis.targetParcelOffset.x,
    y: p.y + gis.targetParcelOffset.y,
  }));
  if (!gis.isRealGisData || site.length < 3 || gis.roads.length === 0) {
    cache.set(gis, empty);
    return empty;
  }

  // ── 1. 노드 (0.5m 격자로 같은 점을 하나로) ──
  const snap = 0.5 * ppm;
  const nodeIndex = new Map<string, number>();
  const nodes: GisPoint[] = [];
  const nodeId = (p: GisPoint) => {
    const key = `${Math.round(p.x / snap)}_${Math.round(p.y / snap)}`;
    let id = nodeIndex.get(key);
    if (id === undefined) {
      id = nodes.length;
      nodes.push({ x: p.x, y: p.y });
      nodeIndex.set(key, id);
    }
    return id;
  };

  // ── 2. 도로 선분 (8m 이하로 잘게 나눠 출발점·색 구간이 매끄럽게) ──
  const segs: [number, number][] = [];
  const roadOf: number[] = [];
  const endpoints: { node: number; road: number }[] = [];
  const maxSegPx = 8 * ppm;
  gis.roads.forEach((road, ri) => {
    if (road.isClosedPolygon || road.points.length < 2) return;
    let prev = nodeId(road.points[0]);
    endpoints.push({ node: prev, road: ri });
    for (let i = 1; i < road.points.length; i++) {
      const a = road.points[i - 1], b = road.points[i];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      const n = Math.max(1, Math.ceil(len / maxSegPx));
      for (let s = 1; s <= n; s++) {
        const cur = nodeId({ x: a.x + ((b.x - a.x) * s) / n, y: a.y + ((b.y - a.y) * s) / n });
        if (cur !== prev) {
          segs.push([prev, cur]);
          roadOf.push(ri);
        }
        prev = cur;
      }
    }
    endpoints.push({ node: prev, road: ri });
  });
  if (segs.length === 0) {
    cache.set(gis, empty);
    return empty;
  }

  // ── 3. 인접 리스트 + T자 교차 연결 (선 끝이 다른 도로 옆 5m 안이면 이어 줌) ──
  const adj: { to: number; w: number }[][] = [];
  const link = (i: number, j: number) => {
    if (i === j) return;
    const w = Math.hypot(nodes[i].x - nodes[j].x, nodes[i].y - nodes[j].y) / ppm;
    (adj[i] ||= []).push({ to: j, w });
    (adj[j] ||= []).push({ to: i, w });
  };
  segs.forEach(([i, j]) => link(i, j));

  const joinPx = 5 * ppm;
  endpoints.forEach(({ node, road }) => {
    if ((adj[node]?.length || 0) > 1) return; // 이미 다른 선과 만나는 점
    const p = nodes[node];
    let best = -1, bestD = joinPx, bestQ: GisPoint | null = null, bestT = 0;
    for (let s = 0; s < segs.length; s++) {
      if (roadOf[s] === road) continue;
      const a = nodes[segs[s][0]], b = nodes[segs[s][1]];
      if (Math.abs(a.x - p.x) > joinPx + maxSegPx || Math.abs(a.y - p.y) > joinPx + maxSegPx) continue;
      const r = segDist(p, a, b);
      if (r.d < bestD) {
        bestD = r.d;
        best = s;
        bestQ = r.q;
        bestT = r.t;
      }
    }
    if (best < 0 || !bestQ) return;
    const [sa, sb] = segs[best];
    if (bestT < 0.02) link(node, sa);
    else if (bestT > 0.98) link(node, sb);
    else {
      const q = nodeId(bestQ);
      link(q, sa);
      link(q, sb);
      link(node, q);
    }
  });

  // ── 4. 출발점: 대지 경계에서 30m 안의 도로 지점 (경계까지 직선 거리를 출발 비용으로) ──
  const distToSite = (p: GisPoint) => {
    if (isPointInPolygon(p, site)) return 0;
    let d = Infinity;
    for (let i = 0; i < site.length; i++) d = Math.min(d, segDist(p, site[i], site[(i + 1) % site.length]).d);
    return d / ppm;
  };
  const dist = new Float64Array(nodes.length).fill(Infinity);
  const heap = new MinHeap();
  let accessGapM = Infinity;
  const siteGap = nodes.map((p) => distToSite(p));
  siteGap.forEach((g) => (accessGapM = Math.min(accessGapM, g)));
  const START_M = Math.max(30, Math.min(80, accessGapM + 10));
  siteGap.forEach((g, i) => {
    if (g <= START_M && adj[i]) {
      dist[i] = g;
      heap.push(g, i);
    }
  });
  if (heap.size === 0) {
    cache.set(gis, { ...empty, accessGapM });
    return { ...empty, accessGapM };
  }

  // ── 5. 다익스트라 ──
  while (heap.size) {
    const [d, u] = heap.pop();
    if (d > dist[u]) continue;
    for (const { to, w } of adj[u] || []) {
      const nd = d + w;
      if (nd < dist[to]) {
        dist[to] = nd;
        heap.push(nd, to);
      }
    }
  }

  const edges: WalkEdge[] = segs.map(([i, j]) => ({ a: nodes[i], b: nodes[j], da: dist[i], db: dist[j] }));

  const reachLengthM = bandsMin.map((m) => {
    const lim = m * WALK_SPEED_M_PER_MIN;
    let L = 0;
    edges.forEach((e) => {
      const len = Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y) / ppm;
      if (Math.max(e.da, e.db) <= lim) L += len;
    });
    return Math.round(L);
  });

  // ── 6. 정류장·역: 40m 안의 가장 가까운 도로 지점 + 그 사이 직선 ──
  const transitWalkM = gis.transits.map((tr) => {
    let best = Infinity;
    for (let i = 0; i < nodes.length; i++) {
      if (!Number.isFinite(dist[i])) continue;
      const g = Math.hypot(nodes[i].x - tr.x, nodes[i].y - tr.y) / ppm;
      if (g <= 40) best = Math.min(best, dist[i] + g);
    }
    return best;
  });

  const res: WalkshedResult = {
    ok: true,
    edges,
    bandsMin,
    speedMPerMin: WALK_SPEED_M_PER_MIN,
    accessGapM,
    transitWalkM,
    reachLengthM,
  };
  cache.set(gis, res);
  return res;
}

/** 선분을 권역 경계에서 잘라 [시작, 끝, 권역 index] 조각으로 — 선 색이 권역 경계에서 정확히 바뀌게 */
export function splitEdgeByBands(
  e: WalkEdge,
  limitsM: number[]
): { p: GisPoint; q: GisPoint; band: number }[] {
  if (!Number.isFinite(e.da) && !Number.isFinite(e.db)) return [];
  // 한쪽 끝만 닿는 선분(드묾)은 닿는 쪽 거리로 통일
  const da = Number.isFinite(e.da) ? e.da : e.db;
  const db = Number.isFinite(e.db) ? e.db : e.da;
  const ts = [0, 1];
  limitsM.forEach((L) => {
    if ((da - L) * (db - L) < 0) ts.push((L - da) / (db - da));
  });
  ts.sort((x, y) => x - y);
  const out: { p: GisPoint; q: GisPoint; band: number }[] = [];
  for (let k = 0; k < ts.length - 1; k++) {
    const t0 = ts[k], t1 = ts[k + 1];
    if (t1 - t0 < 1e-6) continue;
    const mid = da + (db - da) * ((t0 + t1) / 2);
    const band = limitsM.findIndex((L) => mid <= L);
    if (band < 0) continue;
    out.push({
      p: { x: e.a.x + (e.b.x - e.a.x) * t0, y: e.a.y + (e.b.y - e.a.y) * t0 },
      q: { x: e.a.x + (e.b.x - e.a.x) * t1, y: e.a.y + (e.b.y - e.a.y) * t1 },
      band,
    });
  }
  return out;
}
