import React, { useEffect, useRef, useState, useCallback } from 'react';
import 'ol/ol.css';
import Map from 'ol/Map';
import View from 'ol/View';
import TileLayer from 'ol/layer/Tile';
import VectorLayer from 'ol/layer/Vector';
import XYZ from 'ol/source/XYZ';
import TileWMS from 'ol/source/TileWMS';
import VectorSource from 'ol/source/Vector';
import Feature from 'ol/Feature';
import Polygon from 'ol/geom/Polygon';
import LineString from 'ol/geom/LineString';
import Point from 'ol/geom/Point';
import { Style, Fill, Stroke, Circle as CircleStyle } from 'ol/style';
import { fromLonLat, toLonLat } from 'ol/proj';
import {
  Search,
  X,
  ZoomIn,
  ZoomOut,
  Loader2,
} from 'lucide-react';
import { SiteCapturePayload, VWorldBaseLayerType } from '../types/diagram';
import { renderUrbanMapToCanvas } from '../utils/diagramElements';
import {
  RealGisParcel,
  fetchRealSiteGisData,
  latLngToCanvasOffset,
  setCustomTargetParcelsForCoord,
  setTargetAddressForCoord,
} from '../utils/realGisFetcher';
import { fetchVWorldJson } from '../utils/vworldApi';

interface MapModalProps {
  isOpen: boolean;
  onClose: () => void;
  onApplySiteMap: (payload: SiteCapturePayload) => void;
}

interface SearchResultItem {
  id: string;
  title: string;
  address: string;
  lat: number;
  lng: number;
  category: string;
}


const PRESET_KOREA_SITES: SearchResultItem[] = [
  {
    id: 'seongsu',
    title: '성수동 연무장길 복합문화지구',
    address: '서울특별시 성동구 성수동2가 315-71',
    lat: 37.5446,
    lng: 127.056,
    category: '준공업지역',
  },
  {
    id: 'gangnam',
    title: '강남 테헤란로 업무·상업 코어 대지',
    address: '서울특별시 강남구 역삼동 825-2',
    lat: 37.4981,
    lng: 127.0276,
    category: '일반상업지역',
  },
  {
    id: 'jongno',
    title: '종로 서촌·경복궁 역사문화환경 대지',
    address: '서울특별시 종로구 통의동 35-12',
    lat: 37.5788,
    lng: 126.9729,
    category: '제2종일반주거',
  },
  {
    id: 'pangyo',
    title: '판교 테크노밸리 R&D 캠퍼스 부지',
    address: '경기도 성남시 분당구 삼평동 681',
    lat: 37.4021,
    lng: 127.1086,
    category: '중심상업지역',
  },
  {
    id: 'mapo',
    title: '마포 합정·홍대 디자인 클러스터 대지',
    address: '서울특별시 마포구 서교동 395-166',
    lat: 37.5506,
    lng: 126.9178,
    category: '제3종일반주거',
  },
  {
    id: 'haeundae',
    title: '해운대 센텀시티 수변 복합건축 부지',
    address: '부산광역시 해운대구 우동 1496',
    lat: 35.1689,
    lng: 129.1317,
    category: '일반상업지역',
  },
  {
    id: 'changwon-jinhae',
    title: '창원 진해 중원로터리 근대역사 대지',
    address: '경상남도 창원시 진해구 통신동 9',
    lat: 35.1489,
    lng: 128.6594,
    category: '일반상업지역',
  },
  {
    id: 'daejeon',
    title: '대전 둔산동 행정·업무 중심지구 대지',
    address: '대전광역시 서구 둔산동 1420',
    lat: 36.3519,
    lng: 127.3849,
    category: '중심상업지역',
  },
  {
    id: 'jeju',
    title: '제주 탑동 해안 문화복합 마스터플랜 부지',
    address: '제주특별자치도 제주시 삼도이동 1260',
    lat: 33.5178,
    lng: 126.5236,
    category: '준주거지역',
  },
];

function getVWorldWmtsUrl(
  layerMode: VWorldBaseLayerType,
  apiKey: string
): string {
  if (layerMode === 'Base_Satellite') {
    return `https://api.vworld.kr/req/wmts/1.0.0/${apiKey}/Satellite/{z}/{y}/{x}.jpeg`;
  }
  if (layerMode === 'Base_white') {
    return `https://api.vworld.kr/req/wmts/1.0.0/${apiKey}/white/{z}/{y}/{x}.png`;
  }
  return `https://api.vworld.kr/req/wmts/1.0.0/${apiKey}/Base/{z}/{y}/{x}.png`;
}

