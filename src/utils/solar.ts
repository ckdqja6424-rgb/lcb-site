// 태양 위치 계산 (NOAA 간이식). 한국 표준시(UTC+9) 기준.
// 결과: 고도(°, 지평선 위 +), 방위각(°, 북=0 시계방향).

const rad = Math.PI / 180;

export interface SunPos {
  altitudeDeg: number;
  azimuthDeg: number;
}

export function sunPosition(
  lat: number,
  lng: number,
  dayOfYear: number,
  localHour: number,
  tzHours = 9
): SunPos {
  const g = ((2 * Math.PI) / 365) * (dayOfYear - 1 + (localHour - 12) / 24);
  const eqTime =
    229.18 *
    (0.000075 +
      0.001868 * Math.cos(g) -
      0.032077 * Math.sin(g) -
      0.014615 * Math.cos(2 * g) -
      0.040849 * Math.sin(2 * g));
  const decl =
    0.006918 -
    0.399912 * Math.cos(g) +
    0.070257 * Math.sin(g) -
    0.006758 * Math.cos(2 * g) +
    0.000907 * Math.sin(2 * g) -
    0.002697 * Math.cos(3 * g) +
    0.00148 * Math.sin(3 * g);
  const trueSolarMin = localHour * 60 + eqTime + 4 * lng - 60 * tzHours;
  const ha = (trueSolarMin / 4 - 180) * rad;
  const phi = lat * rad;
  const cosZen =
    Math.sin(phi) * Math.sin(decl) + Math.cos(phi) * Math.cos(decl) * Math.cos(ha);
  const zen = Math.acos(Math.max(-1, Math.min(1, cosZen)));
  const alt = 90 - zen / rad;
  // 방위각: 북=0, 동=90
  const az =
    (Math.atan2(
      Math.sin(ha),
      Math.cos(ha) * Math.sin(phi) - Math.tan(decl) * Math.cos(phi)
    ) /
      rad +
      180 +
      360) %
    360;
  return { altitudeDeg: alt, azimuthDeg: az };
}

export const WINTER_SOLSTICE_DOY = 355; // 12월 21일 무렵
export const SUMMER_SOLSTICE_DOY = 172; // 6월 21일 무렵

/** 높이 h(m) 건물의 그림자 끝 변위 (m). x=동, y=남(화면 아래) */
export function shadowOffsetMeters(h: number, sun: SunPos): { dx: number; dy: number } | null {
  if (sun.altitudeDeg <= 2) return null;
  const len = h / Math.tan(sun.altitudeDeg * rad);
  const shadowAz = (sun.azimuthDeg + 180) * rad; // 그림자는 태양 반대편
  return { dx: Math.sin(shadowAz) * len, dy: -Math.cos(shadowAz) * len };
}
