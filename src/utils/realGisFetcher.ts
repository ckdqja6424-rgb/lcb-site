import { fromLonLat, toLonLat } from 'ol/proj';
import {
  fetchVWorldJson,
  fetchVWorldNedWfsJsonp,
  latToTileY,
  lonToTileX,
  parseMvtPbf,
} from './vworldApi';

/**
 * Real-World Korean GIS & Official Government Registry Fetcher
 * 1) 국토교통부 GIS건물통합정보 (VWorld NED WFS dt_d198 + LT_C_SPBD):
 *    - 건물 용도(주용도/세부용도), 지상/지하 층수, 실제 높이(m), 준공연도(사용승인일),
 *      건축면적(㎡), 연면적(㎡), 대지면적(㎡), 건폐율(%), 용적률(%), 건축구조, PNU
 * 2) 국토교통부 연속지적도·토지특성·개별공시지가 (VWorld NED WFS dt_d194 + LP_PA_CBND_BUBUN):
 *    - 지번, 법정 28개 지목, 공부상 필지면적(㎡), 용도지역, 개별공시지가(원/㎡),
 *      토지이용상황, 지형고저(평지/완경사), 지형형상(정방형/사다리형), 도로접면(중로각지/소로한면)
 * 3) 국토교통부 도시계획정보서비스 (LT_C_UQ111):
 *    - 법정 용도지역 폴리곤 (일반상업, 준주거, 제1/2/3종일반주거, 준공업, 자연녹지 등)
 * 4) 국토지리정보원 전국 실폭도로(도로경계) & 도로중심선 (krdem/road/kr PBF + LT_L_SPRD):
 *    - 실폭도로 면 폴리곤(roadface) + 도로중심선(roadcl) + 도로명/폭원 위계
 * 5) 국토지리정보원 고정밀 수치지형도 DEM (krdem/15/{x}/{y}.png Terrarium):
 *    - 10m 격자 실제 표고(m), 경사도(°), 등고선, 대지 단면도(Section A-A')
 * 6) 상권 업종(11종) · 도시시설(9종) · 대중교통 노드 (VWorld Place Search + Overpass)
 */

export interface GisPoint {
  x: number; // pixel offset from canvas center (560, 384), range [-560..+560]
  y: number; // pixel offset from canvas center (560, 384), range [-384..+384]
}

export interface RealGisBuilding {
  id: string;
  x: number; // bounding-box center X offset from canvas center
  y: number; // bounding-box center Y offset from canvas center
  w: number;
  h: number;
  angle: number;
  points?: GisPoint[]; // local polygon vertices relative to (x, y) bbox center
  useIdx: number; // 0: 주거, 1: 상업/근생, 2: 업무/산업, 3: 공공/문화, 4: 기타
  useCategory:
    | 'residential'
    | 'mixed'
    | 'commercial'
    | 'office'
    | 'industrial'
    | 'public'
    | 'etc';
  useName: string; // e.g. '단독주택', '공동주택', '제1종근린생활시설', '업무시설'
  detailUseName?: string;
  floors: number; // 지상 층수 (floorsEstimated면 형상용 추정치)
  /** 층수 원자료가 없어 형상 표현용으로 추정한 값이면 true — 통계·높이 도판에서는 '미상' 처리 */
  floorsEstimated?: boolean;
  undergroundFloors: number; // 지하 층수
  heightMeters: number; // 실제 건물 높이 (m)
  /** 높이·층수 원자료가 모두 없어 형상용으로 추정한 높이면 true */
  heightEstimated?: boolean;
  year: number; // 준공연도 (0 = 미상)
  useConfirmDate?: string; // 사용승인일 (YYYY-MM-DD)
  footprintAreaSqm: number; // 건축면적 (㎡)
  totalFloorAreaSqm: number; // 연면적 (㎡)
  plotAreaSqm: number; // 대지면적 (㎡)
  bcrPercent: number; // 건폐율 (%)
  farPercent: number; // 용적률 (%)
  dwellingUnits: number; // 세대수/호수
  structureName: string; // 구조 (e.g. '철근콘크리트구조', '조적구조', '일반철골구조')
  pnu?: string;
  name?: string;
}

export interface RealGisRoad {
  id: string;
  points: GisPoint[];
  isClosedPolygon?: boolean;
  tier: 'arterial' | 'collector' | 'local' | 'alley';
  widthPx: number;
  widthMeters?: number;
  name?: string;
}

export interface RealGisRoadPolygon {
  id: string;
  x: number;
  y: number;
  points: GisPoint[]; // local vertices relative to (x, y) bbox center
  kind: 'road' | 'bridge';
}

export interface RealGisParcel {
  id: string;
  pnu?: string;
  x: number;
  y: number;
  points: GisPoint[];
  jibun: string;
  jimok: string; // '대', '전', '답', '임', '공' 등
  jimokName: string; // '대', '도로', '전', '답', '임야', '공원', '학교용지' 등
  areaSqm: number;
  /** true = 토지특성(대장) 면적, false = 지적 도형에서 계산한 면적 */
  areaFromRegistry?: boolean;
  zoningName?: string;
  zoningCategory?: RealGisZoningPolygon['category'];
  officialPricePerSqm?: number; // 개별공시지가 (원/㎡)
  gosiYear?: string; // 공시지가 기준연도 (예: '2026', '2025')
  landUseSituation?: string; // 토지이용상황 (예: '상업용', '단독', '주상용')
  topographyHeight?: string; // 지형고저 (예: '평지', '완경사')
  topographyForm?: string; // 지형형상 (예: '사다리형', '정방형', '부정형')
  roadSide?: string; // 도로접면 (예: '소로한면', '중로각지', '광대한면')
}

export interface RealGisGreen {
  id: string;
  x: number;
  y: number;
  points: GisPoint[];
  kind: 'park' | 'forest' | 'water' | 'grass' | 'farmland';
  name?: string;
}

export interface RealGisTransit {
  id: string;
  x: number;
  y: number;
  kind: 'subway' | 'bus';
  name: string;
  distMeters: number;
  walkMinutes: number;
  categoryLabel?: string;
}

export interface RealGisPoiNode {
  id: string;
  x: number;
  y: number;
  name: string;
  group: 'biz' | 'facility' | 'infra';
  category:
    | 'food'
    | 'cafe'
    | 'retail'
    | 'life'
    | 'medical'
    | 'edu'
    | 'finance'
    | 'office'
    | 'lodging'
    | 'leisure'
    | 'auto'
    | 'transit'
    | 'culture'
    | 'worship'
    | 'public'
    | 'infra_power'
    | 'infra_comm';
  categoryLabelKo: string;
  distMeters: number;
}

export interface RealGisZoningPolygon {
  id: string;
  x: number; // bounding-box center X offset from canvas center
  y: number; // bounding-box center Y offset from canvas center
  labelX: number; // visual centroid X offset for label placement
  labelY: number; // visual centroid Y offset for label placement
  points: GisPoint[]; // local vertices relative to (x, y) bbox center, clipped to analysis circle
  rawPoints: GisPoint[]; // canvas-centered vertices for point-in-polygon lookup
  uname: string; // e.g., '일반상업지역', '제2종일반주거지역', '준주거지역', '자연녹지지역'
  category:
    | 'commercial'
    | 'semi-residential'
    | 'residential'
    | 'industrial'
    | 'green';
  fillColor: string;
  strokeColor: string;
}

export interface ElevationGridCell {
  gx: number; // grid column [0..cols-1]
  gy: number; // grid row [0..rows-1]
  x: number; // canvas offset X [-340..+340]
  y: number; // canvas offset Y [-340..+340]
  elevMeters: number; // 표고 (m)
  slopeDeg: number; // 경사도 (°)
  aspectDeg: number; // 경사향 (0=N, 90=E, 180=S, 270=W)
}

export interface RealSiteElevationData {
  cols: number;
  rows: number;
  cells: ElevationGridCell[];
  minElevM: number;
  maxElevM: number;
  avgElevM: number;
  elevDiffM: number;
  avgSlopeDeg: number;
  maxSlopeDeg: number;
  isRealNgiiDem: boolean;
}

export interface RealSiteGisDataset {
  lat: number;
  lng: number;
  bbox: [number, number, number, number]; // [westLng, southLat, eastLng, northLat]
  radiusMeters: number;
  pxPerMeter: number;
  isRealGisData: boolean;
  targetParcelPolygon: GisPoint[];
  targetParcelOffset: GisPoint;
  targetSiteAreaSqm: number;
  /** 대지면적 출처: true = 토지대장(토지특성) 면적, false = 지적 도형 계산값 */
  targetAreaFromRegistry?: boolean;
  targetSubParcels?: RealGisParcel[];
  targetJibun?: string;
  targetPnu?: string;
  targetJimokName?: string;
  targetZoningName?: string;
  targetOfficialPricePerSqm?: number;
  targetGosiYear?: string;
  targetLandUseSituation?: string;
  targetTopographyHeight?: string;
  targetTopographyForm?: string;
  targetRoadSide?: string;
  buildings: RealGisBuilding[];
  roads: RealGisRoad[];
  roadPolygons: RealGisRoadPolygon[]; // 국토지리정보원 실폭도로 폴리곤
  parcels: RealGisParcel[];
  greens: RealGisGreen[];
  transits: RealGisTransit[];
  poiNodes: RealGisPoiNode[]; // 업종 · 시설 · 인프라 노드
  zoningPolygons: RealGisZoningPolygon[];
  elevation: RealSiteElevationData; // 국토지리정보원 DEM 표고·경사도 격자
  primaryRoadName?: string;
  nearestTransitName?: string;
  nearestTransitDistM?: number;
  /** 받지 못한 자료 구역 — 비어 있으면 모두 받음 */
  loadIssues?: GisLoadIssue[];
}

const USE_NAMES = [
  '주거시설 (공동/단독)',
  '근린생활/상업시설',
  '업무/지식산업',
  '문화/공공시설',
  '미상/기타',
];

const JIMOK_MAP: Record<string, string> = {
  전: '전 (밭)',
  답: '답 (논)',
  과: '과수원',
  목: '목장용지',
  임: '임야',
  광: '광천지',
  염: '염전',
  대: '대 (대지)',
  장: '공장용지',
  학: '학교용지',
  차: '주차장',
  주: '주유소용지',
  창: '창고용지',
  도: '도로',
  철: '철도용지',
  제: '제방',
  천: '하천',
  구: '구거',
  유: '유지',
  양: '양어장',
  수: '수도용지',
  공: '공원',
  체: '체육용지',
  원: '유원지',
  종: '종교용지',
  사: '사적지',
  묘: '묘지',
  잡: '잡종지',
};

const CANVAS_W = 1120;
const CANVAS_H = 768;
const PLATE_CLIP_RADIUS = 338;

const gisCache = new Map<string, RealSiteGisDataset>();
const inFlightRequests = new Map<string, Promise<RealSiteGisDataset>>();
const activeBboxByCoord = new Map<string, [number, number, number, number]>();
const customParcelsByCoord = new Map<string, RealGisParcel[]>();
const customParcelListeners = new Set<() => void>();

function coordKey(lat: number, lng: number): string {
  return `${lat.toFixed(4)}_${lng.toFixed(4)}`;
}

/**
 * Compute outer boundary hull of 1 or more merged cadastral parcels (`다중 필지 합필`).
 * - For 1 parcel: returns its exact cadastral polygon.
 * - For 2+ parcels: traces non-shared outer boundary edges when parcels touch,
 *   or computes a clean Monotone Chain boundary hull around all vertices (never a crude axis box!).
 */
