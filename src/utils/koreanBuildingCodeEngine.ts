import { GisPoint, RealSiteGisDataset } from './realGisFetcher';

export type MassTypology =
  | 'block' // 단일 정형 매스
  | 'podium-tower' // 저층 포디움(근생) + 상부 타워
  | 'courtyard' // ㅁ자 중정형 배치
  | 'l-wing' // ㄱ자 남향 마당형 배치
  | 'stepped-solar'; // 정북 일조사선 테라스형

export type BuildingProgramUse =
  | 'mixed' // 복합 (저층 근생 + 상부 업무/주거)
  | 'commercial' // 제1·2종 근린생활·판매시설
  | 'office' // 업무시설 (오피스·사옥)
  | 'residential' // 공동주택 (다세대·연립·도시형생활주택)
  | 'officetel'; // 오피스텔 (준주택)

export const MASS_TYPOLOGY_META: {
  id: MassTypology;
  labelKo: string;
  shortDesc: string;
}[] = [
  {
    id: 'block',
    labelKo: '단일 정형형',
    shortDesc: '대지 형상을 따라 이격 후 수직 적층한 기본 볼륨',
  },
  {
    id: 'podium-tower',
    labelKo: '포디움+타워',
    shortDesc: '1~2층 가로대응 근생 포디움 + 상부 슬림 타워',
  },
  {
    id: 'courtyard',
    labelKo: '중정형 (ㅁ자)',
    shortDesc: '중앙 자연채광·환기 보이드 중정을 품은 중밀도 매스',
  },
  {
    id: 'l-wing',
    labelKo: 'ㄱ자 마당형',
    shortDesc: '남동측 공개공지·마당을 비워 일조와 개방감을 확보',
  },
  {
    id: 'stepped-solar',
    labelKo: '사선 테라스형',
    shortDesc: '10m 초과 층마다 정북 일조사선만큼 단계별 셋백',
  },
];

export const PROGRAM_USE_META: {
  id: BuildingProgramUse;
  labelKo: string;
}[] = [
  { id: 'mixed', labelKo: '복합 (저층 근생 + 상부 업무·주거)' },
  { id: 'commercial', labelKo: '근린생활·상업시설 (꼬마빌딩·상가)' },
  { id: 'office', labelKo: '업무시설 (오피스·사옥)' },
  { id: 'residential', labelKo: '공동주택 (다세대·연립·아파트)' },
  { id: 'officetel', labelKo: '오피스텔 (주거·업무 겸용)' },
];

export interface MunicipalZoningRule {
  municipalityName: string;
  ordinanceRef: string;
  zoningKey: string;
  nationalMaxBcr: number | null;
  nationalMaxFar: number | null;
  ordinanceMaxBcr: number | null;
  ordinanceMaxFar: number | null;
  isResidentialZone: boolean;
}

type BcrFarPair = [number, number];

// 국토의 계획 및 이용에 관한 법률 시행령 제84조·제85조 법정 상한
const NATIONAL_ZONING_LIMITS: Record<string, BcrFarPair> = {
  제1종전용주거지역: [50, 100],
  제2종전용주거지역: [50, 150],
  제1종일반주거지역: [60, 200],
  제2종일반주거지역: [60, 250],
  제3종일반주거지역: [50, 300],
  준주거지역: [70, 500],
  중심상업지역: [90, 1500],
  일반상업지역: [80, 1300],
  근린상업지역: [70, 900],
  유통상업지역: [80, 1100],
  전용공업지역: [70, 300],
  일반공업지역: [70, 350],
  준공업지역: [70, 400],
  보전녹지지역: [20, 80],
  생산녹지지역: [20, 100],
  자연녹지지역: [20, 100],
  계획관리지역: [40, 100],
  생산관리지역: [20, 80],
  보전관리지역: [20, 80],
  농림지역: [20, 80],
  자연환경보전지역: [20, 80],
};

