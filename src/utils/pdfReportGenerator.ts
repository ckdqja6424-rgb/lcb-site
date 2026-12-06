import { GisPoint, RealSiteGisDataset } from './realGisFetcher';
import {
  KOREA_OFFICIAL_DATA_SOURCES,
  SectionCutBuilding,
  SolarInfringementSummary,
  extractDemContourLines,
} from './archimapEngine';
import {
  BuildingHubTitleRecord,
  RealLandTradeRecord,
} from './publicDataEnricher';
import {
  MASS_TYPOLOGY_META,
  MunicipalZoningRule,
  ParkingAndFeasibilityResult,
} from './koreanBuildingCodeEngine';

export interface EvaluatedAltSummary {
  id: string;
  title: string;
  typologyLabel: string;
  floors: number;
  heightMeters: number;
  footprintSqm: number;
  aboveGfaSqm: number;
  bcrPercent: number;
  farPercent: number;
  isCodeOk: boolean;
  parkingSpaces: number;
  basementFloors: number;
  infringedCount: number;
  totalCostEok: number;
  roiPercent: number;
  maxLossMinutes?: number;
  parts?: import('./koreanBuildingCodeEngine').MassVolumePart[];
}

export interface PdfBookletPayload {
  address: string;
  lat: number;
  lng: number;
  radiusMeters: number;
  gis: RealSiteGisDataset;
  activeTargetSite: {
    polygon: GisPoint[];
    offset: GisPoint;
    areaSqm: number;
    jibunLabel: string;
    parcelCount: number;
  };
  zoningRule: MunicipalZoningRule;
  parkingFeasibility: ParkingAndFeasibilityResult;
  solarImpact: SolarInfringementSummary;
  sectionProfile: {
    lengthMeters: number;
    minElevM: number;
    maxElevM: number;
    elevDiffM: number;
    terrainPoints: { distM: number; elevM: number }[];
    cutBuildings: SectionCutBuilding[];
    targetSiteRangeM: [number, number];
  };
  siteStats: {
    totalBldgs: number;
    useCounts: Record<string, number>;
    floorBins: Record<string, number>;
    yearBins: Record<string, number>;
    avgFloors: string | number;
    maxFloors: number;
    sumHouseholds: number;
    avgPrice: number;
  };
  evaluatedAlts: EvaluatedAltSummary[];
  activeAltTitle: string;
  viewportSnapshotDataUrl?: string;
  ledgerRecords?: BuildingHubTitleRecord[];
  tradeRecords?: RealLandTradeRecord[];
}

const PAGE_W = 2100; // High-DPI A3 Landscape (420mm x 297mm -> ~127 DPI crisp text & vectors)
const PAGE_H = 1485;

function createPageCanvas(
  pageNum: number,
  totalPages: number,
  sectionCode: string,
  sectionTitle: string,
  address: string
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = PAGE_W;
  canvas.height = PAGE_H;
  const ctx = canvas.getContext('2d')!;

  // Crisp Warm Architectural Sheet Background
  ctx.fillStyle = '#f8f8f6';
  ctx.fillRect(0, 0, PAGE_W, PAGE_H);

  // Outer Frame
  ctx.strokeStyle = '#09090b';
  ctx.lineWidth = 4;
  ctx.strokeRect(36, 36, PAGE_W - 72, PAGE_H - 72);
  ctx.lineWidth = 1;
  ctx.strokeRect(46, 46, PAGE_W - 92, PAGE_H - 92);

  // Top Header Strip
  ctx.fillStyle = '#09090b';
  ctx.fillRect(46, 46, PAGE_W - 92, 82);

  ctx.fillStyle = '#ef4444';
  ctx.fillRect(46, 46, 14, 82);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 26px "Pretendard", "Malgun Gothic", sans-serif';
  ctx.fillText(`${sectionCode} // ${sectionTitle}`, 82, 97);

  ctx.fillStyle = '#a1a1aa';
  ctx.font = 'bold 16px monospace';
  ctx.textAlign = 'right';
  ctx.fillText(
    `LCB SITE ARCHITECTURAL REPORT  |  ${address.slice(0, 36)}`,
    PAGE_W - 74,
    95
  );
  ctx.textAlign = 'left';

  // Bottom Title Block Footer
  ctx.fillStyle = '#f1f0ec';
  ctx.fillRect(46, PAGE_H - 96, PAGE_W - 92, 50);
  ctx.strokeStyle = '#09090b';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(46, PAGE_H - 96);
  ctx.lineTo(PAGE_W - 46, PAGE_H - 96);
  ctx.stroke();

  ctx.fillStyle = '#3f3f46';
  ctx.font = 'bold 14px "Pretendard", "Malgun Gothic", sans-serif';
  ctx.fillText(
    `대한민국 국토교통부 · 국토지리정보원 · VWorld · OpenStreetMap · 지자체 도시계획조례 기반 자동 산출 도서`,
    72,
    PAGE_H - 65
  );

  ctx.textAlign = 'right';
  ctx.fillStyle = '#09090b';
  ctx.font = 'bold 16px monospace';
  ctx.fillText(
    `SHEET ${String(pageNum).padStart(2, '0')} / ${String(totalPages).padStart(2, '0')}`,
    PAGE_W - 72,
    PAGE_H - 65
  );
  ctx.textAlign = 'left';

  return { canvas, ctx };
}

