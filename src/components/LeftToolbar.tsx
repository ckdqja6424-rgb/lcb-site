import React, { useState } from 'react';
import {
  MousePointer,
  Pentagon,
  Sun,
  Spline,
  Eye,
  MapPin,
} from 'lucide-react';
import { DiagramToolType, LeftToolCategory } from '../types/diagram';

interface LeftToolbarProps {
  activeTool: DiagramToolType;
  onSelectTool: (tool: DiagramToolType) => void;
  onQuickAddElement: (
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
  ) => void;
  onGenerateFullPreset: () => void;
  isDrawingPolygon: boolean;
  polygonPointsCount: number;
  onFinishPolygon: () => void;
  onCancelPolygon: () => void;
}

const RAIL_CATEGORIES: Array<{
  id: LeftToolCategory;
  code: string;
  label: string;
  shortLabel: string;
  icon: React.FC<{ className?: string }>;
}> = [
  {
    id: 'site-boundary',
    code: '01',
    label: '대지 경계',
    shortLabel: '대지',
    icon: Pentagon,
  },
  {
    id: 'sun-north',
    code: '02',
    label: '일조 · 방위',
    shortLabel: '일조·방위',
    icon: Sun,
  },
  {
    id: 'flow-arrows',
    code: '03',
    label: '동선 화살표',
    shortLabel: '동선',
    icon: Spline,
  },
  {
    id: 'view-wind',
    code: '04',
    label: '조망 · 바람',
    shortLabel: '조망·바람',
    icon: Eye,
  },
  {
    id: 'noise-landmark',
    code: '05',
    label: '소음 · 핀',
    shortLabel: '글자·핀',
    icon: MapPin,
  },
];

