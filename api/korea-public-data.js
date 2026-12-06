// Vercel 서버 프록시: 국토교통부 건축HUB 건축물대장 표제부 · 실거래가 공개시스템
// - 키는 사용자가 보낸 헤더(X-Data-Go-Key)를 우선 쓰고, 없으면 서버 환경변수 DATA_GO_KR_API_KEY를 쓴다.
// - 서버 키는 이 사이트에서 온 요청에만 쓴다 (다른 곳에서 내 호출 한도를 쓰지 못하게).
// - 키를 URL 쿼리로 받지 않는다 (로그·캐시에 남지 않게).

const ALLOWED_HOSTS = ['lcbsite.vercel.app', 'site-diagram-tool.vercel.app', 'localhost', '127.0.0.1'];

function fromAllowedSite(req) {
  const src = String(req.headers.origin || req.headers.referer || '');
  try {
    const host = new URL(src).hostname;
    return ALLOWED_HOSTS.includes(host);
  } catch {
    return false;
  }
}

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'GET only' });
    return;
  }

  const q = req.query || {};
  const mode = String(q.mode || 'ledger');
  const sigunguCd = String(q.sigunguCd || '');
  const bjdongCd = String(q.bjdongCd || '');
  const platGbCd = String(q.platGbCd || '0');
  const bun = String(q.bun || '');
  const ji = String(q.ji || '');
  const dealYmd = String(q.dealYmd || '');

  const userKey = String(req.headers['x-data-go-key'] || '').trim();
  const serverKey = String(process.env.DATA_GO_KR_API_KEY || '').trim();
  let rawKey = userKey;
  if (!rawKey && serverKey && fromAllowedSite(req)) rawKey = serverKey;
  if (!rawKey) {
    res.status(400).json({
      error: 'MISSING_API_KEY',
      message: '공공데이터포털(data.go.kr) 일반 인증키가 필요합니다.',
    });
    return;
  }
  const encodedKey = rawKey.includes('%') ? rawKey : encodeURIComponent(rawKey);

  // 모든 모드에서 파라미터를 숫자 형식으로 검증
  if (!/^\d{5}$/.test(sigunguCd)) {
    res.status(400).json({ error: 'INVALID_SIGUNGU' });
    return;
  }

  let targetUrl = '';
  if (mode === 'ledger') {
    if (!/^\d{5}$/.test(bjdongCd) || !/^[01]$/.test(platGbCd) || !/^\d{1,4}$/.test(bun) || !/^\d{0,4}$/.test(ji)) {
      res.status(400).json({ error: 'INVALID_PNU_CODE' });
      return;
    }
    targetUrl =
      `https://apis.data.go.kr/1613000/BldRgstHubService/getBrTitleInfo` +
      `?serviceKey=${encodedKey}&sigunguCd=${sigunguCd}&bjdongCd=${bjdongCd}` +
      `&platGbCd=${platGbCd}&bun=${bun.padStart(4, '0')}&ji=${ji.padStart(4, '0')}` +
      `&numOfRows=20&pageNo=1&_type=json`;
  } else if (mode === 'land-trade' || mode === 'commercial-trade') {
    if (!/^\d{6}$/.test(dealYmd)) {
      res.status(400).json({ error: 'INVALID_TRADE_PARAMS' });
      return;
    }
    const svc =
      mode === 'land-trade'
        ? 'RTMSDataSvcLandTrade/getRTMSDataSvcLandTrade'
        : 'RTMSDataSvcNrgTrade/getRTMSDataSvcNrgTrade';
    targetUrl =
      `https://apis.data.go.kr/1613000/${svc}` +
      `?serviceKey=${encodedKey}&LAWD_CD=${sigunguCd}&DEAL_YMD=${dealYmd}&numOfRows=50&pageNo=1`;
  } else {
    res.status(400).json({ error: 'INVALID_MODE' });
    return;
  }

  try {
    const upstream = await fetch(targetUrl, {
      headers: {
        Accept: 'application/json, application/xml, text/xml, */*',
        'User-Agent': 'lcb-site/2.0 (+https://lcbsite.vercel.app)',
      },
      signal: AbortSignal.timeout(15000),
    });
    const text = await upstream.text();
    res.setHeader('Content-Type', upstream.headers.get('content-type') || 'text/plain; charset=utf-8');
    // 사용자 키로 받은 응답은 공유 캐시에 두지 않는다
    res.setHeader('Cache-Control', userKey || !upstream.ok ? 'private, no-store' : 's-maxage=3600');
    res.status(upstream.status).send(text);
  } catch {
    res.status(502).json({ error: 'UPSTREAM_ERROR' });
  }
}
