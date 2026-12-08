import { GisPoint, RealSiteGisDataset, clipPolygonToCircle } from './realGisFetcher';
import { extractDemContourLines } from './archimapEngine';
import { MassVolumePart } from './koreanBuildingCodeEngine';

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

  const mesh = new rhino.Mesh();
  // Bottom ring: 0..n-1, Top ring: n..2n-1
  for (let i = 0; i < n; i++) {
    mesh.vertices().add(pts[i][0], pts[i][1], zBaseM);
  }
  for (let i = 0; i < n; i++) {
    mesh.vertices().add(pts[i][0], pts[i][1], zTopM);
  }

  // Side quad faces (`addQuadFace` in rhino3dm v8)
  for (let i = 0; i < n; i++) {
    const next = (i + 1) % n;
    mesh.faces().addQuadFace(i, next, n + next, n + i);
  }

  // Top & Bottom centroid fan triangulation (`addTriFace` in rhino3dm v8)
  let cx = 0,
    cy = 0;
  pts.forEach(([x, y]) => {
    cx += x;
    cy += y;
  });
  cx /= n;
  cy /= n;

  const botCenterIdx = 2 * n;
  const topCenterIdx = 2 * n + 1;
  mesh.vertices().add(cx, cy, zBaseM);
  mesh.vertices().add(cx, cy, zTopM);

  for (let i = 0; i < n; i++) {
    const next = (i + 1) % n;
    mesh.faces().addTriFace(topCenterIdx, n + i, n + next);
    mesh.faces().addTriFace(botCenterIdx, next, i);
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

  // 1. 3D NGII DEM Terrain Surface Mesh
  if (options.includeTerrain !== false) {
    const cols = gis.elevation.cols || 20;
    const rows = gis.elevation.rows || 20;
    const tMesh = new rhino.Mesh();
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
      }
    }
    for (let r = 0; r < rows - 1; r++) {
      for (let c = 0; c < cols - 1; c++) {
        const i00 = r * cols + c;
        const i10 = i00 + 1;
        const i01 = i00 + cols;
        const i11 = i01 + 1;
        tMesh.faces().addQuadFace(i00, i10, i11, i01);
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
    const baseZ = sampleElevM(b.x, b.y);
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
    addPrismMeshToRhinoDoc(rhino, doc, ringMeters, baseZ, baseZ + hM, layerBldgs, {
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
          doc.objects().addTextDot(`${b.name ? b.name + ' ' : ''}${b.floors}F`, [bx, by, baseZ + hM + 1.2], dAttr);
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
    const rBase = sampleElevM(rp.x, rp.y);
    const rClipped = clipRing(rp.points.map((pt) => ({ x: rp.x + pt.x, y: rp.y + pt.y })));
    if (rClipped.length < 3) return;
    const rMeters = rClipped.map((pt) => toRhinoXY(pt.x, pt.y));
    addPrismMeshToRhinoDoc(rhino, doc, rMeters, rBase, rBase + 0.18, layerRoads, {
      road_type: 'NGII_ROADFACE',
    });
  });

  const bytes: Uint8Array = doc.toByteArray();
  doc.delete?.();
  return bytes;
}
