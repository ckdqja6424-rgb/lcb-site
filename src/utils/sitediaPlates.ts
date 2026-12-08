import { fabric } from 'fabric';
import { FabricDiagramObject } from '../types/diagram';
import {
  createFlowArrow,
  createLandmarkPin,
  createNoiseSource,
  createNorthArrow,
  createPolygonZone,
  createSunPathArc,
  createTextLabel,
  createViewCone,
  createWindVector,
} from './diagramElements';
import {
  RealGisBuilding,
  RealSiteGisDataset,
  RealGisParcel,
  getCachedOrFallbackGisData,
  isPointInPolygon,
} from './realGisFetcher';
import { sunPosition, shadowOffsetMeters, WINTER_SOLSTICE_DOY, SUMMER_SOLSTICE_DOY } from './solar';
import { computeWalkshed, splitEdgeByBands, walkshedLegendLabels, WALK_BAND_COLORS, WALK_SPEED_M_PER_MIN } from './walkIsochrone';

export type SiteDiaPlateId =
  | 'oma-axon-mass'
  | 'building-use'
  | 'building-height'
  | 'building-age'
  | 'figure-ground'
  | 'land-zoning'
  | 'cadastral-parcel'
  | 'road-hierarchy'
  | 'transit-walk'
  | 'green-network'
  | 'topography-slope'
  | 'sun-shadow'
  | 'wind-rose'
  | 'void-ground'
  | 'building-footprint'
  | 'building-density'
  | 'terrain-slope'
  | 'land-price'
  | 'land-use-status'
  | 'road-frontage'
  | 'parcel-shape'
  | 'amenity-poi'
  | 'nolli-map';

export type PlateFrameShape = 'circle' | 'square';

export interface LegendItem {
  label: string;
  color: string;
  ratio?: string;
}

export interface SiteDiaPlateMeta {
  id: SiteDiaPlateId;
  code: string;
  titleKo: string;
  titleEn: string;
  category:
    | 'ALL'
    | 'MASS & USE'
    | 'ZONING & PARCEL'
    | 'ACCESS & INFRA'
    | 'CLIMATE & TOPO';
  description: string;
  sourceLabel: string;
  legends: LegendItem[];
}

export interface SiteAnalysisMetrics {
  address: string;
  lat: number;
  lng: number;
  isRealGis: boolean;
  siteAreaSqm: number | null;
  /** true = 토지대장 면적, false = 지적 도형 계산값 */
  siteAreaFromRegistry: boolean;
  buildingCount: number;
  avgFloors: number | null;
  maxFloors: number | null;
  /** 반경 내 건축면적 합 / 원 면적 (주변 건폐 밀도, %) */
  bcrPercent: number | null;
  /** 반경 내 연면적 합 / 원 면적 (주변 용적 밀도, %) */
  farEstimate: number | null;
  primaryZoning: string;
  primaryUseRatio: string;
  solarAngleSummer: number;
  solarAngleWinter: number;
  prevailingWindSummer: string | null;
  prevailingWindWinter: string | null;
  mainRoadWidth: string;
  transitDistanceM: number | null;
  avgYear: number | null;
  oldBuildingPct: number | null;
  topUseName: string | null;
  topUsePct: number | null;
  avgElevM: number | null;
  elevRangeM: number | null;
  isRealDem: boolean;
}

export const PLATE_VECTOR_LAYER_GROUPS = [
  {
    id: '01_TARGET_SITE',
    code: 'L01',
    titleKo: '계획 대지 경계 (Target Site)',
    titleEn: 'TARGET SITE BOUNDARY',
  },
  {
    id: '02_PLATE_DIAGRAMS',
    code: 'L02',
    titleKo: '도판 핵심 분석 벡터 (Diagram Vectors)',
    titleEn: 'ANALYSIS SYMBOLS & ARROWS',
  },
  {
    id: '03_ZONING_GREEN_TOPO',
    code: 'L03',
    titleKo: '용도 · 녹지 · 등고 · 일영 (Zones & Topo)',
    titleEn: 'ZONING / GREEN / CONTOURS',
  },
  {
    id: '04_ROAD_AND_PARCEL',
    code: 'L04',
    titleKo: '실제 도로망 · 지적선 (Roads & Parcels)',
    titleEn: 'ROAD & PARCEL NETWORK',
  },
  {
    id: '05_CONTEXT_BUILDINGS',
    code: 'L05',
    titleKo: '주변 건축물 매스 (Context Buildings)',
    titleEn: 'CONTEXT BUILDING POLYGONS',
  },
  {
    id: '06_FRAME_AND_LABELS',
    code: 'L06',
    titleKo: '프레임 · 반경 링 · 라벨 (Frame & Rings)',
    titleEn: 'FRAME / RINGS / LABELS',
  },
] as const;

function extraMetrics(bldgs: RealGisBuilding[], gis: RealSiteGisDataset) {
  const thisYear = new Date().getFullYear();
  const years = bldgs.map((b) => b.year).filter((y) => y > 1900 && y <= thisYear);
  const avgYear = years.length ? Math.round(years.reduce((a, b) => a + b, 0) / years.length) : null;
  const oldBuildingPct = years.length
    ? Math.round((years.filter((y) => thisYear - y >= 30).length / years.length) * 100)
    : null;
  const useMap = new Map<string, number>();
  bldgs.forEach((b) => {
    const n = (b.useName || '').trim();
    if (n) useMap.set(n, (useMap.get(n) || 0) + 1);
  });
  let topUseName: string | null = null;
  let topCnt = 0;
  useMap.forEach((c, n) => {
    if (c > topCnt) {
      topCnt = c;
      topUseName = n;
    }
  });
  const named = Array.from(useMap.values()).reduce((a, b) => a + b, 0);
  const topUsePct = topUseName && named ? Math.round((topCnt / named) * 100) : null;
  const dem = gis.elevation;
  const isRealDem = !!dem?.isRealNgiiDem;
  return {
    avgYear,
    oldBuildingPct,
    topUseName,
    topUsePct,
    avgElevM: isRealDem ? +dem.avgElevM.toFixed(1) : null,
    elevRangeM: isRealDem ? +dem.elevDiffM.toFixed(1) : null,
    isRealDem,
  };
}

export function computeSiteAnalysisMetrics(
  address: string,
  lat: number,
  lng: number,
  radiusMeters: 250 | 500 | 1000 = 250
): SiteAnalysisMetrics {
  const gis: RealSiteGisDataset = getCachedOrFallbackGisData(
    lat,
    lng,
    radiusMeters
  );
  const bldgs = gis.buildings;
  const count = bldgs.length;
  const knownF = bldgs.filter((b) => !b.floorsEstimated && b.floors > 0);
  const totalFloors = knownF.reduce((acc, b) => acc + b.floors, 0);
  const maxF = knownF.length > 0 ? knownF.reduce((acc, b) => Math.max(acc, b.floors), 0) : null;
  const avgF = knownF.length > 0 ? +(totalFloors / knownF.length).toFixed(1) : null;

  // Compute actual building use ratios from the GIS buildings at this site
  const useCounts = [0, 0, 0, 0, 0];
  bldgs.forEach((b) => {
    useCounts[b.useIdx] = (useCounts[b.useIdx] || 0) + 1;
  });
  const totalB = Math.max(1, count);
  const resPct = Math.round((useCounts[0] / totalB) * 100);
  const comPct = Math.round((useCounts[1] / totalB) * 100);
  const offPct = Math.round((useCounts[2] / totalB) * 100);
  const pubPct = Math.max(0, 100 - resPct - comPct - offPct);

  // 주변 지표: 실제 GIS 값만 사용. 값이 없으면 null (UI에서 "데이터 없음" 표시)
  const siteAreaSqm = gis.isRealGisData && gis.targetSiteAreaSqm ? gis.targetSiteAreaSqm : null;
  const circleAreaSqm = Math.PI * radiusMeters * radiusMeters;
  const footprintSum = bldgs.reduce((a, b) => a + (b.footprintAreaSqm || 0), 0);
  const gfaSum = knownF.reduce((a, b) => a + (b.totalFloorAreaSqm || 0), 0);
  const bcrPercent = count > 0 && footprintSum > 0 ? +((footprintSum / circleAreaSqm) * 100).toFixed(1) : null;
  const farEstimate = count > 0 && gfaSum > 0 ? Math.round((gfaSum / circleAreaSqm) * 100) : null;

  // 용도지역: 대지 중심(캔버스 원점)을 포함하는 실제 용도지역 폴리곤에서만 판정
  const sitePt = gis.targetParcelOffset || { x: 0, y: 0 };
  const zoneHit = (gis.zoningPolygons || []).find(
    (z) => z.rawPoints && z.rawPoints.length > 2 && isPointInPolygon(sitePt, z.rawPoints)
  );
  const primaryZoning = zoneHit ? zoneHit.uname : '용도지역 데이터 없음';

  const roadLabel = gis.roads.length
    ? gis.primaryRoadName
      ? `${gis.primaryRoadName} 및 주변 가로망 (${gis.roads.length}개 도로)`
      : `주변 도로 ${gis.roads.length}개`
    : '도로 데이터 없음';

  const transitDist = gis.nearestTransitDistM ? gis.nearestTransitDistM : null;

  return {
    address,
    lat,
    lng,
    isRealGis: gis.isRealGisData,
    siteAreaSqm,
    siteAreaFromRegistry: !!gis.targetAreaFromRegistry,
    buildingCount: count,
    avgFloors: avgF,
    maxFloors: maxF,
    bcrPercent,
    farEstimate,
    primaryZoning,
    primaryUseRatio: count === 0 ? '건물 데이터 없음' : `주거 ${resPct}% · 상업/근생 ${comPct}% · 업무/산업 ${offPct}% · 공공/기타 ${pubPct}%`,
    solarAngleSummer: +(113.5 - lat).toFixed(1),
    solarAngleWinter: +(66.5 - lat).toFixed(1),
    // 기상 데이터(EPW 등) 미연동 — 추정값을 실제처럼 보여주지 않음
    prevailingWindSummer: null,
    prevailingWindWinter: null,
    mainRoadWidth: roadLabel,
    transitDistanceM: transitDist,
    ...extraMetrics(bldgs, gis),
  };
}

