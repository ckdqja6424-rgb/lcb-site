import React, { Suspense, lazy, useEffect, useRef, useState, useCallback } from 'react';
import { fabric } from 'fabric';
import {
  BackgroundSettings,
  CustomElementProps,
  DiagramElementCategory,
  DiagramThemeId,
  DiagramToolType,
  ExportSettings,
  FabricDiagramObject,
  LayerItem,
  SiteCapturePayload,
} from './types/diagram';
import {
  DIAGRAM_THEMES,
  createCircleZone,
  createFlowArrow,
  createLandmarkPin,
  createNoiseSource,
  createNorthArrow,
  createPolygonZone,
  createSunPathArc,
  createTextLabel,
  createViewCone,
  createWindVector,
  rebuildDiagramElement,
} from './utils/diagramElements';
import {
  SITEDIA_PLATES,
  SiteDiaPlateId,
  SiteDiaPlateMeta,
  clearCanvasVectorObjects,
  exportLayeredPureVectorSvg,
  generateSiteDiaDxfContent,
  populatePureVectorPlateOnCanvas,
  ungroupSelectedFabricObject,
} from './utils/sitediaPlates';
import {
  fetchRealSiteGisData,
  setTargetAddressForCoord,
  subscribeCustomTargetParcels,
} from './utils/realGisFetcher';
import { stitchSatelliteUnderlayDataUrl } from './utils/vworldUnderlayStitcher';
import { TopBar } from './components/TopBar';
import { LandingPage } from './components/LandingPage';
import { LeftToolbar } from './components/LeftToolbar';
import { RightInspector } from './components/RightInspector';
import { SiteDiaPlateGrid } from './components/SiteDiaPlateGrid';

const MapModal = lazy(() =>
  import('./components/MapModal').then((m) => ({ default: m.MapModal }))
);
const ArchiMapStudio = lazy(() =>
  import('./components/ArchiMapStudio').then((m) => ({
    default: m.ArchiMapStudio,
  }))
);

function parseInitialUrlState() {
  const defaults = {
    lat: 37.5446,
    lng: 127.056,
    radius: 250 as 250 | 500 | 1000,
    addr: '서울특별시 성동구 성수동2가 315-71',
    view: 'plate-deck' as 'plate-deck' | 'editor' | 'archimap',
    fromLink: false,
  };
  if (typeof window === 'undefined') return defaults;
  try {
    const sp = new URLSearchParams(window.location.search);
    const lat = parseFloat(sp.get('lat') || '');
    const lng = parseFloat(sp.get('lng') || '');
    const rRaw = parseInt(sp.get('r') || '', 10);
    const addr = sp.get('addr')?.trim();
    const viewRaw = sp.get('view');
    return {
      lat: Number.isFinite(lat) && lat >= 32 && lat <= 39.5 ? lat : defaults.lat,
      lng: Number.isFinite(lng) && lng >= 124 && lng <= 132 ? lng : defaults.lng,
      radius: (rRaw === 500 || rRaw === 1000 ? rRaw : 250) as 250 | 500 | 1000,
      addr: addr || defaults.addr,
      // 공유 링크(좌표 포함)로 들어온 경우에만 바로 분석 화면을 보여 준다
      fromLink: Number.isFinite(lat) && Number.isFinite(lng),
      view:
        viewRaw === 'editor' || viewRaw === 'archimap' || viewRaw === 'plate-deck'
          ? viewRaw
          : defaults.view,
    };
  } catch {
    return defaults;
  }
}

const CANVAS_WIDTH = 1120;
const CANVAS_HEIGHT = 768;

const SERIALIZE_FIELDS = [
  'id',
  'diagramType',
  'diagramLabel',
  'customProps',
  'vectorLayer',
  'plateId',
  'isBackgroundSite',
  'isGridLine',
  'selectable',
  'evented',
];

