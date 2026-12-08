/**
 * Universal VWorld API & Korean NSDI / NGII GIS Fetcher
 * - Native VWorld JSONP for /req/data, /req/search, /req/address
 * - Native VWorld GeoServer WFS JSONP for /ned/wfs/getBuildingUseWFS (dt_d198: 국토교통부 GIS건물통합정보)
 *   and /ned/wfs/getLandCharacteristicsWFS (dt_d194: 국토교통부 토지특성 및 개별공시지가)
 * - Pure-TypeScript MVT (.pbf) VectorTile decoder for NGII (국토지리정보원) 실폭도로 (roadface) & 도로중심선 (roadcl)
 */

let jsonpCounter = 0;

/**
 * VWorld는 한꺼번에 요청이 몰리면 429(요청 과다)·502로 일부를 거절한다.
 * 동시에 나가는 요청 수를 묶어 두면 거절이 크게 줄어든다.
 */
const VWORLD_MAX_CONCURRENT = 4;
let vworldInFlight = 0;
const vworldQueue: (() => void)[] = [];
export async function withVWorldSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (vworldInFlight >= VWORLD_MAX_CONCURRENT) {
    await new Promise<void>((res) => vworldQueue.push(res));
  }
  vworldInFlight++;
  try {
    return await fn();
  } finally {
    vworldInFlight--;
    const next = vworldQueue.shift();
    if (next) next();
  }
}

export function fetchVWorldJsonp(
  fullVworldUrl: string,
  timeoutMs = 7500,
  customCallbackParam?: string
): Promise<any> {
  return withVWorldSlot(() => fetchVWorldJsonpRaw(fullVworldUrl, timeoutMs, customCallbackParam));
}

function fetchVWorldJsonpRaw(
  fullVworldUrl: string,
  timeoutMs: number,
  customCallbackParam?: string
): Promise<any> {
  return new Promise((resolve, reject) => {
    const callbackName = `__vworld_cb_${Date.now()}_${++jsonpCounter}`;
    const script = document.createElement('script');
    let settled = false;

    const cleanup = () => {
      try {
        delete (window as any)[callbackName];
      } catch {
        (window as any)[callbackName] = undefined;
      }
      if (script.parentNode) {
        script.parentNode.removeChild(script);
      }
    };

    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('VWorld JSONP timeout'));
    }, timeoutMs);

    (window as any)[callbackName] = (data: any) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      cleanup();
      resolve(data);
    };

    script.onerror = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      cleanup();
      reject(new Error('VWorld JSONP script error'));
    };

    const sep = fullVworldUrl.includes('?') ? '&' : '?';
    if (customCallbackParam) {
      script.src = `${fullVworldUrl}${sep}${customCallbackParam}${callbackName}`;
    } else {
      script.src = `${fullVworldUrl}${sep}callback=${callbackName}`;
    }
    document.head.appendChild(script);
  });
}

/**
 * Fetch VWorld NED WFS GeoServer endpoints (getBuildingUseWFS dt_d198, getLandCharacteristicsWFS dt_d194)
 * using native GeoServer JSONP (output=text/javascript&format_options=callback:...)
 */
export async function fetchVWorldNedWfsJsonp(
  wfsEndpointPath: string,
  timeoutMs = 8000
): Promise<any> {
  const cleanRel = wfsEndpointPath.startsWith('/')
    ? wfsEndpointPath
    : `/${wfsEndpointPath}`;
  const targetUrl = `https://api.vworld.kr${cleanRel}`;
  return fetchVWorldJsonp(
    `${targetUrl}&output=text/javascript`,
    timeoutMs,
    'format_options=callback:'
  );
}