export function mergeParcelsIntoTargetSite(parcels: RealGisParcel[]): {
  polygon: GisPoint[];
  offset: GisPoint;
  areaSqm: number;
  jibunLabel: string;
  avgPrice: number;
  zoningName?: string;
  jimokName?: string;
  roadSide?: string;
  topographyHeight?: string;
  topographyForm?: string;
  parcelCount: number;
} | null {
  if (!parcels || parcels.length === 0) return null;

  if (parcels.length === 1) {
    const p = parcels[0];
    return {
      polygon: p.points,
      offset: { x: p.x, y: p.y },
      areaSqm: Math.round(p.areaSqm || 0),
      jibunLabel: p.jibun || '대상지',
      avgPrice: p.officialPricePerSqm || 0,
      zoningName: p.zoningName,
      jimokName: p.jimokName,
      roadSide: p.roadSide,
      topographyHeight: p.topographyHeight,
      topographyForm: p.topographyForm,
      parcelCount: 1,
    };
  }

  let totalArea = 0;
  let weightedPriceSum = 0;
  let pricedAreaSum = 0;
  const worldPts: GisPoint[] = [];

  // Directed edge cancellation for adjacent parcels (snapped to 1.5px grid)
  const snap = (v: number) => Math.round(v / 1.5) * 1.5;
  const ptKey = (p: GisPoint) => `${snap(p.x).toFixed(1)},${snap(p.y).toFixed(1)}`;
  const edgeMap = new Map<string, { a: GisPoint; b: GisPoint }>();

  parcels.forEach((p) => {
    const aSqm = p.areaSqm || 0; // 면적 미상 필지는 합계에 넣지 않음
    totalArea += aSqm;
    if (p.officialPricePerSqm && p.officialPricePerSqm > 0) {
      weightedPriceSum += p.officialPricePerSqm * aSqm;
      pricedAreaSum += aSqm;
    }
    const wRing = p.points.map((pt) => ({
      x: +(p.x + pt.x).toFixed(1),
      y: +(p.y + pt.y).toFixed(1),
    }));
    // Ensure consistent clockwise winding in screen coords before edge cancellation
    let signedArea = 0;
    for (let i = 0; i < wRing.length; i++) {
      const q = wRing[(i + 1) % wRing.length];
      signedArea += wRing[i].x * q.y - q.x * wRing[i].y;
    }
    const oriented = signedArea < 0 ? [...wRing].reverse() : wRing;
    oriented.forEach((pt, i) => {
      worldPts.push(pt);
      const next = oriented[(i + 1) % oriented.length];
      const ka = ptKey(pt);
      const kb = ptKey(next);
      if (ka === kb) return;
      const revKey = `${kb}->${ka}`;
      if (edgeMap.has(revKey)) {
        edgeMap.delete(revKey); // Shared internal boundary between adjacent parcels cancels out!
      } else {
        edgeMap.set(`${ka}->${kb}`, { a: pt, b: next });
      }
    });
  });

  if (worldPts.length < 3) return null;

  // Attempt to chain remaining boundary edges into a single outer loop
  let mergedWorldRing: GisPoint[] | null = null;
  if (edgeMap.size >= 3) {
    const adj = new Map<string, { a: GisPoint; b: GisPoint }[]>();
    edgeMap.forEach((edge) => {
      const ka = ptKey(edge.a);
      const list = adj.get(ka) || [];
      list.push(edge);
      adj.set(ka, list);
    });
    // Pick leftmost-topmost vertex to guarantee outer boundary loop
    let startEdge: { a: GisPoint; b: GisPoint } | null = null;
    edgeMap.forEach((e) => {
      if (
        !startEdge ||
        e.a.x < startEdge.a.x - 0.5 ||
        (Math.abs(e.a.x - startEdge.a.x) <= 0.5 && e.a.y < startEdge.a.y)
      ) {
        startEdge = e;
      }
    });
    if (startEdge) {
      const loop: GisPoint[] = [];
      const visited = new Set<string>();
      let cur: { a: GisPoint; b: GisPoint } | undefined = startEdge;
      const startK = ptKey((startEdge as { a: GisPoint; b: GisPoint }).a);
      while (cur && loop.length < 400) {
        const ek = `${ptKey(cur.a)}->${ptKey(cur.b)}`;
        if (visited.has(ek)) break;
        visited.add(ek);
        loop.push(cur.a);
        const nextK = ptKey(cur.b);
        if (nextK === startK && loop.length >= 3) {
          // Check if this single loop covers most of the parcels' bounding span
          mergedWorldRing = loop;
          break;
        }
        const candidates = (adj.get(nextK) || []).filter(
          (c) => !visited.has(`${ptKey(c.a)}->${ptKey(c.b)}`)
        );
        cur = candidates[0];
      }
    }
  }

  // Fallback (or if parcels have tiny Surveying gaps so shared edges didn't touch): Monotone Chain Convex Hull
  const computeConvexHull = (pts: GisPoint[]): GisPoint[] => {
    const sorted = [...pts].sort((a, b) => (a.x !== b.x ? a.x - b.x : a.y - b.y));
    const cross = (o: GisPoint, a: GisPoint, b: GisPoint) =>
      (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
    const lower: GisPoint[] = [];
    for (const p of sorted) {
      while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
        lower.pop();
      }
      lower.push(p);
    }
    const upper: GisPoint[] = [];
    for (let i = sorted.length - 1; i >= 0; i--) {
      const p = sorted[i];
      while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
        upper.pop();
      }
      upper.push(p);
    }
    upper.pop();
    lower.pop();
    return lower.concat(upper);
  };

  const hull = computeConvexHull(worldPts);
  // Verify traced loop covers at least 70% of hull bbox width/height (otherwise parcels weren't snapped together)
  if (mergedWorldRing && mergedWorldRing.length >= 3 && hull.length >= 3) {
    const span = (arr: GisPoint[]) => {
      const xs = arr.map((p) => p.x);
      const ys = arr.map((p) => p.y);
      return Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
    };
    if (span(mergedWorldRing) < span(hull) * 0.78) {
      mergedWorldRing = hull;
    }
  } else {
    mergedWorldRing = hull;
  }

  const finalWorld = mergedWorldRing && mergedWorldRing.length >= 3 ? mergedWorldRing : worldPts;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  finalWorld.forEach((p) => {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  });
  const cx = +((minX + maxX) / 2).toFixed(1);
  const cy = +((minY + maxY) / 2).toFixed(1);
  const localPoly = finalWorld.map((p) => ({
    x: +(p.x - cx).toFixed(1),
    y: +(p.y - cy).toFixed(1),
  }));

  const primary = parcels[0];
  return {
    polygon: localPoly,
    offset: { x: cx, y: cy },
    areaSqm: Math.round(totalArea),
    jibunLabel: `${primary.jibun || '대상지'} 외 ${parcels.length - 1}필지 합필`,
    avgPrice: pricedAreaSum > 0 ? Math.round(weightedPriceSum / pricedAreaSum) : 0,
    zoningName: parcels.find((p) => p.zoningName)?.zoningName,
    jimokName: primary.jimokName,
    roadSide: parcels.find((p) => p.roadSide)?.roadSide,
    topographyHeight: primary.topographyHeight,
    topographyForm: parcels.length > 1 ? '합필 부정형' : primary.topographyForm,
    parcelCount: parcels.length,
  };
}

const targetAddressByCoord = new Map<string, string>();

/** 주소 문자열을 좌표에 묶어 둔다. 대상 필지를 고를 때 주소 지번(본번-부번)과 같은 필지를 먼저 찾는다. */
export function setTargetAddressForCoord(lat: number, lng: number, address?: string): void {
  const key = coordKey(lat, lng);
  if (address && address.trim()) targetAddressByCoord.set(key, address.trim());
  else targetAddressByCoord.delete(key);
}

/** "…동2가 315-71" / "…리 산 12-3" → PNU 끝 9자리(산 구분 1자리 + 본번 4 + 부번 4) */
function pnuSuffixFromAddress(address?: string): string | null {
  const m = String(address || '').match(/(?:^|\s)(산\s*)?(\d{1,4})(?:-(\d{1,4}))?\s*$/);
  if (!m) return null;
  return (m[1] ? '2' : '1') + m[2].padStart(4, '0') + (m[3] || '0').padStart(4, '0');
}

/** 각 사용자 지정 필지가 어느 화면 범위(bbox)의 픽셀 좌표로 만들어졌는지 — 범위를 바꾸면 다시 투영한다 */
const parcelSourceBbox = new WeakMap<RealGisParcel, [number, number, number, number]>();

function sameBbox(a: [number, number, number, number], b: [number, number, number, number]): boolean {
  return a.every((v, i) => Math.abs(v - b[i]) < 1e-9);
}

/** 한 bbox의 캔버스 좌표 → 다른 bbox의 캔버스 좌표 (Web Mercator 기준, 둘 다 1120×768) */
function reprojectCanvasPoint(
  pt: GisPoint,
  from: [number, number, number, number],
  to: [number, number, number, number]
): GisPoint {
  const [fMinX, fMinY] = fromLonLat([from[0], from[1]]);
  const [fMaxX, fMaxY] = fromLonLat([from[2], from[3]]);
  const [tMinX, tMinY] = fromLonLat([to[0], to[1]]);
  const [tMaxX, tMaxY] = fromLonLat([to[2], to[3]]);
  const mx = fMinX + (pt.x / CANVAS_W + 0.5) * (fMaxX - fMinX);
  const my = fMaxY - (pt.y / CANVAS_H + 0.5) * (fMaxY - fMinY);
  return {
    x: +(((mx - tMinX) / Math.max(1e-3, tMaxX - tMinX) - 0.5) * CANVAS_W).toFixed(1),
    y: +(((tMaxY - my) / Math.max(1e-3, tMaxY - tMinY) - 0.5) * CANVAS_H).toFixed(1),
  };
}

function reprojectParcel(
  p: RealGisParcel,
  to: [number, number, number, number]
): RealGisParcel {
  const from = parcelSourceBbox.get(p);
  if (!from || sameBbox(from, to)) return p;
  const center = reprojectCanvasPoint({ x: p.x, y: p.y }, from, to);
  const points = p.points.map((pt) => {
    const w = reprojectCanvasPoint({ x: p.x + pt.x, y: p.y + pt.y }, from, to);
    return { x: +(w.x - center.x).toFixed(1), y: +(w.y - center.y).toFixed(1) };
  });
  return { ...p, x: center.x, y: center.y, points };
}

export function setCustomTargetParcelsForCoord(
  lat: number,
  lng: number,
  parcels: RealGisParcel[],
  sourceBbox?: [number, number, number, number]
): void {
  const key = coordKey(lat, lng);
  const src = sourceBbox || computeDefaultCanvasBbox(lat, lng, 250);
  (parcels || []).forEach((p) => {
    if (!parcelSourceBbox.has(p)) parcelSourceBbox.set(p, src);
  });
  if (!parcels || parcels.length === 0) {
    customParcelsByCoord.delete(key);
  } else {
    customParcelsByCoord.set(key, parcels);
  }
  customParcelListeners.forEach((fn) => fn());
}

export function getCustomTargetParcelsForCoord(
  lat: number,
  lng: number
): RealGisParcel[] {
  return customParcelsByCoord.get(coordKey(lat, lng)) || [];
}

export function subscribeCustomTargetParcels(listener: () => void): () => void {
  customParcelListeners.add(listener);
  return () => {
    customParcelListeners.delete(listener);
  };
}

/**
 * Compute default 1120x768 bounding box [westLng, southLat, eastLng, northLat]
 * Always prefers the user's captured OpenLayers viewport bbox if registered for this site!
 */
export function computeDefaultCanvasBbox(
  lat: number,
  lng: number,
  radiusMeters = 250
): [number, number, number, number] {
  // 예전엔 대지 지정 창의 지도 확대 정도를 그대로 썼다 → "반경 250m"인데 실제로는 94~260m로 들쭉날쭉.
  // 이제 항상 대지 좌표를 가운데 두고 고른 반경만큼만 잡는다.
  const halfHeightMeters = radiusMeters * 1.18;
  const halfWidthMeters = halfHeightMeters * (CANVAS_W / CANVAS_H);

  const metersPerDegLat = 111132.92;
  const metersPerDegLng = Math.max(
    10000,
    111412.84 * Math.cos((lat * Math.PI) / 180)
  );

  const dLat = halfHeightMeters / metersPerDegLat;
  const dLng = halfWidthMeters / metersPerDegLng;

  return [lng - dLng, lat - dLat, lng + dLng, lat + dLat];
}

export function registerCapturedMapBbox(
  lat: number,
  lng: number,
  bbox: [number, number, number, number]
): void {
  activeBboxByCoord.set(coordKey(lat, lng), bbox);
}

/**
 * Convert (nodeLat, nodeLng) into exact pixel offset (dx, dy) from the center (560, 384)
 * of the 1120x768 canvas using Web Mercator (EPSG:3857) so it matches OpenLayers 1:1!
 */
export function latLngToCanvasOffset(
  nodeLat: number,
  nodeLng: number,
  bbox: [number, number, number, number]
): GisPoint {
  const [westLng, southLat, eastLng, northLat] = bbox;
  const [minX, minY] = fromLonLat([westLng, southLat]);
  const [maxX, maxY] = fromLonLat([eastLng, northLat]);
  const [px, py] = fromLonLat([nodeLng, nodeLat]);

  const normX = (px - minX) / Math.max(1e-3, maxX - minX);
  const normY = (maxY - py) / Math.max(1e-3, maxY - minY);

  return {
    x: +((normX - 0.5) * CANVAS_W).toFixed(1),
    y: +((normY - 0.5) * CANVAS_H).toFixed(1),
  };
}

function normalizeGeoJsonCoordToLatLng(coord: number[]): {
  lat: number;
  lng: number;
} | null {
  if (!Array.isArray(coord) || coord.length < 2) return null;
  const c0 = Number(coord[0]);
  const c1 = Number(coord[1]);
  if (!Number.isFinite(c0) || !Number.isFinite(c1)) return null;

  if (Math.abs(c0) > 1000 || Math.abs(c1) > 1000) {
    const [lng, lat] = toLonLat([c0, c1]);
    return { lat, lng };
  }
  if (c0 >= 120 && c0 <= 135 && c1 >= 30 && c1 <= 43) {
    return { lng: c0, lat: c1 };
  }
  if (c1 >= 120 && c1 <= 135 && c0 >= 30 && c0 <= 43) {
    return { lng: c1, lat: c0 };
  }
  return { lng: c0, lat: c1 };
}

function extractOuterRingFromGeometry(geom: any): number[][] | null {
  if (!geom) return null;
  if (geom.type === 'Polygon' && Array.isArray(geom.coordinates?.[0])) {
    return geom.coordinates[0];
  }
  if (
    geom.type === 'MultiPolygon' &&
    Array.isArray(geom.coordinates?.[0]?.[0])
  ) {
    return geom.coordinates[0][0];
  }
  return null;
}

function extractAllOuterRingsFromGeometry(geom: any): number[][][] {
  if (!geom) return [];
  if (geom.type === 'Polygon' && Array.isArray(geom.coordinates?.[0])) {
    return [geom.coordinates[0]];
  }
  if (geom.type === 'MultiPolygon' && Array.isArray(geom.coordinates)) {
    const rings: number[][][] = [];
    geom.coordinates.forEach((poly: any) => {
      if (Array.isArray(poly?.[0])) {
        rings.push(poly[0]);
      }
    });
    return rings;
  }
  return [];
}

function extractLineStringsFromGeometry(geom: any): number[][][] {
  if (!geom) return [];
  if (geom.type === 'LineString' && Array.isArray(geom.coordinates)) {
    return [geom.coordinates];
  }
  if (geom.type === 'MultiLineString' && Array.isArray(geom.coordinates)) {
    return geom.coordinates;
  }
  return [];
}

/** VWorld 키에 등록된 서비스 도메인과 일치해야 하므로 현재 접속 도메인을 사용 */
function vworldDomain(): string {
  return typeof window !== 'undefined' ? window.location.origin : 'http://localhost:5173';
}

/**
 * 같은 건물이 여러 자료(건축물대장·VWorld 건물·OSM)에 겹쳐 들어온 것을 하나로 합친다.
 * 작은 쪽 바닥의 80% 이상이 큰 쪽 안에 들어가면 같은 건물로 보고,
 * 대장 정보(PNU·준공연도·층수·이름)가 더 많은 쪽을 남긴다. 빈 칸은 다른 쪽에서 채운다.
 */
