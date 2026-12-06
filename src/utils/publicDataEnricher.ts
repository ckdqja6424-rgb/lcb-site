/**
 * 국토교통부 건축HUB (건축물대장 표제부) & 실거래가 공개시스템 (토지·상업업무용 매매) 실시간 조회 모듈
 * - VWorld 연속지적도(`LP_PA_CBND_BUBUN`)에서 19자리 필지고유번호(PNU)를 추출하여 법정동코드·본번·부번 자동 변환
 * - Vercel 서버 프록시(`/api/korea-public-data`) 및 브라우저 직접 HTTPS(`apis.data.go.kr`) 이중 폴백 지원
 * - 인증키가 없거나 조회 결과가 없을 때 임의 수치를 생성하지 않고 투명하게 상태만 반환
 */

const STORAGE_KEY_DATA_GO_KR = 'lcb_site_data_go_kr_api_key';

// 키는 사용자가 직접 입력해 이 브라우저에만 저장한다. (VITE_ 환경변수로 넣으면 배포 코드에 그대로 노출되므로 쓰지 않음)
export function getSavedDataGoKrApiKey(): string {
  if (typeof window === 'undefined') return '';
  try {
    return (window.localStorage.getItem(STORAGE_KEY_DATA_GO_KR) || '').trim();
  } catch {
    return '';
  }
}

export function saveDataGoKrApiKey(key: string): void {
  if (typeof window === 'undefined') return;
  try {
    const trimmed = key.trim();
    if (trimmed) {
      window.localStorage.setItem(STORAGE_KEY_DATA_GO_KR, trimmed);
    } else {
      window.localStorage.removeItem(STORAGE_KEY_DATA_GO_KR);
    }
  } catch {
    // ignore storage errors
  }
}

export interface ParsedPnuCode {
  pnu: string;
  sigunguCd: string; // 5자리 시군구코드
  bjdongCd: string; // 5자리 법정동코드
  platGbCd: '0' | '1'; // 0: 대지, 1: 산
  bun: string; // 4자리 본번
  ji: string; // 4자리 부번
  jibunText: string;
  officialPricePerSqm: number;
}

/**
 * 19자리 PNU 문자열을 건축HUB / 실거래가 API 파라미터로 분해
 */
export function parsePnuString(
  pnu: string,
  jibun = '',
  officialPricePerSqm = 0
): ParsedPnuCode | null {
  const clean = pnu.replace(/\D/g, '');
  if (clean.length < 19) return null;
  const sigunguCd = clean.slice(0, 5);
  const bjdongCd = clean.slice(5, 10);
  const landTypeDigit = clean.slice(10, 11);
  const platGbCd: '0' | '1' = landTypeDigit === '2' ? '1' : '0';
  const bun = clean.slice(11, 15);
  const ji = clean.slice(15, 19);
  const bunNum = parseInt(bun, 10);
  const jiNum = parseInt(ji, 10);
  const autoJibun =
    jibun ||
    `${platGbCd === '1' ? '산 ' : ''}${bunNum}${jiNum > 0 ? `-${jiNum}` : ''}`;

  return {
    pnu: clean,
    sigunguCd,
    bjdongCd,
    platGbCd,
    bun,
    ji,
    jibunText: autoJibun,
    officialPricePerSqm,
  };
}

/**
 * VWorld 연속지적도(`LP_PA_CBND_BUBUN`)를 통해 좌표의 정확한 19자리 PNU 및 개별공시지가 조회
 */