export async function fetchVWorldJson(
  relativePathWithSlash: string
): Promise<any> {
  const cleanRel = relativePathWithSlash.startsWith('/')
    ? relativePathWithSlash
    : `/${relativePathWithSlash}`;

  const targetUrl = `https://api.vworld.kr${cleanRel}`;

  // 1. For /req/search, /req/address, /req/data: Native JSONP works everywhere with zero CORS issues!
  if (
    cleanRel.startsWith('/req/search') ||
    cleanRel.startsWith('/req/address') ||
    cleanRel.startsWith('/req/data')
  ) {
    try {
      const jsonpData = await fetchVWorldJsonp(targetUrl);
      if (jsonpData && typeof jsonpData === 'object') {
        return jsonpData;
      }
    } catch {
      // Fall through to local or CORS proxy
    }
  }

  // 1B. For /ned/wfs/...: Native GeoServer WFS JSONP works everywhere!
  if (cleanRel.startsWith('/ned/wfs/')) {
    try {
      const wfsData = await fetchVWorldNedWfsJsonp(cleanRel);
      if (wfsData && typeof wfsData === 'object') {
        return wfsData;
      }
    } catch {
      // Fall through
    }
  }

  // 2. Same-origin proxy: Vite dev/preview proxy, vercel.json rewrites, netlify.toml redirects.
  //    (공개 CORS 프록시는 API 키가 제3자 서버를 거치므로 사용하지 않음)
  try {
    const parsed = await withVWorldSlot(async () => {
      const resp = await fetch(`/vworld-api${cleanRel}`);
      if (!resp.ok) return null;
      const trimmed = (await resp.text()).trim();
      return trimmed.startsWith('{') ? JSON.parse(trimmed) : null;
    });
    if (parsed) return parsed;
  } catch {
    // fall through
  }

  throw new Error(`Failed to fetch VWorld API: ${cleanRel}`);
}

export interface MvtDecodedFeature {
  id: number;
  type: number; // 1 = Point, 2 = LineString, 3 = Polygon
  properties: Record<string, any>;
  rings: [number, number][][]; // Array of rings/lines in [lng, lat]
}

export function lonToTileX(lon: number, zoom: number): number {
  return Math.floor(((lon + 180) / 360) * Math.pow(2, zoom));
}

export function latToTileY(lat: number, zoom: number): number {
  const rad = (lat * Math.PI) / 180;
  return Math.floor(
    ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) *
      Math.pow(2, zoom)
  );
}

/**
 * Pure TypeScript Mapbox Vector Tile (.pbf) decoder (zero external dependencies)
 * Used for NGII (국토지리정보원) 실폭도로 (roadface) & 도로중심선 (roadcl) PBF tiles
 */