// 대한민국 주요 시·도 및 특례시 도시계획조례 건폐율·용적률 실측 기준표
const MUNICIPAL_ORDINANCE_TABLES: {
  matchKeywords: string[];
  name: string;
  ref: string;
  table: Partial<Record<string, BcrFarPair>>;
}[] = [
  {
    matchKeywords: ['서울특별시', '서울시', '서울 '],
    name: '서울특별시',
    ref: '서울특별시 도시계획조례 제54조·제55조',
    table: {
      제1종전용주거지역: [50, 100],
      제2종전용주거지역: [50, 120],
      제1종일반주거지역: [60, 150],
      제2종일반주거지역: [60, 200],
      제3종일반주거지역: [50, 250],
      준주거지역: [60, 400],
      중심상업지역: [60, 1000],
      일반상업지역: [60, 800],
      근린상업지역: [60, 600],
      유통상업지역: [60, 600],
      전용공업지역: [60, 200],
      일반공업지역: [60, 200],
      준공업지역: [60, 400],
      보전녹지지역: [20, 50],
      생산녹지지역: [20, 50],
      자연녹지지역: [20, 50],
    },
  },
  {
    matchKeywords: ['부산광역시', '부산시', '부산 '],
    name: '부산광역시',
    ref: '부산광역시 도시계획조례 제50조·제51조',
    table: {
      제1종전용주거지역: [50, 80],
      제2종전용주거지역: [50, 120],
      제1종일반주거지역: [60, 180],
      제2종일반주거지역: [60, 220],
      제3종일반주거지역: [50, 280],
      준주거지역: [60, 400],
      중심상업지역: [80, 1300],
      일반상업지역: [70, 1000],
      근린상업지역: [70, 700],
      준공업지역: [70, 400],
      자연녹지지역: [20, 80],
    },
  },
  {
    matchKeywords: ['창원시', '창원 '],
    name: '경상남도 창원특례시',
    ref: '창원시 도시계획조례 제61조·제62조',
    table: {
      제1종전용주거지역: [50, 80],
      제2종전용주거지역: [50, 120],
      제1종일반주거지역: [60, 180],
      제2종일반주거지역: [60, 230],
      제3종일반주거지역: [50, 280],
      준주거지역: [60, 400],
      중심상업지역: [80, 1100],
      일반상업지역: [70, 900],
      근린상업지역: [70, 600],
      일반공업지역: [70, 300],
      준공업지역: [70, 350],
      자연녹지지역: [20, 80],
      계획관리지역: [40, 100],
    },
  },
  {
    matchKeywords: ['인천광역시', '인천시', '인천 '],
    name: '인천광역시',
    ref: '인천광역시 도시계획조례 제64조·제65조',
    table: {
      제1종일반주거지역: [60, 200],
      제2종일반주거지역: [60, 250],
      제3종일반주거지역: [50, 300],
      준주거지역: [65, 500],
      중심상업지역: [80, 1300],
      일반상업지역: [70, 1000],
      근린상업지역: [70, 750],
      준공업지역: [70, 400],
      자연녹지지역: [20, 100],
    },
  },
  {
    matchKeywords: ['대구광역시', '대구시', '대구 '],
    name: '대구광역시',
    ref: '대구광역시 도시계획조례 제74조·제75조',
    table: {
      제1종일반주거지역: [60, 200],
      제2종일반주거지역: [60, 250],
      제3종일반주거지역: [50, 280],
      준주거지역: [60, 400],
      중심상업지역: [80, 1300],
      일반상업지역: [80, 1000],
      근린상업지역: [70, 800],
      준공업지역: [70, 400],
      자연녹지지역: [20, 80],
    },
  },
  {
    matchKeywords: ['대전광역시', '대전시', '대전 '],
    name: '대전광역시',
    ref: '대전광역시 도시계획조례 제54조·제55조',
    table: {
      제1종일반주거지역: [60, 180],
      제2종일반주거지역: [60, 200],
      제3종일반주거지역: [50, 250],
      준주거지역: [65, 400],
      중심상업지역: [80, 1300],
      일반상업지역: [70, 1100],
      근린상업지역: [65, 700],
      자연녹지지역: [20, 80],
    },
  },
  {
    matchKeywords: ['광주광역시'], // '광주시'는 경기도 광주시와 겹쳐 제외
    name: '광주광역시',
    ref: '광주광역시 도시계획조례 제67조·제68조',
    table: {
      제1종일반주거지역: [60, 200],
      제2종일반주거지역: [60, 220],
      제3종일반주거지역: [50, 250],
      준주거지역: [70, 400],
      중심상업지역: [80, 1300],
      일반상업지역: [80, 1000],
      근린상업지역: [70, 800],
      자연녹지지역: [20, 80],
    },
  },
  {
    matchKeywords: ['울산광역시', '울산시', '울산 '],
    name: '울산광역시',
    ref: '울산광역시 도시계획조례 제55조·제56조',
    table: {
      제1종일반주거지역: [60, 200],
      제2종일반주거지역: [60, 250],
      제3종일반주거지역: [50, 280],
      준주거지역: [65, 400],
      중심상업지역: [80, 1200],
      일반상업지역: [70, 900],
      자연녹지지역: [20, 100],
    },
  },
  {
    matchKeywords: ['세종특별자치시', '세종시'],
    name: '세종특별자치시',
    ref: '세종특별자치시 도시계획조례 제62조·제63조',
    table: {
      제1종일반주거지역: [60, 180],
      제2종일반주거지역: [60, 220],
      제3종일반주거지역: [50, 280],
      준주거지역: [60, 400],
      일반상업지역: [70, 900],
      자연녹지지역: [20, 100],
      계획관리지역: [40, 100],
    },
  },
  {
    matchKeywords: ['성남시'],
    name: '경기도 성남시',
    ref: '성남시 도시계획조례 제57조·제58조',
    table: {
      제1종일반주거지역: [60, 180],
      제2종일반주거지역: [60, 220],
      제3종일반주거지역: [50, 280],
      준주거지역: [60, 400],
      일반상업지역: [70, 900],
      자연녹지지역: [20, 100],
    },
  },
  {
    matchKeywords: ['수원시'],
    name: '경기도 수원특례시',
    ref: '수원시 도시계획조례 제62조·제63조',
    table: {
      제1종일반주거지역: [60, 180],
      제2종일반주거지역: [60, 230],
      제3종일반주거지역: [50, 280],
      준주거지역: [60, 400],
      일반상업지역: [70, 1000],
      자연녹지지역: [20, 100],
    },
  },
  {
    matchKeywords: ['제주특별자치도', '제주시', '서귀포시'],
    name: '제주특별자치도',
    ref: '제주특별자치도 도시계획조례 제53조·제54조',
    table: {
      제1종일반주거지역: [60, 180],
      제2종일반주거지역: [60, 230],
      제3종일반주거지역: [50, 280],
      준주거지역: [70, 400],
      일반상업지역: [80, 1000],
      자연녹지지역: [20, 80],
      계획관리지역: [40, 80],
    },
  },
];

export function normalizeCanonicalZoningKey(zoningName: string | undefined | null): string {
  if (!zoningName) return '';
  const z = zoningName.replace(/\s+/g, '');
  for (const key of Object.keys(NATIONAL_ZONING_LIMITS)) {
    const shortKey = key.replace(/지역$/, '');
    if (z.includes(shortKey)) return key;
  }
  if (z.includes('전용주거')) return '제1종전용주거지역';
  if (z.includes('일반주거')) return '제2종일반주거지역';
  if (z.includes('일반상업')) return '일반상업지역';
  if (z.includes('중심상업')) return '중심상업지역';
  if (z.includes('근린상업')) return '근린상업지역';
  if (z.includes('자연녹지')) return '자연녹지지역';
  if (z.includes('계획관리')) return '계획관리지역';
  return '';
}

/**
 * 주소지 시·군·구와 용도지역명을 결합하여 [국토법 시행령 상한] 및 [지자체 도시계획조례 상한]을 동시에 판별
 */
export function resolveMunicipalZoningLimits(
  address: string,
  zoningName: string | undefined | null
): MunicipalZoningRule {
  const zoningKey = normalizeCanonicalZoningKey(zoningName);
  const matchedMuni = MUNICIPAL_ORDINANCE_TABLES.find((m) =>
    m.matchKeywords.some((kw) => address.includes(kw))
  );

  if (!zoningKey) {
    return {
      municipalityName: matchedMuni?.name || '전국 기본',
      ordinanceRef: matchedMuni?.ref || '국토계획법 시행령 제84조·제85조',
      zoningKey: '',
      nationalMaxBcr: null,
      nationalMaxFar: null,
      ordinanceMaxBcr: null,
      ordinanceMaxFar: null,
      isResidentialZone: false,
    };
  }

  const nat = NATIONAL_ZONING_LIMITS[zoningKey] || null;
  const ord = matchedMuni?.table[zoningKey] || nat;
  const isResidentialZone =
    zoningKey.includes('전용주거') || zoningKey.includes('일반주거');

  return {
    municipalityName: matchedMuni?.name || '국토계획법 시행령 기본',
    ordinanceRef: matchedMuni
      ? matchedMuni.ref
      : '국토계획법 시행령 제84조·제85조 (지자체 조례 별도 확인)',
    zoningKey,
    nationalMaxBcr: nat ? nat[0] : null,
    nationalMaxFar: nat ? nat[1] : null,
    ordinanceMaxBcr: ord ? ord[0] : null,
    ordinanceMaxFar: ord ? ord[1] : null,
    isResidentialZone,
  };
}

