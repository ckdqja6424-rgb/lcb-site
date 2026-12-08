import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import JSZip from 'jszip';
import { renderAltComparisonBoard } from '../utils/altComparisonBoard';
import {
  ArchiEnvAnalysisId,
  ARCHIMAP_17_ENV_ANALYSES,
  ARCHIMAP_HONEST_ENV_IDS,
  KOREA_OFFICIAL_DATA_SOURCES,
  computeBuildingShadowOffset,
  computeEnvironmentalAnalysisGrid,
  computeSiteSectionProfile,
  computeSolarInfringementImpact,
  computeSolarPosition,
  computeViewshedPolygon,
  extractDemContourLines,
  generateArchiMap3dDxf,
  generateArchiMap3dObj,
  generateArchiMap3dStl,
  generateArchiMapSketchUpColladaDae,
  generateArchiMapViewportVectorSvg,
  generateLaserCuttingSvg,
  generateSketchUpRubyScript,
  projectSkyDomeTo2D,
  shadeArchitecturalColor,
} from '../utils/archimapEngine';
import {
  RealGisBuilding,
  RealGisParcel,
  RealSiteGisDataset,
  fetchRealSiteGisData,
  getCachedOrFallbackGisData,
  getCustomTargetParcelsForCoord,
  isPointInPolygon,
  mergeParcelsIntoTargetSite,
  setCustomTargetParcelsForCoord,
} from '../utils/realGisFetcher';
import { generateSiteDiaDxfContent } from '../utils/sitediaPlates';
import {
  BuildingProgramUse,
  DesignAlternativeSpec,
  MASS_TYPOLOGY_META,
  MassTypology,
  PROGRAM_USE_META,
  buildDefaultDesignAlternatives,
  computeParkingAndFeasibility,
  evaluateRoadFrontageCode,
  generateMassingVolumes,
  generateSiteLedgersCsv,
  resolveMunicipalZoningLimits,
} from '../utils/koreanBuildingCodeEngine';
import {
  BuildingHubTitleRecord,
  ParsedPnuCode,
  RealLandTradeRecord,
  fetchBuildingHubLedgerByPnu,
  fetchRecentRealTradesBySigungu,
  fetchVWorldPnuAtCoord,
  getSavedDataGoKrApiKey,
  saveDataGoKrApiKey,
} from '../utils/publicDataEnricher';
import { generateNativeRhino3dmBinary } from '../utils/rhino3dmExporter';
import {
  EvaluatedAltSummary,
  generateMultiPageSiteAnalysisPdf,
} from '../utils/pdfReportGenerator';
import { stitchSatelliteUnderlayDataUrl } from '../utils/vworldUnderlayStitcher';
import {
  SiteRealClimateSummary,
  fetchRealKoreaSiteClimate,
} from '../utils/koreaClimateFetcher';

const ThreeSiteViewport = lazy(() => import('./ThreeSiteViewport'));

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
  | 'feasibility'
  | 'analysis'
  | 'section'
  | 'explode';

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
    bg: '#eef1f4',
    areaBg: '#f7f7f4',
    roadFill: '#dde4ec',
    roadStroke: '#b8c3d0',
    bldgFill: '#d1d5db',
    bldgStroke: '#475569',
    bldgRoof: '#e5e7eb',
    siteFill: 'rgba(225, 29, 72, 0.22)',
    siteStroke: '#e11d48',
    greenFill: '#d4edd9',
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
  radiusMeters?: 250 | 500 | 1000;
  onChangeRadiusMeters?: (r: 250 | 500 | 1000) => void;
  underlayDataUrl?: string;
  onOpenMapModal: () => void;
  onSwitchToVectorStudio: () => void;
}