export function dedupeOverlappingBuildings(list: RealGisBuilding[]): RealGisBuilding[] {
  const ringOf = (b: RealGisBuilding): GisPoint[] =>
    b.points && b.points.length >= 3
      ? b.points.map((p) => ({ x: b.x + p.x, y: b.y + p.y }))
      : (() => {
          const a = ((b.angle || 0) * Math.PI) / 180, c = Math.cos(a), sn = Math.sin(a);
          return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => {
            const x = (u * b.w) / 2, y = (v * b.h) / 2;
            return { x: b.x + x * c - y * sn, y: b.y + x * sn + y * c };
          });
        })();
  const items = list.map((b, idx) => {
    const ring = ringOf(b);
    const xs = ring.map((p) => p.x), ys = ring.map((p) => p.y);
    let area = 0;
    for (let i = 0; i < ring.length; i++) {
      const q = ring[(i + 1) % ring.length];
      area += ring[i].x * q.y - q.x * ring[i].y;
    }
    return { b, idx, ring, area: Math.abs(area) / 2, minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
  });
  const score = (b: RealGisBuilding) =>
    (b.pnu ? 3 : 0) + (b.year > 0 ? 1 : 0) + (!b.floorsEstimated && b.floors > 0 ? 1 : 0) + (b.name ? 1 : 0) + (!b.heightEstimated && b.heightMeters > 0 ? 1 : 0) + (b.totalFloorAreaSqm > 0 ? 1 : 0);
  // 작은 쪽 안에 고르게 찍은 점들 중 큰 쪽 안에 드는 비율
  const coverage = (small: typeof items[number], big: typeof items[number]) => {
    const n = 6;
    let tot = 0, hit = 0;
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        const pt = { x: small.minX + ((i + 0.5) / n) * (small.maxX - small.minX), y: small.minY + ((j + 0.5) / n) * (small.maxY - small.minY) };
        if (!isPointInPolygon(pt, small.ring)) continue;
        tot++;
        if (isPointInPolygon(pt, big.ring)) hit++;
      }
    }
    return tot ? hit / tot : 0;
  };
  const removed = new Set<number>();
  const merged = new Map<number, RealGisBuilding>();
  for (let i = 0; i < items.length; i++) {
    if (removed.has(i)) continue;
    for (let j = i + 1; j < items.length; j++) {
      if (removed.has(j) || removed.has(i)) continue;
      const A = items[i], B = items[j];
      if (A.maxX < B.minX || B.maxX < A.minX || A.maxY < B.minY || B.maxY < A.minY) continue;
      const [small, big] = A.area <= B.area ? [A, B] : [B, A];
      // 크기가 3배 넘게 다르면 다른 건물(큰 단지 안의 작은 동 등)일 수 있어 건드리지 않는다
      if (big.area > small.area * 3) continue;
      if (coverage(small, big) < 0.8) continue;
      const ka = merged.get(A.idx) || A.b, kb = merged.get(B.idx) || B.b;
      const keepA = score(ka) >= score(kb);
      const keep = keepA ? ka : kb, drop = keepA ? kb : ka;
      const fill: RealGisBuilding = {
        ...keep,
        name: keep.name || drop.name,
        year: keep.year || drop.year,
        pnu: keep.pnu || drop.pnu,
        totalFloorAreaSqm: keep.totalFloorAreaSqm || drop.totalFloorAreaSqm,
      };
      const keepIdx = keepA ? i : j, dropIdx = keepA ? j : i;
      merged.set(items[keepIdx].idx, fill);
      removed.add(dropIdx);
    }
  }
  // 대장 번호(PNU) 없는 큰 외곽선이 다른 건물 2동 이상을 통째로 덮으면 블록 단위 뭉친 도형 → 뺀다
  for (let i = 0; i < items.length; i++) {
    if (removed.has(i)) continue;
    const X = items[i];
    if ((merged.get(X.idx) || X.b).pnu) continue;
    let inside = 0, insideArea = 0;
    for (let j = 0; j < items.length; j++) {
      if (j === i || removed.has(j)) continue;
      const Y = items[j];
      if (Y.area >= X.area) continue;
      if (Y.maxX < X.minX || X.maxX < Y.minX || Y.maxY < X.minY || X.maxY < Y.minY) continue;
      if (coverage(Y, X) >= 0.8) {
        inside++;
        insideArea += Y.area;
      }
    }
    if (inside >= 2 && insideArea >= X.area * 0.15) removed.add(i);
  }
  return items.filter((_, k) => !removed.has(k)).map((it) => merged.get(it.idx) || it.b);
}

export function isPointInPolygon(pt: GisPoint, ring: GisPoint[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i].x,
      yi = ring[i].y;
    const xj = ring[j].x,
      yj = ring[j].y;
    const intersect =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * CRITICAL FABRIC.JS ALIGNMENT:
 * Fabric.js `fabric.Polygon` positions polygons by their BOUNDING BOX CENTER
 * `((minX + maxX) / 2, (minY + maxY) / 2)`, NOT by vertex average `sumX / N`!
 */
export function computeRingBboxCenterAndLocalPts(ring: GisPoint[]) {
  let minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity;
  let sumX = 0,
    sumY = 0;

  ring.forEach((p) => {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
    sumX += p.x;
    sumY += p.y;
  });

  const cx = +((minX + maxX) / 2).toFixed(1);
  const cy = +((minY + maxY) / 2).toFixed(1);
  const meanX = +(sumX / Math.max(1, ring.length)).toFixed(1);
  const meanY = +(sumY / Math.max(1, ring.length)).toFixed(1);

  const w = Math.max(6, +(maxX - minX).toFixed(1));
  const h = Math.max(6, +(maxY - minY).toFixed(1));

  let area2 = 0;
  for (let i = 0; i < ring.length; i++) {
    const p1 = ring[i];
    const p2 = ring[(i + 1) % ring.length];
    area2 += p1.x * p2.y - p2.x * p1.y;
  }
  const areaPx2 = Math.abs(area2) / 2;

  const localPts = ring.map((p) => ({
    x: +(p.x - cx).toFixed(1),
    y: +(p.y - cy).toFixed(1),
  }));

  return { cx, cy, meanX, meanY, w, h, areaPx2, localPts };
}

/**
 * Sutherland-Hodgman Polygon Clipping against a Circle
 */
export function clipPolygonToCircle(
  subjectPolygon: GisPoint[],
  radius = PLATE_CLIP_RADIUS,
  segments = 36
): GisPoint[] {
  if (subjectPolygon.length < 3) return [];

  let outputList = [...subjectPolygon];

  for (let i = 0; i < segments; i++) {
    const a1 = (i / segments) * Math.PI * 2;
    const a2 = ((i + 1) / segments) * Math.PI * 2;
    const cp1 = { x: Math.cos(a1) * radius, y: Math.sin(a1) * radius };
    const cp2 = { x: Math.cos(a2) * radius, y: Math.sin(a2) * radius };

    const inputList = outputList;
    outputList = [];
    if (inputList.length === 0) break;

    const isInside = (p: GisPoint) =>
      (cp2.x - cp1.x) * (p.y - cp1.y) - (cp2.y - cp1.y) * (p.x - cp1.x) >= 0;

    const computeIntersection = (s: GisPoint, e: GisPoint): GisPoint => {
      const dc = { x: cp1.x - cp2.x, y: cp1.y - cp2.y };
      const dp = { x: s.x - e.x, y: s.y - e.y };
      const n1 = cp1.x * cp2.y - cp1.y * cp2.x;
      const n2 = s.x * e.y - s.y * e.x;
      const denom = dc.x * dp.y - dc.y * dp.x;
      if (Math.abs(denom) < 1e-9) return e;
      return {
        x: +((n1 * dp.x - n2 * dc.x) / denom).toFixed(1),
        y: +((n1 * dp.y - n2 * dc.y) / denom).toFixed(1),
      };
    };

    let s = inputList[inputList.length - 1];
    for (const e of inputList) {
      if (isInside(e)) {
        if (!isInside(s)) {
          outputList.push(computeIntersection(s, e));
        }
        outputList.push(e);
      } else if (isInside(s)) {
        outputList.push(computeIntersection(s, e));
      }
      s = e;
    }
  }

  return outputList;
}

/**
 * Clips a road polyline to the R=338px analysis circle
 */
export function clipPolylineToCircle(
  pts: GisPoint[],
  radius = PLATE_CLIP_RADIUS
): GisPoint[][] {
  if (pts.length < 2) return [];
  const r2 = radius * radius;
  const subPaths: GisPoint[][] = [];
  let current: GisPoint[] = [];

  const clipSegment = (
    p1: GisPoint,
    p2: GisPoint
  ): [GisPoint, GisPoint] | null => {
    const d1 = p1.x * p1.x + p1.y * p1.y <= r2;
    const d2 = p2.x * p2.x + p2.y * p2.y <= r2;
    if (d1 && d2) return [p1, p2];

    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const a = dx * dx + dy * dy;
    if (a < 1e-6) return null;
    const b = 2 * (p1.x * dx + p1.y * dy);
    const c = p1.x * p1.x + p1.y * p1.y - r2;
    const disc = b * b - 4 * a * c;
    if (disc < 0) return null;

    const sqrtD = Math.sqrt(disc);
    const t1 = (-b - sqrtD) / (2 * a);
    const t2 = (-b + sqrtD) / (2 * a);
    const tStart = Math.max(0, Math.min(t1, t2));
    const tEnd = Math.min(1, Math.max(t1, t2));
    if (tStart > tEnd || tEnd < 0 || tStart > 1) return null;

    const startPt: GisPoint = d1
      ? p1
      : {
          x: +(p1.x + tStart * dx).toFixed(1),
          y: +(p1.y + tStart * dy).toFixed(1),
        };
    const endPt: GisPoint = d2
      ? p2
      : {
          x: +(p1.x + tEnd * dx).toFixed(1),
          y: +(p1.y + tEnd * dy).toFixed(1),
        };
    return [startPt, endPt];
  };

  for (let i = 0; i < pts.length - 1; i++) {
    const seg = clipSegment(pts[i], pts[i + 1]);
    if (seg) {
      if (current.length === 0) {
        current.push(seg[0], seg[1]);
      } else {
        const last = current[current.length - 1];
        if (Math.hypot(last.x - seg[0].x, last.y - seg[0].y) < 2) {
          current.push(seg[1]);
        } else {
          if (current.length >= 2) subPaths.push(current);
          current = [seg[0], seg[1]];
        }
      }
    } else if (current.length >= 2) {
      subPaths.push(current);
      current = [];
    } else {
      current = [];
    }
  }
  if (current.length >= 2) {
    subPaths.push(current);
  }
  return subPaths;
}

function classifyZoningUname(uname: string): {
  category: RealGisZoningPolygon['category'];
  fillColor: string;
  strokeColor: string;
} {
  const n = uname.trim();
  if (n.includes('상업')) {
    return {
      category: 'commercial',
      fillColor: 'rgba(244, 63, 94, 0.34)',
      strokeColor: '#e11d48',
    };
  }
  if (n.includes('준주거')) {
    return {
      category: 'semi-residential',
      fillColor: 'rgba(249, 115, 22, 0.34)',
      strokeColor: '#ea580c',
    };
  }
  if (n.includes('공업')) {
    return {
      category: 'industrial',
      fillColor: 'rgba(168, 85, 247, 0.34)',
      strokeColor: '#7e22ce',
    };
  }
  if (
    n.includes('녹지') ||
    n.includes('보전') ||
    n.includes('관리') ||
    n.includes('농림')
  ) {
    return {
      category: 'green',
      fillColor: 'rgba(34, 197, 94, 0.28)',
      strokeColor: '#16a34a',
    };
  }
  return {
    category: 'residential',
    fillColor: 'rgba(250, 204, 21, 0.34)',
    strokeColor: '#ca8a04',
  };
}

function mapUseIdxToCategory(
  useIdx: number,
  useName: string
): RealGisBuilding['useCategory'] {
  const n = useName || '';
  if (n.includes('주상') || n.includes('복합')) return 'mixed';
  if (useIdx === 0) return 'residential';
  if (useIdx === 1) return 'commercial';
  if (useIdx === 2) {
    return n.includes('공장') || n.includes('창고') || n.includes('공업')
      ? 'industrial'
      : 'office';
  }
  if (useIdx === 3) return 'public';
  return 'etc';
}

function classifyOsmBuildingUse(tags: Record<string, string>): number {
  const b = (tags.building || '').toLowerCase();
  const amenity = (tags.amenity || '').toLowerCase();
  const office = (tags.office || '').toLowerCase();
  const shop = (tags.shop || '').toLowerCase();
  const tourism = (tags.tourism || '').toLowerCase();

  if (
    b.includes('apartments') ||
    b.includes('residential') ||
    b.includes('house') ||
    b.includes('detached') ||
    b.includes('dormitory') ||
    b.includes('terrace')
  ) {
    return 0;
  }
  if (
    shop ||
    tourism ||
    b.includes('commercial') ||
    b.includes('retail') ||
    b.includes('hotel') ||
    amenity.includes('restaurant') ||
    amenity.includes('cafe') ||
    amenity.includes('bank')
  ) {
    return 1;
  }
  if (
    office ||
    b.includes('office') ||
    b.includes('industrial') ||
    b.includes('warehouse') ||
    b.includes('manufacture')
  ) {
    return 2;
  }
  if (
    b.includes('public') ||
    b.includes('school') ||
    b.includes('university') ||
    b.includes('civic') ||
    b.includes('hospital') ||
    b.includes('church') ||
    amenity.includes('school') ||
    amenity.includes('public') ||
    amenity.includes('community') ||
    amenity.includes('library') ||
    amenity.includes('townhall')
  ) {
    return 3;
  }
  return -1;
}

function classifyVWorldBuildingUse(props: Record<string, any>): {
  useIdx: number;
  useName?: string;
} {
  const mainPrposNm = String(
    props.main_prpos_code_nm || props.detail_prpos_code_nm || ''
  ).trim();
  const clNm = String(props.buld_prpos_cl_code_nm || '').trim();
  const cd = String(
    props.main_prpos_code || props.bdtyp_cd || props.main_purps_cd || ''
  );
  const nm = String(
    mainPrposNm ||
      clNm ||
      props.buld_nm ||
      props.bld_nm ||
      props.bdtyp_nm ||
      props.buld_nm_dc ||
      ''
  ).toLowerCase();

  if (
    cd.startsWith('01') ||
    cd.startsWith('02') ||
    clNm === '주거용' ||
    nm.includes('주택') ||
    nm.includes('아파트') ||
    nm.includes('빌라') ||
    nm.includes('다세대') ||
    nm.includes('다가구') ||
    nm.includes('연립') ||
    nm.includes('기숙사')
  ) {
    return { useIdx: 0, useName: mainPrposNm || '단독/공동주택' };
  }
  if (
    cd.startsWith('03') ||
    cd.startsWith('04') ||
    cd.startsWith('07') ||
     cd.startsWith('15') ||
    clNm === '상업용' ||
    nm.includes('근린생활') ||
    nm.includes('판매') ||
    nm.includes('상가') ||
    nm.includes('숙박') ||
    nm.includes('위락') ||
    nm.includes('호텔') ||
    nm.includes('모텔') ||
    nm.includes('마트') ||
    nm.includes('시장') ||
    nm.includes('은행')
  ) {
    return { useIdx: 1, useName: mainPrposNm || '제1·2종근린생활시설' };
  }
  if (
    cd.startsWith('14') ||
    cd.startsWith('17') ||
    cd.startsWith('18') ||
    clNm === '공업용' ||
    nm.includes('업무') ||
    nm.includes('오피스') ||
    nm.includes('공장') ||
    nm.includes('창고') ||
    nm.includes('운수') ||
    nm.includes('자동차') ||
    nm.includes('사옥')
  ) {
    return { useIdx: 2, useName: mainPrposNm || '업무/공업시설' };
  }
  if (
    cd.startsWith('05') ||
    cd.startsWith('06') ||
    cd.startsWith('08') ||
    cd.startsWith('09') ||
    cd.startsWith('10') ||
    cd.startsWith('11') ||
    cd.startsWith('12') ||
    cd.startsWith('13') ||
    clNm === '문교사회용' ||
    nm.includes('문화') ||
    nm.includes('종교') ||
    nm.includes('의료') ||
    nm.includes('교육') ||
    nm.includes('노유자') ||
    nm.includes('수련') ||
    nm.includes('운동') ||
    nm.includes('학교') ||
    nm.includes('병원') ||
    nm.includes('도서관') ||
    nm.includes('공공') ||
    nm.includes('전당')
  ) {
    return { useIdx: 3, useName: mainPrposNm || '문화/교육/공공시설' };
  }
  return { useIdx: -1, useName: mainPrposNm || undefined };
}

function classifyKoreanRoadHierarchy(
  roadName?: string,
  roWid?: number
): { tier: RealGisRoad['tier']; widthPx: number; widthMeters: number } {
  const rn = (roadName || '').trim();
  if (
    rn.endsWith('대로') ||
    rn.includes('대로') ||
    rn.includes('국도') ||
    (typeof roWid === 'number' && !isNaN(roWid) && roWid >= 22)
  ) {
    return {
      tier: 'arterial',
      widthPx: 14,
      widthMeters: roWid && roWid > 0 ? roWid : 25,
    };
  }
  if (
    rn.endsWith('로') ||
    (rn.includes('로') && !rn.includes('길')) ||
    (typeof roWid === 'number' && !isNaN(roWid) && roWid >= 12)
  ) {
    return {
      tier: 'collector',
      widthPx: 10,
      widthMeters: roWid && roWid > 0 ? roWid : 15,
    };
  }
  if (rn.endsWith('길') || rn.includes('길')) {
    return {
      tier: 'local',
      widthPx: 6,
      widthMeters: roWid && roWid > 0 ? roWid : 8,
    };
  }
  return {
    tier: 'local',
    widthPx: 6,
    widthMeters: roWid && roWid > 0 ? roWid : 6,
  };
}

/**
 * Split a bounding box into a grid of sub-bboxes so spatial queries (`maxFeatures` / `size`)
 * never cut off at the bottom row when a wide site radius (e.g., 500m~1000m or zoomed out) is used!
 */
function subdivideBboxGrid(
  bbox: [number, number, number, number],
  gridSize: number
): [number, number, number, number][] {
  if (gridSize <= 1) return [bbox];
  const [westLng, southLat, eastLng, northLat] = bbox;
  const dLng = (eastLng - westLng) / gridSize;
  const dLat = (northLat - southLat) / gridSize;
  const subBoxes: [number, number, number, number][] = [];
  for (let r = 0; r < gridSize; r++) {
    for (let c = 0; c < gridSize; c++) {
      subBoxes.push([
        westLng + c * dLng,
        southLat + r * dLat,
        westLng + (c + 1) * dLng,
        southLat + (r + 1) * dLat,
      ]);
    }
  }
  return subBoxes;
}

function deduplicateGeoJsonFeatures(features: any[]): any[] {
  const seen = new Set<string>();
  const unique: any[] = [];
  for (const f of features) {
    if (!f) continue;
    const props = f.properties || {};
    const rawRing = extractOuterRingFromGeometry(f.geometry);
    const firstCoord =
      rawRing && rawRing.length > 0 && Array.isArray(rawRing[0])
        ? `${Number(rawRing[0][0]).toFixed(5)}_${Number(rawRing[0][1]).toFixed(5)}`
        : '';
    const key = String(
      f.id ||
        props.gis_idntf_no ||
        props.bd_mgt_sn ||
        props.pnu ||
        props.ufid ||
        firstCoord ||
        Math.random()
    );
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(f);
    }
  }
  return unique;
}