export const App: React.FC = () => {
  const canvasElRef = useRef<HTMLCanvasElement | null>(null);
  const fabricRef = useRef<fabric.Canvas | null>(null);
  const bgImageRef = useRef<fabric.Image | null>(null);
  const gridGroupRef = useRef<fabric.Group | null>(null);

  const initUrl = useRef(parseInitialUrlState()).current;

  const [workspaceView, setWorkspaceView] = useState<
    'plate-deck' | 'editor' | 'archimap'
  >(initUrl.view);
  const [activePlateId, setActivePlateId] =
    useState<SiteDiaPlateId>('oma-axon-mass');
  const activePlateIdRef = useRef<SiteDiaPlateId>('oma-axon-mass');

  // Independent per-plate vector state store so each of the 12 plates has its own isolated layer state!
  const perPlateCanvasStateRef = useRef<
    Partial<Record<SiteDiaPlateId, string>>
  >({});

  const [showUnderlayMap, setShowUnderlayMap] = useState<boolean>(false);
  const [siteUnderlayDataUrl, setSiteUnderlayDataUrl] = useState<
    string | undefined
  >(undefined);

  const [projectName, setProjectName] = useState<string>(
    'LCB SITE // ARCHITECTURAL ANALYSIS'
  );
  const [siteCoords, setSiteCoords] = useState<{ lat: number; lng: number }>({
    lat: initUrl.lat,
    lng: initUrl.lng,
  });
  const [globalRadiusMeters, setGlobalRadiusMeters] = useState<250 | 500 | 1000>(
    initUrl.radius
  );
  const globalRadiusRef = useRef<250 | 500 | 1000>(250);
  globalRadiusRef.current = globalRadiusMeters;

  const [activeTheme, setActiveTheme] =
    useState<DiagramThemeId>('arch-monochrome');
  const activeThemeRef = useRef<DiagramThemeId>('arch-monochrome');

  // 처음 들어오면 대지 지정부터 (공유 링크로 들어온 경우는 바로 결과)
  // 처음 들어오면 소개 화면부터 (공유 링크로 들어오면 바로 분석 화면)
  const [showLanding, setShowLanding] = useState<boolean>(!initUrl.fromLink);
  const [isMapModalOpen, setIsMapModalOpen] = useState<boolean>(false);

  const [activeTool, setActiveTool] = useState<DiagramToolType>('select');
  const activeToolRef = useRef<DiagramToolType>('select');

  const [selectedObject, setSelectedObject] =
    useState<FabricDiagramObject | null>(null);
  const [layers, setLayers] = useState<LayerItem[]>([]);
  const [zoom, setZoom] = useState<number>(1);
  const editorMainRef = useRef<HTMLElement | null>(null);
  // 편집 영역 크기에 맞춰 캔버스 배율 자동 맞춤
  const fitZoom = useCallback(() => {
    const el = editorMainRef.current;
    if (!el || el.clientWidth === 0) return;
    const fit = Math.min(
      (el.clientWidth - 32) / CANVAS_WIDTH,
      (el.clientHeight - 80) / CANVAS_HEIGHT
    );
    setZoom(Math.max(0.3, Math.min(1.6, +fit.toFixed(2))));
  }, []);
  useEffect(() => {
    const el = editorMainRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => fitZoom());
    ro.observe(el);
    return () => ro.disconnect();
  }, [fitZoom]);
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const [isDraggingOver, setIsDraggingOver] = useState<boolean>(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Interactive Polygon drawing state
  const [polygonDraftPoints, setPolygonDraftPoints] = useState<
    Array<{ x: number; y: number }>
  >([]);
  const polygonDraftPointsRef = useRef<Array<{ x: number; y: number }>>([]);
  const tempPolyMarkerObjsRef = useRef<fabric.Object[]>([]);

  // Interactive Flow Arrow drag state
  const flowDragStartRef = useRef<{ x: number; y: number } | null>(null);
  const tempFlowPreviewLineRef = useRef<fabric.Line | null>(null);

  // Undo / Redo History
  const historyRef = useRef<string[]>([]);
  const historyIndexRef = useRef<number>(-1);
  const isRestoringHistoryRef = useRef<boolean>(false);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);

  // Background Settings (Optional VWorld satellite/cadastral underlay)
  const [bgSettings, setBgSettings] = useState<BackgroundSettings>({
    hasImage: false,
    fileName: 'vworld-underlay.png',
    addressLabel: initUrl.addr,
    opacity: 0.45,
    grayscale: true,
    invert: false,
    brightness: 0,
    contrast: 0,
    locked: true,
  });
  // 대상 필지를 주소 지번으로 고르도록 좌표별 주소를 먼저 알려 둔다 (fetch 효과보다 렌더가 먼저 돈다)
  setTargetAddressForCoord(siteCoords.lat, siteCoords.lng, bgSettings.addressLabel || initUrl.addr);

  // Export Settings
  const [exportSettings, setExportSettings] = useState<ExportSettings>({
    scale: 2,
    transparentDiagramOnly: false,
    includeGrid: false,
  });

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  const syncLayersFromCanvas = useCallback(() => {
    const canvas = fabricRef.current;
    if (!canvas) return;
    const objs = canvas.getObjects() as FabricDiagramObject[];
    const diagramItems: LayerItem[] = objs
      .filter(
        (o) =>
          !o.isBackgroundSite &&
          !o.isGridLine &&
          !(o as any).isTempHelper &&
          o.diagramType
      )
      .map((o) => ({
        id: o.id || 'item',
        label: o.diagramLabel || 'VECTOR ELEMENT',
        type: (o.diagramType as DiagramElementCategory) || 'polygon-zone',
        vectorLayer: o.vectorLayer || '02_PLATE_DIAGRAMS',
        visible: o.visible !== false,
        locked: Boolean(o.lockMovementX),
      }))
      .reverse();
    setLayers(diagramItems);
  }, []);

  const saveHistorySnapshot = useCallback(() => {
    const canvas = fabricRef.current;
    if (!canvas || isRestoringHistoryRef.current) return;

    const json = JSON.stringify(canvas.toJSON(SERIALIZE_FIELDS));

    // Also store in the current plate's dedicated state slot
    perPlateCanvasStateRef.current[activePlateIdRef.current] = json;

    const history = historyRef.current;
    const currentIndex = historyIndexRef.current;

    if (currentIndex >= 0 && history[currentIndex] === json) {
      syncLayersFromCanvas();
      return;
    }

    const nextHistory = history.slice(0, currentIndex + 1);
    nextHistory.push(json);
    if (nextHistory.length > 25) {
      nextHistory.shift();
    }
    historyRef.current = nextHistory;
    historyIndexRef.current = nextHistory.length - 1;
    setCanUndo(historyIndexRef.current > 0);
    setCanRedo(false);
    syncLayersFromCanvas();
  }, [syncLayersFromCanvas]);

  const buildArchitecturalGrid = useCallback((canvas: fabric.Canvas) => {
    if (gridGroupRef.current) {
      canvas.remove(gridGroupRef.current);
      gridGroupRef.current = null;
    }

    const lines: fabric.Object[] = [];
    const step = 64;
    for (let x = step; x < CANVAS_WIDTH; x += step) {
      lines.push(
        new fabric.Line([x, 0, x, CANVAS_HEIGHT], {
          stroke: 'rgba(10, 10, 10, 0.06)',
          strokeWidth: 1,
          selectable: false,
          evented: false,
        })
      );
    }
    for (let y = step; y < CANVAS_HEIGHT; y += step) {
      lines.push(
        new fabric.Line([0, y, CANVAS_WIDTH, y], {
          stroke: 'rgba(10, 10, 10, 0.06)',
          strokeWidth: 1,
          selectable: false,
          evented: false,
        })
      );
    }

    const group = new fabric.Group(lines, {
      selectable: false,
      evented: false,
      excludeFromExport: true,
    }) as fabric.Group & FabricDiagramObject;

    group.isGridLine = true;
    gridGroupRef.current = group;
    canvas.add(group);
    group.sendToBack();
    if (bgImageRef.current) {
      bgImageRef.current.sendToBack();
    }
  }, []);

  // Load optional VWorld satellite/cadastral underlay image
  const loadUnderlayImageFromUrl = useCallback(
    (
      url: string,
      fileName: string,
      opacityVal = 0.45,
      addressLabel?: string,
      visible = true
    ) => {
      const canvas = fabricRef.current;
      if (!canvas) return;

      fabric.Image.fromURL(
        url,
        (img) => {
          if (!img || !fabricRef.current) return;

          if (bgImageRef.current) {
            canvas.remove(bgImageRef.current);
          }

          const imgW = img.width || CANVAS_WIDTH;
          const imgH = img.height || CANVAS_HEIGHT;
          const scale = Math.max(CANVAS_WIDTH / imgW, CANVAS_HEIGHT / imgH);

          img.set({
            left: CANVAS_WIDTH / 2,
            top: CANVAS_HEIGHT / 2,
            originX: 'center',
            originY: 'center',
            scaleX: scale,
            scaleY: scale,
            opacity: opacityVal,
            visible,
            selectable: false,
            evented: false,
            hoverCursor: 'default',
          });

          img.filters = [new fabric.Image.filters.Grayscale()];
          img.applyFilters();

          (img as any).isBackgroundSite = true;
          (img as any).diagramType = 'site-bg';
          bgImageRef.current = img;

          canvas.add(img);
          img.sendToBack();
          canvas.requestRenderAll();

          // Update active plate snapshot so the newly loaded underlay image is preserved across plate switches
          if (activePlateIdRef.current && !isRestoringHistoryRef.current) {
            perPlateCanvasStateRef.current[activePlateIdRef.current] =
              JSON.stringify(canvas.toJSON(SERIALIZE_FIELDS));
          }

          setBgSettings((prev) => ({
            ...prev,
            hasImage: true,
            fileName,
            addressLabel: addressLabel || prev.addressLabel,
            opacity: opacityVal,
            grayscale: true,
          }));
        },
        { crossOrigin: 'anonymous' }
      );
    },
    []
  );

  /**
   * Switch Vector Studio to any of the 12 Plates as an INDEPENDENT per-plate layer workspace!
   * Never piles up objects from previous plates. Restores saved edits for `plateId` if present,
   * or cleanly populates `plateId`'s pure vectors.
   */
  const handleLoadPureVectorPlate = useCallback(
    (
      plateId: SiteDiaPlateId,
      addr = bgSettings.addressLabel || '서울특별시 성동구 성수동2가 315-71',
      lat = siteCoords.lat,
      lng = siteCoords.lng,
      keepMap = showUnderlayMap,
      forceReset = false
    ) => {
      const canvas = fabricRef.current;
      if (!canvas) return;

      // Save current plate state before switching
      if (!forceReset && activePlateIdRef.current) {
        perPlateCanvasStateRef.current[activePlateIdRef.current] =
          JSON.stringify(canvas.toJSON(SERIALIZE_FIELDS));
      }

      setActivePlateId(plateId);
      activePlateIdRef.current = plateId;
      setSelectedObject(null);

      const savedJsonForTargetPlate = !forceReset
        ? perPlateCanvasStateRef.current[plateId]
        : undefined;

      if (savedJsonForTargetPlate) {
        isRestoringHistoryRef.current = true;
        canvas.loadFromJSON(savedJsonForTargetPlate, () => {
          const objs = canvas.getObjects() as FabricDiagramObject[];
          objs.forEach((o) => {
            if (o.isBackgroundSite) {
              bgImageRef.current = o as unknown as fabric.Image;
              o.set({ selectable: false, evented: false, visible: keepMap });
            } else if (o.isGridLine) {
              gridGroupRef.current = o as unknown as fabric.Group;
              o.set({ selectable: false, evented: false });
            } else {
              o.set({
                transparentCorners: false,
                cornerColor: '#0a0a0a',
                cornerStrokeColor: '#ffffff',
                borderColor: '#0a0a0a',
                cornerSize: 8,
                cornerStyle: 'rect',
              });
            }
          });
          canvas.discardActiveObject();
          canvas.requestRenderAll();
          isRestoringHistoryRef.current = false;
          syncLayersFromCanvas();
        });
        return;
      }

      // Cleanly populate ONLY this plate's vector objects (clears 100% of old plate objects first)
      populatePureVectorPlateOnCanvas(canvas, {
        plateId,
        address: addr,
        lat,
        lng,
        radiusMeters: globalRadiusRef.current,
        keepBackgroundMap: keepMap,
      });

      saveHistorySnapshot();
    },
    [
      bgSettings.addressLabel,
      saveHistorySnapshot,
      showUnderlayMap,
      siteCoords.lat,
      siteCoords.lng,
      syncLayersFromCanvas,
    ]
  );

  // Reset the currently active plate layer workspace to its fresh generated state
  const handleResetCurrentPlateLayer = useCallback(() => {
    const currentId = activePlateIdRef.current;
    delete perPlateCanvasStateRef.current[currentId];
    handleLoadPureVectorPlate(
      currentId,
      bgSettings.addressLabel,
      siteCoords.lat,
      siteCoords.lng,
      showUnderlayMap,
      true
    );
    showToast(
      '도판을 처음 상태로 되돌렸어요'
    );
  }, [
    bgSettings.addressLabel,
    handleLoadPureVectorPlate,
    showToast,
    showUnderlayMap,
    siteCoords.lat,
    siteCoords.lng,
  ]);

  // Switch Diagram Theme and re-style vector elements on the canvas
  const handleSelectTheme = useCallback(
    (themeId: DiagramThemeId) => {
      setActiveTheme(themeId);
      activeThemeRef.current = themeId;

      const canvas = fabricRef.current;
      if (!canvas) return;

      const palette = DIAGRAM_THEMES[themeId].colors;
      const currentObjects = [
        ...(canvas.getObjects() as FabricDiagramObject[]),
      ];

      currentObjects.forEach((obj) => {
        if (obj.isBackgroundSite || obj.isGridLine || !obj.diagramType) return;
        if (obj.vectorLayer === '05_CONTEXT_BUILDINGS') return;

        if (
          obj.id?.endsWith('target-site-boundary') &&
          obj.type === 'polygon'
        ) {
          obj.set({
            fill: palette.siteBoundaryFill,
            stroke: palette.siteBoundaryStroke,
          });
          obj.customProps = {
            ...obj.customProps,
            fillColor: palette.siteBoundaryFill,
            strokeColor: palette.siteBoundaryStroke,
          };
          return;
        }

        let nextProps: Partial<CustomElementProps> = {};
        switch (obj.diagramType) {
          case 'sun-path':
            nextProps = { strokeColor: palette.sunPath };
            break;
          case 'north-arrow':
            nextProps = { fillColor: palette.northAccent };
            break;
          case 'flow-arrow':
            nextProps = {
              strokeColor:
                obj.customProps?.flowType === 'pedestrian'
                  ? palette.pedestrianFlow
                  : palette.vehicleFlow,
            };
            break;
          case 'view-cone':
            nextProps = {
              strokeColor: palette.viewCone,
              fillColor: palette.viewCone,
            };
            break;
          case 'wind-vector':
            nextProps = {
              strokeColor:
                obj.customProps?.windType === 'winter'
                  ? palette.windWinter
                  : palette.windSummer,
            };
            break;
          case 'noise-source':
            nextProps = {
              strokeColor: palette.noiseZone,
              fillColor: palette.noiseZone,
            };
            break;
          case 'landmark-pin':
            nextProps = {
              strokeColor: palette.landmarkPin,
              fillColor: palette.landmarkPin,
            };
            break;
          case 'text-label':
            nextProps = {
              bgColor: palette.labelBg,
              textColor: palette.labelText,
              borderColor: palette.siteBoundaryStroke,
            };
            break;
        }

        if (Object.keys(nextProps).length > 0) {
          const rebuilt = rebuildDiagramElement(obj, nextProps);
          if (rebuilt && rebuilt !== obj) {
            rebuilt.vectorLayer = obj.vectorLayer;
            rebuilt.plateId = obj.plateId;
            const zIdx = canvas.getObjects().indexOf(obj);
            canvas.remove(obj);
            canvas.insertAt(rebuilt, zIdx, false);
          }
        }
      });

      canvas.discardActiveObject();
      setSelectedObject(null);
      canvas.requestRenderAll();
      saveHistorySnapshot();
      showToast(`색 팔레트를 '${DIAGRAM_THEMES[themeId].name}'(으)로 바꿨어요`);
    },
    [saveHistorySnapshot, showToast]
  );

  const clearTempPolygonMarkers = useCallback(() => {
    const canvas = fabricRef.current;
    if (!canvas) return;
    tempPolyMarkerObjsRef.current.forEach((obj) => canvas.remove(obj));
    tempPolyMarkerObjsRef.current = [];
    polygonDraftPointsRef.current = [];
    setPolygonDraftPoints([]);
    canvas.requestRenderAll();
  }, []);

  const finishInteractivePolygon = useCallback(() => {
    const canvas = fabricRef.current;
    const pts = polygonDraftPointsRef.current;
    if (!canvas || pts.length < 3) {
      clearTempPolygonMarkers();
      setActiveTool('select');
      activeToolRef.current = 'select';
      return;
    }

    const theme = DIAGRAM_THEMES[activeThemeRef.current].colors;
    const cx = pts.reduce((acc, p) => acc + p.x, 0) / pts.length;
    const cy = pts.reduce((acc, p) => acc + p.y, 0) / pts.length;
    const localPts = pts.map((p) => ({ x: p.x - cx, y: p.y - cy }));

    clearTempPolygonMarkers();

    const polyObj = createPolygonZone(localPts, {
      fillColor: theme.siteBoundaryFill,
      fillOpacity: 0.25,
      strokeColor: theme.siteBoundaryStroke,
      strokeWidth: 3.5,
      dashType: 'dashed',
    });
    polyObj.set({ left: cx, top: cy });
    polyObj.vectorLayer = '01_TARGET_SITE';
    polyObj.plateId = activePlateIdRef.current;

    canvas.add(polyObj);
    canvas.setActiveObject(polyObj);
    setSelectedObject(polyObj);
    setActiveTool('select');
    activeToolRef.current = 'select';
    canvas.requestRenderAll();
    saveHistorySnapshot();
    showToast('다각형을 그렸어요');
  }, [clearTempPolygonMarkers, saveHistorySnapshot, showToast]);

  const finishInteractivePolygonRef = useRef(finishInteractivePolygon);
  finishInteractivePolygonRef.current = finishInteractivePolygon;

  const saveHistorySnapshotRef = useRef(saveHistorySnapshot);
  saveHistorySnapshotRef.current = saveHistorySnapshot;

  // Initialize Fabric.js Pure Vector Studio Canvas ONCE on mount (prevents re-initialization stacking!)
  useEffect(() => {
    if (!canvasElRef.current) return;

    const canvas = new fabric.Canvas(canvasElRef.current, {
      width: CANVAS_WIDTH,
      height: CANVAS_HEIGHT,
      backgroundColor: '#f5f5f3',
      preserveObjectStacking: true,
      selection: true,
    });

    fabricRef.current = canvas;

    buildArchitecturalGrid(canvas);

    // Populate initial pure selectable vector plate
    populatePureVectorPlateOnCanvas(canvas, {
      plateId: 'oma-axon-mass',
      address: initUrl.addr,
      lat: initUrl.lat,
      lng: initUrl.lng,
      radiusMeters: initUrl.radius,
      keepBackgroundMap: false,
    });
    saveHistorySnapshotRef.current();

    // Fetch real OSM + VWorld GIS vectors for initial site and refresh cleanly
    fetchRealSiteGisData(initUrl.lat, initUrl.lng, initUrl.radius).then((gis) => {
      if (gis.isRealGisData && fabricRef.current) {
        perPlateCanvasStateRef.current = {};
        populatePureVectorPlateOnCanvas(fabricRef.current, {
          plateId: activePlateIdRef.current,
          address: initUrl.addr,
          lat: initUrl.lat,
          lng: initUrl.lng,
          radiusMeters: initUrl.radius,
          keepBackgroundMap: false,
        });
        saveHistorySnapshotRef.current();
      }
    });

    const handleSelection = () => {
      const active = canvas.getActiveObject() as FabricDiagramObject | null;
      if (active && !active.isBackgroundSite && !active.isGridLine) {
        setSelectedObject(active);
      } else {
        setSelectedObject(null);
      }
    };

    canvas.on('selection:created', handleSelection);
    canvas.on('selection:updated', handleSelection);
    canvas.on('selection:cleared', () => setSelectedObject(null));
    canvas.on('object:modified', () => {
      handleSelection();
      saveHistorySnapshotRef.current();
    });

    canvas.on('mouse:down', (opt) => {
      const pointer = canvas.getPointer(opt.e);
      const tool = activeToolRef.current;

      if (tool === 'polygon-draw') {
        const currentPts = [...polygonDraftPointsRef.current];

        if (currentPts.length >= 3) {
          const distToFirst = Math.hypot(
            pointer.x - currentPts[0].x,
            pointer.y - currentPts[0].y
          );
          if (distToFirst < 18) {
            finishInteractivePolygonRef.current();
            return;
          }
        }

        currentPts.push({ x: pointer.x, y: pointer.y });
        polygonDraftPointsRef.current = currentPts;
        setPolygonDraftPoints(currentPts);

        const dot = new fabric.Rect({
          left: pointer.x,
          top: pointer.y,
          width: 10,
          height: 10,
          fill: currentPts.length === 1 ? '#ef4444' : '#0a0a0a',
          stroke: '#ffffff',
          strokeWidth: 1.5,
          originX: 'center',
          originY: 'center',
          selectable: false,
          evented: false,
        });
        (dot as any).isTempHelper = true;
        canvas.add(dot);
        tempPolyMarkerObjsRef.current.push(dot);

        if (currentPts.length > 1) {
          const prev = currentPts[currentPts.length - 2];
          const seg = new fabric.Line(
            [prev.x, prev.y, pointer.x, pointer.y],
            {
              stroke: '#0a0a0a',
              strokeWidth: 2,
              strokeDashArray: [5, 3],
              selectable: false,
              evented: false,
            }
          );
          (seg as any).isTempHelper = true;
          canvas.add(seg);
          tempPolyMarkerObjsRef.current.push(seg);
        }
        canvas.requestRenderAll();
      } else if (tool === 'flow-curve-draw') {
        canvas.selection = false;
        flowDragStartRef.current = { x: pointer.x, y: pointer.y };
        const previewLine = new fabric.Line(
          [pointer.x, pointer.y, pointer.x, pointer.y],
          {
            stroke: '#0a0a0a',
            strokeWidth: 4,
            strokeDashArray: [6, 4],
            selectable: false,
            evented: false,
          }
        );
        (previewLine as any).isTempHelper = true;
        tempFlowPreviewLineRef.current = previewLine;
        canvas.add(previewLine);
      }
    });

    canvas.on('mouse:move', (opt) => {
      if (
        activeToolRef.current === 'flow-curve-draw' &&
        flowDragStartRef.current &&
        tempFlowPreviewLineRef.current
      ) {
        const pointer = canvas.getPointer(opt.e);
        tempFlowPreviewLineRef.current.set({
          x2: pointer.x,
          y2: pointer.y,
        });
        canvas.requestRenderAll();
      }
    });

    canvas.on('mouse:up', (opt) => {
      if (
        activeToolRef.current === 'flow-curve-draw' &&
        flowDragStartRef.current
      ) {
        const start = flowDragStartRef.current;
        const end = canvas.getPointer(opt.e);
        flowDragStartRef.current = null;

        if (tempFlowPreviewLineRef.current) {
          canvas.remove(tempFlowPreviewLineRef.current);
          tempFlowPreviewLineRef.current = null;
        }

        const dx = end.x - start.x;
        const dy = end.y - start.y;
        const dist = Math.max(90, Math.round(Math.hypot(dx, dy)));
        const angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;

        const arrow = createFlowArrow({
          flowType: 'vehicle',
          strokeColor: '#0a0a0a',
          strokeWidth: 6,
          dashType: 'solid',
          curvature: -30,
          length: dist,
          badgeText: 'ACCESS FLOW',
        });

        arrow.set({
          left: (start.x + end.x) / 2,
          top: (start.y + end.y) / 2,
          angle: angleDeg,
        });
        arrow.vectorLayer = '02_PLATE_DIAGRAMS';
        arrow.plateId = activePlateIdRef.current;

        canvas.selection = true;
        canvas.add(arrow);
        canvas.setActiveObject(arrow);
        setSelectedObject(arrow);
        setActiveTool('select');
        activeToolRef.current = 'select';
        canvas.requestRenderAll();
        saveHistorySnapshotRef.current();
      }
    });

    canvas.on('mouse:dblclick', () => {
      if (
        activeToolRef.current === 'polygon-draw' &&
        polygonDraftPointsRef.current.length >= 3
      ) {
        finishInteractivePolygonRef.current();
      }
    });

    return () => {
      canvas.dispose();
      fabricRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSelectTool = useCallback(
    (tool: DiagramToolType) => {
      if (tool !== 'polygon-draw') {
        clearTempPolygonMarkers();
      }
      setActiveTool(tool);
      activeToolRef.current = tool;

      const canvas = fabricRef.current;
      if (!canvas) return;

      if (tool === 'polygon-draw' || tool === 'flow-curve-draw') {
        canvas.discardActiveObject();
        setSelectedObject(null);
        canvas.defaultCursor = 'crosshair';
      } else {
        canvas.defaultCursor = 'default';
      }
      canvas.requestRenderAll();
    },
    [clearTempPolygonMarkers]
  );

  // When user designates a site in MapModal and clicks [RUN SITE ANALYSIS & GENERATE DIAGRAMS]
  const handleApplySiteMap = useCallback(
    (payload: SiteCapturePayload) => {
      // Clear per-plate cache so all 12 plates regenerate cleanly for the new site coordinates
      perPlateCanvasStateRef.current = {};

      setSiteCoords({ lat: payload.lat, lng: payload.lng });
      // 지도 창 캡처는 범위가 반경과 달라 도판과 어긋난다 → 비워 두고 반경에 맞춘 항공사진을 새로 붙인다
      setSiteUnderlayDataUrl(undefined);
      setShowUnderlayMap(true);
      setBgSettings((prev) => ({
        ...prev,
        addressLabel: payload.address,
        opacity: 0.45,
      }));

      const shortAddr = payload.address.split(' ').slice(1, 3).join(' ');
      if (shortAddr) {
        setProjectName(`${shortAddr.toUpperCase()} // SITE ANALYSIS`);
      }

      // Regenerate pure selectable vector objects on the studio canvas for this new site
      if (fabricRef.current) {
        populatePureVectorPlateOnCanvas(fabricRef.current, {
          plateId: activePlateIdRef.current,
          address: payload.address,
          lat: payload.lat,
          lng: payload.lng,
          radiusMeters: 250,
          keepBackgroundMap: true,
        });
        saveHistorySnapshot();
      }

      // Store captured 1120x768 VWorld satellite/cadastral image as an aligned 1:1 underlay
      loadUnderlayImageFromUrl(
        payload.dataUrl,
        `vworld-${payload.lat.toFixed(4)}.png`,
        0.45,
        payload.address,
        true
      );

      // Ensure real GIS data is fetched with exact mapBbox and then refresh the studio canvas + clear any stale plate cache
      fetchRealSiteGisData(
        payload.lat,
        payload.lng,
        250,
        undefined,
        payload.mapBbox
      )
        .then(() => {
          perPlateCanvasStateRef.current = {};
          if (fabricRef.current) {
            populatePureVectorPlateOnCanvas(fabricRef.current, {
              plateId: activePlateIdRef.current,
              address: payload.address,
              lat: payload.lat,
              lng: payload.lng,
              radiusMeters: 250,
              keepBackgroundMap: true,
            });
          }
        })
        .catch(() => {
          // fallback already populated
        });

      // Switch to Step 02 (Analysis Report & 12 Generated Diagrams)
      setWorkspaceView('plate-deck');
      showToast(
        `✓ ${payload.address} — 대지를 지정했어요. 주변 자료를 불러오면 도판이 실제 자료로 다시 그려집니다`
      );
    },
    [loadUnderlayImageFromUrl, saveHistorySnapshot, showToast]
  );

  // Quick Add Element from Left Toolbar (added to current plate's layer workspace)
  const handleQuickAddElement = useCallback(
    (
      toolType:
        | 'north-arrow'
        | 'sun-path'
        | 'flow-vehicle'
        | 'flow-pedestrian'
        | 'flow-curved'
        | 'noise-source'
        | 'view-cone'
        | 'wind-summer'
        | 'wind-winter'
        | 'polygon-site'
        | 'polygon-green'
        | 'circle-zone'
        | 'landmark-pin'
        | 'text-label'
        | 'scale-bar',
      customText?: string
    ) => {
      const canvas = fabricRef.current;
      if (!canvas) return;

      handleSelectTool('select');

      const theme = DIAGRAM_THEMES[activeThemeRef.current].colors;
      const jitterX = Math.round((Math.random() - 0.5) * 60);
      const jitterY = Math.round((Math.random() - 0.5) * 60);
      const centerX = CANVAS_WIDTH / 2 + jitterX;
      const centerY = CANVAS_HEIGHT / 2 + jitterY;

      let obj: FabricDiagramObject | null = null;
      let targetLayer = '02_PLATE_DIAGRAMS';

      switch (toolType) {
        case 'north-arrow':
          obj = createNorthArrow({ fillColor: theme.northAccent });
          obj.set({ left: 110, top: 110 });
          targetLayer = '06_FRAME_AND_LABELS';
          break;
        case 'sun-path':
          obj = createSunPathArc({
            strokeColor: theme.sunPath,
            showGlow: false,
          });
          obj.set({ left: CANVAS_WIDTH / 2, top: CANVAS_HEIGHT / 2 + 20 });
          break;
        case 'flow-vehicle':
          obj = createFlowArrow({
            flowType: 'vehicle',
            strokeColor: '#ef4444',
            strokeWidth: 7,
            dashType: 'solid',
            curvature: 0,
            length: 210,
            badgeText: 'MAIN ACCESS',
          });
          obj.set({ left: centerX, top: centerY });
          break;
        case 'flow-pedestrian':
          obj = createFlowArrow({
            flowType: 'pedestrian',
            strokeColor: '#0a0a0a',
            strokeWidth: 4.5,
            dashType: 'dashed',
            curvature: 0,
            length: 190,
            badgeText: 'PEDESTRIAN',
          });
          obj.set({ left: centerX, top: centerY });
          break;
        case 'flow-curved':
          obj = createFlowArrow({
            flowType: 'vehicle',
            strokeColor: '#0a0a0a',
            strokeWidth: 6,
            dashType: 'solid',
            curvature: -70,
            length: 230,
            badgeText: 'CIRCULATION',
          });
          obj.set({ left: centerX, top: centerY });
          break;
        case 'noise-source':
          obj = createNoiseSource({
            strokeColor: '#ef4444',
            fillColor: '#ef4444',
          });
          obj.set({ left: centerX, top: centerY });
          break;
        case 'view-cone':
          obj = createViewCone({
            strokeColor: '#10b981',
            fillColor: '#10b981',
          });
          obj.set({ left: centerX, top: centerY });
          break;
        case 'wind-summer':
          obj = createWindVector({
            windType: 'summer',
            strokeColor: '#0284c7',
            badgeText: 'SUMMER WIND (SE)',
          });
          obj.set({ left: centerX, top: centerY });
          break;
        case 'wind-winter':
          obj = createWindVector({
            windType: 'winter',
            strokeColor: '#0a0a0a',
            badgeText: 'WINTER WIND (NW)',
          });
          obj.set({ left: centerX, top: centerY });
          break;
        case 'polygon-site':
          obj = createPolygonZone(undefined, {
            fillColor: '#ef4444',
            fillOpacity: 0.25,
            strokeColor: '#ef4444',
            strokeWidth: 3.5,
            dashType: 'dashed',
          });
          obj.set({ left: centerX, top: centerY });
          targetLayer = '01_TARGET_SITE';
          break;
        case 'polygon-green':
          obj = createPolygonZone(
            [
              { x: -95, y: -65 },
              { x: 110, y: -50 },
              { x: 85, y: 75 },
              { x: -105, y: 60 },
            ],
            {
              fillColor: '#10b981',
              fillOpacity: 0.25,
              strokeColor: '#059669',
              strokeWidth: 2.5,
              dashType: 'dashed',
            }
          );
          obj.diagramLabel = 'GREEN ZONE POLYGON';
          obj.set({ left: centerX, top: centerY });
          targetLayer = '03_ZONING_GREEN_TOPO';
          break;
        case 'circle-zone':
          obj = createCircleZone({
            fillColor: '#0a0a0a',
            fillOpacity: 0.08,
            strokeColor: '#0a0a0a',
          });
          obj.set({ left: centerX, top: centerY });
          targetLayer = '06_FRAME_AND_LABELS';
          break;
        case 'landmark-pin':
          obj = createLandmarkPin({
            strokeColor: '#0a0a0a',
            fillColor: '#0a0a0a',
            badgeText: customText || 'CONTEXT NODE',
          });
          obj.set({ left: centerX, top: centerY });
          break;
        case 'text-label':
          obj = createTextLabel({
            text: customText || 'SITE',
            bgColor: '#0a0a0a',
            textColor: '#ffffff',
            borderColor: '#0a0a0a',
            borderRadius: 0,
          });
          obj.set({ left: centerX, top: centerY });
          targetLayer = '06_FRAME_AND_LABELS';
          break;
        case 'scale-bar': {
          const barPx = Math.round((100 / globalRadiusRef.current) * 315);
          const halfPx = Math.round(barPx / 2);
          const b1 = new fabric.Rect({
            left: 0,
            top: 12,
            width: halfPx,
            height: 6,
            fill: '#0a0a0a',
            stroke: '#0a0a0a',
            strokeWidth: 1,
          });
          const b2 = new fabric.Rect({
            left: halfPx,
            top: 12,
            width: halfPx,
            height: 6,
            fill: '#ffffff',
            stroke: '#0a0a0a',
            strokeWidth: 1,
          });
          const t0 = new fabric.Text('0', {
            left: 0,
            top: 0,
            fontSize: 10,
            fontFamily: 'monospace',
            fontWeight: 'bold',
            fill: '#0a0a0a',
          });
          const t50 = new fabric.Text('50m', {
            left: halfPx - 8,
            top: 0,
            fontSize: 10,
            fontFamily: 'monospace',
            fontWeight: 'bold',
            fill: '#0a0a0a',
          });
          const t100 = new fabric.Text('100m', {
            left: barPx - 12,
            top: 0,
            fontSize: 10,
            fontFamily: 'monospace',
            fontWeight: 'bold',
            fill: '#0a0a0a',
          });
          const grp = new fabric.Group([b1, b2, t0, t50, t100], {
            left: CANVAS_WIDTH - barPx - 80,
            top: CANVAS_HEIGHT - 64,
          }) as unknown as FabricDiagramObject;
          grp.id = `scale-bar-${Date.now()}`;
          grp.diagramType = 'north-arrow';
          grp.diagramLabel = '그래픽 축척자 (100m)';
          obj = grp;
          targetLayer = '06_FRAME_AND_LABELS';
          break;
        }
      }

      if (obj) {
        obj.vectorLayer = targetLayer;
        obj.plateId = activePlateIdRef.current;
        canvas.add(obj);
        canvas.setActiveObject(obj);
        setSelectedObject(obj);
        canvas.requestRenderAll();
        saveHistorySnapshot();
      }
    },
    [handleSelectTool, saveHistorySnapshot]
  );

  // Update Selected Vector Object Properties (Works for both custom symbols AND individual buildings/roads/polygons!)
  const handleUpdateSelectedProps = useCallback(
    (newProps: Partial<CustomElementProps>) => {
      const canvas = fabricRef.current;
      if (!canvas || !selectedObject) return;

      // If it's a primitive vector shape (building polygon/rect, road path, contour path, circle, target site polygon, ungrouped part)
      if (selectedObject.type !== 'group') {
        const merged = { ...(selectedObject.customProps || {}), ...newProps };
        if (newProps.fillColor) {
          if (
            selectedObject.type !== 'line' &&
            selectedObject.type !== 'polyline'
          ) {
            if (!selectedObject.fill || selectedObject.fill === 'transparent') {
              selectedObject.set({ fill: newProps.fillColor, opacity: merged.fillOpacity ?? 0.35 });
            } else {
              selectedObject.set({ fill: newProps.fillColor });
            }
          }
        }
        if (newProps.strokeColor) {
          selectedObject.set({ stroke: newProps.strokeColor });
        }
        if (typeof newProps.fillOpacity === 'number') {
          selectedObject.set({ opacity: newProps.fillOpacity });
        }
        if (typeof newProps.strokeWidth === 'number') {
          selectedObject.set({ strokeWidth: newProps.strokeWidth });
        }
        if (newProps.dashType) {
          selectedObject.set({
            strokeDashArray:
              newProps.dashType === 'dashed'
                ? [8, 5]
                : newProps.dashType === 'dotted'
                ? [3, 4]
                : undefined,
          });
        }
        selectedObject.customProps = merged;
        setSelectedObject(
          Object.assign(
            Object.create(Object.getPrototypeOf(selectedObject)),
            selectedObject
          )
        );
        canvas.setActiveObject(selectedObject);
        canvas.requestRenderAll();
        saveHistorySnapshot();
        return;
      }

      const prevLayer = selectedObject.vectorLayer;
      const prevPlate = selectedObject.plateId;
      const updatedObj = rebuildDiagramElement(selectedObject, newProps);
      if (!updatedObj) return;

      updatedObj.vectorLayer = prevLayer;
      updatedObj.plateId = prevPlate;

      if (updatedObj !== selectedObject) {
        const zIndex = canvas.getObjects().indexOf(selectedObject);
        canvas.remove(selectedObject);
        canvas.insertAt(updatedObj, zIndex, false);
        canvas.setActiveObject(updatedObj);
        setSelectedObject(updatedObj);
      } else {
        // Generic Fabric Group (e.g. legend, scalebar, pin, or composite plate element): apply properties directly!
        const grp = selectedObject as unknown as fabric.Group & FabricDiagramObject;
        const merged = { ...(grp.customProps || {}), ...newProps };
        if (typeof newProps.fillOpacity === 'number') {
          grp.set({ opacity: newProps.fillOpacity });
        }
        grp.getObjects().forEach((child) => {
          if (newProps.strokeColor && child.stroke && child.stroke !== 'transparent') {
            child.set({ stroke: newProps.strokeColor });
          }
          if (
            newProps.fillColor &&
            child.fill &&
            child.fill !== 'transparent' &&
            child.fill !== '#ffffff'
          ) {
            child.set({ fill: newProps.fillColor });
          }
          if (typeof newProps.strokeWidth === 'number' && child.stroke) {
            child.set({ strokeWidth: newProps.strokeWidth });
          }
          if (newProps.dashType && child.stroke) {
            child.set({
              strokeDashArray:
                newProps.dashType === 'dashed'
                  ? [8, 5]
                  : newProps.dashType === 'dotted'
                  ? [3, 4]
                  : undefined,
            });
          }
        });
        grp.customProps = merged;
        grp.dirty = true;
        setSelectedObject(
          Object.assign(Object.create(Object.getPrototypeOf(grp)), grp)
        );
      }

      canvas.requestRenderAll();
      saveHistorySnapshot();
    },
    [selectedObject, saveHistorySnapshot]
  );

  // Ungroup a composite symbol into individual selectable vector parts on the canvas!
  const handleUngroupSelected = useCallback(() => {
    const canvas = fabricRef.current;
    if (!canvas || !selectedObject || selectedObject.type !== 'group') return;

    const parts = ungroupSelectedFabricObject(canvas, selectedObject);
    if (parts.length > 0) {
      canvas.setActiveObject(parts[parts.length - 1]);
      setSelectedObject(parts[parts.length - 1] as FabricDiagramObject);
    }
    saveHistorySnapshot();
    showToast(
      `그룹을 풀어 도형 ${parts.length}개로 나눴어요`
    );
  }, [selectedObject, saveHistorySnapshot, showToast]);

  // Toggle visibility of an entire semantic layer group on the active plate
  const handleToggleGroupVisibility = useCallback(
    (vectorLayerGroup: string) => {
      const canvas = fabricRef.current;
      if (!canvas) return;
      const objs = (canvas.getObjects() as FabricDiagramObject[]).filter(
        (o) =>
          !o.isBackgroundSite &&
          !o.isGridLine &&
          (o.vectorLayer || '02_PLATE_DIAGRAMS') === vectorLayerGroup
      );
      if (objs.length === 0) return;
      const allVisible = objs.every((o) => o.visible !== false);
      const nextVisible = !allVisible;
      objs.forEach((o) => {
        o.visible = nextVisible;
      });
      if (!nextVisible && selectedObject?.vectorLayer === vectorLayerGroup) {
        canvas.discardActiveObject();
        setSelectedObject(null);
      }
      canvas.requestRenderAll();
      syncLayersFromCanvas();
    },
    [selectedObject, syncLayersFromCanvas]
  );

  // Toggle lock of an entire semantic layer group on the active plate
  const handleToggleGroupLock = useCallback(
    (vectorLayerGroup: string) => {
      const canvas = fabricRef.current;
      if (!canvas) return;
      const objs = (canvas.getObjects() as FabricDiagramObject[]).filter(
        (o) =>
          !o.isBackgroundSite &&
          !o.isGridLine &&
          (o.vectorLayer || '02_PLATE_DIAGRAMS') === vectorLayerGroup
      );
      if (objs.length === 0) return;
      const allLocked = objs.every((o) => Boolean(o.lockMovementX));
      const nextLock = !allLocked;
      objs.forEach((o) => {
        o.set({
          lockMovementX: nextLock,
          lockMovementY: nextLock,
          lockRotation: nextLock,
          lockScalingX: nextLock,
          lockScalingY: nextLock,
          selectable: !nextLock,
          evented: !nextLock,
        });
      });
      if (nextLock && selectedObject?.vectorLayer === vectorLayerGroup) {
        canvas.discardActiveObject();
        setSelectedObject(null);
      }
      canvas.requestRenderAll();
      syncLayersFromCanvas();
    },
    [selectedObject, syncLayersFromCanvas]
  );

  const ensureUnderlayLoadedAndApply = useCallback(
    async (targetSettings: BackgroundSettings, makeVisible = true) => {
      if (bgImageRef.current && fabricRef.current) {
        const bgImg = bgImageRef.current;
        bgImg.set({
          opacity: targetSettings.opacity,
          visible: makeVisible && targetSettings.opacity > 0.01,
        });
        const filters: fabric.IBaseFilter[] = [];
        if (targetSettings.grayscale) {
          filters.push(new fabric.Image.filters.Grayscale());
        }
        if (targetSettings.invert) {
          filters.push(new fabric.Image.filters.Invert());
        }
        bgImg.filters = filters;
        bgImg.applyFilters();
        fabricRef.current.requestRenderAll();
        return;
      }
      if (!makeVisible) return;
      const existingUrl =
        siteUnderlayDataUrl ||
        (await stitchSatelliteUnderlayDataUrl(
          siteCoords.lat,
          siteCoords.lng,
          globalRadiusRef.current
        ));
      if (existingUrl) {
        setSiteUnderlayDataUrl(existingUrl);
        loadUnderlayImageFromUrl(
          existingUrl,
          'satellite-underlay.jpg',
          targetSettings.opacity,
          targetSettings.addressLabel,
          true
        );
      }
    },
    [loadUnderlayImageFromUrl, siteCoords.lat, siteCoords.lng, siteUnderlayDataUrl]
  );

  const handleToggleUnderlayMap = useCallback(() => {
    setShowUnderlayMap((prev) => {
      const next = !prev;
      if (next) {
        const nextOpacity = bgSettings.opacity <= 0.05 ? 0.45 : bgSettings.opacity;
        const nextBg = { ...bgSettings, opacity: nextOpacity };
        setBgSettings(nextBg);
        ensureUnderlayLoadedAndApply(nextBg, true);
      } else if (bgImageRef.current && fabricRef.current) {
        bgImageRef.current.set({ visible: false });
        fabricRef.current.requestRenderAll();
      }
      return next;
    });
  }, [bgSettings, ensureUnderlayLoadedAndApply]);

  const handleUpdateBgSettings = useCallback(
    (newBg: Partial<BackgroundSettings>) => {
      setBgSettings((prev) => {
        const merged = { ...prev, ...newBg };
        const shouldShow = merged.opacity > 0.01;
        setShowUnderlayMap(shouldShow);
        ensureUnderlayLoadedAndApply(merged, shouldShow);
        return merged;
      });
    },
    [ensureUnderlayLoadedAndApply]
  );

  const handleUploadBgFile = useCallback(
    (file: File) => {
      const reader = new FileReader();
      reader.onload = (ev) => {
        const dataUrl = ev.target?.result as string;
        if (dataUrl) {
          setShowUnderlayMap(true);
          setSiteUnderlayDataUrl(dataUrl);
          loadUnderlayImageFromUrl(
            dataUrl,
            file.name,
            0.55,
            `UPLOADED: ${file.name}`,
            true
          );
          showToast(`밑그림을 불러왔어요 — ${file.name}`);
        }
      };
      reader.readAsDataURL(file);
    },
    [loadUnderlayImageFromUrl, showToast]
  );

  const restoreHistoryAtIndex = useCallback(
    (index: number) => {
      const canvas = fabricRef.current;
      const json = historyRef.current[index];
      if (!canvas || !json) return;

      isRestoringHistoryRef.current = true;
      canvas.loadFromJSON(json, () => {
        const objs = canvas.getObjects() as FabricDiagramObject[];
        objs.forEach((o) => {
          if (o.isBackgroundSite) {
            bgImageRef.current = o as unknown as fabric.Image;
            o.set({ selectable: false, evented: false });
          } else if (o.isGridLine) {
            gridGroupRef.current = o as unknown as fabric.Group;
            o.set({ selectable: false, evented: false });
          }
        });

        canvas.requestRenderAll();
        historyIndexRef.current = index;
        setCanUndo(index > 0);
        setCanRedo(index < historyRef.current.length - 1);
        setSelectedObject(null);
        syncLayersFromCanvas();
        isRestoringHistoryRef.current = false;
      });
    },
    [syncLayersFromCanvas]
  );

  const handleUndo = useCallback(() => {
    if (historyIndexRef.current > 0) {
      restoreHistoryAtIndex(historyIndexRef.current - 1);
    }
  }, [restoreHistoryAtIndex]);

  const handleRedo = useCallback(() => {
    if (historyIndexRef.current < historyRef.current.length - 1) {
      restoreHistoryAtIndex(historyIndexRef.current + 1);
    }
  }, [restoreHistoryAtIndex]);

  const handleDeleteSelected = useCallback(() => {
    const canvas = fabricRef.current;
    if (!canvas || !selectedObject) return;
    canvas.remove(selectedObject);
    canvas.discardActiveObject();
    setSelectedObject(null);
    canvas.requestRenderAll();
    saveHistorySnapshot();
  }, [selectedObject, saveHistorySnapshot]);

  const handleDuplicateSelected = useCallback(() => {
    const canvas = fabricRef.current;
    if (!canvas || !selectedObject) return;

    selectedObject.clone((cloned: FabricDiagramObject) => {
      cloned.id = `vec-${Date.now()}`;
      cloned.diagramType = selectedObject.diagramType;
      cloned.diagramLabel = `${selectedObject.diagramLabel || 'VECTOR'} (COPY)`;
      cloned.vectorLayer = selectedObject.vectorLayer;
      cloned.plateId = selectedObject.plateId;
      cloned.customProps = { ...(selectedObject.customProps || {}) };
      cloned.set({
        left: (selectedObject.left || 400) + 24,
        top: (selectedObject.top || 300) + 24,
      });
      canvas.add(cloned);
      canvas.setActiveObject(cloned);
      setSelectedObject(cloned);
      canvas.requestRenderAll();
      saveHistorySnapshot();
    });
  }, [selectedObject, saveHistorySnapshot]);

  const handleBringForward = useCallback(() => {
    const canvas = fabricRef.current;
    if (!canvas || !selectedObject) return;
    selectedObject.bringForward();
    canvas.requestRenderAll();
    saveHistorySnapshot();
  }, [selectedObject, saveHistorySnapshot]);

  const handleSendBackward = useCallback(() => {
    const canvas = fabricRef.current;
    if (!canvas || !selectedObject) return;
    selectedObject.sendBackwards();
    if (gridGroupRef.current) gridGroupRef.current.sendToBack();
    if (bgImageRef.current) bgImageRef.current.sendToBack();
    canvas.requestRenderAll();
    saveHistorySnapshot();
  }, [selectedObject, saveHistorySnapshot]);

  const handleAlignSelected = useCallback(
    (dir: 'left' | 'center-x' | 'right' | 'top' | 'center-y' | 'bottom') => {
      const canvas = fabricRef.current;
      const active = canvas?.getActiveObject();
      if (!canvas || !active) return;

      if (active.type === 'activeSelection') {
        const sel = active as fabric.ActiveSelection;
        const boxW = sel.width || 0;
        const boxH = sel.height || 0;
        sel.getObjects().forEach((o) => {
          const ow = o.getScaledWidth();
          const oh = o.getScaledHeight();
          const ox = o.originX === 'center' ? ow / 2 : 0;
          const oy = o.originY === 'center' ? oh / 2 : 0;
          if (dir === 'left') o.set({ left: -boxW / 2 + ox });
          else if (dir === 'center-x') o.set({ left: o.originX === 'center' ? 0 : -ow / 2 });
          else if (dir === 'right') o.set({ left: boxW / 2 - ow + ox });
          else if (dir === 'top') o.set({ top: -boxH / 2 + oy });
          else if (dir === 'center-y') o.set({ top: o.originY === 'center' ? 0 : -oh / 2 });
          else if (dir === 'bottom') o.set({ top: boxH / 2 - oh + oy });
          o.setCoords();
        });
      } else {
        const ow = active.getScaledWidth();
        const oh = active.getScaledHeight();
        const ox = active.originX === 'center' ? ow / 2 : 0;
        const oy = active.originY === 'center' ? oh / 2 : 0;
        if (dir === 'left') active.set({ left: 48 + ox });
        else if (dir === 'center-x')
          active.set({ left: active.originX === 'center' ? CANVAS_WIDTH / 2 : (CANVAS_WIDTH - ow) / 2 });
        else if (dir === 'right') active.set({ left: CANVAS_WIDTH - 48 - ow + ox });
        else if (dir === 'top') active.set({ top: 48 + oy });
        else if (dir === 'center-y')
          active.set({ top: active.originY === 'center' ? CANVAS_HEIGHT / 2 : (CANVAS_HEIGHT - oh) / 2 });
        else if (dir === 'bottom') active.set({ top: CANVAS_HEIGHT - 48 - oh + oy });
        active.setCoords();
      }
      canvas.requestRenderAll();
      saveHistorySnapshot();
    },
    [saveHistorySnapshot]
  );

  // High-Res PNG Export
  const handleExportPng = useCallback(() => {
    const canvas = fabricRef.current;
    if (!canvas) return;

    canvas.discardActiveObject();
    setSelectedObject(null);

    const prevBgColor = canvas.backgroundColor;
    const bgImg = bgImageRef.current;
    const prevBgVisible = bgImg ? bgImg.visible : false;
    const gridGrp = gridGroupRef.current;
    const prevGridVisible = gridGrp ? gridGrp.visible : true;

    if (gridGrp) gridGrp.visible = false;

    if (exportSettings.transparentDiagramOnly) {
      canvas.backgroundColor = undefined;
      if (bgImg) bgImg.visible = false;
    }

    canvas.renderAll();

    const dataUrl = canvas.toDataURL({
      format: 'png',
      quality: 1,
      multiplier: exportSettings.scale,
    });

    canvas.backgroundColor = prevBgColor;
    if (bgImg) bgImg.visible = prevBgVisible;
    if (gridGrp) gridGrp.visible = prevGridVisible;
    canvas.renderAll();

    const link = document.createElement('a');
    link.download = `sitedia-${activePlateId}-${exportSettings.scale}x.png`;
    link.href = dataUrl;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    showToast(
      `✓ PNG(${exportSettings.scale}배 해상도)를 내려받았어요`
    );
  }, [activePlateId, exportSettings, showToast]);

  // Pure Multi-Layered Vector SVG Export (Every building, road, arrow is separately selectable in Illustrator!)
  const handleExportSvg = useCallback(() => {
    const canvas = fabricRef.current;
    if (!canvas) return;

    canvas.discardActiveObject();
    setSelectedObject(null);

    const svgStr = exportLayeredPureVectorSvg(canvas, {
      includeBackgroundRaster:
        showUnderlayMap && !exportSettings.transparentDiagramOnly,
      plateId: activePlateId,
    });

    const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.download = `sitedia-layered-vectors-${activePlateId}.svg`;
    link.href = url;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    showToast(
      '✓ SVG를 내려받았어요 — 일러스트레이터에서 레이어별로 열립니다'
    );
  }, [
    activePlateId,
    exportSettings.transparentDiagramOnly,
    showToast,
    showUnderlayMap,
  ]);

  const handleExportDxf = useCallback(() => {
    const dxfStr = generateSiteDiaDxfContent(
      siteCoords.lat,
      siteCoords.lng,
      globalRadiusMeters
    );
    const blob = new Blob([dxfStr], { type: 'application/dxf' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.download = `sitedia-cad-linework.dxf`;
    link.href = url;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    showToast(
      '✓ DXF를 내려받았어요 — 오토캐드·라이노에서 실제 좌표로 열립니다'
    );
  }, [globalRadiusMeters, siteCoords.lat, siteCoords.lng, showToast]);

  // Refresh Vector Studio plates when radius or multi-parcel 합필 changes!
  useEffect(() => {
    const refreshStudioForRadiusOrParcel = () => {
      perPlateCanvasStateRef.current = {};
      fetchRealSiteGisData(
        siteCoords.lat,
        siteCoords.lng,
        globalRadiusRef.current
      ).then(() => {
        if (fabricRef.current) {
          populatePureVectorPlateOnCanvas(fabricRef.current, {
            plateId: activePlateIdRef.current,
            address:
              bgSettings.addressLabel || '서울특별시 성동구 성수동2가 315-71',
            lat: siteCoords.lat,
            lng: siteCoords.lng,
            radiusMeters: globalRadiusRef.current,
            keepBackgroundMap: showUnderlayMap,
          });
          syncLayersFromCanvas();
        }
      });
    };
    refreshStudioForRadiusOrParcel();
    return subscribeCustomTargetParcels(refreshStudioForRadiusOrParcel);
  }, [
    globalRadiusMeters,
    siteCoords.lat,
    siteCoords.lng,
    bgSettings.addressLabel,
    showUnderlayMap,
    syncLayersFromCanvas,
  ]);

  // Keyboard Shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (
        target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable
      ) {
        return;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedObject) {
          e.preventDefault();
          handleDeleteSelected();
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        if (selectedObject) {
          e.preventDefault();
          handleDuplicateSelected();
        }
      } else if (e.key === 'Enter' && activeToolRef.current === 'polygon-draw') {
        e.preventDefault();
        finishInteractivePolygon();
      } else if (e.key === 'Escape') {
        clearTempPolygonMarkers();
        handleSelectTool('select');
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    selectedObject,
    handleDeleteSelected,
    handleUndo,
    handleRedo,
    handleDuplicateSelected,
    finishInteractivePolygon,
    clearTempPolygonMarkers,
    handleSelectTool,
  ]);

  return (
    <div className="h-screen w-screen flex flex-col bg-white text-neutral-950 overflow-hidden">
      {showLanding && (
        <LandingPage
          onStart={() => {
            setShowLanding(false);
            setIsMapModalOpen(true);
          }}
          onExample={() => setShowLanding(false)}
        />
      )}
      {/* BIG / OMA Style Top Navigation Bar */}
      <TopBar
        onShowIntro={() => setShowLanding(true)}
        workspaceView={workspaceView}
        onChangeWorkspaceView={setWorkspaceView}
        projectName={projectName}
        onChangeProjectName={setProjectName}
        currentAddress={bgSettings.addressLabel}
        onOpenMapModal={() => setIsMapModalOpen(true)}
        onUploadImage={handleUploadBgFile}
        activeTheme={activeTheme}
        onSelectTheme={handleSelectTheme}
        onUndo={handleUndo}
        onRedo={handleRedo}
        canUndo={canUndo}
        canRedo={canRedo}
        zoom={zoom}
        onZoomIn={() => setZoom((z) => Math.min(1.6, +(z + 0.1).toFixed(2)))}
        onZoomOut={() => setZoom((z) => Math.max(0.3, +(z - 0.1).toFixed(2)))}
        onResetZoom={fitZoom}
        showGrid={showGrid}
        onToggleGrid={() => {
          setShowGrid((prev) => {
            const next = !prev;
            if (gridGroupRef.current && fabricRef.current) {
              gridGroupRef.current.visible = next;
              fabricRef.current.requestRenderAll();
            }
            return next;
          });
        }}
        onClearElements={() => {
          const canvas = fabricRef.current;
          if (!canvas) return;
          clearCanvasVectorObjects(canvas, showUnderlayMap);
          delete perPlateCanvasStateRef.current[activePlateIdRef.current];
          canvas.discardActiveObject();
          setSelectedObject(null);
          canvas.requestRenderAll();
          saveHistorySnapshot();
          showToast('이 도판의 도형을 모두 지웠어요');
        }}
        exportSettings={exportSettings}
        onChangeExportSettings={(s) =>
          setExportSettings((prev) => ({ ...prev, ...s }))
        }
        onExportPng={handleExportPng}
        onExportSvg={handleExportSvg}
        onExportDxf={handleExportDxf}
        onCopyShareLink={() => {
          const sp = new URLSearchParams();
          sp.set('lat', siteCoords.lat.toFixed(6));
          sp.set('lng', siteCoords.lng.toFixed(6));
          sp.set('r', String(globalRadiusMeters));
          sp.set(
            'addr',
            bgSettings.addressLabel || '서울특별시 성동구 성수동2가 315-71'
          );
          sp.set('view', workspaceView);
          const shareUrl = `${window.location.origin}${window.location.pathname}?${sp.toString()}`;
          window.history.replaceState(null, '', `?${sp.toString()}`);
          navigator.clipboard?.writeText(shareUrl).catch(() => {});
          showToast('✓ 링크를 복사했어요 — 붙여 넣으면 지금 화면 그대로 열립니다');
        }}
      />

      {/* VIEW 02: SITE ANALYSIS REPORT & 12 GENERATED PLATES */}
      {workspaceView === 'plate-deck' && (
        <SiteDiaPlateGrid
          address={
            bgSettings.addressLabel || '서울특별시 성동구 성수동2가 315-71'
          }
          lat={siteCoords.lat}
          lng={siteCoords.lng}
          radiusMeters={globalRadiusMeters}
          onChangeRadiusMeters={setGlobalRadiusMeters}
          underlayDataUrl={siteUnderlayDataUrl}
          onOpenMapModal={() => setIsMapModalOpen(true)}
          onOpenArchiMapStudio={() => setWorkspaceView('archimap')}
          onOpenPureVectorPlateInStudio={(plateMeta: SiteDiaPlateMeta) => {
            setWorkspaceView('editor');
            handleLoadPureVectorPlate(plateMeta.id);
            showToast(
              `도판 ${plateMeta.code} '${plateMeta.titleKo}'를 열었어요`
            );
          }}
        />
      )}

      {/* VIEW 04: ARCHIMAP + MASSLABS KOREA 2D/3D STUDIO */}
      {workspaceView === 'archimap' && (
        <Suspense
          fallback={
            <div className="flex-1 bg-neutral-950 text-white flex items-center justify-center font-mono text-xs">
              3D · 일조 · 조례 · 사업성 스튜디오 로딩 중...
            </div>
          }
        >
          <ArchiMapStudio
            address={
              bgSettings.addressLabel || '서울특별시 성동구 성수동2가 315-71'
            }
            lat={siteCoords.lat}
            lng={siteCoords.lng}
            radiusMeters={globalRadiusMeters}
            onChangeRadiusMeters={setGlobalRadiusMeters}
            underlayDataUrl={siteUnderlayDataUrl}
            onOpenMapModal={() => setIsMapModalOpen(true)}
            onSwitchToVectorStudio={() => setWorkspaceView('editor')}
          />
        </Suspense>
      )}

      {/* VIEW 03: PURE VECTOR STUDIO (Per-Plate Independent Layer Workspace) */}
      <div
        className={`flex-1 flex overflow-hidden relative ${
          workspaceView === 'editor' ? 'flex' : 'hidden'
        }`}
      >
        <LeftToolbar
          activeTool={activeTool}
          onSelectTool={handleSelectTool}
          onQuickAddElement={handleQuickAddElement}
          onGenerateFullPreset={handleResetCurrentPlateLayer}
          isDrawingPolygon={activeTool === 'polygon-draw'}
          polygonPointsCount={polygonDraftPoints.length}
          onFinishPolygon={finishInteractivePolygon}
          onCancelPolygon={() => {
            clearTempPolygonMarkers();
            handleSelectTool('select');
          }}
        />

        {/* Center Interactive Vector Canvas Stage (Ctrl/Alt + Wheel Zoom supported!) */}
        <main
          ref={editorMainRef}
          className="flex-1 min-w-0 arch-studio-grid flex flex-col items-center justify-between overflow-auto p-4 relative"
          onWheel={(e) => {
            if (e.ctrlKey || e.altKey || e.metaKey) {
              e.preventDefault();
              const delta = e.deltaY < 0 ? 0.08 : -0.08;
              setZoom((z) => Math.max(0.3, Math.min(1.8, +(z + delta).toFixed(2))));
            }
          }}
          onDragOver={(e) => {
            e.preventDefault();
            setIsDraggingOver(true);
          }}
          onDragLeave={() => setIsDraggingOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDraggingOver(false);
            const file = e.dataTransfer.files?.[0];
            if (file && file.type.startsWith('image/')) {
              handleUploadBgFile(file);
            }
          }}
        >
          {/* Top Per-Plate Independent Layer Switcher Bar */}
          <div className="z-20 flex items-center bg-white border border-neutral-950 shadow-sm mb-2 max-w-full overflow-x-auto">
            <span className="text-[11px] font-black text-white bg-neutral-950 px-3 py-1.5 shrink-0">
              담은 도판
            </span>
            {(() => {
              let picked: string[] = [];
              try {
                picked = JSON.parse(localStorage.getItem('lcb.selectedPlates.v1') || '[]');
              } catch {
                /* ignore */
              }
              const list = SITEDIA_PLATES.filter((p) => picked.includes(p.id) || p.id === activePlateId);
              return list.length ? list : SITEDIA_PLATES.slice(0, 8);
            })().map((p) => (
              <button
                key={p.id}
                onClick={() => handleLoadPureVectorPlate(p.id)}
                title={p.titleKo}
                className={`px-3 py-1.5 text-[11px] font-bold border-r border-neutral-200 shrink-0 transition-colors ${
                  activePlateId === p.id
                    ? 'bg-neutral-950 text-white'
                    : 'bg-white text-neutral-800 hover:bg-neutral-100'
                }`}
              >
                {p.code} {p.titleKo.split(' ')[0]}
              </button>
            ))}
          </div>

          {isDraggingOver && (
            <div className="absolute inset-4 border-2 border-dashed border-neutral-950 bg-white/90 z-40 flex flex-col items-center justify-center pointer-events-none">
              <p className="text-base font-black text-neutral-950 uppercase">
                대지 이미지나 CAD 도면을 여기에 끌어다 놓기
              </p>
            </div>
          )}

          {/* Fabric.js Vector Canvas Frame */}
          <div className="flex-1 flex items-center justify-center w-full overflow-auto">
            <div style={{ width: CANVAS_WIDTH * zoom, height: CANVAS_HEIGHT * zoom }} className="relative shrink-0">
              <div
                style={{
                  transform: `scale(${zoom})`,
                  transformOrigin: 'top left',
                  width: CANVAS_WIDTH,
                  height: CANVAS_HEIGHT,
                }}
                className="absolute top-0 left-0 shadow-xl border border-neutral-950 bg-white"
              >
                <canvas ref={canvasElRef} />
              </div>
            </div>
          </div>
        </main>

        {/* Right Vector Property & Per-Plate Layer Inspector */}
        <RightInspector
          activePlateId={activePlateId}
          onSelectPlateLayer={(plateId) => handleLoadPureVectorPlate(plateId)}
          onResetCurrentPlateLayer={handleResetCurrentPlateLayer}
          selectedObject={selectedObject}
          onUpdateSelectedProps={handleUpdateSelectedProps}
          onUngroupSelected={handleUngroupSelected}
          onBringForward={handleBringForward}
          onSendBackward={handleSendBackward}
          onDuplicateSelected={handleDuplicateSelected}
          onDeleteSelected={handleDeleteSelected}
          onAlignSelected={handleAlignSelected}
          bgSettings={bgSettings}
          showUnderlayMap={showUnderlayMap}
          onToggleUnderlayMap={handleToggleUnderlayMap}
          onUpdateBgSettings={handleUpdateBgSettings}
          onOpenMapModal={() => setIsMapModalOpen(true)}
          layers={layers}
          onSelectLayer={(id) => {
            const canvas = fabricRef.current;
            if (!canvas) return;
            const target = (canvas.getObjects() as FabricDiagramObject[]).find(
              (o) => o.id === id
            );
            if (target) {
              canvas.setActiveObject(target);
              setSelectedObject(target);
              canvas.requestRenderAll();
            }
          }}
          onToggleLayerVisibility={(id) => {
            const canvas = fabricRef.current;
            if (!canvas) return;
            const target = (canvas.getObjects() as FabricDiagramObject[]).find(
              (o) => o.id === id
            );
            if (target) {
              target.visible = !target.visible;
              if (!target.visible && selectedObject?.id === id) {
                canvas.discardActiveObject();
                setSelectedObject(null);
              }
              canvas.requestRenderAll();
              syncLayersFromCanvas();
            }
          }}
          onToggleLayerLock={(id) => {
            const canvas = fabricRef.current;
            if (!canvas) return;
            const target = (canvas.getObjects() as FabricDiagramObject[]).find(
              (o) => o.id === id
            );
            if (target) {
              const nextLock = !target.lockMovementX;
              target.set({
                lockMovementX: nextLock,
                lockMovementY: nextLock,
                lockRotation: nextLock,
                lockScalingX: nextLock,
                lockScalingY: nextLock,
                selectable: !nextLock,
                evented: !nextLock,
              });
              if (nextLock && selectedObject?.id === id) {
                canvas.discardActiveObject();
                setSelectedObject(null);
              }
              canvas.requestRenderAll();
              syncLayersFromCanvas();
            }
          }}
          onToggleGroupVisibility={handleToggleGroupVisibility}
          onToggleGroupLock={handleToggleGroupLock}
          exportSettings={exportSettings}
          onChangeExportSettings={(s) =>
            setExportSettings((prev) => ({ ...prev, ...s }))
          }
          onExportPng={handleExportPng}
          onExportSvg={handleExportSvg}
        />
      </div>

      {/* Stark Monochrome Toast Notification */}
      {toastMessage && (
        <div role="status" aria-live="polite" className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 max-w-[90vw] px-5 py-2.5 bg-neutral-950 text-white border border-white text-xs font-bold shadow-2xl rounded-sm">
          {toastMessage}
        </div>
      )}

      {/* VWorld OpenLayers Map Modal */}
      {isMapModalOpen && (
        <Suspense fallback={null}>
          <MapModal
            isOpen={isMapModalOpen}
            onClose={() => setIsMapModalOpen(false)}
            onApplySiteMap={handleApplySiteMap}
          />
        </Suspense>
      )}
    </div>
  );
};

export default App;
