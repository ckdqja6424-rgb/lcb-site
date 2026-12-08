import React, { useEffect, useRef } from 'react';
import CityIntroCanvas from './CityIntroCanvas';

/**
 * 처음 들어왔을 때 보여 주는 소개(랜딩) 화면.
 * "대지 지정하고 시작하기" → 대지 지정 창, "예시로 둘러보기" → 예시 대지 분석 화면으로 바로 이동.
 */
interface Props {
  onStart: () => void;
  onExample: () => void;
}

const STEPS = [
  { n: '01', t: '대지 지정', d: '주소를 검색하면 해당 필지를 자동으로 골라요' },
  { n: '02', t: '분석 · 도판', d: '주변 건물·필지·지형으로 도판 21종을 만들어요' },
  { n: '03', t: '벡터 편집', d: '도판을 열어 직접 고치고 다듬어요' },
  { n: '04', t: '3D · 일조 · 법규', d: '실시간 그림자, 계획 매스, 법규 볼륨을 확인해요' },
];

const EXPORTS = ['PDF 보고서', 'A3 보드', 'PNG · SVG', 'DXF (캐드)', '3DM (라이노)', 'GLB', '엑셀 CSV'];

const SOURCES = [
  '브이월드 연속지적도 · 건물',
  '국토부 건축물대장',
  '토지특성 · 공시지가',
  '국토지리정보원 지형(DEM) · 도로',
  'OpenStreetMap',
];

/** 화면에 들어올 때 아래에서 떠오르는 효과 */
function useReveal(root: React.RefObject<HTMLElement>) {
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const items = [...el.querySelectorAll<HTMLElement>('[data-reveal]')];
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      items.forEach((it) => it.classList.add('lp-in'));
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => {
          if (e.isIntersecting) {
            e.target.classList.add('lp-in');
            io.unobserve(e.target);
          }
        });
      },
      { root: el, threshold: 0.15 }
    );
    items.forEach((it) => io.observe(it));
    return () => io.disconnect();
  }, [root]);
}

