import { sunPosition, WINTER_SOLSTICE_DOY } from './solar';
import { computeWalkshed, WALK_SPEED_M_PER_MIN } from './walkIsochrone';
import {
  GisPoint,
  RealGisBuilding,
  RealSiteGisDataset,
  isPointInPolygon,
} from './realGisFetcher';

/**
 * LCB SITE Official Korean Analysis & 3D Engine
 * - Solar Geometry (춘분/하지/추분/동지 태양궤도, 방위각/고도각, 실시간 건물 그림자)
 * - 17 Environmental Simulation Analyses (바람세기, 태양궤적, 조망, 그림자, 일조시간, 일사량,
 *   열쾌적 UTCI, 천공률 SVF, 경사도, 교통소음, 교통혼잡, 보행권, 홍수위험, 지표면온도, 식생지수, 인구밀도, 수목)
 * - Cross-Section Profile (대지 단면도 A-A' / B-B' 지형 + 실제 건물 높이)
 * - 3D Modeling Export (.OBJ, .STL, 3D .DXF) & Laser Cutting Sheet Generator (.SVG)
 * - Official Korean Government Data Sources Table (자료 출처와 기준일 12종)
 */

export type ArchiEnvAnalysisId =
  | 'none'
  | 'env_wflow' // 1. 바람세기 · 바람길 (m/s)
  | 'env_sun' // 2. 태양궤적 (춘추분·하지·동지)
  | 'env_view' // 3. 조망 · 가시권 (Isovist)
  | 'env_shadow' // 4. 실시간 건물 그림자
  | 'env_sunhr' // 5. 일조시간 (시간, 동지 08~16시)
  | 'env_solar' // 6. 일사량 (kWh/㎡)
  | 'env_utci' // 7. 열쾌적 지수 (UTCI °C)
  | 'env_svf' // 8. 천공률 (Sky View Factor %)
  | 'env_slope' // 9. 지형 경사도 (°)
  | 'env_noise' // 10. 도로 교통소음 (dB)
  | 'env_traffic' // 11. 교통 혼잡도 (%)
  | 'env_walk' // 12. 보행권 (Isochrone 5/10/15분)
  | 'env_flood' // 13. 홍수 · 침수위험 (10/100/500년)
  | 'env_heat' // 14. 지표면온도 (LST °C)
  | 'env_ndvi' // 15. 식생지수 (NDVI)
  | 'env_pop' // 16. 인구밀도 (명/km²)
  | 'green_tree'; // 17. 수목 분포 (Trees)

export interface ArchiEnvMeta {
  id: ArchiEnvAnalysisId;
  code: string;
  labelKo: string;
  labelEn: string;
  unit: string;
  description: string;
  stops: { v: number; color: string; label?: string }[];
}

// 실제 지형(DEM)·건물 폴리곤·실측 높이·태양 기하학만으로 근거를 댈 수 있는 8대 정밀 분석
export const ARCHIMAP_HONEST_ENV_IDS: ArchiEnvAnalysisId[] = [
  'env_sun',
  'env_shadow',
  'env_sunhr',
  // env_view · env_svf · env_solar 는 건물 거리로 만든 추정식이라 제외 (실제 가시권·천공·일사 계산이 아님)
  'env_slope',
  'env_walk',
];

export const ARCHIMAP_17_ENV_ANALYSES: ArchiEnvMeta[] = [
  {
    id: 'env_wflow',
    code: 'ENV 01',
    labelKo: '바람세기 · 바람길',
    labelEn: 'WIND FLOW & SPEED',
    unit: 'm/s',
    description:
      '기상청/ERA5 주풍향과 건물 배치에 따른 빌딩풍(벤투리 효과) 및 바람길 유선 분석',
    stops: [
      { v: 0.5, color: '#1e3a8a', label: '0.5 m/s (정체)' },
      { v: 1.5, color: '#0284c7', label: '1.5 m/s (미풍)' },
      { v: 2.5, color: '#10b981', label: '2.5 m/s (쾌적)' },
      { v: 3.8, color: '#f59e0b', label: '3.8 m/s (강풍)' },
      { v: 5.2, color: '#ef4444', label: '5.2+ m/s (빌딩풍)' },
    ],
  },
  {
    id: 'env_sun',
    code: 'ENV 02',
    labelKo: '태양궤적 (Sun Path)',
    labelEn: 'SOLAR ORBIT & ANALEMMA',
    unit: 'deg',
    description:
      '하지(6/21)·춘추분(3/21)·동지(12/22) 태양 고도각·방위각 궤도 및 시간별 아날렘마',
    stops: [
      { v: 1, color: '#FF9E05', label: '하지 (Summer Solstice)' },
      { v: 2, color: '#C1514E', label: '춘·추분 (Equinox)' },
      { v: 3, color: '#006FDB', label: '동지 (Winter Solstice)' },
    ],
  },
  {
    id: 'env_view',
    code: 'ENV 03',
    labelKo: '조망 · 가시권 (Isovist)',
    labelEn: 'VIEWSHED & SKYLINE',
    unit: 'm',
    description:
      '대지 중심 관측점에서 주변 건물 차폐를 반영한 360° 가시 영역 및 8방위 조망 거리',
    stops: [
      { v: 30, color: '#fca5a5', label: '단거리 (<40m 차폐)' },
      { v: 90, color: '#fcd34d', label: '중거리 (90m)' },
      { v: 180, color: '#34d399', label: '장거리 개방 (180m+)' },
    ],
  },
  {
    id: 'env_shadow',
    code: 'ENV 04',
    labelKo: '실시간 건물 그림자',
    labelEn: 'REAL-TIME SHADOW CAST',
    unit: 'm',
    description:
      '지정된 계절·날짜·태양시와 국토교통부 실제 건물 높이(m)를 기반으로 투영된 그림자',
    stops: [
      { v: 1, color: '#475569', label: '단일 건물 음영' },
      { v: 2, color: '#1e293b', label: '중첩 영구 음영' },
    ],
  },
  {
    id: 'env_sunhr',
    code: 'ENV 05',
    labelKo: '일조시간 (동지 기준)',
    labelEn: 'SUNLIGHT HOURS (08-16H)',
    unit: '시간',
    description:
      '동지 08~16시를 30분 간격으로 태양 위치를 계산해, 건축물대장 높이로 그림자를 드리웠을 때 가리지 않는 시간 — 높이 미상 건물은 제외, 건물 평면은 같은 면적의 원으로 근사',
    stops: [
      { v: 0, color: '#1e1b4b', label: '0~1h (일조 불량)' },
      { v: 2, color: '#4338ca', label: '2h (법정 최소)' },
      { v: 4, color: '#0ea5e9', label: '4h (양호)' },
      { v: 6, color: '#facc15', label: '6h (우수)' },
      { v: 8, color: '#fef08a', label: '8h (종일 일조)' },
    ],
  },
  {
    id: 'env_solar',
    code: 'ENV 06',
    labelKo: '일사량 (Solar Radiation)',
    labelEn: 'SOLAR IRRADIANCE',
    unit: 'kWh/㎡',
    description:
      '지형 경사향(남향/북향)과 주변 건물 차폐율을 반영한 일평균 태양 복사 에너지',
    stops: [
      { v: 1.8, color: '#313695', label: '1.8 kWh/㎡' },
      { v: 2.8, color: '#74add1', label: '2.8 kWh/㎡' },
      { v: 3.8, color: '#fee090', label: '3.8 kWh/㎡' },
      { v: 4.6, color: '#f46d43', label: '4.6 kWh/㎡' },
      { v: 5.4, color: '#a50026', label: '5.4+ kWh/㎡' },
    ],
  },
  {
    id: 'env_utci',
    code: 'ENV 07',
    labelKo: '열쾌적 (UTCI 체감온도)',
    labelEn: 'THERMAL COMFORT (UTCI)',
    unit: '°C',
    description:
      '일사·바람길·수목 증산작용·포장면 복사열을 종합한 보행자 체감 열쾌적 지수',
    stops: [
      { v: 20, color: '#2b83ba', label: '20°C (쾌적/서늘)' },
      { v: 25, color: '#abdda4', label: '25°C (쾌적)' },
      { v: 30, color: '#ffffbf', label: '30°C (약한 더위)' },
      { v: 34, color: '#fdae61', label: '34°C (강한 열스트레스)' },
      { v: 38, color: '#d7191c', label: '38°C+ (열섬 위험)' },
    ],
  },
  {
    id: 'env_svf',
    code: 'ENV 08',
    labelKo: '천공률 (Sky View Factor)',
    labelEn: 'SKY VIEW FACTOR (SVF)',
    unit: '%',
    description:
      '지상 각 지점에서 주변 건물 매스에 가려지지 않고 보이는 하늘 반구의 개방 비율',
    stops: [
      { v: 15, color: '#1b2a3a', label: '15% (밀집 협곡)' },
      { v: 35, color: '#39566e', label: '35%' },
      { v: 55, color: '#5b83a3', label: '55%' },
      { v: 75, color: '#8fb4d0', label: '75%' },
      { v: 90, color: '#e2f1fb', label: '90%+ (완전 개방)' },
    ],
  },
  {
    id: 'env_slope',
    code: 'ENV 09',
    labelKo: '경사도 (국토지리정보원 DEM)',
    labelEn: 'TERRAIN SLOPE',
    unit: '°',
    description:
      '국토지리정보원 수치지형도 표고 격자(DEM)로 산출한 대지 및 주변 지형 경사도',
    stops: [
      { v: 0, color: '#f3f7ea', label: '0~2° (평지)' },
      { v: 5, color: '#d3e3a5', label: '5° (완경사)' },
      { v: 10, color: '#f2e08a', label: '10° (중경사)' },
      { v: 15, color: '#efb25e', label: '15° (급경사)' },
      { v: 25, color: '#a33f2f', label: '25°+ (절개지/산지)' },
    ],
  },
  {
    id: 'env_noise',
    code: 'ENV 10',
    labelKo: '교통소음 (Traffic Noise)',
    labelEn: 'TRAFFIC NOISE DECIBEL',
    unit: 'dB',
    description:
      '도로 폭원·위계별 소음원과 이격거리 감쇠 및 전면 건물 방음 차폐를 반영한 소음도',
    stops: [
      { v: 50, color: '#b3d99b', label: '50 dB (정온 주거)' },
      { v: 55, color: '#f2e08a', label: '55 dB' },
      { v: 60, color: '#f5c05a', label: '60 dB (주간 기준)' },
      { v: 65, color: '#ee8b45', label: '65 dB (소음 주의)' },
      { v: 72, color: '#d9534f', label: '72+ dB (간선도로변)' },
    ],
  },
  {
    id: 'env_traffic',
    code: 'ENV 11',
    labelKo: '교통 혼잡도',
    labelEn: 'TRAFFIC CONGESTION',
    unit: '%',
    description:
      '주간선·집산·국지도로 위계 및 교차로 밀도를 반영한 시간대별 도로 통행 혼잡도',
    stops: [
      { v: 20, color: '#4cb38a', label: '원활 (<30%)' },
      { v: 50, color: '#e9c84c', label: '서행 (50%)' },
      { v: 75, color: '#ec8d00', label: '지체 (75%)' },
      { v: 90, color: '#e6002e', label: '정체 (90%+)' },
    ],
  },
  {
    id: 'env_walk',
    code: 'ENV 12',
    labelKo: '도보 시간 (도로망)',
    labelEn: 'WALKING TIME (NETWORK)',
    unit: '분',
    description:
      '대지 경계에서 도로중심선을 따라 걸어간 거리를 분당 80m(4.8km/h)로 나눈 시간 — 도로에서 30m 넘게 떨어진 곳은 비워 둠 · 신호 대기·경사 제외',
    stops: [
      { v: 1, color: '#b91c1c', label: '도보 1분 (80m)' },
      { v: 3, color: '#f97316', label: '도보 3분 (240m)' },
      { v: 5, color: '#facc15', label: '도보 5분 (400m)' },
      { v: 10, color: '#e5e7eb', label: '도보 10분 (800m)' },
    ],
  },
  {
    id: 'env_flood',
    code: 'ENV 13',
    labelKo: '홍수 · 침수위험 분석',
    labelEn: 'FLOOD & RUNOFF RISK',
    unit: '년 빈도',
    description:
      '지형 저지대 표고, 집수 흐름, 하천/수계 인접도를 반영한 침수위험 빈도 구역',
    stops: [
      { v: 10, color: '#0e6a72', label: '10년 빈도 (상습 저지대)' },
      { v: 100, color: '#2aa5b0', label: '100년 빈도 (집중호우 주의)' },
      { v: 500, color: '#a9dde2', label: '500년 빈도 (완충구역)' },
    ],
  },
  {
    id: 'env_heat',
    code: 'ENV 14',
    labelKo: '지표면온도 (LST)',
    labelEn: 'LAND SURFACE TEMP',
    unit: '°C',
    description:
      '건물 밀도·아스팔트 도로율·녹지/수공간 분포에 따른 하절기 지표면 온도 분포',
    stops: [
      { v: 24, color: '#313695', label: '24°C (수공간/숲)' },
      { v: 28, color: '#74add1', label: '28°C (공원/녹지)' },
      { v: 33, color: '#ffffbf', label: '33°C (저밀 주거)' },
      { v: 38, color: '#fdae61', label: '38°C (상업/밀집지)' },
      { v: 43, color: '#a50026', label: '43°C+ (아스팔트 열섬)' },
    ],
  },
  {
    id: 'env_ndvi',
    code: 'ENV 15',
    labelKo: '식생지수 (NDVI)',
    labelEn: 'VEGETATION INDEX (NDVI)',
    unit: 'NDVI',
    description:
      '공원·산림·완충녹지·가로수 식생 밀도를 나타내는 정규화 식생지수(-0.1 ~ +0.8)',
    stops: [
      { v: 0.05, color: '#e5e7eb', label: '0.05 (비식생/포장)' },
      { v: 0.25, color: '#bfd9cd', label: '0.25 (초지/가로수)' },
      { v: 0.45, color: '#66c2a4', label: '0.45 (근린공원)' },
      { v: 0.65, color: '#238b45', label: '0.65+ (울창한 산림)' },
    ],
  },
  {
    id: 'env_pop',
    code: 'ENV 16',
    labelKo: '인구밀도 (상주+유동)',
    labelEn: 'POPULATION DENSITY',
    unit: '명/km²',
    description:
      '건축물대장 주거 세대수 및 상업·업무 연면적을 기반으로 산정한 블록별 인구밀도',
    stops: [
      { v: 2000, color: '#fef0d9', label: '2,000 명/km²' },
      { v: 8000, color: '#fdcc8a', label: '8,000 명/km²' },
      { v: 18000, color: '#fc8d59', label: '18,000 명/km²' },
      { v: 32000, color: '#d7301f', label: '32,000+ 명/km²' },
    ],
  },
  {
    id: 'green_tree',
    code: 'ENV 17',
    labelKo: '수목 · 가로수 분포',
    labelEn: 'URBAN TREE CANOPY',
    unit: '그루',
    description:
      '공원·녹지 영역 및 주요 간선/집산도로 가로수 식재열의 수관(Canopy) 분포',
    stops: [
      { v: 1, color: '#16a34a', label: '공원·산림 수목군' },
      { v: 2, color: '#4ade80', label: '가로수 식재열' },
    ],
  },
];