export const MapModal: React.FC<MapModalProps> = ({
  isOpen,
  onClose,
  onApplySiteMap,
}) => {
  const vworldApiKey =
    (import.meta.env.VITE_VWORLD_API_KEY as string | undefined)?.trim() || '';
  if (!vworldApiKey) {
    console.warn('[sitedia] VITE_VWORLD_API_KEY가 설정되지 않았습니다. .env 파일을 확인하세요.');
  }

  const mapTargetRef = useRef<HTMLDivElement | null>(null);
  const olMapRef = useRef<Map | null>(null);
  const baseTileLayerRef = useRef<TileLayer<XYZ> | null>(null);
  const cadastralWmsLayerRef = useRef<TileLayer<TileWMS> | null>(null);
  const parcelVectorSourceRef = useRef<VectorSource | null>(null);

  interface PickedMapParcel {
    pnu: string;
    jibun: string;
    jimok: string;
    areaSqm: number;
    jiga?: number;
    ringLngLat: [number, number][];
  }
  const [pickedMapParcels, setPickedMapParcels] = useState<PickedMapParcel[]>([]);
  const [isDrawingCustomPoly, setIsDrawingCustomPoly] = useState<boolean>(false);
  const [draftPolyPts, setDraftPolyPts] = useState<[number, number][]>([]);
  const isDrawingPolyRef = useRef<boolean>(false);
  isDrawingPolyRef.current = isDrawingCustomPoly;

  const [baseLayerMode, setBaseLayerMode] =
    useState<VWorldBaseLayerType>('Base_Satellite');
  const [showCadastralOverlay, setShowCadastralOverlay] =
    useState<boolean>(true);
  const [cadastralOpacity, setCadastralOpacity] = useState<number>(0.78);

  const [searchQuery, setSearchQuery] = useState<string>(
    '서울특별시 성동구 성수동2가 315-71'
  );
  const [selectedAddress, setSelectedAddress] = useState<string>(
    '서울특별시 성동구 성수동2가 315-71'
  );
  const [coords, setCoords] = useState<{ lat: number; lng: number }>({
    lat: 37.5446,
    lng: 127.056,
  });
  const [zoomLevel, setZoomLevel] = useState<number>(18);
  const [searchResults, setSearchResults] =
    useState<SearchResultItem[]>(PRESET_KOREA_SITES);
  const [isSearching, setIsSearching] = useState<boolean>(false);
  const [searchNotice, setSearchNotice] = useState<string | null>(null);
  const [autoGenerateDiagram, setAutoGenerateDiagram] = useState<boolean>(true);
  const [isCapturing, setIsCapturing] = useState<boolean>(false);
  const skipReverseGeocodeUntilRef = useRef<number>(0);

  const reverseGeocodeCoordinate = useCallback(
    async (lat: number, lng: number) => {
      try {
        const relUrl = `/req/address?service=address&request=getAddress&version=2.0&crs=EPSG:4326&point=${lng},${lat}&format=json&type=both&zipcode=false&simple=false&key=${vworldApiKey}`;
        const data = await fetchVWorldJson(relUrl);
        if (data?.response?.status === 'OK') {
          const results = data?.response?.result || [];
          const parcelItem = results.find((r: any) => r.type === 'parcel');
          const roadItem = results.find((r: any) => r.type === 'road');
          const text =
            parcelItem?.text ||
            roadItem?.text ||
            results[0]?.text;
          if (text) {
            setSelectedAddress(text);
          }
        }
      } catch {
        // Ignore reverse geocode network errors
      }
    },
    [vworldApiKey]
  );

  // Query exact VWorld Cadastral Parcel Polygon (`LP_PA_CBND_BUBUN`) at clicked coordinate!
  const fetchParcelAtLngLat = useCallback(
    async (lng: number, lat: number, appendMerge: boolean, addressHint?: string) => {
      if (!vworldApiKey) return;
      try {
        const domain = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:5173';
        const base = `/req/data?service=data&request=GetFeature&data=LP_PA_CBND_BUBUN&key=${vworldApiKey}&domain=${encodeURIComponent(
          domain
        )}&crs=EPSG:4326&format=json`;
        // 주소로 왔으면 주소 지번(PNU 끝자리)과 같은 필지를 주변 80m에서 먼저 찾는다.
        // 지오코딩 좌표가 옆 도로·구거 위에 찍히는 경우가 많기 때문.
        let feat: any = null;
        const m = String(addressHint || '').match(/(?:^|\s)(산\s*)?(\d{1,4})(?:-(\d{1,4}))?\s*$/);
        if (m) {
          const suffix = (m[1] ? '2' : '1') + m[2].padStart(4, '0') + (m[3] || '0').padStart(4, '0');
          const d = 0.0009;
          // 일시적으로 빈 응답이 오는 경우가 있어 한 번 더 시도
          for (let attempt = 0; attempt < 2 && !feat; attempt++) {
            if (attempt > 0) await new Promise((r) => setTimeout(r, 700));
            try {
              const boxJson = await fetchVWorldJson(
                `${base}&geomFilter=BOX(${lng - d},${lat - d},${lng + d},${lat + d})&size=1000`
              );
              const list: any[] = boxJson?.response?.result?.featureCollection?.features || [];
              feat = list.find((f) => String(f?.properties?.pnu || '').endsWith(suffix)) || null;
              if (list.length > 0 && !feat) break; // 응답은 왔는데 그 지번이 없으면 재시도 의미 없음
            } catch {
              /* retry */
            }
          }
        }
        if (!feat) {
          const json = await fetchVWorldJson(`${base}&geomFilter=POINT(${lng} ${lat})&size=1`);
          feat = json?.response?.result?.featureCollection?.features?.[0];
          // 주소로 왔는데 그 지번을 못 찾았고, 좌표가 도로·구거·하천·철도 위라면 미리 고르지 않는다 (엉뚱한 띠 모양 필지 방지)
          const jb = String(feat?.properties?.jibun || '').trim();
          if (m && /(도|구|천|철|제)$/.test(jb)) feat = null;
        }
        if (!feat?.geometry) return;
        const gType = feat.geometry.type;
        const rawRing: number[][] =
          gType === 'Polygon'
            ? feat.geometry.coordinates?.[0]
            : gType === 'MultiPolygon'
            ? feat.geometry.coordinates?.[0]?.[0]
            : [];
        if (!Array.isArray(rawRing) || rawRing.length < 4) return;

        const props = feat.properties || {};
        const pnu = String(props.pnu || `${lng.toFixed(5)}_${lat.toFixed(5)}`);
        const jibun = String(props.jibun || props.addr || '선택 필지').trim();
        const jimok = jibun.slice(-1) || '대';
        const jigaRaw = parseFloat(String(props.jiga || ''));

        // Approximate area in sqm using local metric projection
        const mLat = 111132.92;
        const mLng = 111412.84 * Math.cos((lat * Math.PI) / 180);
        let area2 = 0;
        const ringLngLat: [number, number][] = rawRing.map((c) => [Number(c[0]), Number(c[1])]);
        for (let i = 0; i < ringLngLat.length - 1; i++) {
          const x0 = (ringLngLat[i][0] - lng) * mLng;
          const y0 = (ringLngLat[i][1] - lat) * mLat;
          const x1 = (ringLngLat[i + 1][0] - lng) * mLng;
          const y1 = (ringLngLat[i + 1][1] - lat) * mLat;
          area2 += x0 * y1 - x1 * y0;
        }
        const areaSqm = Math.max(20, Math.round(Math.abs(area2) * 0.5));

        const picked: PickedMapParcel = {
          pnu,
          jibun,
          jimok,
          areaSqm,
          jiga: !isNaN(jigaRaw) && jigaRaw > 0 ? Math.round(jigaRaw) : undefined,
          ringLngLat,
        };

        setPickedMapParcels((prev) => {
          if (!appendMerge) return [picked];
          const exists = prev.some((p) => p.pnu === pnu);
          if (exists) return prev.filter((p) => p.pnu !== pnu);
          return [...prev, picked];
        });
      } catch {
        // Ignore if point has no parcel
      }
    },
    [vworldApiKey]
  );

  // Sync highlighted red dashed parcel polygons + live freehand draft polygon onto OpenLayers VectorLayer
  useEffect(() => {
    const vSrc = parcelVectorSourceRef.current;
    if (!vSrc) return;
    vSrc.clear();
    pickedMapParcels.forEach((p) => {
      const ring3857 = p.ringLngLat.map(([lon, la]) => fromLonLat([lon, la]));
      const f = new Feature({
        geometry: new Polygon([ring3857]),
      });
      vSrc.addFeature(f);
    });

    if (draftPolyPts.length > 0) {
      const pts3857 = draftPolyPts.map(([lon, la]) => fromLonLat([lon, la]));
      if (pts3857.length >= 3) {
        vSrc.addFeature(
          new Feature({
            geometry: new Polygon([[...pts3857, pts3857[0]]]),
          })
        );
      } else if (pts3857.length === 2) {
        vSrc.addFeature(new Feature({ geometry: new LineString(pts3857) }));
      }
      pts3857.forEach((c3857) => {
        const vf = new Feature({ geometry: new Point(c3857) });
        vf.setStyle(
          new Style({
            image: new CircleStyle({
              radius: 5,
              fill: new Fill({ color: '#dc2626' }),
              stroke: new Stroke({ color: '#ffffff', width: 2 }),
            }),
          })
        );
        vSrc.addFeature(vf);
      });
    }
  }, [pickedMapParcels, draftPolyPts]);

  useEffect(() => {
    if (!isOpen || !mapTargetRef.current) return;

    const wmtsSource = new XYZ({
      url: getVWorldWmtsUrl(baseLayerMode, vworldApiKey),
      crossOrigin: 'anonymous',
      maxZoom: 19,
      minZoom: 6,
    });

    const baseLayer = new TileLayer({
      source: wmtsSource,
      zIndex: 1,
    });

    const cadastralSource = new TileWMS({
      // 브이월드 WMS는 CORS 헤더가 없어 같은 도메인 프록시(/vworld-api)로 받는다
      url: '/vworld-api/req/wms',
      params: {
        SERVICE: 'WMS',
        REQUEST: 'GetMap',
        VERSION: '1.3.0',
        LAYERS: 'lp_pa_cbnd_bubun',
        STYLES: 'lp_pa_cbnd_bubun',
        CRS: 'EPSG:3857',
        FORMAT: 'image/png',
        TRANSPARENT: 'TRUE',
        KEY: vworldApiKey,
        DOMAIN: typeof window !== 'undefined' ? window.location.origin : '',
      },
      crossOrigin: 'anonymous',
    });

    const cadastralLayer = new TileLayer({
      source: cadastralSource,
      visible: showCadastralOverlay,
      opacity: cadastralOpacity,
      zIndex: 2,
    });

    const parcelSource = new VectorSource();
    parcelVectorSourceRef.current = parcelSource;
    const parcelVectorLayer = new VectorLayer({
      source: parcelSource,
      zIndex: 10,
      style: new Style({
        fill: new Fill({ color: 'rgba(239, 68, 68, 0.28)' }),
        stroke: new Stroke({
          color: '#dc2626',
          width: 3,
          lineDash: [7, 4],
        }),
      }),
    });

    const view = new View({
      center: fromLonLat([coords.lng, coords.lat]),
      zoom: zoomLevel,
      maxZoom: 19,
      minZoom: 6,
    });

    const map = new Map({
      target: mapTargetRef.current,
      layers: [baseLayer, cadastralLayer, parcelVectorLayer],
      view,
      controls: [],
    });

    const resizeTimer = window.setTimeout(() => {
      map.updateSize();
      fetchParcelAtLngLat(coords.lng, coords.lat, false, selectedAddress);
    }, 60);

    // Click anywhere on the map: either add freehand vertex OR designate VWorld parcel (Shift+Click to merge!)
    map.on('singleclick', (evt) => {
      const [clickedLng, clickedLat] = toLonLat(evt.coordinate);
      const roundedLat = +clickedLat.toFixed(6);
      const roundedLng = +clickedLng.toFixed(6);

      if (isDrawingPolyRef.current) {
        setDraftPolyPts((prev) => [...prev, [roundedLng, roundedLat]]);
        return;
      }

      const isShift = Boolean((evt.originalEvent as MouseEvent | undefined)?.shiftKey);
      fetchParcelAtLngLat(roundedLng, roundedLat, isShift);

      if (!isShift) {
        setCoords({ lat: roundedLat, lng: roundedLng });
        skipReverseGeocodeUntilRef.current = Date.now() + 500;
        reverseGeocodeCoordinate(roundedLat, roundedLng);
        map.getView().animate({
          center: evt.coordinate,
          duration: 260,
        });
      }
    });

    // 지도가 처음 그려질 때의 moveend는 건너뛴다 (지정해 둔 주소를 좌표 아래 다른 필지 주소로 덮어쓰지 않게)
    let firstMoveEnd = true;
    let lastCenter3857: number[] | null = map.getView().getCenter() || null;
    map.on('moveend', () => {
      const currentView = map.getView();
      const center3857 = currentView.getCenter();
      if (firstMoveEnd) {
        firstMoveEnd = false;
        lastCenter3857 = center3857 || lastCenter3857;
        return;
      }
      // 창 크기 변경·확대/축소처럼 중심이 거의 그대로면 주소를 다시 찾지 않는다 (지정한 지번이 옆 필지로 바뀌는 문제)
      const movedM =
        center3857 && lastCenter3857
          ? Math.hypot(center3857[0] - lastCenter3857[0], center3857[1] - lastCenter3857[1])
          : Infinity;
      const z0 = currentView.getZoom();
      if (typeof z0 === 'number') setZoomLevel(Math.round(z0));
      if (movedM < 10) return;
      lastCenter3857 = center3857 || lastCenter3857;
      if (center3857) {
        const [lng, lat] = toLonLat(center3857);
        const roundedLat = +lat.toFixed(5);
        const roundedLng = +lng.toFixed(5);
        setCoords({ lat: roundedLat, lng: roundedLng });
        if (Date.now() > skipReverseGeocodeUntilRef.current) {
          reverseGeocodeCoordinate(roundedLat, roundedLng);
        }
      }
      const z = currentView.getZoom();
      if (typeof z === 'number') {
        setZoomLevel(Math.round(z));
      }
    });

    olMapRef.current = map;
    baseTileLayerRef.current = baseLayer;
    cadastralWmsLayerRef.current = cadastralLayer;

    return () => {
      window.clearTimeout(resizeTimer);
      map.setTarget(undefined);
      olMapRef.current = null;
      baseTileLayerRef.current = null;
      cadastralWmsLayerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, vworldApiKey]);

  useEffect(() => {
    if (!baseTileLayerRef.current) return;
    const newSource = new XYZ({
      url: getVWorldWmtsUrl(baseLayerMode, vworldApiKey),
      crossOrigin: 'anonymous',
      maxZoom: 19,
      minZoom: 6,
    });
    baseTileLayerRef.current.setSource(newSource);
  }, [baseLayerMode, vworldApiKey]);

  useEffect(() => {
    if (!cadastralWmsLayerRef.current) return;
    cadastralWmsLayerRef.current.setVisible(showCadastralOverlay);
    cadastralWmsLayerRef.current.setOpacity(cadastralOpacity);
  }, [showCadastralOverlay, cadastralOpacity]);

  const handleFinishCustomPolygon = () => {
    if (draftPolyPts.length < 3) {
      setIsDrawingCustomPoly(false);
      setDraftPolyPts([]);
      return;
    }
    const cLng = +(
      draftPolyPts.reduce((s, p) => s + p[0], 0) / draftPolyPts.length
    ).toFixed(6);
    const cLat = +(
      draftPolyPts.reduce((s, p) => s + p[1], 0) / draftPolyPts.length
    ).toFixed(6);

    const mLat = 111132.92;
    const mLng = 111412.84 * Math.cos((cLat * Math.PI) / 180);
    let area2 = 0;
    for (let i = 0; i < draftPolyPts.length; i++) {
      const j = (i + 1) % draftPolyPts.length;
      const x1 = (draftPolyPts[i][0] - cLng) * mLng;
      const y1 = (draftPolyPts[i][1] - cLat) * mLat;
      const x2 = (draftPolyPts[j][0] - cLng) * mLng;
      const y2 = (draftPolyPts[j][1] - cLat) * mLat;
      area2 += x1 * y2 - x2 * y1;
    }
    const areaSqm = Math.max(25, Math.round(Math.abs(area2) * 0.5));
    const closedRing: [number, number][] = [...draftPolyPts, draftPolyPts[0]];

    setPickedMapParcels([
      {
        pnu: `CUSTOM_${Date.now()}`,
        jibun: '자유작도 대지경계',
        jimok: '대',
        areaSqm,
        ringLngLat: closedRing,
      },
    ]);
    setCoords({ lat: cLat, lng: cLng });
    reverseGeocodeCoordinate(cLat, cLng);
    setIsDrawingCustomPoly(false);
    setDraftPolyPts([]);
    olMapRef.current?.getView().animate({
      center: fromLonLat([cLng, cLat]),
      duration: 280,
    });
  };

  const handleMoveToCurrentGps = () => {
    if (!navigator.geolocation) {
      setSearchNotice('브라우저에서 위치 정보(GPS)를 지원하지 않습니다.');
      return;
    }
    setSearchNotice('현재 GPS 위치를 확인하는 중...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const la = +pos.coords.latitude.toFixed(5);
        const lo = +pos.coords.longitude.toFixed(5);
        setSearchNotice(null);
        flyToLocation(la, lo, '내 현재 위치 대지', 18);
        reverseGeocodeCoordinate(la, lo);
      },
      () => {
        setSearchNotice('위치 권한이 거부되었거나 GPS를 확인할 수 없습니다.');
      },
      { enableHighAccuracy: true, timeout: 7000 }
    );
  };

  const flyToLocation = useCallback(
    (lat: number, lng: number, addressText: string, targetZoom = 18) => {
      skipReverseGeocodeUntilRef.current = Date.now() + 800;
      setSelectedAddress(addressText);
      setCoords({ lat, lng });
      fetchParcelAtLngLat(lng, lat, false, addressText);

      const map = olMapRef.current;
      if (map) {
        map.getView().animate({
          center: fromLonLat([lng, lat]),
          zoom: targetZoom,
          duration: 450,
        });
      }
    },
    []
  );

  const handleSearchAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    const query = searchQuery.trim();
    if (!query) return;

    setIsSearching(true);
    setSearchNotice(null);

    try {
      const collected: SearchResultItem[] = [];

      const endpoints = [
        `/req/search?service=search&request=search&version=2.0&crs=EPSG:4326&size=10&page=1&query=${encodeURIComponent(
          query
        )}&type=address&category=parcel&format=json&errorformat=json&key=${vworldApiKey}`,
        `/req/search?service=search&request=search&version=2.0&crs=EPSG:4326&size=10&page=1&query=${encodeURIComponent(
          query
        )}&type=address&category=road&format=json&errorformat=json&key=${vworldApiKey}`,
        `/req/search?service=search&request=search&version=2.0&crs=EPSG:4326&size=10&page=1&query=${encodeURIComponent(
          query
        )}&type=place&format=json&errorformat=json&key=${vworldApiKey}`,
      ];

      const responses = await Promise.allSettled(
        endpoints.map((relUrl) => fetchVWorldJson(relUrl))
      );

      responses.forEach((res, idx) => {
        if (
          res.status === 'fulfilled' &&
          res.value?.response?.status === 'OK'
        ) {
          const items = res.value?.response?.result?.items || [];
          items.forEach((item: any, itemIdx: number) => {
            const lng = parseFloat(item.point?.x);
            const lat = parseFloat(item.point?.y);
            if (!isNaN(lat) && !isNaN(lng)) {
              const roadAddr = item.address?.road || '';
              const parcelAddr = item.address?.parcel || '';
              const addrStr = roadAddr || parcelAddr || item.title || query;
              const titleStr =
                item.title ||
                parcelAddr ||
                roadAddr ||
                `검색 대지 ${itemIdx + 1}`;

              collected.push({
                id: `vw-${idx}-${itemIdx}-${lng}-${lat}`,
                title: titleStr.replace(/<[^>]*>?/gm, ''),
                address: addrStr.replace(/<[^>]*>?/gm, ''),
                lat,
                lng,
                category:
                  idx === 0 ? 'PARCEL' : idx === 1 ? 'ROAD' : 'PLACE',
              });
            }
          });
        }
      });

      if (collected.length > 0) {
        setSearchResults(collected);
        const first = collected[0];
        flyToLocation(first.lat, first.lng, first.address, 18);
      } else {
        const matched = PRESET_KOREA_SITES.filter(
          (p) => p.address.includes(query) || p.title.includes(query)
        );
        if (matched.length > 0) {
          setSearchResults(matched);
          flyToLocation(matched[0].lat, matched[0].lng, matched[0].address, 18);
        } else {
          setSearchNotice('입력하신 주소 기준으로 좌표를 설정합니다.');
        }
      }
    } catch {
      setSearchNotice('추천 대지 목록에서 선택하거나 주소를 입력해 주세요.');
    } finally {
      setIsSearching(false);
    }
  };

  const handleCaptureOpenLayersMap = useCallback(async () => {
    const map = olMapRef.current;
    if (!map) return;

    setIsCapturing(true);

    try {
      const currentView = map.getView();
      currentView.cancelAnimations();
      currentView.setCenter(fromLonLat([coords.lng, coords.lat]));
      map.updateSize();
      map.renderSync();

      const size = map.getSize() || [1120, 768];
      const viewW = size[0];
      const viewH = size[1];

      // Compute exact 1120:768 crop box centered on the OpenLayers viewport
      const targetAspect = 1120 / 768;
      let cropW = viewW;
      let cropH = viewH;
      if (viewW / viewH > targetAspect) {
        cropH = viewH;
        cropW = viewH * targetAspect;
      } else {
        cropW = viewW;
        cropH = viewW / targetAspect;
      }
      const cropLeft = (viewW - cropW) / 2;
      const cropTop = (viewH - cropH) / 2;
      const cropRight = cropLeft + cropW;
      const cropBottom = cropTop + cropH;

      // Exact geographic bounding box [westLng, southLat, eastLng, northLat] of the 1120x768 canvas!
      const topLeft3857 = map.getCoordinateFromPixel([cropLeft, cropTop]);
      const bottomRight3857 = map.getCoordinateFromPixel([
        cropRight,
        cropBottom,
      ]);

      let mapBbox: [number, number, number, number] | undefined = undefined;
      if (topLeft3857 && bottomRight3857) {
        const [westLng, northLat] = toLonLat(topLeft3857);
        const [eastLng, southLat] = toLonLat(bottomRight3857);
        mapBbox = [westLng, southLat, eastLng, northLat];
      }

      setTargetAddressForCoord(coords.lat, coords.lng, selectedAddress);
      // Pre-fetch real GIS building footprints, road network, zoning, and transit for the exact mapBbox!
      const ds = await fetchRealSiteGisData(
        coords.lat,
        coords.lng,
        250,
        vworldApiKey,
        mapBbox
      );

      // Register exact picked/merged cadastral parcels from MapModal so ALL tabs share the exact polygon(s)!
      if (pickedMapParcels.length > 0 && mapBbox) {
        const convertedParcels: RealGisParcel[] = pickedMapParcels.map((mp, idx) => {
          const canvasPts = mp.ringLngLat
            .slice(0, -1)
            .map(([lon, la]) => latLngToCanvasOffset(la, lon, ds.bbox));
          let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
          canvasPts.forEach((p) => {
            if (p.x < minX) minX = p.x;
            if (p.x > maxX) maxX = p.x;
            if (p.y < minY) minY = p.y;
            if (p.y > maxY) maxY = p.y;
          });
          const cx = +((minX + maxX) / 2).toFixed(1);
          const cy = +((minY + maxY) / 2).toFixed(1);
          const matchedFromDs = ds.parcels.find((dp) => dp.pnu === mp.pnu);
          return (
            matchedFromDs || {
              id: `map-picked-${idx}-${mp.pnu}`,
              pnu: mp.pnu,
              x: cx,
              y: cy,
              points: canvasPts.map((p) => ({
                x: +(p.x - cx).toFixed(1),
                y: +(p.y - cy).toFixed(1),
              })),
              jibun: mp.jibun,
              jimok: mp.jimok,
              jimokName: mp.jimok,
              areaSqm: mp.areaSqm,
              officialPricePerSqm: mp.jiga,
            }
          );
        });
        setCustomTargetParcelsForCoord(coords.lat, coords.lng, convertedParcels, ds.bbox);
      } else {
        setCustomTargetParcelsForCoord(coords.lat, coords.lng, []);
      }

      // Temporarily hide the red selection vector layer while capturing clean background satellite/map raster!
      if (parcelVectorSourceRef.current) {
        parcelVectorSourceRef.current.clear();
        map.renderSync();
      }

      // Composite OpenLayers layers onto a full viewW x viewH staging canvas
      const stageCanvas = document.createElement('canvas');
      stageCanvas.width = viewW;
      stageCanvas.height = viewH;
      const stageCtx = stageCanvas.getContext('2d')!;

      stageCtx.fillStyle =
        baseLayerMode === 'Base_Satellite' ? '#171717' : '#f5f5f4';
      stageCtx.fillRect(0, 0, viewW, viewH);

      const layerCanvases = mapTargetRef.current?.querySelectorAll(
        '.ol-layer canvas'
      ) as NodeListOf<HTMLCanvasElement> | undefined;

      let drawnAnyLayer = false;

      if (layerCanvases && layerCanvases.length > 0) {
        layerCanvases.forEach((canvasEl) => {
          if (canvasEl.width > 0 && canvasEl.height > 0) {
            const opacity =
              canvasEl.parentElement?.style.opacity ||
              canvasEl.style.opacity ||
              '1';
            stageCtx.globalAlpha = Number(opacity);
            stageCtx.setTransform(1, 0, 0, 1, 0, 0);
            stageCtx.drawImage(canvasEl, 0, 0, viewW, viewH);
            drawnAnyLayer = true;
          }
        });
      }

      stageCtx.setTransform(1, 0, 0, 1, 0, 0);
      stageCtx.globalAlpha = 1;

      // Crop exact 1120x768 region into exportCanvas so pixel (0,0)..(1120,768) matches mapBbox 1:1!
      const exportCanvas = document.createElement('canvas');
      exportCanvas.width = 1120;
      exportCanvas.height = 768;
      const exportCtx = exportCanvas.getContext('2d')!;
      exportCtx.drawImage(
        stageCanvas,
        cropLeft,
        cropTop,
        cropW,
        cropH,
        0,
        0,
        1120,
        768
      );

      let dataUrl = '';
      if (drawnAnyLayer) {
        try {
          dataUrl = exportCanvas.toDataURL('image/png');
        } catch {
          dataUrl = '';
        }
      }

      if (!dataUrl || dataUrl.length < 1000) {
        const fallbackCanvas = document.createElement('canvas');
        fallbackCanvas.width = 1120;
        fallbackCanvas.height = 768;
        renderUrbanMapToCanvas(fallbackCanvas, {
          address: selectedAddress,
          lat: coords.lat,
          lng: coords.lng,
          zoomLevel: Math.max(1, 20 - zoomLevel),
          mapStyle:
            baseLayerMode === 'Base_Satellite'
              ? 'satellite'
              : baseLayerMode === 'Base_white'
              ? 'cad'
              : 'hybrid',
        });
        dataUrl = fallbackCanvas.toDataURL('image/png');
      }

      onApplySiteMap({
        dataUrl,
        address: selectedAddress,
        lat: coords.lat,
        lng: coords.lng,
        zoomLevel,
        mapBbox,
        mapStyle: baseLayerMode,
        cadastralOverlay: showCadastralOverlay,
        autoGenerateDiagram,
      });
      onClose();
    } finally {
      setIsCapturing(false);
    }
  }, [
    baseLayerMode,
    selectedAddress,
    coords.lat,
    coords.lng,
    zoomLevel,
    showCadastralOverlay,
    autoGenerateDiagram,
    vworldApiKey,
    pickedMapParcels,
    onApplySiteMap,
    onClose,
  ]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isDrawingCustomPoly) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, isDrawingCustomPoly, onClose]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-neutral-950/75 backdrop-blur-xs flex items-center justify-center p-0 md:p-4 select-none">
      <div className="w-full max-w-6xl bg-white md:border-2 border-neutral-950 shadow-2xl overflow-hidden flex flex-col h-[100dvh] md:h-auto max-h-[100dvh] md:max-h-[92vh]">
        {/* Modal Header (BIG/OMA Stark Black Bar) */}
        <div className="px-4 md:px-6 py-3 md:py-4 bg-neutral-950 text-white flex items-start md:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-black tracking-tight">
              분석할 대지를 지정하세요
            </h2>
            <ol className="flex flex-wrap items-center gap-1.5 mt-2 text-[11px]">
              {[
                { n: 1, label: '주소 검색', done: selectedAddress.trim().length > 0 },
                { n: 2, label: '지도에서 필지 클릭', done: pickedMapParcels.length > 0 },
                { n: 3, label: '분석 시작', done: false },
              ].map((st, i, arr) => {
                const active = !st.done && (i === 0 || arr[i - 1].done);
                return (
                  <li key={st.n} className="flex items-center gap-1.5 whitespace-nowrap">
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border ${
                        st.done
                          ? 'bg-emerald-500 border-emerald-500 text-neutral-950 font-bold'
                          : active
                          ? 'bg-white border-white text-neutral-950 font-bold'
                          : 'border-neutral-600 text-neutral-400'
                      }`}
                    >
                      <span>{st.done ? '✓' : st.n}</span>
                      <span>{st.label}</span>
                    </span>
                    {i < arr.length - 1 && <span className="text-neutral-600">→</span>}
                  </li>
                );
              })}
            </ol>
          </div>

          <div className="flex items-center gap-2 md:gap-3 shrink-0">
            <button
              onClick={onClose}
              className="hidden sm:inline-block text-[11px] px-2.5 py-1 border border-neutral-700 text-neutral-300 hover:text-white hover:border-neutral-400"
              title="지정하지 않고 예시 대지(성수동2가 315-71)로 둘러봅니다"
            >
              예시 대지로 둘러보기
            </button>
            <button
              onClick={onClose}
              aria-label="닫기"
              title="닫기 (Esc)"
              className="p-1.5 bg-white text-neutral-950 hover:bg-neutral-200 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="flex-1 grid grid-cols-1 md:grid-cols-12 md:min-h-[540px] overflow-y-auto md:overflow-hidden">
          {/* Left Column: Address Search & Cadastral Controls */}
          <div className="order-2 md:order-1 md:col-span-4 border-t md:border-t-0 md:border-r border-neutral-950 p-4 md:p-5 flex flex-col justify-between bg-white md:overflow-y-auto">
            <div className="space-y-4">
              {/* VWorld Address Search Form + Current GPS Button */}
              <form onSubmit={handleSearchAddress}>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-black text-neutral-950">
                    <span className="inline-flex items-center justify-center w-4 h-4 mr-1 rounded-full bg-neutral-950 text-white text-[10px]">1</span>
                    주소로 찾기
                  </label>
                  <button
                    type="button"
                    onClick={handleMoveToCurrentGps}
                    className="px-2 py-0.5 bg-neutral-100 hover:bg-neutral-950 hover:text-white border border-neutral-950 text-[10px] font-black transition-colors"
                    title="현재 내 위치(GPS)로 지도를 이동합니다"
                  >
                    📍 내 위치 이동
                  </button>
                </div>
                <div className="flex border border-neutral-950">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      autoFocus
                      onFocus={(e) => e.currentTarget.select()}
                      placeholder="예) 성수동2가 315-71 · 테헤란로 152"
                      className="w-full pl-9 pr-3 py-2.5 bg-white text-sm font-bold text-neutral-950 focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={isSearching}
                    className="px-4 py-2 bg-neutral-950 hover:bg-neutral-800 text-white text-xs font-black uppercase shrink-0 flex items-center gap-1"
                  >
                    {isSearching && (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    )}
                    <span>검색</span>
                  </button>
                </div>
                {searchNotice && (
                  <p className="text-[11px] text-neutral-600 mt-1">
                    {searchNotice}
                  </p>
                )}
              </form>

              {/* Cadastral WMS (LP_PA_CBND_BUBUN) Overlay Toggle */}
              <div className="p-3 bg-neutral-50 border border-neutral-300 space-y-2">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-xs font-black text-neutral-950">
                      지적도 경계선
                    </div>
                    <div className="text-[10px] text-neutral-600">
                      필지 경계를 지도 위에 겹쳐 보여 줍니다
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowCadastralOverlay((v) => !v)}
                    className={`px-3 py-1 font-mono text-xs font-bold border border-neutral-950 transition-colors ${
                      showCadastralOverlay
                        ? 'bg-neutral-950 text-white'
                        : 'bg-white text-neutral-950'
                    }`}
                  >
                    {showCadastralOverlay ? '켬' : '끔'}
                  </button>
                </div>

                {showCadastralOverlay && (
                  <div>
                    <div className="flex justify-between font-mono text-[10px] text-neutral-600 mb-1">
                      <span>선 진하기</span>
                      <span>{Math.round(cadastralOpacity * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0.2}
                      max={1}
                      step={0.05}
                      value={cadastralOpacity}
                      onChange={(e) =>
                        setCadastralOpacity(parseFloat(e.target.value))
                      }
                      className="w-full accent-neutral-950 h-1.5 bg-neutral-300 cursor-pointer"
                    />
                  </div>
                )}
              </div>

              {/* Selected Site Coordinates & Live Picked Parcel Summary */}
              <div
                className={`p-3.5 border-2 space-y-1.5 ${
                  pickedMapParcels.length > 0 ? 'border-red-600 bg-red-50/40' : 'border-dashed border-neutral-400 bg-white'
                }`}
              >
                <div className="flex items-center justify-between text-xs font-black text-neutral-950">
                  <span>
                    <span className="inline-flex items-center justify-center w-4 h-4 mr-1 rounded-full bg-neutral-950 text-white text-[10px]">2</span>
                    선택한 대지
                  </span>
                  {pickedMapParcels.length > 0 ? (
                    <span className="text-[10px] font-bold text-emerald-700">✓ 필지 선택됨</span>
                  ) : (
                    <span className="text-[10px] font-bold text-amber-700">지도에서 필지를 클릭하세요</span>
                  )}
                </div>
                <div className="text-xs font-black text-neutral-950 truncate">
                  {selectedAddress}
                </div>
                <div className="font-mono text-[10px] text-neutral-400">
                  {coords.lat.toFixed(5)}°N, {coords.lng.toFixed(5)}°E
                </div>
                {pickedMapParcels.length > 0 && (
                  <div className="pt-1.5 border-t border-neutral-200 flex items-center justify-between text-[11px]">
                    <span className="font-bold text-red-600">
                      선택 필지 {pickedMapParcels.length}개 · 약{' '}
                      {pickedMapParcels
                        .reduce((s, p) => s + p.areaSqm, 0)
                        .toLocaleString()}
                      ㎡
                    </span>
                    {pickedMapParcels.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setPickedMapParcels((prev) => prev.slice(0, 1))}
                        className="text-[10px] underline text-neutral-500 hover:text-neutral-950"
                      >
                        합필 해제
                      </button>
                    )}
                  </div>
                )}
                <div className="text-[10px] text-neutral-500">
                  💡 필지를 클릭하면 경계가 빨갛게 잡혀요. 여러 필지를 묶으려면 <b>Shift+클릭</b>.
                </div>

                {/* Direct Custom Polygon Site Drawing Controls */}
                <div className="pt-2 border-t border-neutral-200 space-y-1.5">
                  {!isDrawingCustomPoly ? (
                    <button
                      type="button"
                      onClick={() => {
                        setDraftPolyPts([]);
                        setIsDrawingCustomPoly(true);
                      }}
                      className="w-full py-1.5 bg-white hover:bg-neutral-100 border border-neutral-300 text-neutral-700 text-[11px] font-bold transition-colors"
                      title="지적도 필지와 무관한 마스터플랜·블록·캠퍼스 대지 경계를 지도 위에 직접 꼭짓점을 찍어 그립니다"
                    >
                      ✏ 필지와 상관없이 경계 직접 그리기 (블록·마스터플랜)
                    </button>
                  ) : (
                    <div className="p-2 bg-neutral-950 text-white space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] font-bold">
                        <span className="text-amber-300">
                          ✏ 지도 위 꼭짓점 클릭 중 ({draftPolyPts.length}점)
                        </span>
                        {draftPolyPts.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setDraftPolyPts((p) => p.slice(0, -1))}
                            className="text-[10px] underline text-neutral-300"
                          >
                            마지막 점 취소
                          </button>
                        )}
                      </div>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          disabled={draftPolyPts.length < 3}
                          onClick={handleFinishCustomPolygon}
                          className="flex-1 py-1.5 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-neutral-950 font-black text-xs"
                        >
                          ✓ 다각형 완료 ({draftPolyPts.length}/3점↑)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setIsDrawingCustomPoly(false);
                            setDraftPolyPts([]);
                          }}
                          className="px-2.5 py-1.5 bg-neutral-800 text-white text-xs font-bold"
                        >
                          취소
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Search Results / Representative Sites */}
              <div>
                <div className="text-[11px] font-bold text-neutral-500 mb-2">
                  검색 결과 · 예시 대지 ({searchResults.length})
                </div>
                <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
                  {searchResults.map((item) => {
                    const isCurrent = selectedAddress === item.address;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() =>
                          flyToLocation(item.lat, item.lng, item.address, 18)
                        }
                        className={`w-full p-2.5 border text-left transition-colors flex items-start justify-between gap-2 ${
                          isCurrent
                            ? 'bg-neutral-950 border-neutral-950 text-white'
                            : 'bg-white border-neutral-300 hover:border-neutral-950 text-neutral-900'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold truncate">
                            {item.title}
                          </div>
                          <div
                            className={`text-[11px] mt-0.5 truncate ${
                              isCurrent ? 'text-neutral-300' : 'text-neutral-500'
                            }`}
                          >
                            {item.address}
                          </div>
                        </div>
                        <span
                          className={`font-mono text-[9px] px-1.5 py-0.5 border shrink-0 ${
                            isCurrent
                              ? 'border-white text-white'
                              : 'border-neutral-950 text-neutral-950'
                          }`}
                        >
                          {item.category}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-neutral-200 mt-3">
              <label className="flex items-center gap-2.5 p-2.5 bg-neutral-50 border border-neutral-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoGenerateDiagram}
                  onChange={(e) => setAutoGenerateDiagram(e.target.checked)}
                  className="accent-neutral-950"
                />
                <span className="text-xs font-bold text-neutral-950">
                  분석이 끝나면 도판도 바로 그리기
                </span>
              </label>
            </div>
          </div>

          {/* Right Column: OpenLayers VWorld Map Viewport */}
          <div className="order-1 md:order-2 md:col-span-8 relative bg-neutral-200 flex flex-col min-h-[58dvh] md:min-h-0">
            {/* Floating VWorld Base Layer Mode Buttons & Zoom Controls */}
            <div className="absolute top-2 md:top-4 left-2 md:left-4 right-2 md:right-4 z-20 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
              <div className="flex items-center bg-white border border-neutral-950 shadow-lg pointer-events-auto">
                {(
                  [
                    {
                      id: 'Base_Satellite',
                      label: '항공사진',
                    },
                    {
                      id: 'Base',
                      label: '일반지도',
                    },
                    {
                      id: 'Base_white',
                      label: '백지도',
                    },
                  ] as Array<{ id: VWorldBaseLayerType; label: string }>
                ).map((mode, idx) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => setBaseLayerMode(mode.id)}
                    className={`px-2.5 md:px-3.5 py-2 text-xs font-black whitespace-nowrap transition-colors ${
                      idx > 0 ? 'border-l border-neutral-950' : ''
                    } ${
                      baseLayerMode === mode.id
                        ? 'bg-neutral-950 text-white'
                        : 'bg-white text-neutral-950 hover:bg-neutral-100'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center bg-white border border-neutral-950 shadow-lg pointer-events-auto">
                <button
                  type="button"
                  onClick={() => setShowCadastralOverlay((v) => !v)}
                  className={`px-3 py-2 text-xs font-black uppercase border-r border-neutral-950 ${
                    showCadastralOverlay
                      ? 'bg-neutral-950 text-white'
                      : 'bg-white text-neutral-950'
                  }`}
                >
                  지적선 {showCadastralOverlay ? '켬' : '끔'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const view = olMapRef.current?.getView();
                    if (view) {
                      view.animate({
                        zoom: Math.min(19, (view.getZoom() || 18) + 1),
                        duration: 200,
                      });
                    }
                  }}
                  className="p-2 hover:bg-neutral-100 text-neutral-950"
                  aria-label="확대"
                  title="확대"
                >
                  <ZoomIn className="w-4 h-4" />
                </button>
                <span className="font-mono text-xs font-bold px-2 text-neutral-950">
                  Z.{zoomLevel}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const view = olMapRef.current?.getView();
                    if (view) {
                      view.animate({
                        zoom: Math.max(6, (view.getZoom() || 18) - 1),
                        duration: 200,
                      });
                    }
                  }}
                  className="p-2 hover:bg-neutral-100 text-neutral-950 border-l border-neutral-200"
                  aria-label="축소"
                  title="축소"
                >
                  <ZoomOut className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* OpenLayers Map Target Container */}
            <div className="flex-1 relative overflow-hidden">
              <div ref={mapTargetRef} className="w-full h-full bg-neutral-200" />

              {/* Subtle Center Crosshair (only shown when no real parcel polygon is highlighted yet) */}
              {pickedMapParcels.length === 0 && (
                <div className="absolute inset-0 pointer-events-none flex items-center justify-center z-10">
                  <div className="w-56 h-40 border-2 border-dashed border-red-600 bg-red-600/10 flex flex-col items-center justify-center">
                    <div className="px-3 py-1.5 bg-neutral-950 text-white text-[11px] font-bold">
                      분석할 필지를 클릭하세요
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="px-3 md:px-6 py-3 md:py-4 bg-white border-t border-neutral-950 flex items-center justify-between gap-3">
              <div className="min-w-0 text-xs">
                {pickedMapParcels.length > 0 ? (
                  <>
                    <div className="font-black text-neutral-950 truncate">{selectedAddress}</div>
                    <div className="text-neutral-500">
                      {pickedMapParcels.length}필지 · 약 {pickedMapParcels.reduce((s, p) => s + p.areaSqm, 0).toLocaleString()}㎡ — 정확한 면적은 분석 때 토지대장으로 다시 확인해요
                    </div>
                  </>
                ) : (
                  <div className="text-neutral-500">
                    필지를 고르지 않으면 검색한 위치에서 가장 가까운 필지로 분석합니다.
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={onClose}
                  className="hidden sm:inline-block px-4 py-2.5 bg-white hover:bg-neutral-100 border border-neutral-300 text-neutral-700 text-xs font-bold"
                >
                  닫기
                </button>
                <button
                  type="button"
                  disabled={isCapturing}
                  onClick={handleCaptureOpenLayersMap}
                  className="px-4 md:px-6 py-3 bg-red-600 hover:bg-red-500 disabled:opacity-60 text-white text-sm font-black flex items-center gap-2 shadow-lg shrink-0 whitespace-nowrap"
                >
                  {isCapturing && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{isCapturing ? '지도 캡처 중…' : '이 대지로 분석 시작 →'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