/** 자료를 일부만 받았는지 기록 — 층별로 실패한 구역 수 / 전체 구역 수 */
export interface GisLoadIssue {
  layer: string;
  failed: number;
  total: number;
}
type LoadReport = Map<string, { failed: number; total: number }>;
function noteSector(report: LoadReport | undefined, layer: string, ok: boolean) {
  if (!report) return;
  const r = report.get(layer) || { failed: 0, total: 0 };
  r.total++;
  if (!ok) r.failed++;
  report.set(layer, r);
}
const sleep = (ms: number) => new Promise((res) => setTimeout(res, ms));
/** 실패하면 잠깐 쉬었다 다시 — 0.6초, 1.5초 (+흔들림) */
const backoffMs = (attempt: number) => (attempt === 0 ? 600 : 1500) + Math.random() * 400;

/**
 * Fetch a single VWorld Data API / WFS bbox sector.
 * ok=false 는 "받지 못함"(오류·거절), ok=true + 빈 배열은 "정말로 없음".
 */
async function fetchVWorldFeaturesInSingleBbox(
  typeNameLower: string,
  bbox: [number, number, number, number],
  apiKey: string
): Promise<{ features: any[]; ok: boolean }> {
  const [westLng, southLat, eastLng, northLat] = bbox;
  const dataRel = `/req/data?service=data&request=GetFeature&data=${typeNameLower.toUpperCase()}&key=${apiKey}&domain=${encodeURIComponent(vworldDomain())}&geomFilter=BOX(${westLng},${southLat},${eastLng},${northLat})&crs=EPSG:4326&format=json&size=1000`;
  const [minX, minY] = fromLonLat([westLng, southLat]);
  const [maxX, maxY] = fromLonLat([eastLng, northLat]);
  const wfsRel = `/req/wfs?SERVICE=WFS&REQUEST=GetFeature&VERSION=1.1.0&TYPENAME=${typeNameLower}&BBOX=${minX},${minY},${maxX},${maxY},EPSG:3857&SRSNAME=EPSG:3857&OUTPUT=application/json&MAXFEATURES=1000&KEY=${apiKey}`;

  for (let attempt = 0; attempt < 3; attempt++) {
    let emptyButValid = false;
    try {
      const json = await fetchVWorldJson(dataRel);
      const status = String(json?.response?.status || '');
      const features = json?.response?.result?.featureCollection?.features || [];
      if (Array.isArray(features) && features.length > 0) return { features, ok: true };
      if (status === 'NOT_FOUND') emptyButValid = true;
    } catch {
      // WFS로
    }
    try {
      const json = await fetchVWorldJson(wfsRel);
      if (Array.isArray(json?.features)) {
        if (json.features.length > 0) return { features: json.features, ok: true };
        emptyButValid = true;
      }
    } catch {
      // 다시 시도
    }
    if (emptyButValid) return { features: [], ok: true };
    if (attempt < 2) await sleep(backoffMs(attempt));
  }
  return { features: [], ok: false };
}

/**
 * Fetch VWorld Data API layer features inside bbox via native JSONP first!
 * Uses a 3x3 sub-bbox grid for dense building/parcel layers so wide radii never get cut off at the bottom!
 */
async function fetchVWorldFeaturesInBbox(
  typeNameLower: string,
  bbox: [number, number, number, number],
  apiKey: string,
  report?: LoadReport,
  layerLabel?: string
): Promise<any[]> {
  const isDenseLayer =
    typeNameLower === 'lt_c_spbd' || typeNameLower === 'lp_pa_cbnd_bubun';
  const spanDeg = Math.max(
    Math.abs(bbox[2] - bbox[0]),
    Math.abs(bbox[3] - bbox[1])
  );
  const gridSize = isDenseLayer ? (spanDeg > 0.008 ? 3 : 2) : 1;
  const subBoxes = subdivideBboxGrid(bbox, gridSize);

  const results = await Promise.all(
    subBoxes.map((sb) =>
      fetchVWorldFeaturesInSingleBbox(typeNameLower, sb, apiKey)
    )
  );
  results.forEach((r) => noteSector(report, layerLabel || typeNameLower, r.ok));
  return deduplicateGeoJsonFeatures(results.flatMap((r) => r.features));
}

/**
 * Fetch Official Korean NSDI GIS Building Integrated Info (dt_d198)
 * Subdivides bbox into a 3x3 (or 4x4) spatial grid so up to 9,000~16,000 buildings load uniformly across all sectors!
 */
async function fetchNsdiGisBuildingsWfs(
  bbox: [number, number, number, number],
  apiKey: string,
  report?: LoadReport
): Promise<any[]> {
  const spanDeg = Math.max(
    Math.abs(bbox[2] - bbox[0]),
    Math.abs(bbox[3] - bbox[1])
  );
  const gridSize = spanDeg > 0.012 ? 4 : 3;
  const subBoxes = subdivideBboxGrid(bbox, gridSize);

  const sectorResults = await Promise.all(
    subBoxes.map(async (sb) => {
      const [westLng, southLat, eastLng, northLat] = sb;
      const wfsPath = `/ned/wfs/getBuildingUseWFS?key=${apiKey}&domain=${encodeURIComponent(vworldDomain())}&typename=dt_d198&bbox=${southLat.toFixed(
        6
      )},${westLng.toFixed(6)},${northLat.toFixed(6)},${eastLng.toFixed(
        6
      )},EPSG:4326&maxFeatures=1000&resultType=results&srsName=EPSG:4326`;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const data = await fetchVWorldNedWfsJsonp(wfsPath, attempt === 0 ? 8000 : 10000);
          if (Array.isArray(data?.features)) {
            noteSector(report, '건물 속성(국토부)', true);
            return data.features;
          }
        } catch {
          // 다시 시도
        }
        if (attempt < 2) await sleep(backoffMs(attempt));
      }
      noteSector(report, '건물 속성(국토부)', false);
      return [];
    })
  );

  return deduplicateGeoJsonFeatures(sectorResults.flat());
}

/**
 * Fetch Official Korean NSDI Land Characteristics & Official Land Price WFS (dt_d194)
 * Returns parcel jimokName, areaSqm, officialPricePerSqm(2026), zoningName, roadSide, topographyHeight/Form!
 */
async function fetchNsdiLandCharacteristicsWfs(
  bbox: [number, number, number, number],
  apiKey: string,
  report?: LoadReport
): Promise<any[]> {
  const subBoxes = subdivideBboxGrid(bbox, 2);
  const sectorResults = await Promise.all(
    subBoxes.map(async (sb) => {
      const [westLng, southLat, eastLng, northLat] = sb;
      const wfsPath = `/ned/wfs/getLandCharacteristicsWFS?key=${apiKey}&domain=${encodeURIComponent(vworldDomain())}&typename=dt_d194&bbox=${southLat.toFixed(
        6
      )},${westLng.toFixed(6)},${northLat.toFixed(6)},${eastLng.toFixed(
        6
      )},EPSG:4326&maxFeatures=1000&resultType=results&srsName=EPSG:4326`;
      // 토지대장 면적·공시지가의 출처라 한 번 더 시도 (가끔 응답이 끊김)
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const data = await fetchVWorldNedWfsJsonp(wfsPath, attempt === 0 ? 7500 : 9500);
          if (Array.isArray(data?.features)) {
            noteSector(report, '토지 특성·공시지가', true);
            return data.features; // 빈 배열도 정상 응답(필지 없음)
          }
        } catch {
          // 다음 시도
        }
        if (attempt < 2) await sleep(backoffMs(attempt));
      }
      noteSector(report, '토지 특성·공시지가', false);
      return [];
    })
  );
  return deduplicateGeoJsonFeatures(sectorResults.flat());
}

/**
 * Fetch NGII (국토지리정보원) Real Surveyed Road Surface Polygons (실폭도로) & Road Centerlines
 * from https://kr.object.ncloudstorage.com/krdem/road/kr/15/{x}/{y}.pbf (CORS-enabled!)
 */
async function fetchNgiiRealRoadTiles(
  bbox: [number, number, number, number]
): Promise<{
  roadPolygons: RealGisRoadPolygon[];
  roadCenterlines: RealGisRoad[];
}> {
  const [westLng, southLat, eastLng, northLat] = bbox;
  const roadPolygons: RealGisRoadPolygon[] = [];
  const roadCenterlines: RealGisRoad[] = [];

  try {
    // 1. Zoom 15 Road Surface Polygons (roadface)
    const z15 = 15;
    const minX15 = lonToTileX(westLng, z15);
    const maxX15 = lonToTileX(eastLng, z15);
    const minY15 = latToTileY(northLat, z15);
    const maxY15 = latToTileY(southLat, z15);

    const tileCoords15: [number, number][] = [];
    for (let tx = minX15; tx <= maxX15; tx++) {
      for (let ty = minY15; ty <= maxY15; ty++) {
        if (tileCoords15.length < 25) tileCoords15.push([tx, ty]);
      }
    }

    await Promise.allSettled(
      tileCoords15.map(async ([tx, ty]) => {
        const resp = await fetch(
          `https://kr.object.ncloudstorage.com/krdem/road/kr/15/${tx}/${ty}.pbf`
        );
        if (!resp.ok) return;
        const buf = await resp.arrayBuffer();
        const layers = parseMvtPbf(buf, 15, tx, ty);
        const feats = layers.roadface || [];
        feats.forEach((f, idx) => {
          f.rings.forEach((ring, rIdx) => {
            if (ring.length < 4) return;
            // Quick bbox check
            let inBbox = false;
            for (const [lng, lat] of ring) {
              if (
                lng >= westLng &&
                lng <= eastLng &&
                lat >= southLat &&
                lat <= northLat
              ) {
                inBbox = true;
                break;
              }
            }
            if (!inBbox) return;

            const canvasPts = ring
              .slice(0, -1)
              .map(([lng, lat]) => latLngToCanvasOffset(lat, lng, bbox));
            const clipped = clipPolygonToCircle(
              canvasPts,
              PLATE_CLIP_RADIUS,
              36
            );
            if (clipped.length < 3) return;
            const { cx, cy, areaPx2, localPts } =
              computeRingBboxCenterAndLocalPts(clipped);
            if (areaPx2 < 25) return;

            roadPolygons.push({
              id: `ngii-roadface-${tx}-${ty}-${f.id || idx}-${rIdx}`,
              x: cx,
              y: cy,
              points: localPts,
              kind: 'road',
            });
          });
        });
      })
    );

    // 2. Zoom 14 Road Centerlines (roadcl)
    const z14 = 14;
    const minX14 = lonToTileX(westLng, z14);
    const maxX14 = lonToTileX(eastLng, z14);
    const minY14 = latToTileY(northLat, z14);
    const maxY14 = latToTileY(southLat, z14);

    const tileCoords14: [number, number][] = [];
    for (let tx = minX14; tx <= maxX14; tx++) {
      for (let ty = minY14; ty <= maxY14; ty++) {
        if (tileCoords14.length < 16) tileCoords14.push([tx, ty]);
      }
    }

    await Promise.allSettled(
      tileCoords14.map(async ([tx, ty]) => {
        const resp = await fetch(
          `https://kr.object.ncloudstorage.com/krdem/road/krcl/14/${tx}/${ty}.pbf?v=5`
        );
        if (!resp.ok) return;
        const buf = await resp.arrayBuffer();
        const layers = parseMvtPbf(buf, 14, tx, ty);
        const feats = layers.roadcl || [];
        feats.forEach((f, idx) => {
          f.rings.forEach((line, lIdx) => {
            if (line.length < 2) return;
            const canvasPts = line.map(([lng, lat]) =>
              latLngToCanvasOffset(lat, lng, bbox)
            );
            const clippedPaths = clipPolylineToCircle(
              canvasPts,
              PLATE_CLIP_RADIUS
            );
            clippedPaths.forEach((subPts, sIdx) => {
              if (subPts.length >= 2) {
                roadCenterlines.push({
                  id: `ngii-roadcl-${tx}-${ty}-${f.id || idx}-${lIdx}-${sIdx}`,
                  points: subPts,
                  tier: 'local',
                  widthPx: 6.5,
                  widthMeters: 8,
                });
              }
            });
          });
        });
      })
    );
  } catch {
    // Fallback gracefully
  }

  return { roadPolygons, roadCenterlines };
}