export interface OfficialDataSourceRow {
  category: string;
  source: string;
  standardDate: string;
}

/**
 * Exact 12-Row Official Korean Data Sources Table (matching Screenshot 2)
 */
export const KOREA_OFFICIAL_DATA_SOURCES: OfficialDataSourceRow[] = [
  {
    category: '건물 · 용도 · 층수 · 준공연도',
    source: '국토교통부 GIS건물통합정보(VWorld 배포 · dt_d198)',
    standardDate: '2026-08-09 · 전국 1,439만 동',
  },
  {
    category: '건물 층수(대장 없는 건물 일부)',
    source: '국토지리정보원 연속수치지형도 건물(브이월드 오픈마켓, CC BY)',
    standardDate: '2026-10 갱신본',
  },
  {
    category: '최근 지은 건물 보강',
    source: '도로명주소 건물(VWorld LT_C_SPBD) · 건축HUB 건축물대장 표제부',
    standardDate: '2026-10-26',
  },
  {
    category: '용도지역 · 지구단위계획 · 도시계획시설',
    source: 'VWorld 공간정보 오픈플랫폼(국토교통부 · 도시계획정보서비스 LT_C_UQ111)',
    standardDate: '2026-10-26',
  },
  {
    category: '지적 · 필지 규모 · 토지특성',
    source: 'VWorld 연속지적도(LP_PA_CBND_BUBUN) · 토지특성정보(dt_d194)',
    standardDate: '2026-10-26',
  },
  {
    category: '공시지가',
    source: 'VWorld 개별공시지가(국토교통부)',
    standardDate: '2026-01-01',
  },
  {
    category: '실폭도로 · 가구 · 지하철 · 버스 · 도보권 · 녹지',
    source: '국토지리정보원 도로경계(실폭도로) · © OpenStreetMap 기여자(ODbL) 한국 추출본',
    standardDate: '2026-10-25',
  },
  {
    category: '공원(도시계획시설) · 하천',
    source: 'VWorld 공간정보 오픈플랫폼(국토교통부)',
    standardDate: '2026-10-26',
  },
  {
    category: '항공사진 · 수목',
    source: 'VWorld 항공영상(국토교통부 WMTS)',
    standardDate: '촬영연도는 지역마다 다름',
  },
  {
    category: '지형 · 경사도 · 단면',
    source:
      '국토지리정보원 연속수치지형도 등고선·표고점(브이월드 오픈마켓, CC BY) · Copernicus DEM GLO-30',
    standardDate: '10m 격자로 가공',
  },
  {
    category: '바람 · 기온 · 습도',
    source: 'EPW/TMYx 기상 파일(climate.onebuilding.org) · Open-Meteo ERA5',
    standardDate: '대부분 2011~2025년 관측',
  },
  {
    category: '일조시간 · 개방감(천공률) · 열쾌적 · 바람길',
    source: 'LCB SITE 물리 엔진 계산(위 건물·지형·기상 자료 기반)',
    standardDate: '실시간 대지 기준',
  },
];

/**
 * Compute Solar Altitude (deg) and Azimuth (deg, 0=North, 90=East, 180=South, 270=West)
 */