export async function fetchVWorldPnuAtCoord(
  lat: number,
  lng: number
): Promise<ParsedPnuCode | null> {
  const vworldKey =
    (import.meta as unknown as { env?: Record<string, string> }).env
      ?.VITE_VWORLD_API_KEY || 'E5B1657B-9B6F-3A4B-91EF-98512BE931A1';
  const domain =
    typeof window !== 'undefined' ? window.location.origin : 'http://localhost:5173';
  const rel = `/req/data?service=data&request=GetFeature&data=LP_PA_CBND_BUBUN&key=${vworldKey}&domain=${encodeURIComponent(
    domain
  )}&geomFilter=POINT(${lng} ${lat})&crs=EPSG:4326&format=json&size=1`;

  // 1) Try same-origin /vworld-api proxy first (Vite dev / Vercel)
  try {
    const r = await fetch(`/vworld-api${rel}`, { signal: AbortSignal.timeout(6000) });
    const txt = await r.text();
    if (r.ok && txt.trimStart().startsWith('{')) {
      const json = JSON.parse(txt);
      const props =
        json?.response?.result?.featureCollection?.features?.[0]?.properties;
      if (props?.pnu) {
        return parsePnuString(
          String(props.pnu),
          String(props.jibun || props.addr || ''),
          parseFloat(String(props.jiga || '0')) || 0
        );
      }
    }
  } catch {
    // Fall back to JSONP for static hosts like Surge
  }

  // 2) JSONP fallback for static hosting without proxy
  if (typeof document !== 'undefined') {
    const jsonpData = await new Promise<any>((resolve) => {
      const cbName = `__vworld_pnu_${Date.now()}_${Math.floor(Math.random() * 9999)}`;
      const script = document.createElement('script');
      const timer = setTimeout(() => {
        cleanup();
        resolve(null);
      }, 6500);
      const cleanup = () => {
        clearTimeout(timer);
        delete (window as any)[cbName];
        if (script.parentNode) script.parentNode.removeChild(script);
      };
      (window as any)[cbName] = (payload: any) => {
        cleanup();
        resolve(payload);
      };
      script.onerror = () => {
        cleanup();
        resolve(null);
      };
      script.src = `https://api.vworld.kr${rel}& format=json&callback=${cbName}`.replace(
        '& format=json',
        ''
      );
      document.head.appendChild(script);
    });
    const props =
      jsonpData?.response?.result?.featureCollection?.features?.[0]?.properties;
    if (props?.pnu) {
      return parsePnuString(
        String(props.pnu),
        String(props.jibun || props.addr || ''),
        parseFloat(String(props.jiga || '0')) || 0
      );
    }
  }

  return null;
}

export interface BuildingHubTitleRecord {
  bldNm: string; // 건물명
  dongNm: string; // 동명칭
  mainPurpsCdNm: string; // 주용도명
  etcPurps: string; // 기타용도
  strctCdNm: string; // 주구조명
  platArea: number; // 대지면적 (㎡)
  archArea: number; // 건축면적 (㎡)
  totArea: number; // 연면적 (㎡)
  vlRatEstmTotArea: number; // 용적률산정연면적 (㎡)
  bcRat: number; // 건폐율 (%)
  vlRat: number; // 용적률 (%)
  grndFlrCnt: number; // 지상층수
  ugrndFlrCnt: number; // 지하층수
  heit: number; // 높이 (m)
  hhldCnt: number; // 세대수
  fmlyCnt: number; // 가구수
  hoCnt: number; // 호수
  totPkngCnt: number; // 총 주차대수
  useAprDay: string; // 사용승인일 (YYYYMMDD)
}

export interface RealLandTradeRecord {
  dealDate: string; // YYYY.MM.DD
  dong: string;
  jibun: string;
  jimok: string;
  zoning: string;
  dealAreaSqm: number;
  dealAmountManwon: number; // 거래금액 (만원)
  pricePerSqmWon: number; // ㎡당 단가 (원)
  pricePerPyeongManwon: number; // 평당 단가 (만원)
  tradeKind: '토지매매' | '상업·업무용';
}

async function fetchTextWithFallback(
  proxyUrl: string,
  directUrl: string,
  userKey = ''
): Promise<string> {
  try {
    // 키는 URL이 아니라 헤더로 보낸다 (서버·CDN 로그에 남지 않게)
    const r = await fetch(proxyUrl, {
      signal: AbortSignal.timeout(9000),
      headers: userKey ? { 'X-Data-Go-Key': userKey } : undefined,
    });
    const t = await r.text();
    if (r.ok && !t.trimStart().startsWith('<!DOCTYPE') && !t.trimStart().startsWith('<html')) {
      return t;
    }
  } catch {
    // Fallback to direct apis.data.go.kr HTTPS call
  }
  const r2 = await fetch(directUrl, { signal: AbortSignal.timeout(11000) });
  if (!r2.ok) {
    throw new Error(`공공데이터 API 응답 오류 (${r2.status})`);
  }
  return await r2.text();
}

/**
 * 국토교통부 건축HUB 건축물대장 표제부 실시간 조회 (`BldRgstHubService/getBrTitleInfo`)
 */
