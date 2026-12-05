import { fabric } from 'fabric';
import {
  CustomElementProps,
  DashStyleType,
  DiagramElementCategory,
  DiagramThemeConfig,
  DiagramThemeId,
  FabricDiagramObject,
} from '../types/diagram';

const FONT_FAMILY =
  '"Pretendard Variable", Pretendard, -apple-system, BlinkMacSystemFont, sans-serif';

export const DIAGRAM_THEMES: Record<DiagramThemeId, DiagramThemeConfig> = {
  'sitedia-classic': {
    id: 'sitedia-classic',
    name: 'SiteDia Classic',
    description: '선명한 코랄 레드 대지 경계와 시안/에메랄드 환경 벡터',
    swatches: ['#ef4444', '#f59e0b', '#0284c7', '#10b981', '#0f172a'],
    colors: {
      siteBoundaryFill: '#ef4444',
      siteBoundaryStroke: '#dc2626',
      sunPath: '#f59e0b',
      vehicleFlow: '#e11d48',
      pedestrianFlow: '#0284c7',
      viewCone: '#10b981',
      windSummer: '#06b6d4',
      windWinter: '#2563eb',
      noiseZone: '#dc2626',
      landmarkPin: '#6366f1',
      labelBg: '#0f172a',
      labelText: '#ffffff',
      northAccent: '#ef4444',
    },
  },
  'arch-monochrome': {
    id: 'arch-monochrome',
    name: 'Arch Monochrome',
    description: '공모전 패널용 미니멀 블랙·차콜 & 웜 골드 포인트',
    swatches: ['#18181b', '#d97706', '#52525b', '#71717a', '#a1a1aa'],
    colors: {
      siteBoundaryFill: '#18181b',
      siteBoundaryStroke: '#09090b',
      sunPath: '#d97706',
      vehicleFlow: '#18181b',
      pedestrianFlow: '#52525b',
      viewCone: '#b45309',
      windSummer: '#3f3f46',
      windWinter: '#18181b',
      noiseZone: '#991b1b',
      landmarkPin: '#18181b',
      labelBg: '#18181b',
      labelText: '#ffffff',
      northAccent: '#d97706',
    },
  },
  'pastel-studio': {
    id: 'pastel-studio',
    name: 'Pastel Studio',
    description: '차분하고 세련된 파스텔 톤 졸업전시·포트폴리오 스타일',
    swatches: ['#f43f5e', '#fb923c', '#38bdf8', '#34d399', '#a78bfa'],
    colors: {
      siteBoundaryFill: '#fb7185',
      siteBoundaryStroke: '#e11d48',
      sunPath: '#fb923c',
      vehicleFlow: '#f43f5e',
      pedestrianFlow: '#38bdf8',
      viewCone: '#34d399',
      windSummer: '#22d3ee',
      windWinter: '#818cf8',
      noiseZone: '#f87171',
      landmarkPin: '#a78bfa',
      labelBg: '#1e293b',
      labelText: '#f8fafc',
      northAccent: '#f43f5e',
    },
  },
  'blueprint-dark': {
    id: 'blueprint-dark',
    name: 'Blueprint Cyan',
    description: '테크니컬 블루프린트 시안 & 네이비 아키텍처 테마',
    swatches: ['#0ea5e9', '#38bdf8', '#facc15', '#2dd4bf', '#1e3a8a'],
    colors: {
      siteBoundaryFill: '#0ea5e9',
      siteBoundaryStroke: '#0284c7',
      sunPath: '#eab308',
      vehicleFlow: '#0284c7',
      pedestrianFlow: '#0d9488',
      viewCone: '#14b8a6',
      windSummer: '#06b6d4',
      windWinter: '#1d4ed8',
      noiseZone: '#e11d48',
      landmarkPin: '#2563eb',
      labelBg: '#0f172a',
      labelText: '#38bdf8',
      northAccent: '#0ea5e9',
    },
  },
};

export function generateId(prefix = 'el'): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
}