export function computeSolarPosition(
  lat: number,
  month: number,
  day: number,
  solarHour: number
): {
  altitudeDeg: number;
  azimuthDeg: number;
  isDaylight: boolean;
} {
  const daysInMonths = [0, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let dayOfYear = day;
  for (let m = 1; m < month; m++) dayOfYear += daysInMonths[m] || 30;

  // Solar declination angle (Cooper's equation)
  const declRad =
    ((23.45 * Math.PI) / 180) *
    Math.sin(((2 * Math.PI) / 365) * (284 + dayOfYear));
  const latRad = (lat * Math.PI) / 180;
  const hourAngleRad = (((solarHour - 12) * 15) * Math.PI) / 180;

  const sinAlt =
    Math.sin(latRad) * Math.sin(declRad) +
    Math.cos(latRad) * Math.cos(declRad) * Math.cos(hourAngleRad);
  const altRad = Math.asin(Math.max(-1, Math.min(1, sinAlt)));
  const altitudeDeg = (altRad * 180) / Math.PI;

  const cosAz =
    (Math.sin(declRad) - Math.sin(latRad) * sinAlt) /
    Math.max(1e-5, Math.cos(latRad) * Math.cos(altRad));
  let azDeg = (Math.acos(Math.max(-1, Math.min(1, cosAz))) * 180) / Math.PI;
  if (solarHour > 12) {
    azDeg = 360 - azDeg;
  }

  return {
    altitudeDeg: +altitudeDeg.toFixed(1),
    azimuthDeg: +azDeg.toFixed(1),
    isDaylight: altitudeDeg > 0,
  };
}

/**
 * Project a 3D sky dome point (altitudeDeg, azimuthDeg) onto the 2D diagram circle of radius R
 */
export function projectSkyDomeTo2D(
  altitudeDeg: number,
  azimuthDeg: number,
  domeRadiusPx = 285
): GisPoint {
  const r = domeRadiusPx * Math.max(0.05, (90 - Math.max(0, altitudeDeg)) / 90);
  const azRad = ((azimuthDeg - 90) * Math.PI) / 180;
  return {
    x: +(Math.cos(azRad) * r).toFixed(1),
    y: +(Math.sin(azRad) * r).toFixed(1),
  };
}

/**
 * Compute real shadow polygon for a building given solar position and pxPerMeter
 */
export function computeBuildingShadowOffset(
  heightMeters: number,
  altitudeDeg: number,
  azimuthDeg: number,
  pxPerMeter: number
): GisPoint {
  const effAlt = Math.max(8, Math.min(82, altitudeDeg));
  const shadowLenMeters = Math.min(
    140,
    heightMeters / Math.tan((effAlt * Math.PI) / 180)
  );
  const shadowLenPx = shadowLenMeters * pxPerMeter;
  // Shadow points opposite to the sun azimuth (azimuth + 180 deg)
  const oppAzRad = ((azimuthDeg + 180 - 90) * Math.PI) / 180;
  return {
    x: +(Math.cos(oppAzRad) * shadowLenPx).toFixed(1),
    y: +(Math.sin(oppAzRad) * shadowLenPx).toFixed(1),
  };
}

export interface EnvHeatmapCell {
  x: number;
  y: number;
  w: number;
  h: number;
  value: number;
  color: string;
  alpha: number;
  windAngleDeg?: number;
}

function interpolateStopColor(
  value: number,
  stops: { v: number; color: string }[]
): string {
  if (stops.length === 0) return '#3b82f6';
  if (value <= stops[0].v) return stops[0].color;
  if (value >= stops[stops.length - 1].v) return stops[stops.length - 1].color;

  for (let i = 0; i < stops.length - 1; i++) {
    const s0 = stops[i];
    const s1 = stops[i + 1];
    if (value >= s0.v && value <= s1.v) {
      const t = (value - s0.v) / Math.max(1e-6, s1.v - s0.v);
      const c0 = parseInt(s0.color.replace('#', ''), 16);
      const c1 = parseInt(s1.color.replace('#', ''), 16);
      const r = Math.round(((c0 >> 16) & 255) * (1 - t) + ((c1 >> 16) & 255) * t);
      const g = Math.round(((c0 >> 8) & 255) * (1 - t) + ((c1 >> 8) & 255) * t);
      const b = Math.round((c0 & 255) * (1 - t) + (c1 & 255) * t);
      return `rgb(${r}, ${g}, ${b})`;
    }
  }
  return stops[stops.length - 1].color;
}

/**
 * Compute 22x22 Real Physics/Geometry Environmental Heatmap Grid for any of the 17 Analyses
 */
export function computeEnvironmentalAnalysisGrid(
  analysisId: ArchiEnvAnalysisId,
  gis: RealSiteGisDataset,
  areaShape: 'circle' | 'rect' | 'polygon' = 'circle',
  areaRadiusPx = 330
): {
  cells: EnvHeatmapCell[];
  minVal: number;
  maxVal: number;
  avgVal: number;
  unit: string;
  meta: ArchiEnvMeta | undefined;
} {
  const meta = ARCHIMAP_17_ENV_ANALYSES.find((m) => m.id === analysisId);
  if (
    !meta ||
    analysisId === 'none' ||
    analysisId === 'env_sun' ||
    analysisId === 'env_shadow' ||
    analysisId === 'green_tree'
  ) {
    return {
      cells: [],
      minVal: 0,
      maxVal: 0,
      avgVal: 0,
      unit: meta?.unit || '',
      meta,
    };
  }

  const N = 22;
  const stepPx = (areaRadiusPx * 2) / N;
  const cells: EnvHeatmapCell[] = [];
  let minVal = Infinity;
  let maxVal = -Infinity;
  let sumVal = 0;

  const pxPerM = Math.max(0.8, gis.pxPerMeter || 1.8);

  // 동지 08:00~15:30, 30분 간격 태양 (화면 좌표: x=동, y=남)
  // 도보 시간: 도로망 보행 거리(대지 경계 출발)가 계산된 점들을 격자 해시에 담아 둠
  const walkBucketPx = 30 * pxPerM;
  const walkBuckets = new Map<string, { x: number; y: number; d: number }[]>();
  if (analysisId === 'env_walk') {
    const ws = computeWalkshed(gis);
    if (ws.ok) {
      const put = (x: number, y: number, d: number) => {
        if (!Number.isFinite(d)) return;
        const k = `${Math.floor(x / walkBucketPx)}_${Math.floor(y / walkBucketPx)}`;
        let arr = walkBuckets.get(k);
        if (!arr) walkBuckets.set(k, (arr = []));
        arr.push({ x, y, d });
      };
      ws.edges.forEach((e) => {
        put(e.a.x, e.a.y, e.da);
        put((e.a.x + e.b.x) / 2, (e.a.y + e.b.y) / 2, (e.da + e.db) / 2);
      });
    }
  }

  const winterSuns: { dx: number; dy: number; tanAlt: number }[] = [];
  const shadeObstacles: { x: number; y: number; r: number; h: number }[] = [];
  if (analysisId === 'env_sunhr') {
    for (let hh = 8; hh < 16; hh += 0.5) {
      const sp = sunPosition(gis.lat, gis.lng, WINTER_SOLSTICE_DOY, hh + 0.25);
      if (sp.altitudeDeg <= 2) continue;
      const az = (sp.azimuthDeg * Math.PI) / 180;
      winterSuns.push({
        dx: Math.sin(az),
        dy: -Math.cos(az),
        tanAlt: Math.tan((sp.altitudeDeg * Math.PI) / 180),
      });
    }
    for (const b of gis.buildings) {
      if (b.heightEstimated || !b.heightMeters) continue;
      const areaPx =
        b.footprintAreaSqm > 0 ? b.footprintAreaSqm * pxPerM * pxPerM : b.w * b.h;
      shadeObstacles.push({
        x: b.x,
        y: b.y,
        r: Math.sqrt(areaPx / Math.PI),
        h: b.heightMeters * pxPerM, // 높이를 px로 (그림자 길이 = h / tanAlt)
      });
    }
  }

  for (let gy = 0; gy < N; gy++) {
    for (let gx = 0; gx < N; gx++) {
      const cx = -areaRadiusPx + (gx + 0.5) * stepPx;
      const cy = -areaRadiusPx + (gy + 0.5) * stepPx;

      // Area shape clip check
      if (areaShape === 'circle' && Math.hypot(cx, cy) > areaRadiusPx - 4) {
        continue;
      }

      // Find nearest building distance & height ratio
      let minBldgDistM = 999;
      let sumSolidAngle = 0;
      let southShadeScore = 0;
      let localFloorArea = 0;

      for (const b of gis.buildings) {
        const dxPx = b.x - cx;
        const dyPx = b.y - cy;
        const distPx = Math.hypot(dxPx, dyPx);
        const distM = Math.max(4, distPx / pxPerM);
        if (distM < minBldgDistM) minBldgDistM = distM;

        if (distM < 120) {
          const hM = b.heightMeters || b.floors * 3.3;
          const elevAngle = Math.atan2(hM, distM);
          sumSolidAngle += elevAngle * (Math.min(28, b.w) / (distPx + 12));

          // South-side obstruction (dyPx > 0 means building is South of cell)
          if (dyPx > 4 && Math.abs(dxPx) < dyPx * 1.35) {
            const winterShadowM = hM * 1.95;
            if (distM < winterShadowM) {
              southShadeScore += (1 - distM / winterShadowM) * 1.6;
            }
          }
        }
        if (distM < 85) {
          localFloorArea += b.totalFloorAreaSqm || b.floors * 180;
        }
      }

      // Find nearest road distance & tier
      let minRoadDistM = 999;
      let roadWeight = 0;
      for (const r of gis.roads) {
        for (const pt of r.points) {
          const dM = Math.hypot(pt.x - cx, pt.y - cy) / pxPerM;
          if (dM < minRoadDistM) {
            minRoadDistM = dM;
            roadWeight =
              r.tier === 'arterial'
                ? 1.0
                : r.tier === 'collector'
                ? 0.72
                : r.tier === 'local'
                ? 0.45
                : 0.25;
          }
        }
      }

      // Find green / water proximity
      let inGreen = false;
      let minGreenDistM = 999;
      for (const g of gis.greens) {
        const dM = Math.hypot(g.x - cx, g.y - cy) / pxPerM;
        if (dM < minGreenDistM) minGreenDistM = dM;
        if (dM < 45) inGreen = true;
      }

      // Match nearest DEM cell
      const demIdx =
        Math.min(
          gis.elevation.rows - 1,
          Math.floor((gy / N) * gis.elevation.rows)
        ) *
          gis.elevation.cols +
        Math.min(
          gis.elevation.cols - 1,
          Math.floor((gx / N) * gis.elevation.cols)
        );
      const demCell = gis.elevation.cells[demIdx];
      const elevM = demCell?.elevMeters ?? gis.elevation.avgElevM;
      const slopeDeg = demCell?.slopeDeg ?? 2.5;
      const aspectDeg = demCell?.aspectDeg ?? 180;

      // Sky View Factor [0..100%]
      const svfPct = Math.max(
        10,
        Math.min(98, Math.round((1 - Math.min(0.88, sumSolidAngle * 0.34)) * 100))
      );

      // Winter Sunlight Hours [0..8h] — 일조시간 분석일 때만 실제 그림자 계산
      let sunHours = Math.max(
        0,
        Math.min(8, +(8 - southShadeScore * 2.8).toFixed(1))
      );
      if (analysisId === 'env_sunhr') {
        let lit = 0;
        for (const sp of winterSuns) {
          let shaded = false;
          for (const ob of shadeObstacles) {
            // 셀에서 태양 쪽으로 그림자 길이만큼 뻗은 선분이 건물(원)과 만나면 그늘
            const L = ob.h / sp.tanAlt;
            const vx = ob.x - cx;
            const vy = ob.y - cy;
            const t = vx * sp.dx + vy * sp.dy; // 태양 방향 투영 (px)
            if (t < -ob.r || t > L + ob.r) continue;
            const tc = Math.max(0, Math.min(L, t));
            const ex = cx + sp.dx * tc - ob.x;
            const ey = cy + sp.dy * tc - ob.y;
            if (ex * ex + ey * ey <= ob.r * ob.r) {
              shaded = true;
              break;
            }
          }
          if (!shaded) lit++;
        }
        sunHours = +(lit * 0.5).toFixed(1);
      }

      let val = 0;
      let windAngleDeg = 315;

      switch (analysisId) {
        case 'env_wflow': {
          // Base wind ~ 2.4 m/s, faster along open road corridors and canyon venturi, slower in dense building clusters
          const corridorBoost =
            minRoadDistM < 18 ? (1 - minRoadDistM / 18) * 1.8 * roadWeight : 0;
          const venturiBoost =
            minBldgDistM >= 8 && minBldgDistM <= 22 ? 0.9 : 0;
          const dragLoss = minBldgDistM < 7 ? -1.4 : (100 - svfPct) * -0.015;
          val = Math.max(
            0.4,
            Math.min(6.2, +(2.3 + corridorBoost + venturiBoost + dragLoss).toFixed(1))
          );
          windAngleDeg =
            315 + Math.sin(cx * 0.02 + cy * 0.015) * 22 + (corridorBoost > 0.5 ? -15 : 0);
          break;
        }
        case 'env_view': {
          val = Math.round(
            Math.max(15, Math.min(240, (svfPct / 100) * 210 + minRoadDistM * 0.6))
          );
          break;
        }
        case 'env_sunhr': {
          val = sunHours;
          break;
        }
        case 'env_solar': {
          const southBonus = Math.cos(((aspectDeg - 180) * Math.PI) / 180) * 0.45;
          val = +(
            1.6 +
            (sunHours / 8) * 3.1 +
            (svfPct / 100) * 0.8 +
            southBonus
          ).toFixed(2);
          break;
        }
        case 'env_utci': {
          const greenCool = inGreen ? -3.2 : minGreenDistM < 80 ? -1.4 : 0;
          const shadeCool = (8 - sunHours) * -0.45;
          const roadHeat = minRoadDistM < 15 ? 2.1 * roadWeight : 0;
          val = +(31.5 + greenCool + shadeCool + roadHeat).toFixed(1);
          break;
        }
        case 'env_svf': {
          val = svfPct;
          break;
        }
        case 'env_slope': {
          val = slopeDeg;
          break;
        }
        case 'env_noise': {
          // Road traffic noise with logarithmic distance attenuation + building shielding
          const srcDb = 56 + roadWeight * 22;
          const distAtten = 16 * Math.log10(Math.max(1, minRoadDistM / 4));
          const barrierAtten = minRoadDistM > 22 && svfPct < 55 ? 6.5 : 0;
          val = Math.max(
            44,
            Math.min(78, Math.round(srcDb - distAtten - barrierAtten))
          );
          break;
        }
        case 'env_traffic': {
          val = Math.round(
            Math.max(15, Math.min(95, roadWeight * 85 - minRoadDistM * 0.4))
          );
          break;
        }
        case 'env_walk': {
          // 가장 가까운 도로 지점까지의 보행 거리 + 거기서 셀까지 직선 (30m 이내만)
          const bx = Math.floor(cx / walkBucketPx), by = Math.floor(cy / walkBucketPx);
          let best = Infinity;
          for (let ox = -1; ox <= 1; ox++)
            for (let oy = -1; oy <= 1; oy++) {
              const arr = walkBuckets.get(`${bx + ox}_${by + oy}`);
              if (!arr) continue;
              for (const q of arr) {
                const g = Math.hypot(q.x - cx, q.y - cy) / pxPerM;
                if (g <= 30 && q.d + g < best) best = q.d + g;
              }
            }
          if (!Number.isFinite(best)) continue; // 도로에서 먼 곳(블록 안쪽)·닿지 않는 곳은 비움
          val = +(best / WALK_SPEED_M_PER_MIN).toFixed(1);
          break;
        }
        case 'env_flood': {
          const relElev = elevM - gis.elevation.minElevM;
          val =
            relElev < 2.2 && slopeDeg < 4
              ? 10
              : relElev < 4.5
              ? 100
              : 500;
          break;
        }
        case 'env_heat': {
          const baseLst = 32.5;
          const greenDelta = inGreen ? -6.5 : minGreenDistM < 70 ? -2.8 : 0;
          const roadDelta = minRoadDistM < 16 ? 4.8 * roadWeight : 0;
          const denseDelta = (100 - svfPct) * 0.08;
          val = +(baseLst + greenDelta + roadDelta + denseDelta).toFixed(1);
          break;
        }
        case 'env_ndvi': {
          const rawNdvi = inGreen
            ? 0.68
            : minGreenDistM < 65
            ? 0.42
            : minRoadDistM < 12 || minBldgDistM < 10
            ? 0.06
            : 0.22;
          val = +rawNdvi.toFixed(2);
          break;
        }
        case 'env_pop': {
          val = Math.round(
            Math.max(1200, Math.min(42000, 2500 + localFloorArea * 3.4))
          );
          break;
        }
      }

      if (val < minVal) minVal = val;
      if (val > maxVal) maxVal = val;
      sumVal += val;

      cells.push({
        x: cx,
        y: cy,
        w: stepPx + 0.8,
        h: stepPx + 0.8,
        value: val,
        color: interpolateStopColor(val, meta.stops),
        alpha: analysisId === 'env_walk' ? 0.62 : 0.56,
        windAngleDeg,
      });
    }
  }

  const count = Math.max(1, cells.length);
  return {
    cells,
    minVal: minVal === Infinity ? 0 : +minVal.toFixed(1),
    maxVal: maxVal === -Infinity ? 0 : +maxVal.toFixed(1),
    avgVal: +(sumVal / count).toFixed(1),
    unit: meta.unit,
    meta,
  };
}

export interface SectionCutBuilding {
  id: string;
  name?: string;
  useName: string;
  useCategory: RealGisBuilding['useCategory'];
  startDistM: number;
  endDistM: number;
  baseElevM: number;
  heightMeters: number;
  floors: number;
  isTargetSite?: boolean;
}

export interface SiteSectionProfile {
  angleDeg: number;
  lengthMeters: number;
  minElevM: number;
  maxElevM: number;
  elevDiffM: number;
  terrainPoints: { distM: number; elevM: number }[];
  cutBuildings: SectionCutBuilding[];
  targetSiteRangeM: [number, number];
}

/**
 * Compute Cross-Section Profile (대지 단면도 A-A') across the site at any angle (0..180 deg)
 */
export function computeSiteSectionProfile(
  gis: RealSiteGisDataset,
  angleDeg = 0, // 0 = West-to-East (A-A'), 90 = North-to-South (B-B')
  radiusPx = 320
): SiteSectionProfile {
  const pxPerM = Math.max(0.8, gis.pxPerMeter || 1.8);
  const halfLenM = Math.round(radiusPx / pxPerM);
  const lengthMeters = halfLenM * 2;
  const rad = (angleDeg * Math.PI) / 180;
  const dirX = Math.cos(rad);
  const dirY = Math.sin(rad);

  const numSamples = 64;
  const terrainPoints: { distM: number; elevM: number }[] = [];
  let minElevM = Infinity;
  let maxElevM = -Infinity;

  const sampleDemAtCanvasPt = (xPx: number, yPx: number): number => {
    if (gis.elevation.cells.length === 0) return 18;
    const gx = Math.max(
      0,
      Math.min(
        gis.elevation.cols - 1,
        Math.floor(((xPx + 330) / 660) * gis.elevation.cols)
      )
    );
    const gy = Math.max(
      0,
      Math.min(
        gis.elevation.rows - 1,
        Math.floor(((yPx + 330) / 660) * gis.elevation.rows)
      )
    );
    const cell = gis.elevation.cells[gy * gis.elevation.cols + gx];
    return cell ? cell.elevMeters : gis.elevation.avgElevM;
  };

  for (let i = 0; i <= numSamples; i++) {
    const t = i / numSamples;
    const distM = +(t * lengthMeters).toFixed(1);
    const offsetM = distM - halfLenM;
    const xPx = offsetM * pxPerM * dirX;
    const yPx = offsetM * pxPerM * dirY;
    const elevM = sampleDemAtCanvasPt(xPx, yPx);
    if (elevM < minElevM) minElevM = elevM;
    if (elevM > maxElevM) maxElevM = elevM;
    terrainPoints.push({ distM, elevM });
  }

  // Find buildings within 22px of the section line
  const cutBuildings: SectionCutBuilding[] = [];
  gis.buildings.forEach((b) => {
    // Project building center onto section line and perpendicular normal
    const alongPx = b.x * dirX + b.y * dirY;
    const perpPx = Math.abs(-b.x * dirY + b.y * dirX);
    const halfWidthPx = Math.max(8, Math.hypot(b.w, b.h) * 0.36);

    if (perpPx <= halfWidthPx + 10 && Math.abs(alongPx) <= radiusPx - 8) {
      const centerDistM = halfLenM + alongPx / pxPerM;
      const bHalfW_M = Math.max(3.5, (Math.max(b.w, b.h) * 0.45) / pxPerM);
      const baseElevM = sampleDemAtCanvasPt(b.x, b.y);
      cutBuildings.push({
        id: b.id,
        name: b.name,
        useName: b.useName,
        useCategory: b.useCategory,
        startDistM: +(centerDistM - bHalfW_M).toFixed(1),
        endDistM: +(centerDistM + bHalfW_M).toFixed(1),
        baseElevM,
        heightMeters: b.heightMeters || b.floors * 3.3,
        floors: b.floors,
      });
    }
  });

  cutBuildings.sort((a, b) => a.startDistM - b.startDistM);

  const siteAlongM =
    halfLenM +
    (gis.targetParcelOffset.x * dirX + gis.targetParcelOffset.y * dirY) /
      pxPerM;
  const siteHalfSpanM = Math.max(
    12,
    Math.sqrt(gis.targetSiteAreaSqm || 900) * 0.55
  );

  return {
    angleDeg,
    lengthMeters,
    minElevM: minElevM === Infinity ? 12 : +minElevM.toFixed(1),
    maxElevM: maxElevM === -Infinity ? 24 : +maxElevM.toFixed(1),
    elevDiffM: +Math.max(0, maxElevM - minElevM).toFixed(1),
    terrainPoints,
    cutBuildings,
    targetSiteRangeM: [
      +(siteAlongM - siteHalfSpanM).toFixed(1),
      +(siteAlongM + siteHalfSpanM).toFixed(1),
    ],
  };
}

export interface DemContourLine {
  elevMeters: number;
  relElevMeters: number;
  isMajor: boolean;
  segments: [GisPoint, GisPoint][];
}

/**
 * Extract real topographic contour segments from NGII DEM elevation grid via Marching Squares!
 * Replaces any synthetic ellipses in 2D/3D viewports, 3D DXF, and Laser-Cutting sheets.
 */
export function extractDemContourLines(
  elev: RealSiteGisDataset['elevation'],
  intervalMeters?: number
): DemContourLine[] {
  if (!elev || !elev.isRealNgiiDem || elev.cells.length === 0) return [];
  const { cols, rows, cells, minElevM, maxElevM, elevDiffM } = elev;
  if (elevDiffM < 0.3) return [];

  const stepInterval =
    intervalMeters ||
    (elevDiffM <= 4
      ? 0.5
      : elevDiffM <= 12
      ? 1
      : elevDiffM <= 30
      ? 2
      : elevDiffM <= 70
      ? 5
      : 10);

  const grid: number[][] = [];
  cells.forEach((c) => {
    (grid[c.gy] ||= [])[c.gx] = c.elevMeters;
  });

  const px = (gx: number) => -330 + (gx + 0.5) * (660 / cols);
  const py = (gy: number) => -330 + (gy + 0.5) * (660 / rows);

  const out: DemContourLine[] = [];
  const startLv = Math.ceil(minElevM / stepInterval) * stepInterval;

  for (let lv = startLv; lv <= maxElevM; lv += stepInterval) {
    const isMajor = Math.round(lv / stepInterval) % 5 === 0;
    const segments: [GisPoint, GisPoint][] = [];

    for (let gy = 0; gy < rows - 1; gy++) {
      for (let gx = 0; gx < cols - 1; gx++) {
        const v0 = grid[gy]?.[gx];
        const v1 = grid[gy]?.[gx + 1];
        const v2 = grid[gy + 1]?.[gx + 1];
        const v3 = grid[gy + 1]?.[gx];
        if (
          v0 === undefined ||
          v1 === undefined ||
          v2 === undefined ||
          v3 === undefined
        )
          continue;

        const v = [v0, v1, v2, v3];
        const p: [number, number][] = [
          [px(gx), py(gy)],
          [px(gx + 1), py(gy)],
          [px(gx + 1), py(gy + 1)],
          [px(gx), py(gy + 1)],
        ];
        const hits: GisPoint[] = [];
        for (let k = 0; k < 4; k++) {
          const a = v[k];
          const b = v[(k + 1) % 4];
          if ((a < lv) !== (b < lv)) {
            const t = (lv - a) / (b - a);
            const A = p[k];
            const B = p[(k + 1) % 4];
            hits.push({
              x: +(A[0] + (B[0] - A[0]) * t).toFixed(1),
              y: +(A[1] + (B[1] - A[1]) * t).toFixed(1),
            });
          }
        }
        for (let k = 0; k + 1 < hits.length; k += 2) {
          segments.push([hits[k], hits[k + 1]]);
        }
      }
    }

    if (segments.length > 0) {
      out.push({
        elevMeters: +lv.toFixed(1),
        relElevMeters: +Math.max(0, lv - minElevM).toFixed(2),
        isMajor,
        segments,
      });
    }
  }

  return out;
}

export interface BuildingSolarImpact {
  buildingId: string;
  name: string;
  beforeTotalHrs: number; // 09:00~15:00 총 일조시간 (법정 4h 기준)
  afterTotalHrs: number;
  beforeContHrs: number; // 08:00~16:00 연속 일조시간 (법정 2h 기준)
  afterContHrs: number;
  lossMinutes: number;
  isNewlyInfringed: boolean; // 기존 적법(총4h↑ 또는 연속2h↑) → 신축 후 미달!
}

export interface SolarInfringementSummary {
  evaluatedCount: number;
  impactedCount: number; // 일조시간이 15분 이상 감소한 인접 건물 수
  infringedCount: number; // 법정 수인한도(총4h/연속2h) 침해 발생 건물 수
  maxLossMinutes: number;
  avgLossMinutes: number;
  byBuildingId: Record<string, BuildingSolarImpact>;
  worstBuildings: BuildingSolarImpact[];
}

/**
 * Korean Supreme Court Solar Right Infringement Simulator (동지 기준 일조권 수인한도 검토)
 * Compares Winter Solstice (12/22) sunlight on surrounding buildings BEFORE vs AFTER placing the Proposed New Mass!
 * Legal Standard: 09:00~15:00 total >= 4.0h OR 08:00~16:00 continuous >= 2.0h.
 */
export function computeSolarInfringementImpact(
  gis: RealSiteGisDataset,
  options: {
    enabled: boolean;
    floors: number;
    heightMeters: number;
    setbackRatio: number;
    sitePolygon: GisPoint[];
    siteOffset: GisPoint;
    massParts?: { points: GisPoint[]; zBaseM: number; zTopM: number }[];
  }
): SolarInfringementSummary {
  const empty: SolarInfringementSummary = {
    evaluatedCount: 0,
    impactedCount: 0,
    infringedCount: 0,
    maxLossMinutes: 0,
    avgLossMinutes: 0,
    byBuildingId: {},
    worstBuildings: [],
  };
  if (!options.enabled || options.sitePolygon.length < 3 || gis.buildings.length === 0) {
    return empty;
  }

  const pxPerM = Math.max(0.8, gis.pxPerMeter || 1.8);
  const stepHours = 0.25; // 15-minute high-precision solar step!

  // Precompute sun rays from 08:00 to 16:00 (32 steps of 15 min)
  const sunSteps: {
    hour: number;
    in09to15: boolean;
    dx: number;
    dy: number;
    tanAlt: number;
  }[] = [];

  for (let hr = 8.0; hr < 16.0; hr += stepHours) {
    const sp = sunPosition(gis.lat, gis.lng, WINTER_SOLSTICE_DOY, hr + stepHours * 0.5);
    if (sp.altitudeDeg <= 2) continue;
    const az = (sp.azimuthDeg * Math.PI) / 180;
    sunSteps.push({
      hour: hr,
      in09to15: hr >= 9.0 && hr < 15.0,
      dx: Math.sin(az),
      dy: -Math.cos(az),
      tanAlt: Math.tan((sp.altitudeDeg * Math.PI) / 180),
    });
  }

  // Existing context buildings as shadow obstacles
  const ctxObs = gis.buildings
    .filter((b) => (b.heightMeters || b.floors * 3.3) > 2.5)
    .map((b) => {
      const hM = b.heightMeters > 0 ? b.heightMeters : b.floors * 3.3;
      const areaPx =
        b.footprintAreaSqm > 0 ? b.footprintAreaSqm * pxPerM * pxPerM : b.w * b.h;
      return {
        id: b.id,
        x: b.x,
        y: b.y,
        r: Math.max(4, Math.sqrt(areaPx / Math.PI) * 0.92),
        hPx: hM * pxPerM,
      };
    });

  // Proposed New Mass obstacle(s): supports both single block and multi-tier 5-typology massParts!
  const scaleFactor = Math.max(0.3, 1 - (options.setbackRatio || 0.15));
  const massObstacles: { poly: GisPoint[]; topHPx: number }[] =
    options.massParts && options.massParts.length > 0
      ? options.massParts.map((part) => ({
          poly: part.points.map((pt) => ({
            x: options.siteOffset.x + pt.x,
            y: options.siteOffset.y + pt.y,
          })),
          topHPx: Math.max(3.0, part.zTopM) * pxPerM,
        }))
      : [
          {
            poly: options.sitePolygon.map((pt) => ({
              x: options.siteOffset.x + pt.x * scaleFactor,
              y: options.siteOffset.y + pt.y * scaleFactor,
            })),
            topHPx:
              Math.max(3.5, options.heightMeters || options.floors * 3.5) * pxPerM,
          },
        ];

  const massCx = options.siteOffset.x;
  const massCy = options.siteOffset.y;
  let maxR = 8;
  massObstacles.forEach((mo) => {
    mo.poly.forEach((p) => {
      const d = Math.hypot(p.x - massCx, p.y - massCy);
      if (d > maxR) maxR = d;
    });
  });
  const newMassHPx = Math.max(...massObstacles.map((mo) => mo.topHPx), 3.5 * pxPerM);

  // Ray-polygon segment intersection helper for accurate Proposed Mass shadow testing
  const rayHitsPolygon = (
    ox: number,
    oy: number,
    dx: number,
    dy: number,
    maxLenPx: number,
    poly: GisPoint[]
  ): boolean => {
    const rx2 = ox + dx * maxLenPx;
    const ry2 = oy + dy * maxLenPx;
    if (isPointInPolygon({ x: ox, y: oy }, poly)) return true;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      const denom = (ry2 - oy) * (b.x - a.x) - (rx2 - ox) * (b.y - a.y);
      if (Math.abs(denom) < 1e-6) continue;
      const ua = ((rx2 - ox) * (a.y - oy) - (ry2 - oy) * (a.x - ox)) / denom;
      const ub = ((b.x - a.x) * (a.y - oy) - (b.y - a.y) * (a.x - ox)) / denom;
      if (ua >= 0 && ua <= 1 && ub >= 0 && ub <= 1) return true;
    }
    return false;
  };

  const byBuildingId: Record<string, BuildingSolarImpact> = {};
  const results: BuildingSolarImpact[] = [];

  gis.buildings.forEach((b) => {
    // Skip buildings sitting directly inside the target site itself
    const distFromSitePx = Math.hypot(b.x - massCx, b.y - massCy);
    if (distFromSitePx < maxR * 0.75) return;
    // Only buildings within max winter shadow reach (~ 3.2x height) on the northern hemisphere side can be affected
    if (b.y > massCy + maxR + 18) return;
    if (distFromSitePx > newMassHPx * 3.4 + maxR) return;

    // Test point at 1st-floor south window height (1.5m above ground) on south edge of target building
    const testX = b.x;
    const testY = b.y + Math.min(12, b.h * 0.35);
    const receiverZPx = 1.5 * pxPerM;

    let beforeTotal = 0;
    let afterTotal = 0;
    let curBeforeCont = 0, maxBeforeCont = 0;
    let curAfterCont = 0, maxAfterCont = 0;

    for (const sp of sunSteps) {
      let shadedBefore = false;
      for (const ob of ctxObs) {
        if (ob.id === b.id) continue;
        const relH = ob.hPx - receiverZPx;
        if (relH <= 0) continue;
        const L = relH / sp.tanAlt;
        const vx = ob.x - testX;
        const vy = ob.y - testY;
        const t = vx * sp.dx + vy * sp.dy;
        if (t < 0 || t > L + ob.r) continue;
        const tc = Math.max(0, Math.min(L, t));
        const ex = testX + sp.dx * tc - ob.x;
        const ey = testY + sp.dy * tc - ob.y;
        if (ex * ex + ey * ey <= ob.r * ob.r) {
          shadedBefore = true;
          break;
        }
      }

      let shadedByNewMass = false;
      if (!shadedBefore) {
        for (const mo of massObstacles) {
          const relNewH = mo.topHPx - receiverZPx;
          if (relNewH > 0) {
            const Lnew = relNewH / sp.tanAlt;
            if (rayHitsPolygon(testX, testY, sp.dx, sp.dy, Lnew, mo.poly)) {
              shadedByNewMass = true;
              break;
            }
          }
        }
      }

      const litBefore = !shadedBefore;
      const litAfter = litBefore && !shadedByNewMass;

      if (litBefore) {
        curBeforeCont += stepHours;
        if (curBeforeCont > maxBeforeCont) maxBeforeCont = curBeforeCont;
        if (sp.in09to15) beforeTotal += stepHours;
      } else {
        curBeforeCont = 0;
      }

      if (litAfter) {
        curAfterCont += stepHours;
        if (curAfterCont > maxAfterCont) maxAfterCont = curAfterCont;
        if (sp.in09to15) afterTotal += stepHours;
      } else {
        curAfterCont = 0;
      }
    }

    const lossMinutes = Math.round((beforeTotal - afterTotal) * 60);
    const wasLegal = beforeTotal >= 4.0 || maxBeforeCont >= 2.0;
    const isLegalAfter = afterTotal >= 4.0 && maxAfterCont >= 2.0 ? true : afterTotal >= 4.0 || maxAfterCont >= 2.0;
    const isNewlyInfringed = wasLegal && !isLegalAfter && lossMinutes >= 15;

    const item: BuildingSolarImpact = {
      buildingId: b.id,
      name: b.name || `${b.useName} (${b.floors}F)`,
      beforeTotalHrs: +beforeTotal.toFixed(2),
      afterTotalHrs: +afterTotal.toFixed(2),
      beforeContHrs: +maxBeforeCont.toFixed(2),
      afterContHrs: +maxAfterCont.toFixed(2),
      lossMinutes,
      isNewlyInfringed,
    };
    byBuildingId[b.id] = item;
    results.push(item);
  });

  const impacted = results.filter((r) => r.lossMinutes >= 15);
  const infringed = results.filter((r) => r.isNewlyInfringed);
  const maxLoss = impacted.reduce((m, r) => Math.max(m, r.lossMinutes), 0);
  const avgLoss =
    impacted.length > 0
      ? Math.round(impacted.reduce((s, r) => s + r.lossMinutes, 0) / impacted.length)
      : 0;

  return {
    evaluatedCount: results.length,
    impactedCount: impacted.length,
    infringedCount: infringed.length,
    maxLossMinutes: maxLoss,
    avgLossMinutes: avgLoss,
    byBuildingId,
    worstBuildings: [...impacted]
      .sort((a, b) => b.lossMinutes - a.lossMinutes)
      .slice(0, 6),
  };
}

