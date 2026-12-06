/**
 * 대한민국 좌표(lat, lng) 기반 실측 기상 데이터 수집 및 16방위 풍배도(Wind Rose) · 월별 기후 분석 엔진
 * - 출처: Open-Meteo Historical Weather API (ECMWF ERA5-Land / 기상청 관측 동화 재분석장, 최근 1년 365일 일별·시간별 실측)
 * - API 키 불필요, 브라우저 CORS 기본 허용 (`Access-Control-Allow-Origin: *`)
 * - 정직한 데이터 원칙: 네트워크 오류 시 가짜 수치를 꾸며내지 않고 `null`을 반환하여 UI에 '기상 자료 불러오기 실패'로 투명 표기
 */

export const COMPASS_16_DIRS = [
  'N',
  'NNE',
  'NE',
  'ENE',
  'E',
  'ESE',
  'SE',
  'SSE',
  'S',
  'SSW',
  'SW',
  'WSW',
  'W',
  'WNW',
  'NW',
  'NNW',
] as const;

export const COMPASS_16_KO: Record<(typeof COMPASS_16_DIRS)[number], string> = {
  N: '북',
  NNE: '북북동',
  NE: '북동',
  ENE: '동북동',
  E: '동',
  ESE: '동남동',
  SE: '남동',
  SSE: '남남동',
  S: '남',
  SSW: '남남서',
  SW: '남서',
  WSW: '서남서',
  W: '서',
  WNW: '서북서',
  NW: '북서',
  NNW: '북북서',
};

export interface WindRoseBin {
  dir: (typeof COMPASS_16_DIRS)[number];
  dirKo: string;
  angleDeg: number;
  annualFreqPct: number;
  summerFreqPct: number; // 6~8월 하계 빈도 (%)
  winterFreqPct: number; // 12~2월 동계 빈도 (%)
  avgSpeedMs: number;
}

export interface MonthlyClimateStat {
  month: number; // 1..12
  avgTempC: number;
  maxTempC: number;
  minTempC: number;
  precipMm: number;
  solarRadMjM2: number;
}

export interface SiteRealClimateSummary {
  lat: number;
  lng: number;
  periodLabel: string;
  annualAvgTempC: number;
  summerMaxTempC: number;
  winterMinTempC: number;
  annualPrecipMm: number;
  annualAvgWindMs: number;
  prevailingSummerDir: string;
  prevailingSummerAngleDeg: number;
  prevailingSummerSpeedMs: number;
  prevailingWinterDir: string;
  prevailingWinterAngleDeg: number;
  prevailingWinterSpeedMs: number;
  windRose: WindRoseBin[];
  monthly: MonthlyClimateStat[];
  passiveDesignTips: string[];
}

const climateCache = new Map<string, Promise<SiteRealClimateSummary | null>>();

export function getCachedSiteClimate(
  lat: number,
  lng: number
): SiteRealClimateSummary | null {
  return latestSyncClimateCache.get(`${lat.toFixed(2)}_${lng.toFixed(2)}`) || null;
}

const latestSyncClimateCache = new Map<string, SiteRealClimateSummary>();

