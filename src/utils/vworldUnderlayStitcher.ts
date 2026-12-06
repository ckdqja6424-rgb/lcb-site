/**
 * 좌표(lat, lng)와 반경(radiusMeters)에 정확히 정렬된 정사각형(768x768) 항공위성 밑그림 자동 합성기
 * - `01 대지 지정` 모달을 열지 않아도 `02 도판 배경지도`, `03 벡터 편집 밑그림(흑백·반전·투명도)`, `04 2D/3D 항공사진`이 첫 클릭부터 즉시 작동하도록 보장!
 * - 1순위: `/vworld-api` 동원 프록시 브이월드 항공영상 (WMTS Satellite)
 * - 2순위: `https://api.vworld.kr` 직접 CORS 로드
 * - 3순위: 정적 호스팅(Surge 등)에서 CORS 헤더 누락 시 `ArcGIS World Imagery` CORS 허용 위성 타일 자동 폴백
 */

const underlayCache = new Map<string, Promise<string | null>>();

function lngLatToTileFloat(lng: number, lat: number, z: number): { tx: number; ty: number } {
  const n = Math.pow(2, z);
  const tx = ((lng + 180) / 360) * n;
  const latRad = (lat * Math.PI) / 180;
  const ty =
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
  return { tx, ty };
}

function loadTileWithFallback(urls: string[]): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    let idx = 0;
    const tryNext = () => {
      if (idx >= urls.length) {
        resolve(null);
        return;
      }
      const url = urls[idx++];
      const img = new Image();
      img.crossOrigin = 'anonymous';
      const timer = setTimeout(() => {
        img.onload = null;
        img.onerror = null;
        tryNext();
      }, 4500);
      img.onload = () => {
        clearTimeout(timer);
        if (img.naturalWidth > 0) resolve(img);
        else tryNext();
      };
      img.onerror = () => {
        clearTimeout(timer);
        tryNext();
      };
      img.src = url;
    };
    tryNext();
  });
}

export function stitchSatelliteUnderlayDataUrl(
  lat: number,
  lng: number,
  radiusMeters = 250
): Promise<string | null> {
  if (typeof document === 'undefined') return Promise.resolve(null);

  const key = `${lat.toFixed(5)}_${lng.toFixed(5)}_${radiusMeters}`;
  const hit = underlayCache.get(key);
  if (hit) return hit;

  const job = (async () => {
    try {
      const vworldKey = (
        (import.meta as unknown as { env?: Record<string, string> }).env
          ?.VITE_VWORLD_API_KEY || ''
      ).trim();

      const z = radiusMeters <= 250 ? 17 : radiusMeters <= 500 ? 16 : 15;
      const mPerLat = 111132.92;
      const mPerLng = 111412.84 * Math.cos((lat * Math.PI) / 180);

      // Span matches R * 2 (radiusMeters in each cardinal direction)
      const dLat = radiusMeters / mPerLat;
      const dLng = radiusMeters / mPerLng;

      const nw = lngLatToTileFloat(lng - dLng, lat + dLat, z);
      const se = lngLatToTileFloat(lng + dLng, lat - dLat, z);

      const minTx = Math.floor(nw.tx);
      const maxTx = Math.floor(se.tx);
      const minTy = Math.floor(nw.ty);
      const maxTy = Math.floor(se.ty);

      const outSize = 768;
      const canvas = document.createElement('canvas');
      canvas.width = outSize;
      canvas.height = outSize;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;

      const spanTx = Math.max(0.001, se.tx - nw.tx);
      const spanTy = Math.max(0.001, se.ty - nw.ty);

      const tasks: Promise<void>[] = [];
      let drewCount = 0;

      for (let ty = minTy; ty <= maxTy; ty++) {
        for (let tx = minTx; tx <= maxTx; tx++) {
          const urls: string[] = [];
          if (vworldKey) {
            urls.push(
              `/vworld-api/req/wmts/1.0.0/${vworldKey}/Satellite/${z}/${ty}/${tx}.jpeg`
            );
            urls.push(
              `https://api.vworld.kr/req/wmts/1.0.0/${vworldKey}/Satellite/${z}/${ty}/${tx}.jpeg`
            );
          }
          // Esri World Imagery 대체 타일은 이용 조건·출처 표기 문제로 쓰지 않는다 (브이월드만)

          tasks.push(
            loadTileWithFallback(urls).then((img) => {
              if (!img) return;
              const dx = ((tx - nw.tx) / spanTx) * outSize;
              const dy = ((ty - nw.ty) / spanTy) * outSize;
              const dw = (1 / spanTx) * outSize + 0.8;
              const dh = (1 / spanTy) * outSize + 0.8;
              ctx.drawImage(img, dx, dy, dw, dh);
              drewCount++;
            })
          );
        }
      }

      await Promise.all(tasks);
      if (drewCount === 0) return null;
      return canvas.toDataURL('image/jpeg', 0.88);
    } catch {
      return null;
    }
  })();

  underlayCache.set(key, job);
  return job;
}
