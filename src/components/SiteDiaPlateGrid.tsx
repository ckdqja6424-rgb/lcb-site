import React, { useEffect, useRef, useState, useMemo } from 'react';
import {
  DEFAULT_PLATE_STYLE,
  PLATE_RENDER_STYLES,
  PlateFrameShape,
  PlateStyleOptions,
  SITEDIA_PLATES,
  SiteDiaPlateMeta,
  USE_PALETTES,
  computeSiteAnalysisMetrics,
  generateSiteDiaDxfContent,
  renderSiteDiaPlateToCanvas,
} from '../utils/sitediaPlates';
import { walkshedLegendLabels } from '../utils/walkIsochrone';
import {
  fetchRealSiteGisData,
  reloadRealSiteGisData,
  type GisLoadIssue,
  getCachedOrFallbackGisData,
  subscribeCustomTargetParcels,
} from '../utils/realGisFetcher';
import { KOREA_OFFICIAL_DATA_SOURCES } from '../utils/archimapEngine';
import JSZip from 'jszip';
import { renderToSvgString } from '../utils/svgPlateExport';
import { stitchSatelliteUnderlayDataUrl } from '../utils/vworldUnderlayStitcher';
import { generateSiteLedgersCsv } from '../utils/koreanBuildingCodeEngine';

const ATTRIBUTION_TEXT =
  '출처: 국토교통부 브이월드(VWorld) 공간정보 오픈플랫폼(건물·용도지역·연속지적도·개별공시지가) · 국토지리정보원(도로·지형) · © OpenStreetMap 기여자, openstreetmap.org/copyright (ODbL) · 기후: Open-Meteo.com (ERA5, CC BY 4.0)';

type PlateAspect = '4:3' | '1:1';

// 스튜디오 대지분석 패널에 거의 항상 들어가는 도판
const RECOMMENDED_IDS = [
  'figure-ground',
  'building-use',
  'building-height',
  'land-zoning',
  'road-hierarchy',
  'transit-walk',
  'green-network',
  'topography-slope',
  'sun-shadow',
];
// 다른 도판과 겹쳐 목록에서 뺀 도판 (반전 보이드는 놀리맵·도시조직과 중복)
const HIDDEN_IDS = ['void-ground'];
const VISIBLE_PLATES = SITEDIA_PLATES.filter((p) => !HIDDEN_IDS.includes(p.id));

// 바로 쓰는 출력 프리셋
const PANEL_PRESET: Partial<PlateStyleOptions> = {
  background: 'transparent',
  showTitle: false,
  showLegend: true,
  showNorthArrow: true,
  showScaleBar: true,
};
const REPORT_PRESET: Partial<PlateStyleOptions> = {
  background: 'white',
  showTitle: true,
  showLegend: true,
  showNorthArrow: true,
  showScaleBar: true,
};
const matchesPreset = (st: PlateStyleOptions, pr: Partial<PlateStyleOptions>) =>
  (Object.keys(pr) as (keyof PlateStyleOptions)[]).every((k) => st[k] === pr[k]);

// 해상도: 인쇄 크기 기준 (300dpi 가로 픽셀)
const EXPORT_SIZES: { px: number; label: string }[] = [
  { px: 1800, label: '작게 · A6' },
  { px: 3500, label: '보통 · A4' },
  { px: 5000, label: '크게 · A3' },
];

const SELECT_STORAGE_KEY = 'lcb.selectedPlates.v1';
function loadSelected(): string[] {
  try {
    const raw = localStorage.getItem(SELECT_STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    /* ignore */
  }
  return RECOMMENDED_IDS;
}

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
  radiusMeters?: 250 | 500 | 1000;
  onChangeRadiusMeters?: (r: 250 | 500 | 1000) => void;
  underlayDataUrl?: string;
  onOpenMapModal: () => void;
  onOpenPureVectorPlateInStudio: (plateMeta: SiteDiaPlateMeta) => void;
  onOpenArchiMapStudio?: () => void;
}