export const LeftToolbar: React.FC<LeftToolbarProps> = ({
  activeTool,
  onSelectTool,
  onQuickAddElement,
  onGenerateFullPreset,
  isDrawingPolygon,
  polygonPointsCount,
  onFinishPolygon,
  onCancelPolygon,
}) => {
  const [activeCategory, setActiveCategory] =
    useState<LeftToolCategory>('site-boundary');
  // 도구 서랍은 기본으로 닫아 캔버스를 넓게 쓴다. 그리는 중에는 안내를 위해 열어 둔다.
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [confirmResetArmed, setConfirmResetArmed] = useState(false);
  const showDrawer = drawerOpen || isDrawingPolygon || activeTool === 'flow-curve-draw';

  return (
    <aside className="flex h-[calc(100vh-3.5rem)] select-none z-20 bg-white border-r border-neutral-950">
      {/* 1. BIG/OMA Stark Monochrome Icon Rail */}
      <div className="w-16 bg-white border-r border-neutral-950 flex flex-col items-center justify-between">
        <div className="flex flex-col w-full">
          {/* Select / Move Pointer Button */}
          <button
            onClick={() => onSelectTool('select')}
            className={`w-full py-3.5 border-b border-neutral-950 flex flex-col items-center justify-center gap-1 transition-colors ${
              activeTool === 'select'
                ? 'bg-neutral-950 text-white'
                : 'bg-white text-neutral-950 hover:bg-neutral-100'
            }`}
            title="선택 및 개별 벡터 이동 모드 (V)"
          >
            <MousePointer className="w-4 h-4" />
            <span className="font-mono text-[9px] font-bold uppercase">
              선택
            </span>
          </button>

          {/* 5 Core Diagram Categories */}
          {RAIL_CATEGORIES.map((cat) => {
            const IconComp = cat.icon;
            const isSelected = showDrawer && activeCategory === cat.id;
            return (
              <button
                key={cat.id}
                onClick={() => {
                  if (drawerOpen && activeCategory === cat.id) setDrawerOpen(false);
                  else {
                    setActiveCategory(cat.id);
                    setDrawerOpen(true);
                  }
                }}
                aria-expanded={isSelected}
                className={`w-full py-3.5 border-b border-neutral-200 flex flex-col items-center justify-center gap-1 transition-colors ${
                  isSelected
                    ? 'bg-neutral-950 text-white'
                    : 'bg-white text-neutral-700 hover:bg-neutral-100 hover:text-neutral-950'
                }`}
                title={cat.label}
              >
                <span className="font-mono text-[9px] opacity-60 leading-none">
                  {cat.code}
                </span>
                <IconComp className="w-4 h-4" />
                <span className="font-mono text-[9px] font-bold tracking-tight">
                  {cat.shortLabel}
                </span>
              </button>
            );
          })}
        </div>

        {/* Bottom Reset / Synthesis Preset (2-click non-blocking confirmation) */}
        <div className="w-full border-t border-neutral-950">
          <button
            onClick={() => {
              if (!confirmResetArmed) {
                setConfirmResetArmed(true);
                setTimeout(() => setConfirmResetArmed(false), 2800);
                return;
              }
              setConfirmResetArmed(false);
              onGenerateFullPreset();
            }}
            className={`w-full py-3 flex flex-col items-center justify-center gap-0.5 transition-colors ${
              confirmResetArmed
                ? 'bg-red-600 text-white'
                : 'bg-neutral-100 hover:bg-neutral-950 hover:text-white text-neutral-950'
            }`}
            title="이 도판의 수정 내용을 지우고 처음 상태로 되돌립니다"
          >
            <span className="text-[10px] font-bold">
              {confirmResetArmed ? '확인 클릭' : '처음으로'}
            </span>
          </button>
        </div>
      </div>

      {/* 2. Sub-Tool Drawer */}
      {showDrawer && (
      <div className="w-60 bg-white flex flex-col overflow-y-auto p-4 justify-between">
        <div className="space-y-4">
          <div className="flex items-center justify-between -mt-1">
            <span className="text-xs font-black">{RAIL_CATEGORIES.find((c) => c.id === activeCategory)?.label}</span>
            <button onClick={() => setDrawerOpen(false)} className="text-neutral-500 hover:text-neutral-950 text-sm px-1" aria-label="도구 서랍 닫기">✕</button>
          </div>
          {/* Active Drawing Banner */}
          {isDrawingPolygon && (
            <div className="p-3 bg-neutral-950 text-white text-xs space-y-2">
              <div className="font-mono font-bold flex items-center justify-between">
                <span>다각형 그리기</span>
                <span>PTS: {polygonPointsCount}</span>
              </div>
              <p className="text-[11px] text-neutral-300 leading-relaxed">
                캔버스를 클릭해 대지 꼭짓점을 찍으세요. 3개 이상 찍은 뒤 완료를 누르면 닫힙니다.
              </p>
              <div className="flex gap-1.5">
                <button
                  onClick={onFinishPolygon}
                  disabled={polygonPointsCount < 3}
                  className="flex-1 py-1.5 bg-white text-neutral-950 disabled:opacity-40 font-bold text-xs uppercase"
                >
                  완료 (Enter)
                </button>
                <button
                  onClick={onCancelPolygon}
                  className="px-2.5 py-1.5 border border-white text-white text-xs"
                >
                  ESC
                </button>
              </div>
            </div>
          )}

          {activeTool === 'flow-curve-draw' && (
            <div className="p-3 bg-neutral-950 text-white text-xs space-y-2">
              <div className="font-mono font-bold">화살표 그리기</div>
              <p className="text-[11px] text-neutral-300 leading-relaxed">
                캔버스 위에서 시작점→끝점으로 마우스를 드래그하여 동선 화살표를 작도하세요.
              </p>
              <button
                onClick={() => onSelectTool('select')}
                className="w-full py-1 bg-white text-neutral-950 font-bold text-xs uppercase"
              >
                선택으로 돌아가기
              </button>
            </div>
          )}

          {/* TAB 1: SITE BOUNDARY */}
          {activeCategory === 'site-boundary' && (
            <div className="space-y-3">
              <div className="border-b border-neutral-950 pb-2">
                <div className="font-mono text-[10px] text-neutral-500 font-bold">
                  01 · 대지 · 구역
                </div>
                <h3 className="text-sm font-black text-neutral-950 mt-0.5">
                  대지 경계 및 영역 폴리곤
                </h3>
              </div>

              <button
                onClick={() => onSelectTool('polygon-draw')}
                className={`w-full p-3 border border-neutral-950 text-left transition-colors ${
                  activeTool === 'polygon-draw'
                    ? 'bg-neutral-950 text-white'
                    : 'bg-white hover:bg-neutral-100 text-neutral-950'
                }`}
              >
                <div className="font-mono text-[10px] font-bold uppercase opacity-70">
                  직접 그리기
                </div>
                <div className="text-xs font-black mt-0.5">
                  + 다각형 대지 경계 직접 작도
                </div>
                <div className="text-[11px] opacity-75 mt-0.5">
                  꼭짓점 클릭으로 자유형 필지 벡터 생성
                </div>
              </button>

              <div className="space-y-1.5 pt-2">
                <div className="font-mono text-[10px] font-bold text-neutral-500 uppercase">
                  빠른 도형 넣기
                </div>

                <button
                  onClick={() => onQuickAddElement('polygon-site')}
                  className="w-full p-2.5 bg-white hover:bg-neutral-950 hover:text-white text-neutral-950 border border-neutral-950 text-left transition-colors"
                >
                  <div className="text-xs font-bold">
                    + 대지 경계선 (Site Boundary)
                  </div>
                  <div className="text-[10px] opacity-70">
                    반투명 레드 필지 + 대시 외곽선 벡터
                  </div>
                </button>

                <button
                  onClick={() => onQuickAddElement('polygon-green')}
                  className="w-full p-2.5 bg-white hover:bg-neutral-950 hover:text-white text-neutral-950 border border-neutral-950 text-left transition-colors"
                >
                  <div className="text-xs font-bold">
                    + 공원 · 녹지 조닝 폴리곤
                  </div>
                  <div className="text-[10px] opacity-70">
                    오픈스페이스 영역 반투명 그린 벡터
                  </div>
                </button>

                <button
                  onClick={() => onQuickAddElement('circle-zone')}
                  className="w-full p-2.5 bg-white hover:bg-neutral-950 hover:text-white text-neutral-950 border border-neutral-950 text-left transition-colors"
                >
                  <div className="text-xs font-bold">
                    + 도보권역 반경 링 (Radius Circle)
                  </div>
                  <div className="text-[10px] opacity-70">
                    R=100m / 250m 분석 원형 벡터
                  </div>
                </button>
              </div>
            </div>
          )}

          {/* TAB 2: SUN & NORTH */}
          {activeCategory === 'sun-north' && (
            <div className="space-y-3">
              <div className="border-b border-neutral-950 pb-2">
                <div className="font-mono text-[10px] text-neutral-500 font-bold">
                  02 · 일조 · 방위
                </div>
                <h3 className="text-sm font-black text-neutral-950 mt-0.5">
                  일조 궤적 및 정북 방위표
                </h3>
              </div>

              <button
                onClick={() => onQuickAddElement('sun-path')}
                className="w-full p-3 bg-white hover:bg-neutral-950 hover:text-white text-neutral-950 border border-neutral-950 text-left transition-colors"
              >
                <div className="font-mono text-[10px] font-bold opacity-70">
                  태양 궤적
                </div>
                <div className="text-xs font-black mt-0.5">
                  + 일조 및 태양 궤적 호 추가
                </div>
                <div className="text-[10px] opacity-75 mt-0.5">
                  하지/동지 궤적 아크 + 일조 광선 벡터
                </div>
              </button>

              <button
                onClick={() => onQuickAddElement('north-arrow')}
                className="w-full p-3 bg-white hover:bg-neutral-950 hover:text-white text-neutral-950 border border-neutral-950 text-left transition-colors"
              >
                <div className="font-mono text-[10px] font-bold opacity-70">
                  방위표
                </div>
                <div className="text-xs font-black mt-0.5">
                  + 정북 방위표 (North Arrow) 추가
                </div>
                <div className="text-[10px] opacity-75 mt-0.5">
                  건축 미니멀 방위 기호 벡터
                </div>
              </button>

              <button
                onClick={() => onQuickAddElement('scale-bar')}
                className="w-full p-3 bg-white hover:bg-neutral-950 hover:text-white text-neutral-950 border border-neutral-950 text-left transition-colors"
              >
                <div className="font-mono text-[10px] font-bold opacity-70">
                  그래픽 스케일바
                </div>
                <div className="text-xs font-black mt-0.5">
                  + 건축 그래픽 축척자 (0 · 50 · 100m) 추가
                </div>
                <div className="text-[10px] opacity-75 mt-0.5">
                  현재 대지 분석 반경에 자동 보정된 실축 스케일바
                </div>
              </button>
            </div>
          )}

          {/* TAB 3: FLOW ARROWS */}
          {activeCategory === 'flow-arrows' && (
            <div className="space-y-3">
              <div className="border-b border-neutral-950 pb-2">
                <div className="font-mono text-[10px] text-neutral-500 font-bold">
                  03 · 동선
                </div>
                <h3 className="text-sm font-black text-neutral-950 mt-0.5">
                  보행자 · 차량 동선 화살표
                </h3>
              </div>

              <button
                onClick={() => onSelectTool('flow-curve-draw')}
                className={`w-full p-3 border border-neutral-950 text-left transition-colors ${
                  activeTool === 'flow-curve-draw'
                    ? 'bg-neutral-950 text-white'
                    : 'bg-white hover:bg-neutral-100 text-neutral-950'
                }`}
              >
                <div className="font-mono text-[10px] font-bold opacity-70">
                  끌어서 그리기
                </div>
                <div className="text-xs font-black mt-0.5">
                  + 마우스 드래그로 동선 직접 작도
                </div>
                <div className="text-[10px] opacity-75 mt-0.5">
                  시작점→끝점 드래그로 원하는 각도 생성
                </div>
              </button>

              <div className="space-y-1.5 pt-2">
                <button
                  onClick={() => onQuickAddElement('flow-vehicle')}
                  className="w-full p-2.5 bg-white hover:bg-neutral-950 hover:text-white text-neutral-950 border border-neutral-950 text-left transition-colors"
                >
                  <div className="text-xs font-bold">
                    + 차량 주진입 화살표 (Vehicle Flow)
                  </div>
                  <div className="text-[10px] opacity-70">
                    두께 · 대시 · 곡률 실시간 조절 지원
                  </div>
                </button>

                <button
                  onClick={() => onQuickAddElement('flow-pedestrian')}
                  className="w-full p-2.5 bg-white hover:bg-neutral-950 hover:text-white text-neutral-950 border border-neutral-950 text-left transition-colors"
                >
                  <div className="text-xs font-bold">
                    + 보행자 동선 화살표 (Pedestrian Axis)
                  </div>
                  <div className="text-[10px] opacity-70">
                    보행 축 점선/대시선 벡터 화살표
                  </div>
                </button>

                <button
                  onClick={() => onQuickAddElement('flow-curved')}
                  className="w-full p-2.5 bg-white hover:bg-neutral-950 hover:text-white text-neutral-950 border border-neutral-950 text-left transition-colors"
                >
                  <div className="text-xs font-bold">
                    + 곡선 우회/접근 동선 (Curved Arrow)
                  </div>
                  <div className="text-[10px] opacity-70">
                    베지어 곡선 휘어짐(-160~+160) 제어
                  </div>
                </button>
              </div>
            </div>
          )}

          {/* TAB 4: VIEW & WIND */}
          {activeCategory === 'view-wind' && (
            <div className="space-y-3">
              <div className="border-b border-neutral-950 pb-2">
                <div className="font-mono text-[10px] text-neutral-500 font-bold">
                  04 · 조망 · 바람 (직접 표기)
                </div>
                <h3 className="text-sm font-black text-neutral-950 mt-0.5">
                  조망 뷰콘 및 바람길 벡터
                </h3>
              </div>

              <button
                onClick={() => onQuickAddElement('view-cone')}
                className="w-full p-3 bg-white hover:bg-neutral-950 hover:text-white text-neutral-950 border border-neutral-950 text-left transition-colors"
              >
                <div className="text-xs font-black">
                  + 양호한 조망 뷰콘 (View Cone)
                </div>
                <div className="text-[10px] opacity-70 mt-0.5">
                  시야각 부채꼴 및 조망 축 벡터
                </div>
              </button>

              <button
                onClick={() => onQuickAddElement('wind-summer')}
                className="w-full p-3 bg-white hover:bg-neutral-950 hover:text-white text-neutral-950 border border-neutral-950 text-left transition-colors"
              >
                <div className="text-xs font-black">
                  + 하계 주풍향 바람길 
                </div>
                <div className="text-[10px] opacity-70 mt-0.5">
                  여름철 남동풍 유선형 기류 벡터
                </div>
              </button>

              <button
                onClick={() => onQuickAddElement('wind-winter')}
                className="w-full p-3 bg-white hover:bg-neutral-950 hover:text-white text-neutral-950 border border-neutral-950 text-left transition-colors"
              >
                <div className="text-xs font-black">
                  + 동계 계절풍 바람길 
                </div>
                <div className="text-[10px] opacity-70 mt-0.5">
                  겨울철 북서풍 방풍 분석용 벡터
                </div>
              </button>
            </div>
          )}

          {/* TAB 5: NOISE & LANDMARK PINS */}
          {activeCategory === 'noise-landmark' && (
            <div className="space-y-3">
              <div className="border-b border-neutral-950 pb-2">
                <div className="font-mono text-[10px] text-neutral-500 font-bold">
                  05 · 주변 요소 · 라벨
                </div>
                <h3 className="text-sm font-black text-neutral-950 mt-0.5">
                  소음원 · 랜드마크 핀 · 라벨
                </h3>
              </div>

              <button
                onClick={() => onQuickAddElement('noise-source')}
                className="w-full p-2.5 bg-white hover:bg-neutral-950 hover:text-white text-neutral-950 border border-neutral-950 text-left transition-colors"
              >
                <div className="text-xs font-bold">
                  + 소음 · 간섭 파동 (Noise Wave)
                </div>
                <div className="text-[10px] opacity-70">
                  대로변 차량 소음 및 간섭 표시 벡터
                </div>
              </button>

              <button
                onClick={() =>
                  onQuickAddElement('landmark-pin', 'SUBWAY STATION')
                }
                className="w-full p-2.5 bg-white hover:bg-neutral-950 hover:text-white text-neutral-950 border border-neutral-950 text-left transition-colors"
              >
                <div className="text-xs font-bold">
                  + 랜드마크 콜아웃 핀 (Landmark Pin)
                </div>
                <div className="text-[10px] opacity-70">
                  주요 거점 및 교통 노드 위치 표시
                </div>
              </button>

              <button
                onClick={() => onQuickAddElement('text-label', 'SITE')}
                className="w-full p-2.5 bg-white hover:bg-neutral-950 hover:text-white text-neutral-950 border border-neutral-950 text-left transition-colors"
              >
                <div className="text-xs font-bold">
                  + 텍스트 라벨 박스 (Text Label)
                </div>
                <div className="text-[10px] opacity-70">
                  배경 박스 및 타이포그래피 크기 제어
                </div>
              </button>

              <div className="pt-2 border-t border-neutral-200">
                <div className="font-mono text-[10px] font-bold text-neutral-500 mb-1.5">
                  건축 태그
                </div>
                <div className="flex flex-wrap gap-1">
                  {[
                    'SITE',
                    'MAIN ACCESS',
                    'PEDESTRIAN',
                    'PUBLIC PLAZA',
                    'GREEN BUFFER',
                    'SUBWAY 240M',
                    '25M ARTERIAL',
                  ].map((tag) => (
                    <button
                      key={tag}
                      onClick={() => onQuickAddElement('text-label', tag)}
                      className="px-2 py-1 bg-neutral-100 hover:bg-neutral-950 hover:text-white text-neutral-950 border border-neutral-950 font-mono text-[10px] font-bold transition-colors"
                    >
                      + {tag}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Bottom Pure Vector Notice */}
        <div className="p-3 bg-neutral-100 border border-neutral-950 text-[11px] text-neutral-800 leading-relaxed">
          <div className="font-mono text-[10px] font-black text-neutral-950 uppercase mb-0.5">
            모두 개별 벡터
          </div>
          캔버스의 모든 건물·도로·화살표는 <strong>개별 선택이 가능한 독립 벡터</strong>입니다. 그룹 기호도 우측에서 <strong>[그룹 해제]</strong>할 수 있습니다.
        </div>
      </div>
      )}
    </aside>
  );
};