export const SITEDIA_PLATES: SiteDiaPlateMeta[] = [
  {
    id: 'oma-axon-mass',
    code: '00',
    titleKo: '종합 환경 · 동선 다이어그램',
    titleEn: 'SYNTHESIS DIAGRAM',
    category: 'MASS & USE',
    description:
      '실제 대지 위치의 도시 조직(건물·도로) 위에 일조·바람길·진입동선·조망을 통합한 마스터 다이어그램',
    sourceLabel: 'OSM Real GIS · VWorld · KMA Climate',
    legends: [
      { label: 'TARGET SITE (계획대지)', color: '#ef4444', ratio: 'CORE' },
      { label: 'SOLAR PATH (일조궤적)', color: '#f59e0b', ratio: 'S-ARC' },
      { label: 'ACCESS FLOW (진입동선)', color: '#0a0a0a', ratio: 'VECTOR' },
      { label: 'VIEW & WIND (조망/기류)', color: '#0284c7', ratio: 'ENV' },
    ],
  },
  {
    id: 'figure-ground',
    code: '01',
    titleKo: '건폐율 · 도시 조직 (Figure-Ground)',
    titleEn: 'FIGURE-GROUND / NOLLI',
    category: 'MASS & USE',
    description:
      '지정 대지 반경 내 실제 건축 매스(Solid Black)와 도시 보이드(Void White)의 밀도 및 공간 구조를 보여주는 놀리맵',
    sourceLabel: 'OpenStreetMap · VWorld 건축물 외곽선 벡터',
    legends: [
      { label: '계획 대지 (Target Site)', color: '#ef4444', ratio: 'SITE' },
      { label: '주변 건축 매스 (Solid)', color: '#0a0a0a', ratio: 'SOLID' },
      { label: '오픈스페이스 (Void)', color: '#f4f4f1', ratio: 'VOID' },
    ],
  },
  {
    id: 'building-use',
    code: '02',
    titleKo: '건축물 주용도 분포',
    titleEn: 'PROGRAM & BUILDING USE',
    category: 'MASS & USE',
    description:
      '지정 대지 주변 실제 건축물 폴리곤의 주용도별(주거·상업·업무·공공) 벡터 분류',
    sourceLabel: '국토교통부 GIS · OSM Building Use',
    legends: [
      { label: '주거 (Residential)', color: '#f2c27b', ratio: 'RES' },
      { label: '상업/근생 (Commercial)', color: '#ee8274', ratio: 'COM' },
      { label: '업무/산업 (Office/Ind)', color: '#86a9d6', ratio: 'OFF' },
      { label: '공공/문화 (Public)', color: '#6fc0a3', ratio: 'PUB' },
      { label: '미상/기타 (Unknown)', color: '#d9d5ce', ratio: 'ETC' },
    ],
  },
  {
    id: 'building-height',
    code: '03',
    titleKo: '건축물 층수 · 볼륨 위계',
    titleEn: 'HEIGHT HIERARCHY',
    category: 'MASS & USE',
    description:
      '지정 대지 주변 건축물의 지상 층수(1F~21F+) 분포 및 가로 스카이라인 위계 분석',
    sourceLabel: '국토교통부 건축물대장 · OSM Levels',
    legends: [
      { label: '1~2F (Low)', color: '#e6ebf2', ratio: 'LOW' },
      { label: '3~5F (Mid-Low)', color: '#b3c3d8', ratio: 'M-LOW' },
      { label: '6~10F (Mid)', color: '#7591b8', ratio: 'MID' },
      { label: '11~20F (High)', color: '#3f5f8d', ratio: 'HIGH' },
      { label: '21F+ (Tower)', color: '#1d2f50', ratio: 'TOWER' },
      { label: '미상 (자료 없음)', color: '#ececec', ratio: 'N/A' },
    ],
  },
  {
    id: 'building-age',
    code: '04',
    titleKo: '건축물 준공연대 · 노후도',
    titleEn: 'CHRONOLOGY & AGE',
    category: 'MASS & USE',
    description:
      '사용승인일 기준 건축 연대별 분포 및 신축·노후 건축물 군집도 분석',
    sourceLabel: '국토교통부 건축물대장 승인일',
    legends: [
      { label: '2020+ (New)', color: '#3f5f8d', ratio: 'NEW' },
      { label: '2010–2019', color: '#8fa6c4', ratio: '10s' },
      { label: '2000–2009', color: '#d8d2c4', ratio: '00s' },
      { label: '1990–1999', color: '#f0a868', ratio: '90s' },
      { label: '~1989 (Aged)', color: '#d65f4c', ratio: 'AGED' },
      { label: '미상 (자료 없음)', color: '#ececec', ratio: 'N/A' },
    ],
  },
  {
    id: 'land-zoning',
    code: '05',
    titleKo: '법정 용도지역 · 지구',
    titleEn: 'LAND USE ZONING',
    category: 'ZONING & PARCEL',
    description:
      '국토계획법상 상업·주거·준공업·녹지지역 경계 및 대지 법적 조건',
    sourceLabel: 'VWorld 용도지역지구 WFS',
    legends: [
      { label: '일반상업지역', color: '#f7c3c9', ratio: 'COM' },
      { label: '일반주거지역', color: '#f8e7a6', ratio: 'RES' },
      { label: '준공업지역', color: '#d8d0f4', ratio: 'IND' },
      { label: '녹지/공원시설', color: '#c9ebd3', ratio: 'GRN' },
    ],
  },
  {
    id: 'cadastral-parcel',
    code: '06',
    titleKo: '연속지적도 · 필지 조직',
    titleEn: 'CADASTRAL PARCEL GRID',
    category: 'ZONING & PARCEL',
    description:
      '브이월드 연속지적도 필지 경계선과 실제 필지 면적(㎡) 기준 대·중·소 규모 분포, 도로 필지 구분 및 지번 표기',
    sourceLabel: 'VWorld 연속지적도 (LP_PA_CBND)',
    legends: [
      { label: '대규모 획지 (1,000㎡+)', color: '#171717', ratio: 'LARGE' },
      { label: '중규모 획지 (330~1,000㎡)', color: '#737373', ratio: 'MID' },
      { label: '소규모 필지 (<330㎡)', color: '#d4d4d4', ratio: 'SMALL' },
      { label: '도로·하천 필지', color: '#ffffff', ratio: 'ROAD' },
    ],
  },
  {
    id: 'road-hierarchy',
    code: '07',
    titleKo: '도로 위계 · 접도 조건',
    titleEn: 'STREET NETWORK & HIERARCHY',
    category: 'ACCESS & INFRA',
    description:
      '지정 대지 주변 실제 주간선 대로(25m+)부터 집산 중로(15m), 국지 소로(8m)까지의 가로망 위계',
    sourceLabel: 'OpenStreetMap Highway · 국가교통DB',
    legends: [
      { label: '25M 주간선 대로', color: '#e11d48', ratio: 'ARTERIAL' },
      { label: '15M 집산 중로', color: '#f59e0b', ratio: 'COLLECTOR' },
      { label: '8M 이면 소로', color: '#78716c', ratio: 'LOCAL' },
      { label: '보행자 전용/세로', color: '#c8c3bc', ratio: 'ALLEY' },
    ],
  },
  {
    id: 'transit-walk',
    code: '08',
    titleKo: '대중교통 · 도보 접근성',
    titleEn: 'TRANSIT & ISOCHRONE',
    category: 'ACCESS & INFRA',
    description:
      '직선 원이 아니라 실제 도로망을 따라 대지 경계에서 걸어서 닿는 범위(등시선)와 정류장·역까지 보행 시간 — 분당 80m(4.8km/h), 신호 대기·경사 제외',
    sourceLabel: 'VWorld 도로중심선 · 정류장/역 위치 · 보행 네트워크 계산',
    legends: [
      { label: '가까운 권역', color: WALK_BAND_COLORS[0], ratio: 'WALK1' },
      { label: '중간 권역', color: WALK_BAND_COLORS[1], ratio: 'WALK2' },
      { label: '먼 권역', color: WALK_BAND_COLORS[2], ratio: 'WALK3' },
      { label: '지하철 출입구 (Subway)', color: '#0a0a0a', ratio: 'NODE' },
      { label: '버스 정류장 (Bus Stop)', color: '#2563eb', ratio: 'STOP' },
    ],
  },
  {
    id: 'green-network',
    code: '09',
    titleKo: '오픈스페이스 · 녹지 · 수계',
    titleEn: 'ECOLOGY & GREEN NETWORK',
    category: 'CLIMATE & TOPO',
    description:
      '지정 대지 주변 근린공원, 가로수 완충녹지축 및 수변 오픈스페이스 생태 회랑',
    sourceLabel: 'OSM Park/Water · VWorld 공원녹지',
    legends: [
      { label: '근린공원 (Park)', color: '#16a34a', ratio: 'CORE' },
      { label: '가로녹지축 (Green Axis)', color: '#86efac', ratio: 'CORRIDOR' },
      { label: '수계/하천 (Waterway)', color: '#0284c7', ratio: 'BLUE' },
    ],
  },
  {
    id: 'topography-slope',
    code: '10',
    titleKo: '지형 · 등고선 · 경사',
    titleEn: 'TOPOGRAPHY & CONTOURS',
    category: 'CLIMATE & TOPO',
    description:
      '국토지리정보원 DEM 표고 격자에서 그린 등고선 — 간격은 대지 주변 높이차에 맞춰 0.5~10m로 자동 선택',
    sourceLabel: '국토지리정보원 DEM · 수치지형도',
    legends: [
      { label: '굵은 등고선 (5개마다)', color: '#0a0a0a', ratio: 'MAJOR' },
      { label: '등고선 (간격은 높이차에 맞춰 자동)', color: '#78716c', ratio: 'AUTO' },
      { label: '계획 대지 (Target Site)', color: '#ef4444', ratio: 'SITE' },
    ],
  },
  {
    id: 'sun-shadow',
    code: '11',
    titleKo: '일조 궤적 · 동지 그림자',
    titleEn: 'SOLAR PATH & SHADOW STUDY',
    category: 'CLIMATE & TOPO',
    description:
      '대지 위경도로 계산한 하지·동지 태양 궤적(평면 투영)과 동지 9·12·15시 건물 그림자 — 높이 자료가 없는 건물은 그림자 생략',
    sourceLabel: 'KASI 태양고도 알고리즘',
    legends: [
      { label: '태양 궤적 (Solstice Arc)', color: '#f59e0b', ratio: 'SUN' },
      { label: '동지 그림자 (Shadow Cast)', color: '#aab6c8', ratio: '09-16H' },
      { label: '계획 대지 (Target Site)', color: '#ef4444', ratio: 'SITE' },
    ],
  },
  {
    id: 'void-ground',
    code: '12',
    titleKo: '반전 도시조직 · 보이드',
    titleEn: 'INVERTED NOLLI / VOID',
    category: 'MASS & USE',
    description: '건물을 비우고 가로·광장 등 외부 공간(보이드)을 검게 칠해 열린 공간의 연결을 읽는 반전 놀리맵',
    sourceLabel: 'OpenStreetMap · VWorld 건축물 외곽선 벡터',
    legends: [
      { label: '외부 공간 (Void)', color: '#0a0a0a', ratio: 'VOID' },
      { label: '건축 매스 (Solid)', color: '#ffffff', ratio: 'SOLID' },
      { label: '계획 대지 (Target Site)', color: '#ef4444', ratio: 'SITE' },
    ],
  },
  {
    id: 'building-footprint',
    code: '13',
    titleKo: '건축면적 규모',
    titleEn: 'FOOTPRINT SCALE',
    category: 'MASS & USE',
    description: '건물 외곽선 폴리곤에서 계산한 건축면적(㎡)으로 소형·중형·대형 건물의 분포를 비교',
    sourceLabel: '건물 외곽선 폴리곤 면적 계산',
    legends: [
      { label: '~100㎡', color: '#e7e5e4', ratio: 'XS' },
      { label: '100~330㎡', color: '#a8a29e', ratio: 'S' },
      { label: '330~1,000㎡', color: '#57534e', ratio: 'M' },
      { label: '1,000㎡+', color: '#1c1917', ratio: 'L' },
      { label: '미상 (자료 없음)', color: '#ececec', ratio: 'N/A' },
    ],
  },
  {
    id: 'building-density',
    code: '14',
    titleKo: '건물 밀도 격자',
    titleEn: 'COVERAGE DENSITY GRID',
    category: 'MASS & USE',
    description: '40m 격자마다 건축면적 합 ÷ 격자 면적(국지 건폐 밀도)을 계산해 밀집·성긴 구역을 표시',
    sourceLabel: '건물 외곽선 폴리곤 면적 · 40m 격자 집계',
    legends: [
      { label: '0~15%', color: '#fef3c7', ratio: 'LOW' },
      { label: '15~30%', color: '#fcd34d', ratio: '' },
      { label: '30~45%', color: '#f97316', ratio: '' },
      { label: '45%+', color: '#b91c1c', ratio: 'HIGH' },
    ],
  },
  {
    id: 'terrain-slope',
    code: '15',
    titleKo: '경사도 · 경사향',
    titleEn: 'SLOPE & ASPECT',
    category: 'CLIMATE & TOPO',
    description: '국토지리정보원 DEM 표고 격자에서 계산한 경사도(°)를 단계별로 칠하고, 경사가 내려가는 방향(경사향)을 화살표로 표시',
    sourceLabel: '국토지리정보원 DEM (krdem) · 격자 경사 계산',
    legends: [
      { label: '0~2° 평지', color: '#f0fdf4', ratio: 'FLAT' },
      { label: '2~5° 완경사', color: '#bbf7d0', ratio: '' },
      { label: '5~10°', color: '#fde047', ratio: '' },
      { label: '10~15°', color: '#fb923c', ratio: '' },
      { label: '15°+ 급경사', color: '#dc2626', ratio: 'STEEP' },
    ],
  },
  {
    id: 'land-price',
    code: '16',
    titleKo: '개별공시지가 분포',
    titleEn: 'OFFICIAL LAND PRICE',
    category: 'ZONING & PARCEL',
    description: '필지별 개별공시지가(원/㎡)를 대지 주변 필지 안에서 5분위로 나눠 칠함 — 지역마다 가격대가 달라 구간 값은 도판 안에 표기',
    sourceLabel: 'VWorld 개별공시지가 (국토교통부)',
    legends: [
      { label: '하위 20%', color: '#eff6ff', ratio: 'Q1' },
      { label: '20~40%', color: '#bfdbfe', ratio: 'Q2' },
      { label: '40~60%', color: '#60a5fa', ratio: 'Q3' },
      { label: '60~80%', color: '#2563eb', ratio: 'Q4' },
      { label: '상위 20%', color: '#1e3a8a', ratio: 'Q5' },
      { label: '미상 (자료 없음)', color: '#ececec', ratio: 'N/A' },
    ],
  },
  {
    id: 'land-use-status',
    code: '17',
    titleKo: '토지이용상황',
    titleEn: 'ACTUAL LAND USE',
    category: 'ZONING & PARCEL',
    description: '공시지가 조사 항목인 필지별 실제 토지이용상황(주거·주상·상업·업무·공업·나지)을 칠해 법정 용도지역과 실제 쓰임을 비교',
    sourceLabel: 'VWorld 토지특성정보 (국토교통부)',
    legends: [
      { label: '주거', color: '#fde047', ratio: 'RES' },
      { label: '주상복합', color: '#fb923c', ratio: 'MIX' },
      { label: '상업', color: '#f43f5e', ratio: 'COM' },
      { label: '업무', color: '#3b82f6', ratio: 'OFF' },
      { label: '공업', color: '#a78bfa', ratio: 'IND' },
      { label: '나지 (빈 땅)', color: '#ffffff', ratio: 'VACANT' },
      { label: '기타·미상', color: '#d6d3d1', ratio: 'ETC' },
    ],
  },
  {
    id: 'road-frontage',
    code: '18',
    titleKo: '도로접면 조건',
    titleEn: 'ROAD FRONTAGE',
    category: 'ACCESS & INFRA',
    description: '필지가 맞닿은 도로의 폭(광대로·중로·소로·세로)과 각지(모퉁이) 여부 — 굵은 테두리가 각지',
    sourceLabel: 'VWorld 토지특성정보 도로접면',
    legends: [
      { label: '광대로 (25m+)', color: '#7f1d1d', ratio: 'WIDE' },
      { label: '중로 (12~25m)', color: '#dc2626', ratio: 'MID' },
      { label: '소로 (8~12m)', color: '#fb923c', ratio: 'SMALL' },
      { label: '세로 (8m 미만)', color: '#fde68a', ratio: 'NARROW' },
      { label: '맹지·세로(불)', color: '#a8a29e', ratio: 'NONE' },
      { label: '각지 (굵은 테두리)', color: '#0a0a0a', ratio: 'CORNER' },
    ],
  },
  {
    id: 'parcel-shape',
    code: '19',
    titleKo: '필지 형상',
    titleEn: 'PARCEL SHAPE',
    category: 'ZONING & PARCEL',
    description: '토지특성 조사의 지형형상(정방형·장방형·사다리형·부정형·자루형)으로 필지의 개발 효율을 가늠',
    sourceLabel: 'VWorld 토지특성정보 지형형상',
    legends: [
      { label: '정방형', color: '#0f766e', ratio: 'SQ' },
      { label: '가로장방', color: '#14b8a6', ratio: 'H-REC' },
      { label: '세로장방', color: '#5eead4', ratio: 'V-REC' },
      { label: '사다리형', color: '#fcd34d', ratio: 'TRAP' },
      { label: '부정형·삼각', color: '#f97316', ratio: 'IRR' },
      { label: '자루형', color: '#be123c', ratio: 'FLAG' },
      { label: '기타·미상', color: '#e7e5e4', ratio: 'ETC' },
    ],
  },
  {
    id: 'amenity-poi',
    code: '20',
    titleKo: '생활편의시설 분포',
    titleEn: 'AMENITIES & POI',
    category: 'ACCESS & INFRA',
    description: '브이월드 장소 검색으로 찾은 주변 음식점·소매·의료·교육·금융·숙박 등 시설 위치',
    sourceLabel: 'VWorld 장소 검색 (POI)',
    legends: [
      { label: '음식·카페', color: '#f97316', ratio: 'FOOD' },
      { label: '소매', color: '#eab308', ratio: 'RETAIL' },
      { label: '의료', color: '#dc2626', ratio: 'MED' },
      { label: '교육', color: '#16a34a', ratio: 'EDU' },
      { label: '금융·부동산', color: '#2563eb', ratio: 'FIN' },
      { label: '숙박·기타', color: '#7c3aed', ratio: 'ETC' },
      { label: '정류장·역', color: '#0a0a0a', ratio: 'TRANSIT' },
    ],
  },
  {
    id: 'nolli-map',
    code: '21',
    titleKo: '놀리맵 · 공공 영역',
    titleEn: 'NOLLI MAP',
    category: 'MASS & USE',
    description: '잠바티스타 놀리(1748)의 방식대로 사유 건물만 검게 칠하고, 가로·광장과 공공·문화·교육 건물은 비워 누구나 들어갈 수 있는 영역을 하나로 읽는 도판 — 건축물대장 용도 기준',
    sourceLabel: '건축물대장 주용도 · VWorld 건축물 외곽선',
    legends: [
      { label: '사유 건물 (Private)', color: '#0a0a0a', ratio: 'PRIVATE' },
      { label: '공공·문화·교육 건물 (Public)', color: '#ffffff', ratio: 'PUBLIC' },
      { label: '용도 미상', color: '#9ca3af', ratio: 'N/A' },
      { label: '계획 대지 (Target Site)', color: '#ef4444', ratio: 'SITE' },
    ],
  },
];

function parcelAttrColor(plateId: SiteDiaPlateId, q: RealGisParcel): string | null {
  if (plateId === 'land-use-status') {
    const v = q.landUseSituation || '';
    if (!v) return '#d6d3d1';
    if (v.includes('나지')) return '#ffffff';
    if (v.startsWith('주상')) return '#fb923c';
    if (/단독|다세대|연립|아파트|주거/.test(v)) return '#fde047';
    if (v.startsWith('상업')) return '#f43f5e';
    if (v.startsWith('업무')) return '#3b82f6';
    if (v.startsWith('공업')) return '#a78bfa';
    return '#d6d3d1';
  }
  if (plateId === 'road-frontage') {
    const v = q.roadSide || '';
    if (!v) return '#e7e5e4';
    if (/맹지|\(불\)/.test(v)) return '#a8a29e';
    if (v.startsWith('광대')) return '#7f1d1d';
    if (v.startsWith('중로')) return '#dc2626';
    if (v.startsWith('소로')) return '#fb923c';
    if (v.startsWith('세로')) return '#fde68a';
    return '#e7e5e4';
  }
  if (plateId === 'parcel-shape') {
    const v = q.topographyForm || '';
    if (v === '정방형') return '#0f766e';
    if (v === '가로장방') return '#14b8a6';
    if (v === '세로장방') return '#5eead4';
    if (v.startsWith('사다리')) return '#fcd34d';
    if (/부정|삼각/.test(v)) return '#f97316';
    if (v.startsWith('자루')) return '#be123c';
    return '#e7e5e4';
  }
  return null;
}