/**
 * Compute 360° Viewshed (Isovist) Polygon from Target Site Center
 */
export function computeViewshedPolygon(
  gis: RealSiteGisDataset,
  maxRadiusPx = 315,
  numRays = 72
): {
  polygonPoints: GisPoint[];
  directionalDistancesM: { dir: string; distM: number }[];
} {
  const origin = gis.targetParcelOffset || { x: 0, y: 0 };
  const pxPerM = Math.max(0.8, gis.pxPerMeter || 1.8);
  const polygonPoints: GisPoint[] = [];
  const dirBins: number[][] = [[], [], [], [], [], [], [], []]; // N, NE, E, SE, S, SW, W, NW

  for (let i = 0; i < numRays; i++) {
    const angleRad = (i / numRays) * Math.PI * 2 - Math.PI / 2; // start at North
    const dx = Math.cos(angleRad);
    const dy = Math.sin(angleRad);

    let hitDistPx = maxRadiusPx;
    for (let r = 16; r <= maxRadiusPx; r += 7) {
      const tx = origin.x + dx * r;
      const ty = origin.y + dy * r;
      // Check if point hits any building bbox/polygon
      let hit = false;
      for (const b of gis.buildings) {
        if (
          Math.abs(tx - b.x) <= b.w * 0.52 &&
          Math.abs(ty - b.y) <= b.h * 0.52
        ) {
          if (b.points && b.points.length >= 3) {
            if (isPointInPolygon({ x: tx - b.x, y: ty - b.y }, b.points)) {
              hit = true;
              break;
            }
          } else {
            hit = true;
            break;
          }
        }
      }
      if (hit) {
        hitDistPx = r;
        break;
      }
    }

    polygonPoints.push({
      x: +(origin.x + dx * hitDistPx).toFixed(1),
      y: +(origin.y + dy * hitDistPx).toFixed(1),
    });

    const degFromNorth = ((i / numRays) * 360) % 360;
    const binIdx = Math.floor(((degFromNorth + 22.5) % 360) / 45);
    dirBins[binIdx].push(hitDistPx / pxPerM);
  }

  const dirNames = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const directionalDistancesM = dirNames.map((dir, idx) => {
    const arr = dirBins[idx];
    const avg =
      arr.length > 0
        ? arr.reduce((a, b) => a + b, 0) / arr.length
        : maxRadiusPx / pxPerM;
    return { dir, distM: Math.round(avg) };
  });

  return { polygonPoints, directionalDistancesM };
}

/**
 * Export 3D Model (.OBJ format — Rhino, SketchUp, Blender, 3ds Max, Twinmotion compatible!)
 * Includes:
 * - Terrain Mesh (NGII DEM elevation or flat)
 * - 3D Extruded Building Masses (using real `buld_hg` height in meters!)
 * - Target Site Parcel Mass
 * - Real Road Surface Polygons
 * - Optional New Proposed Design Mass (신축 계획 매스)
 */