/**
 * Fetch & Decode NGII (국토지리정보원) High-Resolution DEM Terrarium PNG Tile
 * (`https://kr.object.ncloudstorage.com/krdem/15/{x}/{y}.png?v=6`)
 * Computes a 24x24 grid of real elevation (m), slope (°), and aspect (°) across the site!
 */
async function fetchNgiiElevationGrid(
  lat: number,
  lng: number,
  bbox: [number, number, number, number],
  pxPerMeter: number
): Promise<RealSiteElevationData> {
  const cols = 28;
  const rows = 28;
  const z = 15;
  const [westLng, southLat, eastLng, northLat] = bbox;
  const minTx = lonToTileX(westLng, z);
  const maxTx = lonToTileX(eastLng, z);
  const minTy = latToTileY(northLat, z);
  const maxTy = latToTileY(southLat, z);

  const loadTilePixels = (url: string): Promise<Uint8ClampedArray | null> =>
    new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      const timer = window.setTimeout(() => resolve(null), 5000);
      img.onload = () => {
        window.clearTimeout(timer);
        try {
          const c = document.createElement('canvas');
          c.width = 256;
          c.height = 256;
          const ctx = c.getContext('2d');
          if (!ctx) {
            resolve(null);
            return;
          }
          ctx.drawImage(img, 0, 0, 256, 256);
          resolve(ctx.getImageData(0, 0, 256, 256).data);
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => {
        window.clearTimeout(timer);
        resolve(null);
      };
      img.src = url;
    });

  // Load ALL z15 DEM tiles intersecting bbox (eliminates tile-edge clamping on wide radii!)
  const tileCoords: [number, number][] = [];
  for (let tx = minTx; tx <= maxTx; tx++) {
    for (let ty = minTy; ty <= maxTy; ty++) {
      if (tileCoords.length < 16) tileCoords.push([tx, ty]);
    }
  }

  const tileMap = new Map<string, Uint8ClampedArray>();
  await Promise.all(
    tileCoords.map(async ([tx, ty]) => {
      let data = await loadTilePixels(
        `https://kr.object.ncloudstorage.com/krdem/15/${tx}/${ty}.png?v=6`
      );
      if (!data) {
        data = await loadTilePixels(
          `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/15/${tx}/${ty}.png`
        );
      }
      if (data) {
        tileMap.set(`${tx}_${ty}`, data);
      }
    })
  );
  const isRealNgiiDem = tileMap.size > 0;

  const elevMatrix: number[][] = [];
  let minElevM = Infinity;
  let maxElevM = -Infinity;
  let sumElevM = 0;

  const n = Math.pow(2, z);
  const sampleElevAtLatLng = (sLat: number, sLng: number): number => {
    if (tileMap.size > 0) {
      const exactTx = ((sLng + 180) / 360) * n;
      const latRad = (sLat * Math.PI) / 180;
      const exactTy =
        ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) /
          2) *
        n;
      const tx = Math.floor(exactTx);
      const ty = Math.floor(exactTy);
      const tData =
        tileMap.get(`${tx}_${ty}`) ||
        tileMap.get(`${lonToTileX(lng, z)}_${latToTileY(lat, z)}`);
      if (tData) {
        const px = Math.max(0, Math.min(255, Math.floor((exactTx - tx) * 256)));
        const py = Math.max(0, Math.min(255, Math.floor((exactTy - ty) * 256)));
        const idx = (py * 256 + px) * 4;
        const r = tData[idx];
        const g = tData[idx + 1];
        const b = tData[idx + 2];
        const a = tData[idx + 3];
        if (a > 0) {
          const elev = r * 256 + g + b / 256 - 32768;
          if (Number.isFinite(elev) && elev > -100 && elev < 3000) {
            return +elev.toFixed(1);
          }
        }
      }
    }
    return 0;
  };

  for (let gy = 0; gy < rows; gy++) {
    const rowArr: number[] = [];
    const fracY = (gy + 0.5) / rows;
    const sLat = northLat - fracY * (northLat - southLat);
    for (let gx = 0; gx < cols; gx++) {
      const fracX = (gx + 0.5) / cols;
      const sLng = westLng + fracX * (eastLng - westLng);
      const elev = sampleElevAtLatLng(sLat, sLng);
      rowArr.push(elev);
      if (elev < minElevM) minElevM = elev;
      if (elev > maxElevM) maxElevM = elev;
      sumElevM += elev;
    }
    elevMatrix.push(rowArr);
  }

  const cellStepMeters = Math.max(8, 680 / cols / Math.max(0.5, pxPerMeter));
  const cells: ElevationGridCell[] = [];
  let sumSlope = 0;
  let maxSlopeDeg = 0;

  for (let gy = 0; gy < rows; gy++) {
    for (let gx = 0; gx < cols; gx++) {
      const x = +(-330 + ((gx + 0.5) / cols) * 660).toFixed(1);
      const y = +(-330 + ((gy + 0.5) / rows) * 660).toFixed(1);
      const eC = elevMatrix[gy][gx];
      const eL = elevMatrix[gy][Math.max(0, gx - 1)];
      const eR = elevMatrix[gy][Math.min(cols - 1, gx + 1)];
      const eU = elevMatrix[Math.max(0, gy - 1)][gx];
      const eD = elevMatrix[Math.min(rows - 1, gy + 1)][gx];

      const dzdx = (eR - eL) / (2 * cellStepMeters);
      const dzdy = (eD - eU) / (2 * cellStepMeters);
      const slopeRad = Math.atan(Math.hypot(dzdx, dzdy));
      const slopeDeg = +(slopeRad * (180 / Math.PI)).toFixed(1);
      const aspectDeg = Math.round(
        ((Math.atan2(dzdx, -dzdy) * 180) / Math.PI + 360) % 360
      );

      if (slopeDeg > maxSlopeDeg) maxSlopeDeg = slopeDeg;
      sumSlope += slopeDeg;

      cells.push({
        gx,
        gy,
        x,
        y,
        elevMeters: eC,
        slopeDeg,
        aspectDeg,
      });
    }
  }

  const totalCells = Math.max(1, cells.length);
  return {
    cols,
    rows,
    cells,
    minElevM: +(minElevM === Infinity ? 12 : minElevM).toFixed(1),
    maxElevM: +(maxElevM === -Infinity ? 28 : maxElevM).toFixed(1),
    avgElevM: +(sumElevM / totalCells).toFixed(1),
    elevDiffM: +Math.max(0, maxElevM - minElevM).toFixed(1),
    avgSlopeDeg: +(sumSlope / totalCells).toFixed(1),
    maxSlopeDeg: +maxSlopeDeg.toFixed(1),
    isRealNgiiDem,
  };
}

/**
 * Fetch Real Public Transit Nodes & Commercial/Urban Facility POI Nodes
 * from VWorld Place Search API (/req/search via native JSONP)
 */
async function fetchVWorldTransitAndPoisInBbox(
  lat: number,
  lng: number,
  bbox: [number, number, number, number],
  pxPerMeter: number,
  apiKey: string
): Promise<{
  transits: RealGisTransit[];
  poiNodes: RealGisPoiNode[];
}> {
  const [westLng, southLat, eastLng, northLat] = bbox;
  const padLng = (eastLng - westLng) * 0.18;
  const padLat = (northLat - southLat) * 0.18;
  const searchBbox = `${(westLng - padLng).toFixed(5)},${(
    southLat - padLat
  ).toFixed(5)},${(eastLng + padLng).toFixed(5)},${(northLat + padLat).toFixed(
    5
  )}`;

  const querySpecs: {
    kw: string;
    group: RealGisPoiNode['group'];
    cat: RealGisPoiNode['category'];
    label: string;
    isTransit?: boolean;
  }[] = [
    { kw: '정류장', group: 'facility', cat: 'transit', label: '정류장·역', isTransit: true },
    { kw: '역', group: 'facility', cat: 'transit', label: '정류장·역', isTransit: true },
    { kw: '터미널', group: 'facility', cat: 'transit', label: '정류장·역', isTransit: true },
    { kw: '식당', group: 'biz', cat: 'food', label: '음식점' },
    { kw: '카페', group: 'biz', cat: 'cafe', label: '카페·술집' },
    { kw: '편의점', group: 'biz', cat: 'retail', label: '소매·마트' },
    { kw: '은행', group: 'biz', cat: 'finance', label: '금융·부동산' },
    { kw: '의원', group: 'facility', cat: 'medical', label: '의료·약국' },
    { kw: '약국', group: 'facility', cat: 'medical', label: '의료·약국' },
    { kw: '학교', group: 'facility', cat: 'edu', label: '교육시설' },
    { kw: '학원', group: 'biz', cat: 'edu', label: '교육·학원' },
    { kw: '주민센터', group: 'facility', cat: 'public', label: '공공기관' },
    { kw: '주차장', group: 'biz', cat: 'auto', label: '주차·자동차' },
    { kw: '교회', group: 'facility', cat: 'worship', label: '종교시설' },
    { kw: '호텔', group: 'biz', cat: 'lodging', label: '숙박시설' },
    { kw: '음식점', group: 'biz', cat: 'food', label: '음식점' },
    { kw: '한식', group: 'biz', cat: 'food', label: '음식점' },
    { kw: '분식', group: 'biz', cat: 'food', label: '음식점' },
    { kw: '치킨', group: 'biz', cat: 'food', label: '음식점' },
    { kw: '주점', group: 'biz', cat: 'cafe', label: '카페·술집' },
    { kw: '베이커리', group: 'biz', cat: 'cafe', label: '카페·술집' },
    { kw: '마트', group: 'biz', cat: 'retail', label: '소매·마트' },
    { kw: '의류', group: 'biz', cat: 'retail', label: '소매·마트' },
    { kw: '미용실', group: 'biz', cat: 'life', label: '생활서비스' },
    { kw: '세탁', group: 'biz', cat: 'life', label: '생활서비스' },
    { kw: '병원', group: 'facility', cat: 'medical', label: '의료·약국' },
    { kw: '치과', group: 'facility', cat: 'medical', label: '의료·약국' },
    { kw: '부동산', group: 'biz', cat: 'finance', label: '금융·부동산' },
    { kw: '어린이집', group: 'facility', cat: 'edu', label: '교육시설' },
    { kw: '헬스', group: 'biz', cat: 'leisure', label: '여가·체육' },
    { kw: '갤러리', group: 'facility', cat: 'culture', label: '문화시설' },
  ];

  const results = await Promise.allSettled(
    querySpecs.map((spec) =>
      fetchVWorldJson(
        `/req/search?service=search&request=search&version=2.0&crs=EPSG:4326&bbox=${searchBbox}&size=100&page=1&query=${encodeURIComponent(
          spec.kw
        )}&type=place&format=json&errorformat=json&key=${apiKey}`
      )
    )
  );

  const transits: RealGisTransit[] = [];
  const poiNodes: RealGisPoiNode[] = [];

  results.forEach((res, qIdx) => {
    if (res.status !== 'fulfilled') return;
    const spec = querySpecs[qIdx];
    const items = res.value?.response?.result?.items || [];

    items.forEach((item: any, idx: number) => {
      const cat = String(item.category || '');
      const rawTitle = String(item.title || '')
        .replace(/<[^>]*>?/gm, '')
        .trim();
      if (!rawTitle) return;

      const itemLng = parseFloat(item.point?.x);
      const itemLat = parseFloat(item.point?.y);
      if (isNaN(itemLat) || isNaN(itemLng)) return;

      const pt = latLngToCanvasOffset(itemLat, itemLng, bbox);
      if (Math.hypot(pt.x, pt.y) > 325) return;

      const dLatM = (itemLat - lat) * 111132.92;
      const dLngM =
        (itemLng - lng) * 111412.84 * Math.cos((lat * Math.PI) / 180);
      const distMeters = Math.max(
        10,
        Math.round(
          Math.hypot(dLatM, dLngM) || Math.hypot(pt.x, pt.y) / pxPerMeter
        )
      );

      if (spec.isTransit) {
        const isSubwayOrRail =
          cat.includes('지하철') ||
          cat.includes('철도') ||
          cat.includes('기차') ||
          cat.includes('전철') ||
          (rawTitle.endsWith('역') &&
            !rawTitle.includes('무역') &&
            !rawTitle.includes('권역') &&
            !rawTitle.includes('번역') &&
            !rawTitle.includes('면역'));

        const isBusOrTerminal =
          cat.includes('버스') ||
          cat.includes('정류장') ||
          cat.includes('터미널') ||
          cat.includes('교통') ||
          rawTitle.includes('정류장') ||
          rawTitle.includes('정류소') ||
          rawTitle.includes('터미널') ||
          rawTitle.includes('로타리') ||
          rawTitle.includes('로터리');

        if (!isSubwayOrRail && !isBusOrTerminal) return;

        const isNearExisting = transits.some(
          (existing) => Math.hypot(existing.x - pt.x, existing.y - pt.y) < 32
        );
        if (!isNearExisting) {
          const cleanName = rawTitle
            .replace(/\(버스정류장\)/g, '')
            .replace(/버스정류장$/g, ' 정류장')
            .trim();
          transits.push({
            id: `vw-transit-${transits.length}-${idx}`,
            x: pt.x,
            y: pt.y,
            kind: isSubwayOrRail ? 'subway' : 'bus',
            name: cleanName,
            distMeters,
            walkMinutes: Math.max(1, Math.round(distMeters / 67)),
            categoryLabel: isSubwayOrRail
              ? 'SUBWAY / RAIL'
              : rawTitle.includes('터미널')
              ? 'BUS TERMINAL'
              : 'BUS STOP',
          });
        }
      }

      // Also add to POI nodes (deduplicated within 14px)
      // 같은 이름이 가까이 있거나, 거의 같은 자리면 중복
      const isDupPoi = poiNodes.some((p) => {
        const d = Math.hypot(p.x - pt.x, p.y - pt.y);
        return d < 2 || (d < 10 && p.name === rawTitle);
      });
      if (!isDupPoi) {
        poiNodes.push({
          id: `vw-poi-${qIdx}-${idx}`,
          x: pt.x,
          y: pt.y,
          name: rawTitle,
          group: spec.group,
          category: spec.cat,
          categoryLabelKo: spec.label,
          distMeters,
        });
      }
    });
  });

  return {
    transits: transits.sort((a, b) => a.distMeters - b.distMeters),
    poiNodes: poiNodes.sort((a, b) => a.distMeters - b.distMeters),
  };
}

