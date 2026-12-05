import React, { useEffect, useRef, useState, useMemo } from 'react';
import {
  DEFAULT_PLATE_STYLE,
  PlateFrameShape,
  PlateStyleOptions,
  SITEDIA_PLATES,
  SiteDiaPlateMeta,
  USE_PALETTES,
  computeSiteAnalysisMetrics,
  generateSiteDiaDxfContent,
  renderSiteDiaPlateToCanvas,
} from '../utils/sitediaPlates';
import { fetchRealSiteGisData } from '../utils/realGisFetcher';
import { KOREA_OFFICIAL_DATA_SOURCES } from '../utils/archimapEngine';
import JSZip from 'jszip';
import { renderToSvgString } from '../utils/svgPlateExport';

const ATTRIBUTION_TEXT =
  '출처: 국토교통부 브이월드(VWorld) 공간정보 오픈플랫폼(건물·용도지역·연속지적도·개별공시지가) · 국토지리정보원(도로·지형) · © OpenStreetMap 기여자, openstreetmap.org/copyright (ODbL)';

const STYLE_STORAGE_KEY = 'sitedia.plateStyle.v1';
function loadStoredStyle(): PlateStyleOptions {
  try {
    const raw = localStorage.getItem(STYLE_STORAGE_KEY);
    if (raw) return { ...DEFAULT_PLATE_STYLE, ...JSON.parse(raw) };
  } catch {
    /* ignore */
  }
  return DEFAULT_PLATE_STYLE;
}

interface SiteDiaPlateGridProps {
  address: string;
  lat: number;
  lng: number;
  underlayDataUrl?: string;
  onOpenMapModal: () => void;
  onOpenPureVectorPlateInStudio: (plateMeta: SiteDiaPlateMeta) => void;
  onOpenArchiMapStudio?: () => void;
}