/** DEM 격자(셀 중심값)에서 마칭 스퀘어로 등고선 선분을 그린다 */
function drawDemContours(
  ctx: CanvasRenderingContext2D,
  elev: RealSiteGisDataset['elevation'],
  interval: number,
  majorEvery: number
) {
  const { cols, rows, cells } = elev;
  if (!cells.length) return;
  const grid: number[][] = [];
  cells.forEach((c) => {
    (grid[c.gy] ||= [])[c.gx] = c.elevMeters;
  });
  const step = 660 / cols;
  const px = (gx: number) => -330 + (gx + 0.5) * step;
  const py = (gy: number) => -330 + (gy + 0.5) * (660 / rows);
  const start = Math.ceil(elev.minElevM / interval) * interval;
  for (let lv = start; lv <= elev.maxElevM; lv += interval) {
    const major = Math.round(lv / interval) % majorEvery === 0;
    ctx.strokeStyle = major ? '#1c1917' : '#a8a29e';
    ctx.lineWidth = major ? 1.6 : 0.8;
    ctx.beginPath();
    for (let gy = 0; gy < rows - 1; gy++) {
      for (let gx = 0; gx < cols - 1; gx++) {
        const v = [grid[gy][gx], grid[gy][gx + 1], grid[gy + 1][gx + 1], grid[gy + 1][gx]];
        const p = [
          [px(gx), py(gy)], [px(gx + 1), py(gy)], [px(gx + 1), py(gy + 1)], [px(gx), py(gy + 1)],
        ];
        const pts: number[][] = [];
        for (let k = 0; k < 4; k++) {
          const a = v[k], b = v[(k + 1) % 4];
          if ((a < lv) !== (b < lv)) {
            const t = (lv - a) / (b - a);
            const A = p[k], B = p[(k + 1) % 4];
            pts.push([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t]);
          }
        }
        for (let k = 0; k + 1 < pts.length; k += 2) {
          ctx.moveTo(pts[k][0], pts[k][1]);
          ctx.lineTo(pts[k + 1][0], pts[k + 1][1]);
        }
      }
    }
    ctx.stroke();
  }
}

function niceContourInterval(range: number): number {
  if (range <= 4) return 0.5;
  if (range <= 10) return 1;
  if (range <= 30) return 2;
  if (range <= 60) return 5;
  return 10;
}

const FONT_FAMILY =
  '"Pretendard Variable", Pretendard, -apple-system, BlinkMacSystemFont, "Helvetica Neue", sans-serif';

/** 용도 도판 팔레트 (주거, 상업/근생, 업무/산업, 공공/문화, 기타) */
export const USE_PALETTES: Record<string, { label: string; colors: string[] }> = {
  default: { label: '기본', colors: ['#f2c27b', '#ee8274', '#86a9d6', '#6fc0a3', '#d9d5ce'] },
  vivid: { label: '선명', colors: ['#eab308', '#ef4444', '#2563eb', '#10b981', '#a8a29e'] },
  colorblind: { label: '색약 친화', colors: ['#E69F00', '#D55E00', '#0072B2', '#009E73', '#BBBBBB'] },
  pastel: { label: '파스텔', colors: ['#fde68a', '#fca5a5', '#93c5fd', '#86efac', '#e7e5e4'] },
  mono: { label: '흑백', colors: ['#d4d4d4', '#525252', '#0a0a0a', '#a3a3a3', '#f0f0f0'] },
};

export function getBuildingColorForPlate(
  b: RealGisBuilding,
  plateId: SiteDiaPlateId,
  palette: string = 'default'
): { fill: string; stroke: string } {
  switch (plateId) {
    case 'figure-ground':
      return { fill: '#0a0a0a', stroke: '#0a0a0a' };
    case 'building-use': {
      const cols = (USE_PALETTES[palette] || USE_PALETTES.default).colors;
      return { fill: cols[b.useIdx] ?? cols[4], stroke: '#0a0a0a' };
    }
    case 'building-height': {
      if (b.floorsEstimated) return { fill: '#ececec', stroke: '#c4c4c4' };
      if (b.floors <= 2) return { fill: '#e6ebf2', stroke: '#404040' };
      if (b.floors <= 5) return { fill: '#b3c3d8', stroke: '#262626' };
      if (b.floors <= 10) return { fill: '#7591b8', stroke: '#171717' };
      if (b.floors <= 20) return { fill: '#3f5f8d', stroke: '#0a0a0a' };
      return { fill: '#1d2f50', stroke: '#0a0a0a' };
    }
    case 'building-age': {
      if (!b.year) return { fill: '#ececec', stroke: '#c4c4c4' };
      if (b.year >= 2020) return { fill: '#3f5f8d', stroke: '#0a0a0a' };
      if (b.year >= 2010) return { fill: '#8fa6c4', stroke: '#262626' };
      if (b.year >= 2000) return { fill: '#d8d2c4', stroke: '#404040' };
      if (b.year >= 1990) return { fill: '#f0a868', stroke: '#78350f' };
      return { fill: '#d65f4c', stroke: '#7f1d1d' };
    }
    case 'void-ground':
      return { fill: '#ffffff', stroke: '#ffffff' };
    case 'nolli-map':
      if (b.useIdx === 3) return { fill: '#ffffff', stroke: '#0a0a0a' };
      if (b.useIdx < 0) return { fill: '#9ca3af', stroke: '#6b7280' };
      return { fill: '#0a0a0a', stroke: '#0a0a0a' };
    case 'building-density':
      return { fill: 'rgba(255,255,255,0)', stroke: 'rgba(10,10,10,0.45)' };
    case 'building-footprint': {
      const a = b.footprintAreaSqm || 0;
      if (!a) return { fill: '#ececec', stroke: '#c4c4c4' };
      if (a < 100) return { fill: '#e7e5e4', stroke: '#78716c' };
      if (a < 330) return { fill: '#a8a29e', stroke: '#44403c' };
      if (a < 1000) return { fill: '#57534e', stroke: '#1c1917' };
      return { fill: '#1c1917', stroke: '#0a0a0a' };
    }
    case 'land-use-status':
    case 'road-frontage':
    case 'parcel-shape':
      return { fill: 'rgba(255,255,255,0)', stroke: 'rgba(10,10,10,0.35)' };
    case 'amenity-poi':
      return { fill: '#e7e5e4', stroke: '#a8a29e' };
    case 'land-price':
      return { fill: 'rgba(255,255,255,0)', stroke: 'rgba(10,10,10,0.35)' };
    case 'cadastral-parcel':
      // 지적 도판에서 건물은 외곽선만 — 필지 면적 색이 주인공
      return { fill: 'rgba(255,255,255,0)', stroke: 'rgba(10,10,10,0.55)' };
    default:
      return { fill: '#d6d3d1', stroke: '#78716c' };
  }
}

export function getRoadStyleForPlate(
  tier: 'arterial' | 'collector' | 'local' | 'alley',
  plateId: SiteDiaPlateId
): { stroke: string; opacity: number } {
  if (plateId === 'road-hierarchy') {
    if (tier === 'arterial') return { stroke: '#e11d48', opacity: 0.9 };
    if (tier === 'collector') return { stroke: '#f59e0b', opacity: 0.9 };
    if (tier === 'local') return { stroke: '#78716c', opacity: 0.8 };
    return { stroke: '#c8c3bc', opacity: 0.9 };
  }
  if (plateId === 'figure-ground') {
    return { stroke: '#e5e5e5', opacity: 0.75 };
  }
  if (plateId === 'void-ground') {
    return { stroke: '#262626', opacity: 0.9 };
  }
  if (plateId === 'nolli-map') {
    return { stroke: '#ffffff', opacity: 1 };
  }
  if (tier === 'arterial' || tier === 'collector') {
    return { stroke: '#d7dee7', opacity: 1 };
  }
  return { stroke: '#e3e8ee', opacity: 1 };
}

/**
 * Safely clears all non-grid, non-background vector objects from the Fabric.js canvas.
 * Clones the array first (`[...canvas.getObjects()]`) so `canvas.remove(o)` never skips elements!
 */
export function clearCanvasVectorObjects(
  canvas: fabric.Canvas,
  keepBackgroundMap = false
): void {
  const allObjects = [...canvas.getObjects()];
  for (const obj of allObjects) {
    const dObj = obj as FabricDiagramObject;
    if (dObj.isGridLine) continue;
    if (dObj.isBackgroundSite) {
      dObj.visible = keepBackgroundMap;
      continue;
    }
    canvas.remove(obj);
  }
}

/**
 * POPULATE PURE SELECTABLE VECTOR ELEMENTS ON FABRIC.JS CANVAS FOR A SPECIFIC PLATE!
 * Every single real building polygon, road polyline, contour, radius ring, target site boundary,
 * flow arrow, sun path, and label is added as an independent selectable vector object,
 * tagged with `plateId` and semantic `vectorLayer` (`01_TARGET_SITE` .. `06_FRAME_AND_LABELS`).
 */
