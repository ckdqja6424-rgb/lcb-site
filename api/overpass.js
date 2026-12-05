// Vercel 서버 함수: 브라우저 대신 Overpass(OSM)에 질의한다.
// Overpass 운영 정책에 따라 서비스 이름을 밝히는 User-Agent를 붙인다.
const ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'POST only' });
    return;
  }
  const body =
    typeof req.body === 'string'
      ? req.body
      : new URLSearchParams(req.body || {}).toString();
  if (!body || body.length > 20000) {
    res.status(400).json({ error: 'bad query' });
    return;
  }
  for (const ep of ENDPOINTS) {
    try {
      const r = await fetch(ep, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
          'User-Agent': 'site-diagram-tool/1.0 (+https://site-diagram-tool.vercel.app)',
          Accept: 'application/json',
        },
        body,
        signal: AbortSignal.timeout(20000),
      });
      const text = await r.text();
      // 미러가 200과 함께 HTML 오류를 주는 경우가 있어 JSON인지 확인
      if (r.ok && text.trimStart().startsWith('{')) {
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 's-maxage=86400');
        res.status(200).send(text);
        return;
      }
    } catch {
      // 다음 서버 시도
    }
  }
  res.status(502).json({ error: 'overpass unavailable' });
}