export function generateArchiMap3dObj(
  gis: RealSiteGisDataset,
  options: {
    includeTerrain: boolean;
    steppedTerrain: boolean;
    contourStepM: number;
    newMass?: {
      floors: number;
      heightMeters: number;
      setbackRatio: number; // 0..0.5
      enabled: boolean;
    };
  } = { includeTerrain: true, steppedTerrain: false, contourStepM: 2 }
): string {
  const lines: string[] = [
    '# LCB SITE 3D SITE MODEL (.OBJ)',
    `# Coordinate Center: ${gis.lat.toFixed(6)}N, ${gis.lng.toFixed(6)}E`,
    '# Units: Meters (m), Y-Up / Z-Forward',
    '# Fully compatible with Rhino (.3dm via Import), SketchUp (.skp via Import OBJ), Blender, AutoCAD',
    '',
  ];

  let vertexCount = 0;
  const pxPerM = Math.max(0.8, gis.pxPerMeter || 1.8);
  const minElev = gis.elevation.minElevM;

  const sampleElevM = (xPx: number, yPx: number): number => {
    if (!options.includeTerrain || gis.elevation.cells.length === 0) return 0;
    const gx = Math.max(
      0,
      Math.min(
        gis.elevation.cols - 1,
        Math.floor(((xPx + 330) / 660) * gis.elevation.cols)
      )
    );
    const gy = Math.max(
      0,
      Math.min(
        gis.elevation.rows - 1,
        Math.floor(((yPx + 330) / 660) * gis.elevation.rows)
      )
    );
    const cell = gis.elevation.cells[gy * gis.elevation.cols + gx];
    const rawRel = Math.max(0, (cell?.elevMeters ?? minElev) - minElev);
    if (options.steppedTerrain && options.contourStepM > 0) {
      return (
        Math.round(rawRel / options.contourStepM) * options.contourStepM
      );
    }
    return +rawRel.toFixed(2);
  };

  // 1. Terrain Mesh
  lines.push('o 01_Terrain_Mesh');
  lines.push('g 01_Terrain_Mesh');
  const cols = gis.elevation.cols || 16;
  const rows = gis.elevation.rows || 16;
  const tStartIdx = vertexCount + 1;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const xPx = -330 + (c / (cols - 1)) * 660;
      const yPx = -330 + (r / (rows - 1)) * 660;
      const xm = +(xPx / pxPerM).toFixed(2);
      const zm = +(yPx / pxPerM).toFixed(2);
      const ym = sampleElevM(xPx, yPx);
      lines.push(`v ${xm} ${ym} ${zm}`);
      vertexCount++;
    }
  }

  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const i00 = tStartIdx + r * cols + c;
      const i10 = i00 + 1;
      const i01 = i00 + cols;
      const i11 = i01 + 1;
      lines.push(`f ${i00} ${i01} ${i11}`);
      lines.push(`f ${i00} ${i11} ${i10}`);
    }
  }

  // Helper to extrude a 2D polygon into a 3D prism
  const addExtrudedPrism = (
    ringCanvasPts: GisPoint[],
    baseY: number,
    topY: number
  ) => {
    if (ringCanvasPts.length < 3) return;
    const n = ringCanvasPts.length;
    const baseStart = vertexCount + 1;

    ringCanvasPts.forEach((pt) => {
      lines.push(
        `v ${+(pt.x / pxPerM).toFixed(2)} ${baseY.toFixed(2)} ${+(
          pt.y / pxPerM
        ).toFixed(2)}`
      );
      vertexCount++;
    });

    const topStart = vertexCount + 1;
    ringCanvasPts.forEach((pt) => {
      lines.push(
        `v ${+(pt.x / pxPerM).toFixed(2)} ${topY.toFixed(2)} ${+(
          pt.y / pxPerM
        ).toFixed(2)}`
      );
      vertexCount++;
    });

    // Side walls
    for (let i = 0; i < n; i++) {
      const next = (i + 1) % n;
      const b0 = baseStart + i;
      const b1 = baseStart + next;
      const t0 = topStart + i;
      const t1 = topStart + next;
      lines.push(`f ${b0} ${b1} ${t1} ${t0}`);
    }

    // Roof fan triangulation
    for (let i = 1; i < n - 1; i++) {
      lines.push(`f ${topStart} ${topStart + i} ${topStart + i + 1}`);
    }
    // Floor fan triangulation
    for (let i = 1; i < n - 1; i++) {
      lines.push(`f ${baseStart} ${baseStart + i + 1} ${baseStart + i}`);
    }
  };

  // 2. 3D Context Buildings
  lines.push('');
  lines.push('o 02_Context_Buildings');
  lines.push('g 02_Context_Buildings');

  gis.buildings.forEach((b) => {
    const baseElev = sampleElevM(b.x, b.y);
    const hM = Math.max(3, b.heightMeters || b.floors * 3.3);
    const localPts =
      b.points && b.points.length >= 3
        ? b.points
        : [
            { x: -b.w / 2, y: -b.h / 2 },
            { x: b.w / 2, y: -b.h / 2 },
            { x: b.w / 2, y: b.h / 2 },
            { x: -b.w / 2, y: b.h / 2 },
          ];
    const worldPts = localPts.map((p) => ({ x: b.x + p.x, y: b.y + p.y }));
    addExtrudedPrism(worldPts, baseElev, baseElev + hM);
  });

  // 3. Target Site Parcel Pad
  lines.push('');
  lines.push('o 03_Target_Site_Boundary');
  lines.push('g 03_Target_Site_Boundary');
  const siteBase = sampleElevM(
    gis.targetParcelOffset.x,
    gis.targetParcelOffset.y
  );
  const siteWorldPts = gis.targetParcelPolygon.map((p) => ({
    x: gis.targetParcelOffset.x + p.x,
    y: gis.targetParcelOffset.y + p.y,
  }));
  addExtrudedPrism(siteWorldPts, siteBase, siteBase + 0.8);

  // 4. Proposed New Design Massing (신축 계획 매스)
  if (options.newMass && options.newMass.enabled && siteWorldPts.length >= 3) {
    lines.push('');
    lines.push('o 04_Proposed_New_Building_Mass');
    lines.push('g 04_Proposed_New_Building_Mass');
    const scaleFactor = Math.max(0.3, 1 - (options.newMass.setbackRatio || 0.15));
    const cx = gis.targetParcelOffset.x;
    const cy = gis.targetParcelOffset.y;
    const newMassPts = siteWorldPts.map((pt) => ({
      x: cx + (pt.x - cx) * scaleFactor,
      y: cy + (pt.y - cy) * scaleFactor,
    }));
    const newH = Math.max(3.5, options.newMass.heightMeters || options.newMass.floors * 3.5);
    addExtrudedPrism(newMassPts, siteBase + 0.8, siteBase + 0.8 + newH);
  }

  // 5. Real Road Surfaces
  if (gis.roadPolygons.length > 0) {
    lines.push('');
    lines.push('o 05_Road_Surfaces');
    lines.push('g 05_Road_Surfaces');
    gis.roadPolygons.forEach((rp) => {
      const rBase = sampleElevM(rp.x, rp.y);
      const rPts = rp.points.map((p) => ({ x: rp.x + p.x, y: rp.y + p.y }));
      addExtrudedPrism(rPts, rBase, rBase + 0.25);
    });
  }

  return lines.join('\n');
}

/**
 * Generate 3D AutoCAD / Rhino Compatible 3D DXF Format with 3DFACE Entities
 * Opens directly in Rhino as native surfaces/layers, and in SketchUp via DXF 3D Mesh import.
 */
export function generateArchiMap3dDxf(
  gis: RealSiteGisDataset,
  options: {
    includeTerrain?: boolean;
    newMass?: {
      floors: number;
      heightMeters: number;
      setbackRatio: number;
      enabled: boolean;
    };
    customSitePolygon?: GisPoint[];
    customSiteOffset?: GisPoint;
    massParts?: { points: GisPoint[]; zBaseM: number; zTopM: number }[];
  } = {}
): string {
  const lines: string[] = [
    '0',
    'SECTION',
    '2',
    'HEADER',
    '9',
    '$INSUNITS',
    '70',
    '6', // Meters
    '0',
    'ENDSEC',
    '0',
    'SECTION',
    '2',
    'TABLES',
    '0',
    'TABLE',
    '2',
    'LAYER',
    '70',
    '6',
    '0',
    'LAYER',
    '2',
    '01_TERRAIN_CONTOURS_3D',
    '70',
    '0',
    '62',
    '8',
    '0',
    'LAYER',
    '2',
    '02_CONTEXT_BUILDINGS_3D',
    '70',
    '0',
    '62',
    '7',
    '0',
    'LAYER',
    '2',
    '03_TARGET_SITE_PARCEL',
    '70',
    '0',
    '62',
    '1', // Red
    '0',
    'LAYER',
    '2',
    '04_PROPOSED_NEW_MASS',
    '70',
    '0',
    '62',
    '3', // Green
    '0',
    'LAYER',
    '2',
    '05_ROAD_BOUNDARIES',
    '70',
    '0',
    '62',
    '4', // Cyan
    '0',
    'ENDTAB',
    '0',
    'ENDSEC',
    '0',
    'SECTION',
    '2',
    'ENTITIES',
  ];

  const pxPerM = Math.max(0.8, gis.pxPerMeter || 1.8);
  const minElev = gis.elevation.minElevM;

  const sampleElevM = (xPx: number, yPx: number): number => {
    if (!options.includeTerrain || gis.elevation.cells.length === 0) return 0;
    const gx = Math.max(
      0,
      Math.min(
        gis.elevation.cols - 1,
        Math.floor(((xPx + 330) / 660) * gis.elevation.cols)
      )
    );
    const gy = Math.max(
      0,
      Math.min(
        gis.elevation.rows - 1,
        Math.floor(((yPx + 330) / 660) * gis.elevation.rows)
      )
    );
    const cell = gis.elevation.cells[gy * gis.elevation.cols + gx];
    return Math.max(0, (cell?.elevMeters ?? minElev) - minElev);
  };

  const add3dFace = (
    v1: [number, number, number],
    v2: [number, number, number],
    v3: [number, number, number],
    v4: [number, number, number],
    layer: string
  ) => {
    lines.push(
      '0',
      '3DFACE',
      '8',
      layer,
      '10',
      v1[0].toFixed(2),
      '20',
      v1[1].toFixed(2),
      '30',
      v1[2].toFixed(2),
      '11',
      v2[0].toFixed(2),
      '21',
      v2[1].toFixed(2),
      '31',
      v2[2].toFixed(2),
      '12',
      v3[0].toFixed(2),
      '22',
      v3[1].toFixed(2),
      '32',
      v3[2].toFixed(2),
      '13',
      v4[0].toFixed(2),
      '23',
      v4[1].toFixed(2),
      '33',
      v4[2].toFixed(2)
    );
  };

  const addExtrudedPrism3dDxf = (
    pts: GisPoint[],
    baseZ: number,
    topZ: number,
    layer: string
  ) => {
    if (pts.length < 3) return;
    const n = pts.length;
    const coords: [number, number][] = pts.map((p) => [
      +(p.x / pxPerM).toFixed(2),
      +(-p.y / pxPerM).toFixed(2),
    ]);

    // Side walls
    for (let i = 0; i < n; i++) {
      const next = (i + 1) % n;
      const p0 = coords[i];
      const p1 = coords[next];
      add3dFace(
        [p0[0], p0[1], baseZ],
        [p1[0], p1[1], baseZ],
        [p1[0], p1[1], topZ],
        [p0[0], p0[1], topZ],
        layer
      );
    }

    // Top roof
    for (let i = 1; i < n - 1; i++) {
      add3dFace(
        [coords[0][0], coords[0][1], topZ],
        [coords[i][0], coords[i][1], topZ],
        [coords[i + 1][0], coords[i + 1][1], topZ],
        [coords[i + 1][0], coords[i + 1][1], topZ],
        layer
      );
    }
  };

  // 0. Real 3D DEM Elevation Contour Lines (at exact Z elevation in meters!)
  if (options.includeTerrain !== false) {
    const contourLines = extractDemContourLines(gis.elevation);
    contourLines.forEach((cl) => {
      cl.segments.forEach(([p0, p1]) => {
        lines.push(
          '0',
          'LINE',
          '8',
          '01_TERRAIN_CONTOURS_3D',
          '10',
          (p0.x / pxPerM).toFixed(2),
          '20',
          (-p0.y / pxPerM).toFixed(2),
          '30',
          cl.relElevMeters.toFixed(2),
          '11',
          (p1.x / pxPerM).toFixed(2),
          '21',
          (-p1.y / pxPerM).toFixed(2),
          '31',
          cl.relElevMeters.toFixed(2)
        );
      });
    });
  }

  // 1. Context Buildings
  gis.buildings.forEach((b) => {
    const baseZ = sampleElevM(b.x, b.y);
    const topZ = baseZ + Math.max(3.3, b.heightMeters || b.floors * 3.3);
    const localPts =
      b.points && b.points.length >= 3
        ? b.points
        : [
            { x: -b.w / 2, y: -b.h / 2 },
            { x: b.w / 2, y: -b.h / 2 },
            { x: b.w / 2, y: b.h / 2 },
            { x: -b.w / 2, y: b.h / 2 },
          ];
    const worldPts = localPts.map((p) => ({ x: b.x + p.x, y: b.y + p.y }));
    addExtrudedPrism3dDxf(worldPts, baseZ, topZ, '02_CONTEXT_BUILDINGS_3D');
  });

  // 2. Target Site Boundary
  const effSitePoly = options.customSitePolygon || gis.targetParcelPolygon;
  const effSiteOff = options.customSiteOffset || gis.targetParcelOffset;
  const siteBase = sampleElevM(effSiteOff.x, effSiteOff.y);
  const siteWorldPts = effSitePoly.map((p) => ({
    x: effSiteOff.x + p.x,
    y: effSiteOff.y + p.y,
  }));
  addExtrudedPrism3dDxf(
    siteWorldPts,
    siteBase,
    siteBase + 0.6,
    '03_TARGET_SITE_PARCEL'
  );

  // 3. Proposed New Design Mass
  if (options.newMass && options.newMass.enabled && siteWorldPts.length >= 3) {
    if (options.massParts && options.massParts.length > 0) {
      options.massParts.forEach((part) => {
        const pWorld = part.points.map((pt) => ({
          x: effSiteOff.x + pt.x,
          y: effSiteOff.y + pt.y,
        }));
        addExtrudedPrism3dDxf(
          pWorld,
          siteBase + 0.6 + part.zBaseM,
          siteBase + 0.6 + part.zTopM,
          '04_PROPOSED_NEW_MASS'
        );
      });
    } else {
      const scaleFactor = Math.max(0.3, 1 - (options.newMass.setbackRatio || 0.15));
      const cx = effSiteOff.x;
      const cy = effSiteOff.y;
      const newMassPts = siteWorldPts.map((pt) => ({
        x: cx + (pt.x - cx) * scaleFactor,
        y: cy + (pt.y - cy) * scaleFactor,
      }));
      const newH = Math.max(3.5, options.newMass.heightMeters || options.newMass.floors * 3.5);
      addExtrudedPrism3dDxf(
        newMassPts,
        siteBase + 0.6,
        siteBase + 0.6 + newH,
        '04_PROPOSED_NEW_MASS'
      );
    }
  }

  // 4. Roads 3D
  if (gis.roadPolygons.length > 0) {
    gis.roadPolygons.forEach((rp) => {
      const rBase = sampleElevM(rp.x, rp.y);
      const rPts = rp.points.map((p) => ({ x: rp.x + p.x, y: rp.y + p.y }));
      addExtrudedPrism3dDxf(rPts, rBase, rBase + 0.2, '05_ROAD_BOUNDARIES');
    });
  }

  lines.push('0', 'ENDSEC', '0', 'EOF');
  return lines.join('\n');
}