function drawSiteMapPanel(
  ctx: CanvasRenderingContext2D,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
  gis: RealSiteGisDataset,
  targetPoly: GisPoint[],
  targetOff: GisPoint,
  mode: 'zoning' | 'roads' | 'buildings' | 'topo' | 'solar'
) {
  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(boxX, boxY, boxW, boxH);
  ctx.strokeStyle = '#09090b';
  ctx.lineWidth = 2;
  ctx.strokeRect(boxX, boxY, boxW, boxH);

  ctx.beginPath();
  ctx.rect(boxX + 2, boxY + 2, boxW - 4, boxH - 4);
  ctx.clip();

  const cx = boxX + boxW / 2;
  const cy = boxY + boxH / 2;
  const scale = Math.min(boxW, boxH) / 690;

  const tx = (x: number) => cx + x * scale;
  const ty = (y: number) => cy + y * scale;

  // Subtle architectural grid
  ctx.strokeStyle = 'rgba(0,0,0,0.04)';
  ctx.lineWidth = 1;
  for (let gx = boxX; gx < boxX + boxW; gx += 48) {
    ctx.beginPath();
    ctx.moveTo(gx, boxY);
    ctx.lineTo(gx, boxY + boxH);
    ctx.stroke();
  }
  for (let gy = boxY; gy < boxY + boxH; gy += 48) {
    ctx.beginPath();
    ctx.moveTo(boxX, gy);
    ctx.lineTo(boxX + boxW, gy);
    ctx.stroke();
  }

  // Greens & Water
  gis.greens.forEach((g) => {
    if (!g.points || g.points.length < 3) return;
    ctx.beginPath();
    g.points.forEach((p, idx) => {
      const px = tx(g.x + p.x);
      const py = ty(g.y + p.y);
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.fillStyle =
      g.kind === 'water'
        ? 'rgba(125,211,252,0.45)'
        : 'rgba(187,247,208,0.45)';
    ctx.fill();
  });

  // Mode-specific base layers
  if (mode === 'zoning') {
    gis.zoningPolygons.forEach((z) => {
      if (!z.points || z.points.length < 3) return;
      ctx.beginPath();
      z.points.forEach((p, idx) => {
        if (idx === 0) ctx.moveTo(tx(z.x + p.x), ty(z.y + p.y));
        else ctx.lineTo(tx(z.x + p.x), ty(z.y + p.y));
      });
      ctx.closePath();
      ctx.fillStyle =
        z.category === 'commercial'
          ? 'rgba(251,113,133,0.28)'
          : z.category === 'green'
          ? 'rgba(74,222,128,0.28)'
          : z.category === 'industrial'
          ? 'rgba(192,132,252,0.28)'
          : 'rgba(253,224,71,0.34)';
      ctx.fill();
    });
    gis.parcels.forEach((p) => {
      if (!p.points || p.points.length < 3) return;
      ctx.beginPath();
      p.points.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(tx(p.x + pt.x), ty(p.y + pt.y));
        else ctx.lineTo(tx(p.x + pt.x), ty(p.y + pt.y));
      });
      ctx.closePath();
      ctx.strokeStyle = 'rgba(82,82,91,0.45)';
      ctx.lineWidth = 1;
      ctx.stroke();
    });
  }

  if (mode === 'topo') {
    gis.elevation.cells.forEach((c) => {
      const sl = c.slopeDeg || 0;
      if (sl < 2) return;
      const cellW = (660 / gis.elevation.cols) * scale;
      const cellH = (660 / gis.elevation.rows) * scale;
      const px = tx(-330 + c.gx * (660 / gis.elevation.cols));
      const py = ty(-330 + c.gy * (660 / gis.elevation.rows));
      ctx.fillStyle =
        sl >= 15
          ? 'rgba(220,38,38,0.32)'
          : sl >= 8
          ? 'rgba(245,158,11,0.26)'
          : 'rgba(16,185,129,0.18)';
      ctx.fillRect(px, py, cellW + 0.5, cellH + 0.5);
    });
    const contours = extractDemContourLines(gis.elevation);
    contours.forEach((cl) => {
      ctx.beginPath();
      cl.segments.forEach(([a, b]) => {
        ctx.moveTo(tx(a.x), ty(a.y));
        ctx.lineTo(tx(b.x), ty(b.y));
      });
      ctx.strokeStyle = cl.isMajor ? '#44403c' : '#a8a29e';
      ctx.lineWidth = cl.isMajor ? 2 : 1;
      ctx.stroke();
    });
  }

  // Roads
  gis.roadPolygons.forEach((rp) => {
    if (!rp.points || rp.points.length < 3) return;
    ctx.beginPath();
    rp.points.forEach((p, idx) => {
      if (idx === 0) ctx.moveTo(tx(rp.x + p.x), ty(rp.y + p.y));
      else ctx.lineTo(tx(rp.x + p.x), ty(rp.y + p.y));
    });
    ctx.closePath();
    ctx.fillStyle = mode === 'roads' ? '#fca5a5' : '#e4e4e7';
    ctx.fill();
    if (mode === 'roads') {
      ctx.strokeStyle = '#dc2626';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
  });

  gis.roads.forEach((r) => {
    if (!r.points || r.points.length < 2) return;
    ctx.beginPath();
    r.points.forEach((p, idx) => {
      if (idx === 0) ctx.moveTo(tx(p.x), ty(p.y));
      else ctx.lineTo(tx(p.x), ty(p.y));
    });
    ctx.strokeStyle =
      mode === 'roads'
        ? r.tier === 'arterial'
          ? '#b91c1c'
          : '#3f3f46'
        : '#d4d4d8';
    ctx.lineWidth =
      r.tier === 'arterial' ? 4.5 : r.tier === 'collector' ? 2.8 : 1.5;
    ctx.stroke();
  });

  // Winter shadows on solar mode
  if (mode === 'solar') {
    gis.buildings.forEach((b) => {
      const h = Math.max(3.3, b.heightMeters || b.floors * 3.3);
      const pts =
        b.points && b.points.length >= 3
          ? b.points
          : [
              { x: -b.w / 2, y: -b.h / 2 },
              { x: b.w / 2, y: -b.h / 2 },
              { x: b.w / 2, y: b.h / 2 },
              { x: -b.w / 2, y: b.h / 2 },
            ];
      // 10:30 AM winter shadow toward NW/NE
      const shX = -h * 0.9 * (gis.pxPerMeter || 1.8);
      const shY = -h * 1.45 * (gis.pxPerMeter || 1.8);
      ctx.beginPath();
      pts.forEach((pt, idx) => {
        const px = tx(b.x + pt.x + shX);
        const py = ty(b.y + pt.y + shY);
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.closePath();
      ctx.fillStyle = 'rgba(15,23,42,0.24)';
      ctx.fill();
    });
  }

  // Buildings
  gis.buildings.forEach((b) => {
    const pts =
      b.points && b.points.length >= 3
        ? b.points
        : [
            { x: -b.w / 2, y: -b.h / 2 },
            { x: b.w / 2, y: -b.h / 2 },
            { x: b.w / 2, y: b.h / 2 },
            { x: -b.w / 2, y: b.h / 2 },
          ];
    ctx.beginPath();
    pts.forEach((pt, idx) => {
      if (idx === 0) ctx.moveTo(tx(b.x + pt.x), ty(b.y + pt.y));
      else ctx.lineTo(tx(b.x + pt.x), ty(b.y + pt.y));
    });
    ctx.closePath();
    if (mode === 'buildings') {
      ctx.fillStyle =
        b.useCategory === 'commercial'
          ? '#f87171'
          : b.useCategory === 'office'
          ? '#a855f7'
          : b.useCategory === 'public'
          ? '#38bdf8'
          : b.useCategory === 'residential'
          ? '#fde047'
          : '#d4d4d8';
    } else {
      ctx.fillStyle = '#e4e4e7';
    }
    ctx.fill();
    ctx.strokeStyle = '#27272a';
    ctx.lineWidth = 1;
    ctx.stroke();
  });

  // Transit rings & stops on roads mode
  if (mode === 'roads') {
    [100, 250].forEach((rm) => {
      ctx.beginPath();
      ctx.arc(cx, cy, rm * (gis.pxPerMeter || 1.8) * scale, 0, Math.PI * 2);
      ctx.setLineDash([8, 6]);
      ctx.strokeStyle = '#dc2626';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.setLineDash([]);
    });
    gis.transits.forEach((st) => {
      ctx.beginPath();
      ctx.arc(tx(st.x), ty(st.y), st.kind === 'subway' ? 9 : 6, 0, Math.PI * 2);
      ctx.fillStyle = st.kind === 'subway' ? '#2563eb' : '#16a34a';
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.stroke();
    });
  }

  // Target Site Highlight
  if (targetPoly.length >= 3) {
    ctx.beginPath();
    targetPoly.forEach((pt, idx) => {
      const px = tx(targetOff.x + pt.x);
      const py = ty(targetOff.y + pt.y);
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.fillStyle = 'rgba(220,38,38,0.32)';
    ctx.fill();
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = 3.5;
    ctx.setLineDash([8, 5]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Analysis Circle Ring + North Compass
  ctx.beginPath();
  ctx.arc(cx, cy, 315 * scale, 0, Math.PI * 2);
  ctx.strokeStyle = '#09090b';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  // North Arrow Badge
  const nx = boxX + boxW - 56;
  const ny = boxY + 56;
  ctx.beginPath();
  ctx.arc(nx, ny, 28, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.strokeStyle = '#09090b';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = '#09090b';
  ctx.beginPath();
  ctx.moveTo(nx, ny - 18);
  ctx.lineTo(nx - 8, ny + 10);
  ctx.lineTo(nx, ny + 4);
  ctx.lineTo(nx + 8, ny + 10);
  ctx.closePath();
  ctx.fill();
  ctx.font = 'bold 12px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('N', nx, ny - 20);
  ctx.textAlign = 'left';

  ctx.restore();
}

function drawCardHeader(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  title: string
) {
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = '#09090b';
  ctx.lineWidth = 2;
  ctx.strokeRect(x, y, w, h);
  ctx.fillStyle = '#09090b';
  ctx.fillRect(x, y, w, 40);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 17px "Pretendard", "Malgun Gothic", sans-serif';
  ctx.fillText(title, x + 18, y + 27);
}

/**
 * 8페이지 A3 가로형 대지분석·법규·일조·사업수지 종합 보고서(.PDF) 생성기
 */
export async function generateMultiPageSiteAnalysisPdf(
  payload: PdfBookletPayload
): Promise<void> {
  const jspdfMod: any = await import('jspdf');
  const JsPDFCtor = jspdfMod.jsPDF || jspdfMod.default;
  const pdf = new JsPDFCtor({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a3',
    compress: true,
  });

  const TOTAL_PAGES = 8;
  const {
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
    activeAltTitle,
    viewportSnapshotDataUrl,
    ledgerRecords = [],
    tradeRecords = [],
  } = payload;

  // Load viewport snapshot image if available
  let snapImg: HTMLImageElement | null = null;
  if (viewportSnapshotDataUrl) {
    snapImg = await new Promise<HTMLImageElement | null>((resolve) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = () => resolve(null);
      im.src = viewportSnapshotDataUrl;
    });
  }

  const appendCanvasPage = (canvas: HTMLCanvasElement, isFirst: boolean) => {
    if (!isFirst) pdf.addPage('a3', 'landscape');
    const jpegUrl = canvas.toDataURL('image/jpeg', 0.92);
    pdf.addImage(jpegUrl, 'JPEG', 0, 0, 420, 297, undefined, 'FAST');
  };

  // =========================================================================
  // PAGE 01: COVER & EXECUTIVE SITE SUMMARY
  // =========================================================================
  {
    const { canvas, ctx } = createPageCanvas(
      1,
      TOTAL_PAGES,
      '00',
      'ARCHITECTURAL SITE ANALYSIS & FEASIBILITY REPORT (표지 · 대지 총괄 개요)',
      address
    );

    // Left Hero Viewport Image or Vector Map
    if (snapImg) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(74, 156, 980, 1195);
      ctx.drawImage(snapImg, 76, 158, 976, 1191);
      ctx.strokeStyle = '#09090b';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(74, 156, 980, 1195);
    } else {
      drawSiteMapPanel(
        ctx,
        74,
        156,
        980,
        1195,
        gis,
        activeTargetSite.polygon,
        activeTargetSite.offset,
        'buildings'
      );
    }

    // Right Executive Summary Block
    const rx = 1084;
    const rw = 942;
    drawCardHeader(
      ctx,
      rx,
      156,
      rw,
      540,
      'PROJECT & STATUTORY SUMMARY · 대상지 및 도시계획조례 핵심 지표'
    );

    const kpis: [string, string][] = [
      ['대상지 법정 주소', address],
      [
        '계획 필지 / 대지면적',
        `${activeTargetSite.jibunLabel} (${activeTargetSite.parcelCount}필지 합산 · ${activeTargetSite.areaSqm.toLocaleString()} ㎡ / ${(
          activeTargetSite.areaSqm / 3.3058
        ).toFixed(1)} 평)`,
      ],
      [
        'WGS84 중심 좌표 / 분석 반경',
        `위도 ${lat.toFixed(5)}°N, 경도 ${lng.toFixed(5)}°E  |  분석 반경 R=${radiusMeters}m`,
      ],
      [
        '주용도지역 / 관할 조례',
        `${gis.targetZoningName || '미상'}  (${zoningRule.ordinanceRef})`,
      ],
      [
        '조례 건폐율 / 용적률 상한',
        `조례 건폐율 ${zoningRule.ordinanceMaxBcr ?? '—'}% (국토법 ${
          zoningRule.nationalMaxBcr ?? '—'
        }%)  |  조례 용적률 ${zoningRule.ordinanceMaxFar ?? '—'}% (국토법 ${
          zoningRule.nationalMaxFar ?? '—'
        }%)`,
      ],
      [
        '평균 개별공시지가 (2026)',
        siteStats.avgPrice > 0
          ? `${siteStats.avgPrice.toLocaleString()} 원/㎡ (평당 약 ${Math.round(
              (siteStats.avgPrice * 3.3058) / 10000
            ).toLocaleString()}만원)`
          : '개별공시지가 자료 없음',
      ],
      [
        '반경 내 도시 컨텍스트',
        `주변 건축물 ${siteStats.totalBldgs}동 · 지적 ${gis.parcels.length}필지 · 대중교통 ${gis.transits.length}개소`,
      ],
      [
        '지형 표고차 / 평균 경사도',
        `해발 ${gis.elevation.minElevM}m ~ ${gis.elevation.maxElevM}m (고저차 ${gis.elevation.elevDiffM}m · 평균 ${gis.elevation.avgSlopeDeg}°)`,
      ],
    ];

    kpis.forEach(([label, val], idx) => {
      const y = 228 + idx * 58;
      ctx.fillStyle = '#71717a';
      ctx.font = 'bold 14px "Pretendard", "Malgun Gothic", sans-serif';
      ctx.fillText(label, rx + 24, y);
      ctx.fillStyle = '#09090b';
      ctx.font = 'bold 17px "Pretendard", "Malgun Gothic", sans-serif';
      ctx.fillText(val.slice(0, 62), rx + 240, y);
      ctx.strokeStyle = '#e4e4e7';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(rx + 20, y + 16);
      ctx.lineTo(rx + rw - 20, y + 16);
      ctx.stroke();
    });

    // Contents Index Box
    drawCardHeader(
      ctx,
      rx,
      726,
      rw,
      625,
      'REPORT TABLE OF CONTENTS · 보고서 목차 (총 8매 A3 도판 구성)'
    );
    const toc = [
      ['SHEET 01', '표지 · 대상지 개요 및 지자체 도시계획조례 핵심 요약'],
      ['SHEET 02', '연속지적도 · 법정 용도지역 · 개별공시지가 및 실거래가 분석'],
      ['SHEET 03', '실폭도로 위계 · 접도조건 · 대중교통(지하철·버스) 도보권 분석'],
      ['SHEET 04', '주변 건축물 용도 · 층수 · 노후도(준공연도) 정량 통계'],
      ['SHEET 05', '국토지리정보원 수치지형도 표고 · 경사도 및 A-A\' 종횡단면도'],
      ['SHEET 06', '계절별 태양궤적 및 동지(12/22) 일조권 수인한도 전·후 시뮬레이션'],
      ['SHEET 07', '신축 매스 3대 대안(Alt A·B·C) · 법정 주차대수 · 개략 사업수지 검토'],
      ['SHEET 08', '대한민국 공공·공간정보 공식 자료 출처 및 기준일 명세서'],
    ];
    toc.forEach(([sh, desc], idx) => {
      const y = 808 + idx * 66;
      ctx.fillStyle = '#dc2626';
      ctx.font = 'bold 16px monospace';
      ctx.fillText(sh, rx + 28, y);
      ctx.fillStyle = '#18181b';
      ctx.font = 'bold 18px "Pretendard", "Malgun Gothic", sans-serif';
      ctx.fillText(desc, rx + 148, y);
    });

    appendCanvasPage(canvas, true);
  }

  // =========================================================================
  // PAGE 02: CADASTRAL, ZONING & LAND VALUE / REAL TRANSACTIONS
  // =========================================================================
  {
    const { canvas, ctx } = createPageCanvas(
      2,
      TOTAL_PAGES,
      '01',
      'CADASTRAL, ZONING & LAND VALUE (지적 · 법정 용도지역 · 지가 및 실거래 분석)',
      address
    );
    drawSiteMapPanel(
      ctx,
      74,
      156,
      1020,
      1195,
      gis,
      activeTargetSite.polygon,
      activeTargetSite.offset,
      'zoning'
    );

    const rx = 1124;
    const rw = 902;
    drawCardHeader(
      ctx,
      rx,
      156,
      rw,
      480,
      'MUNICIPAL ZONING ORDINANCE · 국토계획법 vs 지자체 도시계획조례 비교'
    );

    const zRows = [
      ['관할 지자체 / 조례 근거', `${zoningRule.municipalityName} (${zoningRule.ordinanceRef})`],
      ['대상지 법정 용도지역', gis.targetZoningName || '미상'],
      [
        '법정 건폐율 비교',
        `지자체 조례 ${zoningRule.ordinanceMaxBcr ?? '—'}%   (국토계획법 시행령 상한 ${
          zoningRule.nationalMaxBcr ?? '—'
        }%)`,
      ],
      [
        '법정 용적률 비교',
        `지자체 조례 ${zoningRule.ordinanceMaxFar ?? '—'}%   (국토계획법 시행령 상한 ${
          zoningRule.nationalMaxFar ?? '—'
        }%)`,
      ],
      [
        '정북방향 일조권 사선제한',
        zoningRule.isResidentialZone
          ? '적용 대상 (전용·일반주거지역: 높이 10m 이하 1.5m, 10m 초과 높이의 1/2 이격)'
          : '비주거 용도지역 (정북 일조사선 미적용 · 대지안의 공지 조례 확인)',
      ],
      [
        '반경 내 수집 필지 수',
        `총 ${gis.parcels.length}필지 · 평균 필지면적 ${Math.round(
          gis.parcels.reduce((s, p) => s + p.areaSqm, 0) /
            Math.max(1, gis.parcels.length)
        ).toLocaleString()} ㎡`,
      ],
    ];
    zRows.forEach(([k, v], i) => {
      const y = 232 + i * 64;
      ctx.fillStyle = '#71717a';
      ctx.font = 'bold 14px "Pretendard", "Malgun Gothic", sans-serif';
      ctx.fillText(k, rx + 24, y);
      ctx.fillStyle = '#09090b';
      ctx.font = 'bold 16px "Pretendard", "Malgun Gothic", sans-serif';
      ctx.fillText(v.slice(0, 56), rx + 235, y);
    });

    drawCardHeader(
      ctx,
      rx,
      664,
      rw,
      687,
      'LAND PRICE & MOLIT REAL TRANSACTIONS · 공시지가 및 최근 토지 실거래 내역'
    );

    if (tradeRecords.length > 0) {
      ctx.fillStyle = '#52525b';
      ctx.font = 'bold 14px "Pretendard", "Malgun Gothic", sans-serif';
      ctx.fillText(
        `시·군·구 최근 토지 매매 실거래 (${tradeRecords.length}건 조회됨 · 국토교통부 실거래가 공개시스템)`,
        rx + 24,
        732
      );
      tradeRecords.slice(0, 9).forEach((tr, idx) => {
        const y = 776 + idx * 58;
        ctx.fillStyle = '#18181b';
        ctx.font = 'bold 15px monospace';
        ctx.fillText(
          `${tr.dealDate} | ${tr.dong} ${tr.jibun} [${tr.jimok}] | ${tr.dealAreaSqm}㎡`,
          rx + 24,
          y
        );
        ctx.fillStyle = '#dc2626';
        ctx.textAlign = 'right';
        ctx.fillText(
          `${(tr.dealAmountManwon / 10000).toFixed(2)}억원 (평당 ${tr.pricePerPyeongManwon.toLocaleString()}만)`,
          rx + rw - 24,
          y
        );
        ctx.textAlign = 'left';
      });
    } else {
      ctx.fillStyle = '#3f3f46';
      ctx.font = 'bold 16px "Pretendard", "Malgun Gothic", sans-serif';
      ctx.fillText(
        `반경 내 개별공시지가 평균: ${
          siteStats.avgPrice > 0
            ? `${siteStats.avgPrice.toLocaleString()} 원/㎡`
            : '자료 없음'
        }`,
        rx + 24,
        742
      );
      gis.parcels.slice(0, 9).forEach((p, idx) => {
        const y = 800 + idx * 56;
        ctx.fillStyle = '#18181b';
        ctx.font = '15px "Pretendard", "Malgun Gothic", sans-serif';
        ctx.fillText(
          `${p.jibun} (지목: ${p.jimok}) · 면적 ${p.areaSqm.toLocaleString()}㎡ · ${
            p.zoningName || gis.targetZoningName || '용도지역 미상'
          }`,
          rx + 24,
          y
        );
        ctx.fillStyle = '#b45309';
        ctx.textAlign = 'right';
        ctx.font = 'bold 15px monospace';
        ctx.fillText(
          p.officialPricePerSqm && p.officialPricePerSqm > 0
            ? `${p.officialPricePerSqm.toLocaleString()} 원/㎡`
            : '공시지가 미등록',
          rx + rw - 24,
          y
        );
        ctx.textAlign = 'left';
      });
    }

    appendCanvasPage(canvas, false);
  }

  // =========================================================================
  // PAGE 03: ROAD HIERARCHY & TRANSIT ACCESSIBILITY
  // =========================================================================
  {
    const { canvas, ctx } = createPageCanvas(
      3,
      TOTAL_PAGES,
      '02',
      'ROAD NETWORK & PUBLIC TRANSIT (실폭도로 위계 · 접도 · 대중교통 접근성)',
      address
    );
    drawSiteMapPanel(
      ctx,
      74,
      156,
      1020,
      1195,
      gis,
      activeTargetSite.polygon,
      activeTargetSite.offset,
      'roads'
    );

    const rx = 1124;
    const rw = 902;
    drawCardHeader(
      ctx,
      rx,
      156,
      rw,
      510,
      'ROAD HIERARCHY SUMMARY · 도로 위계 및 실폭도로 현황'
    );

    const arterialCnt = gis.roads.filter((r) => r.tier === 'arterial').length;
    const collectorCnt = gis.roads.filter((r) => r.tier === 'collector').length;
    const localCnt = gis.roads.filter((r) => r.tier === 'local' || r.tier === 'alley').length;

    const rStats: [string, string][] = [
      ['국토지리정보원 실폭도로 면형', `${gis.roadPolygons.length}개 도로면 폴리곤 수집`],
      ['간선도로 (대로·광로 20m↑)', `${arterialCnt}개 구간`],
      ['집산도로 (중로 12~20m)', `${collectorCnt}개 구간`],
      ['국지도로·이면도로 (소로·세로)', `${localCnt}개 구간`],
      [
        '건축법 제44조 접도 의무 검토',
        '보행 및 자동차 통행이 가능한 너비 4m 이상 도로에 2m 이상 접도 필수 (연면적 2,000㎡↑ 시 6m 도로 4m 접도)',
      ],
    ];
    rStats.forEach(([k, v], idx) => {
      const y = 236 + idx * 78;
      ctx.fillStyle = '#71717a';
      ctx.font = 'bold 14px "Pretendard", "Malgun Gothic", sans-serif';
      ctx.fillText(k, rx + 24, y);
      ctx.fillStyle = '#09090b';
      ctx.font = 'bold 16px "Pretendard", "Malgun Gothic", sans-serif';
      ctx.fillText(v.slice(0, 56), rx + 24, y + 28);
    });

    drawCardHeader(
      ctx,
      rx,
      696,
      rw,
      655,
      `PUBLIC TRANSIT & AMENITIES · 반경 내 대중교통 (${gis.transits.length}개소) 및 주요 시설`
    );

    const subways = gis.transits.filter((s) => s.kind === 'subway');
    const buses = gis.transits.filter((s) => s.kind !== 'subway');
    ctx.fillStyle = '#18181b';
    ctx.font = 'bold 17px "Pretendard", "Malgun Gothic", sans-serif';
    ctx.fillText(
      `도시철도·지하철역: ${subways.length}개소   |   시내·마을버스 정류장: ${buses.length}개소   |   생활편의 POI: ${gis.poiNodes.length}개소`,
      rx + 24,
      768
    );

    gis.transits.slice(0, 9).forEach((st, idx) => {
      const distM = Math.round(
        Math.hypot(st.x, st.y) / Math.max(0.8, gis.pxPerMeter || 1.8)
      );
      const walkMin = Math.max(1, Math.round(distM / 67));
      const y = 824 + idx * 54;
      ctx.fillStyle = st.kind === 'subway' ? '#2563eb' : '#15803d';
      ctx.font = 'bold 15px "Pretendard", "Malgun Gothic", sans-serif';
      ctx.fillText(
        `[${st.kind === 'subway' ? '지하철' : '버스'}] ${st.name}`,
        rx + 24,
        y
      );
      ctx.fillStyle = '#3f3f46';
      ctx.textAlign = 'right';
      ctx.font = 'bold 15px monospace';
      ctx.fillText(`직선 ${distM}m (도보 약 ${walkMin}분)`, rx + rw - 24, y);
      ctx.textAlign = 'left';
    });

    appendCanvasPage(canvas, false);
  }

  // =========================================================================
  // PAGE 04: URBAN CONTEXT & BUILDING STATISTICS
  // =========================================================================
  {
    const { canvas, ctx } = createPageCanvas(
      4,
      TOTAL_PAGES,
      '03',
      'URBAN FABRIC & BUILDING CONTEXT (주변 건축물 용도 · 층수 · 노후도 현황)',
      address
    );
    drawSiteMapPanel(
      ctx,
      74,
      156,
      1020,
      1195,
      gis,
      activeTargetSite.polygon,
      activeTargetSite.offset,
      'buildings'
    );

    const rx = 1124;
    const rw = 902;
    drawCardHeader(
      ctx,
      rx,
      156,
      rw,
      380,
      `BUILDING USE DISTRIBUTION · 용도별 건축물 분포 (총 ${siteStats.totalBldgs}동)`
    );

    Object.entries(siteStats.useCounts).forEach(([label, cnt], idx) => {
      const pct = Math.round((cnt / Math.max(1, siteStats.totalBldgs)) * 100);
      const y = 228 + idx * 60;
      ctx.fillStyle = '#18181b';
      ctx.font = 'bold 15px "Pretendard", "Malgun Gothic", sans-serif';
      ctx.fillText(`${label}: ${cnt}동 (${pct}%)`, rx + 24, y);
      ctx.fillStyle = '#e4e4e7';
      ctx.fillRect(rx + 260, y - 14, 590, 20);
      ctx.fillStyle = '#dc2626';
      ctx.fillRect(rx + 260, y - 14, (590 * pct) / 100, 20);
    });

    drawCardHeader(
      ctx,
      rx,
      564,
      rw,
      360,
      `FLOOR & HEIGHT PROFILE · 층수 분포 (평균 ${siteStats.avgFloors}F / 최고 ${siteStats.maxFloors}F)`
    );
    Object.entries(siteStats.floorBins).forEach(([label, cnt], idx) => {
      const pct = Math.round((cnt / Math.max(1, siteStats.totalBldgs)) * 100);
      const y = 640 + idx * 64;
      ctx.fillStyle = '#18181b';
      ctx.font = 'bold 15px "Pretendard", "Malgun Gothic", sans-serif';
      ctx.fillText(`${label}: ${cnt}동 (${pct}%)`, rx + 24, y);
      ctx.fillStyle = '#e4e4e7';
      ctx.fillRect(rx + 260, y - 14, 590, 20);
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(rx + 260, y - 14, (590 * pct) / 100, 20);
    });

    drawCardHeader(
      ctx,
      rx,
      952,
      rw,
      399,
      ledgerRecords.length > 0
        ? `MOLIT BUILDING HUB LEDGER · 대상지 건축HUB 건축물대장 표제부 (${ledgerRecords.length}건)`
        : 'BUILDING AGE DISTRIBUTION · 사용승인연도(노후도) 분포'
    );

    if (ledgerRecords.length > 0) {
      ledgerRecords.slice(0, 5).forEach((lr, idx) => {
        const y = 1024 + idx * 62;
        ctx.fillStyle = '#18181b';
        ctx.font = 'bold 15px "Pretendard", "Malgun Gothic", sans-serif';
        ctx.fillText(
          `${lr.bldNm || '표제부 건물'} (${lr.mainPurpsCdNm}) · 지상${lr.grndFlrCnt}F/지하${lr.ugrndFlrCnt}F · ${lr.strctCdNm}`,
          rx + 24,
          y
        );
        ctx.fillStyle = '#52525b';
        ctx.font = '14px monospace';
        ctx.fillText(
          `연면적 ${lr.totArea.toLocaleString()}㎡ | 건폐율 ${lr.bcRat}% | 용적률 ${lr.vlRat}% | 주차 ${lr.totPkngCnt}대 | 승인 ${lr.useAprDay || '미상'}`,
          rx + 24,
          y + 22
        );
      });
    } else {
      Object.entries(siteStats.yearBins).forEach(([label, cnt], idx) => {
        const pct = Math.round((cnt / Math.max(1, siteStats.totalBldgs)) * 100);
        const y = 1024 + idx * 60;
        ctx.fillStyle = '#18181b';
        ctx.font = 'bold 15px "Pretendard", "Malgun Gothic", sans-serif';
        ctx.fillText(`${label}: ${cnt}동 (${pct}%)`, rx + 24, y);
        ctx.fillStyle = '#e4e4e7';
        ctx.fillRect(rx + 260, y - 14, 590, 20);
        ctx.fillStyle = '#0284c7';
        ctx.fillRect(rx + 260, y - 14, (590 * pct) / 100, 20);
      });
    }

    appendCanvasPage(canvas, false);
  }

  // =========================================================================
  // PAGE 05: TOPOGRAPHY, SLOPE & SITE CROSS-SECTION A-A'
  // =========================================================================
  {
    const { canvas, ctx } = createPageCanvas(
      5,
      TOTAL_PAGES,
      '04',
      "TOPOGRAPHY, SLOPE & SECTION A-A' (수치지형도 표고 · 경사도 · 대지 단면도)",
      address
    );
    drawSiteMapPanel(
      ctx,
      74,
      156,
      1020,
      1195,
      gis,
      activeTargetSite.polygon,
      activeTargetSite.offset,
      'topo'
    );

    const rx = 1124;
    const rw = 902;
    drawCardHeader(
      ctx,
      rx,
      156,
      rw,
      680,
      `CROSS-SECTION PROFILE A-A' · 대지 및 주변 건축물 지형 단면도 (고저차 ${sectionProfile.elevDiffM}m)`
    );

    // Draw crisp vector section inside card
    const sx0 = rx + 40;
    const syBase = 720;
    const sw = rw - 80;
    const lenM = Math.max(10, sectionProfile.lengthMeters);

    ctx.strokeStyle = '#d4d4d8';
    ctx.lineWidth = 1;
    for (let hLine = 0; hLine <= 4; hLine++) {
      const ly = syBase - hLine * 105;
      ctx.beginPath();
      ctx.moveTo(sx0, ly);
      ctx.lineTo(sx0 + sw, ly);
      ctx.stroke();
    }

    // Cut Buildings
    sectionProfile.cutBuildings.forEach((cb) => {
      const bx0 = sx0 + (cb.startDistM / lenM) * sw;
      const bx1 = sx0 + (cb.endDistM / lenM) * sw;
      const bw = Math.max(8, bx1 - bx0);
      const relE = cb.baseElevM - sectionProfile.minElevM;
      const by = syBase - relE * 5.5;
      const bh = Math.min(340, cb.heightMeters * 5.5);
      ctx.fillStyle = '#475569';
      ctx.fillRect(bx0, by - bh, bw, bh);
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(bx0, by - bh, bw, bh);
    });

    // Target Site Zone Marker
    const ts0 = sx0 + (sectionProfile.targetSiteRangeM[0] / lenM) * sw;
    const ts1 = sx0 + (sectionProfile.targetSiteRangeM[1] / lenM) * sw;
    ctx.fillStyle = 'rgba(220,38,38,0.16)';
    ctx.fillRect(ts0, 230, Math.max(24, ts1 - ts0), syBase - 220);
    ctx.strokeStyle = '#dc2626';
    ctx.setLineDash([6, 4]);
    ctx.strokeRect(ts0, 230, Math.max(24, ts1 - ts0), syBase - 220);
    ctx.setLineDash([]);

    // Terrain Polygon
    ctx.beginPath();
    ctx.moveTo(sx0, syBase + 45);
    sectionProfile.terrainPoints.forEach((tp) => {
      const px = sx0 + (tp.distM / lenM) * sw;
      const py = syBase - (tp.elevM - sectionProfile.minElevM) * 5.5;
      ctx.lineTo(px, py);
    });
    ctx.lineTo(sx0 + sw, syBase + 45);
    ctx.closePath();
    ctx.fillStyle = '#d6d3d1';
    ctx.fill();
    ctx.strokeStyle = '#1c1917';
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.fillStyle = '#18181b';
    ctx.font = 'bold 14px monospace';
    ctx.fillText(
      `A (0m · 최저표고 ${sectionProfile.minElevM}m)  ──────  TARGET SITE  ──────  A' (${sectionProfile.lengthMeters}m · 최고표고 ${sectionProfile.maxElevM}m)`,
      sx0,
      795
    );

    drawCardHeader(
      ctx,
      rx,
      866,
      rw,
      485,
      'TERRAIN & EARTHWORK NOTES · 지형 · 경사도 및 토공 계획 검토'
    );
    const tNotes = [
      ['최저 / 최고 해발고도', `${gis.elevation.minElevM} m  ~  ${gis.elevation.maxElevM} m`],
      ['분석영역 최대 고저차', `${gis.elevation.elevDiffM} m`],
      ['평균 지형 경사도', `${gis.elevation.avgSlopeDeg}° (${gis.elevation.avgSlopeDeg < 5 ? '완경사 평지' : gis.elevation.avgSlopeDeg < 15 ? '완만한 구릉지' : '급경사지 — 옹벽·데크형 지하층 유리'})`],
      ['지하 굴토·배수 유의사항', '지하주차장 계획 시 인접 건축물 이격 흙막이(CIP/SCW) 공법 및 지하수위 확인 필요'],
    ];
    tNotes.forEach(([k, v], idx) => {
      const y = 948 + idx * 84;
      ctx.fillStyle = '#71717a';
      ctx.font = 'bold 14px "Pretendard", "Malgun Gothic", sans-serif';
      ctx.fillText(k, rx + 24, y);
      ctx.fillStyle = '#09090b';
      ctx.font = 'bold 17px "Pretendard", "Malgun Gothic", sans-serif';
      ctx.fillText(v.slice(0, 56), rx + 24, y + 30);
    });

    appendCanvasPage(canvas, false);
  }

  // =========================================================================
  // PAGE 06: SOLAR PATH & WINTER SOLSTICE DAYLIGHT INFRINGEMENT
  // =========================================================================
  {
    const { canvas, ctx } = createPageCanvas(
      6,
      TOTAL_PAGES,
      '05',
      'SOLAR PATH & LEGAL DAYLIGHT (태양궤적 및 동지 일조권 수인한도 전·후 시뮬레이션)',
      address
    );
    drawSiteMapPanel(
      ctx,
      74,
      156,
      1020,
      1195,
      gis,
      activeTargetSite.polygon,
      activeTargetSite.offset,
      'solar'
    );

    const rx = 1124;
    const rw = 902;
    drawCardHeader(
      ctx,
      rx,
      156,
      rw,
      360,
      `SUPREME COURT SOLAR STANDARD · 동지(12/22) 일조권 수인한도 판정 요약 (${activeAltTitle})`
    );

    const sSummary: [string, string][] = [
      ['대법원 수인한도 법정 기준', '동지일 09:00~15:00 총 일조 4시간 이상 또는 08:00~16:00 연속 일조 2시간 이상'],
      [
        '신축 후 신규 수인한도 침해 건물',
        solarImpact.infringedCount > 0
          ? `⚠ ${solarImpact.infringedCount}개동 수인한도 미달 발생 (사선 테라스/셋백 조정 권장)`
          : '✓ 0개동 — 검토 대상 인접 건축물 모두 적법 일조시간 유지',
      ],
      [
        '일조 감소 영향 건물 / 최대 감소시간',
        `영향 건물 ${solarImpact.impactedCount}개동  |  최대 일조 감소량 -${solarImpact.maxLossMinutes}분 (평균 -${solarImpact.avgLossMinutes}분)`,
      ],
    ];
    sSummary.forEach(([k, v], idx) => {
      const y = 234 + idx * 88;
      ctx.fillStyle = '#71717a';
      ctx.font = 'bold 14px "Pretendard", "Malgun Gothic", sans-serif';
      ctx.fillText(k, rx + 24, y);
      ctx.fillStyle =
        idx === 1 && solarImpact.infringedCount > 0 ? '#ea580c' : '#09090b';
      ctx.font = 'bold 17px "Pretendard", "Malgun Gothic", sans-serif';
      ctx.fillText(v, rx + 24, y + 30);
    });

    drawCardHeader(
      ctx,
      rx,
      546,
      rw,
      805,
      'NEIGHBOR BUILDING SOLAR BEFORE / AFTER · 인접 건축물별 신축 전·후 일조 변화표'
    );

    ctx.fillStyle = '#52525b';
    ctx.font = 'bold 14px monospace';
    ctx.fillText(
      '건물명 / 용도                       신축 전(총/연속)     신축 후(총/연속)     감소량      판정',
      rx + 24,
      618
    );

    if (solarImpact.worstBuildings.length === 0) {
      ctx.fillStyle = '#16a34a';
      ctx.font = 'bold 18px "Pretendard", "Malgun Gothic", sans-serif';
      ctx.fillText(
        '계획 매스로 인해 15분 이상 일조가 감소하는 북측 인접 건물이 없습니다.',
        rx + 24,
        690
      );
    } else {
      solarImpact.worstBuildings.slice(0, 10).forEach((wb, idx) => {
        const y = 670 + idx * 62;
        ctx.fillStyle = '#18181b';
        ctx.font = 'bold 15px "Pretendard", "Malgun Gothic", sans-serif';
        ctx.fillText(wb.name.slice(0, 20), rx + 24, y);
        ctx.font = '15px monospace';
        ctx.fillText(
          `${wb.beforeTotalHrs.toFixed(1)}h / ${wb.beforeContHrs.toFixed(1)}h`,
          rx + 330,
          y
        );
        ctx.fillText(
          `${wb.afterTotalHrs.toFixed(1)}h / ${wb.afterContHrs.toFixed(1)}h`,
          rx + 515,
          y
        );
        ctx.fillText(`-${wb.lossMinutes}분`, rx + 690, y);
        ctx.fillStyle = wb.isNewlyInfringed ? '#dc2626' : '#16a34a';
        ctx.font = 'bold 15px "Pretendard", "Malgun Gothic", sans-serif';
        ctx.fillText(wb.isNewlyInfringed ? '⚠ 침해주의' : '적법유지', rx + 785, y);
      });
    }

    appendCanvasPage(canvas, false);
  }

  // =========================================================================
  // PAGE 07: DESIGN ALTERNATIVES (ALT A/B/C), PARKING & PRO-FORMA FEASIBILITY
  // =========================================================================
  {
    const { canvas, ctx } = createPageCanvas(
      7,
      TOTAL_PAGES,
      '06',
      'DESIGN ALTERNATIVES, PARKING & PRO-FORMA (3대 매스 대안 비교 · 법정 주차 · 개략 사업수지)',
      address
    );

    // Top-Wide Comparison Matrix across Alt A / Alt B / Alt C
    drawCardHeader(
      ctx,
      74,
      156,
      1952,
      490,
      'ARCHITECTURAL MASSING ALTERNATIVES MATRIX · 신축 계획안(Alt A · Alt B · Alt C) 정량 비교표'
    );

    const colsX = [98, 430, 680, 910, 1170, 1410, 1635, 1835];
    const headers = [
      '대안 명칭 / 매스 유형',
      '층수 / 높이',
      '건축 / 지상연면적',
      '건폐율 / 용적률 (조례)',
      '법정 주차 / 지하층',
      '동지 일조침해',
      '추정 총사업비',
      '예상 ROI',
    ];
    ctx.fillStyle = '#52525b';
    ctx.font = 'bold 15px "Pretendard", "Malgun Gothic", sans-serif';
    headers.forEach((h, i) => ctx.fillText(h, colsX[i], 238));

    evaluatedAlts.forEach((alt, idx) => {
      const y = 312 + idx * 108;
      ctx.fillStyle = idx % 2 === 0 ? '#f8fafc' : '#ffffff';
      ctx.fillRect(88, y - 38, 1924, 90);
      ctx.strokeStyle = '#e4e4e7';
      ctx.strokeRect(88, y - 38, 1924, 90);

      ctx.fillStyle = '#09090b';
      ctx.font = 'bold 17px "Pretendard", "Malgun Gothic", sans-serif';
      ctx.fillText(alt.title, colsX[0], y);
      ctx.fillStyle = '#71717a';
      ctx.font = '14px "Pretendard", "Malgun Gothic", sans-serif';
      ctx.fillText(alt.typologyLabel, colsX[0], y + 26);

      ctx.fillStyle = '#18181b';
      ctx.font = 'bold 16px monospace';
      ctx.fillText(`지상 ${alt.floors}F / ${alt.heightMeters}m`, colsX[1], y + 10);
      ctx.fillText(
        `${alt.footprintSqm.toLocaleString()} / ${alt.aboveGfaSqm.toLocaleString()}㎡`,
        colsX[2],
        y + 10
      );

      ctx.fillStyle = alt.isCodeOk ? '#15803d' : '#d97706';
      ctx.fillText(
        `${alt.bcrPercent}% / ${alt.farPercent}% ${alt.isCodeOk ? '✓' : '초과'}`,
        colsX[3],
        y + 10
      );

      ctx.fillStyle = '#18181b';
      ctx.fillText(
        `${alt.parkingSpaces}대 / 지하 ${alt.basementFloors}F`,
        colsX[4],
        y + 10
      );

      ctx.fillStyle = alt.infringedCount > 0 ? '#dc2626' : '#15803d';
      ctx.fillText(
        alt.infringedCount > 0 ? `⚠ ${alt.infringedCount}동 침해` : '0동 (적법)',
        colsX[5],
        y + 10
      );

      ctx.fillStyle = '#09090b';
      ctx.fillText(`${alt.totalCostEok.toFixed(1)} 억원`, colsX[6], y + 10);

      ctx.fillStyle = alt.roiPercent >= 0 ? '#2563eb' : '#dc2626';
      ctx.fillText(`${alt.roiPercent}%`, colsX[7], y + 10);
    });

    // Bottom Left: Statutory Parking, Core & Basement Breakdown
    drawCardHeader(
      ctx,
      74,
      676,
      955,
      675,
      `STATUTORY PARKING & CORE CALCULATION · 법정 주차대수 · 지하층 · 코어 산출 (${activeAltTitle})`
    );
    const pRows: [string, string][] = [
      ['적용 부설주차장 설치기준', parkingFeasibility.parkingRuleLabel],
      [
        '법정 의무 주차대수',
        `총 ${parkingFeasibility.requiredParkingSpaces}대 (장애인 전용 ${parkingFeasibility.disabledParkingSpaces}대 · 전기차 충전 ${parkingFeasibility.evChargingSpaces}대 포함)`,
      ],
      [
        '지하주차장 계획 규모',
        `지하 ${parkingFeasibility.basementFloors}개층 (층당 굴토면적 약 ${parkingFeasibility.basementFootprintSqm.toLocaleString()}㎡ · 지하연면적 ${parkingFeasibility.basementGfaSqm.toLocaleString()}㎡)`,
      ],
      [
        '지상+지하 총 연면적 합계',
        `${parkingFeasibility.totalGrossGfaSqm.toLocaleString()} ㎡  (${(
          parkingFeasibility.totalGrossGfaSqm / 3.3058
        ).toFixed(1)} 평)`,
      ],
      [
        '승용승강기 / 코어율 / 전용면적',
        `승강기 ${parkingFeasibility.elevatorCount}대 · 코어율 ${parkingFeasibility.coreRatioPercent}% · 임대/분양 전용면적 약 ${parkingFeasibility.netLeasableSqm.toLocaleString()}㎡`,
      ],
    ];
    pRows.forEach(([k, v], idx) => {
      const y = 762 + idx * 112;
      ctx.fillStyle = '#71717a';
      ctx.font = 'bold 14px "Pretendard", "Malgun Gothic", sans-serif';
      ctx.fillText(k, 100, y);
      ctx.fillStyle = '#09090b';
      ctx.font = 'bold 17px "Pretendard", "Malgun Gothic", sans-serif';
      ctx.fillText(v.slice(0, 56), 100, y + 32);
    });

    // Bottom Right: Financial Pro-Forma Feasibility
    drawCardHeader(
      ctx,
      1061,
      676,
      965,
      675,
      `PRELIMINARY PRO-FORMA · 개략 개발 사업수지 분석표 (${activeAltTitle})`
    );
    const fRows: [string, string][] = [
      ['① 추정 토지 매입비', `${parkingFeasibility.estimatedLandCostEok.toLocaleString()} 억원`],
      [
        '② 직접 건축공사비 (지상+지하 할증 반영)',
        `${parkingFeasibility.estimatedHardCostEok.toLocaleString()} 억원`,
      ],
      [
        '③ 설계·감리·인허가·취득세 등 간접비',
        `${parkingFeasibility.estimatedSoftCostEok.toLocaleString()} 억원`,
      ],
      [
        '④ 총 사업비 합계 (①+②+③)',
        `${parkingFeasibility.totalProjectCostEok.toLocaleString()} 억원`,
      ],
      [
        '⑤ 준공 후 예상 분양·매각 가치',
        `${parkingFeasibility.estimatedExitValueEok.toLocaleString()} 억원`,
      ],
      [
        '⑥ 예상 개발이익 / 투자수익률(ROI) / 연 임대수익률',
        `${parkingFeasibility.estimatedProfitEok >= 0 ? '+' : ''}${parkingFeasibility.estimatedProfitEok.toLocaleString()} 억원  |  ROI ${parkingFeasibility.roiPercent}%  |  Cap Rate 약 ${parkingFeasibility.annualRentYieldPercent}%`,
      ],
    ];
    fRows.forEach(([k, v], idx) => {
      const y = 758 + idx * 94;
      ctx.fillStyle = '#52525b';
      ctx.font = 'bold 16px "Pretendard", "Malgun Gothic", sans-serif';
      ctx.fillText(k, 1088, y);
      ctx.fillStyle = idx >= 4 ? '#dc2626' : '#09090b';
      ctx.textAlign = 'right';
      ctx.font = 'bold 19px monospace';
      ctx.fillText(v, 2000, y);
      ctx.textAlign = 'left';
    });

    appendCanvasPage(canvas, false);
  }

  // =========================================================================
  // PAGE 08: OFFICIAL KOREAN GIS DATA SOURCES SPECIFICATION
  // =========================================================================
  {
    const { canvas, ctx } = createPageCanvas(
      8,
      TOTAL_PAGES,
      '07',
      'OFFICIAL KOREAN GIS DATA SOURCES (대한민국 공공·공간정보 공식 출처 및 기준일)',
      address
    );

    drawCardHeader(
      ctx,
      74,
      156,
      1952,
      1040,
      'OFFICIAL PUBLIC DATA SPECIFICATION · 자료 항목별 공공기관 출처 및 갱신 기준'
    );

    KOREA_OFFICIAL_DATA_SOURCES.forEach((src, idx) => {
      const y = 244 + idx * 76;
      ctx.fillStyle = '#09090b';
      ctx.font = 'bold 17px "Pretendard", "Malgun Gothic", sans-serif';
      ctx.fillText(src.category, 104, y);
      ctx.fillStyle = '#3f3f46';
      ctx.font = '16px "Pretendard", "Malgun Gothic", sans-serif';
      ctx.fillText(src.source, 520, y);
      ctx.fillStyle = '#52525b';
      ctx.textAlign = 'right';
      ctx.font = 'bold 15px monospace';
      ctx.fillText(src.standardDate, 1996, y);
      ctx.textAlign = 'left';

      ctx.strokeStyle = '#e4e4e7';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(100, y + 24);
      ctx.lineTo(2000, y + 24);
      ctx.stroke();
    });

    // Legal & Engineering Notice Box
    ctx.fillStyle = '#18181b';
    ctx.fillRect(74, 1220, 1952, 130);
    ctx.fillStyle = '#fbbf24';
    ctx.font = 'bold 16px "Pretendard", "Malgun Gothic", sans-serif';
    ctx.fillText(
      '※ 법적 고지 및 실무 유의사항 (ARCHITECTURAL DISCLAIMER)',
      104,
      1262
    );
    ctx.fillStyle = '#e4e4e7';
    ctx.font = '15px "Pretendard", "Malgun Gothic", sans-serif';
    ctx.fillText(
      '본 보고서는 공공·공간정보 오픈API 및 각 시·도 도시계획조례 기준을 바탕으로 초기 기획설계 및 가설계 검토를 위해 자동 산출된 참고 도서입니다.',
      104,
      1294
    );
    ctx.fillText(
      '실제 건축 인허가 신청 시에는 토지이음(eum.go.kr) 토지이용계획확인원, 지구단위계획 시행지침, 현황측량 성과도 및 관할 허가권자 유권해석을 반드시 확인하시기 바랍니다.',
      104,
      1324
    );

    appendCanvasPage(canvas, false);
  }

  // Used typology meta check to ensure clean tree-shaking awareness
  void MASS_TYPOLOGY_META;

  const safeAddr = address
    .replace(/[^\w가-힣-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 28);
  pdf.save(`LCB-SITE_A3_대지분석보고서_${safeAddr || 'SITE'}.pdf`);
}