export interface MassVolumePart {
  id: string;
  label: string;
  points: GisPoint[]; // Local polygon coords relative to siteOffset (in canvas px)
  zBaseM: number;
  zTopM: number;
  floorsCount: number;
  floorAreaSqm: number; // Single-plate area in sqm
  totalPartGfaSqm: number;
  role: 'podium' | 'tower' | 'wing' | 'terrace';
}

function polygonAreaPx2(pts: GisPoint[]): number {
  if (pts.length < 3) return 0;
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const j = (i + 1) % pts.length;
    a += pts[i].x * pts[j].y - pts[j].x * pts[i].y;
  }
  return Math.abs(a) * 0.5;
}

/**
 * 5대 건축 매스 프리셋 볼륨 생성기
 * 단일 매스뿐만 아니라 포디움+타워, ㅁ자 중정(4개 날개 분할로 모든 3D 포맷 완벽 호환), ㄱ자 마당형, 정북 일조사선 테라스형을 생성
 */
export function generateMassingVolumes(options: {
  sitePolygon: GisPoint[];
  siteAreaSqm: number;
  pxPerMeter: number;
  typology: MassTypology;
  floors: number;
  heightMeters: number;
  setbackRatio: number;
  isResidentialZone: boolean;
  rotationDeg?: number;
  offsetXM?: number;
  offsetYM?: number;
}): {
  parts: MassVolumePart[];
  maxFootprintSqm: number;
  aboveGroundGfaSqm: number;
} {
  const {
    sitePolygon,
    siteAreaSqm,
    pxPerMeter,
    typology,
    floors,
    heightMeters,
    setbackRatio,
  } = options;

  if (!sitePolygon || sitePolygon.length < 3 || floors < 1) {
    return { parts: [], maxFootprintSqm: 0, aboveGroundGfaSqm: 0 };
  }

  const pxPerM = Math.max(0.8, pxPerMeter || 1.8);
  const rawSitePxArea = Math.max(1, polygonAreaPx2(sitePolygon));
  const areaScaleToSqm =
    siteAreaSqm > 10 ? siteAreaSqm / rawSitePxArea : 1 / (pxPerM * pxPerM);

  const floorH = Math.max(2.8, heightMeters / Math.max(1, floors));
  const baseScale = Math.max(0.28, Math.min(0.95, 1 - setbackRatio));
  const basePoly = sitePolygon.map((p) => ({
    x: +(p.x * baseScale).toFixed(2),
    y: +(p.y * baseScale).toFixed(2),
  }));

  const parts: MassVolumePart[] = [];

  if (typology === 'block') {
    const fpSqm = Math.round(polygonAreaPx2(basePoly) * areaScaleToSqm);
    parts.push({
      id: 'block_main',
      label: `주동 (${floors}F)`,
      points: basePoly,
      zBaseM: 0,
      zTopM: +(floors * floorH).toFixed(2),
      floorsCount: floors,
      floorAreaSqm: fpSqm,
      totalPartGfaSqm: fpSqm * floors,
      role: 'tower',
    });
  } else if (typology === 'podium-tower') {
    const podiumFloors = Math.min(floors, floors <= 3 ? 1 : 2);
    const towerFloors = Math.max(0, floors - podiumFloors);
    const podiumScale = Math.min(0.92, baseScale * 1.06);
    const podiumPoly = sitePolygon.map((p) => ({
      x: +(p.x * podiumScale).toFixed(2),
      y: +(p.y * podiumScale).toFixed(2),
    }));
    const podiumArea = Math.round(polygonAreaPx2(podiumPoly) * areaScaleToSqm);
    const podiumTopZ = +(podiumFloors * Math.max(3.8, floorH)).toFixed(2);

    parts.push({
      id: 'podium_low',
      label: `포디움 저층부 (1~${podiumFloors}F)`,
      points: podiumPoly,
      zBaseM: 0,
      zTopM: podiumTopZ,
      floorsCount: podiumFloors,
      floorAreaSqm: podiumArea,
      totalPartGfaSqm: podiumArea * podiumFloors,
      role: 'podium',
    });

    if (towerFloors > 0) {
      const towerScale = baseScale * 0.68;
      // Offset tower slightly north-west to open south roof garden
      const towerPoly = sitePolygon.map((p) => ({
        x: +(p.x * towerScale - 1.5 * pxPerM).toFixed(2),
        y: +(p.y * towerScale - 1.5 * pxPerM).toFixed(2),
      }));
      const towerArea = Math.round(polygonAreaPx2(towerPoly) * areaScaleToSqm);
      parts.push({
        id: 'tower_upper',
        label: `타워 상층부 (${podiumFloors + 1}~${floors}F)`,
        points: towerPoly,
        zBaseM: podiumTopZ,
        zTopM: +(podiumTopZ + towerFloors * floorH).toFixed(2),
        floorsCount: towerFloors,
        floorAreaSqm: towerArea,
        totalPartGfaSqm: towerArea * towerFloors,
        role: 'tower',
      });
    }
  } else if (typology === 'courtyard') {
    // Perimeter courtyard split into N clean quad wings around a central open void (42% inner void)
    const innerRatio = 0.44;
    const innerPoly = basePoly.map((p) => ({
      x: +(p.x * innerRatio).toFixed(2),
      y: +(p.y * innerRatio).toFixed(2),
    }));
    const zTop = +(floors * floorH).toFixed(2);
    for (let i = 0; i < basePoly.length; i++) {
      const next = (i + 1) % basePoly.length;
      const quadPts: GisPoint[] = [
        basePoly[i],
        basePoly[next],
        innerPoly[next],
        innerPoly[i],
      ];
      const qArea = Math.max(4, Math.round(polygonAreaPx2(quadPts) * areaScaleToSqm));
      parts.push({
        id: `courtyard_wing_${i + 1}`,
        label: `중정 날개동 ${i + 1}`,
        points: quadPts,
        zBaseM: 0,
        zTopM: zTop,
        floorsCount: floors,
        floorAreaSqm: qArea,
        totalPartGfaSqm: qArea * floors,
        role: 'wing',
      });
    }
  } else if (typology === 'l-wing') {
    // L-shaped massing derived from the bounding box aligned inside the setback site polygon
    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity;
    basePoly.forEach((p) => {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    });
    const w = maxX - minX;
    const h = maxY - minY;
    const barDepthX = w * 0.42;
    const barDepthY = h * 0.42;
    const zTop = +(floors * floorH).toFixed(2);

    // North horizontal bar (east-west, giving south daylight exposure!)
    const northBar: GisPoint[] = [
      { x: +minX.toFixed(1), y: +minY.toFixed(1) },
      { x: +maxX.toFixed(1), y: +minY.toFixed(1) },
      { x: +maxX.toFixed(1), y: +(minY + barDepthY).toFixed(1) },
      { x: +minX.toFixed(1), y: +(minY + barDepthY).toFixed(1) },
    ];
    // West vertical wing (extending south from north bar)
    const westWing: GisPoint[] = [
      { x: +minX.toFixed(1), y: +(minY + barDepthY).toFixed(1) },
      { x: +(minX + barDepthX).toFixed(1), y: +(minY + barDepthY).toFixed(1) },
      { x: +(minX + barDepthX).toFixed(1), y: +maxY.toFixed(1) },
      { x: +minX.toFixed(1), y: +maxY.toFixed(1) },
    ];

    const nArea = Math.max(8, Math.round(polygonAreaPx2(northBar) * areaScaleToSqm));
    const wArea = Math.max(8, Math.round(polygonAreaPx2(westWing) * areaScaleToSqm));

    parts.push({
      id: 'lwing_north',
      label: `남향 주동 (${floors}F)`,
      points: northBar,
      zBaseM: 0,
      zTopM: zTop,
      floorsCount: floors,
      floorAreaSqm: nArea,
      totalPartGfaSqm: nArea * floors,
      role: 'wing',
    });
    parts.push({
      id: 'lwing_west',
      label: `서측 날개동 (${Math.max(1, floors - 1)}F)`,
      points: westWing,
      zBaseM: 0,
      zTopM: +(Math.max(1, floors - 1) * floorH).toFixed(2),
      floorsCount: Math.max(1, floors - 1),
      floorAreaSqm: wArea,
      totalPartGfaSqm: wArea * Math.max(1, floors - 1),
      role: 'wing',
    });
  } else if (typology === 'stepped-solar') {
    // Floor-by-floor stepped terrace respecting Korean North Solar Slant (10m below: 1.5m, above 10m: H/2)
    const northY = Math.min(...sitePolygon.map((p) => p.y));
    const southY = Math.max(...sitePolygon.map((p) => p.y));
    const depthPx = Math.max(12, southY - northY);

    for (let f = 0; f < floors; f++) {
      const z0 = +(f * floorH).toFixed(2);
      const z1 = +((f + 1) * floorH).toFixed(2);
      const reqNorthSetbackM = z1 <= 10 ? 1.5 : z1 * 0.5;
      const cutPx = Math.max(0, (reqNorthSetbackM - 1.5) * pxPerM);
      const cutNorthY = Math.min(southY - depthPx * 0.25, northY * baseScale + cutPx);

      const floorPoly = basePoly.map((p) => ({
        x: p.x,
        y: +(p.y < cutNorthY ? cutNorthY : p.y).toFixed(2),
      }));
      const flArea = Math.max(10, Math.round(polygonAreaPx2(floorPoly) * areaScaleToSqm));

      parts.push({
        id: `terrace_f${f + 1}`,
        label: `${f + 1}F 테라스층`,
        points: floorPoly,
        zBaseM: z0,
        zTopM: z1,
        floorsCount: 1,
        floorAreaSqm: flArea,
        totalPartGfaSqm: flArea,
        role: 'terrace',
      });
    }
  }

  // Apply optional architectural rotation & meter translation (ΔX East-West, ΔY North-South)
  const rotRad = ((options.rotationDeg || 0) * Math.PI) / 180;
  const cosR = Math.cos(rotRad);
  const sinR = Math.sin(rotRad);
  const dxPx = (options.offsetXM || 0) * pxPerM;
  const dyPx = (options.offsetYM || 0) * pxPerM;

  if (Math.abs(rotRad) > 0.001 || Math.abs(dxPx) > 0.05 || Math.abs(dyPx) > 0.05) {
    parts.forEach((part) => {
      part.points = part.points.map((pt) => ({
        x: +(pt.x * cosR - pt.y * sinR + dxPx).toFixed(2),
        y: +(pt.x * sinR + pt.y * cosR + dyPx).toFixed(2),
      }));
    });
  }

  // Max ground footprint = sum of ground-touching parts (zBaseM === 0)
  const groundFootprint = parts
    .filter((pt) => pt.zBaseM === 0)
    .reduce((acc, pt) => acc + pt.floorAreaSqm, 0);
  const aboveGroundGfaSqm = parts.reduce((acc, pt) => acc + pt.totalPartGfaSqm, 0);

  return {
    parts,
    maxFootprintSqm: Math.max(1, groundFootprint),
    aboveGroundGfaSqm: Math.max(1, aboveGroundGfaSqm),
  };
}