export const ArchiMapStudio: React.FC<ArchiMapStudioProps> = ({
  address,
  lat,
  lng,
  radiusMeters: externalRadius,
  onChangeRadiusMeters,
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
  const [localRadius, setLocalRadius] = useState<250 | 500 | 1000>(250);
  const radiusMeters = externalRadius ?? localRadius;
  const setRadiusMeters = (r: 250 | 500 | 1000) => {
    setLocalRadius(r);
    onChangeRadiusMeters?.(r);
  };

  // Date & Time Solar Controller
  const [periodMode, setPeriodMode] = useState<'year' | 'month' | 'day'>('day');
  const [seasonPreset, setSeasonPreset] = useState<
    'spring' | 'summer' | 'autumn' | 'winter'
  >('winter');
  const [solarMonth, setSolarMonth] = useState<number>(12);
  const [solarDay, setSolarDay] = useState<number>(22);
  const [solarHour, setSolarHour] = useState<number>(14.5); // 14:30

  // 2D / 3D View & Camera (`3d-webgl` Three.js real-time shadow mode added!)
  const [viewMode, setViewMode] = useState<
    '2d' | '3d-iso' | '3d-webgl' | '3d-explode'
  >('3d-webgl');
  const [camYawDeg, setCamYawDeg] = useState<number>(38);
  const [camPitchDeg, setCamPitchDeg] = useState<number>(54);
  const [zoom3d, setZoom3d] = useState<number>(1.0);
  const [explodeGapM, setExplodeGapM] = useState<number>(4.5);

  // New Proposed Design Mass Simulation (5대 매스 프리셋 + 용도 + Alt A/B/C 스터디)
  const [enableNewMass, setEnableNewMass] = useState<boolean>(true);
  const [showLegalEnvelope, setShowLegalEnvelope] = useState<boolean>(true);
  const [massTypology, setMassTypology] = useState<MassTypology>('podium-tower');
  const [programUse, setProgramUse] = useState<BuildingProgramUse>('mixed');
  const [newMassFloors, setNewMassFloors] = useState<number>(7);
  const [newMassHeightM, setNewMassHeightM] = useState<number>(24.5);
  const [newMassSetbackRatio, setNewMassSetbackRatio] = useState<number>(0.15); // 이격거리 비율
  const [massRotationDeg, setMassRotationDeg] = useState<number>(0); // 매스 방위각 회전 (-90~+90°)
  const [massOffsetXM, setMassOffsetXM] = useState<number>(0); // 동서 배치 이동 (m)
  const [massOffsetYM, setMassOffsetYM] = useState<number>(0); // 남북 배치 이동 (m)
  const [showNorthSlant, setShowNorthSlant] = useState<boolean>(true); // 정북방향 일조권 사선제한 엔벨로프
  const [highlightSolarImpact, setHighlightSolarImpact] = useState<boolean>(true); // 인접 건물 동지 일조침해 강조
  const [siteClimate, setSiteClimate] = useState<SiteRealClimateSummary | null>(
    null
  );
  const [collapseLeft, setCollapseLeft] = useState<boolean>(false);
  const [collapseRight, setCollapseRight] = useState<boolean>(false);
  const [showExportMenu, setShowExportMenu] = useState<boolean>(false);

  // Alt A / B / C Alternatives & Pro-Forma Financial Parameters
  const [activeAltId, setActiveAltId] = useState<'alt-a' | 'alt-b' | 'alt-c'>('alt-b');
  const [designAlts, setDesignAlts] = useState<DesignAlternativeSpec[]>(() =>
    buildDefaultDesignAlternatives(resolveMunicipalZoningLimits(address, ''))
  );
  const [marketLandMultiplier, setMarketLandMultiplier] = useState<number>(1.8);
  const [costPerPyeongManwon, setCostPerPyeongManwon] = useState<number>(760);
  const [salePerPyeongManwon, setSalePerPyeongManwon] = useState<number>(2500);

  // MOLIT Building HUB (`건축HUB 표제부`) & Real Transaction (`국토부 실거래가`) State
  const [parsedPnu, setParsedPnu] = useState<ParsedPnuCode | null>(null);
  const [dataGoKrKey, setDataGoKrKey] = useState<string>(() =>
    getSavedDataGoKrApiKey()
  );
  const [showApiKeyBox, setShowApiKeyBox] = useState<boolean>(false);
  const [ledgerRecords, setLedgerRecords] = useState<BuildingHubTitleRecord[]>([]);
  const [tradeRecords, setTradeRecords] = useState<RealLandTradeRecord[]>([]);
  const [medianTradePyeongManwon, setMedianTradePyeongManwon] = useState<number>(0);
  const [isFetchingPublicData, setIsFetchingPublicData] = useState<boolean>(false);
  const [publicDataMsg, setPublicDataMsg] = useState<string>('');

  // Async Binary Export Status (.3DM WASM & 8p PDF Booklet) + Studio Toast + Solar Timelapse
  const [isGenerating3dm, setIsGenerating3dm] = useState<boolean>(false);
  const [isGeneratingPdf, setIsGeneratingPdf] = useState<boolean>(false);
  const [isPlayingSolar, setIsPlayingSolar] = useState<boolean>(false);
  const [studioToast, setStudioToast] = useState<string | null>(null);
  const [autoUnderlayUrl, setAutoUnderlayUrl] = useState<string | undefined>(
    undefined
  );

  const notifyStudio = (msg: string) => {
    setStudioToast(msg);
    setTimeout(() => {
      setStudioToast((prev) => (prev === msg ? null : prev));
    }, 3200);
  };

  // Multi-Parcel Combined Site Selection (다중 필지 합필 — 전역 상태 연동)
  const [combinedParcels, setCombinedParcels] = useState<RealGisParcel[]>(() =>
    getCustomTargetParcelsForCoord(lat, lng)
  );
  const updateCombinedParcels = (
    updater: (prev: RealGisParcel[]) => RealGisParcel[]
  ) => {
    setCombinedParcels((prev) => {
      const next = updater(prev);
      setCustomTargetParcelsForCoord(lat, lng, next, gisRaw.bbox);
      return next;
    });
  };

  // Dragging interaction state for 3D Orbiting
  const isDraggingOrbitRef = useRef<boolean>(false);
  const didDragOrbitRef = useRef<boolean>(false);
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

  const effectiveUnderlayUrl = underlayDataUrl || autoUnderlayUrl;

  // Auto-stitch satellite aerial imagery when `항공사진 켬` is clicked even before MapModal capture!
  useEffect(() => {
    if (!showUnderlay || underlayDataUrl) return;
    let cancelled = false;
    stitchSatelliteUnderlayDataUrl(lat, lng, radiusMeters).then((url) => {
      if (!cancelled && url) {
        setAutoUnderlayUrl(url);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [showUnderlay, underlayDataUrl, lat, lng, radiusMeters]);

  // Load VWorld / Stitched satellite underlay image into HTMLImageElement for 2D Canvas
  useEffect(() => {
    if (!effectiveUnderlayUrl) {
      setUnderlayImg(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => setUnderlayImg(img);
    img.src = effectiveUnderlayUrl;
  }, [effectiveUnderlayUrl]);

  // Solar Diurnal Timelapse Animation (`▶ 일출~일몰 재생`: sweeps 06:30 -> 18:30 smoothly)
  useEffect(() => {
    if (!isPlayingSolar) return;
    const timer = window.setInterval(() => {
      setSolarHour((prev) => {
        const next = +(prev + 0.15).toFixed(2);
        return next > 18.5 ? 6.5 : next;
      });
    }, 85);
    return () => window.clearInterval(timer);
  }, [isPlayingSolar]);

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
    setCombinedParcels(getCustomTargetParcelsForCoord(lat, lng));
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

  const gisRaw: RealSiteGisDataset = useMemo(
    () => getCachedOrFallbackGisData(lat, lng, radiusMeters),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lat, lng, radiusMeters, gisVersion, combinedParcels]
  );

  // Active Target Site (Supports single parcel OR true boundary-merged multi-parcel 합필!)
  const activeTargetSite = useMemo(() => {
    if (combinedParcels.length > 0) {
      // gisRaw.targetSubParcels = 현재 범위(bbox)로 다시 투영된 필지
      const merged = mergeParcelsIntoTargetSite(gisRaw.targetSubParcels?.length ? gisRaw.targetSubParcels : combinedParcels);
      if (merged) {
        return {
          polygon: merged.polygon,
          offset: merged.offset,
          areaSqm: merged.areaSqm,
          jibunLabel: merged.jibunLabel,
          avgPrice: merged.avgPrice,
          parcelCount: merged.parcelCount,
        };
      }
    }
    return {
      polygon: gisRaw.targetParcelPolygon,
      offset: gisRaw.targetParcelOffset,
      areaSqm: gisRaw.targetSiteAreaSqm,
      jibunLabel: gisRaw.targetJibun || '대상지',
      avgPrice:
        gisRaw.targetOfficialPricePerSqm ||
        selectedParcel?.officialPricePerSqm ||
        0,
      parcelCount: gisRaw.targetSubParcels?.length || 1,
    };
  }, [gisRaw, combinedParcels, selectedParcel]);

  // 대지 안 기존 건물 숨기기 — 신축 계획 시 철거 전제. 모든 2D/3D·그림자·내보내기에 반영
  const [hideSiteBuildings, setHideSiteBuildings] = useState<boolean>(() => {
    try { return localStorage.getItem('lcb_hide_site_bldgs') !== '0'; } catch { return true; }
  });
  useEffect(() => {
    try { localStorage.setItem('lcb_hide_site_bldgs', hideSiteBuildings ? '1' : '0'); } catch { /* ignore */ }
  }, [hideSiteBuildings]);
  const siteBuildingIds = useMemo(() => {
    const ids = new Set<string>();
    const poly = activeTargetSite.polygon;
    if (!poly || poly.length < 3) return ids;
    const ring = poly.map((p) => ({ x: activeTargetSite.offset.x + p.x, y: activeTargetSite.offset.y + p.y }));
    for (const b of gisRaw.buildings) {
      const pts = (b.points || []).map((p) => ({ x: b.x + p.x, y: b.y + p.y }));
      const inside = pts.filter((p) => isPointInPolygon(p, ring)).length;
      if (isPointInPolygon({ x: b.x, y: b.y }, ring) || (pts.length > 0 && inside / pts.length > 0.5)) {
        ids.add(b.id);
      }
    }
    return ids;
  }, [gisRaw, activeTargetSite]);
  const gis: RealSiteGisDataset = useMemo(
    () =>
      hideSiteBuildings && siteBuildingIds.size > 0
        ? { ...gisRaw, buildings: gisRaw.buildings.filter((b) => !siteBuildingIds.has(b.id)) }
        : gisRaw,
    [gisRaw, hideSiteBuildings, siteBuildingIds]
  );

  // Auto-resolve exact 19-digit PNU from VWorld + 365-day ERA5 Real Climate & Wind Rose whenever coordinates change
  useEffect(() => {
    let cancelled = false;
    setLedgerRecords([]);
    setTradeRecords([]);
    setMedianTradePyeongManwon(0);
    setPublicDataMsg('');
    fetchVWorldPnuAtCoord(lat, lng).then((pnuInfo) => {
      if (!cancelled) setParsedPnu(pnuInfo);
    });
    fetchRealKoreaSiteClimate(lat, lng).then((clim) => {
      if (!cancelled) setSiteClimate(clim);
    });
    return () => {
      cancelled = true;
    };
  }, [lat, lng]);

  // Municipal Zoning Ordinance Rule (서울·부산·창원 등 13개 권역 조례 vs 국토법 시행령 자동 매칭)
  const zoningRule = useMemo(
    () => resolveMunicipalZoningLimits(address, gis.targetZoningName),
    [address, gis.targetZoningName]
  );

  // Refresh default Alt A / B / C presets when target site zoning changes
  useEffect(() => {
    const freshAlts = buildDefaultDesignAlternatives(zoningRule);
    setDesignAlts(freshAlts);
  }, [zoningRule.zoningKey, zoningRule.municipalityName]);

  const handleSelectDesignAlt = (alt: DesignAlternativeSpec) => {
    setActiveAltId(alt.id);
    setMassTypology(alt.typology);
    setProgramUse(alt.programUse);
    setNewMassFloors(alt.floors);
    setNewMassHeightM(alt.heightMeters);
    setNewMassSetbackRatio(alt.setbackRatio);
    setMassRotationDeg(alt.rotationDeg || 0);
    setMassOffsetXM(alt.offsetXM || 0);
    setMassOffsetYM(alt.offsetYM || 0);
    setEnableNewMass(true);
  };

  const handleSaveCurrentToActiveAlt = () => {
    setDesignAlts((prev) =>
      prev.map((a) =>
        a.id === activeAltId
          ? {
              ...a,
              typology: massTypology,
              programUse,
              floors: newMassFloors,
              heightMeters: newMassHeightM,
              setbackRatio: newMassSetbackRatio,
              rotationDeg: massRotationDeg,
              offsetXM: massOffsetXM,
              offsetYM: massOffsetYM,
            }
          : a
      )
    );
    notifyStudio(`${activeAltId.toUpperCase()} 대안에 현재 배치·층수가 저장되었습니다.`);
  };

  const handleDownloadAltBoard = () => {
    const cv = document.createElement('canvas');
    renderAltComparisonBoard(cv, {
      address,
      zoningName: gis.targetZoningName || zoningRule.zoningKey,
      siteAreaSqm: activeTargetSite.areaSqm,
      siteAreaFromRegistry: combinedParcels.length > 0 ? combinedParcels.every((p) => p.areaFromRegistry) : !!gis.targetAreaFromRegistry,
      maxBcr: zoningRule.ordinanceMaxBcr,
      maxFar: zoningRule.ordinanceMaxFar,
      sitePolygon: activeTargetSite.polygon,
      siteOffset: activeTargetSite.offset,
      gis,
      alts: evaluatedAlts.map((ea) => ({ ...ea, parts: ea.parts || [] })),
      activeIndex: evaluatedAlts.findIndex((ea) => ea.id === activeAltId),
    });
    cv.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `LCB_매스대안비교_${(activeTargetSite.jibunLabel || 'site').replace(/\s+/g, '')}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    }, 'image/png');
    notifyStudio('매스 대안 비교 도판(A3 가로 PNG)을 내려받았습니다.');
  };

  // 5-Typology Multi-Part 3D Massing Volumes (`block`, `podium-tower`, `courtyard`, `l-wing`, `stepped-solar`)
  const generatedMass = useMemo(
    () =>
      generateMassingVolumes({
        sitePolygon: activeTargetSite.polygon,
        siteAreaSqm: Math.max(50, activeTargetSite.areaSqm),
        pxPerMeter: gis.pxPerMeter || 1.8,
        typology: massTypology,
        floors: newMassFloors,
        heightMeters: newMassHeightM,
        setbackRatio: newMassSetbackRatio,
        isResidentialZone: zoningRule.isResidentialZone,
        rotationDeg: massRotationDeg,
        offsetXM: massOffsetXM,
        offsetYM: massOffsetYM,
      }),
    [
      activeTargetSite.polygon,
      activeTargetSite.areaSqm,
      gis.pxPerMeter,
      massTypology,
      newMassFloors,
      newMassHeightM,
      newMassSetbackRatio,
      zoningRule.isResidentialZone,
      massRotationDeg,
      massOffsetXM,
      massOffsetYM,
    ]
  );

  // Live Proposed Design Mass Legal & Volume Metrics (조례 건폐율·용적률 & 국토법 상한 동시 판별)
  const newMassMetrics = useMemo(() => {
    const siteArea = Math.max(50, activeTargetSite.areaSqm);
    const footprintSqm = generatedMass.maxFootprintSqm;
    const gfaSqm = generatedMass.aboveGroundGfaSqm;
    const bcrPercent = +((footprintSqm / siteArea) * 100).toFixed(1);
    const farPercent = +((gfaSqm / siteArea) * 100).toFixed(1);

    const zName = gis.targetZoningName || '';
    const legalMaxBcr = zoningRule.ordinanceMaxBcr;
    const legalMaxFar = zoningRule.ordinanceMaxFar;

    const northSetbackRequiredM =
      newMassHeightM <= 10 ? 1.5 : +(newMassHeightM * 0.5).toFixed(1);

    const envMaxFloors =
      legalMaxBcr && legalMaxFar
        ? Math.max(1, Math.floor(legalMaxFar / Math.max(20, legalMaxBcr * 0.9)))
        : null;
    const envMaxGfa = legalMaxFar ? Math.round((siteArea * legalMaxFar) / 100) : null;
    const envAppliesSunCut = zoningRule.isResidentialZone;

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
      nationalMaxBcr: zoningRule.nationalMaxBcr,
      nationalMaxFar: zoningRule.nationalMaxFar,
      ordinanceRef: zoningRule.ordinanceRef,
      municipalityName: zoningRule.municipalityName,
      zoningName: zName,
      isBcrOk: legalMaxBcr == null ? null : bcrPercent <= legalMaxBcr,
      isFarOk: legalMaxFar == null ? null : farPercent <= legalMaxFar,
      northSetbackRequiredM,
    };
  }, [
    activeTargetSite.areaSqm,
    generatedMass,
    newMassHeightM,
    gis.targetZoningName,
    zoningRule,
  ]);

  // Statutory Parking, Basement Floors, Elevator/Core & Pro-Forma Feasibility
  const parkingFeasibility = useMemo(
    () =>
      computeParkingAndFeasibility({
        address,
        siteAreaSqm: newMassMetrics.siteArea,
        footprintSqm: newMassMetrics.footprintSqm,
        aboveGroundGfaSqm: newMassMetrics.gfaSqm,
        floors: newMassFloors,
        programUse,
        officialLandPricePerSqm:
          activeTargetSite.avgPrice || parsedPnu?.officialPricePerSqm || 0,
        marketLandMultiplier,
        constructionCostPerPyeongManwon: costPerPyeongManwon,
        saleValuePerPyeongManwon: salePerPyeongManwon,
      }),
    [
      address,
      newMassMetrics.siteArea,
      newMassMetrics.footprintSqm,
      newMassMetrics.gfaSqm,
      newMassFloors,
      programUse,
      activeTargetSite.avgPrice,
      parsedPnu,
      marketLandMultiplier,
      costPerPyeongManwon,
      salePerPyeongManwon,
    ]
  );

  const roadFrontageCheck = useMemo(() => {
    const matchingParcel =
      selectedParcel ||
      gis.parcels.find((p) => p.jibun === activeTargetSite.jibunLabel);
    return evaluateRoadFrontageCode({
      gis,
      sitePolygon: activeTargetSite.polygon,
      siteOffset: activeTargetSite.offset,
      totalGrossGfaSqm: parkingFeasibility.totalGrossGfaSqm,
      cadastralRoadSide: matchingParcel?.roadSide,
    });
  }, [
    gis,
    activeTargetSite.polygon,
    activeTargetSite.offset,
    activeTargetSite.jibunLabel,
    parkingFeasibility.totalGrossGfaSqm,
    selectedParcel,
  ]);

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

  // Real NGII DEM Contours (Marching Squares)
  const demContours = useMemo(
    () => extractDemContourLines(gis.elevation),
    [gis.elevation]
  );

  // Winter Solstice Before/After Solar Infringement Impact of Proposed Mass on Neighboring Buildings
  const solarImpact = useMemo(
    () =>
      computeSolarInfringementImpact(gis, {
        enabled: enableNewMass,
        floors: newMassFloors,
        heightMeters: newMassHeightM,
        setbackRatio: newMassSetbackRatio,
        sitePolygon: activeTargetSite.polygon,
        siteOffset: activeTargetSite.offset,
        massParts: generatedMass.parts,
      }),
    [
      gis,
      enableNewMass,
      newMassFloors,
      newMassHeightM,
      newMassSetbackRatio,
      activeTargetSite,
      generatedMass.parts,
    ]
  );

  // Live Quantitative Evaluation of All 3 Alternatives (Alt A / Alt B / Alt C) for Side-by-Side Comparison & PDF Report!
  const evaluatedAlts = useMemo<EvaluatedAltSummary[]>(() => {
    const siteArea = Math.max(50, activeTargetSite.areaSqm);
    return designAlts.map((alt) => {
      const vol = generateMassingVolumes({
        sitePolygon: activeTargetSite.polygon,
        siteAreaSqm: siteArea,
        pxPerMeter: gis.pxPerMeter || 1.8,
        typology: alt.typology,
        floors: alt.floors,
        heightMeters: alt.heightMeters,
        setbackRatio: alt.setbackRatio,
        isResidentialZone: zoningRule.isResidentialZone,
        rotationDeg: alt.rotationDeg || 0,
        offsetXM: alt.offsetXM || 0,
        offsetYM: alt.offsetYM || 0,
      });
      const bcrPct = +((vol.maxFootprintSqm / siteArea) * 100).toFixed(1);
      const farPct = +((vol.aboveGroundGfaSqm / siteArea) * 100).toFixed(1);
      const isCodeOk =
        (zoningRule.ordinanceMaxBcr == null || bcrPct <= zoningRule.ordinanceMaxBcr) &&
        (zoningRule.ordinanceMaxFar == null || farPct <= zoningRule.ordinanceMaxFar);
      const pf = computeParkingAndFeasibility({
        address,
        siteAreaSqm: siteArea,
        footprintSqm: vol.maxFootprintSqm,
        aboveGroundGfaSqm: vol.aboveGroundGfaSqm,
        floors: alt.floors,
        programUse: alt.programUse,
        officialLandPricePerSqm:
          activeTargetSite.avgPrice || parsedPnu?.officialPricePerSqm || 0,
        marketLandMultiplier,
        constructionCostPerPyeongManwon: costPerPyeongManwon,
        saleValuePerPyeongManwon: salePerPyeongManwon,
      });
      const sImp = computeSolarInfringementImpact(gis, {
        enabled: true,
        floors: alt.floors,
        heightMeters: alt.heightMeters,
        setbackRatio: alt.setbackRatio,
        sitePolygon: activeTargetSite.polygon,
        siteOffset: activeTargetSite.offset,
        massParts: vol.parts,
      });
      const typMeta = MASS_TYPOLOGY_META.find((m) => m.id === alt.typology);
      return {
        id: alt.id,
        title: alt.title,
        typologyLabel: typMeta?.labelKo || alt.typology,
        floors: alt.floors,
        heightMeters: alt.heightMeters,
        footprintSqm: vol.maxFootprintSqm,
        aboveGfaSqm: vol.aboveGroundGfaSqm,
        bcrPercent: bcrPct,
        farPercent: farPct,
        isCodeOk,
        parkingSpaces: pf.requiredParkingSpaces,
        basementFloors: pf.basementFloors,
        infringedCount: sImp.infringedCount,
        totalCostEok: pf.totalProjectCostEok,
        roiPercent: pf.roiPercent,
        maxLossMinutes: sImp.maxLossMinutes,
        parts: vol.parts,
      };
    });
  }, [
    designAlts,
    activeTargetSite,
    gis,
    zoningRule,
    address,
    parsedPnu,
    marketLandMultiplier,
    costPerPyeongManwon,
    salePerPyeongManwon,
  ]);

  // Handler to query Official MOLIT Building HUB (`건축HUB 표제부`) & Real Land Trades (`실거래가`)
  const handleQueryKoreaPublicData = async () => {
    if (!parsedPnu) {
      setPublicDataMsg('대상 필지의 19자리 PNU 코드를 아직 확인하지 못했습니다.');
      return;
    }
    const trimmedKey = dataGoKrKey.trim();
    if (!trimmedKey) {
      setShowApiKeyBox(true);
      setPublicDataMsg('공공데이터포털(data.go.kr) 일반 인증키를 입력 후 조회해 주세요.');
      return;
    }
    saveDataGoKrApiKey(trimmedKey);
    setIsFetchingPublicData(true);
    setPublicDataMsg('국토교통부 건축HUB 표제부 및 실거래가 API 조회 중...');
    try {
      const [ledgers, trades] = await Promise.all([
        fetchBuildingHubLedgerByPnu(parsedPnu, trimmedKey).catch(() => []),
        fetchRecentRealTradesBySigungu(parsedPnu.sigunguCd, trimmedKey).catch(() => ({
          records: [],
          medianPricePerSqmWon: 0,
          medianPricePerPyeongManwon: 0,
        })),
      ]);
      setLedgerRecords(ledgers);
      setTradeRecords(trades.records);
      setMedianTradePyeongManwon(trades.medianPricePerPyeongManwon);
      setPublicDataMsg(
        `조회 완료: 표제부 ${ledgers.length}건 · 시군구 최근 토지 실거래 ${trades.records.length}건`
      );
    } catch (err: any) {
      setPublicDataMsg(err?.message || '공공데이터 API 조회 중 오류가 발생했습니다.');
    } finally {
      setIsFetchingPublicData(false);
    }
  };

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
        // 도판(02)과 같은 차분한 용도 팔레트 — 계획 매스(빨강)가 먼저 읽히도록
        if (b.useIdx === 0) return '#f2c27b';
        if (b.useIdx === 1) return '#ee8274';
        if (b.useIdx === 2) return '#86a9d6';
        if (b.useIdx === 3) return '#6fc0a3';
        return '#d9d5ce';
      case 'b_levels':
        if (b.floors <= 2) return '#e6ebf2';
        if (b.floors <= 5) return '#b3c3d8';
        if (b.floors <= 10) return '#7591b8';
        if (b.floors <= 20) return '#3f5f8d';
        return '#1d2f50';
      case 'b_height': {
        const h = b.heightMeters || b.floors * 3.3;
        if (h < 10) return '#e6ebf2';
        if (h < 20) return '#b3c3d8';
        if (h < 35) return '#7591b8';
        if (h < 60) return '#3f5f8d';
        return '#1d2f50';
      }
      case 'b_year': {
        const y = b.year;
        if (!y) return '#d4d4d4';
        if (y < 1990) return '#d65f4c';
        if (y < 2000) return '#f0a868';
        if (y < 2010) return '#d8d2c4';
        if (y < 2020) return '#8fa6c4';
        return '#3f5f8d';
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
      // Draw 3D Base Ground Plate respecting `areaShape` (Circle | Rectangle | Octagon)
      ctx.beginPath();
      if (areaShape === 'rect') {
        const corners = [
          projectPt(-R, -R, 0),
          projectPt(R, -R, 0),
          projectPt(R, R, 0),
          projectPt(-R, R, 0),
        ];
        corners.forEach((p, i) =>
          i === 0 ? ctx.moveTo(p.sx, p.sy) : ctx.lineTo(p.sx, p.sy)
        );
      } else if (areaShape === 'polygon') {
        for (let i = 0; i < 8; i++) {
          const a = (i * Math.PI) / 4 + Math.PI / 8;
          const p = projectPt(Math.cos(a) * R * 1.04, Math.sin(a) * R * 1.04, 0);
          if (i === 0) ctx.moveTo(p.sx, p.sy);
          else ctx.lineTo(p.sx, p.sy);
        }
      } else {
        for (let i = 0; i <= 64; i++) {
          const a = (i / 64) * Math.PI * 2;
          const p = projectPt(Math.cos(a) * R, Math.sin(a) * R, 0);
          if (i === 0) ctx.moveTo(p.sx, p.sy);
          else ctx.lineTo(p.sx, p.sy);
        }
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

    // 2. Real NGII DEM Topographic Contours (Marching Squares — 2D & 3D)
    if (layerVis.contours && demContours.length > 0) {
      ctx.save();
      demContours.forEach((cl) => {
        ctx.beginPath();
        const zElev = viewMode === '2d' ? 0 : cl.relElevMeters * 0.15;
        cl.segments.forEach(([a, b]) => {
          const pa = projectPt(a.x, a.y, zElev);
          const pb = projectPt(b.x, b.y, zElev);
          ctx.moveTo(pa.sx, pa.sy);
          ctx.lineTo(pb.sx, pb.sy);
        });
        ctx.strokeStyle = stylePreset.contourColor;
        ctx.globalAlpha = cl.isMajor ? 0.85 : 0.45;
        ctx.lineWidth = cl.isMajor ? 1.25 : 0.65;
        ctx.setLineDash(cl.isMajor ? [] : [3, 3]);
        ctx.stroke();

        if (cl.isMajor && viewMode === '2d' && cl.segments.length > 2) {
          const midSeg = cl.segments[Math.floor(cl.segments.length / 2)][0];
          const lp = projectPt(midSeg.x, midSeg.y, 0);
          ctx.setLineDash([]);
          ctx.globalAlpha = 0.85;
          ctx.fillStyle = stylePreset.contourColor;
          ctx.font = 'bold 8px monospace';
          ctx.fillText(`${cl.elevMeters}m`, lp.sx + 2, lp.sy - 2);
        }
      });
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

      // Cast real-time solar shadow for all rotated/offset Proposed New Design Mass parts!
      if (enableNewMass && generatedMass.parts.length > 0) {
        ctx.fillStyle = 'rgba(185, 28, 28, 0.34)';
        generatedMass.parts.forEach((part) => {
          drawGroundShadowPoly(
            activeTargetSite.offset.x,
            activeTargetSite.offset.y,
            part.points,
            Math.max(3.2, part.zTopM)
          );
        });
      }

      ctx.restore();
    }

    // 7. Target Site Boundary (Single or Multi-Parcel Combined 합필)
    if (layerVis.siteBoundary && activeTargetSite.polygon.length >= 3) {
      ctx.save();
      // Highlight individual combined parcels if multi-parcel 합필 is active
      if (combinedParcels.length > 1) {
        (gisRaw.targetSubParcels?.length ? gisRaw.targetSubParcels : combinedParcels).forEach((cp) => {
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

      // Sun direction vector in 2D canvas coords (+X=East, +Y=South) for directional wall shading
      const sunAzRad = (solarPos.azimuthDeg * Math.PI) / 180;
      const sunVecX = Math.sin(sunAzRad);
      const sunVecY = -Math.cos(sunAzRad);

      // 2D 환경분석을 켜면 건물은 옅은 무채색으로 — 분석 색이 주인공이 되게
      const envNeutral = activeEnvId !== 'none' && viewMode === '2d' && envGridResult.cells.length > 0;
      sortedBldgs.forEach((b) => {
        const fill = envNeutral ? 'rgba(245,245,244,0.92)' : getBuildingColor(b);
        const isSel = selectedBuilding?.id === b.id;
        const impactInfo =
          enableNewMass && highlightSolarImpact
            ? solarImpact.byBuildingId[b.id]
            : undefined;
        const isInfringed = Boolean(impactInfo?.isNewlyInfringed);
        const hasSolarLoss = Boolean(impactInfo && impactInfo.lossMinutes >= 30);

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
          ctx.strokeStyle = isSel
            ? '#dc2626'
            : isInfringed
            ? '#ea580c'
            : hasSolarLoss
            ? '#f59e0b'
            : stylePreset.bldgStroke;
          ctx.lineWidth = isSel ? 2.5 : isInfringed ? 2.2 : hasSolarLoss ? 1.5 : 0.9;
          ctx.stroke();

          if (layerVis.bldgLabels && b.w > 18 && b.h > 14) {
            ctx.fillStyle = isInfringed ? '#9a3412' : '#111827';
            ctx.font = 'bold 8px monospace';
            ctx.textAlign = 'center';
            const labelText = isInfringed
              ? `⚠-${impactInfo?.lossMinutes}m`
              : bldgColorMode === 'b_levels'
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
          // 3D Extruded Mass with Directional Sun Wall Shading
          const hM = Math.max(3.3, b.heightMeters || b.floors * 3.3);
          const baseProj = pts.map((pt) => projectPt(b.x + pt.x, b.y + pt.y, 0));
          const topProj = pts.map((pt) =>
            projectPt(b.x + pt.x, b.y + pt.y, hM)
          );

          // Side walls with outward normal sun dot-product shading
          for (let i = 0; i < pts.length; i++) {
            const next = (i + 1) % pts.length;
            const ex = pts[next].x - pts[i].x;
            const ey = pts[next].y - pts[i].y;
            const eLen = Math.hypot(ex, ey) || 1;
            // Outward normal candidate (check against centroid 0,0)
            let nx = ey / eLen;
            let ny = -ex / eLen;
            const midX = (pts[i].x + pts[next].x) * 0.5;
            const midY = (pts[i].y + pts[next].y) * 0.5;
            if (nx * midX + ny * midY < 0) {
              nx = -nx;
              ny = -ny;
            }
            const sunDot = nx * sunVecX + ny * sunVecY;
            const shadeFactor = solarPos.isDaylight
              ? 0.76 + sunDot * 0.2
              : 0.68;

            ctx.beginPath();
            ctx.moveTo(baseProj[i].sx, baseProj[i].sy);
            ctx.lineTo(baseProj[next].sx, baseProj[next].sy);
            ctx.lineTo(topProj[next].sx, topProj[next].sy);
            ctx.lineTo(topProj[i].sx, topProj[i].sy);
            ctx.closePath();
            ctx.fillStyle = shadeArchitecturalColor(fill, shadeFactor);
            ctx.fill();
            ctx.strokeStyle = isSel
              ? '#dc2626'
              : isInfringed
              ? '#ea580c'
              : 'rgba(17,24,39,0.52)';
            ctx.lineWidth = isSel ? 1.6 : isInfringed ? 1.4 : 0.55;
            ctx.stroke();
          }

          // Roof polygon (brightest sunlit top face)
          ctx.beginPath();
          topProj.forEach((p, idx) => {
            if (idx === 0) ctx.moveTo(p.sx, p.sy);
            else ctx.lineTo(p.sx, p.sy);
          });
          ctx.closePath();
          ctx.fillStyle = shadeArchitecturalColor(
            fill,
            solarPos.isDaylight ? 1.05 : 0.85
          );
          ctx.fill();
          ctx.strokeStyle = isSel
            ? '#dc2626'
            : isInfringed
            ? '#ea580c'
            : hasSolarLoss
            ? '#f59e0b'
            : '#111827';
          ctx.lineWidth = isSel ? 2.2 : isInfringed ? 2.1 : 0.9;
          ctx.stroke();

          if (isInfringed && impactInfo) {
            const roofCenter = projectPt(b.x, b.y, hM + 1.5);
            ctx.save();
            ctx.fillStyle = 'rgba(154, 52, 18, 0.92)';
            ctx.fillRect(roofCenter.sx - 28, roofCenter.sy - 9, 56, 13);
            ctx.fillStyle = '#ffffff';
            ctx.font = 'bold 8px monospace';
            ctx.textAlign = 'center';
            ctx.fillText(`⚠ -${impactInfo.lossMinutes}분`, roofCenter.sx, roofCenter.sy);
            ctx.restore();
          }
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
            ctx.strokeStyle = isSel
              ? '#dc2626'
              : isInfringed
              ? '#ea580c'
              : '#111827';
            ctx.lineWidth = isSel || isInfringed ? 1.4 : 0.75;
            ctx.stroke();
          }
        }
      });

      // 8-A. Proposed New Design Mass in 2D Site Plan (회전·배치 이동된 실제 건축면적 발자국 작도!)
      if (
        enableNewMass &&
        viewMode === '2d' &&
        generatedMass.parts.length > 0
      ) {
        const siteCx = activeTargetSite.offset.x;
        const siteCy = activeTargetSite.offset.y;
        ctx.save();
        generatedMass.parts.forEach((part) => {
          ctx.beginPath();
          part.points.forEach((pt, idx) => {
            const p = projectPt(siteCx + pt.x, siteCy + pt.y, 0);
            if (idx === 0) ctx.moveTo(p.sx, p.sy);
            else ctx.lineTo(p.sx, p.sy);
          });
          ctx.closePath();
          ctx.fillStyle =
            part.role === 'podium'
              ? 'rgba(249, 115, 22, 0.62)'
              : 'rgba(220, 38, 38, 0.72)';
          ctx.fill();
          ctx.strokeStyle = '#7f1d1d';
          ctx.lineWidth = 2.0;
          ctx.stroke();
        });
        const labelPt = projectPt(siteCx, siteCy, 0);
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 9px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(
          `신축 ${newMassFloors}F (${newMassMetrics.farPercent}%)`,
          labelPt.sx,
          labelPt.sy + 3
        );
        ctx.restore();
      }

      // 8-B. Proposed New Design Mass (5대 매스 프리셋 다중 볼륨 3D 렌더링 + 정북 일조권 사선제한 엔벨로프)
      if (
        enableNewMass &&
        viewMode !== '2d' &&
        activeTargetSite.polygon.length >= 3
      ) {
        const newH = Math.max(3.5, newMassHeightM || newMassFloors * 3.5);
        const siteCx = activeTargetSite.offset.x;
        const siteCy = activeTargetSite.offset.y;

        generatedMass.parts.forEach((part) => {
          const z0 = 0.4 + part.zBaseM;
          const z1 = 0.4 + part.zTopM;
          const baseProj = part.points.map((pt) =>
            projectPt(siteCx + pt.x, siteCy + pt.y, z0)
          );
          const topProj = part.points.map((pt) =>
            projectPt(siteCx + pt.x, siteCy + pt.y, z1)
          );

          for (let i = 0; i < part.points.length; i++) {
            const next = (i + 1) % part.points.length;
            ctx.beginPath();
            ctx.moveTo(baseProj[i].sx, baseProj[i].sy);
            ctx.lineTo(baseProj[next].sx, baseProj[next].sy);
            ctx.lineTo(topProj[next].sx, topProj[next].sy);
            ctx.lineTo(topProj[i].sx, topProj[i].sy);
            ctx.closePath();
            ctx.fillStyle =
              part.role === 'podium'
                ? 'rgba(249, 115, 22, 0.50)'
                : 'rgba(239, 68, 68, 0.46)';
            ctx.fill();
            ctx.strokeStyle = part.role === 'podium' ? '#ea580c' : '#dc2626';
            ctx.lineWidth = 1.6;
            ctx.stroke();

            if (part.floorsCount > 1) {
              for (let f = 1; f < part.floorsCount; f++) {
                const slabZ = z0 + ((z1 - z0) / part.floorsCount) * f;
                const sp0 = projectPt(
                  siteCx + part.points[i].x,
                  siteCy + part.points[i].y,
                  slabZ
                );
                const sp1 = projectPt(
                  siteCx + part.points[next].x,
                  siteCy + part.points[next].y,
                  slabZ
                );
                ctx.beginPath();
                ctx.moveTo(sp0.sx, sp0.sy);
                ctx.lineTo(sp1.sx, sp1.sy);
                ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
                ctx.lineWidth = 0.9;
                ctx.stroke();
              }
            }
          }

          ctx.beginPath();
          topProj.forEach((p, idx) => {
            if (idx === 0) ctx.moveTo(p.sx, p.sy);
            else ctx.lineTo(p.sx, p.sy);
          });
          ctx.closePath();
          ctx.fillStyle =
            part.role === 'podium'
              ? 'rgba(234, 88, 12, 0.85)'
              : 'rgba(220, 38, 38, 0.85)';
          ctx.fill();
          ctx.strokeStyle = '#991b1b';
          ctx.lineWidth = 2.0;
          ctx.stroke();
        });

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
    generatedMass,
    newMassMetrics,
    showLegalEnvelope,
    demContours,
    solarImpact,
    highlightSolarImpact,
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
    didDragOrbitRef.current = false;
    if (viewMode === '2d') return;
    isDraggingOrbitRef.current = true;
    dragStartPosRef.current = { x: e.clientX, y: e.clientY };
    dragStartAnglesRef.current = { yaw: camYawDeg, pitch: camPitchDeg };
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!isDraggingOrbitRef.current || viewMode === '2d') return;
    const dx = e.clientX - dragStartPosRef.current.x;
    const dy = e.clientY - dragStartPosRef.current.y;
    if (Math.hypot(dx, dy) > 4) {
      didDragOrbitRef.current = true;
    }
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

  // Unified 2D & 3D Canvas Click Handler (Building & Parcel Inspection + Shift+Click Multi-Parcel 합필!)
  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (didDragOrbitRef.current) {
      didDragOrbitRef.current = false;
      return;
    }
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const sx = (e.clientX - rect.left) * scaleX;
    const sy = (e.clientY - rect.top) * scaleY;
    const cx = canvas.width / 2;
    const cy = canvas.height / 2;

    if (viewMode === '2d') {
      const clickX = sx - cx;
      const clickY = sy - cy;

      // 1. Check Buildings in 2D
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

      // 2. Check Parcels in 2D (Shift+Click toggles parcel in global `combinedParcels` 합필!)
      for (const p of gis.parcels) {
        if (p.points && p.points.length >= 3) {
          if (isPointInPolygon({ x: clickX - p.x, y: clickY - p.y }, p.points)) {
            setSelectedParcel(p);
            if (e.shiftKey) {
              updateCombinedParcels((prev) => {
                const exists = prev.some((item) => item.id === p.id);
                if (exists) return prev.filter((item) => item.id !== p.id);
                return [...prev, p];
              });
            }
            break;
          }
        }
      }
      return;
    }

    // 3D Isometric / Exploded Ray-Projection Picking (Reverse Painter's Order: Front-to-Back!)
    const yawRad = (camYawDeg * Math.PI) / 180;
    const pitchScale = Math.cos((camPitchDeg * Math.PI) / 180);
    const zScale =
      Math.sin((camPitchDeg * Math.PI) / 180) * (gis.pxPerMeter || 1.8) * zoom3d;
    const proj3d = (x: number, y: number, zMeters = 0) => ({
      x: cx + (x * Math.cos(yawRad) - y * Math.sin(yawRad)) * zoom3d,
      y: cy + (x * Math.sin(yawRad) + y * Math.cos(yawRad)) * pitchScale * zoom3d - zMeters * zScale,
    });

    const frontToBackBldgs = [...gis.buildings].sort((a, b) => {
      const da = a.x * Math.sin(yawRad) + a.y * Math.cos(yawRad);
      const db = b.x * Math.sin(yawRad) + b.y * Math.cos(yawRad);
      return db - da;
    });

    const screenPt = { x: sx, y: sy };
    if (!e.shiftKey) {
      for (const b of frontToBackBldgs) {
        const pts =
          b.points && b.points.length >= 3
            ? b.points
            : [
                { x: -b.w / 2, y: -b.h / 2 },
                { x: b.w / 2, y: -b.h / 2 },
                { x: b.w / 2, y: b.h / 2 },
                { x: -b.w / 2, y: b.h / 2 },
              ];
        const hM =
          viewMode === '3d-explode'
            ? Math.min(15, Math.max(1, b.floors)) * (3.3 + explodeGapM)
            : Math.max(3.3, b.heightMeters || b.floors * 3.3);
        const baseRing = pts.map((pt) => proj3d(b.x + pt.x, b.y + pt.y, 0));
        const topRing = pts.map((pt) => proj3d(b.x + pt.x, b.y + pt.y, hM));

        if (isPointInPolygon(screenPt, topRing) || isPointInPolygon(screenPt, baseRing)) {
          setSelectedBuilding(b);
          setRightTab('diagram');
          break;
        }
        let hitWall = false;
        for (let i = 0; i < pts.length; i++) {
          const next = (i + 1) % pts.length;
          const wallQuad = [baseRing[i], baseRing[next], topRing[next], topRing[i]];
          if (isPointInPolygon(screenPt, wallQuad)) {
            hitWall = true;
            break;
          }
        }
        if (hitWall) {
          setSelectedBuilding(b);
          setRightTab('diagram');
          break;
        }
      }
    }

    // Ground-plane parcel picking in 3D (also supports Shift+Click multi-parcel 합필!)
    for (const p of gis.parcels) {
      if (p.points && p.points.length >= 3) {
        const groundRing = p.points.map((pt) => proj3d(p.x + pt.x, p.y + pt.y, 0));
        if (isPointInPolygon(screenPt, groundRing)) {
          setSelectedParcel(p);
          if (e.shiftKey) {
            updateCombinedParcels((prev) => {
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
    const effectiveMode: '2d' | '3d-iso' | '3d-explode' =
      viewMode === '3d-webgl' ? '3d-iso' : viewMode;
    const svgStr = generateArchiMapViewportVectorSvg(gis, {
      viewMode: effectiveMode,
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
      `LCB-SITE-vector-${viewMode}-${radiusMeters}m.svg`,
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
      `LCB-SITE-3D-${radiusMeters}m.obj`,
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
      customSitePolygon: activeTargetSite.polygon,
      customSiteOffset: activeTargetSite.offset,
      massParts: generatedMass.parts,
    });
    downloadFile(
      dxfStr,
      `LCB-SITE-Rhino-3D-${radiusMeters}m.dxf`,
      'application/dxf'
    );
  };

  const handleDownloadNativeRhino3dm = async () => {
    try {
      setIsGenerating3dm(true);
      notifyStudio('McNeel rhino3dm WASM 엔진으로 정품 .3DM 모델 생성 중...');
      const bytes = await generateNativeRhino3dmBinary(gis, {
        includeTerrain: true,
        customSitePolygon: activeTargetSite.polygon,
        customSiteOffset: activeTargetSite.offset,
        massParts: generatedMass.parts,
        enableNewMass,
      });
      downloadFile(
        bytes,
        `LCB-SITE-Rhino7-8-Native-${radiusMeters}m.3dm`,
        'application/octet-stream'
      );
      notifyStudio(
        `정품 라이노 .3DM 추출 완료 (${(bytes.byteLength / 1024).toFixed(0)} KB · 7개 레이어)`
      );
    } catch (err: any) {
      notifyStudio(`라이노 .3DM 생성 오류: ${err?.message || String(err)}`);
    } finally {
      setIsGenerating3dm(false);
    }
  };

  const handleCopyArchSummaryTable = async () => {
    const curAlt = designAlts.find((a) => a.id === activeAltId);
    const useMeta = PROGRAM_USE_META.find((p) => p.id === programUse);
    const typMeta = MASS_TYPOLOGY_META.find((t) => t.id === massTypology);
    const lines = [
      `[건축개요 및 법규·사업성 검토서 — ${curAlt?.title || '계획안'}]`,
      `1. 대지위치: ${address} (${activeTargetSite.jibunLabel})`,
      `2. 지역·지구: ${gis.targetZoningName || '미상'} (${newMassMetrics.ordinanceRef})`,
      `3. 대지면적: ${newMassMetrics.siteArea.toLocaleString()} ㎡ (${(newMassMetrics.siteArea / 3.3058).toFixed(1)} 평 / ${activeTargetSite.parcelCount}필지)`,
      `4. 주용도 / 배치유형: ${useMeta?.labelKo || programUse} / ${typMeta?.labelKo || massTypology}`,
      `5. 건축규모: 지하 ${parkingFeasibility.basementFloors}층 / 지상 ${newMassFloors}층 (최고높이 ${newMassHeightM}m)`,
      `6. 건축면적: ${newMassMetrics.footprintSqm.toLocaleString()} ㎡`,
      `7. 연면적 합계: ${parkingFeasibility.totalGrossGfaSqm.toLocaleString()} ㎡ (${(parkingFeasibility.totalGrossGfaSqm / 3.3058).toFixed(1)} 평)`,
      `   - 지상층 연면적: ${newMassMetrics.gfaSqm.toLocaleString()} ㎡ (전용 약 ${parkingFeasibility.netLeasableSqm.toLocaleString()} ㎡)`,
      `   - 지하층 연면적: ${parkingFeasibility.basementGfaSqm.toLocaleString()} ㎡`,
      `8. 건폐율: ${newMassMetrics.bcrPercent}% (지자체 조례 ${newMassMetrics.legalMaxBcr ?? '—'}% / 국토법 ${newMassMetrics.nationalMaxBcr ?? '—'}%)`,
      `9. 용적률: ${newMassMetrics.farPercent}% (지자체 조례 ${newMassMetrics.legalMaxFar ?? '—'}% / 국토법 ${newMassMetrics.nationalMaxFar ?? '—'}%)`,
      `10. 법정 주차대수: 총 ${parkingFeasibility.requiredParkingSpaces}대 (장애인 ${parkingFeasibility.disabledParkingSpaces}대, 전기차 ${parkingFeasibility.evChargingSpaces}대) · 승강기 ${parkingFeasibility.elevatorCount}대`,
      `11. 접도 의무 검토 (건축법 제44조): ${roadFrontageCheck.statusLabel} (법정 ${roadFrontageCheck.requiredRoadWidthM}m 도로에 ${roadFrontageCheck.requiredFrontageM}m 이상 접도 · 감지 도로폭 ${roadFrontageCheck.estimatedRoadWidthM ?? '미상'}m)`,
      `12. 대지안의 조경 / 공개공지: 조경 ${parkingFeasibility.landscapeRequiredRatioPct}% (${parkingFeasibility.landscapeRequiredSqm.toLocaleString()}㎡) / 공개공지 ${parkingFeasibility.publicOpenSpaceNote}`,
      `13. 동지 일조권 검토: 수인한도 침해 ${solarImpact.infringedCount}개동 (최대 일조감소 -${solarImpact.maxLossMinutes}분)`,
      `14. 개략 사업수지: 총사업비 ${parkingFeasibility.totalProjectCostEok}억원 / 예상매각가치 ${parkingFeasibility.estimatedExitValueEok}억원 / ROI ${parkingFeasibility.roiPercent}%`,
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      notifyStudio('건축개요표가 복사되었습니다! PPT·한글·엑셀·CAD에 바로 붙여넣으세요.');
    } catch {
      notifyStudio('클립보드 복사 권한을 확인해 주세요.');
    }
  };

  const handleDownload8PagePdfReport = async () => {
    try {
      setIsGeneratingPdf(true);
      // Capture current WebGL canvas or 2D/3D canvas for Cover Sheet
      const webglCanvas = document.querySelector(
        'canvas[data-engine]'
      ) as HTMLCanvasElement | null;
      const snapCanvas =
        viewMode === '3d-webgl' && webglCanvas ? webglCanvas : canvasRef.current;
      const snapUrl = snapCanvas ? snapCanvas.toDataURL('image/jpeg', 0.9) : undefined;
      const curAlt = designAlts.find((a) => a.id === activeAltId);

      await generateMultiPageSiteAnalysisPdf({
        address,
        lat,
        lng,
        radiusMeters,
        gis,
        activeTargetSite,
        zoningRule,
        parkingFeasibility,
        solarImpact,
        sectionProfile,
        siteStats,
        evaluatedAlts,
        activeAltTitle: curAlt?.title || '현재 계획안',
        viewportSnapshotDataUrl: snapUrl,
        ledgerRecords,
        tradeRecords,
      });
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  const handleDownloadSketchUpDae = () => {
    const daeStr = generateArchiMapSketchUpColladaDae(gis, {
      includeTerrain: true,
      newMass: {
        enabled: enableNewMass,
        floors: newMassFloors,
        heightMeters: newMassHeightM,
        setbackRatio: newMassSetbackRatio,
      },
      customSitePolygon: activeTargetSite.polygon,
      customSiteOffset: activeTargetSite.offset,
      massParts: generatedMass.parts,
    });
    downloadFile(
      daeStr,
      `LCB-SITE-SketchUp-3D-${radiusMeters}m.dae`,
      'model/vnd.collada+xml;charset=utf-8'
    );
  };

  const handleDownloadSketchUpRb = () => {
    const rbStr = generateSketchUpRubyScript(gis, {
      newMass: {
        enabled: enableNewMass,
        floors: newMassFloors,
        heightMeters: newMassHeightM,
        setbackRatio: newMassSetbackRatio,
      },
    });
    downloadFile(
      rbStr,
      `LCB-SITE-SketchUp-AutoBuild-${radiusMeters}m.rb`,
      'text/plain;charset=utf-8'
    );
  };

  const handleDownload3dBundleZip = async () => {
    setIsGenerating3dm(true);
    try {
      const zip = new JSZip();
      const newMassOpts = {
        enabled: enableNewMass,
        floors: newMassFloors,
        heightMeters: newMassHeightM,
        setbackRatio: newMassSetbackRatio,
      };

      // Include 100% Genuine Rhino .3dm WASM Binary inside the ZIP too!
      try {
        const rhinoBytes = await generateNativeRhino3dmBinary(gis, {
          includeTerrain: true,
          customSitePolygon: activeTargetSite.polygon,
          customSiteOffset: activeTargetSite.offset,
          massParts: generatedMass.parts,
          enableNewMass,
        });
        zip.file(`00_Rhino_Native_Model_${radiusMeters}m.3dm`, rhinoBytes);
      } catch {
        // Fallback if WASM unavailable
      }

      zip.file(
        `01_SketchUp_COLLADA_${radiusMeters}m.dae`,
        generateArchiMapSketchUpColladaDae(gis, {
          includeTerrain: true,
          newMass: newMassOpts,
          customSitePolygon: activeTargetSite.polygon,
          customSiteOffset: activeTargetSite.offset,
          massParts: generatedMass.parts,
        })
      );
      zip.file(
        `02_Rhino_AutoCAD_3D_${radiusMeters}m.dxf`,
        generateArchiMap3dDxf(gis, {
          includeTerrain: true,
          newMass: newMassOpts,
          customSitePolygon: activeTargetSite.polygon,
          customSiteOffset: activeTargetSite.offset,
          massParts: generatedMass.parts,
        })
      );
      zip.file(
        `03_Universal_Mesh_${radiusMeters}m.obj`,
        generateArchiMap3dObj(gis, {
          includeTerrain: true,
          steppedTerrain: false,
          contourStepM: laserContourStepM,
          newMass: newMassOpts,
        })
      );
      zip.file(
        `04_SketchUp_Ruby_Generator_${radiusMeters}m.rb`,
        generateSketchUpRubyScript(gis, { newMass: newMassOpts })
      );
      zip.file(
        `README_스케치업_라이노_열기안내.txt`,
        [
          `[LCB SITE 3D 대지·주변매스·지형 통합 패키지 (반경 R=${radiusMeters}m)]`,
          `대상지: ${address} (${activeTargetSite.jibunLabel}, ${activeTargetSite.areaSqm.toLocaleString()}㎡)`,
          `포함 레이어: 01_지형(NGII DEM) / 02_등고선 / 03_주변건물(${gis.buildings.length}동) / 04_계획대지 / 05_신축계획매스 / 06_실폭도로`,
          ``,
          `1. Rhino 3D (라이노 7 / 8 정품 직결)`,
          `   - '00_Rhino_Native_Model_${radiusMeters}m.3dm' 파일을 더블클릭(Open)하면 정품 레이어·미터단위·건물속성(UserText)이 바로 열립니다!`,
          ``,
          `2. SketchUp (스케치업 Free 웹버전 & Pro 데스크톱 공통)`,
          `   - 메뉴 [파일(File)] -> [가져오기(Import)] -> '01_SketchUp_COLLADA_${radiusMeters}m.dae' 선택!`,
          `   - 미터(m) 실측 스케일, 그룹, 재질 색상이 100% 보존되어 바로 열립니다.`,
          ``,
          `3. AutoCAD / Revit`,
          `   - '02_Rhino_AutoCAD_3D_${radiusMeters}m.dxf' 파일을 Open 하세요.`,
        ].join('\n')
      );

      const blob = await zip.generateAsync({ type: 'uint8array' });
      downloadFile(
        blob,
        `LCB-SITE-3D-MODEL-PACKAGE-${radiusMeters}m.zip`,
        'application/zip'
      );
    } finally {
      setIsGenerating3dm(false);
    }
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
      {/* TOP ARCHIMAP BAR (모노크롬 + 레드 포인트 건축 스튜디오 헤더) */}
      <div className="h-11 bg-neutral-950 border-b border-neutral-800 px-3 flex items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 overflow-x-auto [scrollbar-width:none]">
          <button
            onClick={() => setCollapseLeft((v) => !v)}
            className="px-2 py-1 bg-neutral-900 hover:bg-neutral-800 border border-neutral-700 text-[11px] font-bold text-neutral-200 shrink-0"
            title={collapseLeft ? '좌측 설정 패널 펼치기' : '좌측 설정 패널 접기 (뷰포트 확대)'}
          >
            {collapseLeft ? '▶ 설정 펼치기' : '◀ 패널 접기'}
          </button>

          {/* Style Preset Selector */}
          <div className="flex items-center gap-0.5 bg-neutral-900 p-0.5 border border-neutral-700 shrink-0">
            {ARCHIMAP_STYLE_PRESETS.map((st) => (
              <button
                key={st.id}
                onClick={() => setStylePreset(st)}
                className={`px-2 py-1 text-[11px] font-bold transition-colors ${
                  stylePreset.id === st.id
                    ? 'bg-white text-neutral-950'
                    : 'text-neutral-400 hover:text-white'
                }`}
              >
                {st.name.split(' ')[1]}
              </button>
            ))}
          </div>

          <button
            onClick={() => setShowUnderlay((v) => !v)}
            className={`px-2.5 py-1 border text-[11px] font-bold shrink-0 ${
              showUnderlay
                ? 'bg-white border-white text-neutral-950'
                : 'bg-neutral-900 border-neutral-700 text-neutral-300 hover:text-white'
            }`}
            title="2D 도면 및 3D WebGL 지형 표면에 실제 위성 항공영상을 매핑합니다"
          >
            항공사진 {showUnderlay ? '켬' : '끔'}
          </button>

          <button
            onClick={() => setIsPlayingSolar((v) => !v)}
            className={`px-2.5 py-1 border text-[11px] font-black shrink-0 ${
              isPlayingSolar
                ? 'bg-amber-400 border-amber-300 text-neutral-950'
                : 'bg-neutral-900 border-neutral-700 text-neutral-200 hover:text-white'
            }`}
            title="일출(06:30)부터 일몰(18:30)까지 실시간 태양 궤적과 건물 그림자 변화를 연속 재생합니다"
          >
            {isPlayingSolar ? `⏸ ${formatSolarTime(solarHour)}` : '▶ 일조 타임랩스'}
          </button>

          <button
            onClick={() => setShowSourceModal(true)}
            className="hidden lg:inline-block px-2 py-1 bg-neutral-900 hover:bg-neutral-800 border border-neutral-700 text-[11px] font-bold text-neutral-300 shrink-0"
          >
            자료 출처
          </button>
        </div>

        {/* Right: 2D / 3D / WebGL Switcher & Unified Monochrome+Red Export Menu */}
        <div className="flex items-center gap-1.5 shrink-0">
          <div className="flex items-center bg-neutral-900 border border-neutral-700 p-0.5">
            <button
              onClick={() => setViewMode('2d')}
              className={`px-2.5 py-1 text-[11px] font-black ${
                viewMode === '2d'
                  ? 'bg-white text-neutral-950'
                  : 'text-neutral-300 hover:text-white'
              }`}
            >
              2D 평면
            </button>
            <button
              onClick={() => setViewMode('3d-iso')}
              className={`px-2.5 py-1 text-[11px] font-black ${
                viewMode === '3d-iso'
                  ? 'bg-white text-neutral-950'
                  : 'text-neutral-300 hover:text-white'
              }`}
            >
              3D 도면
            </button>
            <button
              onClick={() => setViewMode('3d-webgl')}
              className={`px-2.5 py-1 text-[11px] font-black ${
                viewMode === '3d-webgl'
                  ? 'bg-white text-neutral-950'
                  : 'text-neutral-300 hover:text-white'
              }`}
              title="마우스로 돌려 보는 실시간 3D — 그림자·지형까지 표시 (드래그 회전 · 휠 확대)"
            >
              3D 실시간
            </button>
            <button
              onClick={() => {
                setViewMode('3d-explode');
                setRightTab('explode');
                setCollapseRight(false);
              }}
              className={`px-2.5 py-1 text-[11px] font-black ${
                viewMode === '3d-explode'
                  ? 'bg-white text-neutral-950'
                  : 'text-neutral-300 hover:text-white'
              }`}
            >
              층 분해
            </button>
          </div>

          <button
            onClick={handleDownload8PagePdfReport}
            disabled={isGeneratingPdf}
            className="px-3 py-1 bg-red-600 hover:bg-red-500 text-white text-[11px] font-black disabled:opacity-60"
            title="표지·지적·도로·건물·단면·일조·대안비교·사업수지 8페이지 A3 종합 PDF 보고서 자동 조판"
          >
            {isGeneratingPdf ? 'PDF 만드는 중…' : 'PDF 보고서 (8쪽)'}
          </button>

          {/* 통합 3D · CAD · 대장 내보내기 드롭다운 (상단 원색 버튼 난립 해소) */}
          <div className="relative">
            <button
              onClick={() => setShowExportMenu((v) => !v)}
              disabled={isGenerating3dm}
              className="px-3 py-1 bg-white hover:bg-neutral-200 text-neutral-950 text-[11px] font-black disabled:opacity-60 flex items-center gap-1"
            >
              <span>{isGenerating3dm ? '3D 생성중...' : '3D · 도면 받기 ▾'}</span>
            </button>
            {showExportMenu && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setShowExportMenu(false)}
                />
                <div className="absolute right-0 top-9 w-64 bg-neutral-950 border border-neutral-600 shadow-2xl p-2 z-50 space-y-1 text-xs">
                  <div className="px-2 py-1 font-mono text-[10px] text-neutral-400 border-b border-neutral-800">
                    3D BIM · CAD · 보드 내보내기
                  </div>
                  <button
                    onClick={() => {
                      setShowExportMenu(false);
                      handleDownloadNativeRhino3dm();
                    }}
                    className="w-full px-2.5 py-1.5 text-left font-black bg-neutral-900 hover:bg-white hover:text-neutral-950 text-white flex justify-between"
                  >
                    <span>정품 라이노 모델</span>
                    <span className="font-mono text-[10px] opacity-70">.3DM</span>
                  </button>
                  <button
                    onClick={() => {
                      setShowExportMenu(false);
                      handleDownloadSketchUpDae();
                    }}
                    className="w-full px-2.5 py-1.5 text-left font-bold bg-neutral-900 hover:bg-white hover:text-neutral-950 text-neutral-200 flex justify-between"
                  >
                    <span>스케치업 표준 모델</span>
                    <span className="font-mono text-[10px] opacity-70">.DAE</span>
                  </button>
                  <button
                    onClick={() => {
                      setShowExportMenu(false);
                      handleDownloadRhino3dDxf();
                    }}
                    className="w-full px-2.5 py-1.5 text-left font-bold bg-neutral-900 hover:bg-white hover:text-neutral-950 text-neutral-200 flex justify-between"
                  >
                    <span>캐드·라이노 3D 도면</span>
                    <span className="font-mono text-[10px] opacity-70">3D .DXF</span>
                  </button>
                  <button
                    onClick={() => {
                      setShowExportMenu(false);
                      handleDownload3dBundleZip();
                    }}
                    className="w-full px-2.5 py-1.5 text-left font-bold bg-neutral-900 hover:bg-white hover:text-neutral-950 text-neutral-200 flex justify-between"
                  >
                    <span>3D 전체 통합 패키지</span>
                    <span className="font-mono text-[10px] opacity-70">.ZIP</span>
                  </button>
                  <div className="border-t border-neutral-800 my-1" />
                  <button
                    onClick={() => {
                      setShowExportMenu(false);
                      handleDownloadA3PresentationBoard();
                    }}
                    className="w-full px-2.5 py-1.5 text-left font-bold bg-neutral-900 hover:bg-white hover:text-neutral-950 text-neutral-200 flex justify-between"
                  >
                    <span>A3 프레젠테이션 보드</span>
                    <span className="font-mono text-[10px] opacity-70">.PNG</span>
                  </button>
                  <button
                    onClick={() => {
                      setShowExportMenu(false);
                      handleDownloadViewportSvg();
                    }}
                    className="w-full px-2.5 py-1.5 text-left font-bold bg-neutral-900 hover:bg-white hover:text-neutral-950 text-neutral-200 flex justify-between"
                  >
                    <span>일러스트 레이어 벡터</span>
                    <span className="font-mono text-[10px] opacity-70">.SVG</span>
                  </button>
                </div>
              </>
            )}
          </div>

          <button
            onClick={() => setCollapseRight((v) => !v)}
            className="px-2 py-1 bg-neutral-900 hover:bg-neutral-800 border border-neutral-700 text-[11px] font-bold text-neutral-200"
            title={collapseRight ? '우측 분석 패널 펼치기' : '우측 분석 패널 접기 (뷰포트 확대)'}
          >
            {collapseRight ? '분석 펼치기 ◀' : '패널 접기 ▶'}
          </button>
        </div>
      </div>

      {/* MAIN 3-COLUMN WORKSPACE */}
      <div className="flex-1 flex overflow-hidden">
        {/* LEFT SIDEBAR: AREA + DATE·TIME + LAYER TREE */}
        <aside className={`${collapseLeft ? 'hidden' : 'w-64 2xl:w-72 flex'} bg-neutral-900 border-r border-neutral-800 flex-col overflow-y-auto p-3 space-y-4 text-xs shrink-0`}>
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

          {gis.isRealGisData && gis.targetSiteAreaSqm === 0 && combinedParcels.length === 0 && (
            <div className="p-2.5 border border-amber-500 bg-amber-500/10 text-amber-200 text-[11px] leading-relaxed">
              주소 위치에서 대상 필지를 찾지 못했어요. 법규·주차·사업수지 숫자는 대지면적이 정해져야 의미가 있으니, <b>2D 평면</b>에서 대지 필지를 눌러 선택해 주세요.
            </div>
          )}
          {/* 처음 쓰는 사람을 위한 안내 */}
          <details
            open={(() => { try { return localStorage.getItem('lcb_studio_guide') !== 'closed'; } catch { return true; } })()}
            onToggle={(e) => { try { localStorage.setItem('lcb_studio_guide', (e.currentTarget as HTMLDetailsElement).open ? 'open' : 'closed'); } catch { /* ignore */ } }}
            className="p-2.5 border border-neutral-700 text-[11px] leading-relaxed text-neutral-300 space-y-0.5"
          >
            <summary className="font-black text-white mb-1 cursor-pointer select-none">이 화면에서 할 수 있는 것</summary>
            <div>① <b className="text-white">2D·3D 모두</b> 건물·필지를 클릭해 대장 확인 (<b className="text-amber-300">Shift+클릭</b> 다중필지 합필)</div>
            <div>② 아래 <b className="text-white">계획 매스</b>로 법규 볼륨 및 <b className="text-orange-300">동지 일조침해 전·후</b> 실시간 검토</div>
            <div>③ 오른쪽 <b className="text-white">환경 분석</b>에서 일조·그림자·일조시간·경사·도보 분석</div>
            <div>④ 위쪽 <b className="text-white">3D · 도면 받기 ▾</b>에서 스케치업·라이노·CAD 파일, <b className="text-white">PDF 보고서</b>로 8쪽 보고서 저장</div>
          </details>
          {/* 01. AREA */}
          <div className="p-2.5 bg-neutral-950 border border-neutral-800 space-y-2">
            <div className="font-mono text-[10px] font-bold text-neutral-400 uppercase">
              분석 영역 · 반경
            </div>
            <div className="grid grid-cols-3 gap-1">
              {(
                [
                  { id: 'circle', label: '원형' },
                  { id: 'rect', label: '사각형' },
                  { id: 'polygon', label: '다각형' },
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

          {/* 03. PROPOSED NEW MASSING + 5 TYPOLOGIES + ALT A/B/C + MUNICIPAL ORDINANCE */}
          <div className="p-2.5 bg-neutral-950 border border-neutral-800 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] font-bold text-red-400 uppercase">
                ★ 계획 매스 · 조례 · 대안 스터디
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
            <label
              className="flex items-center justify-between gap-2 cursor-pointer text-[10px]"
              title="대지 경계 안에 중심(또는 면적 절반 이상)이 있는 기존 건물을 2D·3D·그림자·일조·내보내기에서 모두 뺍니다 (철거 전제)"
            >
              <span className="text-neutral-400">
                대지 안 기존 건물 숨기기
                <span className="text-neutral-600">
                  {siteBuildingIds.size > 0 ? ` · ${siteBuildingIds.size}동` : ' · 해당 없음'}
                </span>
              </span>
              <input
                type="checkbox"
                checked={hideSiteBuildings}
                onChange={(e) => setHideSiteBuildings(e.target.checked)}
                className="accent-red-500"
              />
            </label>
            {enableNewMass && (
              <div className="space-y-2 pt-1 border-t border-neutral-800">
                {/* Alt A / B / C Quick Switcher */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[10px]">
                    <span className="text-neutral-400 font-bold">설계 대안 (Alt 비교)</span>
                    <button
                      onClick={handleSaveCurrentToActiveAlt}
                      className="text-amber-300 hover:underline font-bold"
                      title="현재 슬라이더·매스유형을 선택된 Alt에 덮어씁니다"
                    >
                      현재값 저장
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    {designAlts.map((alt, i) => (
                      <button
                        key={alt.id}
                        onClick={() => handleSelectDesignAlt(alt)}
                        className={`py-1 px-1 text-[10px] font-black border truncate ${
                          activeAltId === alt.id
                            ? 'bg-red-600 text-white border-red-400'
                            : 'bg-neutral-900 text-neutral-300 border-neutral-700 hover:bg-neutral-800'
                        }`}
                        title={alt.title}
                      >
                        Alt {String.fromCharCode(65 + i)} ({alt.floors}F)
                      </button>
                    ))}
                  </div>
                </div>

                {/* 5 Architectural Massing Typologies */}
                <div className="space-y-1">
                  <span className="text-[10px] text-neutral-400 font-bold">
                    건축 매스 배치 유형 (5종)
                  </span>
                  <div className="grid grid-cols-2 gap-1">
                    {MASS_TYPOLOGY_META.map((tm) => (
                      <button
                        key={tm.id}
                        onClick={() => setMassTypology(tm.id)}
                        title={tm.shortDesc}
                        className={`px-1.5 py-1 text-left text-[10px] font-bold border truncate ${
                          massTypology === tm.id
                            ? 'bg-white text-neutral-950 border-white'
                            : 'bg-neutral-900 text-neutral-300 border-neutral-800 hover:bg-neutral-800'
                        }`}
                      >
                        {tm.labelKo}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Building Program Use Selector (for Statutory Parking Calculation) */}
                <div className="space-y-1">
                  <span className="text-[10px] text-neutral-400 font-bold">
                    계획 주용도 (부설주차장 산정 기준)
                  </span>
                  <select
                    value={programUse}
                    onChange={(e) => setProgramUse(e.target.value as BuildingProgramUse)}
                    className="w-full bg-neutral-900 border border-neutral-700 text-white text-[11px] font-bold px-2 py-1"
                  >
                    {PROGRAM_USE_META.map((pu) => (
                      <option key={pu.id} value={pu.id}>
                        {pu.labelKo}
                      </option>
                    ))}
                  </select>
                </div>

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

                {/* 매스 방위각 회전 & 동서/남북 배치 미세 이동 컨트롤 */}
                <div className="p-2 bg-neutral-900/80 border border-neutral-800 space-y-1.5">
                  <div className="flex items-center justify-between text-[10px]">
                    <span className="font-bold text-neutral-300">
                      매스 회전 · 배치 이동 (일조침해 회피용)
                    </span>
                    {(massRotationDeg !== 0 || massOffsetXM !== 0 || massOffsetYM !== 0) && (
                      <button
                        onClick={() => {
                          setMassRotationDeg(0);
                          setMassOffsetXM(0);
                          setMassOffsetYM(0);
                        }}
                        className="text-[10px] text-amber-300 underline"
                      >
                        원위치
                      </button>
                    )}
                  </div>
                  <div className="space-y-0.5">
                    <div className="flex justify-between text-[10px]">
                      <span className="text-neutral-400">회전각</span>
                      <span className="font-mono text-white">{massRotationDeg}°</span>
                    </div>
                    <input
                      type="range"
                      min={-90}
                      max={90}
                      step={5}
                      value={massRotationDeg}
                      onChange={(e) => setMassRotationDeg(parseInt(e.target.value, 10))}
                      className="w-full accent-amber-400"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <div>
                      <div className="flex justify-between text-[10px]">
                        <span className="text-neutral-400">동서(ΔX)</span>
                        <span className="font-mono text-white">{massOffsetXM}m</span>
                      </div>
                      <input
                        type="range"
                        min={-20}
                        max={20}
                        step={1}
                        value={massOffsetXM}
                        onChange={(e) => setMassOffsetXM(parseInt(e.target.value, 10))}
                        className="w-full accent-sky-400"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between text-[10px]">
                        <span className="text-neutral-400">남북(ΔY)</span>
                        <span className="font-mono text-white">{massOffsetYM}m</span>
                      </div>
                      <input
                        type="range"
                        min={-20}
                        max={20}
                        step={1}
                        value={massOffsetYM}
                        onChange={(e) => setMassOffsetYM(parseInt(e.target.value, 10))}
                        className="w-full accent-sky-400"
                      />
                    </div>
                  </div>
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

                {/* Live Calculated BCR / FAR / GFA + Municipal Ordinance + Statutory Parking Card */}
                <div className="p-2 bg-neutral-900 border border-neutral-800 space-y-1.5 text-[10px]">
                  <div className="flex justify-between">
                    <span className="text-neutral-400">계획 대지면적</span>
                    <span className="font-mono font-bold text-white">
                      {newMassMetrics.siteArea.toLocaleString()} ㎡ ({activeTargetSite.parcelCount}필지)
                    </span>
                  </div>
                  {!(combinedParcels.length > 0 ? combinedParcels.every((p) => p.areaFromRegistry) : gis.targetAreaFromRegistry) && newMassMetrics.siteArea > 0 && (
                    <div className="text-[9px] text-amber-300">
                      토지대장 면적을 못 받아 지적도 도형으로 계산한 값입니다 — 토지이음·토지대장과 몇 ㎡ 다를 수 있어요.
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span className="text-neutral-400">건축면적 / 지상연면적</span>
                    <span className="font-mono font-bold text-white">
                      {newMassMetrics.footprintSqm.toLocaleString()}㎡ /{' '}
                      {newMassMetrics.gfaSqm.toLocaleString()}㎡
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-neutral-400">
                      건폐율 (조례 {newMassMetrics.legalMaxBcr ?? '—'}% / 법 {newMassMetrics.nationalMaxBcr ?? '—'}%)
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
                      {newMassMetrics.isBcrOk == null ? '' : newMassMetrics.isBcrOk ? '적합' : '조례초과'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-neutral-400">
                      용적률 (조례 {newMassMetrics.legalMaxFar ?? '—'}% / 법 {newMassMetrics.nationalMaxFar ?? '—'}%)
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
                      {newMassMetrics.isFarOk == null ? '' : newMassMetrics.isFarOk ? '적합' : '조례초과'}
                    </span>
                  </div>
                  <div className="text-[10px] leading-snug text-emerald-300/90 font-medium">
                    {newMassMetrics.zoningName
                      ? `${newMassMetrics.ordinanceRef} 기준 참고값 — 조례 개정·지구단위계획으로 달라질 수 있으니 토지이음(eum.go.kr)에서 꼭 확인하세요.`
                      : '대지 용도지역을 알 수 없어 조례 한도를 표시하지 않습니다.'}
                  </div>

                  {/* Statutory Parking & Basement Summary + Jump to Feasibility Tab */}
                  <div className="border-t border-neutral-800 pt-1.5 space-y-1">
                    <div className="flex justify-between">
                      <span className="text-neutral-400">법정 의무 주차 / 지하층</span>
                      <span className="font-mono font-bold text-sky-300">
                        {parkingFeasibility.requiredParkingSpaces}대 · 지하 {parkingFeasibility.basementFloors}F ({parkingFeasibility.basementGfaSqm.toLocaleString()}㎡)
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-neutral-400">추정 총사업비 / 예상 ROI</span>
                      <span className="font-mono font-bold text-amber-300">
                        {parkingFeasibility.totalProjectCostEok}억 / ROI {parkingFeasibility.roiPercent}%
                      </span>
                    </div>
                    <button
                      onClick={() => setRightTab('feasibility')}
                      className="w-full py-1 mt-0.5 bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-[10px] font-bold text-sky-300"
                    >
                      → 우측 [대안·사업성] 상세 비교표 열기
                    </button>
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

                  {/* 동지 일조권 수인한도 침해 시뮬레이션 (신축 전·후 비교) */}
                  <div className="border-t border-neutral-800 pt-1.5 space-y-1.5">
                    <label className="flex items-center justify-between cursor-pointer">
                      <span className="text-[10px] font-bold text-orange-300">
                        ☀ 동지 일조권 침해 검토 (대법원 수인한도)
                      </span>
                      <input
                        type="checkbox"
                        checked={highlightSolarImpact}
                        onChange={(e) => setHighlightSolarImpact(e.target.checked)}
                        className="accent-orange-500"
                      />
                    </label>
                    <div className="flex justify-between">
                      <span className="text-neutral-400">수인한도 침해 발생</span>
                      <span
                        className={`font-mono font-black ${
                          solarImpact.infringedCount > 0
                            ? 'text-orange-400'
                            : 'text-emerald-400'
                        }`}
                      >
                        {solarImpact.infringedCount > 0
                          ? `⚠ ${solarImpact.infringedCount}개동 침해 주의`
                          : '0개동 (모두 적법 유지)'}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-neutral-400">일조 감소 건물 / 최대감소</span>
                      <span className="font-mono text-neutral-200">
                        {solarImpact.impactedCount}동 / -{solarImpact.maxLossMinutes}분
                      </span>
                    </div>
                    {solarImpact.worstBuildings.length > 0 && (
                      <div className="space-y-0.5 pt-0.5">
                        {solarImpact.worstBuildings.slice(0, 3).map((wb) => (
                          <div
                            key={wb.buildingId}
                            className="flex justify-between text-[9px] font-mono text-neutral-300"
                          >
                            <span className="truncate max-w-[115px]">
                              {wb.isNewlyInfringed ? '⚠ ' : '· '}
                              {wb.name}
                            </span>
                            <span
                              className={
                                wb.isNewlyInfringed
                                  ? 'text-orange-300 font-bold'
                                  : 'text-neutral-400'
                              }
                            >
                              총{wb.beforeTotalHrs}→{wb.afterTotalHrs}h (-{wb.lossMinutes}m)
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                    <div className="text-[9px] leading-snug text-neutral-500">
                      동지(12/22) 09~15시 총 4시간 또는 08~16시 연속 2시간 확보 기준 인접 건물 수광 변화량입니다.
                    </div>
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

          <details open className="bg-neutral-950 border border-neutral-800 group">
            <summary className="px-2.5 py-2 cursor-pointer text-[11px] font-black text-neutral-200 hover:text-white select-none">해·그림자 날짜와 시각 · 타임랩스</summary>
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

            {/* 기간: 연간(3계절 궤적+일조시간) / 월별(1~12월 선택) / 일별(실시간 그림자) */}
            <div className="grid grid-cols-3 gap-1">
              {(
                [
                  { id: 'year', label: '연간 궤적' },
                  { id: 'month', label: '월별 선택' },
                  { id: 'day', label: '일별 시각' },
                ] as const
              ).map((pm) => (
                <button
                  key={pm.id}
                  onClick={() => {
                    setPeriodMode(pm.id);
                    if (pm.id === 'year' && activeEnvId === 'none') {
                      setActiveEnvId('env_sunhr');
                    }
                  }}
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

            {periodMode === 'month' ? (
              <div className="grid grid-cols-6 gap-1">
                {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((m) => (
                  <button
                    key={m}
                    onClick={() => {
                      setSolarMonth(m);
                      setSolarDay(21);
                    }}
                    className={`py-1 text-[10px] font-mono font-bold border ${
                      solarMonth === m
                        ? 'bg-amber-400 text-neutral-950 border-amber-300'
                        : 'bg-neutral-900 text-neutral-300 border-neutral-800 hover:bg-neutral-800'
                    }`}
                  >
                    {m}월
                  </button>
                ))}
              </div>
            ) : (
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
            )}

            {/* 시각 (태양시) Slider + Timelapse Play Button */}
            <div className="space-y-1.5">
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
              <button
                onClick={() => setIsPlayingSolar((v) => !v)}
                className={`w-full py-1.5 text-[11px] font-black border ${
                  isPlayingSolar
                    ? 'bg-amber-400 text-neutral-950 border-amber-300'
                    : 'bg-neutral-900 hover:bg-neutral-800 text-amber-300 border-neutral-700'
                }`}
              >
                {isPlayingSolar
                  ? '⏸ 일조 애니메이션 일시정지'
                  : '▶ 일출(06:30) → 일몰(18:30) 그림자 연속 재생'}
              </button>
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
          {/* 3D Camera Orbit Bar when in 3D Canvas mode (WebGL has its own built-in OrbitControls bar) */}
          {viewMode !== '2d' && viewMode !== '3d-webgl' && (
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
              <div className="flex items-center gap-1 border-l border-neutral-700 pl-2">
                {(
                  [
                    { label: '남동', yaw: 38, pitch: 54 },
                    { label: '남서', yaw: 322, pitch: 54 },
                    { label: '북측일조', yaw: 180, pitch: 48 },
                    { label: '조감', yaw: 35, pitch: 76 },
                  ] as const
                ).map((preset) => (
                  <button
                    key={preset.label}
                    onClick={() => {
                      setCamYawDeg(preset.yaw);
                      setCamPitchDeg(preset.pitch);
                    }}
                    className="px-1.5 py-0.5 bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-[10px] font-bold text-neutral-200"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Main Interactive Viewport: Three.js Real-Time Shadow WebGL OR 2D/3D Architectural Canvas */}
          <div className="relative max-w-full shadow-2xl border border-neutral-800 bg-white">
            {viewMode === '3d-webgl' && (
              <Suspense
                fallback={
                  <div className="w-[760px] max-w-full h-[720px] max-h-[calc(100vh-7.5rem)] bg-neutral-900 text-neutral-200 flex items-center justify-center text-xs">
                    3D 화면 준비 중…
                  </div>
                }
              >
                <ThreeSiteViewport
                  gis={gis}
                  lat={lat}
                  radiusMeters={radiusMeters}
                  areaShape={areaShape}
                  stylePreset={stylePreset}
                  showUnderlay={showUnderlay}
                  underlayDataUrl={effectiveUnderlayUrl}
                  layerVis={layerVis}
                  periodMode={periodMode}
                  solarMonth={solarMonth}
                  solarDay={solarDay}
                  solarHour={solarHour}
                  solarAltitudeDeg={solarPos.altitudeDeg}
                  solarAzimuthDeg={solarPos.azimuthDeg}
                  isDaylight={solarPos.isDaylight}
                  explodeMode={false}
                  explodeGapM={explodeGapM}
                  enableNewMass={enableNewMass}
                  massParts={generatedMass.parts}
                  showNorthSlant={showNorthSlant}
                  showLegalEnvelope={showLegalEnvelope}
                  legalEnvelopeFloors={newMassMetrics.envMaxFloors}
                  legalEnvelopeSetbackRatio={newMassSetbackRatio}
                  legalEnvelopeSunCut={newMassMetrics.envAppliesSunCut}
                  activeSitePolygon={activeTargetSite.polygon}
                  activeSiteOffset={activeTargetSite.offset}
                  selectedBuilding={selectedBuilding}
                  selectedParcel={selectedParcel}
                  highlightSolarImpact={highlightSolarImpact}
                  solarImpactByBldg={solarImpact.byBuildingId}
                  activeEnvId={activeEnvId}
                  envCells={envGridResult.cells}
                  viewshedPoints={viewshedResult.polygonPoints}
                  showSectionCut={rightTab === 'section'}
                  sectionAngleDeg={sectionAngleDeg}
                  getBuildingColor={getBuildingColor}
                  getParcelColor={getParcelColor}
                  onSelectBuilding={(b) => {
                    setSelectedBuilding(b);
                    setRightTab('diagram');
                  }}
                  onToggleTransit={() =>
                    setLayerVis((prev) => ({ ...prev, transitPois: !prev.transitPois }))
                  }
                  onSelectParcel={(p, shiftKey) => {
                    setSelectedParcel(p);
                    if (shiftKey) {
                      updateCombinedParcels((prev) => {
                        const exists = prev.some((it) => it.id === p.id);
                        return exists
                          ? prev.filter((it) => it.id !== p.id)
                          : [...prev, p];
                      });
                    }
                  }}
                />
              </Suspense>
            )}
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
              className={`${
                viewMode === '3d-webgl' ? 'hidden' : 'block'
              } max-h-[calc(100vh-7.5rem)] max-w-full w-auto object-contain ${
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
                      ['주거', '#f2c27b'],
                      ['상업·근생', '#ee8274'],
                      ['업무·산업', '#86a9d6'],
                      ['공공·문화', '#6fc0a3'],
                      ['미상', '#d9d5ce'],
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
              {(() => {
                if (!layerVis.transitPois || viewMode !== '3d-webgl') return null;
                // 화면 원판 안에 실제로 보이는 정류장만 센다
                const shown = gis.transits.filter((t) => Math.hypot(t.x, t.y) <= 326);
                const bus = shown.filter((t) => t.kind === 'bus').length;
                const sub = shown.length - bus;
                if (shown.length === 0) return null;
                return (
                  <div className="flex items-center gap-3 border-t border-neutral-300 pt-1 text-[10px] font-bold">
                    {bus > 0 && (
                      <span className="flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-full bg-[#1d4ed8] ring-2 ring-white outline outline-1 outline-neutral-950" />
                        버스정류장 ({bus})
                      </span>
                    )}
                    {sub > 0 && (
                      <span className="flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-full bg-[#7c3aed] ring-2 ring-white outline outline-1 outline-neutral-950" />
                        지하철·철도역 ({sub})
                      </span>
                    )}
                  </div>
                );
              })()}
            </div>
          </div>
        </main>

        {/* RIGHT 5-TAB CONSOLIDATED DOCK (대장·API | 법규·수지 | 환경·기후 | 단면·통계 | 출력·모형) */}
        <aside className={`${collapseRight ? 'hidden' : 'w-80 2xl:w-96 flex'} bg-neutral-900 border-l border-neutral-800 flex-col overflow-hidden shrink-0`}>
          {/* 5-Tab Single-Row Header Strip */}
          <div className="grid grid-cols-5 border-b border-neutral-800 bg-neutral-950 text-[11px] font-bold">
            {(
              [
                { id: 'diagram', label: '대장·API' },
                { id: 'feasibility', label: '법규·수지' },
                { id: 'analysis', label: '환경·기후' },
                { id: 'section', label: '단면·통계' },
                { id: 'explode', label: '출력·모형' },
              ] as { id: RightDockTab; label: string }[]
            ).map((t) => (
              <button
                key={t.id}
                onClick={() => setRightTab(t.id)}
                className={`py-2.5 px-1 border-r border-neutral-800 truncate transition-colors ${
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
                          {selectedBuilding.footprintAreaSqm
                            ? `${selectedBuilding.footprintAreaSqm.toLocaleString()}㎡`
                            : '미상'}{' '}
                          /{' '}
                          {selectedBuilding.totalFloorAreaSqm
                            ? `${selectedBuilding.totalFloorAreaSqm.toLocaleString()}㎡`
                            : '미상'}
                        </div>
                      </div>
                      <div className="p-2 bg-neutral-900 border border-neutral-800">
                        <div className="text-neutral-400 text-[10px]">
                          건폐율 / 용적률
                        </div>
                        <div className="font-bold text-white mt-0.5">
                          건폐율{' '}
                          {selectedBuilding.bcrPercent
                            ? `${selectedBuilding.bcrPercent}%`
                            : '미상'}{' '}
                          · 용적률{' '}
                          {selectedBuilding.farPercent
                            ? `${selectedBuilding.farPercent}%`
                            : '미상'}
                        </div>
                      </div>
                      <div className="p-2 bg-neutral-900 border border-neutral-800">
                        <div className="text-neutral-400 text-[10px]">
                          사용승인(준공연도) / 세대수
                        </div>
                        <div className="font-bold text-white mt-0.5">
                          {selectedBuilding.year ? `${selectedBuilding.year}년` : '연도 미상'} ·{' '}
                          {selectedBuilding.dwellingUnits != null
                            ? `${selectedBuilding.dwellingUnits}세대`
                            : '세대 미상'}
                        </div>
                      </div>
                      <div className="p-2 bg-neutral-900 border border-neutral-800">
                        <div className="text-neutral-400 text-[10px]">
                          주구조
                        </div>
                        <div className="font-bold text-white mt-0.5">
                          {selectedBuilding.structureName || '구조 미상'}
                        </div>
                      </div>
                      {enableNewMass && solarImpact.byBuildingId[selectedBuilding.id] && (
                        <div className="p-2 bg-neutral-900 border border-orange-500/40 col-span-2">
                          <div className="text-orange-300 text-[10px] font-bold">
                            ☀ 계획 매스 신축에 따른 동지 일조 변화
                          </div>
                          <div className="font-mono text-white mt-0.5 flex items-center justify-between">
                            <span>
                              총일조(09~15시):{' '}
                              {solarImpact.byBuildingId[selectedBuilding.id].beforeTotalHrs}h →{' '}
                              {solarImpact.byBuildingId[selectedBuilding.id].afterTotalHrs}h
                            </span>
                            <span
                              className={
                                solarImpact.byBuildingId[selectedBuilding.id].isNewlyInfringed
                                  ? 'text-orange-400 font-black'
                                  : 'text-emerald-400 font-bold'
                              }
                            >
                              {solarImpact.byBuildingId[selectedBuilding.id].isNewlyInfringed
                                ? `⚠ 수인한도 침해 (-${solarImpact.byBuildingId[selectedBuilding.id].lossMinutes}분)`
                                : `적법 유지 (-${solarImpact.byBuildingId[selectedBuilding.id].lossMinutes}분)`}
                            </span>
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="text-neutral-400">
                      2D 또는 3D 캔버스에서 건물을 클릭하면 상세 건축물대장 정보가 표시됩니다.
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
                          {selectedParcel.jibun} · 지목 [{selectedParcel.jimok || '미상'}]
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
                          {selectedParcel.officialPricePerSqm && selectedParcel.officialPricePerSqm > 0
                            ? `${selectedParcel.officialPricePerSqm.toLocaleString()} 원/㎡`
                            : '자료 없음'}
                        </div>
                      </div>
                      <div className="p-2 bg-neutral-900 border border-neutral-800 col-span-2">
                        <div className="text-neutral-400 text-[10px]">
                          도로접면 · 지형고저 · 지형형상
                        </div>
                        <div className="font-bold text-white mt-0.5">
                          {selectedParcel.roadSide || '미상'} ·{' '}
                          {selectedParcel.topographyHeight || '미상'} ·{' '}
                          {selectedParcel.topographyForm || '미상'}
                        </div>
                      </div>

                      {/* Multi-Parcel 합필 Controls */}
                      <div className="col-span-2 pt-1 space-y-1.5">
                        <div className="flex gap-1.5">
                          <button
                            onClick={() => {
                              updateCombinedParcels((prev) => {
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
                              onClick={() => updateCombinedParcels(() => [])}
                              className="px-2.5 py-1.5 bg-neutral-800 hover:bg-neutral-700 text-neutral-300 font-bold text-[11px]"
                            >
                              합필 초기화
                            </button>
                          )}
                        </div>
                        <div className="text-[10px] text-neutral-400">
                          💡 2D·3D 캔버스 또는 01 지도에서 <strong>Shift + 클릭</strong>으로 인접 필지를 합필하면 모든 도판·3D 모델에 즉시 반영됩니다. (현재:{' '}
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

                {/* MOLIT Building HUB (`건축HUB 표제부`) & Real Land Transaction (`국토부 실거래가`) Live Query Card */}
                <div className="p-3 bg-neutral-950 border border-neutral-800 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10px] font-bold text-sky-400 uppercase">
                      🏛 국토부 건축HUB 표제부 · 실거래가 API 연동
                    </span>
                    <button
                      onClick={() => setShowApiKeyBox((v) => !v)}
                      className="text-[10px] text-neutral-400 hover:text-white underline"
                    >
                      {showApiKeyBox ? 'API 키 닫기' : 'API 키 설정'}
                    </button>
                  </div>

                  <div className="text-[11px] bg-neutral-900 border border-neutral-800 p-2 space-y-1">
                    <div className="flex justify-between">
                      <span className="text-neutral-400">필지고유번호 (PNU)</span>
                      <span className="font-mono font-bold text-white">
                        {parsedPnu ? parsedPnu.pnu : 'VWorld PNU 조회 중...'}
                      </span>
                    </div>
                    {parsedPnu && (
                      <div className="flex justify-between text-[10px] text-neutral-400">
                        <span>법정동코드 {parsedPnu.sigunguCd}-{parsedPnu.bjdongCd}</span>
                        <span>본번 {parseInt(parsedPnu.bun, 10)}-{parseInt(parsedPnu.ji, 10)}</span>
                      </div>
                    )}
                  </div>

                  {showApiKeyBox && (
                    <div className="space-y-1.5 p-2 bg-neutral-900 border border-sky-500/40">
                      <div className="text-[10px] text-neutral-300">
                        공공데이터포털(<span className="font-mono">data.go.kr</span>) 일반 인증키(Decoding/Encoding 모두 자동 인식)
                      </div>
                      <input
                        type="password"
                        value={dataGoKrKey}
                        onChange={(e) => setDataGoKrKey(e.target.value)}
                        placeholder="data.go.kr 서비스키 붙여넣기..."
                        className="w-full px-2 py-1 bg-neutral-950 border border-neutral-700 text-white font-mono text-[11px]"
                      />
                    </div>
                  )}

                  <button
                    onClick={handleQueryKoreaPublicData}
                    disabled={isFetchingPublicData}
                    className="w-full py-2 bg-sky-500 hover:bg-sky-400 text-neutral-950 font-black text-xs disabled:opacity-60"
                  >
                    {isFetchingPublicData
                      ? '국토부 공공데이터 조회 중...'
                      : '건축HUB 건축물대장 표제부 · 최근 실거래가 조회'}
                  </button>

                  {publicDataMsg && (
                    <div className="text-[10px] text-amber-300 leading-snug">
                      {publicDataMsg}
                    </div>
                  )}

                  {ledgerRecords.length > 0 && (
                    <div className="space-y-1.5 pt-1 border-t border-neutral-800">
                      <div className="text-[10px] font-bold text-white">
                        대상 필지 건축물대장 표제부 ({ledgerRecords.length}건)
                      </div>
                      {ledgerRecords.slice(0, 3).map((lr, idx) => (
                        <div
                          key={idx}
                          className="p-2 bg-neutral-900 border border-neutral-800 text-[10px] space-y-0.5"
                        >
                          <div className="font-bold text-white">
                            {lr.bldNm || '표제부 건축물'} · {lr.mainPurpsCdNm}
                          </div>
                          <div className="text-neutral-300 font-mono">
                            지상{lr.grndFlrCnt}F/지하{lr.ugrndFlrCnt}F · 높이 {lr.heit}m · 연면적{' '}
                            {lr.totArea.toLocaleString()}㎡
                          </div>
                          <div className="text-neutral-400 font-mono">
                            건폐율 {lr.bcRat}% · 용적률 {lr.vlRat}% · 주차 {lr.totPkngCnt}대 · 승인{' '}
                            {lr.useAprDay || '미상'}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {tradeRecords.length > 0 && (
                    <div className="space-y-1.5 pt-1 border-t border-neutral-800">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold text-emerald-300">
                          시·군·구 최근 토지 실거래 (중위 평당 {medianTradePyeongManwon.toLocaleString()}만원)
                        </span>
                        {medianTradePyeongManwon > 0 && activeTargetSite.avgPrice > 0 && (
                          <button
                            onClick={() => {
                              const mult = +(
                                (medianTradePyeongManwon * 10000) /
                                3.3058 /
                                activeTargetSite.avgPrice
                              ).toFixed(2);
                              setMarketLandMultiplier(Math.max(0.8, Math.min(5.0, mult)));
                              setRightTab('feasibility');
                            }}
                            className="text-[10px] bg-emerald-600 px-1.5 py-0.5 text-white font-bold"
                          >
                            사업수지에 반영
                          </button>
                        )}
                      </div>
                      {tradeRecords.slice(0, 4).map((tr, idx) => (
                        <div
                          key={idx}
                          className="flex justify-between text-[10px] font-mono text-neutral-300 border-b border-neutral-800/60 pb-0.5"
                        >
                          <span className="truncate max-w-[185px]">
                            {tr.dealDate} {tr.dong} {tr.jibun} ({tr.dealAreaSqm}㎡)
                          </span>
                          <span className="text-amber-300 font-bold">
                            평당 {tr.pricePerPyeongManwon.toLocaleString()}만
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TAB 01-B: DESIGN ALTERNATIVES (Alt A/B/C), STATUTORY PARKING & PRO-FORMA FEASIBILITY */}
            {rightTab === 'feasibility' && (
              <div className="space-y-4">
                {gis.isRealGisData && gis.targetSiteAreaSqm === 0 && combinedParcels.length === 0 && (
                  <div className="p-2.5 border border-amber-500 bg-amber-500/10 text-amber-200 text-[11px] leading-relaxed">
                    주소 위치에서 대상 필지를 찾지 못했어요. 법규·주차·사업수지 숫자는 대지면적이 정해져야 의미가 있으니, <b>2D 평면</b>에서 대지 필지를 눌러 선택해 주세요.
                  </div>
                )}
                {/* Alt A / B / C Comparison Matrix */}
                <div className="p-3 bg-neutral-950 border border-neutral-800 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10px] font-bold text-red-400 uppercase">
                      신축 매스 3대 대안 비교 (Alt A · Alt B · Alt C)
                    </span>
                    <div className="flex gap-1">
                      <button
                        onClick={handleSaveCurrentToActiveAlt}
                        className="px-2 py-0.5 bg-neutral-800 hover:bg-neutral-700 text-[10px] font-bold text-amber-300"
                      >
                        현재 설정 저장
                      </button>
                      <button
                        onClick={handleDownloadAltBoard}
                        disabled={activeTargetSite.areaSqm <= 0}
                        className="px-2 py-0.5 bg-red-600 hover:bg-red-500 disabled:opacity-40 text-[10px] font-black text-white"
                        title="세 대안을 같은 각도의 액소노메트릭과 같은 기준 숫자로 나란히 놓은 A3 가로 도판(PNG)"
                      >
                        비교 도판 PNG
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2">
                    {evaluatedAlts.map((ea, idx) => {
                      const spec = designAlts[idx];
                      const isCurrent = activeAltId === ea.id;
                      return (
                        <div
                          key={ea.id}
                          onClick={() => spec && handleSelectDesignAlt(spec)}
                          className={`p-2.5 border cursor-pointer transition-all space-y-1 ${
                            isCurrent
                              ? 'bg-neutral-900 border-red-500'
                              : 'bg-neutral-950 border-neutral-800 hover:border-neutral-600'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-black text-white text-xs">
                              {isCurrent ? '▶ ' : ''}
                              {ea.title}
                            </span>
                            <span
                              className={`font-mono text-[10px] px-1.5 py-0.5 font-bold ${
                                ea.isCodeOk
                                  ? 'bg-emerald-950 text-emerald-300 border border-emerald-700'
                                  : 'bg-amber-950 text-amber-300 border border-amber-700'
                              }`}
                            >
                              {ea.isCodeOk ? '조례 적합' : '조례 초과'}
                            </span>
                          </div>
                          <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 text-[10px] font-mono text-neutral-300">
                            <span>유형: {ea.typologyLabel}</span>
                            <span>규모: 지상 {ea.floors}F ({ea.heightMeters}m)</span>
                            <span>연면적: {ea.aboveGfaSqm.toLocaleString()}㎡</span>
                            <span>건폐/용적: {ea.bcrPercent}% / {ea.farPercent}%</span>
                            <span>주차/지하: {ea.parkingSpaces}대 / 지하{ea.basementFloors}F</span>
                            <span
                              className={
                                ea.infringedCount > 0
                                  ? 'text-orange-400 font-bold'
                                  : 'text-emerald-400'
                              }
                            >
                              일조침해: {ea.infringedCount}동
                            </span>
                            <span>총사업비: {ea.totalCostEok}억원</span>
                            <span className="text-sky-300 font-bold">
                              예상 ROI: {ea.roiPercent}%
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Statutory Parking, Basement & Core Breakdown */}
                <div className="p-3 bg-neutral-950 border border-neutral-800 space-y-2">
                  <div className="font-mono text-[10px] font-bold text-sky-400 uppercase">
                    법정 부설주차장 · 지하주차장 · 코어 자동 산출
                  </div>
                  <div className="text-[10px] text-neutral-400">
                    {parkingFeasibility.parkingRuleLabel}
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <div className="p-2 bg-neutral-900 border border-neutral-800">
                      <div className="text-neutral-400 text-[10px]">법정 의무 주차대수</div>
                      <div className="font-mono font-black text-white mt-0.5">
                        총 {parkingFeasibility.requiredParkingSpaces} 대
                      </div>
                      <div className="text-[9px] text-neutral-400">
                        장애인 {parkingFeasibility.disabledParkingSpaces}대 · 전기차{' '}
                        {parkingFeasibility.evChargingSpaces}대
                      </div>
                    </div>
                    <div className="p-2 bg-neutral-900 border border-neutral-800">
                      <div className="text-neutral-400 text-[10px]">지하주차장 필요 층수</div>
                      <div className="font-mono font-black text-sky-300 mt-0.5">
                        지하 {parkingFeasibility.basementFloors} 개층
                      </div>
                      <div className="text-[9px] text-neutral-400">
                        지하연면적 {parkingFeasibility.basementGfaSqm.toLocaleString()}㎡
                      </div>
                    </div>
                    <div className="p-2 bg-neutral-900 border border-neutral-800">
                      <div className="text-neutral-400 text-[10px]">지상+지하 총연면적</div>
                      <div className="font-mono font-bold text-white mt-0.5">
                        {parkingFeasibility.totalGrossGfaSqm.toLocaleString()} ㎡
                      </div>
                      <div className="text-[9px] text-neutral-400">
                        {(parkingFeasibility.totalGrossGfaSqm / 3.3058).toFixed(1)} 평
                      </div>
                    </div>
                    <div className="p-2 bg-neutral-900 border border-neutral-800">
                      <div className="text-neutral-400 text-[10px]">승강기 / 임대 전용면적</div>
                      <div className="font-mono font-bold text-white mt-0.5">
                        승강기 {parkingFeasibility.elevatorCount}대 ·{' '}
                        {parkingFeasibility.netLeasableSqm.toLocaleString()}㎡
                      </div>
                      <div className="text-[9px] text-neutral-400">
                        코어율 {parkingFeasibility.coreRatioPercent}% 제외 전용
                      </div>
                    </div>
                  </div>

                  {/* 건축법 제44조 접도 의무 · 제42조 대지의 조경 · 제43조 공개공지 의무 판정 */}
                  <div className="p-2 bg-neutral-900 border border-neutral-800 space-y-1.5 text-[10px]">
                    <div className="flex justify-between items-center">
                      <span className="text-neutral-400">건축법 제44조 대지 접도</span>
                      <span
                        className={`font-mono font-black ${
                          roadFrontageCheck.status === 'ok'
                            ? 'text-emerald-400'
                            : roadFrontageCheck.status === 'blind-lot-risk'
                            ? 'text-red-400'
                            : 'text-amber-300'
                        }`}
                      >
                        {roadFrontageCheck.statusLabel}
                      </span>
                    </div>
                    <div className="text-[9px] text-neutral-400 leading-snug">
                      법정 {roadFrontageCheck.requiredRoadWidthM}m 도로 {roadFrontageCheck.requiredFrontageM}m↑ 접도 · 감지:{' '}
                      {roadFrontageCheck.detectedRoadName} (약 {roadFrontageCheck.estimatedRoadWidthM ?? '—'}m, 접면{' '}
                      {roadFrontageCheck.estimatedFrontageLengthM ?? '—'}m)
                    </div>
                    <div className="flex justify-between border-t border-neutral-800 pt-1">
                      <span className="text-neutral-400">건축법 제42조 대지안의 조경</span>
                      <span className="font-mono font-bold text-emerald-300">
                        {parkingFeasibility.landscapeRequiredRatioPct}% 이상 ({parkingFeasibility.landscapeRequiredSqm.toLocaleString()}㎡)
                      </span>
                    </div>
                    <div className="flex justify-between items-start gap-2 border-t border-neutral-800 pt-1">
                      <span className="text-neutral-400 shrink-0">제43조 공개공지 의무</span>
                      <span
                        className={`text-right font-bold ${
                          parkingFeasibility.publicOpenSpaceRequired
                            ? 'text-amber-300'
                            : 'text-neutral-300'
                        }`}
                      >
                        {parkingFeasibility.publicOpenSpaceNote}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Interactive Pro-Forma Feasibility Calculator */}
                <div className="p-3 bg-neutral-950 border border-neutral-800 space-y-2.5">
                  <div className="font-mono text-[10px] font-bold text-amber-400 uppercase">
                    개략 개발 사업수지 시뮬레이터 (Pro-Forma)
                  </div>
                  <div className="text-[10px] leading-snug text-amber-200/80 border border-amber-500/40 px-2 py-1.5">
                    연습용 계산입니다. 토지 시세 배수·공사비·분양가는 아래 슬라이더의 <b>가정값</b>이고 실제 시세·견적이 아니에요. 패널에 쓸 때는 &quot;가정값 기준&quot;이라고 함께 적어 주세요.
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-[10px]">
                      <span className="text-neutral-400">토지 시세 현실화 배수 (공시지가 대비)</span>
                      <span className="font-mono font-bold text-white">
                        × {marketLandMultiplier.toFixed(2)}배
                      </span>
                    </div>
                    <input
                      type="range"
                      min={1.0}
                      max={4.0}
                      step={0.1}
                      value={marketLandMultiplier}
                      onChange={(e) => setMarketLandMultiplier(parseFloat(e.target.value))}
                      className="w-full accent-amber-400"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-[10px]">
                      <span className="text-neutral-400">지상 평당 직접공사비 (지하 1.32배 할증)</span>
                      <span className="font-mono font-bold text-white">
                        {costPerPyeongManwon.toLocaleString()} 만원/평
                      </span>
                    </div>
                    <input
                      type="range"
                      min={500}
                      max={1400}
                      step={25}
                      value={costPerPyeongManwon}
                      onChange={(e) => setCostPerPyeongManwon(parseInt(e.target.value, 10))}
                      className="w-full accent-amber-400"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-[10px]">
                      <span className="text-neutral-400">예상 분양·매각 평당가</span>
                      <span className="font-mono font-bold text-white">
                        {salePerPyeongManwon.toLocaleString()} 만원/평
                      </span>
                    </div>
                    <input
                      type="range"
                      min={1000}
                      max={6000}
                      step={100}
                      value={salePerPyeongManwon}
                      onChange={(e) => setSalePerPyeongManwon(parseInt(e.target.value, 10))}
                      className="w-full accent-emerald-400"
                    />
                  </div>

                  <div className="p-2.5 bg-neutral-900 border border-neutral-800 space-y-1 text-[11px] font-mono">
                    <div className="flex justify-between">
                      <span className="text-neutral-400">① 추정 토지매입비</span>
                      <span>{parkingFeasibility.estimatedLandCostEok} 억원</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-neutral-400">② 직접 건축공사비</span>
                      <span>{parkingFeasibility.estimatedHardCostEok} 억원</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-neutral-400">③ 설계·인허가·취득세 등</span>
                      <span>{parkingFeasibility.estimatedSoftCostEok} 억원</span>
                    </div>
                    <div className="flex justify-between border-t border-neutral-700 pt-1 font-black text-white">
                      <span>총 사업비 합계</span>
                      <span>{parkingFeasibility.totalProjectCostEok} 억원</span>
                    </div>
                    <div className="flex justify-between text-emerald-300 font-bold">
                      <span>예상 준공 매각가치</span>
                      <span>{parkingFeasibility.estimatedExitValueEok} 억원</span>
                    </div>
                    <div className="flex justify-between border-t border-neutral-700 pt-1 font-black text-amber-300">
                      <span>예상 개발이익 / ROI</span>
                      <span>
                        {parkingFeasibility.estimatedProfitEok >= 0 ? '+' : ''}
                        {parkingFeasibility.estimatedProfitEok}억 ({parkingFeasibility.roiPercent}%)
                      </span>
                    </div>
                  </div>

                  {/* OMA-Style Vertical Program Stacking Diagram (수직 층별 용도 다이어그램) */}
                  <div className="pt-2 border-t border-neutral-800 space-y-1.5">
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="font-mono font-bold text-neutral-400 uppercase">
                        수직 층별 프로그램 스택 (Vertical Section Stack)
                      </span>
                      <button
                        onClick={handleCopyArchSummaryTable}
                        className="px-2 py-0.5 bg-neutral-800 hover:bg-white hover:text-neutral-950 text-emerald-300 font-bold text-[10px] border border-neutral-700"
                      >
                        📋 건축개요표 복사
                      </button>
                    </div>
                    <div className="border border-neutral-700 bg-neutral-900 p-2 space-y-1 text-[10px] font-mono">
                      {newMassFloors > 2 && (
                        <div className="px-2 py-1.5 bg-red-600/80 border border-red-400 text-white flex justify-between items-center">
                          <span>
                            지상 {programUse === 'mixed' ? '3' : '1'}~{newMassFloors}F · 주용도 상층부
                          </span>
                          <span className="font-bold">
                            {programUse === 'mixed'
                              ? Math.round(newMassMetrics.gfaSqm * 0.74).toLocaleString()
                              : newMassMetrics.gfaSqm.toLocaleString()}
                            ㎡
                          </span>
                        </div>
                      )}
                      {(programUse === 'mixed' || newMassFloors <= 2) && (
                        <div className="px-2 py-1.5 bg-orange-500/85 border border-orange-300 text-neutral-950 font-bold flex justify-between items-center">
                          <span>
                            지상 1~{Math.min(2, newMassFloors)}F · 가로대응 근생 포디움
                          </span>
                          <span>
                            {programUse === 'mixed' && newMassFloors > 2
                              ? Math.round(newMassMetrics.gfaSqm * 0.26).toLocaleString()
                              : newMassMetrics.gfaSqm.toLocaleString()}
                            ㎡
                          </span>
                        </div>
                      )}
                      <div className="border-t-2 border-dashed border-emerald-400 my-0.5 pt-0.5 text-[9px] text-emerald-300 text-center">
                        ▼ GL ±0.00 (대지 지면 · 건폐율 {newMassMetrics.bcrPercent}%)
                      </div>
                      {parkingFeasibility.basementFloors > 0 ? (
                        <div className="px-2 py-1.5 bg-sky-950 border border-sky-600 text-sky-200 flex justify-between items-center">
                          <span>
                            지하 B1~B{parkingFeasibility.basementFloors} · 부설주차({parkingFeasibility.requiredParkingSpaces}대)·기계실
                          </span>
                          <span className="font-bold">
                            {parkingFeasibility.basementGfaSqm.toLocaleString()}㎡
                          </span>
                        </div>
                      ) : (
                        <div className="px-2 py-1 bg-neutral-800 text-neutral-400 text-center">
                          지하층 없음 (지상 자주식 주차)
                        </div>
                      )}
                    </div>
                  </div>

                  <button
                    onClick={handleDownload8PagePdfReport}
                    disabled={isGeneratingPdf}
                    className="w-full py-2 bg-red-600 hover:bg-red-500 text-white font-black text-xs uppercase"
                  >
                    {isGeneratingPdf
                      ? '8p A3 보고서 생성 중...'
                      : '📄 이 사업수지·대안비교를 8p A3 PDF로 출력'}
                  </button>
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

                {/* Real 365-Day ERA5/KMA 16-Direction Wind Rose & Monthly Climate Chart */}
                <div className="p-3 bg-neutral-950 border border-neutral-800 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10px] font-bold text-sky-400 uppercase">
                      16방위 풍배도 & 월별 기후 (최근 1년)
                    </span>
                    <span className="font-mono text-[9px] text-neutral-400">
                      Open-Meteo · ERA5 재분석 (CC BY 4.0)
                    </span>
                  </div>

                  {!siteClimate ? (
                    <div className="text-[11px] text-neutral-400 py-3 text-center">
                      기후 재분석 자료(Open-Meteo ERA5)를 불러오는 중이거나 오프라인 상태입니다.
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      <div className="grid grid-cols-2 gap-2 items-center">
                        {/* Polar 16-Direction SVG Wind Rose (Summer Cyan vs Winter Red/Slate) */}
                        <div className="bg-neutral-900 border border-neutral-800 p-2 flex items-center justify-center">
                          <svg viewBox="-105 -105 210 210" className="w-40 h-40">
                            {[25, 50, 75, 92].map((r) => (
                              <circle
                                key={r}
                                cx={0}
                                cy={0}
                                r={r}
                                fill="none"
                                stroke="#27272a"
                                strokeWidth={0.8}
                                strokeDasharray="2 2"
                              />
                            ))}
                            <line x1={-95} y1={0} x2={95} y2={0} stroke="#3f3f46" strokeWidth={0.8} />
                            <line x1={0} y1={-95} x2={0} y2={95} stroke="#3f3f46" strokeWidth={0.8} />
                            <text x={0} y={-96} textAnchor="middle" fill="#f8fafc" fontSize={9} fontWeight="bold">N</text>
                            <text x={98} y={3} textAnchor="start" fill="#a1a1aa" fontSize={8}>E</text>
                            <text x={0} y={103} textAnchor="middle" fill="#a1a1aa" fontSize={8}>S</text>
                            <text x={-98} y={3} textAnchor="end" fill="#a1a1aa" fontSize={8}>W</text>

                            {/* Summer Wind Polygon (Cyan) */}
                            <polygon
                              points={siteClimate.windRose
                                .map((wb) => {
                                  const rad = ((wb.angleDeg - 90) * Math.PI) / 180;
                                  const len = Math.min(90, wb.summerFreqPct * 3.8);
                                  return `${(Math.cos(rad) * len).toFixed(1)},${(
                                    Math.sin(rad) * len
                                  ).toFixed(1)}`;
                                })
                                .join(' ')}
                              fill="rgba(56, 189, 248, 0.35)"
                              stroke="#38bdf8"
                              strokeWidth={1.6}
                            />
                            {/* Winter Wind Polygon (Orange-Red) */}
                            <polygon
                              points={siteClimate.windRose
                                .map((wb) => {
                                  const rad = ((wb.angleDeg - 90) * Math.PI) / 180;
                                  const len = Math.min(90, wb.winterFreqPct * 3.8);
                                  return `${(Math.cos(rad) * len).toFixed(1)},${(
                                    Math.sin(rad) * len
                                  ).toFixed(1)}`;
                                })
                                .join(' ')}
                              fill="rgba(251, 146, 60, 0.32)"
                              stroke="#fb923c"
                              strokeWidth={1.5}
                            />
                          </svg>
                        </div>

                        {/* Climate KPIs */}
                        <div className="space-y-1.5 text-[10px]">
                          <div className="p-1.5 bg-neutral-900 border border-neutral-800">
                            <div className="text-sky-300 font-bold">하계 주풍향 (6~8월)</div>
                            <div className="font-mono text-white font-bold">
                              {siteClimate.prevailingSummerDir} · {siteClimate.prevailingSummerSpeedMs}m/s
                            </div>
                          </div>
                          <div className="p-1.5 bg-neutral-900 border border-neutral-800">
                            <div className="text-orange-300 font-bold">동계 주풍향 (12~2월)</div>
                            <div className="font-mono text-white font-bold">
                              {siteClimate.prevailingWinterDir} · {siteClimate.prevailingWinterSpeedMs}m/s
                            </div>
                          </div>
                          <div className="p-1.5 bg-neutral-900 border border-neutral-800">
                            <div className="text-neutral-400">연평균 기온 / 강수량</div>
                            <div className="font-mono text-white font-bold">
                              {siteClimate.annualAvgTempC}°C ({siteClimate.winterMinTempC}~{siteClimate.summerMaxTempC}°C) · {siteClimate.annualPrecipMm}mm
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* 12-Month Temperature & Precipitation Mini Chart */}
                      <div className="bg-neutral-900 border border-neutral-800 p-2">
                        <div className="text-[9px] text-neutral-400 font-mono mb-1">
                          월별 강수량(막대 mm) · 평균기온(선 °C) — {siteClimate.periodLabel}
                        </div>
                        <svg viewBox="0 0 300 76" className="w-full h-18">
                          {siteClimate.monthly.map((m, i) => {
                            const x = 14 + i * 24;
                            const barH = Math.min(48, (m.precipMm / 350) * 48);
                            return (
                              <g key={m.month}>
                                <rect
                                  x={x - 6}
                                  y={56 - barH}
                                  width={12}
                                  height={barH}
                                  fill="rgba(56, 189, 248, 0.45)"
                                />
                                <text
                                  x={x}
                                  y={70}
                                  textAnchor="middle"
                                  fontSize={7.5}
                                  fill="#a1a1aa"
                                  fontFamily="monospace"
                                >
                                  {m.month}월
                                </text>
                              </g>
                            );
                          })}
                          <polyline
                            fill="none"
                            stroke="#fbbf24"
                            strokeWidth={1.8}
                            points={siteClimate.monthly
                              .map((m, i) => {
                                const x = 14 + i * 24;
                                const y = 52 - ((m.avgTempC + 10) / 42) * 44;
                                return `${x},${y.toFixed(1)}`;
                              })
                              .join(' ')}
                          />
                        </svg>
                      </div>

                      {/* Passive Architectural Design Recommendations */}
                      <div className="space-y-1 text-[10px] text-neutral-300 leading-snug bg-neutral-900/70 border border-neutral-800 p-2">
                        <div className="font-bold text-emerald-300">
                          🌿 대지 미기후 패시브 설계 가이드
                        </div>
                        {siteClimate.passiveDesignTips.map((tip, idx) => (
                          <div key={idx}>• {tip}</div>
                        ))}
                      </div>
                    </div>
                  )}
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
                    3D 모델링 · 종합 보고서 내보내기 (라이노 정품 .3DM · 스케치업 .DAE · 8p PDF)
                  </div>
                  <button
                    onClick={handleDownload8PagePdfReport}
                    disabled={isGeneratingPdf}
                    className="w-full py-2.5 bg-red-600 hover:bg-red-500 text-white font-black text-xs uppercase"
                  >
                    {isGeneratingPdf
                      ? '8p A3 보고서 조판 중...'
                      : '📄 8페이지 A3 대지분석·사업성 종합 보고서 (.PDF)'}
                  </button>
                  <button
                    onClick={handleDownloadNativeRhino3dm}
                    disabled={isGenerating3dm}
                    className="w-full py-2.5 bg-amber-400 hover:bg-amber-300 text-neutral-950 font-black text-xs uppercase"
                  >
                    {isGenerating3dm
                      ? 'rhino3dm WASM 굽는 중...'
                      : '★ 정품 라이노 7/8 네이티브 모델 (.3DM 직결)'}
                  </button>
                  <button
                    onClick={handleDownload3dBundleZip}
                    disabled={isGenerating3dm}
                    className="w-full py-2 bg-white hover:bg-neutral-200 text-neutral-950 font-black text-xs uppercase"
                  >
                    3D 통합 패키지 .ZIP (.3DM + .DAE + .DXF + .OBJ + .RB)
                  </button>
                  <button
                    onClick={handleDownloadSketchUpDae}
                    className="w-full py-2 bg-sky-500 hover:bg-sky-400 text-neutral-950 font-black text-xs uppercase"
                  >
                    스케치업 표준 .DAE 받기 (그룹·색상·실측 미터)
                  </button>
                  <button
                    onClick={handleDownloadRhino3dDxf}
                    className="w-full py-2 bg-amber-500/90 hover:bg-amber-400 text-neutral-950 font-black text-xs uppercase"
                  >
                    라이노·캐드 3D .DXF 받기 (3D 등고선 + 레이어 매스)
                  </button>
                  <button
                    onClick={handleDownload3dObj}
                    className="w-full py-2 bg-neutral-800 hover:bg-neutral-700 border border-neutral-600 text-white font-bold text-xs uppercase"
                  >
                    범용 3D .OBJ 메시 받기 (Blender / Rhino)
                  </button>
                  <button
                    onClick={handleDownloadSketchUpRb}
                    className="w-full py-2 bg-neutral-900 hover:bg-neutral-800 border border-neutral-700 text-neutral-200 font-bold text-xs uppercase"
                  >
                    스케치업 Pro 루비 자동생성 스크립트 (.RB)
                  </button>
                  <button
                    onClick={handleDownloadViewportSvg}
                    className="w-full py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs uppercase"
                  >
                    레이어별 SVG 받기 (일러스트레이터용)
                  </button>
                  <button
                    onClick={handleDownloadA3PresentationBoard}
                    className="w-full py-2 bg-neutral-800 hover:bg-neutral-700 border border-neutral-600 text-emerald-300 font-bold text-xs uppercase"
                  >
                    A3 분석 보드 받기 (PNG)
                  </button>
                  <button
                    onClick={handleDownload3dStl}
                    className="w-full py-2 bg-neutral-900 hover:bg-neutral-800 border border-neutral-700 text-neutral-300 font-bold text-xs uppercase"
                  >
                    3D 프린팅 모형 .STL 받기 (1:{laserScale})
                  </button>
                  <button
                    onClick={async () => {
                      const { buildingsCsv, parcelsCsv } = generateSiteLedgersCsv(
                        gis,
                        address
                      );
                      const zip = new JSZip();
                      zip.file(
                        `01_주변건축물대장_${gis.buildings.length}동.csv`,
                        buildingsCsv
                      );
                      zip.file(
                        `02_연속지적필지속성_${gis.parcels.length}필지.csv`,
                        parcelsCsv
                      );
                      const bytes = await zip.generateAsync({ type: 'uint8array' });
                      downloadFile(
                        bytes,
                        `LCB-SITE-엑셀대장-${radiusMeters}m.zip`,
                        'application/zip'
                      );
                      notifyStudio('주변 건물·필지 전체 엑셀(.CSV) 대장이 다운로드되었습니다.');
                    }}
                    className="w-full py-2 bg-emerald-950 hover:bg-emerald-900 border border-emerald-600 text-emerald-200 font-black text-xs uppercase"
                  >
                    📊 주변 건물·필지 전체 엑셀 대장 (.CSV ZIP)
                  </button>
                  <button
                    onClick={handleDownload2dPng}
                    className="w-full py-1.5 bg-neutral-900 hover:bg-neutral-800 border border-neutral-800 text-neutral-400 font-bold text-[11px]"
                  >
                    현재 뷰포트 고해상도 .PNG 저장 · 2D CAD(.DXF):{' '}
                    <span
                      onClick={(ev) => {
                        ev.stopPropagation();
                        handleDownloadCadDxf();
                      }}
                      className="underline text-amber-300 cursor-pointer"
                    >
                      2D DXF 받기
                    </span>
                  </button>
                </div>

                {/* 물리 건축 모형 레이저 커팅 도면 생성기 (기존 모형 탭 통합) */}
                <div className="p-3 bg-neutral-950 border border-neutral-800 space-y-3">
                  <div className="font-mono text-[10px] font-bold text-amber-400 uppercase">
                    레이저 커팅 · 건축 콘타·매스 물리 모형 시트
                  </div>
                  <p className="text-[11px] text-neutral-400 leading-relaxed">
                    국토지리정보원 수치지형도 등고선과 건물 바닥 슬롯을 레이저커팅 규격(RED=절단, BLUE=도로 각인, GREEN=건물 슬롯)으로 자동 배치합니다.
                  </p>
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
                  <div className="grid grid-cols-4 gap-1">
                    {([1, 2, 3, 5] as const).map((th) => (
                      <button
                        key={th}
                        onClick={() => setLaserThicknessMm(th)}
                        className={`py-1 font-mono font-bold border ${
                          laserThicknessMm === th
                            ? 'bg-white text-neutral-950 border-white'
                            : 'bg-neutral-900 text-neutral-400 border-neutral-800'
                        }`}
                      >
                        {th}T ({th}mm)
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    {([1, 2, 5] as const).map((st) => (
                      <button
                        key={st}
                        onClick={() => setLaserContourStepM(st)}
                        className={`py-1 font-mono font-bold border ${
                          laserContourStepM === st
                            ? 'bg-white text-neutral-950 border-white'
                            : 'bg-neutral-900 text-neutral-400 border-neutral-800'
                        }`}
                      >
                        {st}m 간격
                      </button>
                    ))}
                  </div>
                  <button
                    onClick={handleDownloadLaserSvg}
                    className="w-full py-2 bg-white hover:bg-neutral-200 text-neutral-950 font-black text-xs uppercase"
                  >
                    레이저 커팅 시트 받기 (.SVG)
                  </button>
                </div>
              </div>
            )}

            {/* TAB 04: SECTION & URBAN STATISTICS (단면 A-A' 신축매스·일조사선 작도 + 주변 건물 통계 통합, 중복 기후차트 제거!) */}
            {rightTab === 'section' && (
              <div className="space-y-4">
                <div className="p-3 bg-neutral-950 border border-neutral-800 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10px] font-bold text-amber-400 uppercase">
                      대지 단면 A-A&apos; · 지형·주변건물·신축매스 단면도
                    </span>
                    <button
                      onClick={(e) => {
                        const svgEl = (e.currentTarget.closest('.space-y-2\\.5')?.querySelector('svg') as SVGSVGElement | null);
                        if (!svgEl) return;
                        const serializer = new XMLSerializer();
                        const raw = serializer.serializeToString(svgEl);
                        downloadFile(raw, `LCB-SITE-Section-AA-${sectionAngleDeg}deg.svg`, 'image/svg+xml;charset=utf-8');
                        notifyStudio(`A-A' 대지·계획매스 단면도(.SVG)가 저장되었습니다.`);
                      }}
                      className="px-2 py-0.5 bg-neutral-800 hover:bg-white hover:text-neutral-950 border border-neutral-700 text-[10px] font-bold text-neutral-200"
                    >
                      단면 .SVG 받기
                    </button>
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span>절단선 방위각 (0°=동서 / 90°=남북 일조단면)</span>
                      <span className="font-mono font-bold">
                        {sectionAngleDeg}° · 고저차 {sectionProfile.elevDiffM}m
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

                  {/* SVG Cross-Section Graph (Existing Context + Proposed New Mass + Floor Slabs + North Solar Slant!) */}
                  <div className="bg-white text-neutral-950 p-2 border border-neutral-700">
                    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 340 165" className="w-full h-40">
                      <line
                        x1={0}
                        y1={132}
                        x2={340}
                        y2={132}
                        stroke="#cbd5e1"
                        strokeWidth={1}
                      />
                      {/* Existing Cut Buildings */}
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
                        const baseY = 130 - relElev * 2.1;
                        const bh = Math.min(88, cb.heightMeters * 1.75);
                        return (
                          <g key={cb.id}>
                            <rect
                              x={x0}
                              y={baseY - bh}
                              width={bw}
                              height={bh}
                              fill="#475569"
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

                      {/* Target Site Zone & Proposed New Mass Cross-Section */}
                      {(() => {
                        const sx0 =
                          (sectionProfile.targetSiteRangeM[0] /
                            sectionProfile.lengthMeters) *
                            320 +
                          10;
                        const sx1 =
                          (sectionProfile.targetSiteRangeM[1] /
                            sectionProfile.lengthMeters) *
                            320 +
                          10;
                        const sw = Math.max(18, sx1 - sx0);
                        const midSample =
                          sectionProfile.terrainPoints[
                            Math.floor(sectionProfile.terrainPoints.length / 2)
                          ];
                        const siteRelElev = midSample
                          ? midSample.elevM - sectionProfile.minElevM
                          : 0;
                        const siteBaseY = 130 - siteRelElev * 2.1;
                        const massW = Math.max(
                          12,
                          sw * (1 - newMassSetbackRatio * 1.2)
                        );
                        const massX = sx0 + (sw - massW) * 0.5;
                        const massH = Math.min(96, newMassHeightM * 1.75);

                        return (
                          <g>
                            <rect
                              x={sx0}
                              y={14}
                              width={sw}
                              height={118}
                              fill="rgba(220, 38, 38, 0.09)"
                              stroke="#dc2626"
                              strokeWidth={0.9}
                              strokeDasharray="3 2"
                            />
                            {enableNewMass && (
                              <>
                                <rect
                                  x={massX}
                                  y={siteBaseY - massH}
                                  width={massW}
                                  height={massH}
                                  fill="rgba(220, 38, 38, 0.85)"
                                  stroke="#7f1d1d"
                                  strokeWidth={1.3}
                                />
                                {Array.from({
                                  length: Math.max(0, Math.min(20, newMassFloors - 1)),
                                }).map((_, fi) => {
                                  const fy =
                                    siteBaseY -
                                    (massH / Math.max(1, newMassFloors)) * (fi + 1);
                                  return (
                                    <line
                                      key={fi}
                                      x1={massX}
                                      y1={fy}
                                      x2={massX + massW}
                                      y2={fy}
                                      stroke="rgba(255,255,255,0.72)"
                                      strokeWidth={0.7}
                                    />
                                  );
                                })}
                                <text
                                  x={massX + massW / 2}
                                  y={Math.max(11, siteBaseY - massH - 4)}
                                  fontSize={7.5}
                                  fontWeight="bold"
                                  fontFamily="monospace"
                                  textAnchor="middle"
                                  fill="#dc2626"
                                >
                                  신축 {newMassFloors}F ({newMassHeightM}m)
                                </text>
                              </>
                            )}
                            {enableNewMass && showNorthSlant && (
                              <polyline
                                fill="none"
                                stroke="#d97706"
                                strokeWidth={1.3}
                                strokeDasharray="3 2"
                                points={`${sx0.toFixed(1)},${siteBaseY.toFixed(1)} ${(sx0 + 2.5).toFixed(1)},${(siteBaseY - 17.5).toFixed(1)} ${(sx0 + 24).toFixed(1)},${Math.max(12, siteBaseY - 92).toFixed(1)}`}
                              />
                            )}
                          </g>
                        );
                      })()}

                      {/* Terrain Profile Polygon */}
                      <polygon
                        points={[
                          `10,148`,
                          ...sectionProfile.terrainPoints.map((tp) => {
                            const px =
                              (tp.distM / sectionProfile.lengthMeters) * 320 +
                              10;
                            const py =
                              130 -
                              (tp.elevM - sectionProfile.minElevM) * 2.1;
                            return `${px.toFixed(1)},${py.toFixed(1)}`;
                          }),
                          `330,148`,
                        ].join(' ')}
                        fill="#d6d3d1"
                        stroke="#1c1917"
                        strokeWidth={1.5}
                      />
                    </svg>
                    <div className="flex justify-between font-mono text-[10px] text-neutral-600 px-1">
                      <span>A (0m · 최저 {sectionProfile.minElevM}m)</span>
                      <span className="text-red-600 font-bold">계획대지 · 신축매스</span>
                      <span>
                        A&apos; ({sectionProfile.lengthMeters}m · 최고{' '}
                        {sectionProfile.maxElevM}m)
                      </span>
                    </div>
                  </div>
                </div>

                {/* 주변 도시 건축물 정량 통계 (기존 통계 탭 통합 — 중복 기후차트 제거 완료!) */}
                <div className="p-3 bg-neutral-950 border border-neutral-800 space-y-2">
                  <div className="font-mono text-[10px] font-bold text-amber-400 uppercase">
                    주변 건물 용도별 분포 (반경 {radiusMeters}m · 총 {siteStats.totalBldgs}동)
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
                    주변 층수 분포 (평균 {siteStats.avgFloors}F / 최고 {siteStats.maxFloors}F)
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
                    준공연도 · 노후도 분포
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
          </div>
        </aside>
      </div>

      {/* Studio Toast Notification Banner */}
      {studioToast && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 px-4 py-2 bg-white text-neutral-950 border-2 border-neutral-950 shadow-2xl font-mono text-xs font-black">
          {studioToast}
        </div>
      )}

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
