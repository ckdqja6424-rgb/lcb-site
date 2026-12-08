import { GisPoint, RealSiteGisDataset, clipPolygonToCircle } from './realGisFetcher';
import { extractDemContourLines } from './archimapEngine';
import { MassVolumePart } from './koreanBuildingCodeEngine';
import { ShapeUtils, Vector2 } from 'three';

let cachedRhinoInstance: any = null;

async function getRhino3dm(): Promise<any> {
  if (cachedRhinoInstance) return cachedRhinoInstance;
  const mod: any = await import('rhino3dm');
  const initFn = mod.default || mod;

  // In browser, pre-fetch /rhino3dm.wasm as ArrayBuffer so Emscripten never touches node:fs or relative locateFile
  if (typeof window !== 'undefined' && typeof fetch === 'function') {
    const resp = await fetch('/rhino3dm.wasm');
    if (!resp.ok) {
      throw new Error(`rhino3dm.wasm 로드 실패 (${resp.status})`);
    }
    const wasmBinary = await resp.arrayBuffer();
    cachedRhinoInstance = await initFn({ wasmBinary });
    return cachedRhinoInstance;
  }

  cachedRhinoInstance = await initFn();
  return cachedRhinoInstance;
}

function addPrismMeshToRhinoDoc(
  rhino: any,
  doc: any,
  ringPtsMeters: [number, number][],
  zBaseM: number,
  zTopM: number,
  layerIndex: number,
  userStrings?: Record<string, string>
) {
  if (ringPtsMeters.length < 3) return;
  // 연달아 같은 점(1cm 이내)은 하나로 — 넓이 0인 면이 생겨 라이노에서 잘못된 메시가 됨
  const pts: [number, number][] = [];
  ringPtsMeters.forEach((p) => {
    const q = pts[pts.length - 1];
    if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) >= 0.01) pts.push(p);
  });
  if (
    pts.length > 3 &&
    Math.hypot(
      pts[0][0] - pts[pts.length - 1][0],
      pts[0][1] - pts[pts.length - 1][1]
    ) < 0.01
  ) {
    pts.pop();
  }
  const n = pts.length;
  if (n < 3) return;

  // 면마다 꼭짓점을 따로 둔다 — 공유하면 라이노가 모서리 법선을 평균내서
  // 상자가 원통처럼 둥글게 음영 처리됨
  const mesh = new rhino.Mesh();
  const V = mesh.vertices();
  const F = mesh.faces();
  let vi = 0;
  const addV = (x: number, y: number, z: number) => {
    V.add(x, y, z);
    return vi++;
  };
  // 외곽선 방향을 반시계로 맞춰 벽이 바깥을 보게
  let area2 = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    area2 += pts[i][0] * pts[j][1] - pts[j][0] * pts[i][1];
  }
  if (area2 < 0) pts.reverse();
  // 벽
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const a = addV(pts[i][0], pts[i][1], zBaseM);
    const b = addV(pts[j][0], pts[j][1], zBaseM);
    const c = addV(pts[j][0], pts[j][1], zTopM);
    const d = addV(pts[i][0], pts[i][1], zTopM);
    F.addQuadFace(a, b, c, d);
  }
  // 윗면·아랫면: 귀자르기 삼각분할 — 오목한 외곽선(ㄱ자 건물 등)도 바깥으로 면이 삐져나가지 않음
  const topStart = vi;
  pts.forEach(([x, y]) => addV(x, y, zTopM));
  const botStart = vi;
  pts.forEach(([x, y]) => addV(x, y, zBaseM));
  const tris = ShapeUtils.triangulateShape(pts.map(([x, y]) => new Vector2(x, y)), []);
  tris.forEach(([a, b, c]) => {
    const [ax, ay] = pts[a];
    const [bx, by] = pts[b];
    const [qx, qy] = pts[c];
    const ccw = (bx - ax) * (qy - ay) - (by - ay) * (qx - ax) >= 0;
    const [i1, i2] = ccw ? [b, c] : [c, b];
    F.addTriFace(topStart + a, topStart + i1, topStart + i2);
    F.addTriFace(botStart + a, botStart + i2, botStart + i1);
  });

  mesh.normals().computeNormals();
  mesh.compact();

  const attr = new rhino.ObjectAttributes();
  attr.layerIndex = layerIndex;
  if (userStrings) {
    Object.entries(userStrings).forEach(([k, v]) => {
      if (v) attr.setUserString(k, v);
    });
  }
  doc.objects().addMesh(mesh, attr);
  attr.delete?.();
  mesh.delete?.();
}