export interface ParkingAndFeasibilityResult {
  // 주차·코어·지하층 법규 산출
  parkingRuleLabel: string;
  requiredParkingSpaces: number;
  disabledParkingSpaces: number;
  evChargingSpaces: number;
  basementFloors: number;
  basementFootprintSqm: number;
  basementGfaSqm: number;
  totalGrossGfaSqm: number; // 지상 + 지하 합계
  elevatorCount: number;
  coreRatioPercent: number;
  netLeasableSqm: number;

  // 건축법 제42조 대지의 조경 & 제43조 공개공지 의무 판정
  landscapeRequiredRatioPct: number;
  landscapeRequiredSqm: number;
  publicOpenSpaceRequired: boolean;
  publicOpenSpaceRatioPct: number;
  publicOpenSpaceSqm: number;
  publicOpenSpaceNote: string;

  // 개략 사업수지 (단위: 억원)
  estimatedLandCostEok: number;
  estimatedHardCostEok: number;
  estimatedSoftCostEok: number;
  totalProjectCostEok: number;
  estimatedExitValueEok: number;
  estimatedProfitEok: number;
  roiPercent: number;
  annualRentYieldPercent: number;
}

/**
 * 주차장법·지자체 부설주차장 조례 + 승강기/코어 + 개략 사업수지 자동 산출
 */