/**
 * Fast Global BBOX Overpass Query (`[bbox:south,west,north,east]`)
 */
async function fetchOverpassElementsInBbox(
  bbox: [number, number, number, number]
): Promise<any[]> {
  const [westLng, southLat, eastLng, northLat] = bbox;
  const query = `[out:json][timeout:8][bbox:${southLat.toFixed(
    5
  )},${westLng.toFixed(5)},${northLat.toFixed(5)},${eastLng.toFixed(
    5
  )}];(way["building"];way["highway"];way["leisure"="park"];way["landuse"="grass"];way["landuse"="forest"];way["natural"="water"];way["waterway"];node["railway"="station"];node["railway"="subway_entrance"];node["highway"="bus_stop"];node["amenity"];node["shop"];node["tourism"];);out body geom;`;

  // 1순위: 같은 출처 프록시(Vercel 서버리스 / Vite 개발 프록시), 실패 또는 정적 호스팅(Surge 등 HTML 응답) 시 공식 공개 Overpass 미러로 즉시 폴백!
  const endpoints = [
    '/overpass-api/api/interpreter',
    'https://overpass-api.de/api/interpreter',
    'https://overpass.private.coffee/api/interpreter',
  ];

  for (const ep of endpoints) {
    try {
      const controller = new AbortController();
      const timeoutMs = ep.startsWith('/') ? 7000 : 16000;
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const resp = await fetch(ep, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        },
        body: `data=${encodeURIComponent(query)}`,
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (resp.ok) {
        const text = (await resp.text()).trimStart();
        if (text.startsWith('{')) {
          const json = JSON.parse(text);
          if (json && Array.isArray(json.elements)) {
            return json.elements;
          }
        }
      }
    } catch {
      // Try next mirror
    }
  }
  return [];
}

/**
 * Main Fetcher: Combines ALL Official Korean GIS Data Sources:
 * - 국토교통부 GIS건물통합정보 (dt_d198 WFS + LT_C_SPBD)
 * - 국토교통부 토지특성·개별공시지가 (dt_d194 WFS + LP_PA_CBND_BUBUN)
 * - 국토교통부 법정 용도지역 (LT_C_UQ111)
 * - 국토지리정보원 전국 실폭도로(roadface) & 도로중심선(roadcl + LT_L_SPRD)
 * - 국토지리정보원 고정밀 DEM 표고·경사도 격자 (krdem/15)
 * - VWorld 대중교통·업종·시설·인프라 POI + OSM Overpass
 */