const PlateCardCanvas: React.FC<{
  plate: SiteDiaPlateMeta;
  address: string;
  lat: number;
  lng: number;
  radiusMeters: 250 | 500 | 1000;
  frameShape: PlateFrameShape;
  gisVersion: number;
  underlayImage: HTMLImageElement | null;
  showUnderlayMap: boolean;
  plateStyle: PlateStyleOptions;
  onOpenInVectorStudio: (plate: SiteDiaPlateMeta) => void;
  onDownloadPlatePng: (plate: SiteDiaPlateMeta) => void;
  onDownloadPlateSvg: (plate: SiteDiaPlateMeta) => void;
}> = ({
  plate,
  address,
  lat,
  lng,
  radiusMeters,
  frameShape,
  gisVersion,
  underlayImage,
  showUnderlayMap,
  plateStyle,
  onOpenInVectorStudio,
  onDownloadPlatePng,
  onDownloadPlateSvg,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!canvasRef.current) return;
    renderSiteDiaPlateToCanvas(canvasRef.current, {
      plateId: plate.id,
      address,
      lat,
      lng,
      radiusMeters,
      frameShape,
      includeHeaderAndLegend: true,
      underlayImage,
      showUnderlayMap,
      style: plateStyle,
    });
  }, [
    plateStyle,
    plate.id,
    address,
    lat,
    lng,
    radiusMeters,
    frameShape,
    gisVersion,
    underlayImage,
    showUnderlayMap,
  ]);

  return (
    <div className="bg-white border border-neutral-950 flex flex-col group transition-all">
      {/* Top Plate Index Strip */}
      <div className="px-4 py-2.5 border-b border-neutral-950 flex items-center justify-between bg-neutral-50 group-hover:bg-neutral-950 group-hover:text-white transition-colors">
        <div className="flex items-center gap-2">
          <span className="font-mono text-xs font-black">{plate.code}</span>
          <span className="text-xs font-black uppercase tracking-wider">
            {plate.titleEn}
          </span>
        </div>
        <span className="font-mono text-[10px] opacity-70">
          {plate.category}
        </span>
      </div>

      {/* Rendered Plate Canvas Preview */}
      <div
        onClick={() => onOpenInVectorStudio(plate)}
        className="relative bg-white aspect-[4/3] w-full overflow-hidden cursor-pointer border-b border-neutral-950"
      >
        <canvas
          ref={canvasRef}
          width={800}
          height={600}
          className="w-full h-full object-contain group-hover:scale-[1.02] transition-transform duration-200"
        />

        {/* Stark BIG/OMA Hover Action Overlay */}
        <div className="absolute inset-0 bg-neutral-950/80 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center gap-2 p-6">
          <button
            onClick={(e) => {
              e.stopPropagation();
              onOpenInVectorStudio(plate);
            }}
            className="w-60 py-2.5 px-4 bg-white hover:bg-neutral-200 text-neutral-950 text-xs font-black uppercase tracking-wider border border-white transition-colors"
          >
            OPEN PLATE LAYER IN STUDIO →
          </button>
          <span className="text-[11px] text-neutral-300 font-medium text-center">
            해당 도판 전용 레이어 워크스페이스에서 건물·도로·화살표를 개별 편집합니다
          </span>
          <button
            onClick={(e) => {
              e.stopPropagation();
              onDownloadPlatePng(plate);
            }}
            className="mt-2 py-1.5 px-4 bg-transparent hover:bg-white/10 text-white text-[11px] font-mono border border-white/50"
          >
            DOWNLOAD HIGH-RES PNG
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation();
              onDownloadPlateSvg(plate);
            }}
            className="py-1.5 px-4 bg-transparent hover:bg-white/10 text-white text-[11px] font-mono border border-white/50"
          >
            DOWNLOAD SVG (벡터)
          </button>
        </div>
      </div>

      {/* Card Footer Description & Legend */}
      <div className="p-4 flex-1 flex flex-col justify-between bg-white">
        <div>
          <div className="flex items-center justify-between mb-1">
            <h4 className="text-sm font-black text-neutral-950">
              {plate.titleKo}
            </h4>
            <span className="font-mono text-[10px] text-neutral-500">
              PLATE {plate.code} LAYER
            </span>
          </div>
          <p className="text-xs text-neutral-600 leading-relaxed">
            {plate.description}
          </p>
        </div>

        <div className="mt-4 pt-3 border-t border-neutral-200 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            {plate.legends.slice(0, 4).map((leg, i) => (
              <span
                key={i}
                className="inline-flex items-center gap-1.5 text-[10px] font-bold text-neutral-800"
              >
                <span
                  className="w-2.5 h-2.5 border border-neutral-950"
                  style={{ backgroundColor: plate.id === 'building-use' ? (USE_PALETTES[plateStyle.palette] || USE_PALETTES.default).colors[i] ?? leg.color : leg.color }}
                />
                <span>{leg.label.split(' ')[0]}</span>
              </span>
            ))}
          </div>

          <button
            onClick={() => onOpenInVectorStudio(plate)}
            className="font-mono text-[11px] font-black text-neutral-950 hover:underline shrink-0"
          >
            EDIT PLATE →
          </button>
        </div>
      </div>
    </div>
  );
};

const Stat: React.FC<{ label: string; value: string; sub?: string; loading?: boolean }> = ({ label, value, sub, loading }) => (
  <div className="px-4 py-3 min-w-0">
    <div className="text-xs font-bold text-neutral-500">{label}</div>
    {loading ? (
      <div className="h-6 mt-1 w-20 max-w-full bg-neutral-200 animate-pulse" aria-label="불러오는 중" />
    ) : (
      <div className="text-lg font-black text-neutral-950 leading-tight mt-0.5 break-keep" title={value}>{value}</div>
    )}
    {sub && !loading ? <div className="text-xs text-neutral-500 mt-0.5">{sub}</div> : null}
  </div>
);