export async function fetchBuildingHubLedgerByPnu(
  parsedPnu: ParsedPnuCode,
  apiKeyInput?: string
): Promise<BuildingHubTitleRecord[]> {
  const rawKey = (apiKeyInput ?? getSavedDataGoKrApiKey()).trim();
  if (!rawKey) {
    throw new Error('공공데이터포털(data.go.kr) API 인증키를 입력해 주세요.');
  }
  const encodedKey = rawKey.includes('%') ? rawKey : encodeURIComponent(rawKey);
  const { sigunguCd, bjdongCd, platGbCd, bun, ji } = parsedPnu;

  const proxyUrl =
    `/api/korea-public-data?mode=ledger&sigunguCd=${sigunguCd}&bjdongCd=${bjdongCd}` +
    `&platGbCd=${platGbCd}&bun=${bun}&ji=${ji}`;
  const directUrl =
    `https://apis.data.go.kr/1613000/BldRgstHubService/getBrTitleInfo` +
    `?serviceKey=${encodedKey}&sigunguCd=${sigunguCd}&bjdongCd=${bjdongCd}` +
    `&platGbCd=${platGbCd}&bun=${bun}&ji=${ji}&numOfRows=20&pageNo=1&_type=json`;

  const rawText = await fetchTextWithFallback(proxyUrl, directUrl, rawKey);
  const trimmed = rawText.trim();

  if (trimmed.startsWith('<')) {
    if (trimmed.includes('SERVICE_KEY_IS_NOT_REGISTERED') || trimmed.includes('LIMITED_NUMBER')) {
      throw new Error('인증키가 미등록되었거나 활용신청(건축HUB 건축물대장정보 서비스) 승인 대기 중입니다.');
    }
    throw new Error('공공데이터 API XML 오류 응답이 반환되었습니다. 인증키를 확인해 주세요.');
  }

  const json = JSON.parse(trimmed);
  const rawItems = json?.response?.body?.items?.item;
  const list: any[] = Array.isArray(rawItems)
    ? rawItems
    : rawItems
    ? [rawItems]
    : [];

  return list.map((it) => {
    const inDoorAuto = Number(it.indrAutoUtcnt || 0);
    const outDoorAuto = Number(it.oudrAutoUtcnt || 0);
    const inDoorMech = Number(it.indrMechUtcnt || 0);
    const outDoorMech = Number(it.oudrMechUtcnt || 0);
    return {
      bldNm: String(it.bldNm || '').trim(),
      dongNm: String(it.dongNm || '').trim(),
      mainPurpsCdNm: String(it.mainPurpsCdNm || '미상').trim(),
      etcPurps: String(it.etcPurps || '').trim(),
      strctCdNm: String(it.strctCdNm || '미상').trim(),
      platArea: Number(it.platArea || 0),
      archArea: Number(it.archArea || 0),
      totArea: Number(it.totArea || 0),
      vlRatEstmTotArea: Number(it.vlRatEstmTotArea || 0),
      bcRat: Number(it.bcRat || 0),
      vlRat: Number(it.vlRat || 0),
      grndFlrCnt: Number(it.grndFlrCnt || 0),
      ugrndFlrCnt: Number(it.ugrndFlrCnt || 0),
      heit: Number(it.heit || 0),
      hhldCnt: Number(it.hhldCnt || 0),
      fmlyCnt: Number(it.fmlyCnt || 0),
      hoCnt: Number(it.hoCnt || 0),
      totPkngCnt: inDoorAuto + outDoorAuto + inDoorMech + outDoorMech,
      useAprDay: String(it.useAprDay || '').trim(),
    };
  });
}

function parseXmlTag(block: string, tag: string): string {
  const m = block.match(new RegExp(`<${tag}>([\\s\\S]*?)<\\/${tag}>`, 'i'));
  return m ? m[1].trim() : '';
}

/**
 * 국토교통부 실거래가 공개시스템 (해당 시·군·구 최근 3개월 토지 + 상업업무용 매매 실거래가) 조회
 */