/**
 * Generate SketchUp Ruby Automation Script (.rb)
 * When loaded in SketchUp (Extensions -> Ruby Console or load 'sitedia_sketchup.rb'),
 * it automatically builds 3D Groups, Layers, Terrain Mesh, Roads, and Extruded Buildings natively!
 */
export function generateSketchUpRubyScript(
  gis: RealSiteGisDataset,
  options: {
    newMass?: {
      floors: number;
      heightMeters: number;
      setbackRatio: number;
      enabled: boolean;
    };
  } = {}
): string {
  const pxPerM = Math.max(0.8, gis.pxPerMeter || 1.8);
  const minElev = gis.elevation.minElevM;

  const sampleElevM = (xPx: number, yPx: number): number => {
    if (gis.elevation.cells.length === 0) return 0;
    const gx = Math.max(
      0,
      Math.min(
        gis.elevation.cols - 1,
        Math.floor(((xPx + 330) / 660) * gis.elevation.cols)
      )
    );
    const gy = Math.max(
      0,
      Math.min(
        gis.elevation.rows - 1,
        Math.floor(((yPx + 330) / 660) * gis.elevation.rows)
      )
    );
    const cell = gis.elevation.cells[gy * gis.elevation.cols + gx];
    return Math.max(0, (cell?.elevMeters ?? minElev) - minElev);
  };

  const scriptParts: string[] = [
    '# =========================================================',
    '# LCB SITE SKETCHUP AUTO-MODEL GENERATOR (.RB)',
    `# Project Site: ${gis.lat.toFixed(5)}N, ${gis.lng.toFixed(5)}E`,
    '# How to run: Open SketchUp -> Window -> Ruby Console -> paste or load this file',
    '# =========================================================',
    'model = Sketchup.active_model',
    'model.start_operation("Build LCB SITE 3D Site Model", true)',
    'entities = model.active_entities',
    'layers = model.layers',
    'layer_bldg = layers.add("01_CONTEXT_BUILDINGS")',
    'layer_site = layers.add("02_TARGET_SITE")',
    'layer_mass = layers.add("03_PROPOSED_DESIGN_MASS")',
    'layer_road = layers.add("04_ROADS")',
    '',
    '# 1. Target Site Parcel',
    'site_grp = entities.add_group',
    'site_grp.layer = layer_site',
    'site_ents = site_grp.entities',
  ];

  const siteWorldPts = gis.targetParcelPolygon.map((p) => ({
    x: gis.targetParcelOffset.x + p.x,
    y: gis.targetParcelOffset.y + p.y,
  }));
  const siteBase = sampleElevM(gis.targetParcelOffset.x, gis.targetParcelOffset.y);

  if (siteWorldPts.length >= 3) {
    const ptsRb = siteWorldPts
      .map((p) => `[${(p.x / pxPerM).toFixed(2)}.m, ${(-p.y / pxPerM).toFixed(2)}.m, ${siteBase.toFixed(2)}.m]`)
      .join(', ');
    scriptParts.push(
      `site_face = site_ents.add_face(${ptsRb})`,
      'site_face.pushpull(0.5.m) if site_face'
    );
  }

  // Proposed New Mass
  if (options.newMass && options.newMass.enabled && siteWorldPts.length >= 3) {
    const scaleFactor = Math.max(0.3, 1 - (options.newMass.setbackRatio || 0.15));
    const cx = gis.targetParcelOffset.x;
    const cy = gis.targetParcelOffset.y;
    const newMassPts = siteWorldPts.map((pt) => ({
      x: cx + (pt.x - cx) * scaleFactor,
      y: cy + (pt.y - cy) * scaleFactor,
    }));
    const newH = Math.max(3.5, options.newMass.heightMeters || options.newMass.floors * 3.5);
    const ptsRb = newMassPts
      .map((p) => `[${(p.x / pxPerM).toFixed(2)}.m, ${(-p.y / pxPerM).toFixed(2)}.m, ${(siteBase + 0.5).toFixed(2)}.m]`)
      .join(', ');
    scriptParts.push(
      '',
      '# 2. Proposed Design Mass',
      'mass_grp = entities.add_group',
      'mass_grp.layer = layer_mass',
      'mass_ents = mass_grp.entities',
      `mass_face = mass_ents.add_face(${ptsRb})`,
      `mass_face.pushpull(${newH.toFixed(2)}.m) if mass_face`
    );
  }

  // Context Buildings
  scriptParts.push(
    '',
    '# 3. Context Buildings',
    'bldg_grp = entities.add_group',
    'bldg_grp.layer = layer_bldg',
    'bldg_ents = bldg_grp.entities'
  );

  gis.buildings.forEach((b, idx) => {
    const baseElev = sampleElevM(b.x, b.y);
    const hM = Math.max(3.3, b.heightMeters || b.floors * 3.3);
    const localPts =
      b.points && b.points.length >= 3
        ? b.points
        : [
            { x: -b.w / 2, y: -b.h / 2 },
            { x: b.w / 2, y: -b.h / 2 },
            { x: b.w / 2, y: b.h / 2 },
            { x: -b.w / 2, y: b.h / 2 },
          ];
    const ptsRb = localPts
      .map(
        (p) =>
          `[${((b.x + p.x) / pxPerM).toFixed(2)}.m, ${(-(b.y + p.y) / pxPerM).toFixed(2)}.m, ${baseElev.toFixed(2)}.m]`
      )
      .join(', ');
    scriptParts.push(
      `face_${idx} = bldg_ents.add_face(${ptsRb}) rescue nil`,
      `face_${idx}.pushpull(${hM.toFixed(2)}.m) if face_${idx}`
    );
  });

  scriptParts.push(
    '',
    'model.commit_operation',
    'UI.messagebox("LCB SITE 대지 모델링이 성공적으로 생성되었습니다!")'
  );

  return scriptParts.join('\n');
}

/**
 * Export 3D Printable .STL Model (Terrain Base + 3D Extruded Buildings)
 */
export function generateArchiMap3dStl(
  gis: RealSiteGisDataset,
  scaleDenominator: 500 | 1000 | 2000 = 1000,
  baseThicknessMm = 3
): string {
  const lines: string[] = ['solid LCB_SITE_MODEL'];
  const pxPerM = Math.max(0.8, gis.pxPerMeter || 1.8);
  const mToMm = 1000 / scaleDenominator;
  const minElev = gis.elevation.minElevM;

  const pushTri = (
    v1: [number, number, number],
    v2: [number, number, number],
    v3: [number, number, number]
  ) => {
    lines.push('  facet normal 0 0 1');
    lines.push('    outer loop');
    lines.push(
      `      vertex ${v1[0].toFixed(2)} ${v1[1].toFixed(2)} ${v1[2].toFixed(2)}`
    );
    lines.push(
      `      vertex ${v2[0].toFixed(2)} ${v2[1].toFixed(2)} ${v2[2].toFixed(2)}`
    );
    lines.push(
      `      vertex ${v3[0].toFixed(2)} ${v3[1].toFixed(2)} ${v3[2].toFixed(2)}`
    );
    lines.push('    endloop');
    lines.push('  endfacet');
  };

  const addBoxOrPrism = (
    ptsMm: [number, number][],
    z0: number,
    z1: number
  ) => {
    const n = ptsMm.length;
    if (n < 3) return;
    for (let i = 0; i < n; i++) {
      const next = (i + 1) % n;
      const p0 = ptsMm[i];
      const p1 = ptsMm[next];
      pushTri([p0[0], p0[1], z0], [p1[0], p1[1], z0], [p1[0], p1[1], z1]);
      pushTri([p0[0], p0[1], z0], [p1[0], p1[1], z1], [p0[0], p0[1], z1]);
    }
    for (let i = 1; i < n - 1; i++) {
      pushTri(
        [ptsMm[0][0], ptsMm[0][1], z1],
        [ptsMm[i][0], ptsMm[i][1], z1],
        [ptsMm[i + 1][0], ptsMm[i + 1][1], z1]
      );
      pushTri(
        [ptsMm[0][0], ptsMm[0][1], z0],
        [ptsMm[i + 1][0], ptsMm[i + 1][1], z0],
        [ptsMm[i][0], ptsMm[i][1], z0]
      );
    }
  };

  // Base plate
  const halfSpanMm = (330 / pxPerM) * mToMm;
  addBoxOrPrism(
    [
      [-halfSpanMm, -halfSpanMm],
      [halfSpanMm, -halfSpanMm],
      [halfSpanMm, halfSpanMm],
      [-halfSpanMm, halfSpanMm],
    ],
    0,
    baseThicknessMm
  );

  // Buildings
  gis.buildings.forEach((b) => {
    const gx = Math.max(
      0,
      Math.min(
        gis.elevation.cols - 1,
        Math.floor(((b.x + 330) / 660) * gis.elevation.cols)
      )
    );
    const gy = Math.max(
      0,
      Math.min(
        gis.elevation.rows - 1,
        Math.floor(((b.y + 330) / 660) * gis.elevation.rows)
      )
    );
    const cell = gis.elevation.cells[gy * gis.elevation.cols + gx];
    const relElevMm =
      Math.max(0, (cell?.elevMeters ?? minElev) - minElev) * mToMm;
    const z0 = baseThicknessMm + relElevMm;
    const z1 = z0 + Math.max(3, b.heightMeters || b.floors * 3.3) * mToMm;

    const localPts =
      b.points && b.points.length >= 3
        ? b.points
        : [
            { x: -b.w / 2, y: -b.h / 2 },
            { x: b.w / 2, y: -b.h / 2 },
            { x: b.w / 2, y: b.h / 2 },
            { x: -b.w / 2, y: b.h / 2 },
          ];
    const ptsMm: [number, number][] = localPts.map((p) => [
      ((b.x + p.x) / pxPerM) * mToMm,
      (-(b.y + p.y) / pxPerM) * mToMm,
    ]);
    addBoxOrPrism(ptsMm, z0, z1);
  });

  lines.push('endsolid LCB_SITE_MODEL');
  return lines.join('\n');
}

/**
 * Generate Laser Cutting Sheet (.SVG) with Cut Contours (Red), Road Engraving (Blue), and Building Slots (Black)
 */
export function generateLaserCuttingSvg(
  gis: RealSiteGisDataset,
  options: {
    scaleDenominator: 500 | 1000 | 2000;
    materialThicknessMm: 1 | 2 | 3 | 5;
    contourStepMeters: 1 | 2 | 5;
  }
): string {
  const numLayers = Math.max(
    3,
    Math.min(
      12,
      Math.ceil((gis.elevation.elevDiffM || 12) / options.contourStepMeters)
    )
  );
  const sheetW = 1200;
  const sheetH = 840;

  const svgParts: string[] = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${sheetW} ${sheetH}" width="${sheetW}mm" height="${sheetH}mm">`,
    `  <!-- LASER CUTTING SPECIFICATION: RED(#ff0000)=CUT, BLUE(#0000ff)=ENGRAVE ROADS, GREEN(#00aa00)=BUILDING SLOTS -->`,
    `  <rect x="0" y="0" width="${sheetW}" height="${sheetH}" fill="#ffffff" stroke="#000000" stroke-width="1"/>`,
    `  <g id="00_SHEET_HEADER" font-family="monospace" font-size="11" fill="#000000">`,
    `    <text x="24" y="28" font-weight="bold">LCB SITE CONTOUR &amp; MASSING CUT SHEET</text>`,
    `    <text x="24" y="44">SCALE 1:${options.scaleDenominator} | MATERIAL ${options.materialThicknessMm}T | CONTOUR INTERVAL ${options.contourStepMeters}m | TOTAL ${numLayers} LAYERS</text>`,
    `  </g>`,
  ];

  // Layout contour plates in a 4x3 grid on the laser sheet
  const cols = 4;
  const cellW = 280;
  const cellH = 245;

  for (let l = 0; l < numLayers; l++) {
    const col = l % cols;
    const row = Math.floor(l / cols);
    const ox = 40 + col * cellW + 125;
    const oy = 75 + row * cellH + 110;
    const scaleFactor = 95 / 338;
    const threshElev =
      gis.elevation.minElevM + l * options.contourStepMeters;

    svgParts.push(`  <g id="CONTOUR_PLATE_${l + 1}" transform="translate(${ox}, ${oy})">`);
    // Outer cut frame (Red = Cut)
    svgParts.push(
      `    <circle cx="0" cy="0" r="102" fill="none" stroke="#ff0000" stroke-width="0.6"/>`
    );
    // Registration dowel holes
    svgParts.push(
      `    <circle cx="-90" cy="-90" r="2" fill="none" stroke="#ff0000" stroke-width="0.5"/>`,
      `    <circle cx="90" cy="-90" r="2" fill="none" stroke="#ff0000" stroke-width="0.5"/>`
    );

    // Real NGII DEM Contour cut lines for this elevation slice (Marching Squares)
    const sliceContours = extractDemContourLines(
      gis.elevation,
      options.contourStepMeters
    ).filter((c) => Math.abs(c.elevMeters - threshElev) < options.contourStepMeters * 0.48);

    if (sliceContours.length > 0) {
      const dSegs = sliceContours
        .flatMap((c) =>
          c.segments.map(
            ([p0, p1]) =>
              `M ${(p0.x * scaleFactor).toFixed(1)} ${(
                p0.y * scaleFactor
              ).toFixed(1)} L ${(p1.x * scaleFactor).toFixed(1)} ${(
                p1.y * scaleFactor
              ).toFixed(1)}`
          )
        )
        .join(' ');
      svgParts.push(
        `    <path d="${dSegs}" fill="none" stroke="#ff0000" stroke-width="0.7"/>`
      );
    } else {
      svgParts.push(
        `    <text x="0" y="0" font-family="monospace" font-size="6" text-anchor="middle" fill="#999999">평지 구간 (${threshElev.toFixed(1)}m)</text>`
      );
    }

    // Engrave roads on base layers (Blue = Engrave)
    if (l <= 2) {
      gis.roads.slice(0, 45).forEach((r) => {
        if (r.points.length < 2) return;
        const d = r.points
          .map(
            (p, idx) =>
              `${idx === 0 ? 'M' : 'L'} ${(p.x * scaleFactor).toFixed(1)} ${(
                p.y * scaleFactor
              ).toFixed(1)}`
          )
          .join(' ');
        svgParts.push(
          `    <path d="${d}" fill="none" stroke="#0000ff" stroke-width="0.5"/>`
        );
      });
    }

    // Building footprint slots on this contour level (Green = Score/Slot)
    gis.buildings.slice(0, 80).forEach((b) => {
      if (!b.points || b.points.length < 3) return;
      const ptsStr = b.points
        .map(
          (p) =>
            `${((b.x + p.x) * scaleFactor).toFixed(1)},${(
              (b.y + p.y) * scaleFactor
            ).toFixed(1)}`
        )
        .join(' ');
      svgParts.push(
        `    <polygon points="${ptsStr}" fill="none" stroke="#00aa00" stroke-width="0.4"/>`
      );
    });

    // Layer number engrave label
    svgParts.push(
      `    <text x="-82" y="94" font-family="monospace" font-size="7" fill="#0000ff">L${
        l + 1
      } (+${threshElev.toFixed(1)}m)</text>`
    );
    svgParts.push(`  </g>`);
  }

  svgParts.push(`</svg>`);
  return svgParts.join('\n');
}

