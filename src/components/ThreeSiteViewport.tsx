import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import {
  GisPoint,
  RealGisBuilding,
  RealGisParcel,
  RealSiteGisDataset,
} from '../utils/realGisFetcher';
import {
  ArchiEnvAnalysisId,
  BuildingSolarImpact,
  computeSolarPosition,
  extractDemContourLines,
} from '../utils/archimapEngine';
import { MassVolumePart } from '../utils/koreanBuildingCodeEngine';

export interface ThreeViewportLayerVis {
  siteBoundary: boolean;
  buildings: boolean;
  bldgLabels: boolean;
  shadows: boolean;
  parcels: boolean;
  parcelLabels: boolean;
  roadPolygons: boolean;
  roadCenterlines: boolean;
  greens: boolean;
  water: boolean;
  contours: boolean;
  sectionLine: boolean;
  transitPois: boolean;
  commercialPois: boolean;
}

export interface ThreeViewportStylePreset {
  id: string;
  bg: string;
  areaBg: string;
  roadFill: string;
  roadStroke: string;
  bldgFill: string;
  greenFill: string;
  waterFill: string;
  contourColor: string;
}

export interface ThreeSiteViewportProps {
  gis: RealSiteGisDataset;
  lat: number;
  radiusMeters: number;
  areaShape: 'circle' | 'rect' | 'polygon';
  stylePreset: ThreeViewportStylePreset;
  showUnderlay: boolean;
  underlayDataUrl?: string;
  layerVis: ThreeViewportLayerVis;
  periodMode: 'year' | 'month' | 'day';
  solarMonth: number;
  solarDay: number;
  solarHour: number;
  solarAltitudeDeg: number;
  solarAzimuthDeg: number;
  isDaylight: boolean;
  clayModeDefault?: boolean;
  explodeMode?: boolean;
  explodeGapM?: number;
  enableNewMass: boolean;
  massParts: MassVolumePart[];
  showNorthSlant: boolean;
  showLegalEnvelope: boolean;
  legalEnvelopeFloors?: number | null;
  legalEnvelopeSetbackRatio?: number;
  legalEnvelopeSunCut?: boolean;
  activeSitePolygon: GisPoint[];
  activeSiteOffset: GisPoint;
  selectedBuilding: RealGisBuilding | null;
  selectedParcel: RealGisParcel | null;
  highlightSolarImpact: boolean;
  solarImpactByBldg: Record<string, BuildingSolarImpact>;
  activeEnvId: ArchiEnvAnalysisId;
  envCells: { x: number; y: number; w: number; h: number; color: string }[];
  viewshedPoints: GisPoint[];
  showSectionCut: boolean;
  sectionAngleDeg: number;
  getBuildingColor: (b: RealGisBuilding) => string;
  getParcelColor: (p: RealGisParcel) => string;
  onSelectBuilding: (b: RealGisBuilding) => void;
  onSelectParcel?: (p: RealGisParcel, shiftKey: boolean) => void;
  /** 3D 위 버튼으로 정류장 표시를 켜고 끔 */
  onToggleTransit?: () => void;
}

function parseCssColorToThree(css: string, fallback = '#d4d4d8'): {
  color: THREE.Color;
  opacity: number;
} {
  if (!css || css === 'transparent') {
    return { color: new THREE.Color(fallback), opacity: 0 };
  }
  const rgbaMatch = css.match(
    /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/i
  );
  if (rgbaMatch) {
    const r = parseInt(rgbaMatch[1], 10) / 255;
    const g = parseInt(rgbaMatch[2], 10) / 255;
    const b = parseInt(rgbaMatch[3], 10) / 255;
    const a = rgbaMatch[4] !== undefined ? parseFloat(rgbaMatch[4]) : 1;
    return { color: new THREE.Color(r, g, b), opacity: a };
  }
  try {
    return { color: new THREE.Color(css), opacity: 1 };
  } catch {
    return { color: new THREE.Color(fallback), opacity: 1 };
  }
}

function isInsideAreaBoundary(
  xPx: number,
  yPx: number,
  areaShape: 'circle' | 'rect' | 'polygon',
  limitPx = 332
): boolean {
  if (areaShape === 'circle') {
    return xPx * xPx + yPx * yPx <= limitPx * limitPx;
  }
  if (areaShape === 'rect') {
    return Math.abs(xPx) <= limitPx && Math.abs(yPx) <= limitPx;
  }
  // Octagon
  const ax = Math.abs(xPx);
  const ay = Math.abs(yPx);
  return ax <= limitPx && ay <= limitPx && ax + ay <= limitPx * 1.42;
}

/** 분석 영역(원·사각·팔각) 외곽선 — 볼록 다각형, 반시계 방향 */
function areaClipPolygon(
  areaShape: 'circle' | 'rect' | 'polygon',
  L: number
): { x: number; y: number }[] {
  if (areaShape === 'rect') {
    return [{ x: -L, y: -L }, { x: L, y: -L }, { x: L, y: L }, { x: -L, y: L }];
  }
  if (areaShape === 'polygon') {
    const k = 0.42 * L;
    return [
      { x: k, y: -L }, { x: L, y: -k }, { x: L, y: k }, { x: k, y: L },
      { x: -k, y: L }, { x: -L, y: k }, { x: -L, y: -k }, { x: -k, y: -L },
    ];
  }
  const n = 96;
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    return { x: Math.cos(a) * L, y: Math.sin(a) * L };
  });
}

/** 다각형을 분석 영역 안쪽만 남기고 자른다 (Sutherland–Hodgman). 원판 밖으로 튀어나가지 않게 */
function clipRingToArea(
  ring: { x: number; y: number }[],
  clip: { x: number; y: number }[]
): { x: number; y: number }[] {
  // 클립 다각형 감김 방향에 맞춰 안쪽 판정
  let sgn = 0;
  for (let i = 0; i < clip.length; i++) {
    const a = clip[i], b = clip[(i + 1) % clip.length];
    sgn += a.x * b.y - b.x * a.y;
  }
  const dir = sgn >= 0 ? 1 : -1;
  let out = ring;
  for (let i = 0; i < clip.length && out.length > 0; i++) {
    const a = clip[i], b = clip[(i + 1) % clip.length];
    const inside = (p: { x: number; y: number }) => dir * ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) >= 0;
    const cross = (p: { x: number; y: number }, q: { x: number; y: number }) => {
      const dx1 = q.x - p.x, dy1 = q.y - p.y, dx2 = b.x - a.x, dy2 = b.y - a.y;
      const den = dx1 * dy2 - dy1 * dx2;
      if (Math.abs(den) < 1e-9) return q;
      const t = ((a.x - p.x) * dy2 - (a.y - p.y) * dx2) / den;
      return { x: p.x + t * dx1, y: p.y + t * dy1 };
    };
    const input = out;
    out = [];
    for (let j = 0; j < input.length; j++) {
      const cur = input[j], prev = input[(j + input.length - 1) % input.length];
      const ci = inside(cur), pi = inside(prev);
      if (ci) {
        if (!pi) out.push(cross(prev, cur));
        out.push(cur);
      } else if (pi) {
        out.push(cross(prev, cur));
      }
    }
  }
  return out;
}