export const SiteDiaPlateGrid: React.FC<SiteDiaPlateGridProps> = ({
  address,
  lat,
  lng,
  underlayDataUrl,
  onOpenMapModal,
  onOpenPureVectorPlateInStudio,
  onOpenArchiMapStudio,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [showSettings, setShowSettings] = useState(false);
  const [radiusMeters, setRadiusMeters] = useState<250 | 500 | 1000>(250);
  const [frameShape, setFrameShape] = useState<PlateFrameShape>('circle');
  const [gisVersion, setGisVersion] = useState<number>(0);
  const [isLoadingRealGis, setIsLoadingRealGis] = useState<boolean>(false);
  const [underlayImgEl, setUnderlayImgEl] = useState<HTMLImageElement | null>(
    null
  );
  const [showUnderlayOnPlates, setShowUnderlayOnPlates] =
    useState<boolean>(true);
  const [plateStyle, setPlateStyle] = useState<PlateStyleOptions>(loadStoredStyle);
  const [exportPx, setExportPx] = useState<number>(2000);
  const [zipProgress, setZipProgress] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(STYLE_STORAGE_KEY, JSON.stringify(plateStyle));
    } catch {
      /* ignore */
    }
  }, [plateStyle]);

  const updateStyle = (patch: Partial<PlateStyleOptions>) =>
    setPlateStyle((prev) => ({ ...prev, ...patch }));

  // Load captured VWorld map image element so the 12 plates match the exact captured map
  useEffect(() => {
    if (!underlayDataUrl) {
      setUnderlayImgEl(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => setUnderlayImgEl(img);
    img.src = underlayDataUrl;
  }, [underlayDataUrl]);

  // Fetch real-world GIS buildings, roads, parks, and parcel for (lat, lng, radiusMeters)
  useEffect(() => {
    let active = true;
    setIsLoadingRealGis(true);
    fetchRealSiteGisData(lat, lng, radiusMeters).then(() => {
      if (active) {
        setGisVersion((v) => v + 1);
        setIsLoadingRealGis(false);
      }
    });
    return () => {
      active = false;
    };
  }, [lat, lng, radiusMeters]);

  const metrics = useMemo(
    () => computeSiteAnalysisMetrics(address, lat, lng, radiusMeters),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [address, lat, lng, radiusMeters, gisVersion]
  );

  const categories = [
    { id: 'ALL', label: `전체 ${SITEDIA_PLATES.length}장` },
    { id: 'MASS & USE', label: '건축물·밀도' },
    { id: 'ZONING & PARCEL', label: '용도·지적' },
    { id: 'ACCESS & INFRA', label: '도로·교통' },
    { id: 'CLIMATE & TOPO', label: '일조·지형' },
  ];

  const filteredPlates =
    selectedCategory === 'ALL'
      ? SITEDIA_PLATES
      : SITEDIA_PLATES.filter((p) => p.category === selectedCategory);

  const handleDownloadPlatePng = (plate: SiteDiaPlateMeta) => {
    const offscreen = renderPlateOffscreen(plate);
    const link = document.createElement('a');
    link.download = `sitedia-${plate.code}-${plate.id}.png`;
    link.href = offscreen.toDataURL('image/png');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const renderPlateOffscreen = (plate: SiteDiaPlateMeta) => {
    const offscreen = document.createElement('canvas');
    offscreen.width = exportPx;
    offscreen.height = Math.round(exportPx * 0.75);
    renderSiteDiaPlateToCanvas(offscreen, {
      plateId: plate.id,
      address,
      lat,
      lng,
      radiusMeters,
      frameShape,
      includeHeaderAndLegend: true,
      underlayImage: underlayImgEl,
      showUnderlayMap: showUnderlayOnPlates,
      style: plateStyle,
    });
    return offscreen;
  };

  const buildPlateSvg = (plate: SiteDiaPlateMeta) =>
    renderToSvgString(1600, 1200, (c) =>
      renderSiteDiaPlateToCanvas(c, {
        plateId: plate.id,
        address,
        lat,
        lng,
        radiusMeters,
        frameShape,
        includeHeaderAndLegend: true,
        underlayImage: underlayImgEl,
        showUnderlayMap: showUnderlayOnPlates,
        style: plateStyle,
      })
    );

  const handleDownloadPlateSvg = (plate: SiteDiaPlateMeta) => {
    const svg = buildPlateSvg(plate);
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    const link = document.createElement('a');
    link.download = `sitedia-${plate.code}-${plate.id}.svg`;
    link.href = url;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleDownloadAllSvgZip = async () => {
    const zip = new JSZip();
    const list = filteredPlates;
    for (let i = 0; i < list.length; i++) {
      setZipProgress(`SVG ${i + 1}/${list.length}`);
      await new Promise((r) => setTimeout(r, 0));
      zip.file(`${list[i].code}-${list[i].id}.svg`, buildPlateSvg(list[i]));
    }
    zip.file('출처.txt', `${ATTRIBUTION_TEXT}\n`);
    setZipProgress('압축 중');
    const out = await zip.generateAsync({ type: 'blob' });
    const url = URL.createObjectURL(out);
    const link = document.createElement('a');
    link.download = `sitedia-plates-svg-${radiusMeters}m.zip`;
    link.href = url;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setZipProgress(null);
  };

  const handleDownloadAllZip = async () => {
    const zip = new JSZip();
    const list = filteredPlates;
    for (let i = 0; i < list.length; i++) {
      const plate = list[i];
      setZipProgress(`${i + 1}/${list.length}`);
      await new Promise((r) => setTimeout(r, 0));
      const c = renderPlateOffscreen(plate);
      const blob: Blob | null = await new Promise((r) => c.toBlob(r, 'image/png'));
      if (blob) zip.file(`${plate.code}-${plate.id}.png`, blob);
    }
    zip.file('출처.txt', ATTRIBUTION_TEXT + `\n\n대지: ${address} (${lat.toFixed(5)}, ${lng.toFixed(5)}) · 반경 ${radiusMeters}m\n`);
    setZipProgress('압축 중');
    const out = await zip.generateAsync({ type: 'blob' });
    const url = URL.createObjectURL(out);
    const link = document.createElement('a');
    link.download = `sitedia-plates-${radiusMeters}m.zip`;
    link.href = url;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setZipProgress(null);
  };

  const handleCopyAttribution = async () => {
    try {
      await navigator.clipboard.writeText(ATTRIBUTION_TEXT);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* ignore */
    }
  };

  const handleDownloadDxf = () => {
    const dxfContent = generateSiteDiaDxfContent(lat, lng, radiusMeters);
    const blob = new Blob([dxfContent], { type: 'application/dxf' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.download = `sitedia-cad-base-${radiusMeters}m.dxf`;
    link.href = url;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex-1 h-[calc(100vh-3.5rem)] overflow-y-auto bg-neutral-100 p-3 md:p-6 select-none">
      <div className="max-w-7xl mx-auto space-y-4">
        {/* SECTION 01: BIG / OMA STYLE SITE ANALYSIS REPORT MATRIX */}
        <section className="bg-white border border-neutral-950">
          {/* Header Bar */}
          <div className="px-4 md:px-6 py-3 border-b border-neutral-950 flex flex-wrap items-center justify-between gap-3 bg-neutral-950 text-white">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs text-neutral-400">
                <span>대지 분석</span>
                <span className={`px-2 py-0.5 font-bold ${isLoadingRealGis ? 'bg-amber-300 text-neutral-950' : metrics.isRealGis ? 'bg-white text-neutral-950' : 'bg-red-600 text-white'}`}>
                  {isLoadingRealGis
                    ? '자료 불러오는 중…'
                    : metrics.isRealGis
                    ? '실제 자료 (VWorld · OSM)'
                    : '⚠ 자료 없음 — 수치 미표시'}
                </span>
              </div>
              <h1 className="text-lg md:text-xl font-black tracking-tight mt-1 flex flex-wrap items-baseline gap-x-3">
                <span className="break-keep">{address}</span>
                <span className="font-mono text-xs font-normal text-neutral-400">
                  [{lat.toFixed(5)}°N, {lng.toFixed(5)}°E]
                </span>
              </h1>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {onOpenArchiMapStudio && (
                <button
                  onClick={onOpenArchiMapStudio}
                  className="px-3 py-2 bg-transparent hover:bg-white/10 text-white border border-white text-xs font-bold whitespace-nowrap transition-colors"
                >
                  3D · 환경분석 열기 →
                </button>
              )}
              <button
                onClick={onOpenMapModal}
                className="px-3 py-2 bg-white hover:bg-neutral-200 text-neutral-950 text-xs font-black whitespace-nowrap transition-colors"
              >
                대지 다시 지정
              </button>
              <button
                onClick={handleDownloadDxf}
                className="px-3 py-2 bg-transparent hover:bg-white/10 text-white border border-white text-xs font-bold whitespace-nowrap transition-colors"
              >
                DXF 받기 (CAD)
              </button>
            </div>
          </div>

          {/* 대지 개요 */}
          <div className="divide-y divide-neutral-950">
            <div className="grid grid-cols-[72px_1fr] md:grid-cols-[96px_1fr]">
              <div className="p-4 bg-neutral-50 border-r border-neutral-950 text-xs font-black text-neutral-950">대지</div>
              <div className="grid grid-cols-2 md:grid-cols-3 divide-x divide-neutral-200">
                <Stat loading={isLoadingRealGis} label="용도지역" value={metrics.primaryZoning} sub="대지 중심 기준" />
                <Stat loading={isLoadingRealGis} label="대지면적" value={metrics.siteAreaSqm != null ? `${metrics.siteAreaSqm.toLocaleString()}㎡` : '—'} sub={metrics.siteAreaSqm != null ? '선택 필지' : '필지를 선택하면 표시'} />
                <Stat loading={isLoadingRealGis} label="대지 표고" value={metrics.avgElevM != null ? `${metrics.avgElevM}m` : '—'} sub={metrics.elevRangeM != null ? `범위 안 높낮이 ${metrics.elevRangeM}m` : '지형 데이터 없음'} />
              </div>
            </div>
            <div className="grid grid-cols-[72px_1fr] md:grid-cols-[96px_1fr]">
              <div className="p-4 bg-neutral-50 border-r border-neutral-950 text-xs font-black text-neutral-950">주변<div className="font-mono font-normal text-[10px] text-neutral-500 mt-0.5">반경 {radiusMeters}m</div></div>
              <div className="grid grid-cols-2 md:grid-cols-6 divide-x divide-neutral-200">
                <Stat loading={isLoadingRealGis} label="건물" value={`${metrics.buildingCount.toLocaleString()}동`} sub={isLoadingRealGis ? '불러오는 중…' : `반경 ${radiusMeters}m`} />
                <Stat loading={isLoadingRealGis} label="평균 층수" value={metrics.avgFloors != null ? `${metrics.avgFloors}층` : '—'} sub={metrics.maxFloors != null ? `최고 ${metrics.maxFloors}층` : ''} />
                <Stat loading={isLoadingRealGis} label="평균 준공연도" value={metrics.avgYear != null ? `${metrics.avgYear}년` : '—'} sub={metrics.oldBuildingPct != null ? `30년 넘은 건물 ${metrics.oldBuildingPct}%` : ''} />
                <Stat loading={isLoadingRealGis} label="가장 많은 용도" value={metrics.topUseName ?? '—'} sub={metrics.topUsePct != null ? `건물의 ${metrics.topUsePct}%` : ''} />
                <Stat loading={isLoadingRealGis} label="주변 밀도" value={metrics.bcrPercent != null ? `건폐 ${metrics.bcrPercent}%` : '—'} sub={metrics.farEstimate != null ? `용적 ${metrics.farEstimate}%` : ''} />
                <Stat loading={isLoadingRealGis} label="가까운 대중교통" value={metrics.transitDistanceM != null ? `${metrics.transitDistanceM}m` : '—'} sub="대지 중심에서 직선" />
              </div>
            </div>
            <details className="px-4 py-2 text-xs text-neutral-500 leading-relaxed">
              <summary className="cursor-pointer font-bold text-neutral-600">숫자는 어떻게 계산하나요?</summary>
              주변 숫자는 도판과 같은 건물 자료로 계산합니다(층수·연도가 비어 있는 건물은 평균에서 제외). 주변 밀도 = 반경 안 건축면적·연면적 합 ÷ 원 면적. 법정 건폐율·용적률 상한은 지구단위계획 등에 따라 달라지므로 별도 확인이 필요합니다.
            </details>
          </div>
        </section>

        {/* SECTION 02: FILTER BAR & FRAME CONTROLS */}
        <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-neutral-950 p-3">
          <div className="flex flex-wrap items-center gap-1">
            {categories.map((cat) => (
              <button
                key={cat.id}
                onClick={() => setSelectedCategory(cat.id)}
                className={`px-3 py-1.5 text-sm font-black transition-colors ${
                  selectedCategory === cat.id
                    ? 'bg-neutral-950 text-white'
                    : 'bg-white text-neutral-700 hover:bg-neutral-100'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* VWorld Map Underlay Toggle on Plates */}
            <button
              onClick={() => setShowUnderlayOnPlates((v) => !v)}
              className={`px-3 py-1 text-xs font-bold uppercase border border-neutral-950 transition-colors ${
                showUnderlayOnPlates
                  ? 'bg-neutral-950 text-white'
                  : 'bg-white text-neutral-800 hover:bg-neutral-100'
              }`}
            >
              배경 지도 {showUnderlayOnPlates ? '켬' : '끔'}
            </button>

            {/* Radius Switcher */}
            <div className="flex items-center border border-neutral-950">
              {([250, 500, 1000] as const).map((r) => (
                <button
                  key={r}
                  onClick={() => setRadiusMeters(r)}
                  className={`px-2.5 py-1 font-mono text-xs font-bold ${
                    radiusMeters === r
                      ? 'bg-neutral-950 text-white'
                      : 'bg-white text-neutral-800 hover:bg-neutral-100'
                  }`}
                >
                  {r}m
                </button>
              ))}
            </div>

            {/* Frame Shape Switcher */}
            <div className="flex items-center border border-neutral-950">
              <button
                onClick={() => setFrameShape('circle')}
                className={`px-3 py-1 text-xs font-bold uppercase ${
                  frameShape === 'circle'
                    ? 'bg-neutral-950 text-white'
                    : 'bg-white text-neutral-800 hover:bg-neutral-100'
                }`}
              >
                원형
              </button>
              <button
                onClick={() => setFrameShape('square')}
                className={`px-3 py-1 text-xs font-bold uppercase border-l border-neutral-950 ${
                  frameShape === 'square'
                    ? 'bg-neutral-950 text-white'
                    : 'bg-white text-neutral-800 hover:bg-neutral-100'
                }`}
              >
                사각
              </button>
            </div>
          </div>
        </div>

        {/* SECTION 02B: 도판 공통 설정 */}
        <section className="bg-white border border-neutral-950 sticky top-0 z-20 shadow-sm">
          <div className={`px-3 py-2 flex flex-wrap items-center gap-2 ${showSettings ? 'border-b border-neutral-950' : ''}`}>
            <button onClick={() => setShowSettings((v) => !v)} aria-expanded={showSettings} className="px-3 py-1.5 border border-neutral-950 text-sm font-black hover:bg-neutral-100">
              {showSettings ? '▲ 도판 설정 닫기' : '▼ 도판 설정'} <span className="font-normal text-neutral-500 text-xs ml-1 hidden sm:inline">색·표식·넣을 요소·해상도</span>
            </button>
            {showSettings && (
              <button onClick={() => setPlateStyle(DEFAULT_PLATE_STYLE)} className="text-xs text-neutral-500 hover:text-neutral-950 underline">기본값으로</button>
            )}
            <div className="flex-1" />
            <button onClick={handleDownloadAllZip} disabled={!!zipProgress} className="px-4 py-1.5 bg-red-600 hover:bg-red-500 disabled:opacity-60 text-white text-sm font-black whitespace-nowrap">
              {zipProgress ? `만드는 중… ${zipProgress}` : `PNG 전체 받기 · ${filteredPlates.length}장`}
            </button>
            <button onClick={handleDownloadAllSvgZip} disabled={!!zipProgress} className="px-3 py-1.5 border border-neutral-950 hover:bg-neutral-950 hover:text-white disabled:opacity-60 text-sm font-black whitespace-nowrap">
              SVG 전체 받기
            </button>
          </div>
          {showSettings && (
          <div className="grid grid-cols-1 md:grid-cols-4 divide-y md:divide-y-0 md:divide-x divide-neutral-200 text-xs">
            <div className="p-4 space-y-2">
              <div className="font-mono text-xs font-bold text-neutral-500">A · 색·바탕</div>
              <div className="flex gap-1 flex-wrap">
                {Object.entries(USE_PALETTES).map(([k, p]) => (
                  <button key={k} onClick={() => updateStyle({ palette: k })} title={p.label} className={`flex items-center gap-1 px-1.5 py-1 border border-neutral-950 font-bold ${plateStyle.palette === k ? 'bg-neutral-950 text-white' : 'bg-white hover:bg-neutral-100'}`}>
                    <span className="flex">{p.colors.slice(0, 4).map((c) => <span key={c} className="w-2 h-3" style={{ background: c }} />)}</span>{p.label}
                  </button>
                ))}
              </div>
              <div className="flex gap-1">
                {([['white','흰색'],['#f5f0e6','미색'],['transparent','투명']] as const).map(([v,l]) => (
                  <button key={v} onClick={() => updateStyle({ background: v })} className={`px-2.5 py-1 border border-neutral-950 font-bold ${plateStyle.background === v ? 'bg-neutral-950 text-white' : 'bg-white hover:bg-neutral-100'}`}>{l}</button>
                ))}
              </div>
            </div>
            <div className="p-4 space-y-2">
              <div className="font-mono text-xs font-bold text-neutral-500">B · 대지 표식</div>
              <div className="flex gap-1 flex-wrap">
                {([['none','없음'],['triangle','▼'],['dot','●'],['cross','＋']] as const).map(([v,l]) => (
                  <button key={v} onClick={() => updateStyle({ siteMarker: v })} className={`px-2.5 py-1 border border-neutral-950 font-bold ${plateStyle.siteMarker === v ? 'bg-neutral-950 text-white' : 'bg-white hover:bg-neutral-100'}`}>{l}</button>
                ))}
                <input type="color" value={plateStyle.siteMarkerColor} onChange={(e) => updateStyle({ siteMarkerColor: e.target.value })} className="w-8 h-7 border border-neutral-950 cursor-pointer" title="표식 색" />
              </div>
              <label className="flex items-center gap-2 text-neutral-600">크기
                <input type="range" min={0.5} max={2} step={0.1} value={plateStyle.siteMarkerScale} onChange={(e) => updateStyle({ siteMarkerScale: +e.target.value })} className="flex-1 accent-neutral-950" />
                <span className="font-mono w-10 text-right">{Math.round(plateStyle.siteMarkerScale * 100)}%</span>
              </label>
            </div>
            <div className="p-4 space-y-2">
              <div className="font-mono text-xs font-bold text-neutral-500">C · 도판에 넣기</div>
              <div className="grid grid-cols-2 gap-1.5">
                {([['showTitle','제목'],['showLegend','범례'],['showNorthArrow','방위표'],['showScaleBar','축척 막대']] as const).map(([k,l]) => (
                  <label key={k} className="flex items-center gap-1.5 cursor-pointer font-bold text-neutral-800">
                    <input type="checkbox" checked={plateStyle[k]} onChange={(e) => updateStyle({ [k]: e.target.checked } as Partial<PlateStyleOptions>)} className="accent-neutral-950" />{l}
                  </label>
                ))}
              </div>
            </div>
            <div className="p-4 space-y-2">
              <div className="font-mono text-xs font-bold text-neutral-500">D · 해상도</div>
              <div className="flex gap-1">
                {[1600, 2000, 4000].map((px) => (
                  <button key={px} onClick={() => setExportPx(px)} className={`px-2 py-1 border border-neutral-950 font-mono font-bold ${exportPx === px ? 'bg-neutral-950 text-white' : 'bg-white hover:bg-neutral-100'}`}>{px}px</button>
                ))}
              </div>
              <p className="text-neutral-500">PNG는 고른 해상도로, SVG는 벡터로 ZIP에 담겨요.</p>
            </div>
          </div>
          )}
        </section>

        {isLoadingRealGis && (
          <div className="bg-amber-50 border border-amber-400 px-4 py-3 text-sm text-amber-900 flex items-center gap-2" role="status">
            <span className="inline-block w-3 h-3 border-2 border-amber-600 border-t-transparent rounded-full animate-spin" />
            주변 건물·필지·지형 자료를 불러오는 중이에요. 보통 5~10초 걸리고, 끝나면 도판이 실제 자료로 다시 그려집니다.
          </div>
        )}

        {/* SECTION 03: 12 ARCHITECTURAL DIAGRAM PLATES GRID */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredPlates.map((plate) => (
            <PlateCardCanvas
              key={plate.id}
              plate={plate}
              address={address}
              lat={lat}
              lng={lng}
              radiusMeters={radiusMeters}
              frameShape={frameShape}
              gisVersion={gisVersion}
              underlayImage={underlayImgEl}
              showUnderlayMap={showUnderlayOnPlates}
              plateStyle={plateStyle}
              onOpenInVectorStudio={onOpenPureVectorPlateInStudio}
              onDownloadPlatePng={handleDownloadPlatePng}
              onDownloadPlateSvg={handleDownloadPlateSvg}
            />
          ))}
        </div>

        {/* 출처 표기 */}
        <section className="bg-white border border-neutral-950 p-5 flex flex-col md:flex-row md:items-center gap-3">
          <div className="flex-1">
            <h3 className="text-sm font-black text-neutral-950 mb-1">출처 표기</h3>
            <p className="text-xs text-neutral-600 leading-relaxed">{ATTRIBUTION_TEXT}</p>
          </div>
          <button onClick={handleCopyAttribution} className="shrink-0 px-4 py-2 border border-neutral-950 text-xs font-black hover:bg-neutral-950 hover:text-white transition-colors">
            {copied ? '복사됨 ✓' : '출처 문구 복사'}
          </button>
        </section>

        {/* SECTION 04: OFFICIAL KOREAN DATA SOURCES & STANDARD DATES (자료 출처와 기준일 12종) */}
        <section className="bg-white border border-neutral-950 p-6 mb-12">
          <h3 className="text-sm font-black text-neutral-950 mb-3">
            자료 출처와 기준일
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-neutral-300 text-neutral-500">
                  <th className="py-2.5 pr-4 font-bold w-1/4">자료</th>
                  <th className="py-2.5 pr-4 font-bold w-1/2">출처</th>
                  <th className="py-2.5 font-bold w-1/4">기준</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200">
                {KOREA_OFFICIAL_DATA_SOURCES.map((row, idx) => (
                  <tr key={idx} className="hover:bg-neutral-50">
                    <td className="py-2.5 pr-4 font-bold text-neutral-900">
                      {row.category}
                    </td>
                    <td className="py-2.5 pr-4 text-neutral-700">
                      {row.source}
                    </td>
                    <td className="py-2.5 text-neutral-600">
                      {row.standardDate}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
};