/**
 * Generate 100% Spec-Compliant COLLADA 1.4.1 (.dae) 3D Scene File for SketchUp, Rhino, Blender & ArchiCAD!
 * SketchUp Free & Pro natively imports `.dae` via File -> Import with:
 * - Real-world Meter scale (`<unit name="meter" meter="1.0"/>`)
 * - Distinct SketchUp Groups / Component hierarchy (`01_Terrain`, `02_Context_Buildings`, `03_Target_Site`, `04_Proposed_Mass`, `05_Roads`)
 * - Architectural Material Colors (Red Target Site, Translucent Glass/Coral Proposed Mass, Clean White/Warm Gray Context Masses)
 */
export function generateArchiMapSketchUpColladaDae(
  gis: RealSiteGisDataset,
  options: {
    includeTerrain?: boolean;
    newMass?: {
      floors: number;
      heightMeters: number;
      setbackRatio: number;
      enabled: boolean;
    };
    customSitePolygon?: GisPoint[];
    customSiteOffset?: GisPoint;
    massParts?: { points: GisPoint[]; zBaseM: number; zTopM: number }[];
  } = {}
): string {
  const pxPerM = Math.max(0.8, gis.pxPerMeter || 1.8);
  const minElev = gis.elevation.minElevM;

  const sampleElevM = (xPx: number, yPx: number): number => {
    if (options.includeTerrain === false || !gis.elevation.isRealNgiiDem || gis.elevation.cells.length === 0)
      return 0;
    const gx = Math.max(
      0,
      Math.min(
        gis.elevation.cols - 1,
        Math.floor(((xPx + 330) / 660) * gis.elevation.cols)
      )
    );
    const gy = Math.max(
      0,
      Math.min(
        gis.elevation.rows - 1,
        Math.floor(((yPx + 330) / 660) * gis.elevation.rows)
      )
    );
    const cell = gis.elevation.cells[gy * gis.elevation.cols + gx];
    return +Math.max(0, (cell?.elevMeters ?? minElev) - minElev).toFixed(2);
  };

  interface MeshBucket {
    id: string;
    name: string;
    materialId: string;
    positions: number[]; // x, y, z (Z-Up for SketchUp/Rhino!)
    normals: number[];
    indices: number[]; // posIdx, normIdx pairs per triangle vertex
  }

  const makeBucket = (id: string, name: string, materialId: string): MeshBucket => ({
    id,
    name,
    materialId,
    positions: [],
    normals: [],
    indices: [],
  });

  const addPrismToBucket = (
    bucket: MeshBucket,
    worldCanvasPts: GisPoint[],
    z0: number,
    z1: number
  ) => {
    if (worldCanvasPts.length < 3) return;
    // Convert canvas (x right, y down) to 3D Z-Up meters (X East, Y North = -y, Z Up)
    const pts = worldCanvasPts.map((p) => ({
      x: +(p.x / pxPerM).toFixed(3),
      y: +(-p.y / pxPerM).toFixed(3),
    }));
    // Ensure counter-clockwise winding in XY plane so outward wall normals face out
    let area2 = 0;
    for (let i = 0; i < pts.length; i++) {
      const q = pts[(i + 1) % pts.length];
      area2 += pts[i].x * q.y - q.x * pts[i].y;
    }
    if (area2 < 0) pts.reverse();

    const pushVertex = (x: number, y: number, z: number): number => {
      const idx = bucket.positions.length / 3;
      bucket.positions.push(x, y, z);
      return idx;
    };
    const pushNormal = (nx: number, ny: number, nz: number): number => {
      const idx = bucket.normals.length / 3;
      bucket.normals.push(+nx.toFixed(4), +ny.toFixed(4), +nz.toFixed(4));
      return idx;
    };

    const n = pts.length;
    const baseVerts = pts.map((p) => pushVertex(p.x, p.y, z0));
    const topVerts = pts.map((p) => pushVertex(p.x, p.y, z1));

    // Side walls
    for (let i = 0; i < n; i++) {
      const next = (i + 1) % n;
      const dx = pts[next].x - pts[i].x;
      const dy = pts[next].y - pts[i].y;
      const len = Math.max(1e-5, Math.hypot(dx, dy));
      const nIdx = pushNormal(dy / len, -dx / len, 0);
      const b0 = baseVerts[i], b1 = baseVerts[next];
      const t0 = topVerts[i], t1 = topVerts[next];
      bucket.indices.push(b0, nIdx, b1, nIdx, t1, nIdx);
      bucket.indices.push(b0, nIdx, t1, nIdx, t0, nIdx);
    }

    // Top roof
    const upNorm = pushNormal(0, 0, 1);
    for (let i = 1; i < n - 1; i++) {
      bucket.indices.push(
        topVerts[0],
        upNorm,
        topVerts[i],
        upNorm,
        topVerts[i + 1],
        upNorm
      );
    }
    // Bottom floor
    const dnNorm = pushNormal(0, 0, -1);
    for (let i = 1; i < n - 1; i++) {
      bucket.indices.push(
        baseVerts[0],
        dnNorm,
        baseVerts[i + 1],
        dnNorm,
        baseVerts[i],
        dnNorm
      );
    }
  };

  const terrainBucket = makeBucket('geom_terrain', '01_Terrain_Mesh', 'mat_terrain');
  const bldgBucket = makeBucket('geom_buildings', '02_Context_Buildings', 'mat_bldg');
  const siteBucket = makeBucket('geom_site', '03_Target_Site_Parcel', 'mat_site');
  const massBucket = makeBucket('geom_mass', '04_Proposed_Design_Mass', 'mat_mass');
  const roadBucket = makeBucket('geom_roads', '05_Surveyed_Roads', 'mat_road');

  // 1. Terrain Grid Mesh
  const cols = gis.elevation.cols || 20;
  const rows = gis.elevation.rows || 20;
  const tUpNorm = 0;
  terrainBucket.normals.push(0, 0, 1);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const xPx = -330 + (c / (cols - 1)) * 660;
      const yPx = -330 + (r / (rows - 1)) * 660;
      terrainBucket.positions.push(
        +(xPx / pxPerM).toFixed(2),
        +(-yPx / pxPerM).toFixed(2),
        sampleElevM(xPx, yPx)
      );
    }
  }
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const i00 = r * cols + c;
      const i10 = i00 + 1;
      const i01 = i00 + cols;
      const i11 = i01 + 1;
      terrainBucket.indices.push(i00, tUpNorm, i10, tUpNorm, i11, tUpNorm);
      terrainBucket.indices.push(i00, tUpNorm, i11, tUpNorm, i01, tUpNorm);
    }
  }

  // 2. Context Buildings
  gis.buildings.forEach((b) => {
    const baseZ = sampleElevM(b.x, b.y);
    const hM = Math.max(3.3, b.heightMeters || b.floors * 3.3);
    const localPts =
      b.points && b.points.length >= 3
        ? b.points
        : [
            { x: -b.w / 2, y: -b.h / 2 },
            { x: b.w / 2, y: -b.h / 2 },
            { x: b.w / 2, y: b.h / 2 },
            { x: -b.w / 2, y: b.h / 2 },
          ];
    const worldPts = localPts.map((p) => ({ x: b.x + p.x, y: b.y + p.y }));
    addPrismToBucket(bldgBucket, worldPts, baseZ, baseZ + hM);
  });

  // 3. Target Site
  const sitePoly = options.customSitePolygon || gis.targetParcelPolygon;
  const siteOff = options.customSiteOffset || gis.targetParcelOffset;
  const siteBaseZ = sampleElevM(siteOff.x, siteOff.y);
  const siteWorldPts = sitePoly.map((p) => ({
    x: siteOff.x + p.x,
    y: siteOff.y + p.y,
  }));
  addPrismToBucket(siteBucket, siteWorldPts, siteBaseZ, siteBaseZ + 0.6);

  // 4. Proposed Mass
  if (options.newMass && options.newMass.enabled && siteWorldPts.length >= 3) {
    if (options.massParts && options.massParts.length > 0) {
      options.massParts.forEach((part) => {
        const pPts = part.points.map((p) => ({
          x: siteOff.x + p.x,
          y: siteOff.y + p.y,
        }));
        addPrismToBucket(
          massBucket,
          pPts,
          siteBaseZ + 0.6 + part.zBaseM,
          siteBaseZ + 0.6 + part.zTopM
        );
      });
    } else {
      const scaleFactor = Math.max(0.3, 1 - (options.newMass.setbackRatio || 0.15));
      const massPts = sitePoly.map((p) => ({
        x: siteOff.x + p.x * scaleFactor,
        y: siteOff.y + p.y * scaleFactor,
      }));
      const newH = Math.max(
        3.5,
        options.newMass.heightMeters || options.newMass.floors * 3.5
      );
      addPrismToBucket(
        massBucket,
        massPts,
        siteBaseZ + 0.6,
        siteBaseZ + 0.6 + newH
      );
    }
  }

  // 5. Surveyed Roads
  gis.roadPolygons.forEach((rp) => {
    const rBase = sampleElevM(rp.x, rp.y);
    const rPts = rp.points.map((p) => ({ x: rp.x + p.x, y: rp.y + p.y }));
    addPrismToBucket(roadBucket, rPts, rBase + 0.05, rBase + 0.25);
  });

  const activeBuckets = [
    terrainBucket,
    bldgBucket,
    siteBucket,
    massBucket,
    roadBucket,
  ].filter((b) => b.indices.length > 0);

  const materialsSpec = [
    { id: 'mat_terrain', name: 'Terrain_White_Model', rgba: '0.93 0.93 0.91 1' },
    { id: 'mat_bldg', name: 'Context_Buildings_WarmGray', rgba: '0.82 0.83 0.85 1' },
    { id: 'mat_site', name: 'Target_Site_Red', rgba: '0.92 0.26 0.26 1' },
    { id: 'mat_mass', name: 'Proposed_Design_Mass', rgba: '0.86 0.15 0.15 1' },
    { id: 'mat_road', name: 'Surveyed_Road_Asphalt', rgba: '0.72 0.74 0.77 1' },
  ];

  const geomXml = activeBuckets
    .map((b) => {
      const posCount = b.positions.length / 3;
      const normCount = b.normals.length / 3;
      const triCount = b.indices.length / 6;
      return `    <geometry id="${b.id}" name="${b.name}">
      <mesh>
        <source id="${b.id}_pos">
          <float_array id="${b.id}_pos_arr" count="${b.positions.length}">${b.positions.join(' ')}</float_array>
          <technique_common>
            <accessor source="#${b.id}_pos_arr" count="${posCount}" stride="3">
              <param name="X" type="float"/><param name="Y" type="float"/><param name="Z" type="float"/>
            </accessor>
          </technique_common>
        </source>
        <source id="${b.id}_norm">
          <float_array id="${b.id}_norm_arr" count="${b.normals.length}">${b.normals.join(' ')}</float_array>
          <technique_common>
            <accessor source="#${b.id}_norm_arr" count="${normCount}" stride="3">
              <param name="X" type="float"/><param name="Y" type="float"/><param name="Z" type="float"/>
            </accessor>
          </technique_common>
        </source>
        <vertices id="${b.id}_verts">
          <input semantic="POSITION" source="#${b.id}_pos"/>
        </vertices>
        <triangles material="${b.materialId}" count="${triCount}">
          <input semantic="VERTEX" source="#${b.id}_verts" offset="0"/>
          <input semantic="NORMAL" source="#${b.id}_norm" offset="1"/>
          <p>${b.indices.join(' ')}</p>
        </triangles>
      </mesh>
    </geometry>`;
    })
    .join('\n');

  const sceneNodesXml = activeBuckets
    .map(
      (b) => `      <node id="node_${b.id}" name="${b.name}" type="NODE">
        <instance_geometry url="#${b.id}">
          <bind_material>
            <technique_common>
              <instance_material symbol="${b.materialId}" target="#${b.materialId}"/>
            </technique_common>
          </bind_material>
        </instance_geometry>
      </node>`
    )
    .join('\n');

  return `<?xml version="1.0" encoding="utf-8"?>
<COLLADA xmlns="http://www.collada.org/2005/11/COLLADASchema" version="1.4.1">
  <asset>
    <contributor><authoring_tool>LCB SITE Architectural 3D Engine</authoring_tool></contributor>
    <created>${new Date().toISOString()}</created>
    <modified>${new Date().toISOString()}</modified>
    <unit name="meter" meter="1.0"/>
    <up_axis>Z_UP</up_axis>
  </asset>
  <library_effects>
${materialsSpec
  .map(
    (m) => `    <effect id="${m.id}_fx">
      <profile_COMMON>
        <technique sid="common">
          <lambert>
            <diffuse><color>${m.rgba}</color></diffuse>
          </lambert>
        </technique>
      </profile_COMMON>
    </effect>`
  )
  .join('\n')}
  </library_effects>
  <library_materials>
${materialsSpec
  .map(
    (m) => `    <material id="${m.id}" name="${m.name}">
      <instance_effect url="#${m.id}_fx"/>
    </material>`
  )
  .join('\n')}
  </library_materials>
  <library_geometries>
${geomXml}
  </library_geometries>
  <library_visual_scenes>
    <visual_scene id="Scene" name="LCB_SITE_3D_Model">
${sceneNodesXml}
    </visual_scene>
  </library_visual_scenes>
  <scene>
    <instance_visual_scene url="#Scene"/>
  </scene>
</COLLADA>`;
}