export function computeParkingAndFeasibility(params: {
  address: string;
  siteAreaSqm: number;
  footprintSqm: number;
  aboveGroundGfaSqm: number;
  floors: number;
  programUse: BuildingProgramUse;
  officialLandPricePerSqm: number; // 공시지가 (원/㎡)
  marketLandMultiplier?: number; // 공시지가 대비 실거래 현실화 배수 (기본 1.8배)
  constructionCostPerPyeongManwon?: number; // 지상 평당 공사비 (만원, 기본 750)
  saleValuePerPyeongManwon?: number; // 전용/공급 평당 분양·매각가 (만원, 기본 2400)
}): ParkingAndFeasibilityResult {
  const {
    address,
    siteAreaSqm,
    aboveGroundGfaSqm,
    floors,
    programUse,
    officialLandPricePerSqm,
    marketLandMultiplier = 1.8,
    constructionCostPerPyeongManwon = 750,
    saleValuePerPyeongManwon = 2400,
  } = params;

  const isSeoul = address.includes('서울');
  const isMetro =
    isSeoul ||
    ['부산', '인천', '대구', '대전', '광주', '울산', '세종', '창원', '성남', '수원'].some((k) =>
      address.includes(k)
    );

  // 1. 지자체 부설주차장 설치기준 (시설면적 ㎡당 1대)
  let sqmPerCar = 150;
  let parkingRuleLabel = '주차장법 시행령 (시설면적 150㎡당 1대)';

  if (programUse === 'commercial') {
    sqmPerCar = isSeoul ? 134 : isMetro ? 150 : 200;
    parkingRuleLabel = isSeoul
      ? '서울시 주차장조례 (근생 134㎡당 1대)'
      : isMetro
      ? '광역시·특례시 조례 (근생 150㎡당 1대)'
      : '시·군 표준조례 (근생 200㎡당 1대)';
  } else if (programUse === 'office') {
    sqmPerCar = isSeoul ? 100 : isMetro ? 120 : 150;
    parkingRuleLabel = isSeoul
      ? '서울시 주차장조례 (업무시설 100㎡당 1대)'
      : `지자체 조례 (업무시설 ${sqmPerCar}㎡당 1대)`;
  } else if (programUse === 'residential') {
    sqmPerCar = isSeoul ? 75 : 85; // 전용 60~85㎡ 세대당 약 1~1.2대 환산
    parkingRuleLabel = `주택건설기준·지자체 조례 (약 ${sqmPerCar}㎡당 1대, 세대당 1대↑)`;
  } else if (programUse === 'officetel') {
    sqmPerCar = isSeoul ? 75 : 85;
    parkingRuleLabel = `오피스텔 설치기준 (전용면적 기준 호당 0.8~1.0대 환산)`;
  } else {
    // mixed (저층 근생 30% + 상부 업무/주거 70%)
    sqmPerCar = isSeoul ? 110 : isMetro ? 125 : 145;
    parkingRuleLabel = isSeoul
      ? '서울시 복합용도 가중기준 (약 110㎡당 1대)'
      : `복합용도 부설주차장 가중기준 (약 ${sqmPerCar}㎡당 1대)`;
  }

  const rawSpaces = aboveGroundGfaSqm / sqmPerCar;
  const requiredParkingSpaces =
    aboveGroundGfaSqm < 150 ? 0 : Math.max(1, Math.ceil(rawSpaces));
  const disabledParkingSpaces =
    requiredParkingSpaces >= 10 ? Math.max(1, Math.ceil(requiredParkingSpaces * 0.03)) : 0;
  const evChargingSpaces =
    requiredParkingSpaces >= 50 ? Math.max(1, Math.ceil(requiredParkingSpaces * 0.05)) : 0;

  // 지상 자주식 필로티 가능 대수 (소규모 대지 4대 이하일 때만 지상 수용, 그 이상은 지하주차장 굴토)
  const surfaceSpots = requiredParkingSpaces <= 5 ? requiredParkingSpaces : 2;
  const undergroundSpotsNeeded = Math.max(0, requiredParkingSpaces - surfaceSpots);
  const basementFootprintSqm = Math.round(siteAreaSqm * 0.72); // 흙막이 가시설 이격 후 지하 굴토율 72%
  const spotsPerBasementFloor = Math.max(
    1,
    Math.floor(basementFootprintSqm / 34) // 1대당 차로·램프·코어 포함 34㎡
  );
  const basementFloors =
    undergroundSpotsNeeded === 0
      ? 0
      : Math.min(6, Math.ceil(undergroundSpotsNeeded / spotsPerBasementFloor));
  const basementGfaSqm = basementFloors * basementFootprintSqm;
  const totalGrossGfaSqm = aboveGroundGfaSqm + basementGfaSqm;

  // 건축법 제64조 승용승강기 대수 및 코어 전용률
  let elevatorCount = floors >= 6 ? 1 : 1; // 실무상 4~5층 이상 신축도 장애인/임대성 위해 1대 기본 반영, 6층·2000㎡ 초과 법정 산식 적용
  if (floors >= 6 && aboveGroundGfaSqm > 3000) {
    elevatorCount = 1 + Math.ceil((aboveGroundGfaSqm - 3000) / 2000);
  } else if (floors <= 2 && aboveGroundGfaSqm < 400) {
    elevatorCount = 0;
  }

  const coreRatioPercent =
    floors <= 3 ? 16 : floors <= 7 ? 20 : floors <= 15 ? 24 : 27;
  const netLeasableSqm = Math.round(
    aboveGroundGfaSqm * (1 - coreRatioPercent / 100)
  );

  // 건축법 제42조 대지의 조경 의무 (대지 200㎡ 이상 시 연면적 규모별 5% / 10% / 15%)
  const landscapeRequiredRatioPct =
    siteAreaSqm < 200
      ? 0
      : totalGrossGfaSqm >= 2000
      ? 15
      : totalGrossGfaSqm >= 1000
      ? 10
      : 5;
  const landscapeRequiredSqm = Math.round(
    (siteAreaSqm * landscapeRequiredRatioPct) / 100
  );

  // 건축법 제43조 및 시행령 제27조의2 공개공지 등 확보 의무 (업무·판매·숙박·복합 바닥면적 합계 5,000㎡ 이상)
  const isPublicOpenSpaceUse = programUse !== 'residential';
  const publicOpenSpaceRequired =
    isPublicOpenSpaceUse && aboveGroundGfaSqm >= 5000;
  const publicOpenSpaceRatioPct = publicOpenSpaceRequired
    ? aboveGroundGfaSqm >= 10000
      ? 8
      : 5
    : 0;
  const publicOpenSpaceSqm = Math.round(
    (siteAreaSqm * publicOpenSpaceRatioPct) / 100
  );
  const publicOpenSpaceNote = publicOpenSpaceRequired
    ? `의무 대상 (바닥합계 5,000㎡↑: 대지의 ${publicOpenSpaceRatioPct}% = ${publicOpenSpaceSqm.toLocaleString()}㎡ 확보 · 조례 용적률·높이 최대 1.2배 완화 가능)`
    : '해당 없음 (대상용도 바닥면적 합계 5,000㎡ 미만)';

  // 2. 개략 사업수지 (단위: 억원, 1평 = 3.3058㎡)
  const PYEONG = 3.305785;
  const effectiveLandPriceSqm =
    officialLandPricePerSqm > 0
      ? officialLandPricePerSqm * marketLandMultiplier
      : isSeoul
      ? 14_000_000
      : isMetro
      ? 4_800_000
      : 2_200_000;

  const estimatedLandCostEok = +(
    (siteAreaSqm * effectiveLandPriceSqm) /
    100_000_000
  ).toFixed(2);

  const abovePyeong = aboveGroundGfaSqm / PYEONG;
  const belowPyeong = basementGfaSqm / PYEONG;
  // 지하층 토목·흙막이 할증 1.32배 반영
  const hardCostManwon =
    abovePyeong * constructionCostPerPyeongManwon +
    belowPyeong * (constructionCostPerPyeongManwon * 1.32);
  const estimatedHardCostEok = +(hardCostManwon / 10_000).toFixed(2);
  const estimatedSoftCostEok = +(
    estimatedHardCostEok * 0.12 +
    estimatedLandCostEok * 0.046
  ).toFixed(2); // 설계·감리·인허가 12% + 취득세 4.6%

  const totalProjectCostEok = +(
    estimatedLandCostEok +
    estimatedHardCostEok +
    estimatedSoftCostEok
  ).toFixed(2);

  const estimatedExitValueEok = +(
    (abovePyeong * saleValuePerPyeongManwon) /
    10_000
  ).toFixed(2);
  const estimatedProfitEok = +(
    estimatedExitValueEok - totalProjectCostEok
  ).toFixed(2);
  const roiPercent =
    totalProjectCostEok > 0
      ? +((estimatedProfitEok / totalProjectCostEok) * 100).toFixed(1)
      : 0;
  const annualRentYieldPercent =
    totalProjectCostEok > 0
      ? +(
          ((estimatedExitValueEok * 0.048) / totalProjectCostEok) *
          100
        ).toFixed(2)
      : 0;

  return {
    parkingRuleLabel,
    requiredParkingSpaces,
    disabledParkingSpaces,
    evChargingSpaces,
    basementFloors,
    basementFootprintSqm,
    basementGfaSqm,
    totalGrossGfaSqm,
    elevatorCount,
    coreRatioPercent,
    netLeasableSqm,
    landscapeRequiredRatioPct,
    landscapeRequiredSqm,
    publicOpenSpaceRequired,
    publicOpenSpaceRatioPct,
    publicOpenSpaceSqm,
    publicOpenSpaceNote,
    estimatedLandCostEok,
    estimatedHardCostEok,
    estimatedSoftCostEok,
    totalProjectCostEok,
    estimatedExitValueEok,
    estimatedProfitEok,
    roiPercent,
    annualRentYieldPercent,
  };
}