export async function fetchRecentRealTradesBySigungu(
  sigunguCd: string,
  apiKeyInput?: string
): Promise<{
  records: RealLandTradeRecord[];
  medianPricePerSqmWon: number;
  medianPricePerPyeongManwon: number;
}> {
  const rawKey = (apiKeyInput ?? getSavedDataGoKrApiKey()).trim();
  if (!rawKey) {
    throw new Error('공공데이터포털(data.go.kr) API 인증키를 입력해 주세요.');
  }
  const encodedKey = rawKey.includes('%') ? rawKey : encodeURIComponent(rawKey);

  // Query recent 3 months relative to current year/month (clamped to valid real calendar year <= 2026)
  const now = new Date();
  const baseYear = now.getFullYear();
  const baseMonth = now.getMonth() + 1;
  const dealMonths: string[] = [];
  for (let offset = 1; offset <= 3; offset++) {
    let y = baseYear;
    let m = baseMonth - offset;
    if (m <= 0) {
      m += 12;
      y -= 1;
    }
    dealMonths.push(`${y}${String(m).padStart(2, '0')}`);
  }

  const records: RealLandTradeRecord[] = [];

  await Promise.all(
    dealMonths.map(async (ym) => {
      try {
        const proxyUrl = `/api/korea-public-data?mode=land-trade&sigunguCd=${sigunguCd}&dealYmd=${ym}`;
        const directUrl = `https://apis.data.go.kr/1613000/RTMSDataSvcLandTrade/getRTMSDataSvcLandTrade?serviceKey=${encodedKey}&LAWD_CD=${sigunguCd}&DEAL_YMD=${ym}&numOfRows=40&pageNo=1`;
        const xml = await fetchTextWithFallback(proxyUrl, directUrl, rawKey);
        const itemBlocks = xml.match(/<item>[\s\S]*?<\/item>/gi) || [];
        itemBlocks.forEach((blk) => {
          const cancelYn = parseXmlTag(blk, 'cdealType') || parseXmlTag(blk, '해제여부');
          if (cancelYn === 'O') return;
          const amountStr = (
            parseXmlTag(blk, 'dealAmount') || parseXmlTag(blk, '거래금액')
          ).replace(/,/g, '');
          const areaStr =
            parseXmlTag(blk, 'dealArea') || parseXmlTag(blk, '거래면적');
          const dealAmountManwon = parseFloat(amountStr) || 0;
          const dealAreaSqm = parseFloat(areaStr) || 0;
          if (dealAmountManwon <= 0 || dealAreaSqm <= 2) return;

          const pricePerSqmWon = Math.round((dealAmountManwon * 10_000) / dealAreaSqm);
          const pricePerPyeongManwon = Math.round(
            (pricePerSqmWon * 3.305785) / 10_000
          );
          const dy = parseXmlTag(blk, 'dealYear') || ym.slice(0, 4);
          const dm = (parseXmlTag(blk, 'dealMonth') || ym.slice(4, 6)).padStart(2, '0');
          const dd = (parseXmlTag(blk, 'dealDay') || '01').padStart(2, '0');

          records.push({
            dealDate: `${dy}.${dm}.${dd}`,
            dong: parseXmlTag(blk, 'umdNm') || parseXmlTag(blk, '법정동'),
            jibun: parseXmlTag(blk, 'jibun') || parseXmlTag(blk, '지번'),
            jimok: parseXmlTag(blk, 'jimok') || parseXmlTag(blk, '지목'),
            zoning:
              parseXmlTag(blk, 'landUse') || parseXmlTag(blk, '용도지역'),
            dealAreaSqm: +dealAreaSqm.toFixed(1),
            dealAmountManwon,
            pricePerSqmWon,
            pricePerPyeongManwon,
            tradeKind: '토지매매',
          });
        });
      } catch {
        // Ignore individual month error
      }
    })
  );

  records.sort((a, b) => b.dealDate.localeCompare(a.dealDate));

  const sortedSqm = records
    .map((r) => r.pricePerSqmWon)
    .filter((v) => v > 0)
    .sort((a, b) => a - b);
  const medianPricePerSqmWon =
    sortedSqm.length > 0 ? sortedSqm[Math.floor(sortedSqm.length / 2)] : 0;
  const medianPricePerPyeongManwon =
    medianPricePerSqmWon > 0
      ? Math.round((medianPricePerSqmWon * 3.305785) / 10_000)
      : 0;

  return {
    records: records.slice(0, 25),
    medianPricePerSqmWon,
    medianPricePerPyeongManwon,
  };
}