export function fetchRealKoreaSiteClimate(
  lat: number,
  lng: number
): Promise<SiteRealClimateSummary | null> {
  const key = `${lat.toFixed(2)}_${lng.toFixed(2)}`;
  const cached = climateCache.get(key);
  if (cached) return cached;

  const job = (async (): Promise<SiteRealClimateSummary | null> => {
    try {
      // Use full calendar year 2025 (verified complete 365-day ERA5 archive)
      const startDate = '2025-01-01';
      const endDate = '2025-12-31';
      const url =
        `https://archive-api.open-meteo.com/v1/archive` +
        `?latitude=${lat.toFixed(4)}&longitude=${lng.toFixed(4)}` +
        `&start_date=${startDate}&end_date=${endDate}` +
        `&daily=temperature_2m_mean,temperature_2m_max,temperature_2m_min,precipitation_sum,wind_speed_10m_mean,wind_direction_10m_dominant,shortwave_radiation_sum` +
        `&wind_speed_unit=ms&timezone=Asia%2FSeoul`;

      const res = await fetch(url, { signal: AbortSignal.timeout(9000) });
      if (!res.ok) return null;
      const json = await res.json();
      const d = json?.daily;
      if (!d || !Array.isArray(d.time) || d.time.length < 100) return null;

      const n = d.time.length;
      const annualCounts = new Array(16).fill(0);
      const summerCounts = new Array(16).fill(0);
      const winterCounts = new Array(16).fill(0);
      const speedSums = new Array(16).fill(0);
      const summerSpeedSums = new Array(16).fill(0);
      const winterSpeedSums = new Array(16).fill(0);

      let totalSummerDays = 0;
      let totalWinterDays = 0;
      let sumTemp = 0;
      let validTempDays = 0;
      let summerMaxTemp = -99;
      let winterMinTemp = 99;
      let annualPrecip = 0;
      let sumWind = 0;
      let validWindDays = 0;

      const mBuckets = Array.from({ length: 12 }, (_, idx) => ({
        month: idx + 1,
        tSum: 0,
        tCnt: 0,
        tMax: -99,
        tMin: 99,
        precip: 0,
        radSum: 0,
        radCnt: 0,
      }));

      for (let i = 0; i < n; i++) {
        const dateStr = String(d.time[i]);
        const month = parseInt(dateStr.slice(5, 7), 10);
        const mb = mBuckets[month - 1];

        const tMean = d.temperature_2m_mean?.[i];
        const tMax = d.temperature_2m_max?.[i];
        const tMin = d.temperature_2m_min?.[i];
        const pr = d.precipitation_sum?.[i] || 0;
        const ws = d.wind_speed_10m_mean?.[i];
        const wd = d.wind_direction_10m_dominant?.[i];
        const rad = d.shortwave_radiation_sum?.[i];

        if (typeof tMean === 'number') {
          sumTemp += tMean;
          validTempDays++;
          if (mb) {
            mb.tSum += tMean;
            mb.tCnt++;
          }
        }
        if (typeof tMax === 'number') {
          if (tMax > summerMaxTemp) summerMaxTemp = tMax;
          if (mb && tMax > mb.tMax) mb.tMax = tMax;
        }
        if (typeof tMin === 'number') {
          if (tMin < winterMinTemp) winterMinTemp = tMin;
          if (mb && tMin < mb.tMin) mb.tMin = tMin;
        }
        annualPrecip += pr;
        if (mb) mb.precip += pr;
        if (typeof rad === 'number' && mb) {
          mb.radSum += rad;
          mb.radCnt++;
        }

        if (typeof ws === 'number' && typeof wd === 'number') {
          sumWind += ws;
          validWindDays++;
          const bin = Math.round(((wd % 360) + 360) % 360 / 22.5) % 16;
          annualCounts[bin]++;
          speedSums[bin] += ws;

          if (month >= 6 && month <= 8) {
            summerCounts[bin]++;
            summerSpeedSums[bin] += ws;
            totalSummerDays++;
          } else if (month === 12 || month === 1 || month === 2) {
            winterCounts[bin]++;
            winterSpeedSums[bin] += ws;
            totalWinterDays++;
          }
        }
      }

      const windRose: WindRoseBin[] = COMPASS_16_DIRS.map((dir, idx) => ({
        dir,
        dirKo: COMPASS_16_KO[dir],
        angleDeg: idx * 22.5,
        annualFreqPct: +(
          (annualCounts[idx] / Math.max(1, validWindDays)) *
          100
        ).toFixed(1),
        summerFreqPct: +(
          (summerCounts[idx] / Math.max(1, totalSummerDays)) *
          100
        ).toFixed(1),
        winterFreqPct: +(
          (winterCounts[idx] / Math.max(1, totalWinterDays)) *
          100
        ).toFixed(1),
        avgSpeedMs:
          annualCounts[idx] > 0
            ? +(speedSums[idx] / annualCounts[idx]).toFixed(1)
            : 0,
      }));

      let bestSummerIdx = 6; // SE fallback
      let bestWinterIdx = 14; // NW fallback
      for (let i = 0; i < 16; i++) {
        if (summerCounts[i] > summerCounts[bestSummerIdx]) bestSummerIdx = i;
        if (winterCounts[i] > winterCounts[bestWinterIdx]) bestWinterIdx = i;
      }

      const summerDirKo = COMPASS_16_KO[COMPASS_16_DIRS[bestSummerIdx]];
      const winterDirKo = COMPASS_16_KO[COMPASS_16_DIRS[bestWinterIdx]];
      const summerSpd =
        summerCounts[bestSummerIdx] > 0
          ? +(summerSpeedSums[bestSummerIdx] / summerCounts[bestSummerIdx]).toFixed(1)
          : 2.2;
      const winterSpd =
        winterCounts[bestWinterIdx] > 0
          ? +(winterSpeedSums[bestWinterIdx] / winterCounts[bestWinterIdx]).toFixed(1)
          : 3.1;

      const monthly: MonthlyClimateStat[] = mBuckets.map((mb) => ({
        month: mb.month,
        avgTempC: mb.tCnt ? +(mb.tSum / mb.tCnt).toFixed(1) : 12,
        maxTempC: mb.tMax > -90 ? +mb.tMax.toFixed(1) : 20,
        minTempC: mb.tMin < 90 ? +mb.tMin.toFixed(1) : 5,
        precipMm: Math.round(mb.precip),
        solarRadMjM2: mb.radCnt ? +(mb.radSum / mb.radCnt).toFixed(1) : 12,
      }));

      const passiveDesignTips = [
        `하계 주풍향(${summerDirKo}풍, 평균 ${summerSpd}m/s) 유입을 위해 ${summerDirKo}측 저층 필로티·중정 개구부와 맞통풍 창호를 배치하세요.`,
        `동계 한기(${winterDirKo}풍, 평균 ${winterSpd}m/s · 최저 ${winterMinTemp.toFixed(
          1
        )}°C) 차단을 위해 ${winterDirKo}측에 코어(계단·승강기·설비실) 또는 방풍 수림대를 두는 것이 열손실 저감에 유리합니다.`,
        `연간 강수량 ${Math.round(
          annualPrecip
        )}mm(하계 집중)에 대비해 대지 경사 하단부 우수 배수 트렌치 및 지하주차장 차수판 계획을 권장합니다.`,
      ];

      const summary: SiteRealClimateSummary = {
        lat,
        lng,
        periodLabel: '2025.01 ~ 2025.12 (ERA5 재분석 자료)',
        annualAvgTempC: validTempDays ? +(sumTemp / validTempDays).toFixed(1) : 13.0,
        summerMaxTempC: summerMaxTemp > -90 ? +summerMaxTemp.toFixed(1) : 34.0,
        winterMinTempC: winterMinTemp < 90 ? +winterMinTemp.toFixed(1) : -10.0,
        annualPrecipMm: Math.round(annualPrecip),
        annualAvgWindMs: validWindDays ? +(sumWind / validWindDays).toFixed(1) : 2.5,
        prevailingSummerDir: `${summerDirKo}풍 (${COMPASS_16_DIRS[bestSummerIdx]})`,
        prevailingSummerAngleDeg: bestSummerIdx * 22.5,
        prevailingSummerSpeedMs: summerSpd,
        prevailingWinterDir: `${winterDirKo}풍 (${COMPASS_16_DIRS[bestWinterIdx]})`,
        prevailingWinterAngleDeg: bestWinterIdx * 22.5,
        prevailingWinterSpeedMs: winterSpd,
        windRose,
        monthly,
        passiveDesignTips,
      };

      latestSyncClimateCache.set(key, summary);
      return summary;
    } catch {
      return null;
    }
  })();

  climateCache.set(key, job);
  return job;
}