export function hexToRgba(hex: string, alpha = 1): string {
  const cleanHex = hex.replace('#', '');
  if (cleanHex.length !== 6) return `rgba(59, 130, 246, ${alpha})`;
  const r = parseInt(cleanHex.substring(0, 2), 16);
  const g = parseInt(cleanHex.substring(2, 4), 16);
  const b = parseInt(cleanHex.substring(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function getDashArray(
  dashType: DashStyleType = 'solid',
  strokeWidth = 4
): number[] | undefined {
  if (dashType === 'dashed') {
    return [Math.max(12, strokeWidth * 3.2), Math.max(8, strokeWidth * 2)];
  }
  if (dashType === 'dotted') {
    return [Math.max(3, strokeWidth * 1.1), Math.max(6, strokeWidth * 1.8)];
  }
  return undefined;
}

function attachMetadata(
  obj: fabric.Object,
  type: DiagramElementCategory,
  label: string,
  customProps: CustomElementProps,
  existingId?: string
): FabricDiagramObject {
  const diagramObj = obj as FabricDiagramObject;
  diagramObj.id = existingId || generateId(type);
  diagramObj.diagramType = type;
  diagramObj.diagramLabel = label;
  diagramObj.customProps = { ...customProps };

  diagramObj.set({
    transparentCorners: false,
    cornerColor: '#2563eb',
    cornerStrokeColor: '#ffffff',
    borderColor: '#3b82f6',
    cornerSize: 9,
    padding: 6,
    cornerStyle: 'circle',
  });

  return diagramObj;
}

/**
 * 1. 정북 방위표 (North Arrow)
 */
export function createNorthArrow(
  customProps?: Partial<CustomElementProps>,
  existingId?: string
): FabricDiagramObject {
  const props: CustomElementProps = {
    strokeColor: '#0f172a',
    fillColor: '#ef4444',
    strokeWidth: 2,
    ...customProps,
  };

  const outerRing = new fabric.Circle({
    radius: 36,
    fill: 'rgba(255,255,255,0.92)',
    stroke: props.strokeColor,
    strokeWidth: props.strokeWidth || 2,
    originX: 'center',
    originY: 'center',
  });

  const innerRing = new fabric.Circle({
    radius: 28,
    fill: 'transparent',
    stroke: hexToRgba(props.strokeColor || '#0f172a', 0.3),
    strokeWidth: 1,
    strokeDashArray: [3, 3],
    originX: 'center',
    originY: 'center',
  });

  const crossH = new fabric.Line([-32, 0, 32, 0], {
    stroke: hexToRgba(props.strokeColor || '#0f172a', 0.35),
    strokeWidth: 1,
    originX: 'center',
    originY: 'center',
  });

  const crossV = new fabric.Line([0, -32, 0, 32], {
    stroke: hexToRgba(props.strokeColor || '#0f172a', 0.35),
    strokeWidth: 1,
    originX: 'center',
    originY: 'center',
  });

  const northNeedleLeft = new fabric.Polygon(
    [
      { x: 0, y: -28 },
      { x: -9, y: 8 },
      { x: 0, y: 2 },
    ],
    {
      fill: props.fillColor || '#ef4444',
      stroke: props.strokeColor || '#0f172a',
      strokeWidth: 1,
    }
  );

  const northNeedleRight = new fabric.Polygon(
    [
      { x: 0, y: -28 },
      { x: 9, y: 8 },
      { x: 0, y: 2 },
    ],
    {
      fill: props.strokeColor || '#0f172a',
      stroke: props.strokeColor || '#0f172a',
      strokeWidth: 1,
    }
  );

  const nLabel = new fabric.Text('N', {
    top: -48,
    left: 0,
    fontSize: 15,
    fontWeight: '800',
    fontFamily: FONT_FAMILY,
    fill: props.strokeColor || '#0f172a',
    originX: 'center',
    originY: 'center',
  });

  const group = new fabric.Group(
    [
      outerRing,
      innerRing,
      crossH,
      crossV,
      northNeedleLeft,
      northNeedleRight,
      nLabel,
    ],
    {
      left: 110,
      top: 110,
      originX: 'center',
      originY: 'center',
    }
  );

  return attachMetadata(
    group,
    'north-arrow',
    '정북 방위표 (North)',
    props,
    existingId
  );
}

/**
 * 2. 일조 및 태양 궤적 호 (Sun Path Arc)
 */
export function createSunPathArc(
  customProps?: Partial<CustomElementProps>,
  existingId?: string
): FabricDiagramObject {
  const props: CustomElementProps = {
    radius: 235,
    sweepAngle: 150,
    strokeColor: '#f59e0b',
    fillColor: '#fef3c7',
    fillOpacity: 0.18,
    strokeWidth: 3.5,
    dashType: 'dashed',
    showSunRays: true,
    showTimeMarkers: true,
    showGlow: true,
    ...customProps,
  };

  const r = props.radius || 235;
  const sweep = props.sweepAngle || 150;
  const startDeg = 90 - sweep / 2;
  const endDeg = 90 + sweep / 2;
  const startRad = (startDeg * Math.PI) / 180;
  const endRad = (endDeg * Math.PI) / 180;

  const objects: fabric.Object[] = [];

  const x1 = r * Math.cos(startRad);
  const y1 = r * Math.sin(startRad);
  const x2 = r * Math.cos(endRad);
  const y2 = r * Math.sin(endRad);
  const largeArc = sweep > 180 ? 1 : 0;

  if (props.showGlow) {
    const sectorPathStr = `M 0 0 L ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r} ${r} 0 ${largeArc} 1 ${x2.toFixed(1)} ${y2.toFixed(1)} Z`;
    const sector = new fabric.Path(sectorPathStr, {
      fill: hexToRgba(props.strokeColor || '#f59e0b', props.fillOpacity ?? 0.16),
      stroke: 'transparent',
      selectable: false,
    });
    objects.push(sector);
  }

  // Secondary inner winter solstice arc
  const innerR = r * 0.78;
  const ix1 = innerR * Math.cos(startRad + 0.15);
  const iy1 = innerR * Math.sin(startRad + 0.15);
  const ix2 = innerR * Math.cos(endRad - 0.15);
  const iy2 = innerR * Math.sin(endRad - 0.15);
  const innerArcStr = `M ${ix1.toFixed(1)} ${iy1.toFixed(1)} A ${innerR} ${innerR} 0 ${largeArc} 1 ${ix2.toFixed(1)} ${iy2.toFixed(1)}`;
  const innerArc = new fabric.Path(innerArcStr, {
    fill: 'transparent',
    stroke: hexToRgba(props.strokeColor || '#f59e0b', 0.45),
    strokeWidth: Math.max(1.5, (props.strokeWidth || 3.5) * 0.55),
    strokeDashArray: [4, 6],
  });
  objects.push(innerArc);

  // Main Sun Path Arc
  const arcPathStr = `M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r} ${r} 0 ${largeArc} 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`;
  const mainArc = new fabric.Path(arcPathStr, {
    fill: 'transparent',
    stroke: props.strokeColor || '#f59e0b',
    strokeWidth: props.strokeWidth || 3.5,
    strokeDashArray: getDashArray(props.dashType, props.strokeWidth || 3.5),
    strokeLineCap: 'round',
  });
  objects.push(mainArc);

  const endTangentAngle = endRad + Math.PI / 2;
  const arrowHead = new fabric.Triangle({
    left: x2,
    top: y2,
    width: 14,
    height: 16,
    fill: props.strokeColor || '#f59e0b',
    originX: 'center',
    originY: 'center',
    angle: (endTangentAngle * 180) / Math.PI + 90,
  });
  objects.push(arrowHead);

  if (props.showSunRays) {
    const rayAngles = [startDeg + sweep * 0.22, 90, endDeg - sweep * 0.22];
    rayAngles.forEach((deg) => {
      const rad = (deg * Math.PI) / 180;
      const sx = (r - 14) * Math.cos(rad);
      const sy = (r - 14) * Math.sin(rad);
      const ex = r * 0.36 * Math.cos(rad);
      const ey = r * 0.36 * Math.sin(rad);

      const rayLine = new fabric.Line([sx, sy, ex, ey], {
        stroke: hexToRgba(props.strokeColor || '#ea580c', 0.78),
        strokeWidth: 2,
        strokeDashArray: [5, 4],
      });
      const rayHead = new fabric.Triangle({
        left: ex,
        top: ey,
        width: 10,
        height: 12,
        fill: props.strokeColor || '#ea580c',
        originX: 'center',
        originY: 'center',
        angle: deg - 90,
      });
      objects.push(rayLine, rayHead);
    });
  }

  if (props.showTimeMarkers) {
    const markers = [
      { deg: startDeg + 14, label: 'EAST (일출)', main: false },
      { deg: 90, label: 'SOUTH (남중고도)', main: true },
      { deg: endDeg - 14, label: 'WEST (일몰)', main: false },
    ];

    markers.forEach((m) => {
      const rad = (m.deg * Math.PI) / 180;
      const mx = r * Math.cos(rad);
      const my = r * Math.sin(rad);

      const halo = new fabric.Circle({
        left: mx,
        top: my,
        radius: m.main ? 16 : 11,
        fill: hexToRgba(props.strokeColor || '#f59e0b', 0.28),
        originX: 'center',
        originY: 'center',
      });

      const sunCore = new fabric.Circle({
        left: mx,
        top: my,
        radius: m.main ? 9 : 6.5,
        fill: m.main ? '#ea580c' : props.strokeColor || '#f59e0b',
        stroke: '#ffffff',
        strokeWidth: 2,
        originX: 'center',
        originY: 'center',
      });

      const labelPosR = r + 26;
      const lx = labelPosR * Math.cos(rad);
      const ly = labelPosR * Math.sin(rad);

      const timeText = new fabric.Text(m.label, {
        left: lx,
        top: ly,
        fontSize: m.main ? 12 : 11,
        fontWeight: '700',
        fontFamily: FONT_FAMILY,
        fill: '#92400e',
        backgroundColor: 'rgba(255,255,255,0.88)',
        originX: 'center',
        originY: 'center',
      });

      objects.push(halo, sunCore, timeText);
    });
  }

  const group = new fabric.Group(objects, {
    left: 540,
    top: 390,
    originX: 'center',
    originY: 'center',
  });

  return attachMetadata(
    group,
    'sun-path',
    '일조/태양 궤적 (Sun Path)',
    props,
    existingId
  );
}

/**
 * 3. 보행 / 차량 동선 화살표 (Flow Arrows - 곡선, 두께, 대시, 색상)
 */
export function createFlowArrow(
  customProps?: Partial<CustomElementProps>,
  existingId?: string
): FabricDiagramObject {
  const isPedestrian = customProps?.flowType === 'pedestrian';
  const props: CustomElementProps = {
    flowType: isPedestrian ? 'pedestrian' : 'vehicle',
    strokeColor: isPedestrian ? '#0284c7' : '#e11d48',
    strokeWidth: isPedestrian ? 5 : 8,
    dashType: isPedestrian ? 'dashed' : 'solid',
    curvature: 0,
    length: 220,
    headSize: isPedestrian ? 18 : 24,
    doubleHeaded: false,
    badgeText: isPedestrian ? '보행 동선' : '차량 주진입',
    ...customProps,
  };

  const len = props.length || 220;
  const curve = props.curvature || 0;
  const sw = props.strokeWidth || 6;
  const headSize = props.headSize || Math.max(16, sw * 2.8);
  const color = props.strokeColor || '#e11d48';

  const startX = -len / 2;
  const startY = 0;
  const endX = len / 2;
  const endY = 0;
  const ctrlX = 0;
  const ctrlY = curve;

  const tEnd = 0.92;
  const bxEnd =
    (1 - tEnd) * (1 - tEnd) * startX +
    2 * (1 - tEnd) * tEnd * ctrlX +
    tEnd * tEnd * endX;
  const byEnd =
    (1 - tEnd) * (1 - tEnd) * startY +
    2 * (1 - tEnd) * tEnd * ctrlY +
    tEnd * tEnd * endY;

  const pathStr = `M ${startX} ${startY} Q ${ctrlX} ${ctrlY} ${bxEnd.toFixed(1)} ${byEnd.toFixed(1)}`;

  const casingPath = new fabric.Path(pathStr, {
    fill: 'transparent',
    stroke: 'rgba(255,255,255,0.88)',
    strokeWidth: sw + 4,
    strokeLineCap: 'round',
  });

  const mainPath = new fabric.Path(pathStr, {
    fill: 'transparent',
    stroke: color,
    strokeWidth: sw,
    strokeDashArray: getDashArray(props.dashType, sw),
    strokeLineCap: 'round',
  });

  const dxEnd = endX - ctrlX;
  const dyEnd = endY - ctrlY;
  const endAngleDeg = (Math.atan2(dyEnd, dxEnd) * 180) / Math.PI + 90;

  const arrowHeadEnd = new fabric.Triangle({
    left: endX,
    top: endY,
    width: headSize,
    height: headSize * 1.1,
    fill: color,
    stroke: '#ffffff',
    strokeWidth: 1.5,
    originX: 'center',
    originY: 'center',
    angle: endAngleDeg,
  });

  const objects: fabric.Object[] = [casingPath, mainPath, arrowHeadEnd];

  if (props.doubleHeaded) {
    const dxStart = startX - ctrlX;
    const dyStart = startY - ctrlY;
    const startAngleDeg = (Math.atan2(dyStart, dxStart) * 180) / Math.PI + 90;

    const arrowHeadStart = new fabric.Triangle({
      left: startX,
      top: startY,
      width: headSize,
      height: headSize * 1.1,
      fill: color,
      stroke: '#ffffff',
      strokeWidth: 1.5,
      originX: 'center',
      originY: 'center',
      angle: startAngleDeg,
    });
    objects.push(arrowHeadStart);
  } else {
    const originDot = new fabric.Circle({
      left: startX,
      top: startY,
      radius: Math.max(5, sw * 0.8),
      fill: '#ffffff',
      stroke: color,
      strokeWidth: Math.max(2.5, sw * 0.45),
      originX: 'center',
      originY: 'center',
    });
    objects.push(originDot);
  }

  if (props.badgeText && props.badgeText.trim().length > 0) {
    const midX = 0.25 * startX + 0.5 * ctrlX + 0.25 * endX;
    const midY = 0.25 * startY + 0.5 * ctrlY + 0.25 * endY - 20;

    const badgeTextObj = new fabric.Text(props.badgeText, {
      fontSize: 12,
      fontWeight: '700',
      fontFamily: FONT_FAMILY,
      fill: '#ffffff',
      originX: 'center',
      originY: 'center',
    });

    const bw = (badgeTextObj.width || 60) + 16;
    const bh = (badgeTextObj.height || 16) + 8;

    const badgeBg = new fabric.Rect({
      width: bw,
      height: bh,
      rx: bh / 2,
      ry: bh / 2,
      fill: color,
      stroke: '#ffffff',
      strokeWidth: 1.5,
      originX: 'center',
      originY: 'center',
    });

    const badgeGroup = new fabric.Group([badgeBg, badgeTextObj], {
      left: midX,
      top: midY,
      originX: 'center',
      originY: 'center',
    });

    objects.push(badgeGroup);
  }

  const group = new fabric.Group(objects, {
    left: 480,
    top: 320,
    originX: 'center',
    originY: 'center',
  });

  const label =
    props.flowType === 'pedestrian'
      ? '보행자 동선 (Flow Arrow)'
      : '차량 동선 (Flow Arrow)';

  return attachMetadata(group, 'flow-arrow', label, props, existingId);
}

/**
 * 4. 소음 / 간섭 요소 (Noise / Negative Zone)
 */
export function createNoiseSource(
  customProps?: Partial<CustomElementProps>,
  existingId?: string
): FabricDiagramObject {
  const props: CustomElementProps = {
    strokeColor: '#dc2626',
    fillColor: '#ef4444',
    fillOpacity: 0.2,
    strokeWidth: 3,
    waveCount: 3,
    badgeText: 'NOISE / 소음·간섭 구역',
    ...customProps,
  };

  const color = props.strokeColor || '#dc2626';
  const waveCount = props.waveCount || 3;
  const objects: fabric.Object[] = [];

  for (let i = 1; i <= waveCount; i++) {
    const r = 28 + i * 20;
    const alpha = Math.max(0.25, 1 - i * 0.22);
    const spanRad = (65 * Math.PI) / 180;

    [-1, 1].forEach((dir) => {
      const baseAngle = dir === 1 ? 0 : Math.PI;
      const a1 = baseAngle - spanRad;
      const a2 = baseAngle + spanRad;
      const x1 = r * Math.cos(a1);
      const y1 = r * Math.sin(a1);
      const x2 = r * Math.cos(a2);
      const y2 = r * Math.sin(a2);

      const arcStr = `M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r} ${r} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`;
      const waveArc = new fabric.Path(arcStr, {
        fill: 'transparent',
        stroke: hexToRgba(color, alpha),
        strokeWidth: props.strokeWidth || 3,
        strokeDashArray: i % 2 === 0 ? [6, 4] : undefined,
        strokeLineCap: 'round',
      });
      objects.push(waveArc);
    });
  }

  const coreHalo = new fabric.Circle({
    radius: 26,
    fill: hexToRgba(props.fillColor || '#ef4444', props.fillOpacity ?? 0.22),
    stroke: color,
    strokeWidth: 2,
    strokeDashArray: [4, 3],
    originX: 'center',
    originY: 'center',
  });

  const coreCircle = new fabric.Circle({
    radius: 15,
    fill: color,
    stroke: '#ffffff',
    strokeWidth: 2,
    originX: 'center',
    originY: 'center',
  });

  const bangText = new fabric.Text('!', {
    fontSize: 18,
    fontWeight: '800',
    fontFamily: FONT_FAMILY,
    fill: '#ffffff',
    originX: 'center',
    originY: 'center',
  });

  objects.push(coreHalo, coreCircle, bangText);

  if (props.badgeText) {
    const labelText = new fabric.Text(props.badgeText, {
      top: 42,
      fontSize: 12,
      fontWeight: '700',
      fontFamily: FONT_FAMILY,
      fill: color,
      backgroundColor: 'rgba(255,255,255,0.9)',
      originX: 'center',
      originY: 'center',
    });
    objects.push(labelText);
  }

  const group = new fabric.Group(objects, {
    left: 380,
    top: 260,
    originX: 'center',
    originY: 'center',
  });

  return attachMetadata(
    group,
    'noise-source',
    '소음/간섭 요소 (Noise)',
    props,
    existingId
  );
}

/**
 * 5. 조망 뷰콘 (View Cone)
 */
export function createViewCone(
  customProps?: Partial<CustomElementProps>,
  existingId?: string
): FabricDiagramObject {
  const props: CustomElementProps = {
    strokeColor: '#10b981',
    fillColor: '#10b981',
    fillOpacity: 0.28,
    strokeWidth: 2.5,
    coneAngle: 55,
    coneLength: 160,
    badgeText: 'VIEW CONE (양호한 조망)',
    ...customProps,
  };

  const len = props.coneLength || 160;
  const angleDeg = props.coneAngle || 55;
  const halfRad = ((angleDeg / 2) * Math.PI) / 180;
  const color = props.strokeColor || '#10b981';

  const startAngle = -Math.PI / 2 - halfRad;
  const endAngle = -Math.PI / 2 + halfRad;

  const x1 = len * Math.cos(startAngle);
  const y1 = len * Math.sin(startAngle);
  const x2 = len * Math.cos(endAngle);
  const y2 = len * Math.sin(endAngle);

  const sectorStr = `M 0 0 L ${x1.toFixed(1)} ${y1.toFixed(1)} A ${len} ${len} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)} Z`;
  const coneSector = new fabric.Path(sectorStr, {
    fill: hexToRgba(props.fillColor || color, props.fillOpacity ?? 0.28),
    stroke: 'transparent',
  });

  const outerArcStr = `M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${len} ${len} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`;
  const outerArc = new fabric.Path(outerArcStr, {
    fill: 'transparent',
    stroke: color,
    strokeWidth: (props.strokeWidth || 2.5) * 1.3,
    strokeDashArray: [8, 5],
    strokeLineCap: 'round',
  });

  const leftRay = new fabric.Line([0, 0, x1, y1], {
    stroke: color,
    strokeWidth: props.strokeWidth || 2.5,
  });
  const rightRay = new fabric.Line([0, 0, x2, y2], {
    stroke: color,
    strokeWidth: props.strokeWidth || 2.5,
  });

  const centerAxis = new fabric.Line([0, 0, 0, -len + 14], {
    stroke: color,
    strokeWidth: 2,
    strokeDashArray: [4, 4],
  });
  const centerTip = new fabric.Triangle({
    left: 0,
    top: -len + 8,
    width: 12,
    height: 14,
    fill: color,
    originX: 'center',
    originY: 'center',
  });

  const eyeOuter = new fabric.Circle({
    left: 0,
    top: 0,
    radius: 9,
    fill: '#ffffff',
    stroke: color,
    strokeWidth: 3,
    originX: 'center',
    originY: 'center',
  });
  const eyePupil = new fabric.Circle({
    left: 0,
    top: 0,
    radius: 4,
    fill: color,
    originX: 'center',
    originY: 'center',
  });

  const objects: fabric.Object[] = [
    coneSector,
    outerArc,
    leftRay,
    rightRay,
    centerAxis,
    centerTip,
    eyeOuter,
    eyePupil,
  ];

  if (props.badgeText) {
    const label = new fabric.Text(props.badgeText, {
      left: 0,
      top: -len * 0.58,
      fontSize: 12,
      fontWeight: '700',
      fontFamily: FONT_FAMILY,
      fill: '#065f46',
      backgroundColor: 'rgba(255,255,255,0.88)',
      originX: 'center',
      originY: 'center',
    });
    objects.push(label);
  }

  const group = new fabric.Group(objects, {
    left: 520,
    top: 280,
    originX: 'center',
    originY: 'center',
  });

  return attachMetadata(
    group,
    'view-cone',
    '조망 뷰콘 (View Cone)',
    props,
    existingId
  );
}

/**
 * 6. 바람길 (Wind Path)
 */
export function createWindVector(
  customProps?: Partial<CustomElementProps>,
  existingId?: string
): FabricDiagramObject {
  const isWinter = customProps?.windType === 'winter';
  const props: CustomElementProps = {
    windType: isWinter ? 'winter' : 'summer',
    strokeColor: isWinter ? '#2563eb' : '#06b6d4',
    strokeWidth: 3.5,
    dashType: 'solid',
    streamCount: 3,
    badgeText: isWinter ? '겨울 북서풍 (Wind)' : '여름 남동풍 (Wind Path)',
    ...customProps,
  };

  const color = props.strokeColor || '#06b6d4';
  const sw = props.strokeWidth || 3.5;
  const count = props.streamCount || 3;
  const spacing = 22;
  const objects: fabric.Object[] = [];

  for (let i = 0; i < count; i++) {
    const offsetY = (i - (count - 1) / 2) * spacing;
    const isCenter = i === Math.floor(count / 2);
    const xStart = isCenter ? -105 : -90;
    const xEnd = isCenter ? 105 : 90;

    const wavePathStr = `M ${xStart} ${offsetY} C ${xStart * 0.35} ${offsetY - 18}, ${xEnd * 0.35} ${offsetY + 18}, ${xEnd} ${offsetY}`;

    const waveLine = new fabric.Path(wavePathStr, {
      fill: 'transparent',
      stroke: isCenter ? color : hexToRgba(color, 0.72),
      strokeWidth: isCenter ? sw : Math.max(2, sw * 0.8),
      strokeDashArray: getDashArray(props.dashType, sw),
      strokeLineCap: 'round',
    });

    const head = new fabric.Triangle({
      left: xEnd + 4,
      top: offsetY,
      width: isCenter ? 14 : 11,
      height: isCenter ? 16 : 13,
      fill: isCenter ? color : hexToRgba(color, 0.85),
      originX: 'center',
      originY: 'center',
      angle: 95,
    });

    objects.push(waveLine, head);
  }

  if (props.badgeText) {
    const badge = new fabric.Text(props.badgeText, {
      left: 0,
      top: -((count * spacing) / 2) - 14,
      fontSize: 12,
      fontWeight: '700',
      fontFamily: FONT_FAMILY,
      fill: color,
      backgroundColor: 'rgba(255,255,255,0.9)',
      originX: 'center',
      originY: 'center',
    });
    objects.push(badge);
  }

  const group = new fabric.Group(objects, {
    left: 560,
    top: 360,
    angle: isWinter ? 35 : -140,
    originX: 'center',
    originY: 'center',
  });

  return attachMetadata(
    group,
    'wind-vector',
    '바람길 (Wind Path)',
    props,
    existingId
  );
}

/**
 * 7. 대지 경계선 및 조닝 다각형 (Site Boundary - Polygon)
 */
export function createPolygonZone(
  points?: Array<{ x: number; y: number }>,
  customProps?: Partial<CustomElementProps>,
  existingId?: string
): FabricDiagramObject {
  const defaultPoints = points || [
    { x: -115, y: -80 },
    { x: 105, y: -85 },
    { x: 125, y: 75 },
    { x: -100, y: 80 },
  ];

  const props: CustomElementProps = {
    points: defaultPoints,
    fillColor: '#ef4444',
    fillOpacity: 0.24,
    strokeColor: '#dc2626',
    strokeWidth: 4,
    dashType: 'dashed',
    ...customProps,
  };

  const poly = new fabric.Polygon(defaultPoints, {
    left: 500,
    top: 340,
    fill: hexToRgba(props.fillColor || '#ef4444', props.fillOpacity ?? 0.24),
    stroke: props.strokeColor || '#dc2626',
    strokeWidth: props.strokeWidth ?? 4,
    strokeDashArray: getDashArray(props.dashType, props.strokeWidth ?? 4),
    strokeLineJoin: 'round',
    originX: 'center',
    originY: 'center',
    objectCaching: false,
  });

  return attachMetadata(
    poly,
    'polygon-zone',
    '대지 경계선 (Site Boundary)',
    props,
    existingId
  );
}

/**
 * 8. 반투명 원형 조닝 오버레이 (Circle Zone / Radius)
 */
export function createCircleZone(
  customProps?: Partial<CustomElementProps>,
  existingId?: string
): FabricDiagramObject {
  const props: CustomElementProps = {
    circleRadius: 95,
    fillColor: '#3b82f6',
    fillOpacity: 0.22,
    strokeColor: '#2563eb',
    strokeWidth: 3,
    dashType: 'dashed',
    ...customProps,
  };

  const circle = new fabric.Circle({
    left: 500,
    top: 340,
    radius: props.circleRadius || 95,
    fill: hexToRgba(props.fillColor || '#3b82f6', props.fillOpacity ?? 0.22),
    stroke: props.strokeColor || '#2563eb',
    strokeWidth: props.strokeWidth ?? 3,
    strokeDashArray: getDashArray(props.dashType, props.strokeWidth ?? 3),
    originX: 'center',
    originY: 'center',
    objectCaching: false,
  });

  return attachMetadata(
    circle,
    'circle-zone',
    '반경/조닝 원형 (Radius Zone)',
    props,
    existingId
  );
}

/**
 * 9. 랜드마크 핀 (Landmark Pin - SiteDia style callout pin)
 */
export function createLandmarkPin(
  customProps?: Partial<CustomElementProps>,
  existingId?: string
): FabricDiagramObject {
  const props: CustomElementProps = {
    strokeColor: '#6366f1',
    fillColor: '#6366f1',
    badgeText: '주요 랜드마크 / 지하철역',
    pinCategory: 'landmark',
    ...customProps,
  };

  const color = props.strokeColor || '#6366f1';

  // Ground pulse ring
  const pulseRing = new fabric.Circle({
    left: 0,
    top: 18,
    radius: 14,
    fill: hexToRgba(color, 0.22),
    stroke: color,
    strokeWidth: 1.5,
    scaleY: 0.55,
    originX: 'center',
    originY: 'center',
  });

  // Drop pin teardrop body
  const pinPathStr =
    'M 0 18 C -10 4, -18 -6, -18 -16 A 18 18 0 1 1 18 -16 C 18 -6, 10 4, 0 18 Z';
  const pinBody = new fabric.Path(pinPathStr, {
    fill: color,
    stroke: '#ffffff',
    strokeWidth: 2,
    originX: 'center',
    originY: 'center',
  });

  const pinInnerHole = new fabric.Circle({
    left: 0,
    top: -15,
    radius: 6.5,
    fill: '#ffffff',
    originX: 'center',
    originY: 'center',
  });

  const objects: fabric.Object[] = [pulseRing, pinBody, pinInnerHole];

  if (props.badgeText) {
    const labelText = new fabric.Text(props.badgeText, {
      fontSize: 12,
      fontWeight: '700',
      fontFamily: FONT_FAMILY,
      fill: '#ffffff',
      originX: 'center',
      originY: 'center',
    });

    const w = (labelText.width || 80) + 18;
    const h = (labelText.height || 16) + 10;

    const pillBg = new fabric.Rect({
      width: w,
      height: h,
      rx: 6,
      ry: 6,
      fill: '#0f172a',
      stroke: color,
      strokeWidth: 1.5,
      originX: 'center',
      originY: 'center',
    });

    const calloutGroup = new fabric.Group([pillBg, labelText], {
      left: 0,
      top: -46,
      originX: 'center',
      originY: 'center',
    });

    objects.push(calloutGroup);
  }

  const group = new fabric.Group(objects, {
    left: 440,
    top: 260,
    originX: 'center',
    originY: 'center',
  });

  return attachMetadata(
    group,
    'landmark-pin',
    `랜드마크 핀: ${props.badgeText || '핀'}`,
    props,
    existingId
  );
}

/**
 * 10. 텍스트 라벨링 (폰트 크기, 배경 박스 지원)
 */
export function createTextLabel(
  customProps?: Partial<CustomElementProps>,
  existingId?: string
): FabricDiagramObject {
  const props: CustomElementProps = {
    text: 'SITE (계획 대지)',
    fontSize: 17,
    textColor: '#ffffff',
    fontWeight: '700',
    hasBgBox: true,
    bgColor: '#0f172a',
    bgOpacity: 0.92,
    borderColor: '#ef4444',
    borderRadius: 8,
    paddingX: 16,
    paddingY: 9,
    strokeWidth: 1.5,
    ...customProps,
  };

  const textObj = new fabric.Text(props.text || 'TEXT LABEL', {
    fontSize: props.fontSize || 17,
    fontWeight: props.fontWeight || '700',
    fontFamily: FONT_FAMILY,
    fill: props.textColor || '#ffffff',
    originX: 'center',
    originY: 'center',
  });

  const objects: fabric.Object[] = [];

  if (props.hasBgBox) {
    const padX = props.paddingX ?? 16;
    const padY = props.paddingY ?? 9;
    const w = (textObj.width || 100) + padX * 2;
    const h = (textObj.height || 24) + padY * 2;

    const bgRect = new fabric.Rect({
      width: w,
      height: h,
      rx: props.borderRadius ?? 8,
      ry: props.borderRadius ?? 8,
      fill: hexToRgba(props.bgColor || '#0f172a', props.bgOpacity ?? 0.92),
      stroke: props.borderColor || '#ef4444',
      strokeWidth: props.strokeWidth ?? 1.5,
      originX: 'center',
      originY: 'center',
    });

    objects.push(bgRect);
  }

  objects.push(textObj);

  const group = new fabric.Group(objects, {
    left: 500,
    top: 340,
    originX: 'center',
    originY: 'center',
  });

  return attachMetadata(
    group,
    'text-label',
    `라벨: ${props.text || '텍스트'}`,
    props,
    existingId
  );
}

/**
 * Rebuild a diagram element in-place when its customProps change in the inspector.
 */
export function rebuildDiagramElement(
  oldObj: FabricDiagramObject,
  updatedProps: Partial<CustomElementProps>
): FabricDiagramObject | null {
  const mergedProps: CustomElementProps = {
    ...(oldObj.customProps || {}),
    ...updatedProps,
  };
  const type = oldObj.diagramType;
  const id = oldObj.id;

  let newObj: FabricDiagramObject | null = null;

  switch (type) {
    case 'north-arrow':
      newObj = createNorthArrow(mergedProps, id);
      break;
    case 'sun-path':
      newObj = createSunPathArc(mergedProps, id);
      break;
    case 'flow-arrow':
      newObj = createFlowArrow(mergedProps, id);
      break;
    case 'noise-source':
      newObj = createNoiseSource(mergedProps, id);
      break;
    case 'view-cone':
      newObj = createViewCone(mergedProps, id);
      break;
    case 'wind-vector':
      newObj = createWindVector(mergedProps, id);
      break;
    case 'landmark-pin':
      newObj = createLandmarkPin(mergedProps, id);
      break;
    case 'text-label':
      newObj = createTextLabel(mergedProps, id);
      break;
    case 'polygon-zone': {
      oldObj.set({
        fill: hexToRgba(
          mergedProps.fillColor || '#ef4444',
          mergedProps.fillOpacity ?? 0.24
        ),
        stroke: mergedProps.strokeColor || '#dc2626',
        strokeWidth: mergedProps.strokeWidth ?? 4,
        strokeDashArray: getDashArray(
          mergedProps.dashType,
          mergedProps.strokeWidth ?? 4
        ),
      });
      oldObj.customProps = mergedProps;
      return oldObj;
    }
    case 'circle-zone': {
      const circleObj = oldObj as fabric.Circle & FabricDiagramObject;
      circleObj.set({
        radius: mergedProps.circleRadius || circleObj.radius || 95,
        fill: hexToRgba(
          mergedProps.fillColor || '#3b82f6',
          mergedProps.fillOpacity ?? 0.22
        ),
        stroke: mergedProps.strokeColor || '#2563eb',
        strokeWidth: mergedProps.strokeWidth ?? 3,
        strokeDashArray: getDashArray(
          mergedProps.dashType,
          mergedProps.strokeWidth ?? 3
        ),
      });
      circleObj.customProps = mergedProps;
      return circleObj;
    }
    default:
      return null;
  }

  if (newObj) {
    newObj.set({
      left: oldObj.left,
      top: oldObj.top,
      angle: oldObj.angle,
      scaleX: oldObj.scaleX,
      scaleY: oldObj.scaleY,
      flipX: oldObj.flipX,
      flipY: oldObj.flipY,
    });
  }

  return newObj;
}

/**
 * Generates an urban architectural map image for any address / coordinate
 * so that both the MapModal preview and the Fabric.js background capture work
 * seamlessly with zero CORS taint.
 */
export function renderUrbanMapToCanvas(
  targetCanvas: HTMLCanvasElement,
  options: {
    address: string;
    lat: number;
    lng: number;
    zoomLevel: number; // 1 (closest) to 6 (widest)
    mapStyle: 'cad' | 'satellite' | 'hybrid';
    panOffsetX?: number;
    panOffsetY?: number;
  }
): void {
  const ctx = targetCanvas.getContext('2d');
  if (!ctx) return;

  const w = targetCanvas.width;
  const h = targetCanvas.height;
  const {
    address,
    lat,
    lng,
    zoomLevel,
    mapStyle,
    panOffsetX = 0,
    panOffsetY = 0,
  } = options;

  // Deterministic seed from lat/lng so each searched location has its own distinct urban morphology
  const seed = Math.abs(Math.sin(lat * 127.1 + lng * 311.7) * 10000);
  const pseudoRand = (idx: number) => {
    const x = Math.sin(seed + idx * 73.13) * 10000;
    return x - Math.floor(x);
  };

  // Scale factor from zoomLevel (level 3 = 1.0x)
  const zoomScale = Math.pow(1.22, 3 - zoomLevel);

  ctx.save();

  // 1. Base Ground Layer
  if (mapStyle === 'satellite' || mapStyle === 'hybrid') {
    ctx.fillStyle = '#2c3531';
    ctx.fillRect(0, 0, w, h);

    // Subtle satellite texture patches
    for (let i = 0; i < 18; i++) {
      ctx.fillStyle =
        i % 2 === 0 ? 'rgba(54, 71, 60, 0.35)' : 'rgba(35, 44, 40, 0.35)';
      const rx = ((pseudoRand(i) * 1.4 - 0.2) * w + panOffsetX) % w;
      const ry = ((pseudoRand(i + 30) * 1.4 - 0.2) * h + panOffsetY) % h;
      ctx.fillRect(rx, ry, 260 * zoomScale, 190 * zoomScale);
    }
  } else {
    // Crisp SiteDia CAD vector map background
    ctx.fillStyle = '#f1f5f9';
    ctx.fillRect(0, 0, w, h);
  }

  ctx.translate(w / 2 + panOffsetX, h / 2 + panOffsetY);
  ctx.scale(zoomScale, zoomScale);
  ctx.translate(-w / 2, -h / 2);

  // 2. Green Park & Waterfront Context Zones
  ctx.fillStyle =
    mapStyle === 'cad' ? '#dcfce7' : 'rgba(46, 104, 68, 0.72)';
  ctx.beginPath();
  ctx.moveTo(w * 0.64, -120);
  ctx.lineTo(w + 200, -120);
  ctx.lineTo(w + 200, h * 0.44);
  ctx.lineTo(w * 0.69, h * 0.39);
  ctx.closePath();
  ctx.fill();

  // Topographic contour arcs in park
  ctx.strokeStyle =
    mapStyle === 'cad' ? '#86efac' : 'rgba(167, 243, 208, 0.25)';
  ctx.lineWidth = 1.3;
  for (let r = 70; r <= 310; r += 45) {
    ctx.beginPath();
    ctx.arc(w * 0.92, h * 0.06, r, Math.PI * 0.45, Math.PI * 1.05);
    ctx.stroke();
  }

  // Urban stream / waterway on bottom-right
  ctx.fillStyle =
    mapStyle === 'cad' ? '#bae6fd' : 'rgba(30, 88, 128, 0.78)';
  ctx.beginPath();
  ctx.moveTo(w * 0.7, h + 150);
  ctx.quadraticCurveTo(w * 0.84, h * 0.76, w + 180, h * 0.62);
  ctx.lineTo(w + 180, h + 150);
  ctx.closePath();
  ctx.fill();

  // 3. Cadastral Lot Grid (필지 경계선)
  ctx.strokeStyle =
    mapStyle === 'cad'
      ? 'rgba(148, 163, 184, 0.35)'
      : 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 1;
  const gridStep = 68;
  for (let x = -200; x < w + 200; x += gridStep) {
    ctx.beginPath();
    ctx.moveTo(x, -200);
    ctx.lineTo(x, h + 200);
    ctx.stroke();
  }
  for (let y = -200; y < h + 200; y += gridStep) {
    ctx.beginPath();
    ctx.moveTo(-200, y);
    ctx.lineTo(w + 200, y);
    ctx.stroke();
  }

  // 4. Primary & Secondary Road Network
  const roadColor =
    mapStyle === 'cad'
      ? '#cbd5e1'
      : mapStyle === 'hybrid'
      ? 'rgba(71, 85, 105, 0.9)'
      : '#334155';

  ctx.fillStyle = roadColor;
  // South arterial road (25m 4-lane road)
  ctx.fillRect(-250, h * 0.67, w + 500, 74);
  // West collector road (15m road)
  ctx.fillRect(w * 0.21, -250, 62, h + 500);
  // North access road (8m local street)
  ctx.fillRect(w * 0.21, h * 0.22, w + 300, 40);
  // East access road (10m street)
  ctx.fillRect(w * 0.66, -250, 44, h * 0.92);

  // Road centerline markings
  if (mapStyle !== 'satellite') {
    ctx.strokeStyle = mapStyle === 'cad' ? '#ffffff' : '#facc15';
    ctx.lineWidth = 2;
    ctx.setLineDash([16, 14]);
    ctx.beginPath();
    ctx.moveTo(-250, h * 0.67 + 37);
    ctx.lineTo(w + 250, h * 0.67 + 37);
    ctx.moveTo(w * 0.21 + 31, -250);
    ctx.lineTo(w * 0.21 + 31, h + 250);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // 5. Surrounding Urban Context Building Footprints
  const contextBlocks = [
    // West sector
    { x: w * 0.04, y: h * 0.06, bw: 135, bh: 92, floors: '5F' },
    { x: w * 0.05, y: h * 0.22, bw: 128, bh: 125, floors: '7F' },
    { x: w * 0.04, y: h * 0.43, bw: 140, bh: 135, floors: '4F' },
    // North sector
    { x: w * 0.3, y: h * 0.05, bw: 112, bh: 95, floors: '4F' },
    { x: w * 0.43, y: h * 0.06, bw: 122, bh: 90, floors: '6F' },
    { x: w * 0.56, y: h * 0.05, bw: 88, bh: 94, floors: '3F' },
    // South sector (across 25M road)
    { x: w * 0.04, y: h * 0.81, bw: 145, bh: 105, floors: '8F' },
    { x: w * 0.29, y: h * 0.81, bw: 165, bh: 108, floors: '12F' },
    { x: w * 0.47, y: h * 0.8, bw: 155, bh: 112, floors: '10F' },
    { x: w * 0.64, y: h * 0.81, bw: 140, bh: 100, floors: '6F' },
    // East sector
    { x: w * 0.73, y: h * 0.32, bw: 118, bh: 105, floors: '5F' },
    { x: w * 0.86, y: h * 0.32, bw: 110, bh: 105, floors: '4F' },
    { x: w * 0.73, y: h * 0.49, bw: 148, bh: 104, floors: '6F' },
  ];

  contextBlocks.forEach((b, idx) => {
    const jitterW = (pseudoRand(idx) - 0.5) * 14;
    const bw = b.bw + jitterW;
    const bh = b.bh;

    // Building cast shadow
    ctx.fillStyle =
      mapStyle === 'cad'
        ? 'rgba(15, 23, 42, 0.08)'
        : 'rgba(0, 0, 0, 0.38)';
    ctx.fillRect(b.x + 7, b.y + 7, bw, bh);

    // Building footprint fill
    ctx.fillStyle =
      mapStyle === 'cad'
        ? '#e2e8f0'
        : mapStyle === 'hybrid'
        ? 'rgba(203, 213, 225, 0.82)'
        : '#64748b';
    ctx.strokeStyle = mapStyle === 'cad' ? '#64748b' : '#94a3b8';
    ctx.lineWidth = 1.5;
    ctx.fillRect(b.x, b.y, bw, bh);
    ctx.strokeRect(b.x, b.y, bw, bh);

    // Floor count annotation
    ctx.fillStyle = mapStyle === 'cad' ? '#64748b' : '#e2e8f0';
    ctx.font = `600 11px ${FONT_FAMILY}`;
    ctx.fillText(b.floors, b.x + 8, b.y + 18);
  });

  // 6. Center Target Site Parcel (계획 대지 필지)
  const siteX = w * 0.3;
  const siteY = h * 0.31;
  const siteW = w * 0.32;
  const siteH = h * 0.31;

  ctx.fillStyle =
    mapStyle === 'cad'
      ? 'rgba(254, 249, 195, 0.5)'
      : 'rgba(254, 240, 138, 0.22)';
  ctx.strokeStyle = mapStyle === 'cad' ? '#94a3b8' : '#fde047';
  ctx.lineWidth = 2;
  ctx.setLineDash([8, 5]);
  ctx.fillRect(siteX, siteY, siteW, siteH);
  ctx.strokeRect(siteX, siteY, siteW, siteH);
  ctx.setLineDash([]);

  // Street Trees along north and park edge
  const treePositions = [
    [w * 0.32, h * 0.28],
    [w * 0.39, h * 0.28],
    [w * 0.46, h * 0.28],
    [w * 0.53, h * 0.28],
    [w * 0.6, h * 0.28],
    [w * 0.74, h * 0.1],
    [w * 0.8, h * 0.13],
    [w * 0.85, h * 0.09],
    [w * 0.77, h * 0.19],
  ];
  treePositions.forEach(([tx, ty]) => {
    ctx.fillStyle =
      mapStyle === 'cad'
        ? 'rgba(74, 222, 128, 0.42)'
        : 'rgba(34, 197, 94, 0.65)';
    ctx.strokeStyle = '#15803d';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(tx, ty, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  });

  // 7. Road & Context Labels (if CAD or Hybrid)
  if (mapStyle !== 'satellite') {
    ctx.fillStyle = mapStyle === 'cad' ? '#334155' : '#f8fafc';
    ctx.font = `700 13px ${FONT_FAMILY}`;
    ctx.fillText(
      `${address.split(' ')[0] || '대로'} 25M 주간선도로 (왕복 4차선)`,
      w * 0.33,
      h * 0.67 + 42
    );
    ctx.fillText('8M 보차혼용 이면도로', w * 0.38, h * 0.22 + 25);
    ctx.fillText('근린공원 (녹지 오픈스페이스)', w * 0.73, h * 0.06);
  }

  ctx.restore();

  // 8. Bottom-left Architectural Scale & Coordinate Watermark
  ctx.save();
  ctx.fillStyle =
    mapStyle === 'cad'
      ? 'rgba(255, 255, 255, 0.88)'
      : 'rgba(15, 23, 42, 0.82)';
  ctx.fillRect(16, h - 42, 340, 28);
  ctx.fillStyle = mapStyle === 'cad' ? '#334155' : '#e2e8f0';
  ctx.font = `600 11px ${FONT_FAMILY}`;
  ctx.fillText(
    `대지 위치: ${address}  |  위경도: ${lat.toFixed(4)}°N, ${lng.toFixed(4)}°E`,
    26,
    h - 24
  );
  ctx.restore();
}

export function generateSampleSitePlanDataUrl(
  mode: 'cad' | 'satellite' = 'cad',
  address = '서울특별시 성동구 성수동2가 315-71',
  lat = 37.5446,
  lng = 127.056
): string {
  const canvas = document.createElement('canvas');
  canvas.width = 1400;
  canvas.height = 960;
  renderUrbanMapToCanvas(canvas, {
    address,
    lat,
    lng,
    zoomLevel: 3,
    mapStyle: mode,
  });
  return canvas.toDataURL('image/png');
}