export function populatePureVectorPlateOnCanvas(
  canvas: fabric.Canvas,
  options: {
    plateId: SiteDiaPlateId;
    address: string;
    lat: number;
    lng: number;
    radiusMeters?: 250 | 500 | 1000;
    keepBackgroundMap?: boolean;
  }
): void {
  const {
    plateId,
    lat,
    lng,
    radiusMeters = 250,
    keepBackgroundMap = false,
  } = options;

  // 100% clean removal of previous plate objects (fixes layer stacking bug!)
  clearCanvasVectorObjects(canvas, keepBackgroundMap);

  const cx = (canvas.width || 1120) / 2;
  const cy = (canvas.height || 768) / 2;

  const gis = getCachedOrFallbackGisData(lat, lng, radiusMeters);
  const buildings = gis.buildings;
  const roads = gis.roads;
  const greens = gis.greens;
  const transits = gis.transits;

  const styleVectorHandle = (
    obj: fabric.Object,
    id: string,
    label: string,
    layerGroup: string
  ) => {
    const dObj = obj as FabricDiagramObject;
    dObj.id = id;
    dObj.plateId = plateId;
    dObj.diagramType = 'polygon-zone';
    dObj.diagramLabel = label;
    dObj.vectorLayer = layerGroup;
    dObj.customProps = {
      fillColor:
        typeof obj.fill === 'string' && obj.fill !== 'transparent'
          ? obj.fill
          : '#d6d3d1',
      fillOpacity: obj.opacity ?? 1,
      strokeColor:
        typeof obj.stroke === 'string' && obj.stroke !== 'transparent'
          ? obj.stroke
          : '#0a0a0a',
      strokeWidth: obj.strokeWidth ?? 1,
      dashType: obj.strokeDashArray ? 'dashed' : 'solid',
    };
    dObj.set({
      transparentCorners: false,
      cornerColor: '#0a0a0a',
      cornerStrokeColor: '#ffffff',
      borderColor: '#0a0a0a',
      cornerSize: 8,
      padding: 2,
      cornerStyle: 'rect',
    });
    return dObj;
  };

  // Base plate disc for Void-Ground & Nolli-Map so white public spaces/streets contrast cleanly!
  if (plateId === 'void-ground' || plateId === 'nolli-map') {
    const baseDisc = new fabric.Circle({
      left: cx,
      top: cy,
      radius: 340,
      fill: plateId === 'void-ground' ? '#0a0a0a' : '#e7e5e4',
      stroke: 'transparent',
      strokeWidth: 0,
      originX: 'center',
      originY: 'center',
    });
    canvas.add(
      styleVectorHandle(
        baseDisc,
        `${plateId}-base-disc`,
        plateId === 'void-ground' ? '보이드 반전 배경 원판' : '놀리맵 도시 바탕면',
        '03_ZONING_GREEN_TOPO'
      )
    );
  }

  // =========================================================================
  // LAYER 03: ZONING / GREEN / TOPOGRAPHY / SHADOW VECTORS
  // =========================================================================
  if (plateId === 'land-zoning') {
    const labeledUnames = new Set<string>();
    gis.zoningPolygons.forEach((zone, idx) => {
      if (zone.points.length < 3) return;
      const zonePoly = new fabric.Polygon(
        zone.points.map((p) => ({ x: p.x, y: p.y })),
        {
          left: cx + zone.x,
          top: cy + zone.y,
          fill: zone.fillColor,
          stroke: zone.strokeColor,
          strokeWidth: 2,
          strokeDashArray: [6, 4],
          originX: 'center',
          originY: 'center',
        }
      );
      canvas.add(
        styleVectorHandle(
          zonePoly,
          `${plateId}-zoning-${idx}`,
          `법정 용도지역: ${zone.uname}`,
          '03_ZONING_GREEN_TOPO'
        )
      );

      if (
        !labeledUnames.has(zone.uname) &&
        Math.hypot(zone.labelX, zone.labelY) < 285
      ) {
        labeledUnames.add(zone.uname);
        const zoneBadge = createTextLabel(
          {
            text: zone.uname,
            fontSize: 11,
            textColor: '#ffffff',
            hasBgBox: true,
            bgColor: zone.strokeColor,
            bgOpacity: 0.92,
            borderColor: '#0a0a0a',
            borderRadius: 0,
            paddingX: 8,
            paddingY: 4,
          },
          `${plateId}-zoning-label-${idx}`
        );
        zoneBadge.set({ left: cx + zone.labelX, top: cy + zone.labelY });
        zoneBadge.diagramLabel = `용도지역 라벨: ${zone.uname}`;
        zoneBadge.vectorLayer = '06_FRAME_AND_LABELS';
        zoneBadge.plateId = plateId;
        canvas.add(zoneBadge);
      }
    });
  }

  // Real Green / Parks / Waterways polygons (Only on green-network and oma-axon-mass)
  if (plateId === 'green-network' || plateId === 'oma-axon-mass') {
    greens.forEach((g, idx) => {
      if (Math.hypot(g.x, g.y) > 335) return;
      const isWater = g.kind === 'water';
      const poly = new fabric.Polygon(
        g.points.map((p) => ({ x: p.x, y: p.y })),
        {
          left: cx + g.x,
          top: cy + g.y,
          fill: isWater
            ? 'rgba(2, 132, 199, 0.38)'
            : plateId === 'green-network'
            ? 'rgba(34, 197, 94, 0.52)'
            : 'rgba(34, 197, 94, 0.24)',
          stroke: isWater ? '#0284c7' : '#16a34a',
          strokeWidth: 1.5,
          originX: 'center',
          originY: 'center',
        }
      );
      canvas.add(
        styleVectorHandle(
          poly,
          `${plateId}-green-${idx}`,
          g.name ||
            (isWater
              ? `수계/하천 폴리곤 #${idx + 1}`
              : `공원/녹지 폴리곤 #${idx + 1}`),
          '03_ZONING_GREEN_TOPO'
        )
      );
    });
  }

  const demOk = gis.elevation?.isRealNgiiDem && gis.elevation.cells.length > 0;
  if ((plateId === 'topography-slope' || plateId === 'terrain-slope') && demOk) {
    const el = gis.elevation;
    if (plateId === 'terrain-slope') {
      const cw = 660 / el.cols;
      const chh = 660 / el.rows;
      el.cells.forEach((c, idx) => {
        if (Math.hypot(c.x, c.y) > 335) return;
        const d = c.slopeDeg;
        const fill =
          d < 2
            ? '#f0fdf4'
            : d < 5
            ? '#bbf7d0'
            : d < 10
            ? '#fde047'
            : d < 15
            ? '#fb923c'
            : '#dc2626';
        const cellRect = new fabric.Rect({
          left: cx + c.x,
          top: cy + c.y,
          width: cw + 0.6,
          height: chh + 0.6,
          fill,
          stroke: 'transparent',
          strokeWidth: 0,
          originX: 'center',
          originY: 'center',
        });
        canvas.add(
          styleVectorHandle(
            cellRect,
            `${plateId}-slope-cell-${idx}`,
            `경사도 격자: ${c.slopeDeg}° (표고 ${c.elevMeters}m)`,
            '03_ZONING_GREEN_TOPO'
          )
        );
      });
    }

    // Real Marching-Squares DEM Contours as selectable Fabric Paths
    const iv = niceContourInterval(el.elevDiffM);
    const grid: number[][] = [];
    el.cells.forEach((c) => {
      (grid[c.gy] ||= [])[c.gx] = c.elevMeters;
    });
    const stepX = 660 / el.cols;
    const stepY = 660 / el.rows;
    const gxToPx = (gx: number) => cx - 330 + (gx + 0.5) * stepX;
    const gyToPy = (gy: number) => cy - 330 + (gy + 0.5) * stepY;
    const startLv = Math.ceil(el.minElevM / iv) * iv;

    let cIdx = 0;
    for (let lv = startLv; lv <= el.maxElevM; lv += iv) {
      const isMajor = Math.round(lv / iv) % 5 === 0;
      const cmds: string[] = [];
      for (let gy = 0; gy < el.rows - 1; gy++) {
        for (let gx = 0; gx < el.cols - 1; gx++) {
          const v = [
            grid[gy][gx],
            grid[gy][gx + 1],
            grid[gy + 1][gx + 1],
            grid[gy + 1][gx],
          ];
          const p = [
            [gxToPx(gx), gyToPy(gy)],
            [gxToPx(gx + 1), gyToPy(gy)],
            [gxToPx(gx + 1), gyToPy(gy + 1)],
            [gxToPx(gx), gyToPy(gy + 1)],
          ];
          const pts: number[][] = [];
          for (let k = 0; k < 4; k++) {
            const a = v[k];
            const b = v[(k + 1) % 4];
            if ((a < lv) !== (b < lv)) {
              const t = (lv - a) / (b - a);
              const A = p[k];
              const B = p[(k + 1) % 4];
              pts.push([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t]);
            }
          }
          for (let k = 0; k + 1 < pts.length; k += 2) {
            if (
              Math.hypot(pts[k][0] - cx, pts[k][1] - cy) <= 336 ||
              Math.hypot(pts[k + 1][0] - cx, pts[k + 1][1] - cy) <= 336
            ) {
              cmds.push(
                `M ${pts[k][0].toFixed(1)} ${pts[k][1].toFixed(1)} L ${pts[
                  k + 1
                ][0].toFixed(1)} ${pts[k + 1][1].toFixed(1)}`
              );
            }
          }
        }
      }
      if (cmds.length > 0) {
        const contourPath = new fabric.Path(cmds.join(' '), {
          fill: 'transparent',
          stroke: isMajor ? '#1c1917' : '#78716c',
          strokeWidth: isMajor ? 1.8 : 0.9,
        });
        canvas.add(
          styleVectorHandle(
            contourPath,
            `${plateId}-contour-${++cIdx}`,
            `실측 등고선 EL+${lv.toFixed(1)}m`,
            '03_ZONING_GREEN_TOPO'
          )
        );
      }
    }
  }

  // Building Density Grid (`building-density`)
  if (plateId === 'building-density') {
    const ppm = gis.pxPerMeter || 1;
    const cell = 40 * ppm;
    const bins = new Map<string, number>();
    buildings.forEach((b) => {
      const a = b.footprintAreaSqm || 0;
      if (!a) return;
      const key = Math.floor(b.x / cell) + ',' + Math.floor(b.y / cell);
      bins.set(key, (bins.get(key) || 0) + a);
    });
    let dIdx = 0;
    bins.forEach((sum, key) => {
      const [i, j] = key.split(',').map(Number);
      const cellCx = (i + 0.5) * cell;
      const cellCy = (j + 0.5) * cell;
      if (Math.hypot(cellCx, cellCy) > 335) return;
      const r = sum / 1600;
      const fill =
        r >= 0.45
          ? 'rgba(185,28,28,0.72)'
          : r >= 0.3
          ? 'rgba(249,115,22,0.68)'
          : r >= 0.15
          ? 'rgba(252,211,77,0.68)'
          : 'rgba(254,243,199,0.75)';
      const rect = new fabric.Rect({
        left: cx + cellCx,
        top: cy + cellCy,
        width: cell,
        height: cell,
        fill,
        stroke: 'rgba(120,113,108,0.28)',
        strokeWidth: 0.6,
        originX: 'center',
        originY: 'center',
      });
      canvas.add(
        styleVectorHandle(
          rect,
          `${plateId}-density-${++dIdx}`,
          `건물밀도 격자: 건축면적 합 ${Math.round(sum)}㎡ (${Math.round(r * 100)}%)`,
          '03_ZONING_GREEN_TOPO'
        )
      );
    });
  }

  // =========================================================================
  // LAYER 04: REAL ROAD NETWORK & CADASTRAL PARCELS (ALL PARCEL PLATES!)
  // =========================================================================
  if (
    (plateId === 'cadastral-parcel' ||
      plateId === 'land-zoning' ||
      plateId === 'land-price' ||
      plateId === 'land-use-status' ||
      plateId === 'road-frontage' ||
      plateId === 'parcel-shape') &&
    gis.parcels.length > 0
  ) {
    const LP_COLS = ['#eff6ff', '#bfdbfe', '#60a5fa', '#2563eb', '#1e3a8a'];
    const priceVals =
      plateId === 'land-price'
        ? gis.parcels
            .map((q) => q.officialPricePerSqm || 0)
            .filter((v) => v > 0)
            .sort((a, b) => a - b)
        : [];
    const priceBrk =
      priceVals.length > 0
        ? [0.2, 0.4, 0.6, 0.8].map(
            (f) =>
              priceVals[
                Math.min(priceVals.length - 1, Math.floor(priceVals.length * f))
              ]
          )
        : [];

    gis.parcels.forEach((parcel, idx) => {
      if (Math.hypot(parcel.x, parcel.y) > 335) return;
      const isRoadParcel =
        /도|천|구|제/.test(parcel.jimok || '') && !/대/.test(parcel.jimok || '');
      if (
        isRoadParcel &&
        (plateId === 'land-use-status' ||
          plateId === 'road-frontage' ||
          plateId === 'parcel-shape')
      ) {
        return;
      }

      let fill =
        parcel.areaSqm >= 1000
          ? 'rgba(38, 38, 38, 0.45)'
          : parcel.areaSqm >= 330
          ? 'rgba(115, 115, 115, 0.34)'
          : 'rgba(212, 212, 212, 0.42)';
      let stroke = '#404040';
      let strokeWidth = 0.9;

      if (plateId === 'land-zoning') {
        if (gis.zoningPolygons.length > 0) {
          fill = 'transparent';
          stroke = 'rgba(64, 64, 64, 0.35)';
        } else {
          fill =
            parcel.zoningCategory === 'commercial'
              ? 'rgba(244, 63, 94, 0.32)'
              : parcel.zoningCategory === 'industrial'
              ? 'rgba(168, 85, 247, 0.32)'
              : 'rgba(250, 204, 21, 0.32)';
        }
      } else if (plateId === 'land-price') {
        const v = parcel.officialPricePerSqm || 0;
        const cls = priceBrk.filter((b) => v >= b).length;
        fill = v > 0 && priceVals.length > 0 ? LP_COLS[cls] : '#ececec';
        stroke = 'rgba(30, 58, 138, 0.45)';
      } else if (
        plateId === 'land-use-status' ||
        plateId === 'road-frontage' ||
        plateId === 'parcel-shape'
      ) {
        fill = parcelAttrColor(plateId, parcel) || '#e7e5e4';
        const isCorner =
          plateId === 'road-frontage' && /각/.test(parcel.roadSide || '');
        stroke = isCorner ? '#0a0a0a' : 'rgba(41, 37, 36, 0.55)';
        strokeWidth = isCorner ? 2.2 : 0.7;
      }

      const parcelPoly = new fabric.Polygon(
        parcel.points.map((p) => ({ x: p.x, y: p.y })),
        {
          left: cx + parcel.x,
          top: cy + parcel.y,
          fill,
          stroke,
          strokeWidth,
          originX: 'center',
          originY: 'center',
        }
      );
      canvas.add(
        styleVectorHandle(
          parcelPoly,
          `${plateId}-parcel-${idx}`,
          `필지 폴리곤: ${parcel.jibun || `#${idx + 1}`}${
            parcel.zoningName ? ` (${parcel.zoningName})` : ''
          } · ${parcel.areaSqm.toLocaleString()}㎡${
            parcel.officialPricePerSqm
              ? ` · ${(parcel.officialPricePerSqm / 10000).toFixed(0)}만원/㎡`
              : ''
          }`,
          '04_ROAD_AND_PARCEL'
        )
      );
    });
  }

  const labeledRoadNames = new Set<string>();
  roads.forEach((road, idx) => {
    if (road.points.length < 2) return;
    const { stroke, opacity } = getRoadStyleForPlate(road.tier, plateId);

    const tierKo =
      road.tier === 'arterial'
        ? '주간선도로(대로·25m+)'
        : road.tier === 'collector'
        ? '집산도로(로·15m)'
        : road.tier === 'local'
        ? '국지도로(길·8m)'
        : '이면골목(4m)';

    const pathCommands = road.points
      .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${cx + pt.x} ${cy + pt.y}`)
      .join(' ');

    const roadPath = new fabric.Path(pathCommands, {
      fill: 'transparent',
      stroke,
      strokeWidth: road.widthPx,
      strokeLineCap: 'round',
      strokeLineJoin: 'round',
      opacity,
    });

    canvas.add(
      styleVectorHandle(
        roadPath,
        `${plateId}-${road.id}-${idx}`,
        road.name
          ? `도로 벡터: ${road.name} (${tierKo})`
          : `도로 벡터 #${idx + 1} (${tierKo})`,
        '04_ROAD_AND_PARCEL'
      )
    );

    if (
      plateId === 'road-hierarchy' &&
      road.name &&
      !labeledRoadNames.has(road.name) &&
      labeledRoadNames.size < 4
    ) {
      const midPt = road.points[Math.floor(road.points.length / 2)];
      if (Math.hypot(midPt.x, midPt.y) > 45 && Math.hypot(midPt.x, midPt.y) < 280) {
        labeledRoadNames.add(road.name);
        const roadBadge = createTextLabel(
          {
            text: `${road.name} (${
              road.tier === 'arterial'
                ? '25M+'
                : road.tier === 'collector'
                ? '15M'
                : '8M'
            })`,
            fontSize: 10,
            textColor: '#ffffff',
            hasBgBox: true,
            bgColor:
              road.tier === 'arterial'
                ? '#dc2626'
                : road.tier === 'collector'
                ? '#ea580c'
                : '#262626',
            bgOpacity: 0.92,
            borderColor: '#0a0a0a',
            borderRadius: 0,
            paddingX: 6,
            paddingY: 3,
          },
          `${plateId}-road-label-${idx}`
        );
        roadBadge.set({ left: cx + midPt.x, top: cy + midPt.y });
        roadBadge.diagramLabel = `도로명 라벨: ${road.name}`;
        roadBadge.vectorLayer = '06_FRAME_AND_LABELS';
        roadBadge.plateId = plateId;
        canvas.add(roadBadge);
      }
    }
  });

  // =========================================================================
  // LAYER 03 (CONTINUED): REAL NOAA SOLAR SHADOW POLYGONS (UNDER BUILDINGS)
  // =========================================================================
  if (plateId === 'sun-shadow' || plateId === 'oma-axon-mass') {
    const ppm = gis.pxPerMeter || 1;
    const noonSun = sunPosition(lat, lng, WINTER_SOLSTICE_DOY, 12);
    buildings.forEach((b, idx) => {
      if (Math.hypot(b.x, b.y) > 335) return;
      const h = b.heightEstimated
        ? 0
        : b.heightMeters > 0
        ? b.heightMeters
        : b.floorsEstimated
        ? 0
        : b.floors * 3.3;
      if (!h) return;
      const off = shadowOffsetMeters(h, noonSun);
      if (!off) return;
      const dx = Math.max(-220, Math.min(220, off.dx * ppm));
      const dy = Math.max(-220, Math.min(220, off.dy * ppm));
      if (b.points && b.points.length >= 3) {
        const shadowPoly = new fabric.Polygon(
          b.points.map((p) => ({ x: p.x, y: p.y })),
          {
            left: cx + b.x + dx,
            top: cy + b.y + dy,
            fill: 'rgba(15, 23, 42, 0.22)',
            stroke: 'transparent',
            strokeWidth: 0,
            originX: 'center',
            originY: 'center',
          }
        );
        canvas.add(
          styleVectorHandle(
            shadowPoly,
            `${plateId}-shadow-${idx}`,
            `동지 정오 실측 그림자 벡터 #${idx + 1} (${h.toFixed(1)}m)`,
            '03_ZONING_GREEN_TOPO'
          )
        );
      }
    });
  }

  // =========================================================================
  // LAYER 05: REAL INDIVIDUAL CONTEXT BUILDINGS (EACH IS A SELECTABLE POLYGON!)
  // =========================================================================
  buildings.forEach((b, idx) => {
    if (Math.hypot(b.x, b.y) > 335) return;
    const { fill, stroke } = getBuildingColorForPlate(b, plateId);

    let bldgObj: fabric.Object;
    if (b.points && b.points.length >= 3) {
      bldgObj = new fabric.Polygon(
        b.points.map((p) => ({ x: p.x, y: p.y })),
        {
          left: cx + b.x,
          top: cy + b.y,
          fill,
          stroke,
          strokeWidth: 1,
          originX: 'center',
          originY: 'center',
        }
      );
    } else {
      bldgObj = new fabric.Rect({
        left: cx + b.x,
        top: cy + b.y,
        width: b.w,
        height: b.h,
        angle: b.angle,
        fill,
        stroke,
        strokeWidth: 1,
        originX: 'center',
        originY: 'center',
      });
    }

    const bldgTitle = b.name
      ? `${b.name} (${b.useName} · ${b.floors}F)`
      : `건축물 #${idx + 1} (${b.useName} · ${b.floorsEstimated ? '층수 미상' : b.floors + 'F'} · ${b.year ? b.year + '년' : '연도 미상'})`;

    canvas.add(
      styleVectorHandle(
        bldgObj,
        `${plateId}-${b.id}`,
        bldgTitle,
        '05_CONTEXT_BUILDINGS'
      )
    );
  });

  // =========================================================================
  // LAYER 06: PLATE OUTER FRAME & ANALYSIS RADIUS RINGS
  // =========================================================================
  const outerFrame = new fabric.Circle({
    left: cx,
    top: cy,
    radius: 340,
    fill: 'transparent',
    stroke: '#0a0a0a',
    strokeWidth: 2,
    originX: 'center',
    originY: 'center',
  });
  canvas.add(
    styleVectorHandle(
      outerFrame,
      `${plateId}-frame-outer`,
      `분석 반경 외곽 프레임 (R=${radiusMeters}m)`,
      '06_FRAME_AND_LABELS'
    )
  );

  if (
    plateId === 'oma-axon-mass' ||
    plateId === 'cadastral-parcel'
  ) {
    const innerRing = new fabric.Circle({
      left: cx,
      top: cy,
      radius: 170,
      fill: 'transparent',
      stroke: '#525252',
      strokeWidth: 1.5,
      strokeDashArray: [6, 5],
      originX: 'center',
      originY: 'center',
    });
    canvas.add(
      styleVectorHandle(
        innerRing,
        `${plateId}-ring-inner`,
        `도보권 분석 동심원 (R=${Math.round(radiusMeters * 0.5)}m · 도보 2분권)`,
        '06_FRAME_AND_LABELS'
      )
    );
  }

  // =========================================================================
  // LAYER 01: TARGET SITE BOUNDARY POLYGON (EXACT DESIGNATED SITE POSITION)
  // =========================================================================
  const targetCenterX = cx + (gis.targetParcelOffset?.x || 0);
  const targetCenterY = cy + (gis.targetParcelOffset?.y || 0);

  const targetPoly = createPolygonZone(
    gis.targetParcelPolygon.map((p) => ({ x: p.x, y: p.y })),
    {
      fillColor: '#ef4444',
      fillOpacity: 0.26,
      strokeColor: '#ef4444',
      strokeWidth: 3.5,
      dashType: 'dashed',
    },
    `${plateId}-target-site-boundary`
  );
  targetPoly.set({ left: targetCenterX, top: targetCenterY });
  targetPoly.diagramLabel = `계획 대지 경계선 (${
    gis.targetJibun ? `${gis.targetJibun} · ` : ''
  }${gis.targetSiteAreaSqm.toLocaleString()}㎡)`;
  targetPoly.vectorLayer = '01_TARGET_SITE';
  targetPoly.plateId = plateId;
  canvas.add(targetPoly);

  // =========================================================================
  // LAYER 02: PLATE-SPECIFIC ANALYTICAL VECTORS (ARROWS, SUN PATH, PINS, VIEWS)
  // =========================================================================
  const northCompass = createNorthArrow(
    { fillColor: '#0a0a0a' },
    `${plateId}-north-compass`
  );
  northCompass.set({
    left: cx + 295,
    top: cy - 295,
    scaleX: 0.85,
    scaleY: 0.85,
  });
  northCompass.vectorLayer = '06_FRAME_AND_LABELS';
  northCompass.plateId = plateId;
  canvas.add(northCompass);

  if (plateId === 'oma-axon-mass' || plateId === 'sun-shadow') {
    const sunArc = createSunPathArc(
      {
        strokeColor: '#f59e0b',
        radius: 210,
        showGlow: false,
        showTimeMarkers: true,
        showSunRays: true,
      },
      `${plateId}-sun-path`
    );
    sunArc.set({ left: targetCenterX, top: targetCenterY + 15 });
    sunArc.vectorLayer = '02_PLATE_DIAGRAMS';
    sunArc.plateId = plateId;
    canvas.add(sunArc);
  }

  if (plateId === 'oma-axon-mass' || plateId === 'road-hierarchy') {
    // Align MAIN ACCESS & PEDESTRIAN AXIS with the actual nearest road segments!
    const mainRoad =
      roads.find(
        (r) =>
          (r.tier === 'arterial' || r.tier === 'collector') &&
          r.points.length >= 2 &&
          Math.hypot(r.points[0].x, r.points[0].y) < 180
      ) || roads[0];

    let vehAngle = -40;
    let vehX = targetCenterX - 75;
    let vehY = targetCenterY + 70;

    if (mainRoad && mainRoad.points.length >= 2) {
      const p0 = mainRoad.points[0];
      const p1 = mainRoad.points[mainRoad.points.length - 1];
      vehAngle = (Math.atan2(p1.y - p0.y, p1.x - p0.x) * 180) / Math.PI;
      const mid = mainRoad.points[Math.floor(mainRoad.points.length / 2)];
      vehX = cx + mid.x * 0.55 - 45;
      vehY = cy + mid.y * 0.55 + 45;
    }

    const vehArrow = createFlowArrow(
      {
        flowType: 'vehicle',
        strokeColor: '#ef4444',
        strokeWidth: 6,
        dashType: 'solid',
        curvature: -25,
        length: 155,
        headSize: 20,
        badgeText: mainRoad?.name
          ? `MAIN ACCESS (${mainRoad.name})`
          : 'MAIN ACCESS (주진입)',
      },
      `${plateId}-flow-vehicle`
    );
    vehArrow.set({ left: vehX, top: vehY, angle: vehAngle });
    vehArrow.vectorLayer = '02_PLATE_DIAGRAMS';
    vehArrow.plateId = plateId;
    canvas.add(vehArrow);

    const pedArrow = createFlowArrow(
      {
        flowType: 'pedestrian',
        strokeColor: '#0a0a0a',
        strokeWidth: 4,
        dashType: 'dashed',
        curvature: 0,
        length: 155,
        headSize: 16,
        doubleHeaded: true,
        badgeText: 'PEDESTRIAN AXIS (보행축)',
      },
      `${plateId}-flow-pedestrian`
    );
    pedArrow.set({
      left: targetCenterX + 85,
      top: targetCenterY - 75,
      angle: vehAngle + 90,
    });
    pedArrow.vectorLayer = '02_PLATE_DIAGRAMS';
    pedArrow.plateId = plateId;
    canvas.add(pedArrow);
  }

  if (plateId === 'oma-axon-mass' || plateId === 'green-network') {
    const nearestGreen = greens[0];
    const viewAngle = nearestGreen
      ? (Math.atan2(nearestGreen.y, nearestGreen.x) * 180) / Math.PI + 90
      : 45;
    const offsetX = nearestGreen
      ? Math.cos(Math.atan2(nearestGreen.y, nearestGreen.x)) * 55
      : 45;
    const offsetY = nearestGreen
      ? Math.sin(Math.atan2(nearestGreen.y, nearestGreen.x)) * 55
      : -35;

    const viewCone = createViewCone(
      {
        strokeColor: '#10b981',
        fillColor: '#10b981',
        fillOpacity: 0.22,
        coneAngle: 50,
        coneLength: 130,
        badgeText: nearestGreen?.name
          ? `OPEN VIEW (${nearestGreen.name})`
          : 'OPEN VIEW (녹지조망)',
      },
      `${plateId}-view-cone`
    );
    viewCone.set({
      left: targetCenterX + offsetX,
      top: targetCenterY + offsetY,
      angle: viewAngle,
    });
    viewCone.vectorLayer = '02_PLATE_DIAGRAMS';
    viewCone.plateId = plateId;
    canvas.add(viewCone);
  }

  if (plateId === 'oma-axon-mass' || plateId === 'wind-rose') {
    const windVec = createWindVector(
      {
        windType: 'summer',
        strokeColor: '#0284c7',
        strokeWidth: 3,
        streamCount: 3,
        badgeText: 'PREVAILING WIND (SE)',
      },
      `${plateId}-wind-summer`
    );
    windVec.set({ left: cx + 180, top: cy + 120, angle: -140 });
    windVec.vectorLayer = '02_PLATE_DIAGRAMS';
    windVec.plateId = plateId;
    canvas.add(windVec);
  }

  if (plateId === 'transit-walk') {
    // 실제 도로망을 따라 걸어서 닿는 범위 (권역마다 굵은 반투명 바탕 + 중심선 한 개씩)
    const ws = computeWalkshed(gis);
    const limits = ws.bandsMin.map((m) => m * WALK_SPEED_M_PER_MIN);
    if (ws.ok) {
      const ppm = gis.pxPerMeter || 1;
      const pathFor = (pred: (band: number) => boolean) => {
        const parts: string[] = [];
        ws.edges.forEach((e) =>
          splitEdgeByBands(e, limits).forEach((sg) => {
            if (!pred(sg.band)) return;
            parts.push(`M ${(cx + sg.p.x).toFixed(1)} ${(cy + sg.p.y).toFixed(1)} L ${(cx + sg.q.x).toFixed(1)} ${(cy + sg.q.y).toFixed(1)}`);
          })
        );
        return parts.join(' ');
      };
      for (let b = limits.length - 1; b >= 0; b--) {
        const d = pathFor((band) => band <= b);
        if (!d) continue;
        const glow = new fabric.Path(d, {
          fill: '',
          stroke: WALK_BAND_COLORS[b],
          strokeWidth: Math.max(10, 22 * ppm),
          strokeLineCap: 'round',
          strokeLineJoin: 'round',
          opacity: 0.28,
          objectCaching: false,
        });
        canvas.add(styleVectorHandle(glow, `${plateId}-walkshed-area-${b}`, `도보 ${ws.bandsMin[b]}분권 (도로를 따라 ${limits[b]}m)`, '03_ZONING_GREEN_TOPO'));
      }
      limits.forEach((L, b) => {
        const d = pathFor((band) => band === b);
        if (!d) return;
        const line = new fabric.Path(d, {
          fill: '',
          stroke: WALK_BAND_COLORS[b],
          strokeWidth: 3.2,
          strokeLineCap: 'round',
          objectCaching: false,
        });
        canvas.add(styleVectorHandle(line, `${plateId}-walkshed-line-${b}`, `도보 ${ws.bandsMin[b]}분 안 도로 (${L}m)`, '02_PLATE_DIAGRAMS'));
      });
    }

    const ranked = transits
      .map((tr, i) => ({ tr, m: ws.transitWalkM[i] }))
      .filter((o) => Math.hypot(o.tr.x, o.tr.y) <= 320)
      .sort((a, b) => a.m - b.m)
      .slice(0, 6);
    ranked.forEach(({ tr, m }, idx) => {
      const walkTxt = Number.isFinite(m)
        ? `도보 ${Math.max(1, Math.round(m / WALK_SPEED_M_PER_MIN))}분 · ${Math.round(m)}m`
        : `직선 ${tr.distMeters}m`;
      const pin = createLandmarkPin(
        {
          strokeColor: tr.kind === 'subway' ? '#0a0a0a' : '#2563eb',
          fillColor: tr.kind === 'subway' ? '#0a0a0a' : '#2563eb',
          badgeText: `${tr.name} (${walkTxt})`,
        },
        `${plateId}-transit-pin-${idx}`
      );
      pin.set({ left: cx + tr.x, top: cy + tr.y });
      pin.diagramLabel = `대중교통 노드: ${tr.name} (${walkTxt})`;
      pin.vectorLayer = '02_PLATE_DIAGRAMS';
      pin.plateId = plateId;
      canvas.add(pin);
    });
  }

  if (plateId === 'amenity-poi') {
    const POI_COL: Record<string, string> = {
      food: '#f97316',
      cafe: '#f97316',
      retail: '#eab308',
      life: '#eab308',
      medical: '#dc2626',
      edu: '#16a34a',
      finance: '#2563eb',
      transit: '#0a0a0a',
    };
    (gis.poiNodes || []).slice(0, 80).forEach((n, idx) => {
      if (Math.hypot(n.x, n.y) > 330) return;
      const col = POI_COL[n.category] || '#7c3aed';
      const dot = new fabric.Circle({
        left: cx + n.x,
        top: cy + n.y,
        radius: 7.5,
        fill: col,
        stroke: '#ffffff',
        strokeWidth: 1.5,
        originX: 'center',
        originY: 'center',
      });
      canvas.add(
        styleVectorHandle(
          dot,
          `${plateId}-poi-${idx}`,
          `${n.categoryLabelKo}: ${n.name} (${n.distMeters}m)`,
          '02_PLATE_DIAGRAMS'
        )
      );
    });
  }

  if (plateId === 'oma-axon-mass') {
    const noiseObj = createNoiseSource(
      {
        strokeColor: '#ef4444',
        fillColor: '#ef4444',
        waveCount: 2,
        badgeText: 'TRAFFIC NOISE',
      },
      `${plateId}-noise-main`
    );
    noiseObj.set({
      left: targetCenterX + 10,
      top: targetCenterY + 115,
      scaleX: 0.85,
      scaleY: 0.85,
    });
    noiseObj.vectorLayer = '02_PLATE_DIAGRAMS';
    noiseObj.plateId = plateId;
    canvas.add(noiseObj);
  }

  const siteLabel = createTextLabel(
    {
      text: 'SITE',
      fontSize: 13,
      textColor: '#ffffff',
      hasBgBox: true,
      bgColor: '#0a0a0a',
      bgOpacity: 0.95,
      borderColor: '#0a0a0a',
      borderRadius: 0,
      paddingX: 10,
      paddingY: 5,
    },
    `${plateId}-site-label`
  );
  siteLabel.set({ left: targetCenterX, top: targetCenterY });
  siteLabel.vectorLayer = '06_FRAME_AND_LABELS';
  siteLabel.plateId = plateId;
  canvas.add(siteLabel);

  canvas.discardActiveObject();
  canvas.requestRenderAll();
}

/**
 * UNGROUP A FABRIC GROUP INTO INDIVIDUAL SELECTABLE VECTOR OBJECTS ON THE CANVAS!
 */
export function ungroupSelectedFabricObject(
  canvas: fabric.Canvas,
  activeObj: FabricDiagramObject
): fabric.Object[] {
  if (activeObj.type !== 'group') return [activeObj];

  const group = activeObj as unknown as fabric.Group;
  const items = group.getObjects();
  group._restoreObjectsState();
  const parentLayer = activeObj.vectorLayer || '02_PLATE_DIAGRAMS';
  const parentPlate = activeObj.plateId;
  canvas.remove(group);

  const released: fabric.Object[] = [];
  items.forEach((item, idx) => {
    const dItem = item as FabricDiagramObject;
    dItem.id = `${activeObj.id || 'el'}-part-${idx}-${Date.now()}`;
    dItem.diagramType = activeObj.diagramType || 'polygon-zone';
    dItem.diagramLabel = `${activeObj.diagramLabel || '요소'} (세부벡터 #${
      idx + 1
    })`;
    dItem.vectorLayer = parentLayer;
    dItem.plateId = parentPlate;
    dItem.customProps = {
      fillColor:
        typeof item.fill === 'string' && item.fill !== 'transparent'
          ? item.fill
          : '#0a0a0a',
      fillOpacity: item.opacity ?? 1,
      strokeColor:
        typeof item.stroke === 'string' && item.stroke !== 'transparent'
          ? item.stroke
          : '#0a0a0a',
      strokeWidth: item.strokeWidth ?? 2,
    };
    dItem.set({
      selectable: true,
      evented: true,
      transparentCorners: false,
      cornerColor: '#0a0a0a',
      cornerStrokeColor: '#ffffff',
      borderColor: '#0a0a0a',
      cornerSize: 8,
      cornerStyle: 'rect',
    });
    canvas.add(dItem);
    released.push(dItem);
  });

  canvas.requestRenderAll();
  return released;
}

/**
 * PURE LAYERED VECTOR SVG EXPORT ENGINE (FOR ADOBE ILLUSTRATOR / RHINO / INKSCAPE)
 * Groups all vectors on the active plate into clean Illustrator layers (`<g id="01_TARGET_SITE">`, etc.)
 */
export function exportLayeredPureVectorSvg(
  canvas: fabric.Canvas,
  options: {
    includeBackgroundRaster: boolean;
    plateId?: SiteDiaPlateId;
  }
): string {
  const width = canvas.width || 1120;
  const height = canvas.height || 768;
  const platePrefix = (options.plateId || 'PLATE').toUpperCase();

  const layerBuckets: Record<string, string[]> = {
    [`${platePrefix}_00_BACKGROUND_MAP`]: [],
    [`${platePrefix}_01_TARGET_SITE`]: [],
    [`${platePrefix}_02_PLATE_DIAGRAMS`]: [],
    [`${platePrefix}_03_ZONING_GREEN_TOPO`]: [],
    [`${platePrefix}_04_ROAD_AND_PARCEL`]: [],
    [`${platePrefix}_05_CONTEXT_BUILDINGS`]: [],
    [`${platePrefix}_06_FRAME_AND_LABELS`]: [],
  };

  const allObjects = canvas.getObjects() as FabricDiagramObject[];

  allObjects.forEach((obj) => {
    if (obj.visible === false || obj.isGridLine || (obj as any).isTempHelper) {
      return;
    }

    if (obj.isBackgroundSite) {
      if (options.includeBackgroundRaster) {
        layerBuckets[`${platePrefix}_00_BACKGROUND_MAP`].push(obj.toSVG());
      }
      return;
    }

    const layerId = obj.vectorLayer || '02_PLATE_DIAGRAMS';
    const bucketKey = `${platePrefix}_${layerId}`;
    const targetBucket =
      layerBuckets[bucketKey] ||
      layerBuckets[`${platePrefix}_02_PLATE_DIAGRAMS`];

    const elemId = (obj.id || 'vec').replace(/[^a-zA-Z0-9_-]/g, '_');
    const rawSvg = obj.toSVG();
    targetBucket.push(`<g id="${elemId}">\n${rawSvg}</g>`);
  });

  const layerGroupsXml = Object.entries(layerBuckets)
    .filter(([, items]) => items.length > 0)
    .map(
      ([layerName, items]) =>
        `  <g id="${layerName}" inkscape:groupmode="layer" inkscape:label="${layerName}">\n    ${items.join(
          '\n    '
        )}\n  </g>`
    )
    .join('\n');

  return [
    `<?xml version="1.0" encoding="UTF-8" standalone="no"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" version="1.1" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    layerGroupsXml,
    `</svg>`,
  ].join('\n');
}

/**
 * Preview Canvas Renderer for the 12 Plate Deck Grid cards (BIG / OMA Stark Editorial Style)
 * Uses the EXACT SAME RealSiteGisDataset AND optional captured VWorld Map Underlay as the Vector Studio!
 */
/** 모든 도판에 한 번에 적용하는 공통 출력 설정 */
export interface PlateStyleOptions {
  background: 'white' | 'transparent' | string;
  showTitle: boolean;
  showLegend: boolean;
  showNorthArrow: boolean;
  showScaleBar: boolean;
  siteMarker: 'none' | 'triangle' | 'dot' | 'cross';
  siteMarkerColor: string;
  siteMarkerScale: number;
  palette: string;
  /** 도판 그리는 방식: 기본 / 미니멀 라인 / 해칭 포셰 / 액소노메트릭 돌출 */
  renderStyle: PlateRenderStyle;
}

export type PlateRenderStyle = 'default' | 'line' | 'hatch' | 'axon';

export const PLATE_RENDER_STYLES: { id: PlateRenderStyle; label: string; hint: string }[] = [
  { id: 'default', label: '기본', hint: '면 색 + 옅은 외곽선' },
  { id: 'line', label: '미니멀 라인', hint: '흰 바탕, 가는 선, 대지만 빨강' },
  { id: 'hatch', label: '해칭 포셰', hint: '사선 해칭, 손 도면 느낌' },
  { id: 'axon', label: '입체(액소)', hint: '층수만큼 건물을 세워 그림자와 함께' },
];

function parseColor(c: string): [number, number, number] | null {
  const h = c.trim();
  if (/^#([0-9a-f]{3}){1,2}$/i.test(h)) {
    const x = h.length === 4 ? h.slice(1).split('').map((d) => d + d).join('') : h.slice(1);
    return [parseInt(x.slice(0, 2), 16), parseInt(x.slice(2, 4), 16), parseInt(x.slice(4, 6), 16)];
  }
  const m = h.match(/rgba?\(([^)]+)\)/i);
  if (m) {
    const [r, g, b] = m[1].split(',').map((v) => parseFloat(v));
    return [r, g, b];
  }
  return null;
}

function shadeColor(c: string, amt: number): string {
  const rgb = parseColor(c);
  if (!rgb) return c;
  const f = (v: number) => Math.round(Math.max(0, Math.min(255, amt < 0 ? v * (1 + amt) : v + (255 - v) * amt)));
  return `rgb(${f(rgb[0])},${f(rgb[1])},${f(rgb[2])})`;
}

function isDarkColor(c: string): boolean {
  const rgb = parseColor(c);
  if (!rgb) return false;
  return 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2] < 110;
}

export const DEFAULT_PLATE_STYLE: PlateStyleOptions = {
  background: 'white',
  showTitle: true,
  showLegend: true,
  showNorthArrow: true,
  showScaleBar: true,
  siteMarker: 'none',
  siteMarkerColor: '#ef4444',
  siteMarkerScale: 1,
  palette: 'default',
  renderStyle: 'default',
};

function niceScaleLength(maxMeters: number): number {
  const steps = [10, 20, 25, 50, 100, 200, 250, 500, 1000];
  let best = steps[0];
  for (const s of steps) if (s <= maxMeters) best = s;
  return best;
}

export function renderSiteDiaPlateToCanvas(
  canvas: HTMLCanvasElement,
  options: {
    plateId: SiteDiaPlateId;
    address: string;
    lat: number;
    lng: number;
    radiusMeters: 250 | 500 | 1000;
    frameShape: PlateFrameShape;
    includeHeaderAndLegend?: boolean;
    underlayImage?: HTMLImageElement | null;
    showUnderlayMap?: boolean;
    style?: Partial<PlateStyleOptions>;
  }
): void {
  const st: PlateStyleOptions = { ...DEFAULT_PLATE_STYLE, ...(options.style || {}) };
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const {
    plateId,
    address,
    lat,
    lng,
    radiusMeters,
    frameShape,
    includeHeaderAndLegend = true,
    underlayImage = null,
    showUnderlayMap = true,
  } = options;

  const plateMeta =
    SITEDIA_PLATES.find((p) => p.id === plateId) || SITEDIA_PLATES[0];

  const W = canvas.width;
  const H = canvas.height;

  ctx.clearRect(0, 0, W, H);
  if (st.background !== 'transparent') {
    ctx.fillStyle = st.background === 'white' ? '#ffffff' : st.background;
    ctx.fillRect(0, 0, W, H);
  }

  const centerX = W / 2;
  const centerY = includeHeaderAndLegend ? H * 0.47 : H / 2;
  const frameRadius = Math.min(W, H) * (includeHeaderAndLegend ? 0.35 : 0.43);

  const gis = getCachedOrFallbackGisData(lat, lng, radiusMeters);
  const mapScale = frameRadius / 340;

  ctx.save();

  ctx.beginPath();
  if (frameShape === 'circle') {
    ctx.arc(centerX, centerY, frameRadius, 0, Math.PI * 2);
  } else {
    ctx.rect(
      centerX - frameRadius,
      centerY - frameRadius,
      frameRadius * 2,
      frameRadius * 2
    );
  }
  ctx.clip();

  ctx.fillStyle = plateId === 'void-ground' ? '#0a0a0a' : '#f7f7f4';
  ctx.fillRect(
    centerX - frameRadius,
    centerY - frameRadius,
    frameRadius * 2,
    frameRadius * 2
  );

  ctx.translate(centerX, centerY);
  ctx.scale(mapScale, mapScale);

  // Draw the actual captured VWorld Map Underlay in the EXACT same (-560,-384,1120,768) coordinate space as the vectors!
  if (underlayImage && showUnderlayMap) {
    ctx.save();
    ctx.globalAlpha = plateId === 'figure-ground' ? 0.16 : 0.32;
    ctx.filter = 'grayscale(100%) contrast(115%)';
    ctx.drawImage(underlayImage, -560, -384, 1120, 768);
    ctx.restore();
  }

  // 1. Zoning / Green / Topography
  if (plateId === 'land-zoning') {
    if (gis.zoningPolygons && gis.zoningPolygons.length > 0) {
      const getZoneColor = (uname: string) => {
        if (uname.includes('상업')) return { fill: '#f7c3c9', stroke: '#e11d48' };
        if (uname.includes('준주거')) return { fill: '#f9d3ad', stroke: '#ea580c' };
        if (uname.includes('주거')) return { fill: '#f8e7a6', stroke: '#ca8a04' };
        if (uname.includes('공업')) return { fill: '#d8d0f4', stroke: '#7c3aed' };
        if (uname.includes('녹지') || uname.includes('관리')) return { fill: '#c9ebd3', stroke: '#16a34a' };
        return { fill: '#e2e8f0', stroke: '#475569' };
      };
      // 구멍(내부 링)은 자료에서 빠져 있어 큰 지역이 작은 지역을 덮을 수 있음 → 넓은 것부터 그려 작은 지역이 위에 오게
      const ringArea = (pts: { x: number; y: number }[]) =>
        Math.abs(pts.reduce((acc, p, i) => { const q = pts[(i + 1) % pts.length]; return acc + p.x * q.y - q.x * p.y; }, 0)) / 2;
      [...gis.zoningPolygons].sort((p1, p2) => ringArea(p2.points) - ringArea(p1.points)).forEach((zp) => {
        if (zp.points.length < 3) return;
        const { fill, stroke } = getZoneColor(zp.uname);
        ctx.save();
        ctx.translate(zp.x, zp.y);
        ctx.beginPath();
        zp.points.forEach((pt, idx) => {
          if (idx === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        });
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 1.4;
        ctx.setLineDash([5, 4]);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      });
    } else {
      // 경계 자료가 없으면 아무 색이나 칠하지 않는다 — 대지 용도지역을 알면 그 색으로 옅게, 안내 문구 표시
      const tz = gis.targetZoningName || '';
      const zc: Record<string, string> = { 상업: 'rgba(251,113,133,0.22)', 준주거: 'rgba(251,146,60,0.22)', 주거: 'rgba(250,204,21,0.22)', 공업: 'rgba(167,139,250,0.22)', 녹지: 'rgba(74,222,128,0.22)', 관리: 'rgba(74,222,128,0.22)' };
      const key = ['상업', '준주거', '주거', '공업', '녹지', '관리'].find((k) => tz.includes(k));
      if (key) {
        ctx.fillStyle = zc[key];
        ctx.beginPath();
        ctx.arc(0, 0, 340, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#57534e';
      ctx.font = `600 15px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.fillText(tz ? `주변 용도지역 경계 자료 없음 — 대지: ${tz}` : '용도지역 경계 자료를 불러오지 못했습니다', 0, -290);
      ctx.textAlign = 'left';
    }
  }

  if (plateId === 'green-network' || plateId === 'oma-axon-mass') {
    gis.greens.forEach((g) => {
      if (g.points.length < 3) return;
      ctx.save();
      ctx.translate(g.x, g.y);
      ctx.beginPath();
      g.points.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      });
      ctx.closePath();
      ctx.fillStyle =
        g.kind === 'water'
          ? 'rgba(2, 132, 199, 0.38)'
          : plateId === 'green-network'
          ? 'rgba(34, 197, 94, 0.5)'
          : 'rgba(34, 197, 94, 0.24)';
      ctx.fill();
      ctx.strokeStyle = g.kind === 'water' ? '#0284c7' : '#16a34a';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.restore();
    });
  }

  const demOk = gis.elevation?.isRealNgiiDem && gis.elevation.cells.length > 0;
  if (plateId === 'topography-slope' && demOk) {
    const iv = niceContourInterval(gis.elevation.elevDiffM);
    drawDemContours(ctx, gis.elevation, iv, 5);
  }

  if (plateId === 'terrain-slope' && demOk) {
    const el = gis.elevation;
    const cw = 660 / el.cols, chh = 660 / el.rows;
    el.cells.forEach((c) => {
      const d = c.slopeDeg;
      ctx.fillStyle = d < 2 ? '#f0fdf4' : d < 5 ? '#bbf7d0' : d < 10 ? '#fde047' : d < 15 ? '#fb923c' : '#dc2626';
      ctx.fillRect(c.x - cw / 2, c.y - chh / 2, cw + 0.5, chh + 0.5);
    });
    drawDemContours(ctx, el, niceContourInterval(el.elevDiffM), 5);
    // 경사향 화살표 (내리막 방향), 2칸마다
    ctx.strokeStyle = 'rgba(28,25,23,0.7)';
    ctx.fillStyle = 'rgba(28,25,23,0.7)';
    ctx.lineWidth = 1;
    el.cells.forEach((c) => {
      if (c.gx % 2 || c.gy % 2 || c.slopeDeg < 1) return;
      // aspectDeg는 오르막 방향으로 계산돼 있어 180° 돌려 내리막을 가리킴
      const a = ((c.aspectDeg + 180) * Math.PI) / 180;
      const len = Math.min(cw * 0.8, 6 + c.slopeDeg * 1.2);
      const dx = Math.sin(a) * len, dy = -Math.cos(a) * len;
      ctx.beginPath();
      ctx.moveTo(c.x - dx / 2, c.y - dy / 2);
      ctx.lineTo(c.x + dx / 2, c.y + dy / 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(c.x + dx / 2, c.y + dy / 2, 1.6, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  if ((plateId === 'terrain-slope' || plateId === 'topography-slope') && !demOk) {
    ctx.fillStyle = '#78716c';
    ctx.font = `600 22px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.fillText('DEM 표고 자료를 불러오지 못했습니다', 0, -250);
    ctx.textAlign = 'left';
  }

  // 1A. 건물 밀도 격자 (실측 건축면적 기반)
  if (plateId === 'building-density') {
    const ppm = gis.pxPerMeter || 1;
    const cell = 40 * ppm;
    const bins = new Map<string, number>();
    gis.buildings.forEach((b) => {
      const a = b.footprintAreaSqm || 0;
      if (!a) return;
      const key = Math.floor(b.x / cell) + ',' + Math.floor(b.y / cell);
      bins.set(key, (bins.get(key) || 0) + a);
    });
    bins.forEach((sum, key) => {
      const [i, j] = key.split(',').map(Number);
      const r = sum / 1600;
      ctx.fillStyle = r >= 0.45 ? 'rgba(185,28,28,0.75)' : r >= 0.3 ? 'rgba(249,115,22,0.7)' : r >= 0.15 ? 'rgba(252,211,77,0.7)' : 'rgba(254,243,199,0.8)';
      ctx.fillRect(i * cell, j * cell, cell, cell);
    });
    ctx.strokeStyle = 'rgba(120,113,108,0.25)';
    ctx.lineWidth = 0.5;
    for (let v = -12; v <= 12; v++) {
      ctx.beginPath(); ctx.moveTo(v * cell, -600); ctx.lineTo(v * cell, 600); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-600, v * cell); ctx.lineTo(600, v * cell); ctx.stroke();
    }
  }

  // 1B. Cadastral Parcels on Plate 06
  if (plateId === 'cadastral-parcel' && gis.parcels.length > 0) {
    const isLinear = (jm: string) => /도|천|구|제/.test(jm) && !/대/.test(jm);
    gis.parcels.forEach((parcel) => {
      if (parcel.points.length < 3) return;
      const linear = isLinear(parcel.jimok || '');
      const a = parcel.areaSqm || 0;
      ctx.save();
      ctx.translate(parcel.x, parcel.y);
      ctx.beginPath();
      parcel.points.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      });
      ctx.closePath();
      ctx.fillStyle = linear
        ? '#ffffff'
        : !a
        ? '#ececec'
        : a >= 1000
        ? 'rgba(23, 23, 23, 0.62)'
        : a >= 330
        ? 'rgba(115, 115, 115, 0.45)'
        : 'rgba(212, 212, 212, 0.6)';
      ctx.fill();
      ctx.strokeStyle = '#262626';
      ctx.lineWidth = 0.7;
      ctx.stroke();
      ctx.restore();
    });
    // 지번 표기: 화면에서 충분히 큰 필지만
    const ppm = gis.pxPerMeter || 1;
    ctx.font = `500 7px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    gis.parcels.forEach((parcel) => {
      if (!parcel.jibun || isLinear(parcel.jimok || '')) return;
      if ((parcel.areaSqm || 0) * ppm * ppm < 900) return;
      if (Math.hypot(parcel.x, parcel.y) > 320) return;
      const num = parcel.jibun.replace(/^.*?(\d+(-\d+)?).*$/, '$1');
      ctx.fillStyle = (parcel.areaSqm || 0) >= 1000 ? '#ffffff' : '#171717';
      ctx.fillText(num, parcel.x, parcel.y);
    });
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }

  if ((plateId === 'land-use-status' || plateId === 'road-frontage' || plateId === 'parcel-shape') && gis.parcels.length > 0) {
    gis.parcels.forEach((parcel) => {
      if (parcel.points.length < 3) return;
      const isRoadParcel = /도|천|구|제/.test(parcel.jimok || '') && !/대/.test(parcel.jimok || '');
      if (isRoadParcel) return;
      ctx.save();
      ctx.translate(parcel.x, parcel.y);
      ctx.beginPath();
      parcel.points.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      });
      ctx.closePath();
      ctx.fillStyle = parcelAttrColor(plateId, parcel) || '#e7e5e4';
      ctx.fill();
      const corner = plateId === 'road-frontage' && /각/.test(parcel.roadSide || '');
      ctx.strokeStyle = corner ? '#0a0a0a' : 'rgba(41,37,36,0.55)';
      ctx.lineWidth = corner ? 2.2 : 0.6;
      ctx.stroke();
      ctx.restore();
    });
  }

  let lpLegend: { t: string; c?: string }[] | null = null;
  if (plateId === 'land-price' && gis.parcels.length > 0) {
    const LP_COLS = ['#eff6ff', '#bfdbfe', '#60a5fa', '#2563eb', '#1e3a8a'];
    const vals = gis.parcels
      .map((q) => q.officialPricePerSqm || 0)
      .filter((v) => v > 0)
      .sort((a, b) => a - b);
    const brk = [0.2, 0.4, 0.6, 0.8].map((f) => vals[Math.min(vals.length - 1, Math.floor(vals.length * f))]);
    const cls = (v: number) => brk.filter((b) => v >= b).length;
    gis.parcels.forEach((parcel) => {
      if (parcel.points.length < 3) return;
      const v = parcel.officialPricePerSqm || 0;
      ctx.save();
      ctx.translate(parcel.x, parcel.y);
      ctx.beginPath();
      parcel.points.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      });
      ctx.closePath();
      ctx.fillStyle = v > 0 && vals.length ? LP_COLS[cls(v)] : '#ececec';
      ctx.fill();
      ctx.strokeStyle = 'rgba(30,58,138,0.45)';
      ctx.lineWidth = 0.6;
      ctx.stroke();
      ctx.restore();
    });
    if (vals.length) {
      const man = (v: number) => Math.round(v / 10000).toLocaleString('ko-KR');
      const edges = [vals[0], ...brk, vals[vals.length - 1]];
      const yr = gis.parcels.find((q) => q.gosiYear)?.gosiYear;
      const lines = [
        `공시지가 구간 (만원/㎡${yr ? ', ' + yr + '년' : ''})`,
        ...LP_COLS.map((_, k) => `${man(edges[k])} ~ ${man(edges[k + 1])}`),
      ];
      lpLegend = lines.map((t, k) => ({ t, c: k > 0 ? LP_COLS[k - 1] : undefined }));
    }
  }

  // 2. Real Roads (Polylines & Road Parcels)
  gis.roads.forEach((road) => {
    if (road.points.length < 2) return;
    const { stroke, opacity } = getRoadStyleForPlate(road.tier, plateId);
    ctx.save();
    ctx.globalAlpha = opacity;

    if (road.isClosedPolygon && road.points.length >= 3) {
      ctx.beginPath();
      road.points.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      });
      ctx.closePath();
      ctx.fillStyle =
        plateId === 'road-hierarchy'
          ? 'rgba(239, 68, 68, 0.32)'
          : 'rgba(221, 227, 234, 0.85)';
      ctx.fill();
      ctx.strokeStyle = plateId === 'road-hierarchy' ? stroke : 'rgba(184,195,208,0.7)';
      ctx.lineWidth = plateId === 'road-hierarchy' ? 1 : 0.6;
      ctx.stroke();
      ctx.restore();
      return;
    }

    ctx.strokeStyle = stroke;
    ctx.lineWidth = road.widthPx;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    road.points.forEach((pt, idx) => {
      if (idx === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    });
    ctx.stroke();
    ctx.restore();
  });

  // 2-1. 도보 등시선 바탕 (도로를 따라 닿는 범위를 굵고 옅게 — 건물 아래)
  const walkshed = plateId === 'transit-walk' ? computeWalkshed(gis) : null;
  const walkLimits = walkshed ? walkshed.bandsMin.map((m) => m * WALK_SPEED_M_PER_MIN) : [];
  if (walkshed?.ok) {
    const ppm = gis.pxPerMeter || 1;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let b = walkLimits.length - 1; b >= 0; b--) {
      ctx.strokeStyle = WALK_BAND_COLORS[b];
      ctx.globalAlpha = 0.28;
      ctx.lineWidth = Math.max(10, 22 * ppm);
      ctx.beginPath();
      walkshed.edges.forEach((e) => {
        splitEdgeByBands(e, walkLimits).forEach((sg) => {
          if (sg.band > b) return;
          ctx.moveTo(sg.p.x, sg.p.y);
          ctx.lineTo(sg.q.x, sg.q.y);
        });
      });
      ctx.stroke();
    }
    ctx.restore();
  }

  // 3. 실제 태양 위치로 계산한 그림자 (동지 기준) — 건물보다 먼저 그림
  if (plateId === 'sun-shadow' || plateId === 'oma-axon-mass') {
    const ppm = gis.pxPerMeter || 1;
    // 9·15시(옅게)를 먼저, 정오(진하게)를 위에 — 정오 그림자가 가려지지 않게
    const hours = plateId === 'sun-shadow' ? [9, 15, 12] : [12];
    const tones = plateId === 'sun-shadow' ? ['#e1e6ee', '#e1e6ee', '#aab6c8'] : ['#d3dae4'];
    hours.forEach((hr, hi) => {
      const sun = sunPosition(lat, lng, WINTER_SOLSTICE_DOY, hr);
      ctx.fillStyle = tones[hi];
      gis.buildings.forEach((b) => {
        const h = b.heightEstimated ? 0 : b.heightMeters > 0 ? b.heightMeters : b.floorsEstimated ? 0 : b.floors * 3.3;
        if (!h) return;
        const off = shadowOffsetMeters(h, sun);
        if (!off) return;
        const dx = Math.max(-250, Math.min(250, off.dx * ppm));
        const dy = Math.max(-250, Math.min(250, off.dy * ppm));
        const pts = b.points && b.points.length >= 3
          ? b.points
          : [{ x: -b.w / 2, y: -b.h / 2 }, { x: b.w / 2, y: -b.h / 2 }, { x: b.w / 2, y: b.h / 2 }, { x: -b.w / 2, y: b.h / 2 }];
        ctx.save();
        ctx.translate(b.x, b.y);
        if (!(b.points && b.points.length >= 3)) ctx.rotate((b.angle * Math.PI) / 180);
        // 각 변을 그림자 방향으로 쓸어낸 사각형 + 옮긴 외곽선 = 그림자 영역
        // 변마다 따로 채움 — 한 경로로 합치면 앞·뒷면 사각형의 감김 방향이 서로 상쇄됨
        pts.forEach((pt, i) => {
          const q = pts[(i + 1) % pts.length];
          ctx.beginPath();
          ctx.moveTo(pt.x, pt.y);
          ctx.lineTo(q.x, q.y);
          ctx.lineTo(q.x + dx, q.y + dy);
          ctx.lineTo(pt.x + dx, pt.y + dy);
          ctx.closePath();
          ctx.fill();
        });
        ctx.beginPath();
        pts.forEach((pt, i) => (i === 0 ? ctx.moveTo(pt.x + dx, pt.y + dy) : ctx.lineTo(pt.x + dx, pt.y + dy)));
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      });
    });
  }

  // 3. Real Buildings — 도판 스타일(기본/라인/해칭/액소)에 따라 그리는 방식만 바꾸고, 색이 담은 뜻은 그대로 둔다
  const look = st.renderStyle || 'default';
  const bPath = (b: RealGisBuilding, dy = 0) => {
    ctx.beginPath();
    if (b.points && b.points.length >= 3) {
      b.points.forEach((pt, idx) => (idx === 0 ? ctx.moveTo(b.x + pt.x, b.y + pt.y + dy) : ctx.lineTo(b.x + pt.x, b.y + pt.y + dy)));
    } else {
      const a = (b.angle * Math.PI) / 180, c = Math.cos(a), sn = Math.sin(a);
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([u, v], idx) => {
        const x = (u * b.w) / 2, y = (v * b.h) / 2;
        const px = b.x + x * c - y * sn, py = b.y + x * sn + y * c + dy;
        if (idx === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      });
    }
    ctx.closePath();
  };
  const bPts = (b: RealGisBuilding): { x: number; y: number }[] => {
    if (b.points && b.points.length >= 3) return b.points.map((pt) => ({ x: b.x + pt.x, y: b.y + pt.y }));
    const a = (b.angle * Math.PI) / 180, c = Math.cos(a), sn = Math.sin(a);
    return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => {
      const x = (u * b.w) / 2, y = (v * b.h) / 2;
      return { x: b.x + x * c - y * sn, y: b.y + x * sn + y * c };
    });
  };
  const isClear = (fill: string) => /^rgba\([^)]*,\s*0\)$/.test(fill.replace(/\s/g, '')) || fill === 'transparent';
  const isNeutral = (fill: string) => fill === '#d6d3d1' || (plateId === 'amenity-poi' && fill === '#e7e5e4');
  let hatchDark: CanvasPattern | null = null;
  let hatchLight: CanvasPattern | null = null;
  if (look === 'hatch') {
    const mk = (col: string) => {
      const pc = document.createElement('canvas');
      pc.width = pc.height = 7;
      const x = pc.getContext('2d')!;
      x.strokeStyle = col;
      x.lineWidth = 0.8;
      x.beginPath(); x.moveTo(0, 7); x.lineTo(7, 0); x.moveTo(-1, 1); x.lineTo(1, -1); x.moveTo(6, 8); x.lineTo(8, 6); x.stroke();
      return ctx.createPattern(pc, 'repeat');
    };
    hatchDark = mk('rgba(28,25,23,0.75)');
    hatchLight = mk('rgba(255,255,255,0.7)');
  }

  if (look === 'axon') {
    const ppm = gis.pxPerMeter || 1;
    const hPx = (b: RealGisBuilding) => {
      const m = b.heightMeters > 0 ? b.heightMeters : b.floors > 0 ? b.floors * 3.3 : 6;
      return Math.min(110, m * ppm * 0.55);
    };
    const order = [...gis.buildings].sort((a, b) => a.y - b.y);
    // 바닥 그림자 (남동쪽으로 옅게)
    ctx.fillStyle = 'rgba(30,41,59,0.10)';
    order.forEach((b) => {
      const { fill } = getBuildingColorForPlate(b, plateId, st.palette);
      if (isClear(fill)) return;
      const h = hPx(b);
      ctx.save(); ctx.translate(h * 0.55, h * 0.3); bPath(b); ctx.fill(); ctx.restore();
    });
    order.forEach((b) => {
      const { fill, stroke } = getBuildingColorForPlate(b, plateId, st.palette);
      if (isClear(fill)) {
        bPath(b); ctx.strokeStyle = stroke; ctx.lineWidth = 0.6; ctx.stroke();
        return;
      }
      const roof = isNeutral(fill) ? '#ffffff' : fill;
      const wall = isNeutral(fill) ? '#cbd5e1' : shadeColor(fill, -0.28);
      const h = hPx(b);
      const pts = bPts(b);
      ctx.fillStyle = wall;
      pts.forEach((p, i) => {
        const q = pts[(i + 1) % pts.length];
        ctx.beginPath();
        ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.lineTo(q.x, q.y - h); ctx.lineTo(p.x, p.y - h);
        ctx.closePath(); ctx.fill();
      });
      bPath(b, -h);
      ctx.fillStyle = roof;
      ctx.fill();
      ctx.strokeStyle = plateId === 'figure-ground' || plateId === 'void-ground' ? 'rgba(148,163,184,0.5)' : 'rgba(51,65,85,0.45)';
      ctx.lineWidth = 0.5;
      ctx.stroke();
    });
  } else {
    gis.buildings.forEach((b) => {
      const { fill, stroke } = getBuildingColorForPlate(b, plateId, st.palette);
      bPath(b);
      if (look === 'line' && !isClear(fill)) {
        if (isNeutral(fill)) {
          ctx.strokeStyle = '#8a8a86';
          ctx.lineWidth = 0.6;
          ctx.stroke();
        } else {
          ctx.fillStyle = fill;
          ctx.fill();
        }
        return;
      }
      if (look === 'hatch' && !isClear(fill)) {
        const base = isNeutral(fill) ? '#fbfaf6' : fill;
        ctx.fillStyle = base;
        ctx.fill();
        const pat = isDarkColor(base) ? hatchLight : hatchDark;
        if (pat) { ctx.fillStyle = pat; ctx.fill(); }
        ctx.strokeStyle = plateId === 'void-ground' ? '#f5f5f4' : '#1c1917';
        ctx.lineWidth = 0.8;
        ctx.stroke();
        return;
      }
      ctx.fillStyle = fill;
      // 색으로 구분하는 도판은 검은 외곽선 대신 옅은 머리카락 선 — 덩어리감은 살리고 무겁지 않게
      const softEdge = fill !== stroke && !isClear(fill) && plateId !== 'nolli-map';
      ctx.strokeStyle = softEdge ? 'rgba(28,25,23,0.30)' : stroke;
      ctx.lineWidth = softEdge ? 0.5 : 0.9;
      ctx.fill();
      ctx.stroke();
    });
  }

  // 3B. 생활편의시설 점
  if (plateId === 'amenity-poi') {
    const POI_COL: Record<string, string> = {
      food: '#f97316', cafe: '#f97316', retail: '#eab308', life: '#eab308', medical: '#dc2626', edu: '#16a34a',
      finance: '#2563eb', transit: '#0a0a0a',
    };
    (gis.poiNodes || []).forEach((n: any) => {
      ctx.beginPath();
      ctx.arc(n.x, n.y, 9, 0, Math.PI * 2);
      ctx.fillStyle = POI_COL[n.category] || '#7c3aed';
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    });
  }

  // 4. Target Site Parcel at (gis.targetParcelOffset)
  ctx.save();
  ctx.translate(gis.targetParcelOffset.x, gis.targetParcelOffset.y);
  ctx.beginPath();
  gis.targetParcelPolygon.forEach((pt, idx) => {
    if (idx === 0) ctx.moveTo(pt.x, pt.y);
    else ctx.lineTo(pt.x, pt.y);
  });
  ctx.closePath();
  ctx.lineJoin = 'round';
  if (look === 'line' || look === 'hatch') {
    // 라인·해칭: 대지를 빨강으로 꽉 채워 한눈에
    ctx.fillStyle = '#e11d48';
    ctx.fill();
    ctx.strokeStyle = look === 'hatch' ? '#1c1917' : '#e11d48';
    ctx.lineWidth = look === 'hatch' ? 1.2 : 1;
    ctx.stroke();
  } else {
    // 흰 후광 → 반투명 채움 → 또렷한 실선: 어떤 바탕색 위에서도 대지가 먼저 읽히게
    ctx.strokeStyle = plateId === 'void-ground' ? 'rgba(0,0,0,0.6)' : 'rgba(255,255,255,0.95)';
    ctx.lineWidth = 6;
    ctx.stroke();
    ctx.fillStyle = look === 'axon' ? 'rgba(225, 29, 72, 0.42)' : 'rgba(225, 29, 72, 0.24)';
    ctx.fill();
    ctx.strokeStyle = '#e11d48';
    ctx.lineWidth = 2.4;
    ctx.stroke();
  }
  ctx.restore();

  // 5. Analytical Overlays
  if (plateId === 'oma-axon-mass' || plateId === 'sun-shadow') {
    // 태양 궤적 평면 투영: 중심=천정, 반지름 300=지평선, 방향=방위각
    const R = 300;
    const proj = (sp: { altitudeDeg: number; azimuthDeg: number }) => {
      const r = R * (1 - sp.altitudeDeg / 90);
      const a = (sp.azimuthDeg * Math.PI) / 180;
      return { x: Math.sin(a) * r, y: -Math.cos(a) * r };
    };
    [
      { doy: SUMMER_SOLSTICE_DOY, label: '하지' },
      { doy: WINTER_SOLSTICE_DOY, label: '동지' },
    ].forEach(({ doy, label }) => {
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 2.6;
      ctx.setLineDash(doy === WINTER_SOLSTICE_DOY ? [] : [8, 5]);
      ctx.beginPath();
      let started = false;
      let noon: { x: number; y: number } | null = null;
      for (let m = 4 * 60; m <= 20 * 60; m += 10) {
        const sp = sunPosition(lat, lng, doy, m / 60);
        if (sp.altitudeDeg < 0) continue;
        const q = proj(sp);
        if (!started) { ctx.moveTo(q.x, q.y); started = true; } else ctx.lineTo(q.x, q.y);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      // 정오 지점 표기
      const sn = sunPosition(lat, lng, doy, 12.3);
      noon = proj(sn);
      ctx.fillStyle = '#f59e0b';
      ctx.beginPath();
      ctx.arc(noon.x, noon.y, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#92400e';
      ctx.font = `700 13px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.fillText(`${label} ${sn.altitudeDeg.toFixed(0)}°`, noon.x, noon.y + 20);
      ctx.textAlign = 'left';
    });
  }

  if (plateId === 'transit-walk' && walkshed?.ok) {
    // 권역별 도로 중심선 (경계에서 색이 정확히 바뀜)
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineWidth = 3.2;
    walkLimits.forEach((_, b) => {
      ctx.strokeStyle = WALK_BAND_COLORS[b];
      ctx.beginPath();
      walkshed.edges.forEach((e) => {
        splitEdgeByBands(e, walkLimits).forEach((sg) => {
          if (sg.band !== b) return;
          ctx.moveTo(sg.p.x, sg.p.y);
          ctx.lineTo(sg.q.x, sg.q.y);
        });
      });
      ctx.stroke();
    });
    ctx.restore();

    // 가까운 정류장·역 4곳에 실제 보행 시간 표기
    const labeled = gis.transits
      .map((tr, i) => ({ tr, m: walkshed.transitWalkM[i] }))
      .filter((o) => Number.isFinite(o.m) && Math.hypot(o.tr.x, o.tr.y) < 330)
      .sort((a, b) => a.m - b.m)
      .slice(0, 4);
    ctx.save();
    ctx.font = `700 13px ${FONT_FAMILY}`;
    labeled.forEach(({ tr, m }) => {
      const nm = tr.name.replace(/\(.*?\)/g, '').trim();
      const txt = `${nm.length > 10 ? nm.slice(0, 9) + '…' : nm} 도보 ${Math.max(1, Math.round(m / WALK_SPEED_M_PER_MIN))}분`;
      const tw = ctx.measureText(txt).width;
      const x = tr.x + 10, y = tr.y - 10;
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.fillRect(x - 4, y - 13, tw + 8, 18);
      ctx.fillStyle = tr.kind === 'subway' ? '#0a0a0a' : '#1d4ed8';
      ctx.fillText(txt, x, y);
    });
    ctx.restore();
  }

  if (plateId === 'transit-walk' && walkshed && !walkshed.ok) {
    ctx.save();
    ctx.font = `700 15px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#525252';
    ctx.fillText('도로망 자료가 없어 도보 권역을 계산하지 못했습니다', 0, -300);
    ctx.textAlign = 'left';
    ctx.restore();
  }

  if (plateId === 'oma-axon-mass' || plateId === 'transit-walk') {
    if (plateId === 'oma-axon-mass') {
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.arc(0, 0, 136, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    gis.transits.slice(0, plateId === 'transit-walk' ? 30 : 8).forEach((tr) => {
      ctx.fillStyle = tr.kind === 'subway' ? '#0a0a0a' : '#2563eb';
      ctx.beginPath();
      ctx.arc(tr.x, tr.y, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    });
  }

  ctx.restore();

  // Outer Frame Border
  ctx.save();
  const uF = W / 800;
  ctx.strokeStyle = '#1c1917';
  ctx.lineWidth = 1.4 * uF;
  ctx.beginPath();
  if (frameShape === 'circle') {
    ctx.arc(centerX, centerY, frameRadius, 0, Math.PI * 2);
  } else {
    ctx.rect(
      centerX - frameRadius,
      centerY - frameRadius,
      frameRadius * 2,
      frameRadius * 2
    );
  }
  ctx.stroke();
  // 방위 눈금 링 (10°마다, 45°는 길게) — 원형 틀에서만
  if (frameShape === 'circle') {
    const r0 = frameRadius + 5 * uF;
    ctx.strokeStyle = 'rgba(28,25,23,0.55)';
    for (let deg = 0; deg < 360; deg += 10) {
      const a = (deg * Math.PI) / 180;
      const major = deg % 45 === 0;
      const len = (major ? 7 : 3.5) * uF;
      ctx.lineWidth = (major ? 1 : 0.6) * uF;
      ctx.beginPath();
      ctx.moveTo(centerX + Math.sin(a) * r0, centerY - Math.cos(a) * r0);
      ctx.lineTo(centerX + Math.sin(a) * (r0 + len), centerY - Math.cos(a) * (r0 + len));
      ctx.stroke();
    }
    ctx.lineWidth = 0.6 * uF;
    ctx.strokeStyle = 'rgba(28,25,23,0.18)';
    ctx.beginPath();
    ctx.arc(centerX, centerY, r0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 대지 표식 (도판 중심)
  if (st.siteMarker !== 'none') {
    const ms = 10 * st.siteMarkerScale * (W / 800);
    const mx = centerX + gis.targetParcelOffset.x * mapScale;
    const my = centerY + gis.targetParcelOffset.y * mapScale;
    ctx.save();
    ctx.fillStyle = st.siteMarkerColor;
    ctx.strokeStyle = st.siteMarkerColor;
    ctx.lineWidth = Math.max(2, ms * 0.3);
    ctx.beginPath();
    if (st.siteMarker === 'triangle') {
      ctx.moveTo(mx, my);
      ctx.lineTo(mx - ms, my - ms * 1.7);
      ctx.lineTo(mx + ms, my - ms * 1.7);
      ctx.closePath();
      ctx.fill();
    } else if (st.siteMarker === 'dot') {
      ctx.arc(mx, my, ms * 0.7, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.moveTo(mx - ms, my);
      ctx.lineTo(mx + ms, my);
      ctx.moveTo(mx, my - ms);
      ctx.lineTo(mx, my + ms);
      ctx.stroke();
    }
    ctx.restore();
  }

  const u = W / 800; // 해상도 비례 단위

  // 공시지가 구간표 (원형 프레임에 잘리지 않게 화면 좌표로)
  if (lpLegend) {
    const bx = centerX - frameRadius, by = centerY - frameRadius;
    const lh = 13 * u;
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,0.94)';
    ctx.fillRect(bx, by, 150 * u, 10 * u + lpLegend.length * lh);
    ctx.font = `600 ${9 * u}px ${FONT_FAMILY}`;
    ctx.textBaseline = 'middle';
    lpLegend.forEach((row, k) => {
      const y = by + 5 * u + lh * (k + 0.5);
      if (row.c) {
        ctx.fillStyle = row.c;
        ctx.fillRect(bx + 6 * u, y - 4.5 * u, 9 * u, 9 * u);
        ctx.strokeStyle = '#1e3a8a';
        ctx.lineWidth = 0.5 * u;
        ctx.strokeRect(bx + 6 * u, y - 4.5 * u, 9 * u, 9 * u);
      }
      ctx.fillStyle = '#171717';
      ctx.fillText(row.t, bx + (row.c ? 20 : 6) * u, y);
    });
    ctx.restore();
  }

  // 방위표
  if (st.showNorthArrow) {
    const nx = centerX + frameRadius * 0.92;
    const ny = centerY - frameRadius * 0.92;
    ctx.save();
    ctx.fillStyle = '#0a0a0a';
    ctx.beginPath();
    ctx.moveTo(nx, ny - 14 * u);
    ctx.lineTo(nx - 7 * u, ny + 8 * u);
    ctx.lineTo(nx, ny + 3 * u);
    ctx.lineTo(nx + 7 * u, ny + 8 * u);
    ctx.closePath();
    ctx.fill();
    ctx.font = `800 ${11 * u}px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.fillText('N', nx, ny - 18 * u);
    ctx.restore();
  }

  // 축척 막대
  if (st.showScaleBar) {
    const pxPerM = (gis.pxPerMeter || 1) * mapScale;
    const meters = niceScaleLength((frameRadius * 0.6) / pxPerM);
    const len = meters * pxPerM;
    const sx = centerX - frameRadius;
    const sy = centerY + frameRadius + 14 * u;
    ctx.save();
    ctx.fillStyle = '#1c1917';
    for (let k = 0; k < 4; k++) if (k % 2 === 0) ctx.fillRect(sx + (len / 4) * k, sy, len / 4, 3 * u);
    ctx.strokeStyle = '#1c1917';
    ctx.lineWidth = 0.6 * u;
    ctx.strokeRect(sx, sy, len, 3 * u);
    ctx.fillStyle = '#57534e';
    ctx.font = `500 ${9 * u}px monospace`;
    ctx.textAlign = 'left';
    ctx.fillText('0', sx, sy + 15 * u);
    ctx.textAlign = 'right';
    ctx.fillText(`${meters}m`, sx + len, sy + 15 * u);
    ctx.restore();
  }

  if (includeHeaderAndLegend && st.showTitle) {
    ctx.textAlign = 'left';
    ctx.fillStyle = '#e11d48';
    ctx.font = `700 ${10 * u}px monospace`;
    ctx.fillText(`${plateMeta.code}`, 24 * u, 28 * u);
    const codeW = ctx.measureText(`${plateMeta.code}`).width;
    ctx.fillStyle = '#a8a29e';
    ctx.fillText(`  ${plateMeta.titleEn}`, 24 * u + codeW, 28 * u);

    ctx.fillStyle = '#1c1917';
    ctx.font = `800 ${19 * u}px ${FONT_FAMILY}`;
    ctx.fillText(plateMeta.titleKo, 24 * u, 51 * u);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#a8a29e';
    ctx.font = `500 ${10 * u}px monospace`;
    ctx.fillText(
      `${lat.toFixed(4)} N · ${lng.toFixed(4)} E · r ${radiusMeters} m`,
      W - 24 * u,
      28 * u
    );
    ctx.fillStyle = '#737373';
    ctx.font = `500 ${11 * u}px ${FONT_FAMILY}`;
    ctx.fillText(address, W - 24 * u, 48 * u);
  }

  if (includeHeaderAndLegend && st.showLegend) {
    const legY = H - 46 * u;
    ctx.strokeStyle = '#d6d3d1';
    ctx.lineWidth = u;
    ctx.beginPath();
    ctx.moveTo(24 * u, legY - 12 * u);
    ctx.lineTo(W - 24 * u, legY - 12 * u);
    ctx.stroke();

    const count = plateMeta.legends.length;
    const colW = (W - 48 * u) / count;
    const useCols = (USE_PALETTES[st.palette] || USE_PALETTES.default).colors;
    // "ENGLISH (한글)" → 한글, "한글 (English)" → 한글
    const koLabel = (label: string) =>
      /^[A-Z][A-Z\s&/.-]*\(([^)]+)\)$/.test(label)
        ? label.replace(/^.*\(([^)]+)\)$/, '$1')
        : label.replace(/\s*\([A-Za-z][^)]*\)\s*$/, '');
    const box = 13 * u;
    const walkLabels = plateId === 'transit-walk' ? walkshedLegendLabels(radiusMeters, walkshed?.bandsMin) : [];
    plateMeta.legends.forEach((leg0, i) => {
      const leg = walkLabels[i] ? { ...leg0, label: walkLabels[i] } : leg0;
      const lx = 24 * u + i * colW;
      ctx.fillStyle = plateId === 'building-use' ? useCols[i] ?? leg.color : leg.color;
      ctx.beginPath();
      if ((ctx as any).roundRect) (ctx as any).roundRect(lx, legY, box, box, 3 * u);
      else ctx.rect(lx, legY, box, box);
      ctx.fill();
      ctx.strokeStyle = 'rgba(28,25,23,0.25)';
      ctx.lineWidth = 0.6 * u;
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.fillStyle = '#292524';
      // 칸 너비에 맞춰 글자 크기를 줄임
      let fs = 13 * u;
      const label = koLabel(leg.label);
      ctx.font = `600 ${fs}px ${FONT_FAMILY}`;
      const maxW = colW - box - 10 * u;
      while (fs > 7 * u && ctx.measureText(label).width > maxW) {
        fs -= 0.5 * u;
        ctx.font = `600 ${fs}px ${FONT_FAMILY}`;
      }
      ctx.fillText(label, lx + box + 6 * u, legY + 11.5 * u);
    });
  }

  ctx.restore();
}

export function generateSiteDiaDxfContent(
  lat: number,
  lng: number,
  radiusMeters: 250 | 500 | 1000
): string {
  const gis = getCachedOrFallbackGisData(lat, lng, radiusMeters);
  const lines: string[] = [
    '0',
    'SECTION',
    '2',
    'HEADER',
    '0',
    'ENDSEC',
    '0',
    'SECTION',
    '2',
    'ENTITIES',
  ];

  const addPolygonDxf = (
    pts: Array<{ x: number; y: number }>,
    offsetX: number,
    offsetY: number,
    layerName: string,
    closed = true
  ) => {
    if (pts.length < 2) return;
    const count = closed ? pts.length : pts.length - 1;
    for (let i = 0; i < count; i++) {
      const p1 = pts[i];
      const p2 = pts[(i + 1) % pts.length];
      lines.push(
        '0',
        'LINE',
        '8',
        layerName,
        '10',
        (offsetX + p1.x).toFixed(2),
        '20',
        (-(offsetY + p1.y)).toFixed(2),
        '30',
        '0.0',
        '11',
        (offsetX + p2.x).toFixed(2),
        '21',
        (-(offsetY + p2.y)).toFixed(2),
        '31',
        '0.0'
      );
    }
  };

  addPolygonDxf(gis.targetParcelPolygon, 0, 0, '01_TARGET_SITE', true);

  gis.roads.forEach((r) => {
    addPolygonDxf(r.points, 0, 0, `02_ROAD_${r.tier.toUpperCase()}`, false);
  });

  gis.buildings.forEach((b) => {
    if (b.points && b.points.length >= 3) {
      addPolygonDxf(b.points, b.x, b.y, `03_BLDG_${b.floors}F`, true);
    }
  });

  lines.push('0', 'ENDSEC', '0', 'EOF');
  return lines.join('\n');
}
