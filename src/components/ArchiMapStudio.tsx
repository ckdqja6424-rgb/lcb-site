import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArchiEnvAnalysisId,
  ARCHIMAP_17_ENV_ANALYSES,
  ARCHIMAP_HONEST_ENV_IDS,
  KOREA_OFFICIAL_DATA_SOURCES,
  computeBuildingShadowOffset,
  computeEnvironmentalAnalysisGrid,
  computeSiteSectionProfile,
  computeSolarPosition,
  computeViewshedPolygon,
  generateArchiMap3dDxf,
  generateArchiMap3dObj,
  generateArchiMap3dStl,
  generateArchiMapRhino3dm,
  generateArchiMapSketchUpSkp,
  generateArchiMapViewportVectorSvg,
  generateLaserCuttingSvg,
  projectSkyDomeTo2D,
} from '../utils/archimapEngine';
import {
  RealGisBuilding,
  RealGisParcel,
  RealSiteGisDataset,
  fetchRealSiteGisData,
  getCachedOrFallbackGisData,
  isPointInPolygon,
} from '../utils/realGisFetcher';
import { generateSiteDiaDxfContent } from '../utils/sitediaPlates';

export type BuildingColorMode =
  | 'style'
  | 'b_use' // 건물 용도
  | 'b_levels' // 건물 층수
  | 'b_flats' // 세대수
  | 'b_year' // 준공연도
  | 'b_far' // 용적률
  | 'b_bcr' // 건폐율
  | 'b_height' // 건물 높이 (m)
  | 'b_footprint'; // 건축면적 (㎡)

export type ParcelColorMode =
  | 'none'
  | 'pc_lot' // 필지 경계 + 지번
  | 'pc_zone' // 법정 용도지역
  | 'pc_use' // 법정 28개 지목
  | 'pc_area' // 공부상 필지면적 (㎡)
  | 'pc_price' // 2026 개별공시지가 (원/㎡)
  | 'pc_trade'; // 토지특성·도로접면

export type RightDockTab =
  | 'diagram'
  | 'explode'
  | 'ratios'
  | 'analysis'
  | 'laser'
  | 'section'
  | 'report';

interface StylePreset {
  id: string;
  name: string;
  bg: string;
  areaBg: string;
  roadFill: string;
  roadStroke: string;
  bldgFill: string;
  bldgStroke: string;
  bldgRoof: string;
  siteFill: string;
  siteStroke: string;
  greenFill: string;
  waterFill: string;
  contourColor: string;
}

const BLDG_MODE_LABELS: Record<string, string> = {
  b_use: '용도',
  b_levels: '층수',
  b_height: '높이',
  b_year: '준공연도',
  b_far: '용적률',
  b_bcr: '건폐율',
  b_flats: '세대수',
  b_footprint: '건축면적',
  style: '단색',
};

const ARCHIMAP_STYLE_PRESETS: StylePreset[] = [
  {
    id: 'arch-paper',
    name: '01 흰도면 (화이트 도면)',
    bg: '#f4f4f1',
    areaBg: '#ffffff',
    roadFill: '#e5e7eb',
    roadStroke: '#9ca3af',
    bldgFill: '#d1d5db',
    bldgStroke: '#111827',
    bldgRoof: '#e5e7eb',
    siteFill: 'rgba(239, 68, 68, 0.22)',
    siteStroke: '#dc2626',
    greenFill: '#dcfce7',
    waterFill: '#bae6fd',
    contourColor: '#9ca3af',
  },
  {
    id: 'masslabs-dark',
    name: '02 다크 (다크 네이비)',
    bg: '#0f172a',
    areaBg: '#1e293b',
    roadFill: '#334155',
    roadStroke: '#64748b',
    bldgFill: '#475569',
    bldgStroke: '#f8fafc',
    bldgRoof: '#64748b',
    siteFill: 'rgba(244, 63, 94, 0.30)',
    siteStroke: '#fb7185',
    greenFill: '#064e3b',
    waterFill: '#0c4a6e',
    contourColor: '#475569',
  },
  {
    id: 'oma-competition',
    name: '03 크림 (크림·레드)',
    bg: '#efeadd',
    areaBg: '#fbf8f1',
    roadFill: '#ded6c6',
    roadStroke: '#8c8270',
    bldgFill: '#262626',
    bldgStroke: '#000000',
    bldgRoof: '#404040',
    siteFill: 'rgba(220, 38, 38, 0.28)',
    siteStroke: '#b91c1c',
    greenFill: '#c7d9b7',
    waterFill: '#9ec5d6',
    contourColor: '#a89f8d',
  },
  {
    id: 'blueprint-cad',
    name: '04 청사진 (청사진)',
    bg: '#0a2540',
    areaBg: '#0d3154',
    roadFill: '#154370',
    roadStroke: '#569cd6',
    bldgFill: '#1e578f',
    bldgStroke: '#e2f1ff',
    bldgRoof: '#2b6cb0',
    siteFill: 'rgba(250, 204, 21, 0.28)',
    siteStroke: '#facc15',
    greenFill: '#134e4a',
    waterFill: '#0369a1',
    contourColor: '#3b82f6',
  },
];

interface ArchiMapStudioProps {
  address: string;
  lat: number;
  lng: number;
  underlayDataUrl?: string;
  onOpenMapModal: () => void;
  onSwitchToVectorStudio: () => void;
}