/** 지형 높이를 따라 깔리는 얇은 면(도로 등) — 긴 변은 잘게 나눠 굴곡을 따라가게 */
function addDrapedSurfaceToRhinoDoc(
  rhino: any,
  doc: any,
  ringPtsMeters: [number, number][],
  heightAt: (x: number, y: number) => number,
  offsetM: number,
  maxEdgeM: number,
  layerIndex: number,
  userStrings?: Record<string, string>
) {
  const pts: [number, number][] = [];
  ringPtsMeters.forEach((p) => {
    const q = pts[pts.length - 1];
    if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) >= 0.01) pts.push(p);
  });
  if (pts.length > 3 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 0.01) {
    pts.pop();
  }
  if (pts.length < 3) return;
  const tris = ShapeUtils.triangulateShape(pts.map(([x, y]) => new Vector2(x, y)), []);
  const mesh = new rhino.Mesh();
  // 같은 점은 한 꼭짓점으로 — 이웃 삼각형이 붙어 있는 한 장의 면이 되도록
  const index = new Map<string, number>();
  let count = 0;
  const vid = ([x, y]: [number, number]): number => {
    const key = `${x.toFixed(3)},${y.toFixed(3)}`;
    let i = index.get(key);
    if (i === undefined) {
      mesh.vertices().add(x, y, heightAt(x, y) + offsetM);
      i = count++;
      index.set(key, i);
    }
    return i;
  };
  const emit = (a: [number, number], b: [number, number], c: [number, number], depth: number) => {
    const ab = Math.hypot(a[0] - b[0], a[1] - b[1]);
    const bc = Math.hypot(b[0] - c[0], b[1] - c[1]);
    const ca = Math.hypot(c[0] - a[0], c[1] - a[1]);
    const longest = Math.max(ab, bc, ca);
    if (longest > maxEdgeM && depth < 9) {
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
    const ccw = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) >= 0;
    if (ccw) mesh.faces().addTriFace(vid(a), vid(b), vid(c));
    else mesh.faces().addTriFace(vid(a), vid(c), vid(b));
  };
  tris.forEach(([i, j, k]) => emit(pts[i], pts[j], pts[k], 0));
  if (count < 3) {
    mesh.delete?.();
    return;
  }
  mesh.normals().computeNormals();
  mesh.compact();
  const attr = new rhino.ObjectAttributes();
  attr.layerIndex = layerIndex;
  if (userStrings) {
    Object.entries(userStrings).forEach(([k, v]) => {
      if (v) attr.setUserString(k, v);
    });
  }
  doc.objects().addMesh(mesh, attr);
  attr.delete?.();
  mesh.delete?.();
}

/**
 * McNeel 공식 `rhino3dm` v8 WebAssembly 엔진으로 100% 정품 바이너리 Rhino 7/8 `.3dm` 파일 생성!
 */