export const LandingPage: React.FC<Props> = ({ onStart, onExample }) => {
  const rootRef = useRef<HTMLDivElement | null>(null);
  useReveal(rootRef);

  return (
    <div
      ref={rootRef}
      className="fixed inset-0 z-[70] overflow-y-auto bg-[#fafaf8] text-neutral-950"
      role="region"
      aria-label="LCB SITE 소개"
    >
      <style>{`
        [data-reveal] { opacity: 0; transform: translateY(28px); transition: opacity .8s cubic-bezier(.16,.84,.24,1), transform .8s cubic-bezier(.16,.84,.24,1); transition-delay: var(--d, 0ms); }
        [data-reveal].lp-in { opacity: 1; transform: none; }
        .lp-hero-in { animation: lpRise .9s cubic-bezier(.16,.84,.24,1) both; animation-delay: var(--d, 0ms); }
        @keyframes lpRise { from { opacity: 0; transform: translateY(30px); filter: blur(6px); } to { opacity: 1; transform: none; filter: none; } }
        .lp-bar { transform-origin: left; animation: lpBar .9s cubic-bezier(.7,0,.2,1) both; }
        @keyframes lpBar { from { transform: scaleX(0); } to { transform: scaleX(1); } }
        .lp-wipe { animation: lpWipe 1.1s cubic-bezier(.7,0,.2,1) both; }
        [data-reveal]:not(.lp-in) .lp-wipe { animation: none; clip-path: inset(0 100% 0 0); }
        @keyframes lpWipe { from { clip-path: inset(0 100% 0 0); } to { clip-path: inset(0 0 0 0); } }
        @media (prefers-reduced-motion: reduce) { .lp-hero-in, .lp-bar, .lp-wipe { animation: none !important; } }
      `}</style>

      {/* 상단 바 */}
      <header className="sticky top-0 z-20 h-14 bg-neutral-950/95 backdrop-blur text-white border-b border-neutral-800 flex items-center justify-between px-4 md:px-10">
        <div className="flex items-center gap-3">
          <div className="h-7 px-1.5 bg-white text-neutral-950 flex items-center font-mono font-black text-xs tracking-tighter">LCB</div>
          <div className="leading-none">
            <div className="font-black text-xs tracking-[0.14em]">LCB SITE</div>
            <div className="font-mono text-[10px] text-neutral-400 mt-0.5">건축 대지 분석</div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={onExample}
            className="hidden sm:block px-3 py-1.5 text-xs font-bold text-neutral-300 hover:text-white"
          >
            예시 보기
          </button>
          <button
            onClick={onStart}
            className="whitespace-nowrap px-3 md:px-4 py-1.5 bg-red-600 hover:bg-red-500 text-white text-xs font-black"
          >
            시작하기 →
          </button>
        </div>
      </header>

      {/* 히어로 */}
      <section className="relative bg-[#111] text-white overflow-hidden">
        <div className="max-w-[1400px] mx-auto px-5 md:px-10 pt-12 md:pt-20 pb-10 md:pb-16 grid lg:grid-cols-[1fr_1.15fr] gap-6 items-center min-h-[calc(100vh-3.5rem)] lg:min-h-[640px]">
          <div className="relative z-10">
            <div className="lp-bar w-24 h-1.5 bg-red-600 mb-7" />
            <div className="lp-hero-in text-red-400 text-xs md:text-sm font-black tracking-[0.12em] mb-4" style={{ ['--d' as string]: '120ms' }}>
              건축 대지 분석 자동화
            </div>
            <h1
              className="lp-hero-in font-black tracking-[-0.04em] leading-[1.02] text-[44px] sm:text-6xl xl:text-[84px]"
              style={{ ['--d' as string]: '220ms' }}
            >
              주소 하나로
              <br />
              대지 분석 끝.
            </h1>
            <p
              className="lp-hero-in mt-6 text-neutral-300 text-base md:text-xl leading-relaxed max-w-xl"
              style={{ ['--d' as string]: '360ms' }}
            >
              브이월드·국토부 공공데이터로 주변 건물·필지·지형을 불러와
              <b className="text-white"> 분석 도판 21종</b>, <b className="text-white">3D</b>,{' '}
              <b className="text-white">라이노 모델</b>까지 몇 분 만에 만들어요.
            </p>
            <div className="lp-hero-in mt-8 flex flex-col sm:flex-row gap-3" style={{ ['--d' as string]: '480ms' }}>
              <button
                onClick={onStart}
                className="whitespace-nowrap px-6 py-4 bg-red-600 hover:bg-red-500 text-white font-black text-base md:text-lg transition-colors"
              >
                대지 지정하고 시작하기 →
              </button>
              <button
                onClick={onExample}
                className="whitespace-nowrap px-6 py-4 border border-neutral-600 hover:border-white text-white font-bold text-base md:text-lg transition-colors"
              >
                예시 대지로 둘러보기
              </button>
            </div>
            <div className="lp-hero-in mt-10 grid grid-cols-3 max-w-md border-t border-neutral-700 pt-5" style={{ ['--d' as string]: '600ms' }}>
              {[
                ['21종', '분석 도판'],
                ['7가지', '내보내기 형식'],
                ['무료', '공공데이터 기반'],
              ].map(([v, l]) => (
                <div key={l}>
                  <div className="text-2xl md:text-3xl font-black tracking-tight">{v}</div>
                  <div className="text-[11px] md:text-xs text-neutral-400 font-bold mt-1">{l}</div>
                </div>
              ))}
            </div>
          </div>
          <div className="relative h-[340px] sm:h-[440px] lg:h-[600px] -mx-5 lg:mx-0">
            <CityIntroCanvas className="absolute inset-0 w-full h-full" />
            <div className="absolute bottom-2 right-3 text-[10px] text-neutral-500 font-mono">일러스트 · 실제 자료 아님</div>
          </div>
        </div>
      </section>

      {/* 4단계 */}
      <section className="max-w-[1400px] mx-auto px-5 md:px-10 py-16 md:py-24">
        <div data-reveal className="text-red-600 text-xs font-black tracking-[0.12em] mb-3">어떻게 쓰나요</div>
        <h2 data-reveal className="text-3xl md:text-5xl font-black tracking-[-0.03em] mb-10" style={{ ['--d' as string]: '80ms' }}>
          4단계면 끝나요
        </h2>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 border-2 border-neutral-950">
          {STEPS.map((s, k) => (
            <div
              key={s.n}
              data-reveal
              style={{ ['--d' as string]: `${120 + k * 90}ms` }}
              className={`p-5 md:p-6 border-neutral-950 ${k < 3 ? 'lg:border-r-2' : ''} ${k % 2 === 0 ? 'sm:border-r-2 lg:border-r-2' : ''} ${k < 2 ? 'sm:border-b-2 lg:border-b-0' : ''} ${k < 3 ? 'border-b-2 sm:border-b-0' : ''} ${k === 1 ? 'bg-neutral-950 text-white' : ''}`}
            >
              <div className={`font-mono text-sm font-black ${k === 1 ? 'text-neutral-400' : 'text-neutral-500'}`}>{s.n}</div>
              <div className="text-xl md:text-2xl font-black mt-1">{s.t}</div>
              <div className={`text-sm mt-2 leading-relaxed ${k === 1 ? 'text-neutral-300' : 'text-neutral-600'}`}>{s.d}</div>
            </div>
          ))}
        </div>
      </section>

      {/* 결과물 */}
      <section className="bg-white border-y border-neutral-200">
        <div className="max-w-[1400px] mx-auto px-5 md:px-10 py-16 md:py-24 space-y-16 md:space-y-24">
          <div data-reveal className="grid lg:grid-cols-[0.8fr_1.2fr] gap-8 items-center">
            <div>
              <div className="text-red-600 text-xs font-black tracking-[0.12em] mb-3">분석 도판</div>
              <h3 className="text-3xl md:text-4xl font-black tracking-[-0.03em] leading-tight">
                패널에 바로 쓰는
                <br />
                도판 21종 · 스타일 4가지
              </h3>
              <p className="mt-4 text-neutral-600 text-base md:text-lg leading-relaxed">
                건폐율 도시조직, 용도, 높이, 준공연도, 도로·교통, 일조·지형까지. 기본·미니멀 라인·해칭 포셰·입체(액소)
                스타일로 바꾸고 A3 보드나 PDF로 바로 받아요.
              </p>
            </div>
            <img
              src="/landing/plate-styles.jpg"
              alt="같은 대지를 네 가지 도판 스타일로 그린 예시"
              className="lp-wipe w-full border border-neutral-200 bg-white"
              loading="lazy"
            />
          </div>

          <div data-reveal className="grid lg:grid-cols-[1.2fr_0.8fr] gap-8 items-center">
            <img
              src="/landing/3d.jpg"
              alt="3D 화면 예시 — 원판 위 주변 건물과 계획 대지"
              className="lp-wipe w-full border border-neutral-200 bg-white order-2 lg:order-1"
              loading="lazy"
            />
            <div className="order-1 lg:order-2">
              <div className="text-red-600 text-xs font-black tracking-[0.12em] mb-3">3D · 일조 · 법규</div>
              <h3 className="text-3xl md:text-4xl font-black tracking-[-0.03em] leading-tight">
                실제 높이로 세운
                <br />
                주변 3D와 그림자
              </h3>
              <p className="mt-4 text-neutral-600 text-base md:text-xl leading-relaxed">
                건축물대장의 층수·높이로 건물을 세우고, 계절·시간별 그림자와 계획 매스, 법정 건폐율·용적률 볼륨을 함께
                확인해요.
              </p>
            </div>
          </div>

          <div data-reveal className="grid lg:grid-cols-[0.8fr_1.2fr] gap-8 items-center">
            <div>
              <div className="text-red-600 text-xs font-black tracking-[0.12em] mb-3">내보내기</div>
              <h3 className="text-3xl md:text-4xl font-black tracking-[-0.03em] leading-tight">
                라이노·캐드로
                <br />
                바로 이어서 작업
              </h3>
              <p className="mt-4 text-neutral-600 text-base md:text-lg leading-relaxed">
                지형 위에 주변 건물과 도로가 깔린 라이노(.3dm) 모델, 캐드 도면, 보고서를 한 번에 받아요.
              </p>
              <div className="mt-6 flex flex-wrap gap-2">
                {EXPORTS.map((e, k) => (
                  <span
                    key={e}
                    className={`px-3 py-1.5 text-sm font-black border-2 ${k === 0 || k === 4 ? 'bg-red-600 border-red-600 text-white' : 'border-neutral-950'}`}
                  >
                    {e}
                  </span>
                ))}
              </div>
            </div>
            <img
              src="/landing/rhino.png"
              alt="라이노에서 연 3dm 모델 — 지형 위 주변 건물"
              className="lp-wipe w-full border border-neutral-200 bg-white"
              loading="lazy"
            />
          </div>
        </div>
      </section>

      {/* 데이터 원칙 */}
      <section className="max-w-[1400px] mx-auto px-5 md:px-10 py-16 md:py-24 grid lg:grid-cols-2 gap-10">
        <div data-reveal>
          <div className="text-red-600 text-xs font-black tracking-[0.12em] mb-3">실제 공공데이터</div>
          <h3 className="text-3xl md:text-4xl font-black tracking-[-0.03em] leading-tight">
            모르는 값은
            <br />
            지어내지 않아요
          </h3>
          <p className="mt-4 text-neutral-600 text-base md:text-lg leading-relaxed">
            자료에 없는 층수·연도는 회색 <b className="text-neutral-950">"미상"</b>으로 두고, 추정한 값은 추정이라고
            표시해요. 자료를 일부 받지 못하면 화면에 알려 드려요.
          </p>
        </div>
        <div data-reveal style={{ ['--d' as string]: '120ms' }} className="border-t-4 border-neutral-950 pt-5">
          <div className="text-sm font-black text-neutral-500 mb-3">쓰는 데이터</div>
          <ul className="space-y-3">
            {SOURCES.map((s) => (
              <li key={s} className="flex items-center gap-3 text-lg md:text-xl font-bold">
                <span className="w-4 h-1 bg-red-600 shrink-0" />
                {s}
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* 마지막 행동 유도 */}
      <section className="bg-[#111] text-white">
        <div className="max-w-[1400px] mx-auto px-5 md:px-10 py-16 md:py-24 flex flex-col lg:flex-row lg:items-end justify-between gap-8">
          <div data-reveal>
            <div className="w-20 h-1.5 bg-red-600 mb-6" />
            <h2 className="text-4xl md:text-6xl font-black tracking-[-0.04em] leading-[1.05]">
              지금 대지 주소를
              <br />
              넣어 보세요
            </h2>
          </div>
          <div data-reveal style={{ ['--d' as string]: '120ms' }} className="flex flex-col sm:flex-row gap-3">
            <button onClick={onStart} className="whitespace-nowrap px-6 py-4 bg-red-600 hover:bg-red-500 font-black text-lg">
              대지 지정하고 시작하기 →
            </button>
            <button onClick={onExample} className="whitespace-nowrap px-6 py-4 border border-neutral-600 hover:border-white font-bold text-lg">
              예시 대지로 둘러보기
            </button>
          </div>
        </div>
        <footer className="border-t border-neutral-800">
          <div className="max-w-[1400px] mx-auto px-5 md:px-10 py-6 flex flex-col sm:flex-row justify-between gap-2 text-xs text-neutral-500">
            <span>LCB SITE · 건축 대지 분석 · 공공데이터 출처는 각 기관에 있어요</span>
            <a
              href="https://github.com/ckdqja6424-rgb/lcb-site"
              target="_blank"
              rel="noreferrer"
              className="hover:text-white"
            >
              GitHub
            </a>
          </div>
        </footer>
      </section>
    </div>
  );
};

export default LandingPage;