const cleanLegend = (label: string) =>
  /^[A-Z][A-Z\s&/.-]*\(([^)]+)\)$/.test(label)
    ? label.replace(/^.*\(([^)]+)\)$/, '$1')
    : label.replace(/\s*\([A-Za-z][^)]*\)\s*$/, '');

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
  aspect: PlateAspect;
  selected: boolean;
  recommended: boolean;
  eager?: boolean;
  onToggleSelect: (plate: SiteDiaPlateMeta) => void;
  onOpenInVectorStudio: (plate: SiteDiaPlateMeta) => void;
  onDownloadPlatePng: (plate: SiteDiaPlateMeta) => void;
  onDownloadPlateSvg: (plate: SiteDiaPlateMeta) => void;
  onOpenLightbox: (plate: SiteDiaPlateMeta) => void;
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
  aspect,
  selected,
  recommended,
  eager = false,
  onToggleSelect,
  onOpenInVectorStudio,
  onDownloadPlatePng,
  onDownloadPlateSvg,
  onOpenLightbox,
}) => {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [hasEnteredView, setHasEnteredView] = useState<boolean>(eager);
  const ch = aspect === '1:1' ? 800 : 600;

  useEffect(() => {
    if (hasEnteredView) return;
    const el = cardRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setHasEnteredView(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((ent) => ent.isIntersecting)) {
          setHasEnteredView(true);
          io.disconnect();
        }
      },
      { rootMargin: '360px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [hasEnteredView]);

  useEffect(() => {
    if (!hasEnteredView || !canvasRef.current) return;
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
  }, [hasEnteredView, plateStyle, plate.id, address, lat, lng, radiusMeters, frameShape, gisVersion, underlayImage, showUnderlayMap, ch]);

  return (
    <div ref={cardRef} className={`bg-white flex flex-col transition-all ${selected ? 'border-2 border-red-600 shadow-[0_0_0_2px_rgba(220,38,38,0.15)]' : 'border border-neutral-300 hover:border-neutral-950'}`}>
      {/* 제목 + 담기 */}
      <label className="px-3 py-2 flex items-center gap-2 cursor-pointer border-b border-neutral-200">
        <input
          type="checkbox"
          checked={selected}
          onChange={() => onToggleSelect(plate)}
          className="w-4 h-4 accent-red-600 shrink-0"
          aria-label={`${plate.titleKo} 패널에 담기`}
        />
        <span className="font-mono text-xs font-black text-neutral-500">{plate.code}</span>
        <span className="text-sm font-black break-keep flex-1 min-w-0">{plate.titleKo}</span>
        {recommended && <span className="text-[10px] font-bold px-1.5 py-0.5 bg-neutral-100 text-neutral-600 shrink-0">추천</span>}
      </label>

      {/* 미리보기: 누르면 담기/빼기 */}
      <button
        type="button"
        onClick={() => onToggleSelect(plate)}
        className={`relative w-full overflow-hidden ${aspect === '1:1' ? 'aspect-square' : 'aspect-[4/3]'} ${plateStyle.background === 'transparent' ? 'bg-[conic-gradient(#f3f3f3_25%,#fff_0_50%,#f3f3f3_0_75%,#fff_0)] bg-[length:16px_16px]' : 'bg-white'}`}
        aria-pressed={selected}
        title={selected ? '패널에서 빼기' : '패널에 담기'}
      >
        <canvas ref={canvasRef} width={800} height={ch} className="w-full h-full object-contain" />
        {selected && (
          <span className="absolute top-2 right-2 bg-red-600 text-white text-[11px] font-black px-2 py-0.5">담김 ✓</span>
        )}
      </button>

      {/* 설명 · 범례 · 동작 */}
      <div className="px-3 pt-2 pb-3 flex-1 flex flex-col gap-2 border-t border-neutral-200">
        <p className="text-xs text-neutral-600 leading-relaxed line-clamp-2" title={plate.description}>
          {plate.description}
        </p>
        <div className="flex items-center gap-x-2.5 gap-y-1 flex-wrap">
          {plate.legends.map((leg, i) => (
            <span key={i} className="inline-flex items-center gap-1 text-[11px] font-bold text-neutral-700">
              <span
                className="w-2.5 h-2.5 rounded-[3px] border border-black/20"
                style={{ backgroundColor: plate.id === 'building-use' ? (USE_PALETTES[plateStyle.palette] || USE_PALETTES.default).colors[i] ?? leg.color : leg.color }}
              />
              {plate.id === 'transit-walk' && walkshedLegendLabels(radiusMeters)[i] ? walkshedLegendLabels(radiusMeters)[i] : cleanLegend(leg.label)}
            </span>
          ))}
        </div>
        <div className="mt-auto pt-2 flex items-center gap-1.5 text-xs font-bold">
          <button onClick={() => onDownloadPlatePng(plate)} className="px-2.5 py-1 border border-neutral-950 hover:bg-neutral-950 hover:text-white">PNG</button>
          <button onClick={() => onDownloadPlateSvg(plate)} className="px-2.5 py-1 border border-neutral-950 hover:bg-neutral-950 hover:text-white" title="일러스트레이터에서 열어 수정할 수 있는 벡터">SVG</button>
          <button onClick={() => onOpenLightbox(plate)} className="px-2 py-1 border border-neutral-400 hover:border-neutral-950 text-neutral-700 hover:text-neutral-950" title="고해상도 전체화면으로 확대해 자세히 확인합니다">크게 보기</button>
          <div className="flex-1" />
          <button onClick={() => onOpenInVectorStudio(plate)} className="px-2 py-1 text-neutral-600 hover:text-neutral-950 hover:underline">직접 편집 →</button>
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
  radiusMeters: externalRadius,
  onChangeRadiusMeters,
  underlayDataUrl,
  onOpenMapModal,
  onOpenPureVectorPlateInStudio,
  onOpenArchiMapStudio,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedIds, setSelectedIds] = useState<string[]>(loadSelected);
  const [aspect, setAspect] = useState<PlateAspect>('4:3');
  const [summaryCopied, setSummaryCopied] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [localRadius, setLocalRadius] = useState<250 | 500 | 1000>(250);
  const radiusMeters = externalRadius ?? localRadius;
  const setRadiusMeters = (r: 250 | 500 | 1000) => {
    setLocalRadius(r);
    onChangeRadiusMeters?.(r);
  };
  const [frameShape, setFrameShape] = useState<PlateFrameShape>('circle');
  const [gisVersion, setGisVersion] = useState<number>(0);
  const [isLoadingRealGis, setIsLoadingRealGis] = useState<boolean>(false);
  const [underlayImgEl, setUnderlayImgEl] = useState<HTMLImageElement | null>(
    null
  );
  const [autoUnderlayUrl, setAutoUnderlayUrl] = useState<string | undefined>(
    undefined
  );
  const [showUnderlayOnPlates, setShowUnderlayOnPlates] =
    useState<boolean>(Boolean(underlayDataUrl));
  const [plateStyle, setPlateStyle] = useState<PlateStyleOptions>(loadStoredStyle);
  const [exportPx, setExportPx] = useState<number>(3500);
  const [zipProgress, setZipProgress] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [lightboxPlate, setLightboxPlate] = useState<SiteDiaPlateMeta | null>(null);
  const lightboxCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STYLE_STORAGE_KEY, JSON.stringify(plateStyle));
    } catch {
      /* ignore */
    }
  }, [plateStyle]);

  useEffect(() => {
    try {
      localStorage.setItem(SELECT_STORAGE_KEY, JSON.stringify(selectedIds));
    } catch {
      /* ignore */
    }
  }, [selectedIds]);

  const toggleSelect = (plate: SiteDiaPlateMeta) =>
    setSelectedIds((prev) =>
      prev.includes(plate.id) ? prev.filter((id) => id !== plate.id) : [...prev, plate.id]
    );
  // 도판 번호 순서대로
  const selectedPlates = VISIBLE_PLATES.filter((p) => selectedIds.includes(p.id));

  const updateStyle = (patch: Partial<PlateStyleOptions>) =>
    setPlateStyle((prev) => ({ ...prev, ...patch }));

  const effectiveUnderlayUrl = underlayDataUrl || autoUnderlayUrl;

  useEffect(() => {
    if (underlayDataUrl) {
      setShowUnderlayOnPlates(true);
    }
  }, [underlayDataUrl]);

  // Auto-stitch satellite aerial tiles whenever `배경 지도` is checked so it responds on the very first click!
  useEffect(() => {
    if (!showUnderlayOnPlates || underlayDataUrl) return;
    let cancelled = false;
    stitchSatelliteUnderlayDataUrl(lat, lng, radiusMeters).then((url) => {
      if (!cancelled && url) setAutoUnderlayUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [showUnderlayOnPlates, underlayDataUrl, lat, lng, radiusMeters]);

  // Load captured or auto-stitched VWorld satellite map image element
  useEffect(() => {
    if (!effectiveUnderlayUrl) {
      setUnderlayImgEl(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => setUnderlayImgEl(img);
    img.src = effectiveUnderlayUrl;
  }, [effectiveUnderlayUrl]);

  // Re-render all plate cards & metrics whenever multi-parcel 합필 changes anywhere in the app!
  useEffect(() => {
    return subscribeCustomTargetParcels(() => {
      setGisVersion((v) => v + 1);
    });
  }, []);

  // Fetch real-world GIS buildings, roads, parks, and parcel for (lat, lng, radiusMeters)
  // 일부만 받았으면 한 번은 조용히 다시 받고, 그래도 모자라면 화면에 알린다
  const [loadIssues, setLoadIssues] = useState<GisLoadIssue[]>([]);
  const [reloadTick, setReloadTick] = useState(0);
  useEffect(() => {
    let active = true;
    setIsLoadingRealGis(true);
    setLoadIssues([]);
    const run = async () => {
      let ds = reloadTick > 0
        ? await reloadRealSiteGisData(lat, lng, radiusMeters)
        : await fetchRealSiteGisData(lat, lng, radiusMeters);
      if (!active) return;
      if (ds.loadIssues && ds.loadIssues.length > 0 && reloadTick === 0) {
        setGisVersion((v) => v + 1); // 받은 만큼 먼저 그리고
        await new Promise((r) => setTimeout(r, 2500));
        if (!active) return;
        ds = await reloadRealSiteGisData(lat, lng, radiusMeters);
        if (!active) return;
      }
      setLoadIssues(ds.loadIssues || []);
      setGisVersion((v) => v + 1);
      setIsLoadingRealGis(false);
    };
    run();
    return () => {
      active = false;
    };
  }, [lat, lng, radiusMeters, reloadTick]);

  const metrics = useMemo(
    () => computeSiteAnalysisMetrics(address, lat, lng, radiusMeters),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [address, lat, lng, radiusMeters, gisVersion]
  );

  const categories = [
    { id: 'ALL', label: `전체 ${VISIBLE_PLATES.length}` },
    { id: 'PICKED', label: `담은 도판 ${selectedPlates.length}` },
    { id: 'MASS & USE', label: '건축물·밀도' },
    { id: 'ZONING & PARCEL', label: '용도·지적' },
    { id: 'ACCESS & INFRA', label: '도로·교통' },
    { id: 'CLIMATE & TOPO', label: '일조·지형' },
  ];

  const baseCategoryPlates =
    selectedCategory === 'ALL'
      ? VISIBLE_PLATES
      : selectedCategory === 'PICKED'
      ? selectedPlates
      : VISIBLE_PLATES.filter((p) => p.category === selectedCategory);

  const filteredPlates = searchQuery.trim()
    ? baseCategoryPlates.filter((p) => {
        const q = searchQuery.trim().toLowerCase();
        return (
          p.titleKo.toLowerCase().includes(q) ||
          p.titleEn.toLowerCase().includes(q) ||
          p.description.toLowerCase().includes(q) ||
          p.code.toLowerCase().includes(q)
        );
      })
    : baseCategoryPlates;

  const handleDownloadPlatePng = (plate: SiteDiaPlateMeta) => {
    const offscreen = renderPlateOffscreen(plate);
    const link = document.createElement('a');
    link.download = `lcb-site-${plate.code}-${plate.id}.png`;
    link.href = offscreen.toDataURL('image/png');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const renderPlateOffscreen = (plate: SiteDiaPlateMeta) => {
    const offscreen = document.createElement('canvas');
    offscreen.width = exportPx;
    offscreen.height = aspect === '1:1' ? exportPx : Math.round(exportPx * 0.75);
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
    renderToSvgString(1600, aspect === '1:1' ? 1600 : 1200, (c) =>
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
    link.download = `lcb-site-${plate.code}-${plate.id}.svg`;
    link.href = url;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleDownloadAllSvgZip = async () => {
    const zip = new JSZip();
    const list = selectedPlates;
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
    link.download = `lcb-site-plates-svg-${radiusMeters}m.zip`;
    link.href = url;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setZipProgress(null);
  };

  const handleDownloadAllZip = async () => {
    const zip = new JSZip();
    const list = selectedPlates;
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
    link.download = `lcb-site-plates-${radiusMeters}m.zip`;
    link.href = url;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setZipProgress(null);
  };

  // 담은 도판들을 각각 1페이지씩 A3 가로형 다중 페이지 PDF 북클릿으로 묶어 받기
  const handleDownloadSelectedPlatesPdf = async () => {
    const list = selectedPlates;
    if (!list.length) return;
    setZipProgress('PDF 조판 중');
    try {
      const jspdfMod: any = await import('jspdf');
      const JsPDFCtor = jspdfMod.jsPDF || jspdfMod.default;
      const pdf = new JsPDFCtor({
        orientation: 'landscape',
        unit: 'mm',
        format: 'a3',
        compress: true,
      });

      for (let i = 0; i < list.length; i++) {
        const plate = list[i];
        setZipProgress(`PDF ${i + 1}/${list.length}`);
        await new Promise((r) => setTimeout(r, 0));
        const off = document.createElement('canvas');
        off.width = 2400;
        off.height = 1697;
        renderSiteDiaPlateToCanvas(off, {
          plateId: plate.id,
          address,
          lat,
          lng,
          radiusMeters,
          frameShape,
          includeHeaderAndLegend: true,
          underlayImage: underlayImgEl,
          showUnderlayMap: showUnderlayOnPlates,
          style: { ...plateStyle, background: 'white', showTitle: true },
        });
        if (i > 0) pdf.addPage('a3', 'landscape');
        pdf.addImage(
          off.toDataURL('image/jpeg', 0.92),
          'JPEG',
          0,
          0,
          420,
          297,
          undefined,
          'FAST'
        );
      }
      pdf.save(`LCB-SITE_도판모음_${list.length}p_A3_${radiusMeters}m.pdf`);
    } finally {
      setZipProgress(null);
    }
  };

  // 담은 도판을 A3 가로 비율 한 장으로 묶기 (패널에 바로 앉히는 용도)
  const handleDownloadBoard = async () => {
    const list = selectedPlates;
    if (!list.length) return;
    setZipProgress('보드 만드는 중');
    await new Promise((r) => setTimeout(r, 0));
    const W = 4961;
    const H = 3508;
    const board = document.createElement('canvas');
    board.width = W;
    board.height = H;
    const g = board.getContext('2d')!;
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, W, H);
    const M = 140;
    const headH = 230;
    const footH = 110;
    const n = list.length;
    const cols = n <= 3 ? n : n <= 4 ? 2 : n <= 6 ? 3 : n <= 8 ? 4 : n === 9 ? 3 : 5;
    const rows = Math.ceil(n / cols);
    const gap = 60;
    const capH = 90;
    const cellW = (W - M * 2 - gap * (cols - 1)) / cols;
    const cellH = (H - M * 2 - headH - footH - gap * (rows - 1)) / rows;
    // 헤더
    g.fillStyle = '#0a0a0a';
    g.font = '900 96px Pretendard, "Noto Sans KR", sans-serif';
    g.textBaseline = 'top';
    g.fillText('SITE ANALYSIS', M, M);
    g.font = '500 48px Pretendard, "Noto Sans KR", sans-serif';
    g.fillStyle = '#404040';
    const facts = [
      address,
      metrics.primaryZoning,
      metrics.siteAreaSqm != null ? `대지 ${metrics.siteAreaSqm.toLocaleString()}㎡` : null,
      `반경 ${radiusMeters}m`,
    ].filter(Boolean).join('   ·   ');
    g.fillText(facts, M, M + 118);
    g.fillRect(M, M + headH - 30, W - M * 2, 6);
    for (let i = 0; i < n; i++) {
      setZipProgress(`보드 ${i + 1}/${n}`);
      await new Promise((r) => setTimeout(r, 0));
      const c = i % cols;
      const r = Math.floor(i / cols);
      const x = M + c * (cellW + gap);
      const y = M + headH + r * (cellH + gap);
      const plate = list[i];
      g.fillStyle = '#0a0a0a';
      g.font = '900 44px Pretendard, "Noto Sans KR", sans-serif';
      g.fillText(`${plate.code}  ${plate.titleKo}`, x, y + 10);
      const imgH = cellH - capH;
      const off = document.createElement('canvas');
      off.width = Math.round(cellW);
      off.height = Math.round(imgH);
      renderSiteDiaPlateToCanvas(off, {
        plateId: plate.id,
        address,
        lat,
        lng,
        radiusMeters,
        frameShape,
        includeHeaderAndLegend: true,
        underlayImage: underlayImgEl,
        showUnderlayMap: showUnderlayOnPlates,
        style: { ...plateStyle, background: 'white', showTitle: false },
      });
      g.drawImage(off, x, y + capH);
    }
    g.fillStyle = '#737373';
    g.font = '400 30px Pretendard, "Noto Sans KR", sans-serif';
    g.fillText(ATTRIBUTION_TEXT, M, H - M - 30);
    const blob: Blob | null = await new Promise((r) => board.toBlob(r, 'image/png'));
    if (blob) {
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.download = `lcb-site-board-A3-${n}plates.png`;
      link.href = url;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    }
    setZipProgress(null);
  };

  // 패널 캡션·보고서에 붙여 넣을 대지 개요 문장
  const handleCopySummary = async () => {
    const lines = [
      `대지: ${address}`,
      `용도지역: ${metrics.primaryZoning}`,
      metrics.siteAreaSqm != null ? `대지면적: ${metrics.siteAreaSqm.toLocaleString()}㎡${metrics.siteAreaFromRegistry ? '' : ' (지적도 도형 계산값)'}` : null,
      metrics.avgElevM != null ? `대지 표고: ${metrics.avgElevM}m` : null,
      `주변 ${radiusMeters}m: 건물 ${metrics.buildingCount.toLocaleString()}동` +
        (metrics.avgFloors != null ? `, 평균 ${metrics.avgFloors}층` : '') +
        (metrics.maxFloors != null ? ` (최고 ${metrics.maxFloors}층)` : '') +
        (metrics.avgYear != null ? `, 평균 준공 ${metrics.avgYear}년` : '') +
        (metrics.topUseName ? `, 주용도 ${metrics.topUseName}${metrics.topUsePct != null ? ` ${metrics.topUsePct}%` : ''}` : ''),
      metrics.bcrPercent != null ? `주변 밀도: 건폐 ${metrics.bcrPercent}% · 용적 ${metrics.farEstimate ?? '—'}%` : null,
      metrics.transitDistanceM != null ? `가까운 대중교통: ${metrics.transitDistanceM}m` : null,
      '',
      ATTRIBUTION_TEXT,
    ].filter((l) => l !== null);
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setSummaryCopied(true);
      setTimeout(() => setSummaryCopied(false), 1800);
    } catch {
      /* ignore */
    }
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
    link.download = `lcb-site-cad-base-${radiusMeters}m.dxf`;
    link.href = url;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleDownloadLedgersCsvZip = async () => {
    const gis = getCachedOrFallbackGisData(lat, lng, radiusMeters);
    const { buildingsCsv, parcelsCsv } = generateSiteLedgersCsv(gis, address);
    const zip = new JSZip();
    zip.file(`01_주변건축물대장_${gis.buildings.length}동_${radiusMeters}m.csv`, buildingsCsv);
    zip.file(`02_연속지적필지속성_${gis.parcels.length}필지_${radiusMeters}m.csv`, parcelsCsv);
    const blob = await zip.generateAsync({ type: 'blob' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.download = `LCB-SITE_건물_필지_엑셀대장_${radiusMeters}m.zip`;
    link.href = url;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Render high-res Lightbox preview whenever lightboxPlate or style changes
  useEffect(() => {
    if (!lightboxPlate || !lightboxCanvasRef.current) return;
    renderSiteDiaPlateToCanvas(lightboxCanvasRef.current, {
      plateId: lightboxPlate.id,
      address,
      lat,
      lng,
      radiusMeters,
      frameShape,
      includeHeaderAndLegend: true,
      underlayImage: underlayImgEl,
      showUnderlayMap: showUnderlayOnPlates,
      style: { ...plateStyle, showTitle: true },
    });
  }, [
    lightboxPlate,
    address,
    lat,
    lng,
    radiusMeters,
    frameShape,
    underlayImgEl,
    showUnderlayOnPlates,
    plateStyle,
    gisVersion,
  ]);

  // Keyboard navigation (Esc / Left / Right) for Lightbox
  useEffect(() => {
    if (!lightboxPlate) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxPlate(null);
      else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        const idx = filteredPlates.findIndex((p) => p.id === lightboxPlate.id);
        if (idx >= 0 && filteredPlates.length > 1) {
          const nextIdx =
            e.key === 'ArrowRight'
              ? (idx + 1) % filteredPlates.length
              : (idx - 1 + filteredPlates.length) % filteredPlates.length;
          setLightboxPlate(filteredPlates[nextIdx]);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxPlate, filteredPlates]);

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
                  3D · 일조 · 법규 열기 →
                </button>
              )}
              <button
                onClick={onOpenMapModal}
                className="px-3 py-2 bg-white hover:bg-neutral-200 text-neutral-950 text-xs font-black whitespace-nowrap transition-colors"
              >
                대지 다시 지정
              </button>
              <button
                onClick={handleCopySummary}
                className="px-3 py-2 bg-transparent hover:bg-white/10 text-white border border-white text-xs font-bold whitespace-nowrap transition-colors"
                title="패널 캡션에 붙여 넣을 대지 개요 문장을 복사합니다"
              >
                {summaryCopied ? '복사됨 ✓' : '개요 글 복사'}
              </button>
              <button
                onClick={handleDownloadDxf}
                className="px-3 py-2 bg-transparent hover:bg-white/10 text-white border border-white text-xs font-bold whitespace-nowrap transition-colors"
              >
                DXF 받기 (CAD)
              </button>
              <button
                onClick={handleDownloadLedgersCsvZip}
                className="px-3 py-2 bg-emerald-500 hover:bg-emerald-400 text-neutral-950 text-xs font-black whitespace-nowrap transition-colors"
                title="반경 내 모든 건물(용도·층수·면적·연도)과 필지(지번·지목·공시지가) 목록을 한글 엑셀(.CSV)로 내려받습니다"
              >
                건물·필지 엑셀(.CSV)
              </button>
            </div>
          </div>

          {/* 대지 개요 */}
          <div className="divide-y divide-neutral-950">
            <div className="grid grid-cols-[72px_1fr] md:grid-cols-[96px_1fr]">
              <div className="p-4 bg-neutral-50 border-r border-neutral-950 text-xs font-black text-neutral-950">대지</div>
              <div className="grid grid-cols-2 md:grid-cols-3 divide-x divide-neutral-200">
                <Stat loading={isLoadingRealGis} label="용도지역" value={metrics.primaryZoning} sub="대지 중심 기준" />
                <Stat loading={isLoadingRealGis} label="대지면적" value={metrics.siteAreaSqm != null ? `${metrics.siteAreaSqm.toLocaleString()}㎡` : '—'} sub={metrics.siteAreaSqm != null ? (metrics.siteAreaFromRegistry ? '토지대장 면적' : '지적도 도형 계산값 · 대장과 다를 수 있음') : '필지를 선택하면 표시'} />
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

        {/* 작업 막대: 담기 → 출력 형식 → 받기 */}
        <section className="bg-white border border-neutral-950 sticky top-0 z-20 shadow-sm">
          <div className="px-3 py-2 flex flex-wrap items-center gap-2 border-b border-neutral-200">
            <div className="text-sm font-black whitespace-nowrap">
              패널에 담은 도판 <span className="text-red-600">{selectedPlates.length}장</span>
            </div>
            <button onClick={() => setSelectedIds(RECOMMENDED_IDS)} className="text-xs text-neutral-600 hover:text-neutral-950 underline whitespace-nowrap">추천 {RECOMMENDED_IDS.length}장으로</button>
            <button onClick={() => setSelectedIds([])} className="text-xs text-neutral-600 hover:text-neutral-950 underline whitespace-nowrap">모두 빼기</button>
            {selectedPlates.length === 0 && (
              <span className="text-xs font-bold text-amber-700 whitespace-nowrap">← 아래 도판 카드의 체크박스로 담으면 받기 버튼이 켜져요</span>
            )}
            <div className="flex-1" />
            <button
              onClick={handleDownloadBoard}
              disabled={!!zipProgress || !selectedPlates.length || isLoadingRealGis}
              className="px-4 py-1.5 bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white text-sm font-black whitespace-nowrap"
              title="담은 도판을 A3 가로 한 장(300dpi)으로 묶어 받습니다"
            >
              {zipProgress ? `만드는 중… ${zipProgress}` : isLoadingRealGis ? '자료 불러오는 중…' : 'A3 보드 한 장 받기'}
            </button>
            <button
              onClick={handleDownloadSelectedPlatesPdf}
              disabled={!!zipProgress || !selectedPlates.length || isLoadingRealGis}
              className="px-3.5 py-1.5 bg-neutral-950 hover:bg-neutral-800 disabled:opacity-50 text-white text-sm font-black whitespace-nowrap"
              title="담은 도판을 한 페이지에 한 장씩 고해상도 A3 다중 페이지 PDF 문서로 묶어 받습니다"
            >
              PDF (한 장씩)
            </button>
            <button onClick={handleDownloadAllZip} disabled={!!zipProgress || !selectedPlates.length || isLoadingRealGis} className="px-3 py-1.5 border border-neutral-950 hover:bg-neutral-950 hover:text-white disabled:opacity-50 text-sm font-black whitespace-nowrap">
              PNG 낱장 ZIP
            </button>
            <button onClick={handleDownloadAllSvgZip} disabled={!!zipProgress || !selectedPlates.length || isLoadingRealGis} className="px-3 py-1.5 border border-neutral-950 hover:bg-neutral-950 hover:text-white disabled:opacity-50 text-sm font-black whitespace-nowrap" title="일러스트레이터에서 편집할 수 있는 벡터">
              SVG 낱장 ZIP
            </button>
          </div>
          <div className="px-3 py-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
            <div className="flex items-center gap-1">
              <span className="font-bold text-neutral-500 mr-1">용도</span>
              <button onClick={() => updateStyle(PANEL_PRESET)} className={`px-2.5 py-1 border border-neutral-950 font-bold ${matchesPreset(plateStyle, PANEL_PRESET) ? 'bg-neutral-950 text-white' : 'bg-white hover:bg-neutral-100'}`} title="투명 바탕 · 제목 없음 — 패널에서 직접 제목을 앉힐 때">패널용</button>
              <button onClick={() => updateStyle(REPORT_PRESET)} className={`px-2.5 py-1 border border-neutral-950 font-bold ${matchesPreset(plateStyle, REPORT_PRESET) ? 'bg-neutral-950 text-white' : 'bg-white hover:bg-neutral-100'}`} title="흰 바탕 · 제목 포함 — 보고서·발표 슬라이드용">보고서용</button>
            </div>
            <div className="flex items-center gap-1">
              <span className="font-bold text-neutral-500 mr-1">비율</span>
              {(['4:3', '1:1'] as const).map((v) => (
                <button key={v} onClick={() => setAspect(v)} className={`px-2 py-1 border border-neutral-950 font-mono font-bold ${aspect === v ? 'bg-neutral-950 text-white' : 'bg-white hover:bg-neutral-100'}`}>{v}</button>
              ))}
            </div>
            <div className="flex items-center gap-1">
              <span className="font-bold text-neutral-500 mr-1">범위</span>
              {([250, 500, 1000] as const).map((r) => (
                <button key={r} onClick={() => setRadiusMeters(r)} className={`px-2 py-1 border border-neutral-950 font-mono font-bold ${radiusMeters === r ? 'bg-neutral-950 text-white' : 'bg-white hover:bg-neutral-100'}`}>{r}m</button>
              ))}
            </div>
            <div className="flex items-center gap-1">
              <span className="font-bold text-neutral-500 mr-1">틀</span>
              {([['circle', '원형'], ['square', '사각']] as const).map(([v, l]) => (
                <button key={v} onClick={() => setFrameShape(v)} className={`px-2 py-1 border border-neutral-950 font-bold ${frameShape === v ? 'bg-neutral-950 text-white' : 'bg-white hover:bg-neutral-100'}`}>{l}</button>
              ))}
            </div>
            <div className="flex items-center gap-1" role="group" aria-label="도판 스타일">
              <span className="font-bold text-neutral-500 mr-1">스타일</span>
              {PLATE_RENDER_STYLES.map((rs) => (
                <button key={rs.id} onClick={() => updateStyle({ renderStyle: rs.id })} title={rs.hint} aria-pressed={(plateStyle.renderStyle || 'default') === rs.id} className={`px-2 py-1 border border-neutral-950 font-bold ${(plateStyle.renderStyle || 'default') === rs.id ? 'bg-neutral-950 text-white' : 'bg-white hover:bg-neutral-100'}`}>{rs.label}</button>
              ))}
            </div>
            <label className="flex items-center gap-1.5 font-bold cursor-pointer">
              <input type="checkbox" checked={showUnderlayOnPlates} onChange={(e) => setShowUnderlayOnPlates(e.target.checked)} className="accent-neutral-950" />
              배경 지도
            </label>
            <div className="flex-1" />
            <button onClick={() => setShowSettings((v) => !v)} aria-expanded={showSettings} className="px-2.5 py-1 border border-neutral-950 font-bold hover:bg-neutral-100">
              {showSettings ? '▲ 세부 설정 닫기' : '▼ 세부 설정'}
            </button>
          </div>
          {showSettings && (
          <div className="grid grid-cols-1 md:grid-cols-4 divide-y md:divide-y-0 md:divide-x divide-neutral-200 text-xs border-t border-neutral-950">
            <div className="p-4 space-y-2">
              <div className="font-bold text-neutral-500">색 · 바탕</div>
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
              <div className="font-bold text-neutral-500">대지 표식</div>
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
              <div className="font-bold text-neutral-500">도판에 넣을 요소</div>
              <div className="grid grid-cols-2 gap-1.5">
                {([['showTitle','제목'],['showLegend','범례'],['showNorthArrow','방위표'],['showScaleBar','축척 막대']] as const).map(([k,l]) => (
                  <label key={k} className="flex items-center gap-1.5 cursor-pointer font-bold text-neutral-800">
                    <input type="checkbox" checked={plateStyle[k]} onChange={(e) => updateStyle({ [k]: e.target.checked } as Partial<PlateStyleOptions>)} className="accent-neutral-950" />{l}
                  </label>
                ))}
              </div>
              <button onClick={() => setPlateStyle(DEFAULT_PLATE_STYLE)} className="text-neutral-500 hover:text-neutral-950 underline">모두 기본값으로</button>
            </div>
            <div className="p-4 space-y-2">
              <div className="font-bold text-neutral-500">PNG 크기 (300dpi 인쇄 기준)</div>
              <div className="flex gap-1 flex-wrap">
                {EXPORT_SIZES.map(({ px, label }) => (
                  <button key={px} onClick={() => setExportPx(px)} className={`px-2 py-1 border border-neutral-950 font-bold ${exportPx === px ? 'bg-neutral-950 text-white' : 'bg-white hover:bg-neutral-100'}`}>{label}</button>
                ))}
              </div>
              <p className="text-neutral-500">가로 {exportPx.toLocaleString()}px. SVG는 크기와 상관없이 벡터예요.</p>
            </div>
          </div>
          )}
        </section>

        {/* 분류 + 도판 빠른 검색 */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1">
            {categories.map((cat) => (
              <button
                key={cat.id}
                onClick={() => setSelectedCategory(cat.id)}
                className={`px-3 py-1.5 text-sm font-black border transition-colors ${
                  selectedCategory === cat.id
                    ? 'bg-neutral-950 text-white border-neutral-950'
                    : 'bg-white text-neutral-700 border-neutral-300 hover:border-neutral-950'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="도판 검색 (예: 등고선, 일조, 용도, 놀리)..."
              className="px-3 py-1.5 text-xs font-bold bg-white border border-neutral-950 w-56 md:w-64 focus:outline-none"
            />
          </div>
        </div>

        {!isLoadingRealGis && loadIssues.length > 0 && (
          <div className="bg-rose-50 border border-rose-400 px-4 py-3 text-sm text-rose-900 flex flex-wrap items-center gap-x-3 gap-y-1" role="alert">
            <span className="font-bold">⚠ 자료 일부를 받지 못했어요</span>
            <span className="text-rose-800">
              {loadIssues.map((i) => `${i.layer} ${i.failed}/${i.total}구역`).join(' · ')} — 지도 서버가 바빠서 요청을 거절했어요. 이대로 받은 도판은 건물·필지가 빠져 있을 수 있어요.
            </span>
            <button onClick={() => setReloadTick((t) => t + 1)} className="ml-auto px-3 py-1 bg-rose-600 text-white font-bold hover:bg-rose-700">
              다시 불러오기
            </button>
          </div>
        )}

        {isLoadingRealGis && (
          <div className="bg-amber-50 border border-amber-400 px-4 py-3 text-sm text-amber-900 flex items-center gap-2" role="status">
            <span className="inline-block w-3 h-3 border-2 border-amber-600 border-t-transparent rounded-full animate-spin" />
            주변 건물·필지·지형 자료를 불러오는 중이에요. 보통 5~10초 걸리고, 끝나면 도판이 실제 자료로 다시 그려집니다.
          </div>
        )}

        {selectedCategory === 'PICKED' && selectedPlates.length === 0 && (
          <div className="bg-white border border-dashed border-neutral-400 p-8 text-center text-sm text-neutral-600">
            아직 담은 도판이 없어요. <button onClick={() => setSelectedCategory('ALL')} className="font-black underline">전체 보기</button>에서 도판을 눌러 담아 주세요.
          </div>
        )}

        {/* SECTION 03: ARCHITECTURAL DIAGRAM PLATES GRID (Viewport Lazy Canvas Rendered) */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredPlates.map((plate, idx) => (
            <PlateCardCanvas
              key={plate.id}
              plate={plate}
              eager={idx < 6}
              address={address}
              lat={lat}
              lng={lng}
              radiusMeters={radiusMeters}
              frameShape={frameShape}
              gisVersion={gisVersion}
              underlayImage={underlayImgEl}
              showUnderlayMap={showUnderlayOnPlates}
              plateStyle={plateStyle}
              aspect={aspect}
              selected={selectedIds.includes(plate.id)}
              recommended={RECOMMENDED_IDS.includes(plate.id)}
              onToggleSelect={toggleSelect}
              onOpenInVectorStudio={onOpenPureVectorPlateInStudio}
              onDownloadPlatePng={handleDownloadPlatePng}
              onDownloadPlateSvg={handleDownloadPlateSvg}
              onOpenLightbox={setLightboxPlate}
            />
          ))}
        </div>

        {/* High-Resolution Fullscreen Plate Lightbox Modal */}
        {lightboxPlate && (
          <div
            className="fixed inset-0 z-50 bg-neutral-950/85 flex items-center justify-center p-4 md:p-8"
            onClick={() => setLightboxPlate(null)}
          >
            <div
              className="bg-white border-2 border-neutral-950 max-w-6xl w-full max-h-[92vh] flex flex-col shadow-2xl overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 py-3 bg-neutral-950 text-white flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="font-mono text-xs px-2 py-0.5 bg-red-600 font-black">
                    PLATE {lightboxPlate.code}
                  </span>
                  <span className="font-black text-sm md:text-base">
                    {lightboxPlate.titleKo}
                  </span>
                  <span className="text-xs text-neutral-400 hidden sm:inline">
                    ({lightboxPlate.titleEn})
                  </span>
                </div>
                <div className="flex items-center gap-2 text-xs font-bold">
                  <label className="flex items-center gap-1.5 cursor-pointer px-2.5 py-1 bg-neutral-800 border border-neutral-700">
                    <input
                      type="checkbox"
                      checked={showUnderlayOnPlates}
                      onChange={(e) => setShowUnderlayOnPlates(e.target.checked)}
                      className="accent-emerald-500"
                    />
                    <span>항공영상 비교</span>
                  </label>
                  <button
                    onClick={() => toggleSelect(lightboxPlate)}
                    className={`px-3 py-1 font-black border ${
                      selectedIds.includes(lightboxPlate.id)
                        ? 'bg-red-600 border-red-500 text-white'
                        : 'bg-neutral-800 border-neutral-600 text-white'
                    }`}
                  >
                    {selectedIds.includes(lightboxPlate.id) ? '패널에 담김 ✓' : '+ 패널에 담기'}
                  </button>
                  <button
                    onClick={() => handleDownloadPlatePng(lightboxPlate)}
                    className="px-3 py-1 bg-white text-neutral-950 font-black"
                  >
                    PNG 받기
                  </button>
                  <button
                    onClick={() => handleDownloadPlateSvg(lightboxPlate)}
                    className="px-3 py-1 bg-emerald-400 text-neutral-950 font-black"
                  >
                    SVG 받기
                  </button>
                  <button
                    onClick={() => {
                      const target = lightboxPlate;
                      setLightboxPlate(null);
                      onOpenPureVectorPlateInStudio(target);
                    }}
                    className="px-3 py-1 bg-amber-400 text-neutral-950 font-black"
                  >
                    03 벡터 편집 →
                  </button>
                  <button
                    onClick={() => setLightboxPlate(null)}
                    className="px-2.5 py-1 bg-neutral-800 hover:bg-neutral-700 text-white"
                  >
                    닫기 ✕
                  </button>
                </div>
              </div>

              <div className="flex-1 bg-neutral-100 flex items-center justify-between p-3 md:p-5 overflow-auto gap-3">
                <button
                  onClick={() => {
                    const idx = filteredPlates.findIndex(
                      (p) => p.id === lightboxPlate.id
                    );
                    const prevIdx =
                      (idx - 1 + filteredPlates.length) % filteredPlates.length;
                    setLightboxPlate(filteredPlates[prevIdx]);
                  }}
                  className="px-3 py-6 bg-white hover:bg-neutral-950 hover:text-white border border-neutral-950 font-black text-sm shrink-0"
                  title="이전 도판 (←)"
                >
                  ←
                </button>
                <div className="flex-1 flex items-center justify-center min-w-0">
                  <canvas
                    ref={lightboxCanvasRef}
                    width={1600}
                    height={aspect === '1:1' ? 1600 : 1200}
                    className="max-h-[74vh] w-auto object-contain bg-white border border-neutral-950 shadow-lg"
                  />
                </div>
                <button
                  onClick={() => {
                    const idx = filteredPlates.findIndex(
                      (p) => p.id === lightboxPlate.id
                    );
                    const nextIdx = (idx + 1) % filteredPlates.length;
                    setLightboxPlate(filteredPlates[nextIdx]);
                  }}
                  className="px-3 py-6 bg-white hover:bg-neutral-950 hover:text-white border border-neutral-950 font-black text-sm shrink-0"
                  title="다음 도판 (→)"
                >
                  →
                </button>
              </div>
            </div>
          </div>
        )}

        {/* 통합 출처 표기 및 공공데이터 기준일 (중복 박스 단일화) */}
        <section className="bg-white border border-neutral-950 p-5 mb-12 space-y-3">
          <div className="flex flex-col md:flex-row md:items-center gap-3">
            <div className="flex-1">
              <h3 className="text-sm font-black text-neutral-950 mb-1">출처 표기 및 공공 공간정보 기준일</h3>
              <p className="text-xs text-neutral-600 leading-relaxed">{ATTRIBUTION_TEXT}</p>
            </div>
            <button onClick={handleCopyAttribution} className="shrink-0 px-4 py-2 border border-neutral-950 text-xs font-black hover:bg-neutral-950 hover:text-white transition-colors">
              {copied ? '복사됨 ✓' : '출처 문구 복사'}
            </button>
          </div>
          <details className="border-t border-neutral-200 pt-3">
            <summary className="text-xs font-black text-neutral-700 cursor-pointer hover:text-neutral-950">
              세부 공공데이터 12종 출처 및 기준일 펼쳐보기 (보고서 참고문헌용)
            </summary>
            <div className="overflow-x-auto mt-3">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-neutral-300 text-neutral-500">
                    <th className="py-2 pr-4 font-bold w-1/4">자료</th>
                    <th className="py-2 pr-4 font-bold w-1/2">출처</th>
                    <th className="py-2 font-bold w-1/4">기준</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-200">
                  {KOREA_OFFICIAL_DATA_SOURCES.map((row, idx) => (
                    <tr key={idx} className="hover:bg-neutral-50">
                      <td className="py-2 pr-4 font-bold text-neutral-900">{row.category}</td>
                      <td className="py-2 pr-4 text-neutral-700">{row.source}</td>
                      <td className="py-2 text-neutral-600">{row.standardDate}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </section>
      </div>
    </div>
  );
};