export async function generateNativeRhino3dmBinary(
  gis: RealSiteGisDataset,
  options: {
    includeTerrain?: boolean;
    customSitePolygon?: GisPoint[];
    customSiteOffset?: GisPoint;
    massParts?: MassVolumePart[];
    enableNewMass?: boolean;
  } = {}
): Promise<Uint8Array> {
  const rhino = await getRhino3dm();
  const doc = new rhino.File3dm();
  doc.settings().modelUnitSystem = rhino.UnitSystem.Meters;
  // 렌더링 배경을 흰색으로 — 비워 두면 라이노 렌더 모드에서 자홍색 배경이 나옴
  try {
    const rs = doc.settings().renderSettings();
    rs.backgroundColorTop = { r: 255, g: 255, b: 255, a: 255 };
    rs.backgroundColorBottom = { r: 255, g: 255, b: 255, a: 255 };
    rs.ambientLight = { r: 70, g: 70, b: 70, a: 255 };
    // 하늘빛 조명 — 렌더 모드에서 그늘진 면도 부드럽게 보이게
    if (rs.skylight) rs.skylight.enabled = true;
  } catch (err) {
    console.warn('[3dm] 렌더 설정 실패', err);
  }

  const addLayer = (name: string, r: number, g: number, b: number): number => {
    const layer = new rhino.Layer();
    layer.name = name;
    layer.color = { r, g, b, a: 255 };
    const idx = doc.layers().add(layer);
    layer.delete?.();
    return idx;
  };

  const layerTerrain = addLayer('01_TERRAIN_DEM_MESH', 214, 211, 209);
  const layerContours = addLayer('02_TERRAIN_CONTOURS_3D', 120, 113, 108);
  const layerBldgs = addLayer('03_CONTEXT_BUILDINGS_3D', 235, 237, 240);
  const layerSite = addLayer('04_TARGET_SITE_PARCEL', 220, 38, 38);
  const layerNewMass = addLayer('05_PROPOSED_DESIGN_MASS', 239, 68, 68);
  const layerRoads = addLayer('06_SURVEYED_ROADS_3D', 156, 163, 175);
  const layerLabels = addLayer('07_BUILDING_TEXT_DOTS', 37, 99, 235);

  const pxPerM = Math.max(0.8, gis.pxPerMeter || 1.8);
  const minElev = gis.elevation.minElevM;
  // 원판(분석 범위) 반지름 — 이 밖으로 나가는 건물·도로·등고선은 잘라낸다
  const DISC_PX = 328;
  const clipRing = (pts: GisPoint[]): GisPoint[] =>
    pts.every((p) => Math.hypot(p.x, p.y) <= DISC_PX) ? pts : clipPolygonToCircle(pts, DISC_PX, 96);

  const sampleElevM = (xPx: number, yPx: number): number => {
    if (
      options.includeTerrain === false ||
      !gis.elevation.isRealNgiiDem ||
      gis.elevation.cells.length === 0
    ) {
      return 0;
    }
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

  // Rhino coordinate convention: +X = East, +Y = North (-yPx / pxPerM), +Z = Up (meters)
  const toRhinoXY = (xPx: number, yPx: number): [number, number] => [
    +(xPx / pxPerM).toFixed(3),
    +(-yPx / pxPerM).toFixed(3),
  ];

  // 지형 메시와 같은 높이(격자 꼭짓점 사이 선형보간), 입력은 라이노 좌표(m)
  const gCols = gis.elevation.cols || 20;
  const gRows = gis.elevation.rows || 20;
  const gridH: number[] = [];
  for (let r = 0; r < gRows; r++) {
    for (let c = 0; c < gCols; c++) {
      gridH.push(sampleElevM(-330 + (c / (gCols - 1)) * 660, -330 + (r / (gRows - 1)) * 660));
    }
  }
  const groundAtM = (xM: number, yM: number): number => {
    const xPx = xM * pxPerM;
    const yPx = -yM * pxPerM;
    const u = Math.max(0, Math.min(gCols - 1, ((xPx + 330) / 660) * (gCols - 1)));
    const v = Math.max(0, Math.min(gRows - 1, ((yPx + 330) / 660) * (gRows - 1)));
    const c0 = Math.min(gCols - 2, Math.floor(u));
    const r0 = Math.min(gRows - 2, Math.floor(v));
    const fu = u - c0;
    const fv = v - r0;
    const h = (r: number, c: number) => gridH[r * gCols + c];
    return (h(r0, c0) * (1 - fu) + h(r0, c0 + 1) * fu) * (1 - fv) +
      (h(r0 + 1, c0) * (1 - fu) + h(r0 + 1, c0 + 1) * fu) * fv;
  };
  const drapeStepM = Math.max(2, 660 / pxPerM / (gCols - 1) / 2);

  // 1. 3D NGII DEM Terrain Surface Mesh
  if (options.includeTerrain !== false) {
    const cols = gis.elevation.cols || 20;
    const rows = gis.elevation.rows || 20;
    const tMesh = new rhino.Mesh();
    const vXY: [number, number][] = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        let xPx = -330 + (c / (cols - 1)) * 660;
        let yPx = -330 + (r / (rows - 1)) * 660;
        // 웹 3D와 같은 원판 모양 — 원 밖 꼭짓점은 원 둘레로 당김
        const rr = Math.hypot(xPx, yPx);
        if (rr > DISC_PX) {
          xPx = (xPx / rr) * DISC_PX;
          yPx = (yPx / rr) * DISC_PX;
        }
        const [rx, ry] = toRhinoXY(xPx, yPx);
        const rz = sampleElevM(xPx, yPx);
        tMesh.vertices().add(rx, ry, rz);
        vXY.push([rx, ry]);
      }
    }
    // 원 둘레로 당긴 꼭짓점끼리 겹치면 넓이 0인 면이 생김 → 겹친 점을 뺀 삼각형으로, 그래도 납작하면 생략
    const triArea = (a: number, b: number, c: number) =>
      Math.abs(
        (vXY[b][0] - vXY[a][0]) * (vXY[c][1] - vXY[a][1]) -
          (vXY[b][1] - vXY[a][1]) * (vXY[c][0] - vXY[a][0])
      ) / 2;
    const addFace = (quad: number[]) => {
      const uniq: number[] = [];
      quad.forEach((i) => {
        if (!uniq.some((j) => Math.hypot(vXY[i][0] - vXY[j][0], vXY[i][1] - vXY[j][1]) < 0.01)) uniq.push(i);
      });
      if (uniq.length === 4) {
        const a1 = triArea(uniq[0], uniq[1], uniq[2]);
        const a2 = triArea(uniq[0], uniq[2], uniq[3]);
        if (a1 > 0.01 && a2 > 0.01) tMesh.faces().addQuadFace(uniq[0], uniq[1], uniq[2], uniq[3]);
        else if (a1 > 0.01) tMesh.faces().addTriFace(uniq[0], uniq[1], uniq[2]);
        else if (a2 > 0.01) tMesh.faces().addTriFace(uniq[0], uniq[2], uniq[3]);
      } else if (uniq.length === 3 && triArea(uniq[0], uniq[1], uniq[2]) > 0.01) {
        tMesh.faces().addTriFace(uniq[0], uniq[1], uniq[2]);
      }
    };
    for (let r = 0; r < rows - 1; r++) {
      for (let c = 0; c < cols - 1; c++) {
        const i00 = r * cols + c;
        const i10 = i00 + 1;
        const i01 = i00 + cols;
        const i11 = i01 + 1;
        addFace([i00, i10, i11, i01]);
      }
    }
    tMesh.normals().computeNormals();
    tMesh.compact();
    const tAttr = new rhino.ObjectAttributes();
    tAttr.layerIndex = layerTerrain;
    tAttr.name = 'NGII_DEM_Terrain';
    doc.objects().addMesh(tMesh, tAttr);
    tAttr.delete?.();
    tMesh.delete?.();

    // 2. 3D Elevation Contour Lines (`addLine`)
    const contours = extractDemContourLines(gis.elevation);
    contours.forEach((cl) => {
      const cAttr = new rhino.ObjectAttributes();
      cAttr.layerIndex = layerContours;
      cAttr.setUserString('elevation_m', String(cl.elevMeters));
      cl.segments.forEach(([a, b]) => {
        if (Math.hypot(a.x, a.y) > DISC_PX || Math.hypot(b.x, b.y) > DISC_PX) return;
        const [ax, ay] = toRhinoXY(a.x, a.y);
        const [bx, by] = toRhinoXY(b.x, b.y);
        if (Math.hypot(bx - ax, by - ay) < 0.01) return;
        doc.objects().addLine(
          [ax, ay, cl.relElevMeters],
          [bx, by, cl.relElevMeters],
          cAttr
        );
      });
      cAttr.delete?.();
    });
  }

  // 3. Context Buildings + Roof TextDots (`3F · 근생`)
  gis.buildings.forEach((b) => {
    const hM = Math.max(3.0, b.heightMeters || b.floors * 3.3);
    const localPts =
      b.points && b.points.length >= 3
        ? b.points
        : [
            { x: -b.w / 2, y: -b.h / 2 },
            { x: b.w / 2, y: -b.h / 2 },
            { x: b.w / 2, y: b.h / 2 },
            { x: -b.w / 2, y: b.h / 2 },
          ];
    const clipped = clipRing(localPts.map((pt) => ({ x: b.x + pt.x, y: b.y + pt.y })));
    if (clipped.length < 3) return;
    const ringMeters = clipped.map((pt) => toRhinoXY(pt.x, pt.y));
    // 경사지: 바닥은 외곽선 아래 가장 낮은 땅(떠 보이지 않게), 높이는 건물 중심의 땅에서부터
    const [bcx, bcy] = toRhinoXY(b.x, b.y);
    const groundMin = Math.min(...ringMeters.map(([x, y]) => groundAtM(x, y)));
    const baseZ = groundMin - 0.1;
    const topZ = Math.max(groundMin + 3, groundAtM(bcx, bcy) + hM);
    addPrismMeshToRhinoDoc(rhino, doc, ringMeters, baseZ, topZ, layerBldgs, {
      building_name: b.name || '',
      use_name: b.useName || '',
      floors_above: String(b.floors || ''),
      height_m: String(hM),
      approval_year: b.year ? String(b.year) : '',
      structure: b.structureName || '',
    });

    if (b.floors >= 2 || b.name) {
      if (Math.hypot(b.x, b.y) <= DISC_PX) {
        const [bx, by] = toRhinoXY(b.x, b.y);
        const dAttr = new rhino.ObjectAttributes();
        dAttr.layerIndex = layerLabels;
        try {
          // rhino3dm: addTextDot(문자, [x,y,z], 속성) — 예전엔 TextDot 객체를 넘겨 모두 실패했었음
          doc.objects().addTextDot(`${b.name ? b.name + ' ' : ''}${b.floors}F`, [bx, by, topZ + 1.2], dAttr);
        } catch (err) {
          console.warn('[3dm] TextDot 추가 실패', err);
        }
        dAttr.delete?.();
      }
    }
  });

  // 4. Target Site Parcel Boundary Pad
  const effSitePoly = options.customSitePolygon || gis.targetParcelPolygon;
  const effSiteOff = options.customSiteOffset || gis.targetParcelOffset;
  const siteBaseZ = sampleElevM(effSiteOff.x, effSiteOff.y);
  if (effSitePoly.length >= 3) {
    const siteMeters = effSitePoly.map((pt) =>
      toRhinoXY(effSiteOff.x + pt.x, effSiteOff.y + pt.y)
    );
    addPrismMeshToRhinoDoc(
      rhino,
      doc,
      siteMeters,
      siteBaseZ,
      siteBaseZ + 0.5,
      layerSite,
      {
        role: 'TARGET_SITE_PARCEL',
        jibun: gis.targetJibun || '',
        area_sqm: String(gis.targetSiteAreaSqm || ''),
      }
    );
  }

  // 5. Proposed New Design Mass (All 5 Architectural Typologies!)
  if (options.enableNewMass && options.massParts && options.massParts.length > 0) {
    options.massParts.forEach((part) => {
      const partMeters = part.points.map((pt) =>
        toRhinoXY(effSiteOff.x + pt.x, effSiteOff.y + pt.y)
      );
      addPrismMeshToRhinoDoc(
        rhino,
        doc,
        partMeters,
        siteBaseZ + 0.5 + part.zBaseM,
        siteBaseZ + 0.5 + part.zTopM,
        layerNewMass,
        {
          part_label: part.label,
          floors_count: String(part.floorsCount),
          floor_area_sqm: String(part.floorAreaSqm),
          part_gfa_sqm: String(part.totalPartGfaSqm),
        }
      );
    });
  }

  // 6. Surveyed Road Surfaces
  gis.roadPolygons.forEach((rp) => {
    if (!rp.points || rp.points.length < 3) return;
    const rClipped = clipRing(rp.points.map((pt) => ({ x: rp.x + pt.x, y: rp.y + pt.y })));
    if (rClipped.length < 3) return;
    const rMeters = rClipped.map((pt) => toRhinoXY(pt.x, pt.y));
    addDrapedSurfaceToRhinoDoc(rhino, doc, rMeters, groundAtM, 0.15, drapeStepM, layerRoads, {
      road_type: 'NGII_ROADFACE',
    });
  });

  const bytes: Uint8Array = doc.toByteArray();
  doc.delete?.();
  return bytes;
}