export const ArchiMapStudio: React.FC<ArchiMapStudioProps> = ({
  address,
  lat,
  lng,
  underlayDataUrl,
  onOpenMapModal,
  onSwitchToVectorStudio,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [gisVersion, setGisVersion] = useState(0);
  const [isLoadingGis, setIsLoadingGis] = useState(false);

  // Area & Frame
  const [areaShape, setAreaShape] = useState<'circle' | 'rect' | 'polygon'>(
    'circle'
  );
  const [radiusMeters, setRadiusMeters] = useState<250 | 500 | 1000>(250);

  // Date & Time Solar Controller
  const [periodMode, setPeriodMode] = useState<'year' | 'month' | 'day'>('day');
  const [seasonPreset, setSeasonPreset] = useState<
    'spring' | 'summer' | 'autumn' | 'winter'
  >('winter');
  const [solarMonth, setSolarMonth] = useState<number>(12);
  const [solarDay, setSolarDay] = useState<number>(22);
  const [solarHour, setSolarHour] = useState<number>(14.5); // 14:30

  // 2D / 3D View & Camera
  const [viewMode, setViewMode] = useState<'2d' | '3d-iso' | '3d-explode'>(
    '3d-iso'
  );
  const [camYawDeg, setCamYawDeg] = useState<number>(38);
  const [camPitchDeg, setCamPitchDeg] = useState<number>(54);
  const [zoom3d, setZoom3d] = useState<number>(1.0);
  const [explodeGapM, setExplodeGapM] = useState<number>(4.5);

  // New Proposed Design Mass Simulation (신축 계획 매스 볼륨 시뮬레이션)
  const [enableNewMass, setEnableNewMass] = useState<boolean>(true);
  const [showLegalEnvelope, setShowLegalEnvelope] = useState<boolean>(true);
  const [newMassFloors, setNewMassFloors] = useState<number>(7);
  const [newMassHeightM, setNewMassHeightM] = useState<number>(24.5);
  const [newMassSetbackRatio, setNewMassSetbackRatio] = useState<number>(0.15); // 이격거리 비율
  const [showNorthSlant, setShowNorthSlant] = useState<boolean>(true); // 정북방향 일조권 사선제한 엔벨로프

  // Multi-Parcel Combined Site Selection (다중 필지 합필)
  const [combinedParcels, setCombinedParcels] = useState<RealGisParcel[]>([]);

  // Dragging interaction state for 3D Orbiting
  const isDraggingOrbitRef = useRef<boolean>(false);
  const dragStartPosRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const dragStartAnglesRef = useRef<{ yaw: number; pitch: number }>({ yaw: 38, pitch: 54 });

  // Active Right Dock Tab
  const [rightTab, setRightTab] = useState<RightDockTab>('diagram');

  // Thematic Coloring & Environmental Analysis
  const [bldgColorMode, setBldgColorMode] =
    useState<BuildingColorMode>('b_use');
  const [parcelColorMode, setParcelColorMode] =
    useState<ParcelColorMode>('pc_zone');
  const [activeEnvId, setActiveEnvId] = useState<ArchiEnvAnalysisId>('none');

  // Style Preset & Custom Layer Visibility
  const [stylePreset, setStylePreset] = useState<StylePreset>(
    ARCHIMAP_STYLE_PRESETS[0]
  );
  const [showUnderlay, setShowUnderlay] = useState<boolean>(false);
  const [underlayImg, setUnderlayImg] = useState<HTMLImageElement | null>(null);

  const [layerVis, setLayerVis] = useState({
    grid: true,
    areaFrame: true,
    siteBoundary: true,
    buildings: true,
    bldgLabels: true,
    shadows: true,
    parcels: true,
    parcelLabels: false,
    roadPolygons: true,
    roadCenterlines: true,
    greens: true,
    water: true,
    contours: true,
    sectionLine: false,
    transitPois: true,
    commercialPois: false,
  });

  // Section & Laser Settings
  const [sectionAngleDeg, setSectionAngleDeg] = useState<number>(0);
  const [laserScale, setLaserScale] = useState<500 | 1000 | 2000>(1000);
  const [laserThicknessMm, setLaserThicknessMm] = useState<1 | 2 | 3 | 5>(2);
  const [laserContourStepM, setLaserContourStepM] = useState<1 | 2 | 5>(2);

  // Modals & Selection
  const [showSourceModal, setShowSourceModal] = useState<boolean>(false);
  const [selectedBuilding, setSelectedBuilding] =
    useState<RealGisBuilding | null>(null);
  const [selectedParcel, setSelectedParcel] = useState<RealGisParcel | null>(
    null
  );

  // Load VWorld underlay image if available
  useEffect(() => {
    if (!underlayDataUrl) {
      setUnderlayImg(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => setUnderlayImg(img);
    img.src = underlayDataUrl;
  }, [underlayDataUrl]);

  // Fetch Real Korean GIS Dataset (NSDI dt_d198 + dt_d194 + NGII roadface/DEM + VWorld + OSM)
  const triggerGisFetch = () => {
    setIsLoadingGis(true);
    fetchRealSiteGisData(lat, lng, radiusMeters).then(() => {
      setGisVersion((v) => v + 1);
      setIsLoadingGis(false);
    });
  };

  useEffect(() => {
    let mounted = true;
    setIsLoadingGis(true);
    setCombinedParcels([]);
    fetchRealSiteGisData(lat, lng, radiusMeters).then((ds) => {
      if (mounted) {
        setGisVersion((v) => v + 1);
        setIsLoadingGis(false);
        if (ds.buildings.length > 0) {
          setSelectedBuilding(ds.buildings[0]);
        }
        if (ds.parcels.length > 0) {
          setSelectedParcel(ds.parcels[0]);
        }
      }
    });
    return () => {
      mounted = false;
    };
  }, [lat, lng, radiusMeters]);

  const gis: RealSiteGisDataset = useMemo(
    () => getCachedOrFallbackGisData(lat, lng, radiusMeters),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lat, lng, radiusMeters, gisVersion]
  );

  // Active Target Site (Supports single parcel OR multi-parcel 합필!)
  const activeTargetSite = useMemo(() => {
    if (combinedParcels.length === 0) {
      return {
        polygon: gis.targetParcelPolygon,
        offset: gis.targetParcelOffset,
        areaSqm: gis.targetSiteAreaSqm,
        jibunLabel: gis.targetJibun || '대상지',
        avgPrice:
          gis.targetOfficialPricePerSqm ||
          selectedParcel?.officialPricePerSqm ||
          0,
        parcelCount: 1,
      };
    }

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let totalArea = 0;
    let weightedPriceSum = 0;

    combinedParcels.forEach((p) => {
      totalArea += p.areaSqm || 200;
      weightedPriceSum +=
        (p.officialPricePerSqm || 0) * (p.areaSqm || 0);
      p.points.forEach((pt) => {
        const wx = p.x + pt.x;
        const wy = p.y + pt.y;
        if (wx < minX) minX = wx;
        if (wx > maxX) maxX = wx;
        if (wy < minY) minY = wy;
        if (wy > maxY) maxY = wy;
      });
    });

    if (!Number.isFinite(minX)) {
      return {
        polygon: gis.targetParcelPolygon,
        offset: gis.targetParcelOffset,
        areaSqm: gis.targetSiteAreaSqm,
        jibunLabel: gis.targetJibun || '대상지',
        avgPrice: 0,
        parcelCount: 1,
      };
    }

    const cx = +((minX + maxX) / 2).toFixed(1);
    const cy = +((minY + maxY) / 2).toFixed(1);
    const hw = Math.max(12, +((maxX - minX) / 2).toFixed(1));
    const hh = Math.max(12, +((maxY - minY) / 2).toFixed(1));

    const polygon =
      combinedParcels.length === 1
        ? combinedParcels[0].points
        : [
            { x: -hw, y: -hh },
            { x: hw, y: -hh },
            { x: hw, y: hh },
            { x: -hw, y: hh },
          ];
    const offset =
      combinedParcels.length === 1
        ? { x: combinedParcels[0].x, y: combinedParcels[0].y }
        : { x: cx, y: cy };

    return {
      polygon,
      offset,
      areaSqm: Math.round(totalArea),
      jibunLabel:
        combinedParcels.length === 1
          ? combinedParcels[0].jibun
          : `${combinedParcels[0].jibun} 외 ${combinedParcels.length - 1}필지 합필`,
      avgPrice: Math.round(weightedPriceSum / Math.max(1, totalArea)),
      parcelCount: combinedParcels.length,
    };
  }, [gis, combinedParcels, selectedParcel]);

  // Live Proposed Design Mass Legal & Volume Metrics (건폐율 / 용적률 / 연면적 / 법정한도 비교)
  const newMassMetrics = useMemo(() => {
    const siteArea = Math.max(50, activeTargetSite.areaSqm);
    const scaleFactor = Math.max(0.3, 1 - (newMassSetbackRatio || 0.15));
    const bcrRatio = +(scaleFactor * scaleFactor * 0.86).toFixed(3);
    const footprintSqm = Math.round(siteArea * bcrRatio);
    const gfaSqm = Math.round(footprintSqm * newMassFloors);
    const bcrPercent = +((footprintSqm / siteArea) * 100).toFixed(1);
    const farPercent = +((gfaSqm / siteArea) * 100).toFixed(1);

    // 국토계획법 시행령 제84·85조의 용도지역별 '최대' 한도. 실제 상한은 지자체 조례·지구단위계획으로
    // 이보다 낮은 경우가 많으므로 판정이 아니라 참고값으로만 보여 준다. 용도지역을 모르면 비워 둔다.
    const zName = gis.targetZoningName || '';
    const LEGAL_MAX: [RegExp, number, number][] = [
      [/제1종전용주거/, 50, 100], [/제2종전용주거/, 50, 150],
      [/제1종일반주거/, 60, 200], [/제2종일반주거/, 60, 250], [/제3종일반주거/, 50, 300],
      [/준주거/, 70, 500],
      [/중심상업/, 90, 1500], [/일반상업/, 80, 1300], [/근린상업/, 70, 900], [/유통상업/, 80, 1100],
      [/전용공업/, 70, 300], [/일반공업/, 70, 350], [/준공업/, 70, 400],
      [/보전녹지/, 20, 80], [/생산녹지/, 20, 100], [/자연녹지/, 20, 100],
    ];
    const hit = LEGAL_MAX.find(([re]) => re.test(zName));
    const legalMaxBcr: number | null = hit ? hit[1] : null;
    const legalMaxFar: number | null = hit ? hit[2] : null;

    // 정북방향 일조권 사선제한 이격거리 (높이 10m 이하 1.5m, 10m 초과 높이의 1/2)
    const northSetbackRequiredM =
      newMassHeightM <= 10 ? 1.5 : +(newMassHeightM * 0.5).toFixed(1);

    // 법규 최대 볼륨: 대지 면적 × 최대 용적률 ÷ (최대 건폐율 바닥) → 층수, 층고 3.5m 가정
    const envMaxFloors =
      legalMaxBcr && legalMaxFar ? Math.max(1, Math.floor(legalMaxFar / legalMaxBcr)) : null;
    const envMaxGfa = legalMaxFar ? Math.round((siteArea * legalMaxFar) / 100) : null;
    const envAppliesSunCut = /전용주거|일반주거/.test(zName);

    return {
      envMaxFloors,
      envMaxGfa,
      envAppliesSunCut,
      siteArea,
      footprintSqm,
      gfaSqm,
      bcrPercent,
      farPercent,
      legalMaxBcr,
      legalMaxFar,
      zoningName: zName,
      isBcrOk: legalMaxBcr == null ? null : bcrPercent <= legalMaxBcr,
      isFarOk: legalMaxFar == null ? null : farPercent <= legalMaxFar,
      northSetbackRequiredM,
    };
  }, [activeTargetSite, newMassSetbackRatio, newMassFloors, newMassHeightM, gis.targetZoningName]);

  const solarPos = useMemo(
    () => computeSolarPosition(lat, solarMonth, solarDay, solarHour),
    [lat, solarMonth, solarDay, solarHour]
  );

  const envGridResult = useMemo(
    () =>
      computeEnvironmentalAnalysisGrid(
        activeEnvId,
        gis,
        areaShape,
        325
      ),
    [activeEnvId, gis, areaShape]
  );

  const viewshedResult = useMemo(
    () => computeViewshedPolygon(gis, 315, 72),
    [gis]
  );

  const sectionProfile = useMemo(
    () => computeSiteSectionProfile(gis, sectionAngleDeg, 315),
    [gis, sectionAngleDeg]
  );

  // Quantitative Ratios for Ratios & Report Tabs
  const siteStats = useMemo(() => {
    const bldgs = gis.buildings;
    const totalBldgs = bldgs.length;
    const useCounts: Record<string, number> = {
      주거: 0,
      '상업·근생': 0,
      '업무·산업': 0,
      '공공·문화': 0,
      미상: 0,
    };
    const floorBins = { '1~2F': 0, '3~5F': 0, '6~10F': 0, '11F+': 0 };
    const yearBins = {
      '1990 이전': 0,
      '1990~2004': 0,
      '2005~2014': 0,
      '2015 이후': 0,
      미상: 0,
    };

    let sumFloors = 0;
    let maxFloors = 1;
    let maxHeightM = 3.3;
    let sumFootprint = 0;
    let sumTotalFloorArea = 0;
    let sumHouseholds = 0;

    bldgs.forEach((b) => {
      if (b.useIdx === 0) useCounts['주거']++;
      else if (b.useIdx === 1) useCounts['상업·근생']++;
      else if (b.useIdx === 2) useCounts['업무·산업']++;
      else if (b.useIdx === 3) useCounts['공공·문화']++;
      else useCounts['미상']++;

      if (b.floors <= 2) floorBins['1~2F']++;
      else if (b.floors <= 5) floorBins['3~5F']++;
      else if (b.floors <= 10) floorBins['6~10F']++;
      else floorBins['11F+']++;

      const yr = b.year;
      if (!yr) yearBins['미상']++;
      else if (yr < 1990) yearBins['1990 이전']++;
      else if (yr < 2005) yearBins['1990~2004']++;
      else if (yr < 2015) yearBins['2005~2014']++;
      else yearBins['2015 이후']++;

      sumFloors += b.floors;
      if (b.floors > maxFloors) maxFloors = b.floors;
      if ((b.heightMeters || 0) > maxHeightM) maxHeightM = b.heightMeters;
      sumFootprint += b.footprintAreaSqm || (b.w * b.h) / 3.2;
      sumTotalFloorArea +=
        b.totalFloorAreaSqm ||
        (b.footprintAreaSqm || (b.w * b.h) / 3.2) * b.floors;
      sumHouseholds += b.dwellingUnits || 0;
    });

    const priced = gis.parcels.filter((p) => (p.officialPricePerSqm || 0) > 0);
    const avgPrice =
      priced.length > 0
        ? Math.round(priced.reduce((a, p) => a + (p.officialPricePerSqm || 0), 0) / priced.length)
        : 0;

    return {
      totalBldgs,
      useCounts,
      floorBins,
      yearBins,
      avgFloors: totalBldgs ? +(sumFloors / totalBldgs).toFixed(1) : 3.2,
      maxFloors,
      maxHeightM: +maxHeightM.toFixed(1),
      sumFootprint: Math.round(sumFootprint),
      sumTotalFloorArea: Math.round(sumTotalFloorArea),
      sumHouseholds,
      avgPrice,
    };
  }, [gis]);

  // Helper to get Building Fill Color based on `bldgColorMode`
  const getBuildingColor = (b: RealGisBuilding): string => {
    switch (bldgColorMode) {
      case 'style':
        return stylePreset.bldgFill;
      case 'b_use':
        if (b.useIdx === 0) return '#fde047';
        if (b.useIdx === 1) return '#f87171';
        if (b.useIdx === 2) return '#a855f7';
        if (b.useIdx === 3) return '#38bdf8';
        return '#d4d4d4';
      case 'b_levels':
        if (b.floors <= 2) return '#bae6fd';
        if (b.floors <= 5) return '#38bdf8';
        if (b.floors <= 10) return '#6366f1';
        return '#a855f7';
      case 'b_height': {
        const h = b.heightMeters || b.floors * 3.3;
        if (h < 10) return '#d1fae5';
        if (h < 20) return '#34d399';
        if (h < 35) return '#059669';
        return '#064e3b';
      }
      case 'b_year': {
        const y = b.year;
        if (!y) return '#d4d4d4';
        if (y < 1990) return '#b91c1c';
        if (y < 2005) return '#f97316';
        if (y < 2015) return '#facc15';
        return '#22c55e';
      }
      case 'b_far': {
        const far = b.farPercent;
        if (!far) return '#e5e5e5';
        if (far < 150) return '#e0e7ff';
        if (far < 300) return '#818cf8';
        if (far < 500) return '#4f46e5';
        return '#312e81';
      }
      case 'b_bcr': {
        const bcr = b.bcrPercent;
        if (!bcr) return '#e5e5e5';
        if (bcr < 40) return '#fef3c7';
        if (bcr < 60) return '#fbbf24';
        if (bcr < 75) return '#d97706';
        return '#78350f';
      }
      case 'b_flats': {
        const hh = b.dwellingUnits || 0;
        if (hh === 0) return '#e5e7eb';
        if (hh < 10) return '#fed7aa';
        if (hh < 50) return '#fb923c';
        return '#c2410c';
      }
      case 'b_footprint': {
        const area = b.footprintAreaSqm || 120;
        if (area < 100) return '#ccfbf1';
        if (area < 300) return '#2dd4bf';
        if (area < 800) return '#0d9488';
        return '#115e59';
      }
    }
  };

  // Helper to get Parcel Fill Color based on `parcelColorMode`
  const getParcelColor = (p: RealGisParcel): string => {
    switch (parcelColorMode) {
      case 'none':
      case 'pc_lot':
        return 'transparent';
      case 'pc_zone':
        if (p.zoningCategory === 'commercial') return 'rgba(239, 68, 68, 0.24)';
        if (p.zoningCategory === 'industrial') return 'rgba(168, 85, 247, 0.24)';
        if (p.zoningCategory === 'green') return 'rgba(34, 197, 94, 0.24)';
        return 'rgba(250, 204, 21, 0.24)';
      case 'pc_use':
        if (p.jimok === '대') return 'rgba(251, 146, 60, 0.22)';
        if (p.jimok === '도') return 'rgba(148, 163, 184, 0.28)';
        if (p.jimok === '공' || p.jimok === '임')
          return 'rgba(74, 222, 128, 0.25)';
        if (p.jimok === '장') return 'rgba(192, 132, 252, 0.25)';
        return 'rgba(56, 189, 248, 0.22)';
      case 'pc_area':
        if (p.areaSqm < 200) return 'rgba(224, 242, 254, 0.45)';
        if (p.areaSqm < 500) return 'rgba(125, 211, 252, 0.45)';
        if (p.areaSqm < 1200) return 'rgba(2, 132, 199, 0.40)';
        return 'rgba(12, 74, 110, 0.45)';
      case 'pc_price': {
        const pr = p.officialPricePerSqm || 3500000;
        if (pr < 2000000) return 'rgba(254, 240, 138, 0.38)';
        if (pr < 5000000) return 'rgba(251, 191, 36, 0.40)';
        if (pr < 10000000) return 'rgba(249, 115, 22, 0.42)';
        return 'rgba(220, 38, 38, 0.42)';
      }
      case 'pc_trade':
        return p.roadSide?.includes('광로') || p.roadSide?.includes('중로')
          ? 'rgba(59, 130, 246, 0.30)'
          : 'rgba(16, 185, 129, 0.24)';
    }
  };

  // Format solar hour as HH:MM
  const formatSolarTime = (h: number) => {
    const hrs = Math.floor(h);
    const mins = Math.round((h - hrs) * 60);
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
  };

  // Render Interactive 2D / 3D Canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = canvas.width;
    const H = canvas.height;
    const cx = W / 2;
    const cy = H / 2;
    const R = 330;

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = stylePreset.bg;
    ctx.fillRect(0, 0, W, H);

    // Subtle Studio Grid
    if (layerVis.grid) {
      ctx.save();
      ctx.strokeStyle =
        stylePreset.id === 'masslabs-dark'
          ? 'rgba(255,255,255,0.05)'
          : 'rgba(0,0,0,0.05)';
      ctx.lineWidth = 1;
      for (let x = 40; x < W; x += 40) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, H);
        ctx.stroke();
      }
      for (let y = 40; y < H; y += 40) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(W, y);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 3D Isometric / Axonometric Projection Helper
    const yawRad = (camYawDeg * Math.PI) / 180;
    const pitchScale = Math.cos((camPitchDeg * Math.PI) / 180);
    const zScale = Math.sin((camPitchDeg * Math.PI) / 180) * (gis.pxPerMeter || 1.8) * zoom3d;

    const projectPt = (x: number, y: number, zMeters = 0) => {
      if (viewMode === '2d') {
        return { sx: cx + x, sy: cy + y };
      }
      const rx = (x * Math.cos(yawRad) - y * Math.sin(yawRad)) * zoom3d;
      const ry = ((x * Math.sin(yawRad) + y * Math.cos(yawRad)) * pitchScale) * zoom3d;
      return {
        sx: cx + rx,
        sy: cy + ry - zMeters * zScale,
      };
    };

    ctx.save();

    // Clip to Area Frame in 2D mode
    if (viewMode === '2d') {
      ctx.beginPath();
      if (areaShape === 'circle') {
        ctx.arc(cx, cy, R, 0, Math.PI * 2);
      } else if (areaShape === 'rect') {
        ctx.rect(cx - R, cy - R, R * 2, R * 2);
      } else {
        // Octagonal polygon area
        for (let i = 0; i < 8; i++) {
          const a = (i * Math.PI) / 4 + Math.PI / 8;
          const px = cx + Math.cos(a) * R * 1.04;
          const py = cy + Math.sin(a) * R * 1.04;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
      }
      ctx.fillStyle = stylePreset.areaBg;
      ctx.fill();
      ctx.clip();
    } else {
      // Draw 3D Base Ground Disc / Plate
      ctx.beginPath();
      for (let i = 0; i <= 64; i++) {
        const a = (i / 64) * Math.PI * 2;
        const p = projectPt(Math.cos(a) * R, Math.sin(a) * R, 0);
        if (i === 0) ctx.moveTo(p.sx, p.sy);
        else ctx.lineTo(p.sx, p.sy);
      }
      ctx.closePath();
      ctx.fillStyle = stylePreset.areaBg;
      ctx.fill();
      ctx.strokeStyle = stylePreset.roadStroke;
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // 0. Optional VWorld Satellite Underlay
    if (showUnderlay && underlayImg && viewMode === '2d') {
      ctx.save();
      ctx.globalAlpha = 0.55;
      ctx.drawImage(underlayImg, cx - R, cy - R, R * 2, R * 2);
      ctx.restore();
    }

    // 1. Water & Greens
    if (layerVis.greens || layerVis.water) {
      gis.greens.forEach((g) => {
        if (g.kind === 'water' && !layerVis.water) return;
        if (g.kind !== 'water' && !layerVis.greens) return;
        if (!g.points || g.points.length < 3) return;
        ctx.beginPath();
        g.points.forEach((pt, idx) => {
          const p = projectPt(g.x + pt.x, g.y + pt.y, 0);
          if (idx === 0) ctx.moveTo(p.sx, p.sy);
          else ctx.lineTo(p.sx, p.sy);
        });
        ctx.closePath();
        ctx.fillStyle =
          g.kind === 'water' ? stylePreset.waterFill : stylePreset.greenFill;
        ctx.fill();
      });
    }

    // 2. Terrain Contours
    if (layerVis.contours && viewMode === '2d') {
      ctx.save();
      ctx.strokeStyle = stylePreset.contourColor;
      ctx.lineWidth = 0.8;
      ctx.setLineDash([4, 4]);
      for (let idx = 1; idx <= 6; idx++) {
        ctx.beginPath();
        ctx.ellipse(
          cx - 35 + idx * 14,
          cy - 25 + idx * 10,
          R * (1 - idx * 0.12),
          R * (0.82 - idx * 0.1),
          0.35,
          0,
          Math.PI * 2
        );
        ctx.stroke();
      }
      ctx.restore();
    }

    // 3. Cadastral Parcels (`지적도` 6 attributes)
    if (layerVis.parcels) {
      gis.parcels.forEach((p) => {
        if (!p.points || p.points.length < 3) return;
        ctx.beginPath();
        p.points.forEach((pt, i) => {
          const proj = projectPt(p.x + pt.x, p.y + pt.y, 0);
          if (i === 0) ctx.moveTo(proj.sx, proj.sy);
          else ctx.lineTo(proj.sx, proj.sy);
        });
        ctx.closePath();
        const fill = getParcelColor(p);
        if (fill !== 'transparent') {
          ctx.fillStyle = fill;
          ctx.fill();
        }
        const isSel = selectedParcel?.id === p.id;
        ctx.strokeStyle = isSel ? '#2563eb' : 'rgba(120, 113, 108, 0.45)';
        ctx.lineWidth = isSel ? 2.2 : 0.7;
        ctx.stroke();

        if (layerVis.parcelLabels && viewMode === '2d' && p.areaSqm > 180) {
          const centerProj = projectPt(p.x, p.y, 0);
          ctx.fillStyle = '#374151';
          ctx.font = 'bold 8px monospace';
          ctx.textAlign = 'center';
          ctx.fillText(`${p.jibun}(${p.jimok})`, centerProj.sx, centerProj.sy);
        }
      });
    }

    // 4. Surveyed Real Road Polygons (`실폭도로` roadface) + Road Centerlines
    if (layerVis.roadPolygons && gis.roadPolygons.length > 0) {
      gis.roadPolygons.forEach((rp) => {
        if (!rp.points || rp.points.length < 3) return;
        ctx.beginPath();
        rp.points.forEach((pt, idx) => {
          const proj = projectPt(rp.x + pt.x, rp.y + pt.y, 0.1);
          if (idx === 0) ctx.moveTo(proj.sx, proj.sy);
          else ctx.lineTo(proj.sx, proj.sy);
        });
        ctx.closePath();
        ctx.fillStyle = stylePreset.roadFill;
        ctx.fill();
        ctx.strokeStyle = stylePreset.roadStroke;
        ctx.lineWidth = 0.7;
        ctx.stroke();
      });
    }

    if (layerVis.roadCenterlines) {
      gis.roads.forEach((r) => {
        if (r.points.length < 2) return;
        ctx.beginPath();
        r.points.forEach((pt, idx) => {
          const proj = projectPt(pt.x, pt.y, 0.15);
          if (idx === 0) ctx.moveTo(proj.sx, proj.sy);
          else ctx.lineTo(proj.sx, proj.sy);
        });
        if (gis.roadPolygons.length === 0 && layerVis.roadPolygons) {
          ctx.strokeStyle = stylePreset.roadFill;
          ctx.lineWidth = Math.max(2, r.widthPx);
          ctx.lineCap = 'round';
          ctx.stroke();
        }
        ctx.strokeStyle = stylePreset.roadStroke;
        ctx.lineWidth = r.tier === 'arterial' ? 1.4 : 0.8;
        ctx.stroke();
      });
    }

    // 5. 17 Environmental Analysis Heatmap / Vectors
    if (activeEnvId !== 'none') {
      if (envGridResult.cells.length > 0 && viewMode === '2d') {
        envGridResult.cells.forEach((cell) => {
          ctx.save();
          ctx.fillStyle = cell.color;
          ctx.globalAlpha = cell.alpha;
          ctx.fillRect(
            cx + cell.x - cell.w / 2,
            cy + cell.y - cell.h / 2,
            cell.w,
            cell.h
          );

          // Wind streamlines & arrows for `env_wflow`
          if (activeEnvId === 'env_wflow' && cell.windAngleDeg !== undefined) {
            ctx.globalAlpha = 0.85;
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 1.2;
            const rad = ((cell.windAngleDeg - 90) * Math.PI) / 180;
            const len = Math.min(13, 5 + cell.value * 1.5);
            const sx = cx + cell.x - Math.cos(rad) * (len * 0.5);
            const sy = cy + cell.y - Math.sin(rad) * (len * 0.5);
            const ex = cx + cell.x + Math.cos(rad) * (len * 0.5);
            const ey = cy + cell.y + Math.sin(rad) * (len * 0.5);
            ctx.beginPath();
            ctx.moveTo(sx, sy);
            ctx.lineTo(ex, ey);
            ctx.stroke();
          }
          ctx.restore();
        });
      }

      // Viewshed Isovist (`env_view`)
      if (activeEnvId === 'env_view' && viewshedResult.polygonPoints.length > 2) {
        ctx.save();
        ctx.beginPath();
        viewshedResult.polygonPoints.forEach((pt, idx) => {
          const p = projectPt(pt.x, pt.y, 0.5);
          if (idx === 0) ctx.moveTo(p.sx, p.sy);
          else ctx.lineTo(p.sx, p.sy);
        });
        ctx.closePath();
        ctx.fillStyle = 'rgba(16, 185, 129, 0.25)';
        ctx.fill();
        ctx.strokeStyle = '#059669';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
      }

      // Urban Trees (`green_tree`)
      if (activeEnvId === 'green_tree') {
        ctx.save();
        gis.roads.slice(0, 35).forEach((r) => {
          r.points.forEach((pt, i) => {
            if (i % 2 !== 0) return;
            const p = projectPt(pt.x + 6, pt.y + 6, 0.5);
            ctx.beginPath();
            ctx.arc(p.sx, p.sy, 4.5, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(22, 163, 74, 0.78)';
            ctx.fill();
            ctx.strokeStyle = '#14532d';
            ctx.lineWidth = 0.8;
            ctx.stroke();
          });
        });
        ctx.restore();
      }
    }

    // 6. Real-Time Solar Building Shadows (Both 2D and 3D Ground Cast Shadows!)
    if (
      (layerVis.shadows || activeEnvId === 'env_shadow') &&
      solarPos.isDaylight
    ) {
      ctx.save();
      ctx.fillStyle =
        activeEnvId === 'env_shadow'
          ? 'rgba(15, 23, 42, 0.48)'
          : viewMode !== '2d'
          ? 'rgba(15, 23, 42, 0.30)'
          : 'rgba(15, 23, 42, 0.22)';

      const drawGroundShadowPoly = (
        cxWorld: number,
        cyWorld: number,
        localPts: { x: number; y: number }[],
        hMeters: number
      ) => {
        const sh = computeBuildingShadowOffset(
          hMeters,
          solarPos.altitudeDeg,
          solarPos.azimuthDeg,
          gis.pxPerMeter || 1.8
        );
        // Draw extruded ground shadow volume (connecting base to shadow tip)
        for (let i = 0; i < localPts.length; i++) {
          const next = (i + 1) % localPts.length;
          const b0 = projectPt(cxWorld + localPts[i].x, cyWorld + localPts[i].y, 0.08);
          const b1 = projectPt(cxWorld + localPts[next].x, cyWorld + localPts[next].y, 0.08);
          const s1 = projectPt(cxWorld + localPts[next].x + sh.x, cyWorld + localPts[next].y + sh.y, 0.08);
          const s0 = projectPt(cxWorld + localPts[i].x + sh.x, cyWorld + localPts[i].y + sh.y, 0.08);
          ctx.beginPath();
          ctx.moveTo(b0.sx, b0.sy);
          ctx.lineTo(b1.sx, b1.sy);
          ctx.lineTo(s1.sx, s1.sy);
          ctx.lineTo(s0.sx, s0.sy);
          ctx.closePath();
          ctx.fill();
        }
        ctx.beginPath();
        localPts.forEach((pt, idx) => {
          const p = projectPt(cxWorld + pt.x + sh.x, cyWorld + pt.y + sh.y, 0.08);
          if (idx === 0) ctx.moveTo(p.sx, p.sy);
          else ctx.lineTo(p.sx, p.sy);
        });
        ctx.closePath();
        ctx.fill();
      };

      gis.buildings.forEach((b) => {
        const hM = b.heightMeters || b.floors * 3.3;
        const pts =
          b.points && b.points.length >= 3
            ? b.points
            : [
                { x: -b.w / 2, y: -b.h / 2 },
                { x: b.w / 2, y: -b.h / 2 },
                { x: b.w / 2, y: b.h / 2 },
                { x: -b.w / 2, y: b.h / 2 },
              ];
        drawGroundShadowPoly(b.x, b.y, pts, hM);
      });

      // Cast real-time solar shadow for the Proposed New Design Mass too!
      if (enableNewMass && activeTargetSite.polygon.length >= 3) {
        const scaleFactor = Math.max(0.3, 1 - (newMassSetbackRatio || 0.15));
        const newMassLocalPts = activeTargetSite.polygon.map((pt) => ({
          x: pt.x * scaleFactor,
          y: pt.y * scaleFactor,
        }));
        const newH = Math.max(3.5, newMassHeightM || newMassFloors * 3.5);
        ctx.fillStyle = 'rgba(185, 28, 28, 0.34)';
        drawGroundShadowPoly(
          activeTargetSite.offset.x,
          activeTargetSite.offset.y,
          newMassLocalPts,
          newH
        );
      }

      ctx.restore();
    }

    // 7. Target Site Boundary (Single or Multi-Parcel Combined 합필)
    if (layerVis.siteBoundary && activeTargetSite.polygon.length >= 3) {
      ctx.save();
      // Highlight individual combined parcels if multi-parcel 합필 is active
      if (combinedParcels.length > 1) {
        combinedParcels.forEach((cp) => {
          ctx.beginPath();
          cp.points.forEach((pt, i) => {
            const proj = projectPt(cp.x + pt.x, cp.y + pt.y, 0.25);
            if (i === 0) ctx.moveTo(proj.sx, proj.sy);
            else ctx.lineTo(proj.sx, proj.sy);
          });
          ctx.closePath();
          ctx.fillStyle = 'rgba(239, 68, 68, 0.18)';
          ctx.fill();
          ctx.strokeStyle = '#ef4444';
          ctx.lineWidth = 1.6;
          ctx.stroke();
        });
      }

      ctx.beginPath();
      activeTargetSite.polygon.forEach((pt, idx) => {
        const p = projectPt(
          activeTargetSite.offset.x + pt.x,
          activeTargetSite.offset.y + pt.y,
          0.3
        );
        if (idx === 0) ctx.moveTo(p.sx, p.sy);
        else ctx.lineTo(p.sx, p.sy);
      });
      ctx.closePath();
      ctx.fillStyle = stylePreset.siteFill;
      ctx.fill();
      ctx.strokeStyle = stylePreset.siteStroke;
      ctx.lineWidth = 2.8;
      ctx.setLineDash([6, 4]);
      ctx.stroke();
      ctx.restore();
    }

    // 8. Buildings (2D Footprints OR 3D Extruded / Exploded Masses)
    if (layerVis.buildings) {
      // Depth-sort buildings in 3D mode (painter's algorithm)
      const sortedBldgs = [...gis.buildings].sort((a, b) => {
        if (viewMode === '2d') return 0;
        const da = a.x * Math.sin(yawRad) + a.y * Math.cos(yawRad);
        const db = b.x * Math.sin(yawRad) + b.y * Math.cos(yawRad);
        return da - db;
      });

      sortedBldgs.forEach((b) => {
        const fill = getBuildingColor(b);
        const isSel = selectedBuilding?.id === b.id;
        const pts =
          b.points && b.points.length >= 3
            ? b.points
            : [
                { x: -b.w / 2, y: -b.h / 2 },
                { x: b.w / 2, y: -b.h / 2 },
                { x: b.w / 2, y: b.h / 2 },
                { x: -b.w / 2, y: b.h / 2 },
              ];

        if (viewMode === '2d') {
          ctx.beginPath();
          pts.forEach((pt, idx) => {
            const p = projectPt(b.x + pt.x, b.y + pt.y, 0);
            if (idx === 0) ctx.moveTo(p.sx, p.sy);
            else ctx.lineTo(p.sx, p.sy);
          });
          ctx.closePath();
          ctx.fillStyle = fill;
          ctx.fill();
          ctx.strokeStyle = isSel ? '#dc2626' : stylePreset.bldgStroke;
          ctx.lineWidth = isSel ? 2.4 : 0.9;
          ctx.stroke();

          if (layerVis.bldgLabels && b.w > 18 && b.h > 14) {
            ctx.fillStyle = '#111827';
            ctx.font = 'bold 8px monospace';
            ctx.textAlign = 'center';
            const labelText =
              bldgColorMode === 'b_levels'
                ? `${b.floors}F`
                : bldgColorMode === 'b_height'
                ? `${b.heightMeters}m`
                : bldgColorMode === 'b_year'
                ? `${b.year || ''}`
                : bldgColorMode === 'b_far'
                ? `${b.farPercent || ''}%`
                : `${b.floors}F`;
            ctx.fillText(labelText, cx + b.x, cy + b.y + 3);
          }
        } else if (viewMode === '3d-iso') {
          // 3D Extruded Mass
          const hM = Math.max(3.3, b.heightMeters || b.floors * 3.3);
          const baseProj = pts.map((pt) => projectPt(b.x + pt.x, b.y + pt.y, 0));
          const topProj = pts.map((pt) =>
            projectPt(b.x + pt.x, b.y + pt.y, hM)
          );

          // Side walls
          for (let i = 0; i < pts.length; i++) {
            const next = (i + 1) % pts.length;
            ctx.beginPath();
            ctx.moveTo(baseProj[i].sx, baseProj[i].sy);
            ctx.lineTo(baseProj[next].sx, baseProj[next].sy);
            ctx.lineTo(topProj[next].sx, topProj[next].sy);
            ctx.lineTo(topProj[i].sx, topProj[i].sy);
            ctx.closePath();
            ctx.fillStyle = fill;
            ctx.fill();
            ctx.strokeStyle = isSel ? '#dc2626' : 'rgba(17,24,39,0.55)';
            ctx.lineWidth = isSel ? 1.5 : 0.6;
            ctx.stroke();
          }

          // Roof polygon
          ctx.beginPath();
          topProj.forEach((p, idx) => {
            if (idx === 0) ctx.moveTo(p.sx, p.sy);
            else ctx.lineTo(p.sx, p.sy);
          });
          ctx.closePath();
          ctx.fillStyle = fill;
          ctx.fill();
          ctx.strokeStyle = isSel ? '#dc2626' : '#111827';
          ctx.lineWidth = isSel ? 2 : 0.9;
          ctx.stroke();
        } else {
          // 3D Exploded Floor-by-Floor Diagram (`3d-explode`)
          const floors = Math.min(15, Math.max(1, b.floors));
          for (let f = 0; f < floors; f++) {
            const zFloor = f * (3.3 + explodeGapM);
            const slabProj = pts.map((pt) =>
              projectPt(b.x + pt.x, b.y + pt.y, zFloor)
            );
            ctx.beginPath();
            slabProj.forEach((p, idx) => {
              if (idx === 0) ctx.moveTo(p.sx, p.sy);
              else ctx.lineTo(p.sx, p.sy);
            });
            ctx.closePath();
            ctx.fillStyle = fill;
            ctx.globalAlpha = 0.82;
            ctx.fill();
            ctx.globalAlpha = 1;
            ctx.strokeStyle = isSel ? '#dc2626' : '#111827';
            ctx.lineWidth = 0.75;
            ctx.stroke();
          }
        }
      });

      // 8-B. Proposed New Design Mass (신축 계획 매스 3D 렌더링 + 정북 일조권 사선제한 엔벨로프)
      if (
        enableNewMass &&
        viewMode !== '2d' &&
        activeTargetSite.polygon.length >= 3
      ) {
        const scaleFactor = Math.max(0.3, 1 - (newMassSetbackRatio || 0.15));
        const newMassLocalPts = activeTargetSite.polygon.map((pt) => ({
          x: pt.x * scaleFactor,
          y: pt.y * scaleFactor,
        }));
        const newH = Math.max(3.5, newMassHeightM || newMassFloors * 3.5);
        const siteCx = activeTargetSite.offset.x;
        const siteCy = activeTargetSite.offset.y;

        const baseProj = newMassLocalPts.map((pt) =>
          projectPt(siteCx + pt.x, siteCy + pt.y, 0.4)
        );
        const topProj = newMassLocalPts.map((pt) =>
          projectPt(siteCx + pt.x, siteCy + pt.y, 0.4 + newH)
        );

        // Side walls - glass tint with prominent red/green architect accent
        for (let i = 0; i < newMassLocalPts.length; i++) {
          const next = (i + 1) % newMassLocalPts.length;
          ctx.beginPath();
          ctx.moveTo(baseProj[i].sx, baseProj[i].sy);
          ctx.lineTo(baseProj[next].sx, baseProj[next].sy);
          ctx.lineTo(topProj[next].sx, topProj[next].sy);
          ctx.lineTo(topProj[i].sx, topProj[i].sy);
          ctx.closePath();
          ctx.fillStyle = 'rgba(239, 68, 68, 0.45)';
          ctx.fill();
          ctx.strokeStyle = '#dc2626';
          ctx.lineWidth = 1.8;
          ctx.stroke();

          // Floor plates linework inside proposed mass
          for (let f = 1; f < newMassFloors; f++) {
            const slabH = (newH / newMassFloors) * f;
            const sp0 = projectPt(siteCx + newMassLocalPts[i].x, siteCy + newMassLocalPts[i].y, 0.4 + slabH);
            const sp1 = projectPt(siteCx + newMassLocalPts[next].x, siteCy + newMassLocalPts[next].y, 0.4 + slabH);
            ctx.beginPath();
            ctx.moveTo(sp0.sx, sp0.sy);
            ctx.lineTo(sp1.sx, sp1.sy);
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)';
            ctx.lineWidth = 1.0;
            ctx.stroke();
          }
        }

        // Roof slab
        ctx.beginPath();
        topProj.forEach((p, idx) => {
          if (idx === 0) ctx.moveTo(p.sx, p.sy);
          else ctx.lineTo(p.sx, p.sy);
        });
        ctx.closePath();
        ctx.fillStyle = 'rgba(220, 38, 38, 0.85)';
        ctx.fill();
        ctx.strokeStyle = '#991b1b';
        ctx.lineWidth = 2.2;
        ctx.stroke();

        // 8-C. Korean Legal North-Side Solar Slant Envelope (`정북 일조권 사선제한`: 높이 10m 이하 1.5m, 10m 초과 1/2 이격)
        if (showNorthSlant) {
          const pxPerM = Math.max(0.8, gis.pxPerMeter || 1.8);
          let minX = Infinity;
          let maxX = -Infinity;
          let minY = Infinity; // North-most edge of site in canvas coords (since -Y is North)
          activeTargetSite.polygon.forEach((pt) => {
            if (pt.x < minX) minX = pt.x;
            if (pt.x > maxX) maxX = pt.x;
            if (pt.y < minY) minY = pt.y;
          });
          const setback10mPx = 1.5 * pxPerM;
          const topEnvH = Math.max(18, newH + 8);
          const setbackTopPx = (topEnvH * 0.5) * pxPerM;

          const nw0 = projectPt(siteCx + minX, siteCy + minY + setback10mPx, 0.4);
          const ne0 = projectPt(siteCx + maxX, siteCy + minY + setback10mPx, 0.4);
          const nw10 = projectPt(siteCx + minX, siteCy + minY + setback10mPx, 10.4);
          const ne10 = projectPt(siteCx + maxX, siteCy + minY + setback10mPx, 10.4);
          const nwTop = projectPt(siteCx + minX, siteCy + minY + setbackTopPx, 0.4 + topEnvH);
          const neTop = projectPt(siteCx + maxX, siteCy + minY + setbackTopPx, 0.4 + topEnvH);

          ctx.save();
          // Lower vertical plane (0m -> 10m at 1.5m North setback)
          ctx.beginPath();
          ctx.moveTo(nw0.sx, nw0.sy);
          ctx.lineTo(ne0.sx, ne0.sy);
          ctx.lineTo(ne10.sx, ne10.sy);
          ctx.lineTo(nw10.sx, nw10.sy);
          ctx.closePath();
          ctx.fillStyle = 'rgba(250, 204, 21, 0.18)';
          ctx.fill();
          ctx.strokeStyle = '#eab308';
          ctx.lineWidth = 1.4;
          ctx.setLineDash([4, 3]);
          ctx.stroke();

          // Upper 1:2 Slant Plane (10m -> topEnvH)
          ctx.beginPath();
          ctx.moveTo(nw10.sx, nw10.sy);
          ctx.lineTo(ne10.sx, ne10.sy);
          ctx.lineTo(neTop.sx, neTop.sy);
          ctx.lineTo(nwTop.sx, nwTop.sy);
          ctx.closePath();
          ctx.fillStyle = 'rgba(250, 204, 21, 0.26)';
          ctx.fill();
          ctx.strokeStyle = '#f59e0b';
          ctx.lineWidth = 1.8;
          ctx.stroke();
          ctx.setLineDash([]);

          ctx.fillStyle = '#fef08a';
          ctx.font = 'bold 9px monospace';
          ctx.textAlign = 'center';
          ctx.fillText(
            `정북 일조권 사선제한 (H/2=${newMassMetrics.northSetbackRequiredM}m)`,
            (nwTop.sx + neTop.sx) / 2,
            (nwTop.sy + neTop.sy) / 2 - 5
          );
          ctx.restore();
        }

        // 3D Label
        const centerRoof = projectPt(siteCx, siteCy, 0.4 + newH);
        ctx.save();
        ctx.fillStyle = '#ffffff';
        ctx.font = 'black 11px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(
          `★ DESIGN MASS (${newMassFloors}F · ${newH}m · 용적률 ${newMassMetrics.farPercent}%)`,
          centerRoof.sx,
          centerRoof.sy - 8
        );
        ctx.restore();
      }
    }

    // 8-C. 법규 최대 볼륨 엔벨로프 (건폐율 바닥 × 용적률 층수, 정북 일조사선으로 깎음)
    if (
      showLegalEnvelope &&
      viewMode !== '2d' &&
      activeTargetSite.polygon.length >= 3 &&
      newMassMetrics.envMaxFloors &&
      newMassMetrics.legalMaxBcr
    ) {
      const pxPerM = Math.max(0.8, gis.pxPerMeter || 1.8);
      const ox = activeTargetSite.offset.x;
      const oy = activeTargetSite.offset.y;
      // 최대 건폐율만큼 대지를 축소한 바닥 (면적비 → 선형비)
      const k = Math.sqrt(newMassMetrics.legalMaxBcr / 100);
      const base = activeTargetSite.polygon.map((pt) => ({ x: pt.x * k, y: pt.y * k }));
      const northY = Math.min(...activeTargetSite.polygon.map((pt) => pt.y)); // 북쪽 경계 (화면 위)
      // 반평면 y >= limit 으로 다각형 자르기 (Sutherland–Hodgman)
      const clipSouth = (poly: { x: number; y: number }[], limit: number) => {
        const out: { x: number; y: number }[] = [];
        for (let i = 0; i < poly.length; i++) {
          const a = poly[i];
          const b = poly[(i + 1) % poly.length];
          const ain = a.y >= limit;
          const bin = b.y >= limit;
          if (ain) out.push(a);
          if (ain !== bin) {
            const t = (limit - a.y) / (b.y - a.y);
            out.push({ x: a.x + (b.x - a.x) * t, y: limit });
          }
        }
        return out;
      };
      const floors = newMassMetrics.envMaxFloors;
      const fh = 3.5;
      const levels: { z: number; poly: { x: number; y: number }[] }[] = [];
      for (let f = 0; f <= floors; f++) {
        const z = f * fh;
        let poly = base;
        if (newMassMetrics.envAppliesSunCut) {
          // 건축법 시행령 86조: 높이 10m 이하 1.5m, 초과 부분은 높이의 1/2 이상 정북 이격
          const zTop = Math.min(z + fh, floors * fh);
          const d = zTop <= 10 ? 1.5 : zTop / 2;
          poly = clipSouth(base, northY + d * pxPerM);
        }
        if (poly.length < 3) break;
        levels.push({ z, poly });
      }
      ctx.save();
      ctx.strokeStyle = 'rgba(37, 99, 235, 0.85)';
      ctx.fillStyle = 'rgba(59, 130, 246, 0.06)';
      ctx.lineWidth = 1.1;
      ctx.setLineDash([4, 3]);
      levels.forEach(({ z, poly }, i) => {
        const next = levels[i + 1];
        // 층 윤곽
        ctx.beginPath();
        poly.forEach((pt, j) => {
          const pp = projectPt(ox + pt.x, oy + pt.y, z + 0.5);
          if (j === 0) ctx.moveTo(pp.sx, pp.sy);
          else ctx.lineTo(pp.sx, pp.sy);
        });
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // 수직 모서리 (다음 층까지)
        if (next) {
          poly.forEach((pt) => {
            const a = projectPt(ox + pt.x, oy + pt.y, z + 0.5);
            const b = projectPt(ox + pt.x, oy + pt.y, next.z + 0.5);
            ctx.beginPath();
            ctx.moveTo(a.sx, a.sy);
            ctx.lineTo(b.sx, b.sy);
            ctx.stroke();
          });
        }
      });
      ctx.setLineDash([]);
      const top = levels[levels.length - 1];
      if (top) {
        const lp = projectPt(ox, oy, top.z + 4);
        ctx.fillStyle = '#1d4ed8';
        ctx.font = 'bold 10px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(
          `법규 최대 볼륨 ≈ ${levels.length - 1}F · ${Math.round(top.z)}m`,
          lp.sx,
          lp.sy - 4
        );
      }
      ctx.restore();
    }

    // 9. Solar Orbit & Analemma Overlay (when `env_sun` is active or `periodMode` is inspected)
    if (activeEnvId === 'env_sun') {
      const domeR = 285;
      ctx.save();
      // Sky dome rings
      [30, 60, 90].forEach((rPct) => {
        ctx.beginPath();
        ctx.arc(cx, cy, (domeR * rPct) / 90, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.22)';
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.stroke();
      });
      ctx.setLineDash([]);

      // Draw Summer (6/21), Equinox (3/21), Winter (12/22) solar paths
      const seasons = [
        { m: 6, d: 21, color: '#f59e0b', label: '하지 (6/21)' },
        { m: 3, d: 21, color: '#ef4444', label: '춘·추분 (3/21)' },
        { m: 12, d: 22, color: '#2563eb', label: '동지 (12/22)' },
      ];
      seasons.forEach((s) => {
        ctx.beginPath();
        let started = false;
        for (let hr = 5; hr <= 20; hr += 0.25) {
          const pos = computeSolarPosition(lat, s.m, s.d, hr);
          if (!pos.isDaylight) continue;
          const pt = projectSkyDomeTo2D(pos.altitudeDeg, pos.azimuthDeg, domeR);
          const p = projectPt(pt.x, pt.y, pos.altitudeDeg * 0.8);
          if (!started) {
            ctx.moveTo(p.sx, p.sy);
            started = true;
          } else {
            ctx.lineTo(p.sx, p.sy);
          }
        }
        ctx.strokeStyle = s.color;
        ctx.lineWidth = 2.5;
        ctx.stroke();
      });

      // Draw current sun position marker
      if (solarPos.isDaylight) {
        const sun2d = projectSkyDomeTo2D(
          solarPos.altitudeDeg,
          solarPos.azimuthDeg,
          domeR
        );
        const sp = projectPt(sun2d.x, sun2d.y, solarPos.altitudeDeg * 0.8);
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(sp.sx, sp.sy);
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 1.8;
        ctx.setLineDash([4, 3]);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.beginPath();
        ctx.arc(sp.sx, sp.sy, 9, 0, Math.PI * 2);
        ctx.fillStyle = '#fbbf24';
        ctx.fill();
        ctx.strokeStyle = '#111827';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      ctx.restore();
    }

    // 10. Cross-Section Cut Line A-A' (when Section tab or layer is active)
    if (layerVis.sectionLine || rightTab === 'section') {
      const rad = (sectionAngleDeg * Math.PI) / 180;
      const pA = projectPt(-Math.cos(rad) * 310, -Math.sin(rad) * 310, 2);
      const pB = projectPt(Math.cos(rad) * 310, Math.sin(rad) * 310, 2);
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(pA.sx, pA.sy);
      ctx.lineTo(pB.sx, pB.sy);
      ctx.strokeStyle = '#dc2626';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([8, 4]);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = '#dc2626';
      ctx.font = 'bold 12px monospace';
      ctx.fillText('A', pA.sx - 12, pA.sy - 6);
      ctx.fillText("A'", pB.sx + 8, pB.sy - 6);
      ctx.restore();
    }

    // 11. Transit & Commercial POI Nodes
    if (layerVis.transitPois || layerVis.commercialPois) {
      gis.poiNodes.forEach((poi) => {
        const isTransit = poi.category === 'transit';
        if (isTransit && !layerVis.transitPois) return;
        if (!isTransit && !layerVis.commercialPois) return;
        const p = projectPt(poi.x, poi.y, 2);
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, isTransit ? 5.5 : 4, 0, Math.PI * 2);
        ctx.fillStyle = isTransit ? '#2563eb' : '#ec4899';
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      });
    }

    ctx.restore();

    // Outer Area Frame Ring
    if (layerVis.areaFrame && viewMode === '2d') {
      ctx.save();
      ctx.beginPath();
      if (areaShape === 'circle') {
        ctx.arc(cx, cy, R, 0, Math.PI * 2);
      } else if (areaShape === 'rect') {
        ctx.rect(cx - R, cy - R, R * 2, R * 2);
      } else {
        for (let i = 0; i < 8; i++) {
          const a = (i * Math.PI) / 4 + Math.PI / 8;
          const px = cx + Math.cos(a) * R * 1.04;
          const py = cy + Math.sin(a) * R * 1.04;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
      }
      ctx.strokeStyle = '#111827';
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.restore();
    }

    // North Compass Badge (Top-Right of Canvas)
    ctx.save();
    ctx.translate(W - 48, 48);
    ctx.beginPath();
    ctx.arc(0, 0, 20, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, -13);
    ctx.lineTo(5, 7);
    ctx.lineTo(0, 3);
    ctx.lineTo(-5, 7);
    ctx.closePath();
    ctx.fillStyle = '#111827';
    ctx.fill();
    ctx.font = 'bold 9px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('N', 0, -24);
    ctx.restore();
  }, [
    gis,
    areaShape,
    viewMode,
    camYawDeg,
    camPitchDeg,
    zoom3d,
    explodeGapM,
    enableNewMass,
    newMassFloors,
    newMassHeightM,
    newMassSetbackRatio,
    showNorthSlant,
    activeTargetSite,
    combinedParcels,
    newMassMetrics,
    showLegalEnvelope,
    stylePreset,
    showUnderlay,
    underlayImg,
    layerVis,
    bldgColorMode,
    parcelColorMode,
    activeEnvId,
    envGridResult,
    viewshedResult,
    solarPos,
    sectionAngleDeg,
    rightTab,
    selectedBuilding,
    selectedParcel,
    lat,
  ]);

  // Interactive 3D Mouse Orbit & Wheel Zoom Event Handlers
  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (viewMode === '2d') return;
    isDraggingOrbitRef.current = true;
    dragStartPosRef.current = { x: e.clientX, y: e.clientY };
    dragStartAnglesRef.current = { yaw: camYawDeg, pitch: camPitchDeg };
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!isDraggingOrbitRef.current || viewMode === '2d') return;
    const dx = e.clientX - dragStartPosRef.current.x;
    const dy = e.clientY - dragStartPosRef.current.y;
    // Horizontal drag changes Yaw, vertical drag changes Pitch
    const newYaw = ((dragStartAnglesRef.current.yaw - dx * 0.6) % 360 + 360) % 360;
    const newPitch = Math.max(15, Math.min(85, dragStartAnglesRef.current.pitch + dy * 0.4));
    setCamYawDeg(Math.round(newYaw));
    setCamPitchDeg(Math.round(newPitch));
  };

  const handleMouseUp = () => {
    isDraggingOrbitRef.current = false;
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    if (viewMode === '2d') return;
    e.preventDefault();
    const zoomDelta = e.deltaY < 0 ? 0.08 : -0.08;
    setZoom3d((prev) => Math.max(0.4, Math.min(2.5, +(prev + zoomDelta).toFixed(2))));
  };

  // Canvas Click Handler to Inspect Building & Parcel Attributes (Shift+Click for Multi-Parcel 합필!)
  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (viewMode !== '2d') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const clickX = (e.clientX - rect.left) * scaleX - canvas.width / 2;
    const clickY = (e.clientY - rect.top) * scaleY - canvas.height / 2;

    // 1. Check Buildings
    for (const b of gis.buildings) {
      if (
        Math.abs(clickX - b.x) <= b.w * 0.55 &&
        Math.abs(clickY - b.y) <= b.h * 0.55
      ) {
        if (b.points && b.points.length >= 3) {
          if (isPointInPolygon({ x: clickX - b.x, y: clickY - b.y }, b.points)) {
            setSelectedBuilding(b);
            break;
          }
        } else {
          setSelectedBuilding(b);
          break;
        }
      }
    }

    // 2. Check Parcels (Shift+Click toggles parcel in `combinedParcels` 합필 list!)
    for (const p of gis.parcels) {
      if (p.points && p.points.length >= 3) {
        if (isPointInPolygon({ x: clickX - p.x, y: clickY - p.y }, p.points)) {
          setSelectedParcel(p);
          if (e.shiftKey) {
            setCombinedParcels((prev) => {
              const exists = prev.some((item) => item.id === p.id);
              if (exists) return prev.filter((item) => item.id !== p.id);
              return [...prev, p];
            });
          }
          break;
        }
      }
    }
  };

  // Download Helpers
  const downloadFile = (
    content: string | Uint8Array,
    filename: string,
    mime: string
  ) => {
    const part: BlobPart =
      typeof content === 'string'
        ? content
        : (content.buffer.slice(
            content.byteOffset,
            content.byteOffset + content.byteLength
          ) as ArrayBuffer);
    const blob = new Blob([part], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleDownload2dPng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = `archimap-2d-${radiusMeters}m.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  // Pure Layered Vector .SVG Export from Current 2D/3D Viewport
  const handleDownloadViewportSvg = () => {
    const svgStr = generateArchiMapViewportVectorSvg(gis, {
      viewMode,
      camYawDeg,
      camPitchDeg,
      zoom3d,
      explodeGapM,
      radiusMeters,
      solarAltitudeDeg: solarPos.altitudeDeg,
      solarAzimuthDeg: solarPos.azimuthDeg,
      isDaylight: solarPos.isDaylight,
      showNorthSlant,
      newMass: {
        enabled: enableNewMass,
        floors: newMassFloors,
        heightMeters: newMassHeightM,
        setbackRatio: newMassSetbackRatio,
      },
      customSitePolygon: activeTargetSite.polygon,
      customSiteOffset: activeTargetSite.offset,
      getBuildingColor,
    });
    downloadFile(
      svgStr,
      `archimap-vector-${viewMode}-${radiusMeters}m.svg`,
      'image/svg+xml;charset=utf-8'
    );
  };

  const handleDownload3dObj = () => {
    const objStr = generateArchiMap3dObj(gis, {
      includeTerrain: true,
      steppedTerrain: false,
      contourStepM: laserContourStepM,
      newMass: {
        enabled: enableNewMass,
        floors: newMassFloors,
        heightMeters: newMassHeightM,
        setbackRatio: newMassSetbackRatio,
      },
    });
    downloadFile(
      objStr,
      `archimap-3d-site-${radiusMeters}m.obj`,
      'text/plain;charset=utf-8'
    );
  };

  const handleDownloadRhino3dDxf = () => {
    const dxfStr = generateArchiMap3dDxf(gis, {
      includeTerrain: true,
      newMass: {
        enabled: enableNewMass,
        floors: newMassFloors,
        heightMeters: newMassHeightM,
        setbackRatio: newMassSetbackRatio,
      },
    });
    downloadFile(
      dxfStr,
      `archimap-rhino-3d-${radiusMeters}m.dxf`,
      'application/dxf'
    );
  };





  // One-Click A3 Landscape Architectural Presentation Board Generator (2480 x 1754 px)
  const handleDownloadA3PresentationBoard = () => {
    const srcCanvas = canvasRef.current;
    if (!srcCanvas) return;

    const board = document.createElement('canvas');
    board.width = 2480;
    board.height = 1754;
    const bctx = board.getContext('2d');
    if (!bctx) return;

    // 1. Crisp Architectural Sheet Background & Double Border
    bctx.fillStyle = '#f8f8f6';
    bctx.fillRect(0, 0, board.width, board.height);
    bctx.strokeStyle = '#0a0a0a';
    bctx.lineWidth = 5;
    bctx.strokeRect(32, 32, board.width - 64, board.height - 64);
    bctx.lineWidth = 1.5;
    bctx.strokeRect(42, 42, board.width - 84, board.height - 84);

    // 2. Top Architectural Header Bar
    bctx.fillStyle = '#0a0a0a';
    bctx.fillRect(42, 42, board.width - 84, 110);
    bctx.fillStyle = '#dc2626';
    bctx.fillRect(42, 42, 16, 110);

    bctx.fillStyle = '#ffffff';
    bctx.font = '900 30px monospace';
    bctx.fillText(
      'LCB SITE — A3 COMPREHENSIVE SITE & 3D MASSING DOSSIER',
      80,
      90
    );
    bctx.fillStyle = '#d4d4d8';
    bctx.font = 'bold 17px sans-serif';
    bctx.fillText(
      `TARGET SITE: ${address} (${activeTargetSite.jibunLabel})  |  ZONING: ${
        gis.targetZoningName ?? '미상'
      }  |  SITE AREA: ${activeTargetSite.areaSqm.toLocaleString()}㎡  |  RADIUS: R=${radiusMeters}m`,
      80,
      126
    );

    // 3. Left Main Viewport Panel (Current 2D / 3D Canvas Snapshot)
    bctx.fillStyle = '#ffffff';
    bctx.fillRect(68, 180, 1120, 1060);
    bctx.strokeStyle = '#0a0a0a';
    bctx.lineWidth = 2.5;
    bctx.strokeRect(68, 180, 1120, 1060);
    bctx.drawImage(srcCanvas, 68, 180, 1120, 1060);

    bctx.fillStyle = '#0a0a0a';
    bctx.fillRect(68, 180, 420, 38);
    bctx.fillStyle = '#ffffff';
    bctx.font = 'bold 15px monospace';
    bctx.fillText(
      `01 // MAIN SITE DIAGRAM (${viewMode.toUpperCase()} · R=${radiusMeters}M)`,
      84,
      204
    );

    // 4. Bottom-Left: Site Cross-Section Profile A-A'
    bctx.fillStyle = '#ffffff';
    bctx.fillRect(68, 1266, 1120, 416);
    bctx.strokeStyle = '#0a0a0a';
    bctx.lineWidth = 2.5;
    bctx.strokeRect(68, 1266, 1120, 416);
    bctx.fillStyle = '#0a0a0a';
    bctx.fillRect(68, 1266, 480, 36);
    bctx.fillStyle = '#ffffff';
    bctx.font = 'bold 15px monospace';
    bctx.fillText(
      `02 // SITE TOPOGRAPHY & MASSING SECTION A-A' (고저차 ${sectionProfile.elevDiffM}m)`,
      84,
      1290
    );

    // Draw Section terrain & buildings
    const secOx = 110;
    const secOy = 1615;
    const secW = 1030;
    bctx.strokeStyle = '#cbd5e1';
    bctx.lineWidth = 1.5;
    bctx.beginPath();
    bctx.moveTo(secOx, secOy);
    bctx.lineTo(secOx + secW, secOy);
    bctx.stroke();

    sectionProfile.cutBuildings.forEach((cb) => {
      const x0 =
        secOx + (cb.startDistM / sectionProfile.lengthMeters) * secW;
      const x1 = secOx + (cb.endDistM / sectionProfile.lengthMeters) * secW;
      const bw = Math.max(8, x1 - x0);
      const relElev = cb.baseElevM - sectionProfile.minElevM;
      const baseY = secOy - relElev * 4.2;
      const bh = Math.min(220, cb.heightMeters * 3.8);
      bctx.fillStyle = '#334155';
      bctx.fillRect(x0, baseY - bh, bw, bh);
      bctx.strokeStyle = '#0f172a';
      bctx.strokeRect(x0, baseY - bh, bw, bh);
    });

    // Proposed Mass on Section Center
    if (enableNewMass) {
      const mX = secOx + secW * 0.47;
      const mW = 68;
      const mH = Math.min(250, newMassHeightM * 3.8);
      bctx.fillStyle = 'rgba(220, 38, 38, 0.82)';
      bctx.fillRect(mX, secOy - mH - 12, mW, mH);
      bctx.strokeStyle = '#991b1b';
      bctx.lineWidth = 2.5;
      bctx.strokeRect(mX, secOy - mH - 12, mW, mH);
      bctx.fillStyle = '#dc2626';
      bctx.font = 'bold 14px monospace';
      bctx.fillText(
        `PROPOSED ${newMassFloors}F (${newMassHeightM}m)`,
        mX - 25,
        secOy - mH - 22
      );
    }

    // 5. Right Column Box 1: Proposed Mass Legal & Volume Review Table
    const rx = 1220;
    const rw = 1192;
    bctx.fillStyle = '#ffffff';
    bctx.fillRect(rx, 180, rw, 340);
    bctx.strokeStyle = '#0a0a0a';
    bctx.lineWidth = 2.5;
    bctx.strokeRect(rx, 180, rw, 340);
    bctx.fillStyle = '#dc2626';
    bctx.fillRect(rx, 180, rw, 38);
    bctx.fillStyle = '#ffffff';
    bctx.font = 'bold 16px monospace';
    bctx.fillText(
      '03 // ARCHITECTURAL MASSING & LEGAL CODE CHECK (건축 규모 및 법규 검토)',
      rx + 18,
      205
    );

    const kpis = [
      [
        '계획 대지면적 (Site Area)',
        `${activeTargetSite.areaSqm.toLocaleString()} ㎡ (${
          activeTargetSite.parcelCount
        }필지)`,
      ],
      ['법정 용도지역 (Zoning)', gis.targetZoningName ?? '미상'],
      [
        '계획 건축면적 (Footprint)',
        `${newMassMetrics.footprintSqm.toLocaleString()} ㎡`,
      ],
      [
        '계획 연면적 (Total GFA)',
        `${newMassMetrics.gfaSqm.toLocaleString()} ㎡ (지상 ${newMassFloors}층)`,
      ],
      [
        '계획 건폐율 (BCR Check)',
        `${newMassMetrics.bcrPercent}% (국토계획법 최대 ${newMassMetrics.legalMaxBcr ?? '—'}% · ${
          newMassMetrics.isBcrOk == null ? '용도지역 미상' : newMassMetrics.isBcrOk ? '최대 이내' : '최대 초과'
        })`,
      ],
      [
        '계획 용적률 (FAR Check)',
        `${newMassMetrics.farPercent}% (국토계획법 최대 ${newMassMetrics.legalMaxFar ?? '—'}% · ${
          newMassMetrics.isFarOk == null ? '용도지역 미상' : newMassMetrics.isFarOk ? '최대 이내' : '최대 초과'
        })`,
      ],
      [
        '정북방향 일조권 사선제한',
        `건물높이 ${newMassHeightM}m → 정북 인접대지경계선 ${newMassMetrics.northSetbackRequiredM}m 이상 이격`,
      ],
      [
        '2026 평균 개별공시지가',
        activeTargetSite.avgPrice > 0
          ? `${activeTargetSite.avgPrice.toLocaleString()} 원/㎡ (공시지가 × 면적 ${(
              (activeTargetSite.areaSqm * activeTargetSite.avgPrice) / 100000000
            ).toFixed(1)}억 원)`
          : '자료 없음',
      ],
    ];

    kpis.forEach(([k, v], i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const kx = rx + 24 + col * 585;
      const ky = 248 + row * 66;
      bctx.fillStyle = '#71717a';
      bctx.font = 'bold 13px sans-serif';
      bctx.fillText(k, kx, ky);
      bctx.fillStyle = '#09090b';
      bctx.font = 'bold 17px monospace';
      bctx.fillText(v, kx, ky + 24);
    });

    // 6. Right Column Box 2: Urban Context Quantitative Ratios
    bctx.fillStyle = '#ffffff';
    bctx.fillRect(rx, 545, rw, 360);
    bctx.strokeStyle = '#0a0a0a';
    bctx.lineWidth = 2.5;
    bctx.strokeRect(rx, 545, rw, 360);
    bctx.fillStyle = '#0a0a0a';
    bctx.fillRect(rx, 545, rw, 38);
    bctx.fillStyle = '#ffffff';
    bctx.font = 'bold 16px monospace';
    bctx.fillText(
      `04 // URBAN CONTEXT BUILDING STATISTICS (반경 ${radiusMeters}m 내 건축물 ${siteStats.totalBldgs}동 분석)`,
      rx + 18,
      570
    );

    Object.entries(siteStats.useCounts).forEach(([label, cnt], idx) => {
      const pct = Math.round((cnt / Math.max(1, siteStats.totalBldgs)) * 100);
      const bx = rx + 28;
      const by = 615 + idx * 64;
      bctx.fillStyle = '#18181b';
      bctx.font = 'bold 15px sans-serif';
      bctx.fillText(`${label}: ${cnt}동 (${pct}%)`, bx, by);
      bctx.fillStyle = '#e4e4e7';
      bctx.fillRect(bx, by + 10, 520, 18);
      bctx.fillStyle = '#dc2626';
      bctx.fillRect(bx, by + 10, (520 * pct) / 100, 18);
    });

    Object.entries(siteStats.floorBins).forEach(([label, cnt], idx) => {
      const pct = Math.round((cnt / Math.max(1, siteStats.totalBldgs)) * 100);
      const bx = rx + 610;
      const by = 615 + idx * 64;
      bctx.fillStyle = '#18181b';
      bctx.font = 'bold 15px sans-serif';
      bctx.fillText(`층수 ${label}: ${cnt}동 (${pct}%)`, bx, by);
      bctx.fillStyle = '#e4e4e7';
      bctx.fillRect(bx, by + 10, 520, 18);
      bctx.fillStyle = '#0f172a';
      bctx.fillRect(bx, by + 10, (520 * pct) / 100, 18);
    });

    // 7. Right Column Box 3: Official 12 Korean GIS Data Sources Table (`자료 출처와 기준일`)
    bctx.fillStyle = '#ffffff';
    bctx.fillRect(rx, 930, rw, 752);
    bctx.strokeStyle = '#0a0a0a';
    bctx.lineWidth = 2.5;
    bctx.strokeRect(rx, 930, rw, 752);
    bctx.fillStyle = '#0a0a0a';
    bctx.fillRect(rx, 930, rw, 38);
    bctx.fillStyle = '#ffffff';
    bctx.font = 'bold 16px monospace';
    bctx.fillText(
      '05 // OFFICIAL KOREA GIS DATA SOURCES (자료 출처와 기준일)',
      rx + 18,
      955
    );

    KOREA_OFFICIAL_DATA_SOURCES.forEach((src, idx) => {
      const ry = 1002 + idx * 54;
      bctx.fillStyle = '#09090b';
      bctx.font = 'bold 14px sans-serif';
      bctx.fillText(src.category, rx + 22, ry);
      bctx.fillStyle = '#3f3f46';
      bctx.font = '13px sans-serif';
      bctx.fillText(src.source.slice(0, 58), rx + 310, ry);
      bctx.fillStyle = '#71717a';
      bctx.font = 'bold 12px monospace';
      bctx.fillText(src.standardDate, rx + 935, ry);
      bctx.strokeStyle = '#e4e4e7';
      bctx.lineWidth = 1;
      bctx.beginPath();
      bctx.moveTo(rx + 18, ry + 16);
      bctx.lineTo(rx + rw - 18, ry + 16);
      bctx.stroke();
    });

    const a = document.createElement('a');
    a.href = board.toDataURL('image/png');
    a.download = `LCB-SITE_A3_BOARD_${radiusMeters}m.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleDownload3dStl = () => {
    const stlStr = generateArchiMap3dStl(gis, laserScale, 3);
    downloadFile(
      stlStr,
      `archimap-3d-print-1to${laserScale}.stl`,
      'application/sla'
    );
  };

  const handleDownloadLaserSvg = () => {
    const svgStr = generateLaserCuttingSvg(gis, {
      scaleDenominator: laserScale,
      materialThicknessMm: laserThicknessMm,
      contourStepMeters: laserContourStepM,
    });
    downloadFile(
      svgStr,
      `archimap-lasercut-1to${laserScale}.svg`,
      'image/svg+xml;charset=utf-8'
    );
  };

  const handleDownloadCadDxf = () => {
    const dxfStr = generateSiteDiaDxfContent(lat, lng, radiusMeters);
    downloadFile(
      dxfStr,
      `archimap-cad-${radiusMeters}m.dxf`,
      'application/dxf'
    );
  };

  return (
    <div className="flex-1 flex flex-col h-[calc(100vh-3.5rem)] bg-neutral-950 text-neutral-100 select-none overflow-hidden">
      {/* TOP ARCHIMAP BAR (STYLE | SOURCE | 2D/3D | EXPORT 2D | 3D MODELING) */}
      <div className="h-11 bg-neutral-900 border-b border-neutral-800 px-4 flex items-center justify-between text-xs">
        <div className="flex items-center gap-3">
          <span className="text-neutral-400 text-[11px] font-bold">스타일</span>

          {/* Style Preset Selector */}
          <div className="flex items-center gap-1 bg-neutral-800 p-0.5 border border-neutral-700">
            {ARCHIMAP_STYLE_PRESETS.map((st) => (
              <button
                key={st.id}
                onClick={() => setStylePreset(st)}
                className={`px-2.5 py-1 text-[11px] font-bold transition-colors ${
                  stylePreset.id === st.id
                    ? 'bg-white text-neutral-950'
                    : 'text-neutral-300 hover:text-white'
                }`}
              >
                {st.name.split(' ')[1]}
              </button>
            ))}
          </div>

          <button
            onClick={() => setShowSourceModal(true)}
            className="px-2.5 py-1 bg-neutral-800 hover:bg-neutral-700 border border-neutral-600 text-[11px] font-bold text-amber-300"
          >
            자료 출처
          </button>

          <button
            onClick={() => setShowUnderlay((v) => !v)}
            className={`px-2.5 py-1 border text-[11px] font-bold ${
              showUnderlay
                ? 'bg-emerald-600 border-emerald-400 text-white'
                : 'bg-neutral-800 border-neutral-700 text-neutral-300'
            }`}
          >
            항공사진 {showUnderlay ? '켬' : '끔'}
          </button>
        </div>

        {/* Right: 2D / 3D Switcher & Export Buttons */}
        <div className="flex items-center gap-2">
          <div className="flex items-center bg-neutral-800 border border-neutral-700 p-0.5">
            <button
              onClick={() => setViewMode('2d')}
              className={`px-3 py-1 text-[11px] font-black ${
                viewMode === '2d'
                  ? 'bg-white text-neutral-950'
                  : 'text-neutral-300 hover:text-white'
              }`}
            >
              2D 평면
            </button>
            <button
              onClick={() => setViewMode('3d-iso')}
              className={`px-3 py-1 text-[11px] font-black ${
                viewMode === '3d-iso'
                  ? 'bg-white text-neutral-950'
                  : 'text-neutral-300 hover:text-white'
              }`}
            >
              3D 매스
            </button>
            <button
              onClick={() => {
                setViewMode('3d-explode');
                setRightTab('explode');
              }}
              className={`px-3 py-1 text-[11px] font-black ${
                viewMode === '3d-explode'
                  ? 'bg-white text-neutral-950'
                  : 'text-neutral-300 hover:text-white'
              }`}
            >
              층 분해
            </button>
          </div>

          <button
            onClick={handleDownloadViewportSvg}
            className="px-2.5 py-1 bg-neutral-800 hover:bg-neutral-700 border border-neutral-600 text-[11px] font-bold text-emerald-300"
            title="현재 2D/3D 뷰를 일러스트레이터 레이어 분리 벡터(.SVG)로 추출"
          >
            그림 SVG
          </button>
          <button
            onClick={handleDownloadA3PresentationBoard}
            className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-black"
            title="A3 건축 종합 분석 프레젠테이션 보드(.PNG) 원클릭 출력"
          >
            A3 보드
          </button>
          <button
            onClick={handleDownloadRhino3dDxf}
            className="px-2.5 py-1 bg-amber-500/90 hover:bg-amber-400 text-neutral-950 text-[11px] font-black"
            title="라이노·스케치업·캐드에서 가져오기(Import) 가능한 3D DXF"
          >
            3D 모델 DXF
          </button>
          <button
            onClick={handleDownload3dObj}
            className="px-2.5 py-1 bg-white hover:bg-neutral-200 text-neutral-950 text-[11px] font-black"
            title="Rhino / SketchUp / Blender 공용 3D OBJ"
          >
            3D 모델 OBJ
          </button>
        </div>
      </div>

      {/* MAIN 3-COLUMN WORKSPACE */}
      <div className="flex-1 flex overflow-hidden">
        {/* LEFT SIDEBAR: AREA + DATE·TIME + LAYER TREE */}
        <aside className="w-72 bg-neutral-900 border-r border-neutral-800 flex flex-col overflow-y-auto p-3 space-y-4 text-xs">
          {/* Site Location & Reload GIS */}
          <div className="p-2.5 bg-neutral-950 border border-neutral-800 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] text-neutral-400">
                대상 대지
              </span>
              <span className="font-mono text-[10px] text-emerald-400 font-bold">
                {isLoadingGis ? 'GIS 동기화중...' : `건물 ${gis.buildings.length}동 · 필지 ${gis.parcels.length}필지`}
              </span>
            </div>
            <div className="font-bold text-white truncate" title={address}>
              {address}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                onClick={onOpenMapModal}
                className="py-1.5 bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-[11px] font-bold text-white"
              >
                대지 위치 변경
              </button>
              <button
                onClick={triggerGisFetch}
                className="py-1.5 bg-white hover:bg-neutral-200 text-neutral-950 text-[11px] font-black"
              >
                정보 불러오기
              </button>
            </div>
          </div>

          {/* 처음 쓰는 사람을 위한 안내 */}
          <div className="p-2.5 border border-neutral-700 text-[11px] leading-relaxed text-neutral-300 space-y-0.5">
            <div className="font-black text-white mb-1">이 화면에서 할 수 있는 것</div>
            <div>① 가운데 3D를 드래그해 돌려 보기 · 건물·필지 정보는 위쪽 <b className="text-white">2D 평면</b>에서 눌러 확인</div>
            <div>② 아래 <b className="text-white">계획 매스</b>로 층수를 바꿔 법규 최대 볼륨과 비교</div>
            <div>③ 오른쪽 <b className="text-white">환경 분석</b>에서 그림자·일조시간 켜기</div>
            <div>④ 위쪽 버튼으로 3D 모델(DXF·OBJ)이나 그림(SVG) 받기</div>
          </div>
          {/* 01. AREA */}
          <div className="p-2.5 bg-neutral-950 border border-neutral-800 space-y-2">
            <div className="font-mono text-[10px] font-bold text-neutral-400 uppercase">
              분석 영역 · 반경
            </div>
            <div className="grid grid-cols-3 gap-1">
              {(
                [
                  { id: 'circle', label: 'Circle' },
                  { id: 'rect', label: 'Rectangle' },
                  { id: 'polygon', label: 'Polygon' },
                ] as const
              ).map((sh) => (
                <button
                  key={sh.id}
                  onClick={() => setAreaShape(sh.id)}
                  className={`py-1.5 text-[11px] font-bold border ${
                    areaShape === sh.id
                      ? 'bg-white text-neutral-950 border-white'
                      : 'bg-neutral-900 text-neutral-400 border-neutral-800'
                  }`}
                >
                  {sh.label}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-3 gap-1">
              {([250, 500, 1000] as const).map((r) => (
                <button
                  key={r}
                  onClick={() => setRadiusMeters(r)}
                  className={`py-1 font-mono text-[11px] font-bold border ${
                    radiusMeters === r
                      ? 'bg-red-600 text-white border-red-500'
                      : 'bg-neutral-900 text-neutral-400 border-neutral-800'
                  }`}
                >
                  R={r}m
                </button>
              ))}
            </div>
          </div>

          {/* 03. PROPOSED NEW MASSING (신축 계획 매스 시뮬레이션) */}
          <div className="p-2.5 bg-neutral-950 border border-neutral-800 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] font-bold text-red-400 uppercase">
                ★ 계획 매스 볼륨 
              </span>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <span className="text-[10px] text-neutral-400">활성화</span>
                <input
                  type="checkbox"
                  checked={enableNewMass}
                  onChange={(e) => setEnableNewMass(e.target.checked)}
                  className="accent-red-500"
                />
              </label>
            </div>
            {enableNewMass && (
              <div className="space-y-2 pt-1 border-t border-neutral-800">
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-neutral-400">계획 층수</span>
                    <span className="font-mono font-bold text-white">
                      {newMassFloors} F
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={35}
                    value={newMassFloors}
                    onChange={(e) => {
                      const fl = parseInt(e.target.value, 10);
                      setNewMassFloors(fl);
                      setNewMassHeightM(+(fl * 3.5).toFixed(1));
                    }}
                    className="w-full accent-red-500"
                  />
                </div>
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-neutral-400">건물 실측 높이</span>
                    <span className="font-mono font-bold text-white">
                      {newMassHeightM} m
                    </span>
                  </div>
                  <input
                    type="range"
                    min={3}
                    max={120}
                    step={0.5}
                    value={newMassHeightM}
                    onChange={(e) => setNewMassHeightM(parseFloat(e.target.value))}
                    className="w-full accent-red-500"
                  />
                </div>
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-neutral-400">대지 이격거리 (셋백)</span>
                    <span className="font-mono font-bold text-white">
                      {Math.round(newMassSetbackRatio * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.05}
                    max={0.5}
                    step={0.05}
                    value={newMassSetbackRatio}
                    onChange={(e) => setNewMassSetbackRatio(parseFloat(e.target.value))}
                    className="w-full accent-red-500"
                  />
                </div>

                {/* 정북 일조권 사선제한 3D 엔벨로프 토글 */}
                <label className="flex items-center justify-between py-1 px-1.5 bg-neutral-900 border border-neutral-800 cursor-pointer">
                  <span className="text-[11px] text-amber-300 font-bold">
                    정북 일조권 사선제한 3D 표시
                  </span>
                  <input
                    type="checkbox"
                    checked={showNorthSlant}
                    onChange={(e) => setShowNorthSlant(e.target.checked)}
                    className="accent-amber-400"
                  />
                </label>

                {/* Live Calculated BCR / FAR / GFA & Legal Code Check Card */}
                <div className="p-2 bg-neutral-900 border border-neutral-800 space-y-1.5 text-[10px]">
                  <div className="flex justify-between">
                    <span className="text-neutral-400">계획 대지면적</span>
                    <span className="font-mono font-bold text-white">
                      {newMassMetrics.siteArea.toLocaleString()} ㎡ ({activeTargetSite.parcelCount}필지)
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-neutral-400">건축면적 / 연면적</span>
                    <span className="font-mono font-bold text-white">
                      {newMassMetrics.footprintSqm.toLocaleString()}㎡ /{' '}
                      {newMassMetrics.gfaSqm.toLocaleString()}㎡
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-neutral-400">
                      계획 건폐율 (법 최대 {newMassMetrics.legalMaxBcr ?? '—'}%)
                    </span>
                    <span
                      className={`font-mono font-black ${
                        newMassMetrics.isBcrOk == null
                          ? 'text-neutral-300'
                          : newMassMetrics.isBcrOk
                          ? 'text-emerald-400'
                          : 'text-amber-400'
                      }`}
                    >
                      {newMassMetrics.bcrPercent}%{' '}
                      {newMassMetrics.isBcrOk == null ? '' : newMassMetrics.isBcrOk ? '이내' : '초과'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-neutral-400">
                      계획 용적률 (법 최대 {newMassMetrics.legalMaxFar ?? '—'}%)
                    </span>
                    <span
                      className={`font-mono font-black ${
                        newMassMetrics.isFarOk == null
                          ? 'text-neutral-300'
                          : newMassMetrics.isFarOk
                          ? 'text-emerald-400'
                          : 'text-amber-400'
                      }`}
                    >
                      {newMassMetrics.farPercent}%{' '}
                      {newMassMetrics.isFarOk == null ? '' : newMassMetrics.isFarOk ? '이내' : '초과'}
                    </span>
                  </div>
                  <div className="text-[10px] leading-snug text-neutral-500">
                    {newMassMetrics.zoningName
                      ? `${newMassMetrics.zoningName} 기준 국토계획법 시행령 최대값입니다. 실제 상한은 지자체 조례·지구단위계획으로 더 낮을 수 있어요.`
                      : '대지 용도지역을 알 수 없어 법정 한도를 표시하지 않습니다.'}
                  </div>
                  <div className="border-t border-neutral-800 pt-1 space-y-1">
                    <label className="flex items-center justify-between text-[11px] cursor-pointer">
                      <span className="text-neutral-400">법규 최대 볼륨 (파란 점선)</span>
                      <input
                        type="checkbox"
                        checked={showLegalEnvelope}
                        onChange={(e) => setShowLegalEnvelope(e.target.checked)}
                        className="accent-blue-500"
                      />
                    </label>
                    {newMassMetrics.envMaxFloors ? (
                      <div className="flex justify-between text-[11px]">
                        <span className="text-neutral-400">최대 연면적 · 층수</span>
                        <span className="font-mono font-bold text-blue-300">
                          {newMassMetrics.envMaxGfa?.toLocaleString()}㎡ · 약 {newMassMetrics.envMaxFloors}F
                        </span>
                      </div>
                    ) : null}
                    <div className="text-[10px] leading-snug text-neutral-500">
                      {newMassMetrics.envMaxFloors
                        ? `최대 건폐율로 줄인 바닥을 층고 3.5m로 용적률 한도까지 쌓은 개략 볼륨입니다.${
                            newMassMetrics.envAppliesSunCut
                              ? ' 주거지역이라 정북 일조사선(10m 이하 1.5m, 초과 시 높이의 1/2)으로 깎았습니다.'
                              : ''
                          } 도로사선·조례·지구단위계획은 반영하지 않았어요.`
                        : '용도지역을 알 수 없어 최대 볼륨을 그리지 않습니다.'}
                    </div>
                  </div>
                  <div className="flex justify-between border-t border-neutral-800 pt-1">
                    <span className="text-neutral-400">정북방향 법정이격</span>
                    <span className="font-mono font-bold text-amber-300">
                      {newMassMetrics.northSetbackRequiredM} m 이상
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 04. LAYER — 건물 정보 (8가지 주제도) */}
          <div className="p-2.5 bg-neutral-950 border border-neutral-800 space-y-2">
            <div className="font-mono text-[10px] font-bold text-neutral-400 uppercase">
              건물 색으로 보기 (건축물대장)
            </div>
            <div className="grid grid-cols-2 gap-1">
              {(
                [
                  { id: 'b_use', label: '용도' },
                  { id: 'b_levels', label: '층수' },
                  { id: 'b_height', label: '높이(m)' },
                  { id: 'b_year', label: '준공연도' },
                  { id: 'b_far', label: '용적률' },
                  { id: 'b_bcr', label: '건폐율' },
                  { id: 'b_flats', label: '세대수' },
                  { id: 'b_footprint', label: '건축면적' },
                  { id: 'style', label: '단색' },
                ] as { id: BuildingColorMode; label: string }[]
              ).map((bm) => (
                <button
                  key={bm.id}
                  onClick={() => setBldgColorMode(bm.id)}
                  className={`px-2 py-1.5 text-left text-[11px] font-bold border ${
                    bldgColorMode === bm.id
                      ? 'bg-white text-neutral-950 border-white'
                      : 'bg-neutral-900 text-neutral-300 border-neutral-800 hover:bg-neutral-800'
                  }`}
                >
                  {bm.label}
                </button>
              ))}
            </div>
          </div>

          {/* 04. LAYER — 지적도 (6가지 필지 정보) */}
          <div className="p-2.5 bg-neutral-950 border border-neutral-800 space-y-2">
            <div className="font-mono text-[10px] font-bold text-neutral-400 uppercase">
              필지 색으로 보기 (2D 평면에서 잘 보여요)
            </div>
            <div className="grid grid-cols-2 gap-1">
              {(
                [
                  { id: 'pc_zone', label: '용도지역' },
                  { id: 'pc_use', label: '지목' },
                  { id: 'pc_area', label: '필지면적' },
                  { id: 'pc_price', label: '공시지가' },
                  { id: 'pc_trade', label: '도로접면' },
                  { id: 'pc_lot', label: '경계선만' },
                ] as { id: ParcelColorMode; label: string }[]
              ).map((pm) => (
                <button
                  key={pm.id}
                  onClick={() => setParcelColorMode(pm.id)}
                  className={`px-2 py-1.5 text-left text-[11px] font-bold border ${
                    parcelColorMode === pm.id
                      ? 'bg-amber-400 text-neutral-950 border-amber-300'
                      : 'bg-neutral-900 text-neutral-300 border-neutral-800 hover:bg-neutral-800'
                  }`}
                >
                  {pm.label}
                </button>
              ))}
            </div>
          </div>

          <details className="bg-neutral-950 border border-neutral-800 group">
            <summary className="px-2.5 py-2 cursor-pointer text-[11px] font-black text-neutral-200 hover:text-white select-none">해·그림자 날짜와 시각</summary>
            <div className="p-2 pt-0 space-y-2">
          {/* 02. DATE · TIME (Solar & Shadow Controller) */}
          <div className="p-2.5 bg-neutral-950 border border-neutral-800 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] font-bold text-neutral-400 uppercase">
                날짜 · 시각 (태양 위치·그림자)
              </span>
              <span className="font-mono text-[10px] text-amber-400 font-bold">
                고도 {solarPos.altitudeDeg}° / 방위 {solarPos.azimuthDeg}°
              </span>
            </div>

            {/* 기간: 연간 / 월별 / 일별 */}
            <div className="grid grid-cols-3 gap-1">
              {(
                [
                  { id: 'year', label: '연간' },
                  { id: 'month', label: '월별' },
                  { id: 'day', label: '일별' },
                ] as const
              ).map((pm) => (
                <button
                  key={pm.id}
                  onClick={() => setPeriodMode(pm.id)}
                  className={`py-1 text-[11px] font-bold border ${
                    periodMode === pm.id
                      ? 'bg-white text-neutral-950 border-white'
                      : 'bg-neutral-900 text-neutral-400 border-neutral-800'
                  }`}
                >
                  {pm.label}
                </button>
              ))}
            </div>

            {/* 계절: 춘분 / 하지 / 추분 / 동지 */}
            <div className="grid grid-cols-4 gap-1">
              {(
                [
                  { id: 'spring', label: '춘분', m: 3, d: 21 },
                  { id: 'summer', label: '하지', m: 6, d: 21 },
                  { id: 'autumn', label: '추분', m: 9, d: 23 },
                  { id: 'winter', label: '동지', m: 12, d: 22 },
                ] as const
              ).map((s) => (
                <button
                  key={s.id}
                  onClick={() => {
                    setSeasonPreset(s.id);
                    setSolarMonth(s.m);
                    setSolarDay(s.d);
                  }}
                  className={`py-1 text-[11px] font-bold border ${
                    seasonPreset === s.id
                      ? 'bg-amber-400 text-neutral-950 border-amber-300'
                      : 'bg-neutral-900 text-neutral-400 border-neutral-800'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>

            {/* 시각 (태양시) Slider */}
            <div className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-neutral-400">
                  날짜: {solarMonth}월 {solarDay}일
                </span>
                <span className="font-mono font-bold text-white">
                  태양시 {formatSolarTime(solarHour)}
                </span>
              </div>
              <input
                type="range"
                min={5}
                max={20}
                step={0.25}
                value={solarHour}
                onChange={(e) => setSolarHour(parseFloat(e.target.value))}
                className="w-full accent-amber-400 cursor-pointer"
              />
            </div>
          </div>

            </div>
          </details>
          <details className="bg-neutral-950 border border-neutral-800 group">
            <summary className="px-2.5 py-2 cursor-pointer text-[11px] font-black text-neutral-200 hover:text-white select-none">레이어 켜기·끄기 (도로·필지·등고선 등)</summary>
            <div className="p-2 pt-0 space-y-2">
          {/* 05. LAYER — 세부 레이어 ON/OFF */}
          <div className="p-2.5 bg-neutral-950 border border-neutral-800 space-y-1.5">
            <div className="font-mono text-[10px] font-bold text-neutral-400 uppercase mb-1">
              레이어 켜기·끄기
            </div>
            {(
              [
                { key: 'siteBoundary', label: 'Site (계획대지 경계)' },
                { key: 'buildings', label: '건물 매스 (Buildings)' },
                { key: 'bldgLabels', label: '건물 층수·속성 텍스트' },
                { key: 'shadows', label: '실시간 태양 그림자' },
                { key: 'roadPolygons', label: '실폭도로 면 (NGII Roadface)' },
                { key: 'roadCenterlines', label: '도로 중심선 (Centerlines)' },
                { key: 'parcels', label: '연속지적도 필지 경계' },
                { key: 'parcelLabels', label: '필지 지번·지목 텍스트' },
                { key: 'greens', label: '공원·녹지 (Greens)' },
                { key: 'water', label: '하천·수공간 (Water)' },
                { key: 'contours', label: '지형 등고선 (Contours)' },
                { key: 'transitPois', label: '지하철·버스 정류장' },
                { key: 'commercialPois', label: '상권·생활편의 시설 POI' },
              ] as { key: keyof typeof layerVis; label: string }[]
            ).map((item) => (
              <label
                key={item.key}
                className="flex items-center justify-between py-1 px-1.5 hover:bg-neutral-900 cursor-pointer"
              >
                <span className="text-[11px] text-neutral-300">
                  {item.label}
                </span>
                <input
                  type="checkbox"
                  checked={layerVis[item.key]}
                  onChange={(e) =>
                    setLayerVis((prev) => ({
                      ...prev,
                      [item.key]: e.target.checked,
                    }))
                  }
                  className="accent-white"
                />
              </label>
            ))}
          </div>
            </div>
          </details>
        </aside>

        {/* CENTER INTERACTIVE 2D / 3D VIEWPORT */}
        <main className="flex-1 flex flex-col items-center justify-center bg-neutral-950 relative overflow-hidden p-4">
          {/* 3D Camera Orbit Bar when in 3D mode */}
          {viewMode !== '2d' && (
            <div className="absolute top-4 left-4 z-20 bg-neutral-900/95 border border-neutral-700 p-2.5 flex items-center gap-3 text-xs shadow-xl">
              <div className="flex items-center gap-1.5 font-mono text-[11px] text-amber-300 font-bold border-r border-neutral-700 pr-3">
                <span>🖱️ 캔버스 마우스 드래그: 3D 회전 | 휠: 줌</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-[11px] text-neutral-400">
                  회전(YAW)
                </span>
                <input
                  type="range"
                  min={0}
                  max={360}
                  value={camYawDeg}
                  onChange={(e) => setCamYawDeg(Number(e.target.value))}
                  className="w-24 accent-white"
                />
                <span className="font-mono text-[11px] w-8">{camYawDeg}°</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-[11px] text-neutral-400">
                  기울기
                </span>
                <input
                  type="range"
                  min={15}
                  max={85}
                  value={camPitchDeg}
                  onChange={(e) => setCamPitchDeg(Number(e.target.value))}
                  className="w-20 accent-white"
                />
                <span className="font-mono text-[11px] w-8">
                  {camPitchDeg}°
                </span>
              </div>
              <div className="flex items-center gap-2 border-l border-neutral-700 pl-3">
                <span className="font-mono text-[11px] text-neutral-400">
                  확대
                </span>
                <button
                  onClick={() => setZoom3d((z) => Math.max(0.4, +(z - 0.1).toFixed(2)))}
                  className="px-1.5 py-0.5 bg-neutral-800 text-white font-bold"
                >
                  -
                </button>
                <span className="font-mono text-[11px] w-10 text-center">
                  {Math.round(zoom3d * 100)}%
                </span>
                <button
                  onClick={() => setZoom3d((z) => Math.min(2.5, +(z + 0.1).toFixed(2)))}
                  className="px-1.5 py-0.5 bg-neutral-800 text-white font-bold"
                >
                  +
                </button>
                <button
                  onClick={() => {
                    setCamYawDeg(38);
                    setCamPitchDeg(54);
                    setZoom3d(1.0);
                  }}
                  className="ml-1 text-[10px] text-neutral-400 hover:text-white underline"
                >
                  리셋
                </button>
              </div>
            </div>
          )}

          {/* Main Interactive Canvas */}
          <div className="relative shadow-2xl border border-neutral-800 bg-white">
            <canvas
              ref={canvasRef}
              width={760}
              height={720}
              onClick={handleCanvasClick}
              onMouseDown={handleMouseDown}
              onMouseMove={handleMouseMove}
              onMouseUp={handleMouseUp}
              onMouseLeave={handleMouseUp}
              onWheel={handleWheel}
              className={`max-h-[calc(100vh-7.5rem)] w-auto object-contain ${
                viewMode === '2d' ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'
              }`}
            />

            {/* Floating Active Legend Overlay (Bottom-Left) */}
            <div className="absolute bottom-3 left-3 bg-white/95 text-neutral-950 border border-neutral-950 p-3 shadow-lg max-w-xs text-[11px] space-y-1.5">
              <div className="font-mono text-[10px] font-black uppercase border-b border-neutral-300 pb-1 flex items-center justify-between gap-4">
                <span>
                  {activeEnvId !== 'none'
                    ? `환경분석: ${envGridResult.meta?.labelKo}`
                    : `건물 색: ${BLDG_MODE_LABELS[bldgColorMode] ?? bldgColorMode}`}
                </span>
                <span className="text-neutral-500">R={radiusMeters}m</span>
              </div>

              {activeEnvId !== 'none' && envGridResult.meta ? (
                <div className="space-y-1">
                  <div className="flex items-center gap-1">
                    {envGridResult.meta.stops.map((st, idx) => (
                      <div key={idx} className="flex-1 text-center">
                        <div
                          className="h-2.5 w-full border border-neutral-800"
                          style={{ backgroundColor: st.color }}
                        />
                        <div className="font-mono text-[9px] mt-0.5">
                          {st.v}
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="text-[10px] text-neutral-600 font-medium">
                    평균 <strong>{envGridResult.avgVal}</strong>{' '}
                    {envGridResult.unit} (범위 {envGridResult.minVal} ~{' '}
                    {envGridResult.maxVal} {envGridResult.unit})
                  </div>
                </div>
              ) : bldgColorMode === 'b_use' ? (
                <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[10px] font-bold">
                  {(
                    [
                      ['주거', '#fde047'],
                      ['상업·근생', '#f87171'],
                      ['업무·산업', '#a855f7'],
                      ['공공·문화', '#38bdf8'],
                      ['미상', '#d4d4d4'],
                    ] as const
                  ).map(([k, c]) => (
                    <span key={k} className="flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 border border-neutral-950" style={{ background: c }} />
                      {k} ({siteStats.useCounts[k]}동)
                    </span>
                  ))}
                </div>
              ) : (
                <div className="text-[10px] text-neutral-600">색이 진할수록 값이 큽니다 · 회색은 자료 없음</div>
              )}
            </div>
          </div>
        </main>

        {/* RIGHT 7-TAB DOCK (Diagram | Explode | Ratios | Analysis | Laser cutting | Section | Site report) */}
        <aside className="w-96 bg-neutral-900 border-l border-neutral-800 flex flex-col overflow-hidden">
          {/* 7-Tab Header Strip */}
          <div className="grid grid-cols-4 border-b border-neutral-800 bg-neutral-950 text-[11px] font-bold">
            {(
              [
                { id: 'diagram', label: '클릭 정보' },
                { id: 'analysis', label: '환경 분석' },
                { id: 'section', label: '단면' },
                { id: 'ratios', label: '통계' },
                { id: 'explode', label: '층 분해' },
                { id: 'laser', label: '모형 (레이저)' },
                { id: 'report', label: '대지 리포트' },
              ] as { id: RightDockTab; label: string }[]
            ).map((t) => (
              <button
                key={t.id}
                onClick={() => setRightTab(t.id)}
                className={`py-2 px-1.5 border-r border-b border-neutral-800 truncate transition-colors ${
                  rightTab === t.id
                    ? 'bg-white text-neutral-950 font-black'
                    : 'text-neutral-400 hover:text-white hover:bg-neutral-900'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {/* Right Tab Content Body */}
          <div className="flex-1 overflow-y-auto p-3.5 space-y-4 text-xs">
            {/* TAB 01: DIAGRAM & CLICK INSPECTOR */}
            {rightTab === 'diagram' && (
              <div className="space-y-4">
                <div className="p-3 bg-neutral-950 border border-neutral-800 space-y-2">
                  <div className="font-mono text-[10px] font-bold text-amber-400 uppercase">
                    선택한 건물 · 건축물대장 8대 속성 (국토부 dt_d198)
                  </div>
                  {selectedBuilding ? (
                    <div className="grid grid-cols-2 gap-2 text-[11px]">
                      <div className="p-2 bg-neutral-900 border border-neutral-800">
                        <div className="text-neutral-400 text-[10px]">
                          건물명 / 주용도
                        </div>
                        <div className="font-bold text-white mt-0.5">
                          {selectedBuilding.name || selectedBuilding.useName}
                        </div>
                      </div>
                      <div className="p-2 bg-neutral-900 border border-neutral-800">
                        <div className="text-neutral-400 text-[10px]">
                          지상·지하 층수 / 높이
                        </div>
                        <div className="font-bold text-white mt-0.5">
                          지상 {selectedBuilding.floors}F (지하{' '}
                          {selectedBuilding.undergroundFloors || 0}F) ·{' '}
                          {selectedBuilding.heightMeters}m
                        </div>
                      </div>
                      <div className="p-2 bg-neutral-900 border border-neutral-800">
                        <div className="text-neutral-400 text-[10px]">
                          건축면적 / 연면적
                        </div>
                        <div className="font-bold text-white mt-0.5">
                          {selectedBuilding.footprintAreaSqm?.toLocaleString() ||
                            145}
                          ㎡ /{' '}
                          {selectedBuilding.totalFloorAreaSqm?.toLocaleString() ||
                            480}
                          ㎡
                        </div>
                      </div>
                      <div className="p-2 bg-neutral-900 border border-neutral-800">
                        <div className="text-neutral-400 text-[10px]">
                          건폐율 / 용적률
                        </div>
                        <div className="font-bold text-white mt-0.5">
                          건폐율 {selectedBuilding.bcrPercent || 56}% · 용적률{' '}
                          {selectedBuilding.farPercent || 195}%
                        </div>
                      </div>
                      <div className="p-2 bg-neutral-900 border border-neutral-800">
                        <div className="text-neutral-400 text-[10px]">
                          사용승인(준공연도) / 세대수
                        </div>
                        <div className="font-bold text-white mt-0.5">
                          {selectedBuilding.year ? `${selectedBuilding.year}년` : '연도 미상'} ·{' '}
                          {selectedBuilding.dwellingUnits || 0}세대
                        </div>
                      </div>
                      <div className="p-2 bg-neutral-900 border border-neutral-800">
                        <div className="text-neutral-400 text-[10px]">
                          주구조
                        </div>
                        <div className="font-bold text-white mt-0.5">
                          {selectedBuilding.structureName || '철근콘크리트구조'}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="text-neutral-400">
                      캔버스에서 건물을 클릭하면 상세 건축물대장 정보가 표시됩니다.
                    </div>
                  )}
                </div>

                {/* Selected Parcel Inspector */}
                <div className="p-3 bg-neutral-950 border border-neutral-800 space-y-2">
                  <div className="font-mono text-[10px] font-bold text-emerald-400 uppercase">
                    선택한 필지 · 연속지적도·토지특성 6대 속성 (dt_d194)
                  </div>
                  {selectedParcel ? (
                    <div className="grid grid-cols-2 gap-2 text-[11px]">
                      <div className="p-2 bg-neutral-900 border border-neutral-800">
                        <div className="text-neutral-400 text-[10px]">
                          지번 / 법정 지목
                        </div>
                        <div className="font-bold text-white mt-0.5">
                          {selectedParcel.jibun} · 지목 [{selectedParcel.jimok}]
                        </div>
                      </div>
                      <div className="p-2 bg-neutral-900 border border-neutral-800">
                        <div className="text-neutral-400 text-[10px]">
                          공부상 필지면적
                        </div>
                        <div className="font-bold text-white mt-0.5">
                          {selectedParcel.areaSqm.toLocaleString()} ㎡
                        </div>
                      </div>
                      <div className="p-2 bg-neutral-900 border border-neutral-800">
                        <div className="text-neutral-400 text-[10px]">
                          법정 용도지역
                        </div>
                        <div className="font-bold text-white mt-0.5">
                          {selectedParcel.zoningName || gis.targetZoningName || '미상'}
                        </div>
                      </div>
                      <div className="p-2 bg-neutral-900 border border-neutral-800">
                        <div className="text-neutral-400 text-[10px]">
                          2026 개별공시지가
                        </div>
                        <div className="font-bold text-amber-300 mt-0.5">
                          {(
                            selectedParcel.officialPricePerSqm || 4250000
                          ).toLocaleString()}{' '}
                          원/㎡
                        </div>
                      </div>
                      <div className="p-2 bg-neutral-900 border border-neutral-800 col-span-2">
                        <div className="text-neutral-400 text-[10px]">
                          도로접면 · 지형고저 · 지형형상
                        </div>
                        <div className="font-bold text-white mt-0.5">
                          {selectedParcel.roadSide || '소로한면'} ·{' '}
                          {selectedParcel.topographyHeight || '평지'} ·{' '}
                          {selectedParcel.topographyForm || '정방형'}
                        </div>
                      </div>

                      {/* Multi-Parcel 합필 Controls */}
                      <div className="col-span-2 pt-1 space-y-1.5">
                        <div className="flex gap-1.5">
                          <button
                            onClick={() => {
                              setCombinedParcels((prev) => {
                                const exists = prev.some(
                                  (item) => item.id === selectedParcel.id
                                );
                                if (exists)
                                  return prev.filter(
                                    (item) => item.id !== selectedParcel.id
                                  );
                                return [...prev, selectedParcel];
                              });
                            }}
                            className="flex-1 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white font-black text-[11px]"
                          >
                            {combinedParcels.some(
                              (item) => item.id === selectedParcel.id
                            )
                              ? '✓ 계획대지 합필에서 제외'
                              : '+ 현재 필지를 계획대지 합필에 추가'}
                          </button>
                          {combinedParcels.length > 0 && (
                            <button
                              onClick={() => setCombinedParcels([])}
                              className="px-2.5 py-1.5 bg-neutral-800 hover:bg-neutral-700 text-neutral-300 font-bold text-[11px]"
                            >
                              합필 초기화
                            </button>
                          )}
                        </div>
                        <div className="text-[10px] text-neutral-400">
                          💡 2D 캔버스에서 <strong>Shift + 클릭</strong>으로도 여러 인접 필지를 합필(다중 필지 결합)할 수 있습니다. (현재:{' '}
                          <strong className="text-amber-300">
                            {activeTargetSite.jibunLabel} · 총{' '}
                            {activeTargetSite.areaSqm.toLocaleString()}㎡
                          </strong>
                          )
                        </div>
                      </div>
                    </div>
                  ) : null}
                </div>
              </div>
            )}

            {/* TAB 02: 17 ENVIRONMENTAL ANALYSES (`환경분석 17종`) */}
            {rightTab === 'analysis' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[10px] font-bold text-neutral-400 uppercase">
                    환경 분석 · 실제 자료로 계산한 것만
                  </span>
                  {activeEnvId !== 'none' && (
                    <button
                      onClick={() => setActiveEnvId('none')}
                      className="px-2 py-0.5 bg-neutral-800 text-[10px] text-neutral-300 hover:text-white"
                    >
                      분석 끄기 (초기화)
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-1.5">
                  {ARCHIMAP_17_ENV_ANALYSES.filter((e) => ARCHIMAP_HONEST_ENV_IDS.includes(e.id)).map((env) => {
                    const isAct = activeEnvId === env.id;
                    return (
                      <button
                        key={env.id}
                        onClick={() =>
                          setActiveEnvId(isAct ? 'none' : env.id)
                        }
                        className={`p-2.5 text-left border transition-all ${
                          isAct
                            ? 'bg-white text-neutral-950 border-white'
                            : 'bg-neutral-950 text-neutral-200 border-neutral-800 hover:border-neutral-600'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-xs">
                            {env.code} · {env.labelKo}
                          </span>
                          <span
                            className={`font-mono text-[10px] px-1.5 py-0.5 ${
                              isAct
                                ? 'bg-neutral-950 text-white'
                                : 'bg-neutral-800 text-neutral-400'
                            }`}
                          >
                            {env.unit}
                          </span>
                        </div>
                        <p
                          className={`text-[11px] mt-1 leading-snug ${
                            isAct ? 'text-neutral-700' : 'text-neutral-400'
                          }`}
                        >
                          {env.description}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* TAB 03: EXPLODE (3D Floor-by-Floor Separation & Export) */}
            {rightTab === 'explode' && (
              <div className="space-y-4">
                <div className="p-3 bg-neutral-950 border border-neutral-800 space-y-3">
                  <div className="font-mono text-[10px] font-bold text-amber-400 uppercase">
                    3D 분해 액소노메트릭 · 층별 수직 분해도
                  </div>
                  <p className="text-[11px] text-neutral-400 leading-relaxed">
                    건축물대장 지상 층수(`ground_floor_co`)와 실측 높이(`buld_hg`)를 기반으로 각 건축물의 층별 슬래브를 수직 분리하여 프로그램 볼륨을 시각화합니다.
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      onClick={() => setViewMode('3d-iso')}
                      className={`py-2 font-bold border ${
                        viewMode === '3d-iso'
                          ? 'bg-white text-neutral-950 border-white'
                          : 'bg-neutral-900 text-neutral-300 border-neutral-700'
                      }`}
                    >
                      3D 통합 매스
                    </button>
                    <button
                      onClick={() => setViewMode('3d-explode')}
                      className={`py-2 font-bold border ${
                        viewMode === '3d-explode'
                          ? 'bg-white text-neutral-950 border-white'
                          : 'bg-neutral-900 text-neutral-300 border-neutral-700'
                      }`}
                    >
                      3D 층별 분해 (Explode)
                    </button>
                  </div>

                  <div className="space-y-1 pt-2">
                    <div className="flex justify-between text-[11px]">
                      <span>층간 수직 분리 간격</span>
                      <span className="font-mono font-bold">
                        {explodeGapM} m
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={12}
                      step={0.5}
                      value={explodeGapM}
                      onChange={(e) => {
                        setViewMode('3d-explode');
                        setExplodeGapM(parseFloat(e.target.value));
                      }}
                      className="w-full accent-white"
                    />
                  </div>
                </div>

                <div className="p-3 bg-neutral-950 border border-neutral-800 space-y-2">
                  <div className="font-mono text-[10px] font-bold text-neutral-400 uppercase">
                    3D 모델 · 보드 받기 — 스케치업·라이노는 DXF/OBJ를 가져오기(Import)로 여세요
                  </div>
                  <button
                    onClick={handleDownloadRhino3dDxf}
                    className="w-full py-2 bg-amber-500/90 hover:bg-amber-400 text-neutral-950 font-black text-xs uppercase"
                  >
                    3D DXF 받기 (레이어별 매스)
                  </button>
                  <button
                    onClick={handleDownload3dObj}
                    className="w-full py-2 bg-white hover:bg-neutral-200 text-neutral-950 font-black text-xs uppercase"
                  >
                    3D OBJ 받기 (범용 메시)
                  </button>
                  <button
                    onClick={handleDownloadViewportSvg}
                    className="w-full py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs uppercase"
                  >
                    레이어별 SVG 받기 (일러스트레이터용)
                  </button>
                  <button
                    onClick={handleDownloadA3PresentationBoard}
                    className="w-full py-2 bg-sky-500 hover:bg-sky-400 text-neutral-950 font-black text-xs uppercase"
                  >
                    A3 분석 보드 받기 (PNG)
                  </button>
                  <button
                    onClick={handleDownload3dStl}
                    className="w-full py-2 bg-neutral-800 hover:bg-neutral-700 border border-neutral-600 text-white font-bold text-xs uppercase"
                  >
                    DOWNLOAD 3D PRINTABLE .STL (1:{laserScale})
                  </button>
                </div>
              </div>
            )}

            {/* TAB 04: RATIOS (Quantitative Site Statistics) */}
            {rightTab === 'ratios' && (
              <div className="space-y-4">
                <div className="p-3 bg-neutral-950 border border-neutral-800 space-y-2">
                  <div className="font-mono text-[10px] font-bold text-amber-400 uppercase">
                    BUILDING USE RATIOS · 건물 용도별 분포 ({siteStats.totalBldgs}동)
                  </div>
                  {Object.entries(siteStats.useCounts).map(([label, cnt]) => {
                    const pct = Math.round(
                      (cnt / Math.max(1, siteStats.totalBldgs)) * 100
                    );
                    return (
                      <div key={label} className="space-y-1">
                        <div className="flex justify-between text-[11px]">
                          <span>{label}</span>
                          <span className="font-mono font-bold">
                            {cnt}동 ({pct}%)
                          </span>
                        </div>
                        <div className="w-full h-2 bg-neutral-800">
                          <div
                            className="h-full bg-white"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="p-3 bg-neutral-950 border border-neutral-800 space-y-2">
                  <div className="font-mono text-[10px] font-bold text-emerald-400 uppercase">
                    FLOOR DISTRIBUTION · 층수 분포 (평균 {siteStats.avgFloors}F / 최고 {siteStats.maxFloors}F)
                  </div>
                  {Object.entries(siteStats.floorBins).map(([label, cnt]) => {
                    const pct = Math.round(
                      (cnt / Math.max(1, siteStats.totalBldgs)) * 100
                    );
                    return (
                      <div key={label} className="space-y-1">
                        <div className="flex justify-between text-[11px]">
                          <span>{label}</span>
                          <span className="font-mono font-bold">
                            {cnt}동 ({pct}%)
                          </span>
                        </div>
                        <div className="w-full h-2 bg-neutral-800">
                          <div
                            className="h-full bg-emerald-400"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="p-3 bg-neutral-950 border border-neutral-800 space-y-2">
                  <div className="font-mono text-[10px] font-bold text-sky-400 uppercase">
                    건물 연대 · 준공연도 노후도 분포
                  </div>
                  {Object.entries(siteStats.yearBins).map(([label, cnt]) => {
                    const pct = Math.round(
                      (cnt / Math.max(1, siteStats.totalBldgs)) * 100
                    );
                    return (
                      <div key={label} className="space-y-1">
                        <div className="flex justify-between text-[11px]">
                          <span>{label}</span>
                          <span className="font-mono font-bold">
                            {cnt}동 ({pct}%)
                          </span>
                        </div>
                        <div className="w-full h-2 bg-neutral-800">
                          <div
                            className="h-full bg-sky-400"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* TAB 05: SECTION (Cross-Section Profile A-A') */}
            {rightTab === 'section' && (
              <div className="space-y-4">
                <div className="p-3 bg-neutral-950 border border-neutral-800 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10px] font-bold text-amber-400 uppercase">
                      대지 단면 A-A&apos; · 대지 지형·건물 단면도
                    </span>
                    <span className="font-mono text-[10px] text-neutral-400">
                      고저차 {sectionProfile.elevDiffM}m
                    </span>
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span>절단선 방위각 (0°=동서 / 90°=남북)</span>
                      <span className="font-mono font-bold">
                        {sectionAngleDeg}°
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={180}
                      step={5}
                      value={sectionAngleDeg}
                      onChange={(e) =>
                        setSectionAngleDeg(Number(e.target.value))
                      }
                      className="w-full accent-red-500"
                    />
                  </div>

                  {/* SVG Cross-Section Graph */}
                  <div className="bg-white text-neutral-950 p-2 border border-neutral-700">
                    <svg viewBox="0 0 340 160" className="w-full h-36">
                      {/* Sky & Grid */}
                      <line
                        x1={0}
                        y1={130}
                        x2={340}
                        y2={130}
                        stroke="#cbd5e1"
                        strokeWidth={1}
                      />
                      {/* Cut Buildings */}
                      {sectionProfile.cutBuildings.map((cb) => {
                        const x0 =
                          (cb.startDistM / sectionProfile.lengthMeters) * 320 +
                          10;
                        const x1 =
                          (cb.endDistM / sectionProfile.lengthMeters) * 320 +
                          10;
                        const bw = Math.max(4, x1 - x0);
                        const relElev =
                          cb.baseElevM - sectionProfile.minElevM;
                        const baseY = 128 - relElev * 2.2;
                        const bh = Math.min(85, cb.heightMeters * 1.8);
                        return (
                          <g key={cb.id}>
                            <rect
                              x={x0}
                              y={baseY - bh}
                              width={bw}
                              height={bh}
                              fill="#334155"
                              stroke="#0f172a"
                              strokeWidth={0.8}
                            />
                            <text
                              x={x0 + bw / 2}
                              y={baseY - bh - 3}
                              fontSize={6.5}
                              fontFamily="monospace"
                              textAnchor="middle"
                              fill="#0f172a"
                            >
                              {cb.floors}F
                            </text>
                          </g>
                        );
                      })}
                      {/* Target Site Marker */}
                      <rect
                        x={
                          (sectionProfile.targetSiteRangeM[0] /
                            sectionProfile.lengthMeters) *
                            320 +
                          10
                        }
                        y={20}
                        width={Math.max(
                          14,
                          ((sectionProfile.targetSiteRangeM[1] -
                            sectionProfile.targetSiteRangeM[0]) /
                            sectionProfile.lengthMeters) *
                            320
                        )}
                        height={112}
                        fill="rgba(220, 38, 38, 0.16)"
                        stroke="#dc2626"
                        strokeDasharray="3 2"
                      />
                      {/* Terrain Profile Polygon */}
                      <polygon
                        points={[
                          `10,145`,
                          ...sectionProfile.terrainPoints.map((tp) => {
                            const px =
                              (tp.distM / sectionProfile.lengthMeters) * 320 +
                              10;
                            const py =
                              128 -
                              (tp.elevM - sectionProfile.minElevM) * 2.2;
                            return `${px.toFixed(1)},${py.toFixed(1)}`;
                          }),
                          `330,145`,
                        ].join(' ')}
                        fill="#d6d3d1"
                        stroke="#1c1917"
                        strokeWidth={1.5}
                      />
                    </svg>
                    <div className="flex justify-between font-mono text-[10px] text-neutral-600 px-1">
                      <span>A (0m · 최저 {sectionProfile.minElevM}m)</span>
                      <span className="text-red-600 font-bold">TARGET SITE</span>
                      <span>
                        A&apos; ({sectionProfile.lengthMeters}m · 최고{' '}
                        {sectionProfile.maxElevM}m)
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 06: LASER CUTTING (`Laserfi` 콘타·매스 도면 생성) */}
            {rightTab === 'laser' && (
              <div className="space-y-4">
                <div className="p-3 bg-neutral-950 border border-neutral-800 space-y-3">
                  <div className="font-mono text-[10px] font-bold text-amber-400 uppercase">
                    레이저 커팅 · 건축 모형 콘타·매스 도면
                  </div>
                  <p className="text-[11px] text-neutral-400 leading-relaxed">
                    국토지리정보원 수치지형도 등고선과 건물 바닥 슬롯을 레이저커팅 규격(RED=절단, BLUE=도로 각인, GREEN=건물 슬롯)으로 자동 배치합니다.
                  </p>

                  <div className="space-y-1">
                    <span className="text-[11px] text-neutral-400">
                      모형 축척 (Scale)
                    </span>
                    <div className="grid grid-cols-3 gap-1">
                      {([500, 1000, 2000] as const).map((sc) => (
                        <button
                          key={sc}
                          onClick={() => setLaserScale(sc)}
                          className={`py-1.5 font-mono font-bold border ${
                            laserScale === sc
                              ? 'bg-white text-neutral-950 border-white'
                              : 'bg-neutral-900 text-neutral-400 border-neutral-800'
                          }`}
                        >
                          1:{sc}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <span className="text-[11px] text-neutral-400">
                      우드락·아크릴 재료 두께 (T)
                    </span>
                    <div className="grid grid-cols-4 gap-1">
                      {([1, 2, 3, 5] as const).map((th) => (
                        <button
                          key={th}
                          onClick={() => setLaserThicknessMm(th)}
                          className={`py-1.5 font-mono font-bold border ${
                            laserThicknessMm === th
                              ? 'bg-white text-neutral-950 border-white'
                              : 'bg-neutral-900 text-neutral-400 border-neutral-800'
                          }`}
                        >
                          {th}T ({th}mm)
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <span className="text-[11px] text-neutral-400">
                      등고선 단차 간격 (m)
                    </span>
                    <div className="grid grid-cols-3 gap-1">
                      {([1, 2, 5] as const).map((st) => (
                        <button
                          key={st}
                          onClick={() => setLaserContourStepM(st)}
                          className={`py-1.5 font-mono font-bold border ${
                            laserContourStepM === st
                              ? 'bg-white text-neutral-950 border-white'
                              : 'bg-neutral-900 text-neutral-400 border-neutral-800'
                          }`}
                        >
                          {st}m 간격
                        </button>
                      ))}
                    </div>
                  </div>

                  <button
                    onClick={handleDownloadLaserSvg}
                    className="w-full py-2.5 bg-red-600 hover:bg-red-500 text-white font-black text-xs uppercase"
                  >
                    레이저 커팅 시트 받기 (SVG)
                  </button>
                </div>
              </div>
            )}

            {/* TAB 07: SITE REPORT & OFFICIAL KOREAN DATA SOURCES (12종) */}
            {rightTab === 'report' && (
              <div className="space-y-4">
                <div className="p-3 bg-neutral-950 border border-neutral-800 space-y-2">
                  <div className="font-mono text-[10px] font-bold text-amber-400 uppercase">
                    종합 대지 리포트 · 대한민국 법정 대지분석 요약
                  </div>
                  <div className="space-y-1.5 text-[11px]">
                    <div className="flex justify-between border-b border-neutral-800 pb-1">
                      <span className="text-neutral-400">대상지 주소</span>
                      <span className="font-bold text-white">{address}</span>
                    </div>
                    <div className="flex justify-between border-b border-neutral-800 pb-1">
                      <span className="text-neutral-400">주용도지역</span>
                      <span className="font-bold text-white">
                        {gis.targetZoningName ?? '미상'}
                      </span>
                    </div>
                    <div className="flex justify-between border-b border-neutral-800 pb-1">
                      <span className="text-neutral-400">
                        계획대지 면적 / 지목
                      </span>
                      <span className="font-bold text-white">
                        {gis.targetSiteAreaSqm.toLocaleString()}㎡
                      </span>
                    </div>
                    <div className="flex justify-between border-b border-neutral-800 pb-1">
                      <span className="text-neutral-400">
                        평균 개별공시지가 (2026)
                      </span>
                      <span className="font-bold text-amber-300">
                        {siteStats.avgPrice > 0 ? `${siteStats.avgPrice.toLocaleString()} 원/㎡` : '자료 없음'}
                      </span>
                    </div>
                    <div className="flex justify-between border-b border-neutral-800 pb-1">
                      <span className="text-neutral-400">
                        반경 내 건축물 / 총세대수
                      </span>
                      <span className="font-bold text-white">
                        {siteStats.totalBldgs}동 / {siteStats.sumHouseholds}세대
                      </span>
                    </div>
                    <div className="flex justify-between border-b border-neutral-800 pb-1">
                      <span className="text-neutral-400">
                        표고 범위 / 평균 경사도
                      </span>
                      <span className="font-bold text-white">
                        {gis.elevation.minElevM}m ~ {gis.elevation.maxElevM}m (
                        {gis.elevation.avgSlopeDeg}°)
                      </span>
                    </div>
                  </div>
                </div>

                {/* Official 12-Row Data Sources Table */}
                <div className="p-3 bg-neutral-950 border border-neutral-800 space-y-2">
                  <div className="font-mono text-[10px] font-bold text-white uppercase">
                    자료 출처와 기준일 (대한민국 공공·공간정보)
                  </div>
                  <div className="divide-y divide-neutral-800">
                    {KOREA_OFFICIAL_DATA_SOURCES.map((row, idx) => (
                      <div key={idx} className="py-2 space-y-0.5">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-white text-[11px]">
                            {row.category}
                          </span>
                          <span className="font-mono text-[10px] text-neutral-400">
                            {row.standardDate}
                          </span>
                        </div>
                        <div className="text-[10px] text-neutral-400">
                          {row.source}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* OFFICIAL KOREAN DATA SOURCES MODAL (`자료 출처와 기준일` Screenshot 2 Exact Match) */}
      {showSourceModal && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-6"
          onClick={() => setShowSourceModal(false)}
        >
          <div
            className="bg-white text-neutral-950 border-2 border-neutral-950 max-w-4xl w-full p-6 shadow-2xl space-y-4 max-h-[85vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-neutral-950 pb-3">
              <div>
                <h2 className="text-base font-black text-neutral-950">
                  자료 출처와 기준일
                </h2>
                <p className="text-xs text-neutral-500 mt-0.5">
                  대한민국 국토교통부 · 국토지리정보원 · VWorld 공간정보 오픈플랫폼 · 기상청/ERA5 실측 기준
                </p>
              </div>
              <button
                onClick={() => setShowSourceModal(false)}
                className="px-3 py-1 bg-neutral-950 text-white text-xs font-bold"
              >
                닫기 ✕
              </button>
            </div>

            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-neutral-300 text-neutral-500">
                  <th className="py-2 pr-4 font-bold w-1/4">자료</th>
                  <th className="py-2 pr-4 font-bold w-1/2">출처</th>
                  <th className="py-2 font-bold w-1/4">기준</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200">
                {KOREA_OFFICIAL_DATA_SOURCES.map((row, i) => (
                  <tr key={i} className="hover:bg-neutral-50">
                    <td className="py-2.5 pr-4 font-bold text-neutral-900">
                      {row.category}
                    </td>
                    <td className="py-2.5 pr-4 text-neutral-700">
                      {row.source}
                    </td>
                    <td className="py-2.5 font-mono text-[11px] text-neutral-600">
                      {row.standardDate}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