export interface DesignAlternativeSpec {
  id: 'alt-a' | 'alt-b' | 'alt-c';
  title: string;
  typology: MassTypology;
  programUse: BuildingProgramUse;
  floors: number;
  heightMeters: number;
  setbackRatio: number;
  rotationDeg?: number;
  offsetXM?: number;
  offsetYM?: number;
}

/**
 * 대상지의 조례 건폐율·용적률에 맞춘 초기 3대 비교 대안(Alt A / B / C) 자동 생성
 */
export function buildDefaultDesignAlternatives(
  rule: MunicipalZoningRule
): DesignAlternativeSpec[] {
  const maxBcr = rule.ordinanceMaxBcr || 60;
  const maxFar = rule.ordinanceMaxFar || 200;

  // Alt A: 조례 건폐율에 맞춘 안정적 중저층 정형안
  const altASetback = Math.max(0.1, +(1 - Math.sqrt((maxBcr * 0.92) / 100)).toFixed(2));
  const altAFloors = Math.max(3, Math.min(15, Math.floor(maxFar / Math.max(30, maxBcr * 0.92))));

  // Alt B: 저층 상업 포디움 + 상부 슬림 타워 복합안
  const altBFloors = Math.max(altAFloors + 2, Math.min(25, Math.round(altAFloors * 1.35)));

  // Alt C: 정북 일조사선 테라스 / 중정 친환경안
  const altCTypology: MassTypology = rule.isResidentialZone
    ? 'stepped-solar'
    : 'courtyard';
  const altCFloors = Math.max(4, altAFloors + 1);

  return [
    {
      id: 'alt-a',
      title: 'Alt A · 정형 조례밀도안',
      typology: 'block',
      programUse: 'mixed',
      floors: altAFloors,
      heightMeters: +(altAFloors * 3.5).toFixed(1),
      setbackRatio: altASetback,
    },
    {
      id: 'alt-b',
      title: 'Alt B · 포디움+타워 복합안',
      typology: 'podium-tower',
      programUse: 'mixed',
      floors: altBFloors,
      heightMeters: +(altBFloors * 3.5).toFixed(1),
      setbackRatio: Math.max(0.08, +(altASetback - 0.04).toFixed(2)),
    },
    {
      id: 'alt-c',
      title: rule.isResidentialZone
        ? 'Alt C · 사선 테라스 일조안'
        : 'Alt C · 중정 보이드 친환경안',
      typology: altCTypology,
      programUse: rule.isResidentialZone ? 'residential' : 'office',
      floors: altCFloors,
      heightMeters: +(altCFloors * 3.4).toFixed(1),
      setbackRatio: Math.max(0.1, altASetback),
      rotationDeg: 0,
      offsetXM: 0,
      offsetYM: 0,
    },
  ];
}