export async function fetchRealSiteGisData(
  lat: number,
  lng: number,
  radiusMeters: 250 | 500 | 1000 = 250,
  vworldApiKey = ((import.meta.env.VITE_VWORLD_API_KEY as string | undefined) || '').trim(),
  explicitBbox?: [number, number, number, number]
): Promise<RealSiteGisDataset> {
  void explicitBbox; // 지도 화면 범위는 쓰지 않는다 — 반경이 흔들리지 않게
  const bbox = computeDefaultCanvasBbox(lat, lng, radiusMeters);
  const cacheKey = `${lat.toFixed(4)}_${lng.toFixed(4)}_${bbox[0].toFixed(
    4
  )}_${bbox[2].toFixed(4)}`;

  const cached = gisCache.get(cacheKey);
  if (cached) return cached;

  const existingReq = inFlightRequests.get(cacheKey);
  if (existingReq) return existingReq;

  const promise = (async (): Promise<RealSiteGisDataset> => {
    const loadReport: LoadReport = new Map();
    try {
      const metersPerDegLng =
        111412.84 * Math.cos((lat * Math.PI) / 180);
      const bboxWidthMeters = Math.max(
        50,
        (bbox[2] - bbox[0]) * metersPerDegLng
      );
      const pxPerMeter = CANVAS_W / bboxWidthMeters;

      // Run all Korean official GIS queries in parallel!
      const [
        cadastralFeatures,
        nsdiLandFeatures,
        vworldBldgFeatures,
        nsdiBldgFeatures,
        vworldRoadFeatures,
        ngiiRoadData,
        vworldZoningFeatures,
        vworldTransitAndPois,
        elevationData,
        osmElements,
      ] = await Promise.all([
        fetchVWorldFeaturesInBbox('lp_pa_cbnd_bubun', bbox, vworldApiKey, loadReport, '지적(필지)'),
        fetchNsdiLandCharacteristicsWfs(bbox, vworldApiKey, loadReport),
        fetchVWorldFeaturesInBbox('lt_c_spbd', bbox, vworldApiKey, loadReport, '건물 외곽선'),
        fetchNsdiGisBuildingsWfs(bbox, vworldApiKey, loadReport),
        fetchVWorldFeaturesInBbox('lt_l_sprd', bbox, vworldApiKey, loadReport, '도로명 도로'),
        fetchNgiiRealRoadTiles(bbox),
        fetchVWorldFeaturesInBbox('lt_c_uq111', bbox, vworldApiKey, loadReport, '용도지역'),
        fetchVWorldTransitAndPoisInBbox(lat, lng, bbox, pxPerMeter, vworldApiKey),
        fetchNgiiElevationGrid(lat, lng, bbox, pxPerMeter),
        fetchOverpassElementsInBbox(bbox),
      ]);

      const buildings: RealGisBuilding[] = [];
      const roads: RealGisRoad[] = [];
      const roadPolygons: RealGisRoadPolygon[] = [...ngiiRoadData.roadPolygons];
      const parcels: RealGisParcel[] = [];
      const greens: RealGisGreen[] = [];
      const transits: RealGisTransit[] = [...vworldTransitAndPois.transits];
      const poiNodes: RealGisPoiNode[] = [...vworldTransitAndPois.poiNodes];
      const zoningPolygons: RealGisZoningPolygon[] = [];

      const seed = Math.abs(Math.sin(lat * 173.3 + lng * 293.7) * 10000);
      const rand = (i: number) => {
        const v = Math.sin(seed + i * 59.17) * 10000;
        return v - Math.floor(v);
      };

      // Build lookup map of NSDI Land Characteristics (dt_d194) by PNU
      const nsdiLandByPnu = new Map<string, any>();
      nsdiLandFeatures.forEach((f: any) => {
        const pnu = String(f?.properties?.pnu || '').trim();
        if (pnu) nsdiLandByPnu.set(pnu, f.properties);
      });

      // =====================================================================
      // 0. PARSE VWORLD LEGAL LAND-USE ZONING POLYGONS (LT_C_UQ111)
      // =====================================================================
      vworldZoningFeatures.forEach((feat: any, idx: number) => {
        const rings = extractAllOuterRingsFromGeometry(feat.geometry);
        const props = feat.properties || {};
        const uname = String(
          props.uname || props.UNAME || props.dgm_nm || '일반주거지역'
        ).trim();
        const style = classifyZoningUname(uname);

        rings.forEach((rawRing, rIdx) => {
          if (!rawRing || rawRing.length < 4) return;
          const rawPts: GisPoint[] = [];
          rawRing.slice(0, -1).forEach((coord) => {
            const ll = normalizeGeoJsonCoordToLatLng(coord);
            if (ll) {
              rawPts.push(latLngToCanvasOffset(ll.lat, ll.lng, bbox));
            }
          });
          if (rawPts.length < 3) return;

          const clippedPts = clipPolygonToCircle(rawPts, 336, 36);
          if (clippedPts.length < 3) return;

          const { cx, cy, meanX, meanY, areaPx2, localPts } =
            computeRingBboxCenterAndLocalPts(clippedPts);
          if (areaPx2 < 400) return;

          zoningPolygons.push({
            id: `vw-zoning-${idx}-${rIdx}`,
            x: cx,
            y: cy,
            labelX: meanX,
            labelY: meanY,
            points: localPts,
            rawPoints: rawPts,
            uname,
            category: style.category,
            fillColor: style.fillColor,
            strokeColor: style.strokeColor,
          });
        });
      });

      // =====================================================================
      // 1. PARSE CONTINUOUS CADASTRAL PARCELS (LP_PA_CBND_BUBUN + dt_d194)
      // =====================================================================
      let targetParcelCandidate: {
        dist: number;
        containsCenter: boolean;
        points: GisPoint[];
        offset: GisPoint;
        areaSqm: number;
        areaFromRegistry?: boolean;
        jibun: string;
        pnu?: string;
        jimokName?: string;
        zoningName?: string;
        officialPricePerSqm?: number;
        gosiYear?: string;
        landUseSituation?: string;
        topographyHeight?: string;
        topographyForm?: string;
        roadSide?: string;
      } | null = null;

      const sourceParcelFeatures =
        cadastralFeatures.length > 0 ? cadastralFeatures : nsdiLandFeatures;

      sourceParcelFeatures.forEach((feat: any, idx: number) => {
        const rawRing = extractOuterRingFromGeometry(feat.geometry);
        if (!rawRing || rawRing.length < 4) return;

        const pts: GisPoint[] = [];
        rawRing.slice(0, -1).forEach((coord) => {
          const ll = normalizeGeoJsonCoordToLatLng(coord);
          if (ll) {
            pts.push(latLngToCanvasOffset(ll.lat, ll.lng, bbox));
          }
        });
        if (pts.length < 3) return;

        const { cx, cy, areaPx2, localPts } =
          computeRingBboxCenterAndLocalPts(pts);
        if (Math.hypot(cx, cy) > PLATE_CLIP_RADIUS) return;

        const props = feat.properties || {};
        const pnu = String(props.pnu || props.PNU || '').trim() || undefined;
        const nsdiProps = (pnu && nsdiLandByPnu.get(pnu)) || props;

        const jibun = String(
          props.jibun ||
            props.JIBUN ||
            nsdiProps.lnm_lndcgr_smbol ||
            ''
        ).trim();
        const lastChar =
          String(nsdiProps.lndcgr_code_nm || '').slice(0, 1) ||
          jibun.slice(-1);
        const jimokName =
          String(nsdiProps.lndcgr_code_nm || '').trim() ||
          JIMOK_MAP[lastChar] ||
          '대';

        const registryArea = parseFloat(String(nsdiProps.lndpcl_ar || ''));
        const areaSqm =
          !isNaN(registryArea) && registryArea > 0
            ? Math.round(registryArea)
            : Math.max(20, Math.round(areaPx2 / (pxPerMeter * pxPerMeter)));

        const jigaRaw = parseFloat(
          String(nsdiProps.pblntf_pclnd || props.jiga || '')
        );
        const officialPricePerSqm =
          !isNaN(jigaRaw) && jigaRaw > 0 ? Math.round(jigaRaw) : undefined;
        const gosiYear =
          String(nsdiProps.stdr_year || props.gosi_year || '2026').trim() ||
          undefined;

        const landUseSituation =
          String(nsdiProps.lad_use_sittn_nm || '').trim() || undefined;
        const topographyHeight =
          String(nsdiProps.tpgrph_hg_code_nm || '').trim() || undefined;
        const topographyForm =
          String(nsdiProps.tpgrph_frm_code_nm || '').trim() || undefined;
        const roadSide =
          String(nsdiProps.road_side_code_nm || '').trim() || undefined;

        // Skip '도' (road parcel) and '구' (underground street ditch)
        if (lastChar === '도' || lastChar === '구') {
          return;
        }

        if (
          lastChar === '공' ||
          lastChar === '원' ||
          lastChar === '임' ||
          lastChar === '체'
        ) {
          greens.push({
            id: `vw-green-parcel-${idx}`,
            x: cx,
            y: cy,
            points: localPts,
            kind: lastChar === '임' ? 'forest' : 'park',
            name: `${jimokName} (${jibun})`,
          });
          return;
        }

        if (lastChar === '천' || lastChar === '유') {
          greens.push({
            id: `vw-water-parcel-${idx}`,
            x: cx,
            y: cy,
            points: localPts,
            kind: 'water',
            name: `하천/수계 (${jibun})`,
          });
          return;
        }

        const matchedZone = zoningPolygons.find((z) =>
          isPointInPolygon({ x: cx, y: cy }, z.rawPoints)
        );
        const rawPrposZone = String(nsdiProps.prpos_area_1_nm || '').trim();
        const zoningName =
          (rawPrposZone && rawPrposZone !== '지정되지않음'
            ? rawPrposZone
            : undefined) || matchedZone?.uname;
        const zoningCategory =
          matchedZone?.category ||
          (zoningName ? classifyZoningUname(zoningName).category : undefined);

        const containsCenter = isPointInPolygon({ x: 0, y: 0 }, pts);
        const distToCenter = Math.hypot(cx, cy);

        if (
          containsCenter ||
          (distToCenter < 48 &&
            (!targetParcelCandidate ||
              (!targetParcelCandidate.containsCenter &&
                distToCenter < targetParcelCandidate.dist)))
        ) {
          targetParcelCandidate = {
            dist: distToCenter,
            containsCenter,
            points: localPts,
            offset: { x: cx, y: cy },
            areaSqm,
            jibun,
            pnu,
            jimokName,
            zoningName,
            officialPricePerSqm,
            gosiYear,
            landUseSituation,
            topographyHeight,
            topographyForm,
            roadSide,
          };
        }

        parcels.push({
          id: `vw-parcel-${idx}`,
          areaFromRegistry: !isNaN(registryArea) && registryArea > 0,
          pnu,
          x: cx,
          y: cy,
          points: localPts,
          jibun,
          jimok: lastChar || '대',
          jimokName,
          areaSqm,
          zoningName,
          zoningCategory,
          officialPricePerSqm,
          gosiYear,
          landUseSituation,
          topographyHeight,
          topographyForm,
          roadSide,
        });
      });

      // =====================================================================
      // 2. PARSE OFFICIAL KOREAN BUILDINGS (NSDI dt_d198 + VWorld LT_C_SPBD)
      // =====================================================================
      // Combine NSDI dt_d198 (rich registry attributes) and LT_C_SPBD (building names & road addr)
      const spbdNameByCoord = new Array<{
        x: number;
        y: number;
        name: string;
        floors: number;
      }>();

      vworldBldgFeatures.forEach((feat: any) => {
        const rawRing = extractOuterRingFromGeometry(feat.geometry);
        if (!rawRing || rawRing.length < 4) return;
        const ll = normalizeGeoJsonCoordToLatLng(rawRing[0]);
        if (!ll) return;
        const pt = latLngToCanvasOffset(ll.lat, ll.lng, bbox);
        const props = feat.properties || {};
        const nm = String(props.buld_nm || props.bld_nm || '').trim();
        const fl = parseInt(String(props.gro_flo_co || ''), 10) || 0;
        if (nm || fl > 0) {
          spbdNameByCoord.push({ x: pt.x, y: pt.y, name: nm, floors: fl });
        }
      });

      const primaryBldgFeatures =
        nsdiBldgFeatures.length > 0 ? nsdiBldgFeatures : vworldBldgFeatures;
      const secondaryBldgFeatures =
        nsdiBldgFeatures.length > 0 ? vworldBldgFeatures : [];

      const addBuildingFeature = (feat: any, idx: number, isSecondary: boolean) => {
        const rawRing = extractOuterRingFromGeometry(feat.geometry);
        if (!rawRing || rawRing.length < 4) return;

        const pts: GisPoint[] = [];
        rawRing.slice(0, -1).forEach((coord) => {
          const ll = normalizeGeoJsonCoordToLatLng(coord);
          if (ll) {
            pts.push(latLngToCanvasOffset(ll.lat, ll.lng, bbox));
          }
        });
        if (pts.length < 3) return;

        const { cx, cy, w, h, areaPx2, localPts } =
          computeRingBboxCenterAndLocalPts(pts);
        if (Math.hypot(cx, cy) > PLATE_CLIP_RADIUS - 4) return;

        const distToCenter = Math.hypot(cx, cy);
        const props = feat.properties || {};

        // 건물 외곽선으로 대지를 지어내지 않는다 (예전: 건물 ×1.18, 면적 ×1.4, 최소 180㎡ 가짜 대지)
        if (false && !targetParcelCandidate && distToCenter < 28) {
          const areaSqm = Math.max(
            180,
            Math.round((areaPx2 * 1.4) / (pxPerMeter * pxPerMeter))
          );
          targetParcelCandidate = {
            dist: distToCenter,
            containsCenter: true,
            points: localPts.map((p) => ({
              x: +(p.x * 1.18).toFixed(1),
              y: +(p.y * 1.18).toFixed(1),
            })),
            offset: { x: cx, y: cy },
            areaSqm,
            jibun: props.buld_nm || '대상지',
          };
        }

        const dupThresholdPx = Math.min(3.5, Math.max(1.2, pxPerMeter * 2.2));
        if (isSecondary) {
          const isDup = buildings.some(
            (b) => Math.hypot(b.x - cx, b.y - cy) < dupThresholdPx
          );
          if (isDup) return;
        }

        const classified = classifyVWorldBuildingUse(props);
        let useIdx = classified.useIdx;
        if (useIdx === -1) {
          const matchedZone = zoningPolygons.find((z) =>
            isPointInPolygon({ x: cx, y: cy }, z.rawPoints)
          );
          if (matchedZone?.category === 'commercial') useIdx = 1;
          else if (matchedZone?.category === 'industrial') useIdx = 2;
          else if (matchedZone?.category === 'residential') useIdx = 0;
          else useIdx = 4; // 용도 미상 → 기타
        }

        const groFlo = parseInt(
          String(
            props.ground_floor_co ||
              props.gro_flo_co ||
              props.grnd_flr_cnt ||
              ''
          ),
          10
        );
        const undFlo = parseInt(String(props.undgrnd_floor_co || '0'), 10) || 0;
        // 지하철·철도 구조물(역사·고가 선로)은 건물 매스가 아니다 — 지상 층수가 없으면 층수를 지어내 세우지 않고 뺀다
        const bldLabel = `${props.buld_nm || ''} ${props.buld_nm_dc || ''} ${props.bld_nm || ''}`;
        if (/지하철|도시철도|철도|전철|고가/.test(bldLabel) && !(groFlo > 0)) return;
        const floorsEstimated = !(!isNaN(groFlo) && groFlo > 0);
        const floors = floorsEstimated ? (w * h > 900 ? 4 : 2) : groFlo;

        const rawHeight = parseFloat(String(props.buld_hg || ''));
        const heightEstimated = !(!isNaN(rawHeight) && rawHeight > 2) && floorsEstimated;
        const heightMeters =
          !isNaN(rawHeight) && rawHeight > 2
            ? +rawHeight.toFixed(1)
            : +(floors * 3.3).toFixed(1);

        // Extract completion year from use_confm_de or prmisn_de (e.g. "1977-03-22" or "20180510")
        const rawDate = String(
          props.use_confm_de || props.prmisn_de || ''
        ).trim();
        const yearMatch = rawDate.match(/(19\d{2}|20\d{2})/);
        const year = yearMatch ? parseInt(yearMatch[1], 10) : 0;

        const calcFootprintSqm = Math.max(
          18,
          Math.round(areaPx2 / (pxPerMeter * pxPerMeter))
        );
        const rawBildngAr = parseFloat(String(props.buld_bildng_ar || ''));
        const footprintAreaSqm =
          !isNaN(rawBildngAr) && rawBildngAr > 5
            ? +rawBildngAr.toFixed(1)
            : calcFootprintSqm;

        const rawTotAr = parseFloat(String(props.buld_totar || ''));
        const totalFloorAreaSqm =
          !isNaN(rawTotAr) && rawTotAr > 5
            ? +rawTotAr.toFixed(1)
            : +(footprintAreaSqm * floors).toFixed(1);

        const rawPlotAr = parseFloat(String(props.buld_plot_ar || ''));
        const plotAreaSqm =
          !isNaN(rawPlotAr) && rawPlotAr > 10
            ? +rawPlotAr.toFixed(1)
            : +(footprintAreaSqm * 1.65).toFixed(1);

        const rawBcr = parseFloat(String(props.btl_rt || ''));
        const bcrPercent =
          !isNaN(rawBcr) && rawBcr > 0 && rawBcr <= 100
            ? +rawBcr.toFixed(1)
            : +Math.min(90, (footprintAreaSqm / plotAreaSqm) * 100).toFixed(1);

        const rawFar = parseFloat(String(props.measrmt_rt || ''));
        const farPercent =
          !isNaN(rawFar) && rawFar > 0
            ? +rawFar.toFixed(1)
            : +((totalFloorAreaSqm / plotAreaSqm) * 100).toFixed(1);

        const structureName =
          String(props.strct_code_nm || '').trim() ||
          (floors >= 5
            ? '철근콘크리트구조'
            : year >= 2000
            ? '철근콘크리트구조'
            : '조적구조');

        const dwellingUnits =
          useIdx === 0
            ? floors >= 5
              ? Math.max(4, Math.round(totalFloorAreaSqm / 75))
              : Math.max(1, floors)
            : 0;

        // Match building name from LT_C_SPBD if missing in dt_d198
        let bldgName =
          String(props.buld_nm || props.bld_nm || '').trim() || undefined;
        if (!bldgName) {
          const nearSpbd = spbdNameByCoord.find(
            (s) => s.name && Math.hypot(s.x - cx, s.y - cy) < 22
          );
          if (nearSpbd) bldgName = nearSpbd.name;
        }

        const useName =
          classified.useName || USE_NAMES[useIdx] || USE_NAMES[1];

        buildings.push({
          id: `kr-bldg-${idx}-${isSecondary ? 's' : 'p'}`,
          x: cx,
          y: cy,
          w,
          h,
          angle: 0,
          points: localPts,
          useIdx,
          useCategory: mapUseIdxToCategory(useIdx, useName),
          useName,
          detailUseName:
            String(props.detail_prpos_code_nm || '').trim() || undefined,
          floors,
          floorsEstimated,
          undergroundFloors: undFlo,
          heightMeters,
          heightEstimated,
          year,
          useConfirmDate: rawDate || undefined,
          footprintAreaSqm,
          totalFloorAreaSqm,
          plotAreaSqm,
          bcrPercent,
          farPercent,
          dwellingUnits,
          structureName,
          pnu: String(props.pnu || '').trim() || undefined,
          name: bldgName,
        });
      };

      primaryBldgFeatures.forEach((f, idx) => addBuildingFeature(f, idx, false));
      secondaryBldgFeatures.forEach((f, idx) =>
        addBuildingFeature(f, idx, true)
      );

      // =====================================================================
      // 3. PARSE VWORLD ROAD CENTERLINES (LT_L_SPRD) + NGII ROAD CENTERLINES
      // =====================================================================
      vworldRoadFeatures.forEach((feat: any, idx: number) => {
        const lines = extractLineStringsFromGeometry(feat.geometry);
        const props = feat.properties || {};
        const roadName = String(props.rn || props.RN || '').trim() || undefined;
        const roWid = parseFloat(String(props.ro_wid || props.rbp_cn || ''));
        const { tier, widthPx, widthMeters } = classifyKoreanRoadHierarchy(
          roadName,
          roWid
        );

        lines.forEach((lineCoords, lIdx) => {
          const pts: GisPoint[] = [];
          lineCoords.forEach((coord) => {
            const ll = normalizeGeoJsonCoordToLatLng(coord);
            if (ll) {
              pts.push(latLngToCanvasOffset(ll.lat, ll.lng, bbox));
            }
          });
          const clippedSubPaths = clipPolylineToCircle(pts, PLATE_CLIP_RADIUS);
          clippedSubPaths.forEach((subPts, sIdx) => {
            if (subPts.length >= 2) {
              roads.push({
                id: `vw-road-line-${idx}-${lIdx}-${sIdx}`,
                points: subPts,
                tier,
                widthPx,
                widthMeters,
                name: roadName,
              });
            }
          });
        });
      });

      if (roads.length < 5 && ngiiRoadData.roadCenterlines.length > 0) {
        roads.push(...ngiiRoadData.roadCenterlines);
      }

      // =====================================================================
      // 4. PARSE OPENSTREETMAP OVERPASS BBOX ELEMENTS (SUPPLEMENTARY)
      // =====================================================================
      osmElements.forEach((el: any, idx: number) => {
        const tags = el.tags || {};

        if (
          el.type === 'way' &&
          Array.isArray(el.geometry) &&
          el.geometry.length >= 2
        ) {
          const pts: GisPoint[] = el.geometry.map(
            (pt: { lat: number; lon: number }) =>
              latLngToCanvasOffset(pt.lat, pt.lon, bbox)
          );

          if (tags.building) {
            if (pts.length < 3) return;
            // 역사·지붕·다리·선로 구조물은 건물 매스로 세우지 않는다
            if (
              ['train_station', 'transportation', 'roof', 'bridge', 'canopy'].includes(String(tags.building)) ||
              tags.railway || tags.bridge || tags.public_transport === 'station' || tags.public_transport === 'platform'
            ) return;
            const ring =
              pts.length > 3 &&
              pts[0].x === pts[pts.length - 1].x &&
              pts[0].y === pts[pts.length - 1].y
                ? pts.slice(0, -1)
                : pts;

            const { cx, cy, w, h, areaPx2, localPts } =
              computeRingBboxCenterAndLocalPts(ring);
            if (Math.hypot(cx, cy) > PLATE_CLIP_RADIUS - 4) return;

            const dupThresholdPx = Math.min(3.5, Math.max(1.2, pxPerMeter * 2.2));
            const isDup = buildings.some(
              (b) => Math.hypot(b.x - cx, b.y - cy) < dupThresholdPx
            );
            if (isDup) return;

            let useIdx = classifyOsmBuildingUse(tags);
            if (useIdx === -1) useIdx = 4; // 용도 미상 → 기타

            const parsedLevels = parseInt(
              tags['building:levels'] || tags.levels || '',
              10
            );
            const osmFloorsEstimated = !(!isNaN(parsedLevels) && parsedLevels > 0);
            const floors = osmFloorsEstimated ? 2 : parsedLevels;
            const parsedYear = parseInt(tags.start_date || '', 10);
            const year =
              !isNaN(parsedYear) && parsedYear >= 1900 && parsedYear <= new Date().getFullYear()
                ? parsedYear
                : 0;

            const footprintAreaSqm = Math.max(
              20,
              Math.round(areaPx2 / (pxPerMeter * pxPerMeter))
            );
            const totalFloorAreaSqm = footprintAreaSqm * floors;
            const plotAreaSqm = Math.round(footprintAreaSqm * 1.6);

            buildings.push({
              id: `osm-bldg-${el.id || idx}`,
              x: cx,
              y: cy,
              w,
              h,
              angle: 0,
              points: localPts,
              useIdx,
              useCategory: mapUseIdxToCategory(
                useIdx,
                USE_NAMES[useIdx] || USE_NAMES[1]
              ),
              useName: USE_NAMES[useIdx] || USE_NAMES[1],
              floors,
              undergroundFloors: 0,
              heightMeters: +(floors * 3.3).toFixed(1),
              year,
              footprintAreaSqm,
              totalFloorAreaSqm,
              plotAreaSqm,
              bcrPercent: 0,
              farPercent: 0,
              dwellingUnits: 0,
              structureName: '',
              floorsEstimated: osmFloorsEstimated,
              name: tags.name,
            });
          } else if (tags.highway && roads.length < 5) {
            const hw = (tags.highway || '').toLowerCase();
            let tier: RealGisRoad['tier'] = 'local';
            let widthPx = 7;
            if (
              hw.includes('trunk') ||
              hw.includes('primary') ||
              hw.includes('motorway')
            ) {
              tier = 'arterial';
              widthPx = 15;
            } else if (hw.includes('secondary') || hw.includes('tertiary')) {
              tier = 'collector';
              widthPx = 10;
            }

            const clippedSubPaths = clipPolylineToCircle(
              pts,
              PLATE_CLIP_RADIUS
            );
            clippedSubPaths.forEach((subPts, sIdx) => {
              if (subPts.length >= 2) {
                roads.push({
                  id: `osm-road-${el.id || idx}-${sIdx}`,
                  points: subPts,
                  tier,
                  widthPx,
                  widthMeters: tier === 'arterial' ? 25 : 12,
                  name: tags.name,
                });
              }
            });
          } else if (
            tags.leisure === 'park' ||
            tags.landuse === 'grass' ||
            tags.landuse === 'forest' ||
            tags.natural === 'water' ||
            tags.natural === 'wood'
          ) {
            if (pts.length < 3) return;
            const clipped = clipPolygonToCircle(pts, PLATE_CLIP_RADIUS, 36);
            if (clipped.length < 3) return;
            const { cx, cy, localPts } =
              computeRingBboxCenterAndLocalPts(clipped);

            greens.push({
              id: `osm-green-${el.id || idx}`,
              x: cx,
              y: cy,
              points: localPts,
              kind:
                tags.natural === 'water'
                  ? 'water'
                  : tags.landuse === 'forest' || tags.natural === 'wood'
                  ? 'forest'
                  : 'park',
              name:
                tags.name ||
                (tags.natural === 'water' ? '수계/하천' : '공원/녹지'),
            });
          }
        } else if (
          el.type === 'node' &&
          typeof el.lat === 'number' &&
          typeof el.lon === 'number'
        ) {
          const pt = latLngToCanvasOffset(el.lat, el.lon, bbox);
          if (Math.hypot(pt.x, pt.y) > 320) return;

          const isDup = transits.some(
            (t) => Math.hypot(t.x - pt.x, t.y - pt.y) < 34
          );
          if (isDup) return;

          const distMeters = Math.max(
            15,
            Math.round(Math.hypot(pt.x, pt.y) / pxPerMeter)
          );
          const isSubway =
            tags.railway === 'station' || tags.railway === 'subway_entrance';
          transits.push({
            id: `osm-transit-${el.id || idx}`,
            x: pt.x,
            y: pt.y,
            kind: isSubway ? 'subway' : 'bus',
            name: tags.name || (isSubway ? '도시철도역' : '버스 정류장'),
            distMeters,
            walkMinutes: Math.max(1, Math.round(distMeters / 67)),
            categoryLabel: isSubway ? 'SUBWAY / RAIL' : 'BUS STOP',
          });
        }
      });

      // 4B. OSM 편의시설 노드(amenity/shop/tourism)를 POI에 보탬
      const osmCat = (t: any): [RealGisPoiNode['category'], string, RealGisPoiNode['group']] | null => {
        const a = t.amenity, sh = t.shop, tr = t.tourism;
        if (/restaurant|fast_food|food_court/.test(a || '')) return ['food', '음식점', 'biz'];
        if (/cafe|bar|pub|ice_cream/.test(a || '')) return ['cafe', '카페·술집', 'biz'];
        if (/hospital|clinic|doctors|dentist|pharmacy/.test(a || '')) return ['medical', '의료·약국', 'facility'];
        if (/school|kindergarten|college|university|library/.test(a || '')) return ['edu', '교육시설', 'facility'];
        if (/bank|atm/.test(a || '')) return ['finance', '금융·부동산', 'biz'];
        if (/place_of_worship/.test(a || '')) return ['worship', '종교시설', 'facility'];
        if (/townhall|police|post_office|fire_station|community_centre/.test(a || '')) return ['public', '공공기관', 'facility'];
        if (/theatre|cinema|arts_centre/.test(a || '') || /museum|gallery/.test(tr || '')) return ['culture', '문화시설', 'facility'];
        if (/hotel|motel|guest_house|hostel/.test(tr || '')) return ['lodging', '숙박시설', 'biz'];
        if (/hairdresser|beauty|laundry|dry_cleaning/.test(sh || '')) return ['life', '생활서비스', 'biz'];
        if (sh) return ['retail', '소매·마트', 'biz'];
        if (/parking/.test(a || '')) return ['auto', '주차·자동차', 'biz'];
        return null;
      };
      osmElements.forEach((el: any, idx: number) => {
        if (el.type !== 'node' || !el.tags) return;
        const c = osmCat(el.tags);
        if (!c) return;
        const pt = latLngToCanvasOffset(el.lat, el.lon, bbox);
        if (Math.hypot(pt.x, pt.y) > 325) return;
        const name = el.tags['name:ko'] || el.tags.name || c[1];
        const dup = poiNodes.some((p) => {
          const d = Math.hypot(p.x - pt.x, p.y - pt.y);
          return d < 2 || (d < 10 && p.name === name);
        });
        if (dup) return;
        poiNodes.push({
          id: `osm-poi-${el.id || idx}`,
          x: pt.x,
          y: pt.y,
          name,
          group: c[2],
          category: c[0],
          categoryLabelKo: c[1],
          distMeters: Math.max(10, Math.round(Math.hypot(pt.x, pt.y) / pxPerMeter)),
        });
      });

      // 정류장을 못 찾으면 비워 둔다 (도로 위에 가짜 정류장을 만들지 않음)

      const namedRoad =
        roads.find((r) => r.name && r.tier === 'arterial') ||
        roads.find((r) => r.name && r.tier === 'collector') ||
        roads.find((r) => r.name);

      const sortedTransits = [...transits].sort(
        (a, b) => a.distMeters - b.distMeters
      );

      const defaultParcel: GisPoint[] = [
        { x: -34, y: -24 },
        { x: 34, y: -24 },
        { x: 34, y: 24 },
        { x: -34, y: 24 },
      ];

      // 대상 필지: 주소 좌표를 품은 필지 → 없으면 경계까지 가장 가까운 대지(40m 이내, 도로·하천 제외)
      {
        const NON_SITE = /도로|하천|구거|제방|철도|유지/;
        const segDist = (a: GisPoint, b: GisPoint) => {
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const t = Math.max(0, Math.min(1, (-a.x * dx - a.y * dy) / (dx * dx + dy * dy || 1)));
          return Math.hypot(a.x + dx * t, a.y + dy * t);
        };
        let best: RealGisParcel | null = null;
        let bestD = Infinity;
        // 1순위: 주소 지번과 PNU가 같은 필지 (좌표가 옆 도로·구거에 찍혀도 정확히 잡힌다)
        const wantSuffix = pnuSuffixFromAddress(targetAddressByCoord.get(coordKey(lat, lng)));
        const byJibun = wantSuffix
          ? parcels.find((p) => p.pnu && p.pnu.length === 19 && p.pnu.endsWith(wantSuffix) &&
              Math.hypot(p.x, p.y) / pxPerMeter <= 80)
          : undefined;
        for (const p of byJibun ? [byJibun] : parcels) {
          if (p !== byJibun && NON_SITE.test(p.jimokName || '')) continue;
          const w = p.points.map((q) => ({ x: p.x + q.x, y: p.y + q.y }));
          if (w.length < 3) continue;
          let d = isPointInPolygon({ x: 0, y: 0 }, w) ? 0 : Infinity;
          if (d > 0) for (let i = 0; i < w.length; i++) d = Math.min(d, segDist(w[i], w[(i + 1) % w.length]));
          if (d < bestD) {
            bestD = d;
            best = p;
          }
        }
        targetParcelCandidate =
          best && (best === byJibun || bestD / pxPerMeter <= 40)
            ? {
                dist: bestD,
                containsCenter: bestD === 0,
                points: best.points,
                offset: { x: best.x, y: best.y },
                areaSqm: best.areaSqm,
                areaFromRegistry: best.areaFromRegistry,
                jibun: best.jibun,
                pnu: best.pnu,
                jimokName: best.jimokName,
                zoningName: best.zoningName,
                officialPricePerSqm: best.officialPricePerSqm,
                gosiYear: best.gosiYear,
                landUseSituation: best.landUseSituation,
                topographyHeight: best.topographyHeight,
                topographyForm: best.topographyForm,
                roadSide: best.roadSide,
              }
            : null;
      }

      const cand = targetParcelCandidate as {
        dist: number;
        containsCenter: boolean;
        points: GisPoint[];
        offset: GisPoint;
        areaSqm: number;
        areaFromRegistry?: boolean;
        jibun?: string;
        pnu?: string;
        jimokName?: string;
        zoningName?: string;
        officialPricePerSqm?: number;
        gosiYear?: string;
        landUseSituation?: string;
        topographyHeight?: string;
        topographyForm?: string;
        roadSide?: string;
      } | null;
      const targetParcelPolygon = cand?.points || defaultParcel;
      const targetParcelOffset = cand?.offset || { x: 0, y: 0 };
      const targetSiteAreaSqm = cand?.areaSqm || 0; // 0 = 대상 필지를 찾지 못함

      const centerZone =
        zoningPolygons.find((z) =>
          isPointInPolygon(targetParcelOffset, z.rawPoints)
        ) || zoningPolygons[0];

      const hasAnyRealData =
        buildings.length > 0 ||
        roads.length > 0 ||
        parcels.length > 0 ||
        zoningPolygons.length > 0;

      const result: RealSiteGisDataset = {
        lat,
        lng,
        bbox,
        radiusMeters,
        pxPerMeter,
        isRealGisData: hasAnyRealData,
        targetParcelPolygon,
        targetParcelOffset,
        targetSiteAreaSqm,
        targetAreaFromRegistry: !!cand?.areaFromRegistry,
        targetJibun: cand?.jibun,
        targetPnu: cand?.pnu,
        targetJimokName: cand?.jimokName,
        targetZoningName: cand?.zoningName || centerZone?.uname || undefined,
        targetOfficialPricePerSqm: cand?.officialPricePerSqm,
        targetGosiYear: cand?.gosiYear,
        targetLandUseSituation: cand?.landUseSituation,
        targetTopographyHeight: cand?.topographyHeight,
        targetTopographyForm: cand?.topographyForm,
        targetRoadSide: cand?.roadSide,
        buildings: dedupeOverlappingBuildings(buildings),
        loadIssues: [...loadReport.entries()]
          .filter(([, r]) => r.failed > 0)
          .map(([layer, r]) => ({ layer, failed: r.failed, total: r.total })),
        roads,
        roadPolygons,
        parcels,
        greens,
        transits: sortedTransits,
        poiNodes,
        zoningPolygons,
        elevation: elevationData,
        primaryRoadName: namedRoad?.name,
        nearestTransitName: sortedTransits[0]?.name,
        nearestTransitDistM: sortedTransits[0]?.distMeters,
      };

      if (hasAnyRealData) {
        gisCache.set(cacheKey, result);
      }
      return result;
    } catch {
      return createMinimalEmptyGisDataset(lat, lng, radiusMeters, bbox);
    } finally {
      inFlightRequests.delete(cacheKey);
    }
  })();

  inFlightRequests.set(cacheKey, promise);
  return promise;
}