export function parseMvtPbf(
  buffer: ArrayBuffer,
  tileZ: number,
  tileX: number,
  tileY: number
): Record<string, MvtDecodedFeature[]> {
  const bytes = new Uint8Array(buffer);
  let pos = 0;

  function readVarint(): number {
    let res = 0;
    let shift = 0;
    while (pos < bytes.length) {
      const b = bytes[pos++];
      res += (b & 0x7f) * Math.pow(2, shift);
      if ((b & 0x80) === 0) return res;
      shift += 7;
    }
    return res;
  }

  function readSVarint(): number {
    const v = readVarint();
    return v % 2 === 1 ? -(v + 1) / 2 : v / 2;
  }

  function readString(end: number): string {
    const sub = bytes.subarray(pos, end);
    pos = end;
    return new TextDecoder().decode(sub);
  }

  function skipField(wireType: number): void {
    if (wireType === 0) readVarint();
    else if (wireType === 1) pos += 8;
    else if (wireType === 2) pos += readVarint();
    else if (wireType === 5) pos += 4;
  }

  function tileCoordToLngLat(
    px: number,
    py: number,
    extent: number
  ): [number, number] {
    const n = Math.pow(2, tileZ);
    const lng = ((tileX + px / extent) / n) * 360 - 180;
    const latRad = Math.atan(
      Math.sinh(Math.PI * (1 - (2 * (tileY + py / extent)) / n))
    );
    const lat = (latRad * 180) / Math.PI;
    return [lng, lat];
  }

  function parseValue(end: number): any {
    let val: any = null;
    while (pos < end) {
      const tag = readVarint();
      const field = tag >> 3;
      const wt = tag & 7;
      if (field === 1 && wt === 2) {
        const len = readVarint();
        val = readString(pos + len);
      } else if (field === 2 && wt === 5) {
        const dv = new DataView(bytes.buffer, bytes.byteOffset + pos, 4);
        val = dv.getFloat32(0, true);
        pos += 4;
      } else if (field === 3 && wt === 1) {
        const dv = new DataView(bytes.buffer, bytes.byteOffset + pos, 8);
        val = dv.getFloat64(0, true);
        pos += 8;
      } else if ((field === 4 || field === 5) && wt === 0) {
        val = readVarint();
      } else if (field === 6 && wt === 0) {
        val = readSVarint();
      } else if (field === 7 && wt === 0) {
        val = Boolean(readVarint());
      } else {
        skipField(wt);
      }
    }
    return val;
  }

  function parseFeature(end: number) {
    let id = 0;
    let type = 0;
    const tags: number[] = [];
    const geom: number[] = [];
    while (pos < end) {
      const tag = readVarint();
      const field = tag >> 3;
      const wt = tag & 7;
      if (field === 1 && wt === 0) {
        id = readVarint();
      } else if (field === 2 && wt === 2) {
        const len = readVarint();
        const pend = pos + len;
        while (pos < pend) tags.push(readVarint());
      } else if (field === 3 && wt === 0) {
        type = readVarint();
      } else if (field === 4 && wt === 2) {
        const len = readVarint();
        const gend = pos + len;
        while (pos < gend) geom.push(readVarint());
      } else {
        skipField(wt);
      }
    }
    return { id, type, tags, geom };
  }

  function decodeGeometry(
    geom: number[],
    extent: number
  ): [number, number][][] {
    const rings: [number, number][][] = [];
    let cur: [number, number][] = [];
    let x = 0;
    let y = 0;
    let i = 0;
    while (i < geom.length) {
      const cmdLen = geom[i++];
      const cmd = cmdLen & 0x7;
      const count = cmdLen >> 3;
      if (cmd === 1) {
        for (let k = 0; k < count; k++) {
          if (cur.length > 0) rings.push(cur);
          x += (geom[i] >> 1) ^ -(geom[i] & 1);
          i++;
          y += (geom[i] >> 1) ^ -(geom[i] & 1);
          i++;
          cur = [tileCoordToLngLat(x, y, extent)];
        }
      } else if (cmd === 2) {
        for (let k = 0; k < count; k++) {
          x += (geom[i] >> 1) ^ -(geom[i] & 1);
          i++;
          y += (geom[i] >> 1) ^ -(geom[i] & 1);
          i++;
          cur.push(tileCoordToLngLat(x, y, extent));
        }
      } else if (cmd === 7) {
        if (cur.length > 0) {
          cur.push(cur[0]);
          rings.push(cur);
          cur = [];
        }
      }
    }
    if (cur.length > 0) rings.push(cur);
    return rings;
  }

  const layers: Record<string, MvtDecodedFeature[]> = {};
  while (pos < bytes.length) {
    const tag = readVarint();
    const field = tag >> 3;
    const wt = tag & 7;
    if (field === 3 && wt === 2) {
      const llen = readVarint();
      const lend = pos + llen;
      let name = '';
      let extent = 4096;
      const rawFeatures: ReturnType<typeof parseFeature>[] = [];
      const keys: string[] = [];
      const values: any[] = [];
      while (pos < lend) {
        const ltag = readVarint();
        const lfield = ltag >> 3;
        const lwt = ltag & 7;
        if (lfield === 1 && lwt === 2) {
          const len = readVarint();
          name = readString(pos + len);
        } else if (lfield === 2 && lwt === 2) {
          const len = readVarint();
          rawFeatures.push(parseFeature(pos + len));
        } else if (lfield === 3 && lwt === 2) {
          const len = readVarint();
          keys.push(readString(pos + len));
        } else if (lfield === 4 && lwt === 2) {
          const len = readVarint();
          values.push(parseValue(pos + len));
        } else if (lfield === 5 && lwt === 0) {
          extent = readVarint();
        } else {
          skipField(lwt);
        }
      }
      layers[name] = rawFeatures.map((f) => {
        const props: Record<string, any> = {};
        for (let k = 0; k + 1 < f.tags.length; k += 2) {
          props[keys[f.tags[k]]] = values[f.tags[k + 1]];
        }
        return {
          id: f.id,
          type: f.type,
          properties: props,
          rings: decodeGeometry(f.geom, extent),
        };
      });
    } else {
      skipField(wt);
    }
  }
  return layers;
}