function buildExtrudedPrismGeometry(
  ringXZ: [number, number][],
  yBottom: number,
  yTop: number
): THREE.BufferGeometry {
  const pts = [...ringXZ];
  if (
    pts.length > 3 &&
    Math.hypot(
      pts[0][0] - pts[pts.length - 1][1] * 0 - pts[pts.length - 1][0],
      pts[0][1] - pts[pts.length - 1][1]
    ) < 0.01
  ) {
    pts.pop();
  }
  const n = pts.length;
  const geom = new THREE.BufferGeometry();
  if (n < 3) return geom;

  let signedArea = 0;
  for (let i = 0; i < n; i++) {
    const next = (i + 1) % n;
    signedArea += pts[i][0] * -pts[next][1] - pts[next][0] * -pts[i][1];
  }
  if (signedArea < 0) {
    pts.reverse();
  }

  let cx = 0,
    cz = 0;
  pts.forEach(([x, z]) => {
    cx += x;
    cz += z;
  });
  cx /= n;
  cz /= n;

  const positions: number[] = [];
  const pushTri = (
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    dx: number,
    dy: number,
    dz: number
  ) => {
    positions.push(ax, ay, az, bx, by, bz, dx, dy, dz);
  };

  for (let i = 0; i < n; i++) {
    const next = (i + 1) % n;
    const [x0, z0] = pts[i];
    const [x1, z1] = pts[next];
    pushTri(x0, yBottom, z0, x1, yBottom, z1, x1, yTop, z1);
    pushTri(x0, yBottom, z0, x1, yTop, z1, x0, yTop, z0);
  }

  // 윗면·아랫면: 오목한 모양(도로망·ㄱ자 건물)도 바깥으로 삐져나가지 않게 귀자르기 삼각분할
  void cx;
  void cz;
  const tris = THREE.ShapeUtils.triangulateShape(
    pts.map(([x, z]) => new THREE.Vector2(x, -z)),
    []
  );
  tris.forEach(([a, b, c]) => {
    const [ax, az] = pts[a];
    let [bx, bz] = pts[b];
    let [qx, qz] = pts[c];
    // 윗면 법선이 +Y를 향하도록 (a→b→c)를 정렬: (b-a)×(c-a)의 y = dz1*dx2 - dx1*dz2
    if ((bz - az) * (qx - ax) - (bx - ax) * (qz - az) < 0) {
      [bx, bz, qx, qz] = [qx, qz, bx, bz];
    }
    pushTri(ax, yTop, az, bx, yTop, bz, qx, yTop, qz);
    pushTri(ax, yBottom, az, qx, yBottom, qz, bx, yBottom, bz);
  });

  geom.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3)
  );
  geom.computeVertexNormals();
  return geom;
}

/**
 * 지형 위에 얇게 덮이는 면(도로·필지·녹지). 한 높이의 평판이 아니라
 * 꼭짓점마다 지형 높이를 따라가서 경사지에서 떠 있거나 묻히지 않는다.
 */
function buildDrapedSurfaceGeometry(
  ringXZ: [number, number][],
  heightAt: (xm: number, zm: number) => number,
  offsetM: number,
  maxEdgeM: number
): THREE.BufferGeometry {
  const pts = [...ringXZ];
  if (pts.length > 3) {
    const a = pts[0];
    const b = pts[pts.length - 1];
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.01) pts.pop();
  }
  const geom = new THREE.BufferGeometry();
  if (pts.length < 3) return geom;
  const tris = THREE.ShapeUtils.triangulateShape(
    pts.map(([x, z]) => new THREE.Vector2(x, -z)),
    []
  );
  const positions: number[] = [];
  const emit = (a: [number, number], b: [number, number], c: [number, number], depth: number) => {
    const ab = Math.hypot(a[0] - b[0], a[1] - b[1]);
    const bc = Math.hypot(b[0] - c[0], b[1] - c[1]);
    const ca = Math.hypot(c[0] - a[0], c[1] - a[1]);
    const longest = Math.max(ab, bc, ca);
    if (longest > maxEdgeM && depth < 9) {
      // 가장 긴 변을 반으로 나눠 지형 굴곡을 따라가게
      if (longest === ab) {
        const m: [number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        emit(a, m, c, depth + 1);
        emit(m, b, c, depth + 1);
      } else if (longest === bc) {
        const m: [number, number] = [(b[0] + c[0]) / 2, (b[1] + c[1]) / 2];
        emit(a, b, m, depth + 1);
        emit(a, m, c, depth + 1);
      } else {
        const m: [number, number] = [(c[0] + a[0]) / 2, (c[1] + a[1]) / 2];
        emit(a, b, m, depth + 1);
        emit(m, b, c, depth + 1);
      }
      return;
    }
    const up = (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]) >= 0;
    (up ? [a, b, c] : [a, c, b]).forEach(([x, z]) => positions.push(x, heightAt(x, z) + offsetM, z));
  };
  tris.forEach(([i, j, k]) => emit(pts[i], pts[j], pts[k], 0));
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.computeVertexNormals();
  return geom;
}