/** 일부만 받은 자료를 버리고 처음부터 다시 받는다 ("다시 불러오기") */
export function reloadRealSiteGisData(
  lat: number,
  lng: number,
  radiusMeters: 250 | 500 | 1000 = 250
): Promise<RealSiteGisDataset> {
  const bbox = computeDefaultCanvasBbox(lat, lng, radiusMeters);
  const cacheKey = `${lat.toFixed(4)}_${lng.toFixed(4)}_${bbox[0].toFixed(4)}_${bbox[2].toFixed(4)}`;
  gisCache.delete(cacheKey);
  return fetchRealSiteGisData(lat, lng, radiusMeters);
}

export function getCachedOrFallbackGisData(
  lat: number,
  lng: number,
  radiusMeters: 250 | 500 | 1000 = 250,
  explicitBbox?: [number, number, number, number]
): RealSiteGisDataset {
  void explicitBbox;
  const bbox = computeDefaultCanvasBbox(lat, lng, radiusMeters);
  const cacheKey = `${lat.toFixed(4)}_${lng.toFixed(4)}_${bbox[0].toFixed(
    4
  )}_${bbox[2].toFixed(4)}`;

  const applyCustomParcels = (base: RealSiteGisDataset): RealSiteGisDataset => {
    const rawList = customParcelsByCoord.get(coordKey(lat, lng));
    if (!rawList || rawList.length === 0) return base;
    const customList = rawList.map((p) => reprojectParcel(p, base.bbox));
    const merged = mergeParcelsIntoTargetSite(customList);
    if (!merged) return base;
    return {
      ...base,
      targetParcelPolygon: merged.polygon,
      targetParcelOffset: merged.offset,
      targetSiteAreaSqm: merged.areaSqm,
      targetAreaFromRegistry: customList.every((p) => p.areaFromRegistry),
      targetSubParcels: customList,
      targetJibun: merged.jibunLabel,
      targetZoningName: merged.zoningName || base.targetZoningName,
      targetOfficialPricePerSqm:
        merged.avgPrice > 0 ? merged.avgPrice : base.targetOfficialPricePerSqm,
      targetJimokName: merged.jimokName || base.targetJimokName,
      targetRoadSide: merged.roadSide || base.targetRoadSide,
      targetTopographyHeight:
        merged.topographyHeight || base.targetTopographyHeight,
      targetTopographyForm: merged.topographyForm || base.targetTopographyForm,
    };
  };

  const existing = gisCache.get(cacheKey);
  if (existing) return applyCustomParcels(existing);

  for (const [k, val] of gisCache.entries()) {
    if (k.startsWith(`${lat.toFixed(4)}_${lng.toFixed(4)}_`)) {
      return applyCustomParcels(val);
    }
  }

  return applyCustomParcels(
    createMinimalEmptyGisDataset(lat, lng, radiusMeters, bbox)
  );
}

function createMinimalEmptyGisDataset(
  lat: number,
  lng: number,
  radiusMeters: number,
  bbox: [number, number, number, number]
): RealSiteGisDataset {
  return {
    lat,
    lng,
    bbox,
    radiusMeters,
    pxPerMeter: 1.8,
    isRealGisData: false,
    targetParcelPolygon: [
      { x: -34, y: -24 },
      { x: 34, y: -24 },
      { x: 34, y: 24 },
      { x: -34, y: 24 },
    ],
    targetParcelOffset: { x: 0, y: 0 },
    targetSiteAreaSqm: 0,
    buildings: [],
    roads: [],
    roadPolygons: [],
    parcels: [],
    greens: [],
    transits: [],
    poiNodes: [],
    zoningPolygons: [],
    elevation: {
      cols: 12,
      rows: 12,
      cells: [],
      minElevM: 12,
      maxElevM: 24,
      avgElevM: 18,
      elevDiffM: 12,
      avgSlopeDeg: 2.4,
      maxSlopeDeg: 6.5,
      isRealNgiiDem: false,
    },
  };
}