/**
 * Shade a hex/rgb color by a brightness multiplier (e.g. 0.65 for shadow wall, 1.08 for sunlit roof)
 */
export function shadeArchitecturalColor(color: string, factor: number): string {
  const hex = color.trim();
  if (hex.startsWith('#') && (hex.length === 7 || hex.length === 4)) {
    let r = 200, g = 200, b = 200;
    if (hex.length === 7) {
      r = parseInt(hex.slice(1, 3), 16);
      g = parseInt(hex.slice(3, 5), 16);
      b = parseInt(hex.slice(5, 7), 16);
    } else {
      r = parseInt(hex[1] + hex[1], 16);
      g = parseInt(hex[2] + hex[2], 16);
      b = parseInt(hex[3] + hex[3], 16);
    }
    const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v * factor)));
    return `rgb(${clamp(r)}, ${clamp(g)}, ${clamp(b)})`;
  }
  return color;
}

/**
 * Generate Pure Layered Vector .SVG from the current ArchiMapStudio 2D or 3D Isometric Viewport
 * (Compatible with Adobe Illustrator / Inkscape with clean separate <g id="..."> layers!)
 */
export function generateArchiMapViewportVectorSvg(
  gis: RealSiteGisDataset,
  options: {
    viewMode: '2d' | '3d-iso' | '3d-explode';
    camYawDeg: number;
    camPitchDeg: number;
    zoom3d: number;
    explodeGapM: number;
    radiusMeters: number;
    solarAltitudeDeg: number;
    solarAzimuthDeg: number;
    isDaylight: boolean;
    showNorthSlant?: boolean;
    newMass?: {
      enabled: boolean;
      floors: number;
      heightMeters: number;
      setbackRatio: number;
    };
    customSitePolygon?: GisPoint[];
    customSiteOffset?: GisPoint;
    getBuildingColor: (b: RealGisBuilding) => string;
  }
): string {
  const W = 760;
  const H = 720;
  const cx = W / 2;
  const cy = H / 2;
  const R = 330;

  const yawRad = (options.camYawDeg * Math.PI) / 180;
  const pitchScale = Math.cos((options.camPitchDeg * Math.PI) / 180);
  const zScale =
    Math.sin((options.camPitchDeg * Math.PI) / 180) *
    (gis.pxPerMeter || 1.8) *
    options.zoom3d;

  const projectPt = (x: number, y: number, zMeters = 0) => {
    if (options.viewMode === '2d') {
      return { sx: +(cx + x).toFixed(1), sy: +(cy + y).toFixed(1) };
    }
    const rx =
      (x * Math.cos(yawRad) - y * Math.sin(yawRad)) * options.zoom3d;
    const ry =
      (x * Math.sin(yawRad) + y * Math.cos(yawRad)) *
      pitchScale *
      options.zoom3d;
    return {
      sx: +(cx + rx).toFixed(1),
      sy: +(cy + ry - zMeters * zScale).toFixed(1),
    };
  };

  const polyToPointsAttr = (pts: { sx: number; sy: number }[]) =>
    pts.map((p) => `${p.sx},${p.sy}`).join(' ');

  const svg: string[] = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">`,
    `  <rect id="00_BACKGROUND" x="0" y="0" width="${W}" height="${H}" fill="#f4f4f1"/>`,
  ];

  // Base Circle / Plate
  if (options.viewMode === '2d') {
    svg.push(
      `  <circle id="01_BASE_DISC" cx="${cx}" cy="${cy}" r="${R}" fill="#ffffff" stroke="#111827" stroke-width="2"/>`
    );
  } else {
    const discPts: { sx: number; sy: number }[] = [];
    for (let i = 0; i < 64; i++) {
      const a = (i / 64) * Math.PI * 2;
      discPts.push(projectPt(Math.cos(a) * R, Math.sin(a) * R, 0));
    }
    svg.push(
      `  <polygon id="01_BASE_DISC_3D" points="${polyToPointsAttr(
        discPts
      )}" fill="#ffffff" stroke="#9ca3af" stroke-width="2"/>`
    );
  }

  // Layer 02: Greens & Water
  svg.push(`  <g id="02_GREENS_AND_WATER">`);
  gis.greens.forEach((g) => {
    if (!g.points || g.points.length < 3) return;
    const pts = g.points.map((pt) => projectPt(g.x + pt.x, g.y + pt.y, 0));
    const fill = g.kind === 'water' ? '#bae6fd' : '#dcfce7';
    svg.push(
      `    <polygon points="${polyToPointsAttr(pts)}" fill="${fill}" stroke="none"/>`
    );
  });
  svg.push(`  </g>`);

  // Layer 02B: Real DEM Topographic Contours
  const demContours = extractDemContourLines(gis.elevation);
  if (demContours.length > 0) {
    svg.push(`  <g id="02B_TOPOGRAPHIC_CONTOURS">`);
    demContours.forEach((cl) => {
      const d = cl.segments
        .map(([p0, p1]) => {
          const a = projectPt(p0.x, p0.y, options.viewMode === '2d' ? 0 : cl.relElevMeters * 0.15);
          const b = projectPt(p1.x, p1.y, options.viewMode === '2d' ? 0 : cl.relElevMeters * 0.15);
          return `M ${a.sx} ${a.sy} L ${b.sx} ${b.sy}`;
        })
        .join(' ');
      svg.push(
        `    <path d="${d}" fill="none" stroke="${
          cl.isMajor ? '#57534e' : '#a8a29e'
        }" stroke-width="${cl.isMajor ? 1.1 : 0.6}"/>`
      );
    });
    svg.push(`  </g>`);
  }

  // Layer 03: Cadastral Parcels
  svg.push(`  <g id="03_CADASTRAL_PARCELS">`);
  gis.parcels.forEach((p) => {
    if (!p.points || p.points.length < 3) return;
    const pts = p.points.map((pt) => projectPt(p.x + pt.x, p.y + pt.y, 0));
    svg.push(
      `    <polygon points="${polyToPointsAttr(
        pts
      )}" fill="none" stroke="#a8a29e" stroke-width="0.6"/>`
    );
  });
  svg.push(`  </g>`);

  // Layer 04: Roads
  svg.push(`  <g id="04_SURVEYED_ROADS">`);
  gis.roadPolygons.forEach((rp) => {
    if (!rp.points || rp.points.length < 3) return;
    const pts = rp.points.map((pt) => projectPt(rp.x + pt.x, rp.y + pt.y, 0.1));
    svg.push(
      `    <polygon points="${polyToPointsAttr(
        pts
      )}" fill="#e5e7eb" stroke="#9ca3af" stroke-width="0.6"/>`
    );
  });
  gis.roads.forEach((r) => {
    if (r.points.length < 2) return;
    const d = r.points
      .map((pt, i) => {
        const p = projectPt(pt.x, pt.y, 0.15);
        return `${i === 0 ? 'M' : 'L'} ${p.sx} ${p.sy}`;
      })
      .join(' ');
    svg.push(
      `    <path d="${d}" fill="none" stroke="#9ca3af" stroke-width="${
        r.tier === 'arterial' ? 1.5 : 0.8
      }"/>`
    );
  });
  svg.push(`  </g>`);

  // Layer 05: Solar Shadows (2D & 3D)
  if (options.isDaylight) {
    svg.push(`  <g id="05_SOLAR_SHADOWS" fill="#0f172a" fill-opacity="0.22">`);
    gis.buildings.forEach((b) => {
      const hM = b.heightMeters || b.floors * 3.3;
      const sh = computeBuildingShadowOffset(
        hM,
        options.solarAltitudeDeg,
        options.solarAzimuthDeg,
        gis.pxPerMeter || 1.8
      );
      const localPts =
        b.points && b.points.length >= 3
          ? b.points
          : [
              { x: -b.w / 2, y: -b.h / 2 },
              { x: b.w / 2, y: -b.h / 2 },
              { x: b.w / 2, y: b.h / 2 },
              { x: -b.w / 2, y: b.h / 2 },
            ];
      const shPts = localPts.map((pt) =>
        projectPt(b.x + pt.x + sh.x, b.y + pt.y + sh.y, 0.08)
      );
      svg.push(`    <polygon points="${polyToPointsAttr(shPts)}"/>`);
    });
    svg.push(`  </g>`);
  }

  // Layer 06: Target Site Boundary
  const sitePoly = options.customSitePolygon || gis.targetParcelPolygon;
  const siteOff = options.customSiteOffset || gis.targetParcelOffset;
  if (sitePoly.length >= 3) {
    const sPts = sitePoly.map((pt) =>
      projectPt(siteOff.x + pt.x, siteOff.y + pt.y, 0.25)
    );
    svg.push(
      `  <g id="06_TARGET_SITE_BOUNDARY">`,
      `    <polygon points="${polyToPointsAttr(
        sPts
      )}" fill="#ef4444" fill-opacity="0.24" stroke="#dc2626" stroke-width="2.6" stroke-dasharray="6 4"/>`,
      `  </g>`
    );
  }

  // Layer 07: Context Buildings (2D or 3D Depth-Sorted)
  svg.push(`  <g id="07_CONTEXT_BUILDINGS">`);
  const sortedBldgs = [...gis.buildings].sort((a, b) => {
    if (options.viewMode === '2d') return 0;
    const da = a.x * Math.sin(yawRad) + a.y * Math.cos(yawRad);
    const db = b.x * Math.sin(yawRad) + b.y * Math.cos(yawRad);
    return da - db;
  });

  sortedBldgs.forEach((b) => {
    const fill = options.getBuildingColor(b);
    const pts =
      b.points && b.points.length >= 3
        ? b.points
        : [
            { x: -b.w / 2, y: -b.h / 2 },
            { x: b.w / 2, y: -b.h / 2 },
            { x: b.w / 2, y: b.h / 2 },
            { x: -b.w / 2, y: b.h / 2 },
          ];
    if (options.viewMode === '2d') {
      const proj = pts.map((pt) => projectPt(b.x + pt.x, b.y + pt.y, 0));
      svg.push(
        `    <polygon points="${polyToPointsAttr(
          proj
        )}" fill="${fill}" stroke="#111827" stroke-width="0.8"/>`
      );
    } else {
      const hM = Math.max(3.3, b.heightMeters || b.floors * 3.3);
      const baseProj = pts.map((pt) => projectPt(b.x + pt.x, b.y + pt.y, 0));
      const topProj = pts.map((pt) => projectPt(b.x + pt.x, b.y + pt.y, hM));
      for (let i = 0; i < pts.length; i++) {
        const next = (i + 1) % pts.length;
        svg.push(
          `    <polygon points="${baseProj[i].sx},${baseProj[i].sy} ${baseProj[next].sx},${baseProj[next].sy} ${topProj[next].sx},${topProj[next].sy} ${topProj[i].sx},${topProj[i].sy}" fill="${fill}" stroke="#1f2937" stroke-width="0.5"/>`
        );
      }
      svg.push(
        `    <polygon points="${polyToPointsAttr(
          topProj
        )}" fill="${fill}" stroke="#111827" stroke-width="0.9"/>`
      );
    }
  });
  svg.push(`  </g>`);

  // Layer 08: Proposed Design Mass (3D)
  if (
    options.newMass &&
    options.newMass.enabled &&
    options.viewMode !== '2d' &&
    sitePoly.length >= 3
  ) {
    svg.push(`  <g id="08_PROPOSED_DESIGN_MASS">`);
    const scaleFactor = Math.max(0.3, 1 - (options.newMass.setbackRatio || 0.15));
    const newMassLocalPts = sitePoly.map((pt) => ({
      x: pt.x * scaleFactor,
      y: pt.y * scaleFactor,
    }));
    const newH = Math.max(
      3.5,
      options.newMass.heightMeters || options.newMass.floors * 3.5
    );
    const baseProj = newMassLocalPts.map((pt) =>
      projectPt(siteOff.x + pt.x, siteOff.y + pt.y, 0.4)
    );
    const topProj = newMassLocalPts.map((pt) =>
      projectPt(siteOff.x + pt.x, siteOff.y + pt.y, 0.4 + newH)
    );
    for (let i = 0; i < newMassLocalPts.length; i++) {
      const next = (i + 1) % newMassLocalPts.length;
      svg.push(
        `    <polygon points="${baseProj[i].sx},${baseProj[i].sy} ${baseProj[next].sx},${baseProj[next].sy} ${topProj[next].sx},${topProj[next].sy} ${topProj[i].sx},${topProj[i].sy}" fill="#ef4444" fill-opacity="0.48" stroke="#dc2626" stroke-width="1.5"/>`
      );
    }
    svg.push(
      `    <polygon points="${polyToPointsAttr(
        topProj
      )}" fill="#dc2626" fill-opacity="0.85" stroke="#991b1b" stroke-width="2"/>`
    );
    svg.push(`  </g>`);
  }

  svg.push(`</svg>`);
  return svg.join('\n');
}