export const ThreeSiteViewport: React.FC<ThreeSiteViewportProps> = ({
  gis,
  lat,
  radiusMeters,
  areaShape,
  stylePreset,
  showUnderlay,
  underlayDataUrl,
  layerVis,
  periodMode,
  solarMonth,
  solarDay,
  solarHour,
  solarAltitudeDeg,
  solarAzimuthDeg,
  isDaylight,
  clayModeDefault = false,
  explodeMode = false,
  explodeGapM = 2.5,
  enableNewMass,
  massParts,
  showNorthSlant,
  showLegalEnvelope,
  legalEnvelopeFloors,
  legalEnvelopeSetbackRatio = 0.2,
  legalEnvelopeSunCut = false,
  activeSitePolygon,
  activeSiteOffset,
  selectedBuilding,
  selectedParcel,
  highlightSolarImpact,
  solarImpactByBldg,
  activeEnvId,
  envCells,
  viewshedPoints,
  showSectionCut,
  sectionAngleDeg,
  getBuildingColor,
  getParcelColor,
  onSelectBuilding,
  onSelectParcel,
  onToggleTransit,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const sunLightRef = useRef<THREE.DirectionalLight | null>(null);
  const modelGroupRef = useRef<THREE.Group | null>(null);
  const bldgMeshesRef = useRef<Map<THREE.Object3D, RealGisBuilding>>(new Map());
  const pointerDownRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const [clayMode, setClayMode] = useState<boolean>(clayModeDefault);
  const [localExplode, setLocalExplode] = useState<boolean>(false);
  const [showEdges, setShowEdges] = useState<boolean>(true);
  const [isExportingGlb, setIsExportingGlb] = useState<boolean>(false);
  const [underlayTexture, setUnderlayTexture] = useState<THREE.Texture | null>(
    null
  );

  const effectiveExplode = explodeMode || localExplode;

  // Load VWorld/Satellite underlay image into a THREE.Texture when enabled
  useEffect(() => {
    if (!showUnderlay || !underlayDataUrl) {
      setUnderlayTexture((prev) => {
        prev?.dispose();
        return null;
      });
      return;
    }
    let cancelled = false;
    const loader = new THREE.TextureLoader();
    loader.setCrossOrigin('anonymous');
    loader.load(
      underlayDataUrl,
      (tex) => {
        if (cancelled) {
          tex.dispose();
          return;
        }
        tex.colorSpace = THREE.SRGBColorSpace;
        // 항공사진은 도판 캔버스(1120×768) 범위 — 지형판은 가운데 660×660px만 덮으므로 그 부분만 씀
        const iw = (tex.image as HTMLImageElement | undefined)?.width || 1120;
        const ih = (tex.image as HTMLImageElement | undefined)?.height || 768;
        if (Math.abs(iw / ih - 1120 / 768) < 0.02) {
          tex.repeat.set(660 / 1120, 660 / 768);
          tex.offset.set(230 / 1120, 54 / 768);
        }
        tex.needsUpdate = true;
        setUnderlayTexture((prev) => {
          prev?.dispose();
          return tex;
        });
      },
      undefined,
      () => {
        if (!cancelled) setUnderlayTexture(null);
      }
    );
    return () => {
      cancelled = true;
    };
  }, [showUnderlay, underlayDataUrl]);

  // 1. Initialize WebGL Scene, Camera, Renderer, Shadow Map & OrbitControls
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const width = container.clientWidth || 760;
    const height = container.clientHeight || 720;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#eef1f4');
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(42, width / height, 1, 5000);
    camera.position.set(215, 205, 245);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      preserveDrawingBuffer: true,
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.22;
    rendererRef.current = renderer;

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI * 0.492;
    controls.minDistance = 24;
    controls.maxDistance = 1800;
    controls.target.set(0, 8, 0);
    controlsRef.current = controls;

    const hemiLight = new THREE.HemisphereLight(0xf8fafc, 0xe2e8f0, 1.25);
    hemiLight.position.set(0, 320, 0);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xfffbeb, 1.45);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    sunLight.shadow.camera.near = 10;
    sunLight.shadow.camera.far = 1600;
    const d = 300;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    sunLight.shadow.bias = -0.0005;
    scene.add(sunLight);
    sunLightRef.current = sunLight;

    const modelGroup = new THREE.Group();
    modelGroup.name = 'LCB_SITE_ARCHITECTURAL_MODEL';
    scene.add(modelGroup);
    modelGroupRef.current = modelGroup;

    let animId = 0;
    const animate = () => {
      animId = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    const ro = new ResizeObserver(() => {
      if (!mountRef.current || !rendererRef.current || !cameraRef.current) return;
      const w = Math.max(320, mountRef.current.clientWidth);
      const h = Math.max(320, mountRef.current.clientHeight);
      cameraRef.current.aspect = w / h;
      cameraRef.current.updateProjectionMatrix();
      rendererRef.current.setSize(w, h);
    });
    ro.observe(container);

    return () => {
      cancelAnimationFrame(animId);
      ro.disconnect();
      controls.dispose();
      renderer.dispose();
    };
  }, []);

  // 2. Sync Sun Light, Shadow Toggle & Style Preset Scene Background
  useEffect(() => {
    const sun = sunLightRef.current;
    const scene = sceneRef.current;
    if (!sun || !scene) return;

    const span = Math.max(230, radiusMeters * 1.15);
    sun.shadow.camera.left = -span;
    sun.shadow.camera.right = span;
    sun.shadow.camera.top = span;
    sun.shadow.camera.bottom = -span;
    sun.shadow.camera.updateProjectionMatrix();

    sun.castShadow = Boolean(layerVis.shadows && isDaylight);

    if (!isDaylight || solarAltitudeDeg <= 1) {
      sun.intensity = 0.18;
      sun.position.set(80, 130, 80);
      scene.background = new THREE.Color('#141418');
      return;
    }

    scene.background = new THREE.Color(
      clayMode ? '#efeee9' : stylePreset.bg || '#e5e7eb'
    );
    sun.intensity = layerVis.shadows ? 1.52 : 1.15;

    const altRad = (Math.max(4, solarAltitudeDeg) * Math.PI) / 180;
    const azRad = (solarAzimuthDeg * Math.PI) / 180;
    const dist = 500;
    const horiz = Math.cos(altRad) * dist;
    sun.position.set(
      Math.sin(azRad) * horiz,
      Math.sin(altRad) * dist,
      -Math.cos(azRad) * horiz
    );
  }, [
    solarAltitudeDeg,
    solarAzimuthDeg,
    isDaylight,
    radiusMeters,
    clayMode,
    stylePreset.bg,
    layerVis.shadows,
  ]);

  // 3. Rebuild Full 3D Scene Geometry when Any Studio Control Changes
  useEffect(() => {
    const group = modelGroupRef.current;
    if (!group) return;

    group.traverse((obj: any) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        mats.forEach((m: any) => {
          // Do not dispose shared state texture here
          m.dispose?.();
        });
      }
    });
    group.clear();
    bldgMeshesRef.current.clear();

    const pxPerM = Math.max(0.8, gis.pxPerMeter || 1.8);
    const minElev = gis.elevation.minElevM;
    const spanMeters = 660 / pxPerM;
    const halfSpanM = spanMeters * 0.5;

    const sampleElevM = (xPx: number, yPx: number): number => {
      if (!gis.elevation.isRealNgiiDem || gis.elevation.cells.length === 0) return 0;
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

    const toXZ = (xPx: number, yPx: number): [number, number] => [
      +(xPx / pxPerM).toFixed(2),
      +(yPx / pxPerM).toFixed(2),
    ];

    // 원판(분석 영역) 밖으로 나가는 부분은 잘라낸다
    const areaClip = areaClipPolygon(areaShape, 328);
    const clipToXZ = (pts: { x: number; y: number }[]): [number, number][] | null => {
      const c = clipRingToArea(pts, areaClip);
      return c.length >= 3 ? c.map((q) => toXZ(q.x, q.y)) : null;
    };

    // 3-A. Shaped Base Plinth (`Circle` | `Rectangle` | `Polygon` Octagon)
    const isDarkStyle =
      !clayMode &&
      (stylePreset.id === 'masslabs-dark' || stylePreset.id === 'blueprint-cad');
    // 밝은 스타일은 모형 받침처럼 옅은 청회색 두툼한 원판 — 어두운 받침은 화면을 무겁게 만듦
    const plinthColor = isDarkStyle ? '#090d16' : '#b8c0ca';
    let plinthGeom: THREE.BufferGeometry;
    if (areaShape === 'circle') {
      plinthGeom = new THREE.CylinderGeometry(
        halfSpanM * 0.995,
        halfSpanM * 0.995,
        isDarkStyle ? 4.2 : 10,
        128
      );
      plinthGeom.translate(0, isDarkStyle ? -2.2 : -5.1, 0);
    } else if (areaShape === 'polygon') {
      plinthGeom = new THREE.CylinderGeometry(
        halfSpanM * 1.03,
        halfSpanM * 1.04,
        4.2,
        8
      );
      plinthGeom.rotateY(Math.PI / 8);
      plinthGeom.translate(0, -2.2, 0);
    } else {
      plinthGeom = new THREE.BoxGeometry(spanMeters + 3, 4.2, spanMeters + 3);
      plinthGeom.translate(0, -2.2, 0);
    }
    const plinthMesh = new THREE.Mesh(
      plinthGeom,
      new THREE.MeshStandardMaterial({ color: plinthColor, roughness: 0.92 })
    );
    plinthMesh.receiveShadow = true;
    plinthMesh.name = '00_Model_Base_Plinth';
    group.add(plinthMesh);
    // 받침 아래 바닥 그림자(부드러운 원) — 원판이 떠 보이게
    if (!isDarkStyle && areaShape === 'circle') {
      const sc = document.createElement('canvas');
      sc.width = sc.height = 256;
      const sg = sc.getContext('2d');
      if (sg) {
        const grd = sg.createRadialGradient(128, 128, 70, 128, 128, 128);
        grd.addColorStop(0, 'rgba(30,41,59,0.28)');
        grd.addColorStop(1, 'rgba(30,41,59,0)');
        sg.fillStyle = grd;
        sg.fillRect(0, 0, 256, 256);
      }
      const shadowTex = new THREE.CanvasTexture(sc);
      const shadowDisc = new THREE.Mesh(
        new THREE.PlaneGeometry(halfSpanM * 2.5, halfSpanM * 2.5),
        new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false })
      );
      shadowDisc.rotateX(-Math.PI / 2);
      shadowDisc.position.y = -10.4;
      shadowDisc.name = '00_Model_Base_Shadow';
      group.add(shadowDisc);
    }

    // 3-B. Displaced NGII DEM Terrain Mesh (with Satellite Underlay Texture & Area Shape Mask!)
    const cols = Math.max(24, gis.elevation.cols || 28);
    const rows = Math.max(24, gis.elevation.rows || 28);
    const terrainGeom = new THREE.PlaneGeometry(
      spanMeters,
      spanMeters,
      cols - 1,
      rows - 1
    );
    terrainGeom.rotateX(-Math.PI / 2);
    const posAttr = terrainGeom.attributes.position;
    for (let i = 0; i < posAttr.count; i++) {
      const xm = posAttr.getX(i);
      const zm = posAttr.getZ(i);
      const xPx = xm * pxPerM;
      const yPx = zm * pxPerM;
      // Clamp vertices outside Circle/Octagon down into the plinth for a crisp architectural model edge!
      if (!isInsideAreaBoundary(xPx, yPx, areaShape, 330)) {
        const rDist = Math.hypot(xm, zm) || 1;
        if (areaShape === 'circle') {
          posAttr.setX(i, (xm / rDist) * halfSpanM * 0.985);
          posAttr.setZ(i, (zm / rDist) * halfSpanM * 0.985);
        }
        posAttr.setY(i, -0.05);
      } else {
        posAttr.setY(i, sampleElevM(xPx, yPx));
      }
    }
    terrainGeom.computeVertexNormals();

    // 지형 메시와 똑같은 높이(격자 꼭짓점 사이 선형보간) — 덮는 면·건물 바닥이 지형과 맞도록
    const terrainVertH: number[] = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const xm = -halfSpanM + (c / (cols - 1)) * spanMeters;
        const zm = -halfSpanM + (r / (rows - 1)) * spanMeters;
        terrainVertH.push(sampleElevM(xm * pxPerM, zm * pxPerM));
      }
    }
    const terrainHeightAt = (xm: number, zm: number): number => {
      const u = Math.max(0, Math.min(cols - 1, ((xm + halfSpanM) / spanMeters) * (cols - 1)));
      const v = Math.max(0, Math.min(rows - 1, ((zm + halfSpanM) / spanMeters) * (rows - 1)));
      const c0 = Math.min(cols - 2, Math.floor(u));
      const r0 = Math.min(rows - 2, Math.floor(v));
      const fu = u - c0;
      const fv = v - r0;
      const h00 = terrainVertH[r0 * cols + c0];
      const h10 = terrainVertH[r0 * cols + c0 + 1];
      const h01 = terrainVertH[(r0 + 1) * cols + c0];
      const h11 = terrainVertH[(r0 + 1) * cols + c0 + 1];
      return (h00 * (1 - fu) + h10 * fu) * (1 - fv) + (h01 * (1 - fu) + h11 * fu) * fv;
    };
    const drapeStepM = Math.max(2, spanMeters / (cols - 1) / 2);
    const drape = (ring: [number, number][], offsetM: number) =>
      buildDrapedSurfaceGeometry(ring, terrainHeightAt, offsetM, drapeStepM);

    const terrainMat = new THREE.MeshStandardMaterial({
      color:
        showUnderlay && underlayTexture
          ? '#ffffff'
          : clayMode
          ? '#e7e5e0'
          : stylePreset.areaBg || '#f1f0ec',
      map: showUnderlay && underlayTexture ? underlayTexture : null,
      roughness: 0.9,
      metalness: 0.02,
    });
    const terrainMesh = new THREE.Mesh(terrainGeom, terrainMat);
    terrainMesh.receiveShadow = true;
    terrainMesh.name = '01_NGII_Terrain';
    group.add(terrainMesh);

    // 3-C. Cadastral Parcels (`지적도` 6 Thematic Color Modes + Parcel Borders!)
    if (layerVis.parcels && gis.parcels.length > 0) {
      const parcelBorderCoords: number[] = [];
      gis.parcels.forEach((p) => {
        if (!p.points || p.points.length < 3) return;
        const ring = clipToXZ(p.points.map((pt) => ({ x: p.x + pt.x, y: p.y + pt.y })));
        if (!ring) return;
        const isSel = selectedParcel?.id === p.id;
        const fillCss = getParcelColor(p);
        const parsed = parseCssColorToThree(fillCss, stylePreset.areaBg);

        if (isSel || (!clayMode && parsed.opacity > 0.02)) {
          const pGeom = drape(ring, isSel ? 0.35 : 0.12);
          const pMesh = new THREE.Mesh(
            pGeom,
            new THREE.MeshStandardMaterial({
              color: isSel ? new THREE.Color('#3b82f6') : parsed.color,
              transparent: true,
              opacity: isSel ? 0.55 : Math.min(0.75, parsed.opacity + 0.15),
              roughness: 0.85,
              side: THREE.DoubleSide,
              polygonOffset: true,
              polygonOffsetFactor: -2,
              polygonOffsetUnits: -2,
            })
          );
          pMesh.receiveShadow = true;
          group.add(pMesh);
        }

        for (let i = 0; i < ring.length; i++) {
          const next = (i + 1) % ring.length;
          parcelBorderCoords.push(
            ring[i][0],
            terrainHeightAt(ring[i][0], ring[i][1]) + 0.18,
            ring[i][1],
            ring[next][0],
            terrainHeightAt(ring[next][0], ring[next][1]) + 0.18,
            ring[next][1]
          );
        }
      });

      if (parcelBorderCoords.length > 0) {
        const pbGeom = new THREE.BufferGeometry();
        pbGeom.setAttribute(
          'position',
          new THREE.Float32BufferAttribute(parcelBorderCoords, 3)
        );
        group.add(
          new THREE.LineSegments(
            pbGeom,
            new THREE.LineBasicMaterial({
              color: isDarkStyle ? '#64748b' : '#78716c',
              transparent: true,
              opacity: 0.45,
            })
          )
        );
      }
    }

    // 3-D. 3D Topographic Contour Lines
    if (layerVis.contours) {
      const contours = extractDemContourLines(gis.elevation);
      if (contours.length > 0) {
        const lineCoords: number[] = [];
        contours.forEach((cl) => {
          cl.segments.forEach(([a, b]) => {
            if (!isInsideAreaBoundary(a.x, a.y, areaShape, 328) || !isInsideAreaBoundary(b.x, b.y, areaShape, 328)) return;
            const [ax, az] = toXZ(a.x, a.y);
            const [bx, bz] = toXZ(b.x, b.y);
            const y = cl.relElevMeters + 0.16;
            lineCoords.push(ax, y, az, bx, y, bz);
          });
        });
        if (lineCoords.length > 0) {
          const cGeom = new THREE.BufferGeometry();
          cGeom.setAttribute(
            'position',
            new THREE.Float32BufferAttribute(lineCoords, 3)
          );
          group.add(
            new THREE.LineSegments(
              cGeom,
              new THREE.LineBasicMaterial({
                color: clayMode ? '#78716c' : stylePreset.contourColor,
                transparent: true,
                opacity: 0.65,
              })
            )
          );
        }
      }
    }

    // 3-E. Surveyed Road Polygons & Road Centerlines
    if (layerVis.roadPolygons) {
      const roadMat = new THREE.MeshStandardMaterial({
        color: clayMode ? '#d4d4d0' : stylePreset.roadFill,
        roughness: 0.9,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      });
      gis.roadPolygons.forEach((rp) => {
        if (!rp.points || rp.points.length < 3) return;
        const ring = clipToXZ(rp.points.map((pt) => ({ x: rp.x + pt.x, y: rp.y + pt.y })));
        if (!ring) return;
        const rGeom = drape(ring, 0.2);
        const rMesh = new THREE.Mesh(rGeom, roadMat);
        rMesh.receiveShadow = true;
        group.add(rMesh);
      });
    }

    if (layerVis.roadCenterlines && gis.roads.length > 0) {
      const rcCoords: number[] = [];
      gis.roads.forEach((r) => {
        if (!r.points || r.points.length < 2) return;
        for (let i = 0; i < r.points.length - 1; i++) {
          const p0 = r.points[i];
          const p1 = r.points[i + 1];
          if (!isInsideAreaBoundary(p0.x, p0.y, areaShape, 328) || !isInsideAreaBoundary(p1.x, p1.y, areaShape, 328)) continue;
          const [x0, z0] = toXZ(p0.x, p0.y);
          const [x1, z1] = toXZ(p1.x, p1.y);
          const y0 = terrainHeightAt(x0, z0) + 0.3;
          const y1 = terrainHeightAt(x1, z1) + 0.3;
          rcCoords.push(x0, y0, z0, x1, y1, z1);
        }
      });
      if (rcCoords.length > 0) {
        const rcGeom = new THREE.BufferGeometry();
        rcGeom.setAttribute(
          'position',
          new THREE.Float32BufferAttribute(rcCoords, 3)
        );
        group.add(
          new THREE.LineSegments(
            rcGeom,
            new THREE.LineBasicMaterial({
              color: stylePreset.roadStroke || '#6b7280',
              transparent: true,
              opacity: 0.75,
            })
          )
        );
      }
    }

    // 3-F. Greens & Water
    if (layerVis.greens || layerVis.water) {
      gis.greens.forEach((g) => {
        if (g.kind === 'water' && !layerVis.water) return;
        if (g.kind !== 'water' && !layerVis.greens) return;
        if (!g.points || g.points.length < 3) return;
        const ring = clipToXZ(g.points.map((pt) => ({ x: g.x + pt.x, y: g.y + pt.y })));
        if (!ring) return;
        const gGeom = drape(ring, 0.24);
        const gMesh = new THREE.Mesh(
          gGeom,
          new THREE.MeshStandardMaterial({
            color:
              g.kind === 'water'
                ? clayMode
                  ? '#cbd5e1'
                  : stylePreset.waterFill
                : clayMode
                ? '#d9e2d5'
                : stylePreset.greenFill,
            roughness: g.kind === 'water' ? 0.35 : 0.85,
            side: THREE.DoubleSide,
            polygonOffset: true,
            polygonOffsetFactor: -2.5,
            polygonOffsetUnits: -2.5,
          })
        );
        gMesh.receiveShadow = true;
        group.add(gMesh);
      });
    }

    // 3-G. Environmental Analysis 3D Heatmap Grid & 360° Viewshed Fan!
    if (activeEnvId !== 'none' && envCells.length > 0) {
      envCells.forEach((cell) => {
        if (!isInsideAreaBoundary(cell.x, cell.y, areaShape, 326)) return;
        const baseY = sampleElevM(cell.x, cell.y);
        const wM = (cell.w / pxPerM) * 0.96;
        const hM = (cell.h / pxPerM) * 0.96;
        const [cxM, czM] = toXZ(cell.x + cell.w * 0.5, cell.y + cell.h * 0.5);
        const cGeom = new THREE.BoxGeometry(wM, 0.25, hM);
        cGeom.translate(cxM, baseY + 0.42, czM);
        const parsed = parseCssColorToThree(cell.color, '#fbbf24');
        const cMesh = new THREE.Mesh(
          cGeom,
          new THREE.MeshBasicMaterial({
            color: parsed.color,
            transparent: true,
            opacity: 0.62,
          })
        );
        group.add(cMesh);
      });
    }

    if (activeEnvId === 'env_view' && viewshedPoints.length >= 3) {
      const siteBase = sampleElevM(activeSiteOffset.x, activeSiteOffset.y);
      const vRing = clipToXZ(viewshedPoints) || viewshedPoints.map((pt) => toXZ(pt.x, pt.y));
      const vGeom = buildExtrudedPrismGeometry(
        vRing,
        siteBase + 0.5,
        siteBase + 0.9
      );
      group.add(
        new THREE.Mesh(
          vGeom,
          new THREE.MeshBasicMaterial({
            color: '#10b981',
            transparent: true,
            opacity: 0.34,
          })
        )
      );
    }

    // 3-H. Context Buildings (with Explode Floor Mode, Shadows, Edges & Roof Beacons)
    if (layerVis.buildings) {
      const edgeMatDefault = new THREE.LineBasicMaterial({
        color: isDarkStyle ? '#cbd5e1' : '#334155',
        transparent: true,
        opacity: isDarkStyle ? 0.42 : 0.16,
      });
      const edgeMatSelected = new THREE.LineBasicMaterial({ color: '#dc2626' });
      const edgeMatInfringed = new THREE.LineBasicMaterial({ color: '#ea580c' });

      gis.buildings.forEach((b) => {
        const hM = Math.max(3.2, b.heightMeters || b.floors * 3.3);
        const pts =
          b.points && b.points.length >= 3
            ? b.points
            : [
                { x: -b.w / 2, y: -b.h / 2 },
                { x: b.w / 2, y: -b.h / 2 },
                { x: b.w / 2, y: b.h / 2 },
                { x: -b.w / 2, y: b.h / 2 },
              ];
        const ring = clipToXZ(pts.map((pt) => ({ x: b.x + pt.x, y: b.y + pt.y })));
        if (!ring) return;
        // 경사지: 바닥은 외곽선 아래 가장 낮은 땅에 맞춰 떠 보이지 않게 하고,
        // 높이는 건물 중심의 땅에서부터 잰다
        const [bcx, bcz] = toXZ(b.x, b.y);
        const groundMin = Math.min(...ring.map(([x, z]) => terrainHeightAt(x, z)));
        const baseY = groundMin - 0.1;
        const topY = Math.max(groundMin + 3, terrainHeightAt(bcx, bcz) + hM);

        const isSel = selectedBuilding?.id === b.id;
        const impact =
          enableNewMass && highlightSolarImpact
            ? solarImpactByBldg[b.id]
            : undefined;
        const isInfringed = Boolean(impact?.isNewlyInfringed);

        const baseHex = isSel
          ? '#fca5a5'
          : isInfringed
          ? '#fdba74'
          : clayMode
          ? '#fafaf9'
          : getBuildingColor(b);

        const bMat = new THREE.MeshStandardMaterial({
          color: baseHex,
          roughness: 0.78,
          metalness: 0.04,
        });

        if (effectiveExplode) {
          const flCount = Math.min(15, Math.max(1, b.floors));
          for (let f = 0; f < flCount; f++) {
            const y0 = baseY + f * (3.1 + explodeGapM);
            const slabGeom = buildExtrudedPrismGeometry(ring, y0, y0 + 2.5);
            const slabMesh = new THREE.Mesh(slabGeom, bMat);
            slabMesh.castShadow = true;
            slabMesh.receiveShadow = true;
            bldgMeshesRef.current.set(slabMesh, b);
            group.add(slabMesh);
          }
        } else {
          const bGeom = buildExtrudedPrismGeometry(ring, baseY, topY);
          const bMesh = new THREE.Mesh(bGeom, bMat);
          bMesh.castShadow = true;
          bMesh.receiveShadow = true;
          bMesh.name = `Bldg_${b.id}`;
          bldgMeshesRef.current.set(bMesh, b);
          group.add(bMesh);

          if (showEdges || isSel || isInfringed) {
            const edges = new THREE.EdgesGeometry(bGeom, 25);
            const line = new THREE.LineSegments(
              edges,
              isSel
                ? edgeMatSelected
                : isInfringed
                ? edgeMatInfringed
                : edgeMatDefault
            );
            group.add(line);
          }
        }
      });
    }

    // 3-I. Transit Stops & Commercial/Amenity 3D Pins
    if (layerVis.transitPois && gis.transits.length > 0) {
      // 지도 핀 모양(아래로 뾰족한 물방울 + 흰 점) — 공+기둥은 가로수처럼 보여서 바꿈
      // 버스 = 파랑, 지하철·철도역 = 보라(조금 더 큼)
      const pinMats = {
        bus: new THREE.MeshStandardMaterial({ color: '#1d4ed8', roughness: 0.45 }),
        subway: new THREE.MeshStandardMaterial({ color: '#7c3aed', roughness: 0.45 }),
      };
      const dotMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
      gis.transits.forEach((st) => {
        if (!isInsideAreaBoundary(st.x, st.y, areaShape, 326)) return;
        const [sx, sz] = toXZ(st.x, st.y);
        const by = terrainHeightAt(sx, sz);
        const isSub = st.kind === 'subway';
        const r = isSub ? 3.4 : 2.7;
        const tipH = r * 2.4; // 뾰족한 아랫부분 높이
        const lift = 0.2;
        const cone = new THREE.ConeGeometry(r * 0.86, tipH, 20, 1, true);
        cone.rotateX(Math.PI);
        cone.translate(sx, by + lift + tipH / 2, sz);
        const head = new THREE.SphereGeometry(r, 20, 16);
        head.translate(sx, by + lift + tipH, sz);
        const mat = isSub ? pinMats.subway : pinMats.bus;
        const coneMesh = new THREE.Mesh(cone, mat);
        const headMesh = new THREE.Mesh(head, mat);
        coneMesh.castShadow = headMesh.castShadow = true;
        coneMesh.name = headMesh.name = isSub ? 'Transit_Subway' : 'Transit_Bus';
        group.add(coneMesh, headMesh);
        // 흰 점: 어느 방향에서 봐도 보이게 머리보다 살짝 큰 위치에 작은 구 대신 고리
        const ring = new THREE.TorusGeometry(r * 0.45, r * 0.16, 8, 24);
        ring.rotateX(Math.PI / 2);
        ring.translate(sx, by + lift + tipH + r * 0.92, sz);
        group.add(new THREE.Mesh(ring, dotMat));
        // 땅에 닿는 곳 표시(작은 원판)
        const foot = new THREE.CircleGeometry(r * 0.7, 20);
        foot.rotateX(-Math.PI / 2);
        foot.translate(sx, by + 0.35, sz);
        group.add(
          new THREE.Mesh(
            foot,
            new THREE.MeshBasicMaterial({ color: isSub ? '#7c3aed' : '#1d4ed8', transparent: true, opacity: 0.35, depthWrite: false })
          )
        );
      });
    }

    if (layerVis.commercialPois && gis.poiNodes.length > 0) {
      gis.poiNodes.slice(0, 80).forEach((poi) => {
        if (!isInsideAreaBoundary(poi.x, poi.y, areaShape, 326)) return;
        const [px, pz] = toXZ(poi.x, poi.y);
        const by = sampleElevM(poi.x, poi.y);
        const pinGeom = new THREE.ConeGeometry(1.8, 5.5, 8);
        pinGeom.rotateX(Math.PI);
        pinGeom.translate(px, by + 5, pz);
        group.add(
          new THREE.Mesh(
            pinGeom,
            new THREE.MeshStandardMaterial({ color: '#f59e0b' })
          )
        );
      });
    }

    // 3-J. Target Site Parcel Pad
    const siteBaseY = sampleElevM(activeSiteOffset.x, activeSiteOffset.y);
    if (layerVis.siteBoundary && activeSitePolygon.length >= 3) {
      const siteRing = activeSitePolygon.map((pt) =>
        toXZ(activeSiteOffset.x + pt.x, activeSiteOffset.y + pt.y)
      );
      const siteGeom = buildExtrudedPrismGeometry(
        siteRing,
        siteBaseY + 0.1,
        siteBaseY + 0.65
      );
      const siteMesh = new THREE.Mesh(
        siteGeom,
        new THREE.MeshStandardMaterial({
          color: '#dc2626',
          roughness: 0.6,
          transparent: true,
          opacity: 0.45,
        })
      );
      siteMesh.receiveShadow = true;
      siteMesh.name = '03_Target_Site_Parcel';
      group.add(siteMesh);

      const siteEdges = new THREE.EdgesGeometry(siteGeom, 15);
      group.add(
        new THREE.LineSegments(
          siteEdges,
          new THREE.LineBasicMaterial({ color: '#b91c1c' })
        )
      );
    }

    // 3-K. Proposed New Architectural Mass (All 5 Typologies + Explode Support!)
    if (enableNewMass && massParts.length > 0) {
      massParts.forEach((part) => {
        const ring = part.points.map((pt) =>
          toXZ(activeSiteOffset.x + pt.x, activeSiteOffset.y + pt.y)
        );
        // 계획 매스는 불투명한 진홍색 + 약한 자체발광 — 주변 용도색(산호색 상업 등)과 확실히 구분
        const roleColor =
          part.role === 'podium'
            ? '#f43f5e'
            : part.role === 'terrace'
            ? '#e11d48'
            : '#d0103a';
        const pMat = new THREE.MeshStandardMaterial({
          color: roleColor,
          roughness: 0.45,
          metalness: 0.05,
          emissive: new THREE.Color(roleColor),
          emissiveIntensity: 0.22,
        });

        if (effectiveExplode && part.floorsCount > 1) {
          const flH = (part.zTopM - part.zBaseM) / part.floorsCount;
          for (let f = 0; f < part.floorsCount; f++) {
            const y0 = siteBaseY + 0.65 + part.zBaseM + f * (flH + explodeGapM);
            const fGeom = buildExtrudedPrismGeometry(ring, y0, y0 + flH * 0.82);
            const fMesh = new THREE.Mesh(fGeom, pMat);
            fMesh.castShadow = true;
            fMesh.receiveShadow = true;
            group.add(fMesh);
          }
        } else {
          const y0 = siteBaseY + 0.65 + part.zBaseM;
          const y1 = siteBaseY + 0.65 + part.zTopM;
          const pGeom = buildExtrudedPrismGeometry(ring, y0, y1);
          const pMesh = new THREE.Mesh(pGeom, pMat);
          pMesh.castShadow = true;
          pMesh.receiveShadow = true;
          pMesh.name = `04_Proposed_${part.id}`;
          group.add(pMesh);

          const pEdges = new THREE.EdgesGeometry(pGeom, 15);
          group.add(
            new THREE.LineSegments(
              pEdges,
              new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.85 })
            )
          );
        }
      });

      // Legal Max Envelope Wireframe
      if (showLegalEnvelope && legalEnvelopeFloors && activeSitePolygon.length >= 3) {
        const envScale = Math.max(0.3, 1 - legalEnvelopeSetbackRatio);
        const northY = Math.min(...activeSitePolygon.map((p) => p.y));
        const southY = Math.max(...activeSitePolygon.map((p) => p.y));
        const depthPx = Math.max(12, southY - northY);

        for (let f = 0; f < legalEnvelopeFloors; f++) {
          const z0 = f * 3.5;
          const z1 = (f + 1) * 3.5;
          const reqSetbackM = !legalEnvelopeSunCut
            ? 0
            : z1 <= 10
            ? 1.5
            : z1 * 0.5;
          const cutPx = Math.max(0, reqSetbackM * pxPerM);
          const cutNorthY = Math.min(
            southY - depthPx * 0.2,
            northY * envScale + cutPx
          );
          const envRing = activeSitePolygon.map((p) =>
            toXZ(
              activeSiteOffset.x + p.x * envScale,
              activeSiteOffset.y +
                (p.y * envScale < cutNorthY ? cutNorthY : p.y * envScale)
            )
          );
          const envGeom = buildExtrudedPrismGeometry(
            envRing,
            siteBaseY + 0.65 + z0,
            siteBaseY + 0.65 + z1
          );
          const envEdges = new THREE.EdgesGeometry(envGeom, 20);
          group.add(
            new THREE.LineSegments(
              envEdges,
              new THREE.LineBasicMaterial({
                color: '#2563eb',
                transparent: true,
                opacity: 0.55,
              })
            )
          );
        }
      }

      // North Solar Slant Plane
      if (showNorthSlant && activeSitePolygon.length >= 3) {
        let minX = Infinity,
          maxX = -Infinity,
          minY = Infinity;
        activeSitePolygon.forEach((p) => {
          if (p.x < minX) minX = p.x;
          if (p.x > maxX) maxX = p.x;
          if (p.y < minY) minY = p.y;
        });
        const [wx0, wzNorth] = toXZ(
          activeSiteOffset.x + minX - 8,
          activeSiteOffset.y + minY
        );
        const [wx1] = toXZ(
          activeSiteOffset.x + maxX + 8,
          activeSiteOffset.y + minY
        );
        const slantTopH = 36;
        const slantGeom = new THREE.BufferGeometry();
        const sVerts = new Float32Array([
          wx0,
          siteBaseY + 10,
          wzNorth + 1.5,
          wx1,
          siteBaseY + 10,
          wzNorth + 1.5,
          wx1,
          siteBaseY + slantTopH,
          wzNorth + slantTopH * 0.5,
          wx0,
          siteBaseY + 10,
          wzNorth + 1.5,
          wx1,
          siteBaseY + slantTopH,
          wzNorth + slantTopH * 0.5,
          wx0,
          siteBaseY + slantTopH,
          wzNorth + slantTopH * 0.5,
        ]);
        slantGeom.setAttribute('position', new THREE.BufferAttribute(sVerts, 3));
        slantGeom.computeVertexNormals();
        group.add(
          new THREE.Mesh(
            slantGeom,
            new THREE.MeshBasicMaterial({
              color: '#f59e0b',
              transparent: true,
              opacity: 0.28,
              side: THREE.DoubleSide,
            })
          )
        );
      }
    }

    // 3-L. 3D Solar Sky-Dome Arcs & Sun Sphere (Shown when `periodMode === 'year'` or `activeEnvId === 'env_sun'`)
    if (periodMode === 'year' || periodMode === 'month' || activeEnvId === 'env_sun') {
      const domeR = halfSpanM * 0.92;
      const arcs: { m: number; d: number; col: string }[] =
        periodMode === 'month'
          ? [{ m: solarMonth, d: 21, col: '#f59e0b' }]
          : [
              { m: 6, d: 21, col: '#ef4444' }, // 하지
              { m: 3, d: 21, col: '#10b981' }, // 춘추분
              { m: 12, d: 22, col: '#3b82f6' }, // 동지
            ];

      arcs.forEach((arc) => {
        const arcPts: THREE.Vector3[] = [];
        for (let hr = 5.5; hr <= 19.5; hr += 0.25) {
          const sp = computeSolarPosition(lat, arc.m, arc.d, hr);
          if (sp.altitudeDeg <= 1) continue;
          const altR = (sp.altitudeDeg * Math.PI) / 180;
          const azR = (sp.azimuthDeg * Math.PI) / 180;
          arcPts.push(
            new THREE.Vector3(
              Math.sin(azR) * Math.cos(altR) * domeR,
              Math.sin(altR) * domeR,
              -Math.cos(azR) * Math.cos(altR) * domeR
            )
          );
        }
        if (arcPts.length >= 2) {
          const lineGeom = new THREE.BufferGeometry().setFromPoints(arcPts);
          group.add(
            new THREE.Line(
              lineGeom,
              new THREE.LineBasicMaterial({ color: arc.col })
            )
          );
        }
      });

      // Glowing Sun Orb at current solar date/hour
      if (isDaylight && solarAltitudeDeg > 1) {
        const curSp = computeSolarPosition(lat, solarMonth, solarDay, solarHour);
        const altR = (curSp.altitudeDeg * Math.PI) / 180;
        const azR = (curSp.azimuthDeg * Math.PI) / 180;
        const sx = Math.sin(azR) * Math.cos(altR) * domeR;
        const sy = Math.sin(altR) * domeR;
        const sz = -Math.cos(azR) * Math.cos(altR) * domeR;
        const orbGeom = new THREE.SphereGeometry(6.5, 18, 18);
        orbGeom.translate(sx, sy, sz);
        group.add(
          new THREE.Mesh(
            orbGeom,
            new THREE.MeshBasicMaterial({ color: '#fbbf24' })
          )
        );
        const rayGeom = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(sx, sy, sz),
          new THREE.Vector3(
            activeSiteOffset.x / pxPerM,
            siteBaseY + 2,
            activeSiteOffset.y / pxPerM
          ),
        ]);
        group.add(
          new THREE.Line(
            rayGeom,
            new THREE.LineBasicMaterial({
              color: '#f59e0b',
              transparent: true,
              opacity: 0.75,
            })
          )
        );
      }
    }

    // 3-M. 3D Section Cut Plane `A ─── A'` (when `[단면]` tab or `sectionLine` layer is active)
    if (showSectionCut || layerVis.sectionLine) {
      const cutGeom = new THREE.PlaneGeometry(spanMeters * 0.96, 65);
      cutGeom.translate(0, 28, 0);
      cutGeom.rotateY(-(sectionAngleDeg * Math.PI) / 180);
      const cutMesh = new THREE.Mesh(
        cutGeom,
        new THREE.MeshBasicMaterial({
          color: '#dc2626',
          transparent: true,
          opacity: 0.2,
          side: THREE.DoubleSide,
        })
      );
      group.add(cutMesh);
      const cutEdges = new THREE.EdgesGeometry(cutGeom);
      group.add(
        new THREE.LineSegments(
          cutEdges,
          new THREE.LineBasicMaterial({ color: '#dc2626' })
        )
      );
    }
  }, [
    gis,
    lat,
    areaShape,
    stylePreset,
    showUnderlay,
    underlayTexture,
    layerVis,
    periodMode,
    solarMonth,
    solarDay,
    solarHour,
    solarAltitudeDeg,
    isDaylight,
    clayMode,
    effectiveExplode,
    showEdges,
    explodeGapM,
    enableNewMass,
    massParts,
    showNorthSlant,
    showLegalEnvelope,
    legalEnvelopeFloors,
    legalEnvelopeSetbackRatio,
    legalEnvelopeSunCut,
    activeSitePolygon,
    activeSiteOffset,
    selectedBuilding,
    selectedParcel,
    highlightSolarImpact,
    solarImpactByBldg,
    activeEnvId,
    envCells,
    viewshedPoints,
    showSectionCut,
    sectionAngleDeg,
    getBuildingColor,
    getParcelColor,
  ]);

  // 카메라는 캔버스 중심이 아니라 '대지 중심'을 바라본다 — 처음 열었을 때 대지가 앞 건물에 가리지 않도록 약간 높은 각도
  const siteCenterM = {
    x: (activeSiteOffset?.x || 0) / Math.max(0.8, gis.pxPerMeter || 1.8),
    z: (activeSiteOffset?.y || 0) / Math.max(0.8, gis.pxPerMeter || 1.8),
  };
  const setCameraPreset = (preset: 'se' | 'sw' | 'north' | 'bird' | 'street' | 'overview') => {
    const cam = cameraRef.current;
    const ctrl = controlsRef.current;
    if (!cam || !ctrl) return;
    const { x: cx, z: cz } = siteCenterM;
    ctrl.target.set(cx, 8, cz);
    if (preset === 'overview') {
      // 분석 원판 전체를 비스듬히 — 모형 사진 같은 전경
      // 실제 원판 반지름(330px ÷ px/m)에 맞춰 — 반경 숫자로 잡으면 작은 범위에서 모형이 너무 작게 보임
      const R = Math.max(40, (330 / Math.max(0.8, gis.pxPerMeter || 1.8)) * 1.05);
      const vHalf = ((cam.fov / 2) * Math.PI) / 180;
      const hHalf = Math.atan(Math.tan(vHalf) * cam.aspect);
      const dist = (R * 1.12) / Math.tan(Math.min(vHalf, hHalf));
      const dir = new THREE.Vector3(0.55, 0.62, 0.78).normalize();
      ctrl.target.set(0, -10, 0);
      cam.position.set(dir.x * dist, dir.y * dist, dir.z * dist);
      ctrl.update();
      return;
    }
    if (preset === 'se') cam.position.set(cx + 140, 185, cz + 165);
    else if (preset === 'sw') cam.position.set(cx - 140, 185, cz + 165);
    else if (preset === 'north') cam.position.set(cx, 175, cz - 240);
    else if (preset === 'bird') cam.position.set(cx + 40, 380, cz + 80);
    else if (preset === 'street') {
      ctrl.target.set(cx, 14, cz);
      cam.position.set(cx + 68, 9, cz + 82);
    }
    ctrl.update();
  };
  const framedSiteKeyRef = useRef<string>('');
  useEffect(() => {
    const key = `${lat.toFixed(5)}|${Math.round(siteCenterM.x)}|${Math.round(siteCenterM.z)}`;
    if (framedSiteKeyRef.current === key) return;
    framedSiteKeyRef.current = key;
    setCameraPreset('se');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lat, siteCenterM.x, siteCenterM.z]);

  const handleExportGlb = () => {
    const group = modelGroupRef.current;
    if (!group) return;
    setIsExportingGlb(true);
    const exporter = new GLTFExporter();
    exporter.parse(
      group,
      (result) => {
        setIsExportingGlb(false);
        if (result instanceof ArrayBuffer) {
          const blob = new Blob([result], { type: 'model/gltf-binary' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `LCB-SITE-WebGL-Model-${radiusMeters}m.glb`;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          URL.revokeObjectURL(url);
        }
      },
      () => setIsExportingGlb(false),
      { binary: true }
    );
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    pointerDownRef.current = { x: e.clientX, y: e.clientY };
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const dist = Math.hypot(
      e.clientX - pointerDownRef.current.x,
      e.clientY - pointerDownRef.current.y
    );
    if (dist > 5) return;

    const container = mountRef.current;
    const camera = cameraRef.current;
    const group = modelGroupRef.current;
    if (!container || !camera || !group) return;

    const rect = container.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1
    );
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(ndc, camera);

    if (!e.shiftKey) {
      const bldgMeshes = Array.from(bldgMeshesRef.current.keys());
      const hits = raycaster.intersectObjects(bldgMeshes, false);
      if (hits.length > 0) {
        const hitBldg = bldgMeshesRef.current.get(hits[0].object);
        if (hitBldg) {
          onSelectBuilding(hitBldg);
          return;
        }
      }
    }

    if (onSelectParcel) {
      const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
      const hitPt = new THREE.Vector3();
      if (raycaster.ray.intersectPlane(groundPlane, hitPt)) {
        const pxPerM = Math.max(0.8, gis.pxPerMeter || 1.8);
        const clickXPx = hitPt.x * pxPerM;
        const clickYPx = hitPt.z * pxPerM;
        for (const p of gis.parcels) {
          if (!p.points || p.points.length < 3) continue;
          let inside = false;
          const lx = clickXPx - p.x;
          const ly = clickYPx - p.y;
          for (
            let i = 0, j = p.points.length - 1;
            i < p.points.length;
            j = i++
          ) {
            const xi = p.points[i].x,
              yi = p.points[i].y;
            const xj = p.points[j].x,
              yj = p.points[j].y;
            const intersect =
              yi > ly !== yj > ly &&
              lx < ((xj - xi) * (ly - yi)) / (yj - yi + 1e-9) + xi;
            if (intersect) inside = !inside;
          }
          if (inside) {
            onSelectParcel(p, e.shiftKey);
            break;
          }
        }
      }
    }
  };

  return (
    <div className="relative w-[760px] max-w-full h-[720px] max-h-[calc(100vh-7.5rem)] bg-neutral-900 border border-neutral-800 shadow-2xl overflow-hidden">
      {/* Top Floating WebGL Controls Bar */}
      <div className="absolute top-2.5 left-2.5 right-2.5 z-10 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
        <div className="flex items-center gap-1 bg-neutral-950/90 border border-neutral-700 p-1 pointer-events-auto text-[11px]">
          <span className="px-2 py-0.5 bg-emerald-600 text-white font-black text-[10px]">
            실시간 그림자
          </span>
          <button
            onClick={() => setClayMode((v) => !v)}
            className={`px-2 py-0.5 font-bold ${
              clayMode
                ? 'bg-white text-neutral-950'
                : 'bg-neutral-800 text-neutral-300 hover:text-white'
            }`}
          >
            {clayMode ? '백색 클레이' : '주제도·스타일 색'}
          </button>
          <button
            onClick={() => setLocalExplode((v) => !v)}
            className={`px-2 py-0.5 font-bold ${
              effectiveExplode
                ? 'bg-amber-400 text-neutral-950'
                : 'bg-neutral-800 text-neutral-300 hover:text-white'
            }`}
            title="WebGL 상태에서 모든 건물을 층별 슬래브로 수직 분리합니다"
          >
            층분해 {effectiveExplode ? '켬' : '끔'}
          </button>
          <button
            onClick={() => setShowEdges((v) => !v)}
            className={`px-2 py-0.5 font-bold ${
              showEdges
                ? 'bg-neutral-700 text-white'
                : 'bg-neutral-900 text-neutral-400'
            }`}
          >
            윤곽선 {showEdges ? '켬' : '끔'}
          </button>
          {onToggleTransit && (
            <button
              onClick={onToggleTransit}
              className={`px-2 py-0.5 font-bold ${
                layerVis.transitPois
                  ? 'bg-blue-700 text-white'
                  : 'bg-neutral-900 text-neutral-400'
              }`}
              title="버스정류장(파랑)·지하철역(보라) 핀을 켜고 끕니다"
            >
              정류장 {layerVis.transitPois ? '켬' : '끔'}
            </button>
          )}
        </div>

        <div className="flex items-center gap-1 bg-neutral-950/90 border border-neutral-700 p-1 pointer-events-auto text-[10px]">
          {(
            [
              ['overview', '전체'],
              ['se', '남동'],
              ['sw', '남서'],
              ['north', '북측일조'],
              ['bird', '조감'],
              ['street', '보행자뷰'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setCameraPreset(id)}
              className="px-1.5 py-0.5 bg-neutral-800 hover:bg-neutral-700 text-neutral-200 font-bold"
            >
              {label}
            </button>
          ))}
          <button
            onClick={handleExportGlb}
            disabled={isExportingGlb}
            className="ml-1 px-2 py-0.5 bg-amber-400 hover:bg-amber-300 text-neutral-950 font-black"
            title="트윈모션·엔스케이프·루미온·블렌더 직결 바이너리 3D .GLB 파일 저장"
          >
            {isExportingGlb ? '저장 중…' : 'GLB 저장'}
          </button>
        </div>
      </div>

      {/* Three.js Canvas Mount */}
      <div
        ref={mountRef}
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        className="w-full h-full cursor-grab active:cursor-grabbing"
      />
    </div>
  );
};

export default ThreeSiteViewport;