function escapeCsvCell(val: string | number | undefined | null): string {
  if (val === undefined || val === null) return '';
  const s = String(val);
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/**
 * 반경 내 전체 건축물대장 및 연속지적 필지 속성을 한글 깨짐 없는 UTF-8 BOM `.CSV` (엑셀 호환) 문자열로 추출
 */
export function generateSiteLedgersCsv(
  gis: RealSiteGisDataset,
  address: string
): { buildingsCsv: string; parcelsCsv: string } {
  const bRows: string[] = [
    '\uFEFF' +
      [
        '순번',
        '대상지기준주소',
        '건물명',
        '주용도',
        '용도분류',
        '지상층수(F)',
        '지하층수(F)',
        '높이(m)',
        '건축면적(㎡)',
        '연면적(㎡)',
        '건폐율(%)',
        '용적률(%)',
        '사용승인연도',
        '세대수',
        '주구조',
      ].join(','),
  ];

  gis.buildings.forEach((b, idx) => {
    bRows.push(
      [
        idx + 1,
        escapeCsvCell(address),
        escapeCsvCell(b.name || ''),
        escapeCsvCell(b.useName || '미상'),
        escapeCsvCell(b.useCategory),
        b.floors || '',
        b.undergroundFloors || 0,
        b.heightMeters || '',
        b.footprintAreaSqm || '',
        b.totalFloorAreaSqm || '',
        b.bcrPercent || '',
        b.farPercent || '',
        b.year || '',
        b.dwellingUnits ?? '',
        escapeCsvCell(b.structureName || ''),
      ].join(',')
    );
  });

  const pRows: string[] = [
    '\uFEFF' +
      [
        '순번',
        '지번',
        '지목',
        '공부면적(㎡)',
        '환산평수(평)',
        '법정용도지역',
        '개별공시지가(원/㎡)',
        '평당공시지가(만원)',
        '도로접면',
        '지형고저',
        '지형형상',
        'PNU코드',
      ].join(','),
  ];

  gis.parcels.forEach((p, idx) => {
    const pyeong = +(p.areaSqm / 3.305785).toFixed(1);
    const pyeongPriceManwon =
      p.officialPricePerSqm && p.officialPricePerSqm > 0
        ? Math.round((p.officialPricePerSqm * 3.305785) / 10000)
        : '';
    pRows.push(
      [
        idx + 1,
        escapeCsvCell(p.jibun),
        escapeCsvCell(p.jimok),
        p.areaSqm,
        pyeong,
        escapeCsvCell(p.zoningName || gis.targetZoningName || ''),
        p.officialPricePerSqm || '',
        pyeongPriceManwon,
        escapeCsvCell(p.roadSide || ''),
        escapeCsvCell(p.topographyHeight || ''),
        escapeCsvCell(p.topographyForm || ''),
        escapeCsvCell(p.pnu || ''),
      ].join(',')
    );
  });

  return {
    buildingsCsv: bRows.join('\r\n'),
    parcelsCsv: pRows.join('\r\n'),
  };
}

export interface RoadFrontageCheckResult {
  status: 'ok' | 'setback-warning' | 'blind-lot-risk' | 'unknown';
  statusLabel: string;
  requiredRoadWidthM: number; // 4m (연면적 2,000㎡ 이상 시 6m)
  requiredFrontageM: number; // 2m (연면적 2,000㎡ 이상 시 4m)
  detectedRoadName: string;
  estimatedRoadWidthM: number | null;
  estimatedFrontageLengthM: number | null;
  minDistanceToRoadM: number | null;
  cadastralRoadSide: string; // VWorld 토지특성 도로접면 (예: 중로한면, 소로각지, 세로(가), 맹지)
  advisoryNote: string;
}

function pointToSegmentDist(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

/**
 * 건축법 제44조(대지와 도로의 관계)·제46조(건축선의 지정) 및 시행령 제28조 자동 검토
 * - 연면적 합계 2,000㎡ 미만: 너비 4m 이상 도로에 2m 이상 접도 의무
 * - 연면적 합계 2,000㎡ 이상: 너비 6m 이상 도로에 4m 이상 접도 의무
 */
export function evaluateRoadFrontageCode(params: {
  gis: RealSiteGisDataset;
  sitePolygon: GisPoint[];
  siteOffset: GisPoint;
  totalGrossGfaSqm: number;
  cadastralRoadSide?: string;
}): RoadFrontageCheckResult {
  const { gis, sitePolygon, siteOffset, totalGrossGfaSqm, cadastralRoadSide } = params;
  const isLargeBuilding = totalGrossGfaSqm >= 2000;
  const requiredRoadWidthM = isLargeBuilding ? 6 : 4;
  const requiredFrontageM = isLargeBuilding ? 4 : 2;
  const pxPerM = Math.max(0.4, gis.pxPerMeter || 1.8);

  const roadSideLabel = (cadastralRoadSide || '').trim();

  if (sitePolygon.length < 3 || (!gis.roads.length && !roadSideLabel)) {
    return {
      status: 'unknown',
      statusLabel: '도로 자료 확인 필요',
      requiredRoadWidthM,
      requiredFrontageM,
      detectedRoadName: '미확인',
      estimatedRoadWidthM: null,
      estimatedFrontageLengthM: null,
      minDistanceToRoadM: null,
      cadastralRoadSide: roadSideLabel || '미상',
      advisoryNote: `건축법 제44조에 따라 너비 ${requiredRoadWidthM}m 이상 도로에 ${requiredFrontageM}m 이상 접해야 합니다.`,
    };
  }

  // World-space site vertices (canvas pixel coords centered at 0,0)
  const worldSitePts = sitePolygon.map((pt) => ({
    x: siteOffset.x + pt.x,
    y: siteOffset.y + pt.y,
  }));

  let minDistM = Infinity;
  let bestRoadWidthM = 0;
  let bestRoadName = '';

  const tierWidthFallback: Record<string, number> = {
    arterial: 20,
    collector: 12,
    local: 8,
    alley: 4,
  };

  for (const r of gis.roads) {
    if (!r.points || r.points.length < 2) continue;
    const rWidthM =
      r.widthMeters && r.widthMeters > 0
        ? r.widthMeters
        : r.widthPx
        ? +(r.widthPx / pxPerM).toFixed(1)
        : tierWidthFallback[r.tier] || 6;

    for (let i = 0; i < r.points.length - 1; i++) {
      const a = r.points[i];
      const b = r.points[i + 1];
      for (const sp of worldSitePts) {
        const centerDistM = pointToSegmentDist(sp.x, sp.y, a.x, a.y, b.x, b.y) / pxPerM;
        const edgeGapM = Math.max(0, centerDistM - rWidthM * 0.5);
        if (edgeGapM < minDistM) {
          minDistM = edgeGapM;
          bestRoadWidthM = rWidthM;
          bestRoadName = r.name || (r.tier === 'arterial' ? '간선도로' : r.tier === 'collector' ? '집산도로' : '국지·이면도로');
        } else if (edgeGapM <= 4.5 && rWidthM > bestRoadWidthM) {
          bestRoadWidthM = rWidthM;
          if (r.name) bestRoadName = r.name;
        }
      }
    }
  }

  // Estimate abutting frontage length along site perimeter segments within 5.5m of any road edge
  let abuttingLenM = 0;
  for (let i = 0; i < worldSitePts.length; i++) {
    const p0 = worldSitePts[i];
    const p1 = worldSitePts[(i + 1) % worldSitePts.length];
    const edgeLenM = Math.hypot(p1.x - p0.x, p1.y - p0.y) / pxPerM;
    const midX = (p0.x + p1.x) * 0.5;
    const midY = (p0.y + p1.y) * 0.5;

    let nearRoad = false;
    for (const r of gis.roads) {
      if (!r.points || r.points.length < 2) continue;
      const rWidthM =
        r.widthMeters && r.widthMeters > 0
          ? r.widthMeters
          : tierWidthFallback[r.tier] || 6;
      for (let j = 0; j < r.points.length - 1; j++) {
        const dM =
          pointToSegmentDist(midX, midY, r.points[j].x, r.points[j].y, r.points[j + 1].x, r.points[j + 1].y) /
            pxPerM -
          rWidthM * 0.5;
        if (dM <= 5.5) {
          nearRoad = true;
          break;
        }
      }
      if (nearRoad) break;
    }
    if (nearRoad) abuttingLenM += edgeLenM;
  }

  // Refine road width from official VWorld cadastral `roadSide` if available
  if (roadSideLabel) {
    if (roadSideLabel.includes('광로')) bestRoadWidthM = Math.max(bestRoadWidthM, 25);
    else if (roadSideLabel.includes('대로')) bestRoadWidthM = Math.max(bestRoadWidthM, 20);
    else if (roadSideLabel.includes('중로')) bestRoadWidthM = Math.max(bestRoadWidthM, 12);
    else if (roadSideLabel.includes('소로')) bestRoadWidthM = Math.max(bestRoadWidthM, 8);
    else if (roadSideLabel.includes('세로')) bestRoadWidthM = bestRoadWidthM > 0 ? Math.min(bestRoadWidthM, 4) : 3.5;
  }

  const finalMinDistM = Number.isFinite(minDistM) ? +minDistM.toFixed(1) : null;
  const finalRoadWidthM = bestRoadWidthM > 0 ? +bestRoadWidthM.toFixed(1) : null;
  const finalFrontageM = abuttingLenM > 0 ? +abuttingLenM.toFixed(1) : null;

  // Determine legal status
  if (roadSideLabel.includes('맹지') || (finalMinDistM !== null && finalMinDistM > 12 && !roadSideLabel)) {
    return {
      status: 'blind-lot-risk',
      statusLabel: '맹지 위험 (접도 미달 주의)',
      requiredRoadWidthM,
      requiredFrontageM,
      detectedRoadName: bestRoadName || '인접 도로 미감지',
      estimatedRoadWidthM: finalRoadWidthM,
      estimatedFrontageLengthM: finalFrontageM ?? 0,
      minDistanceToRoadM: finalMinDistM,
      cadastralRoadSide: roadSideLabel || '미상',
      advisoryNote: `건축법 제44조상 ${requiredRoadWidthM}m 도로에 ${requiredFrontageM}m 이상 접해야 건축 가능합니다. 지적도·이해관계인 도로지정 승낙 여부를 확인하세요.`,
    };
  }

  if (
    roadSideLabel.includes('세로') ||
    (finalRoadWidthM !== null && finalRoadWidthM < requiredRoadWidthM) ||
    (finalFrontageM !== null && finalFrontageM > 0 && finalFrontageM < requiredFrontageM)
  ) {
    return {
      status: 'setback-warning',
      statusLabel: isLargeBuilding
        ? '대형건축물 6m도로·4m접도 확인'
        : '건축선 후퇴 주의 (4m 미달 세로)',
      requiredRoadWidthM,
      requiredFrontageM,
      detectedRoadName: bestRoadName || '이면 세로',
      estimatedRoadWidthM: finalRoadWidthM,
      estimatedFrontageLengthM: finalFrontageM,
      minDistanceToRoadM: finalMinDistM,
      cadastralRoadSide: roadSideLabel || '세로 추정',
      advisoryNote: isLargeBuilding
        ? `연면적 2,000㎡ 이상은 너비 6m 이상 도로에 4m 이상 접해야 합니다 (시행령 제28조). 전면도로 실측 폭원을 확인하세요.`
        : `소요너비(4m) 미달 도로 접면 시 건축법 제46조에 따라 도로 중심선에서 2m 후퇴선이 건축선이 되어 대지면적에서 공제됩니다.`,
    };
  }

  return {
    status: 'ok',
    statusLabel: '접도 기준 적합',
    requiredRoadWidthM,
    requiredFrontageM,
    detectedRoadName: bestRoadName || '전면도로',
    estimatedRoadWidthM: finalRoadWidthM,
    estimatedFrontageLengthM: finalFrontageM,
    minDistanceToRoadM: finalMinDistM,
    cadastralRoadSide: roadSideLabel || '접도 양호',
    advisoryNote: `건축법 제44조 기준(${requiredRoadWidthM}m 도로에 ${requiredFrontageM}m 이상 접도) 충족 양호`,
  };
}
