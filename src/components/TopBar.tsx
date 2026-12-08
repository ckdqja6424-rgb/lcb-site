import { SITEDIA_PLATES } from '../utils/sitediaPlates';
import React, { useRef, useState } from 'react';
import {
  Undo2,
  Redo2,
  Trash2,
  ZoomIn,
  ZoomOut,
  Grid,
  ChevronDown,
  Check,
  Share2,
} from 'lucide-react';
import {
  DiagramThemeId,
  ExportSettings,
} from '../types/diagram';
import { DIAGRAM_THEMES } from '../utils/diagramElements';

interface TopBarProps {
  workspaceView: 'plate-deck' | 'editor' | 'archimap';
  onChangeWorkspaceView: (view: 'plate-deck' | 'editor' | 'archimap') => void;
  projectName: string;
  onChangeProjectName: (name: string) => void;
  currentAddress?: string;
  onOpenMapModal: () => void;
  onShowIntro?: () => void;
  onUploadImage: (file: File) => void;
  activeTheme: DiagramThemeId;
  onSelectTheme: (themeId: DiagramThemeId) => void;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  zoom: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onResetZoom: () => void;
  showGrid: boolean;
  onToggleGrid: () => void;
  onClearElements: () => void;
  exportSettings: ExportSettings;
  onChangeExportSettings: (settings: Partial<ExportSettings>) => void;
  onExportPng: () => void;
  onExportSvg: () => void;
  onExportDxf: () => void;
  onCopyShareLink?: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  workspaceView,
  onChangeWorkspaceView,
  projectName,
  onChangeProjectName,
  currentAddress,
  onOpenMapModal,
  onShowIntro,
  onUploadImage,
  activeTheme,
  onSelectTheme,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
  zoom,
  onZoomIn,
  onZoomOut,
  onResetZoom,
  showGrid,
  onToggleGrid,
  onClearElements,
  exportSettings,
  onChangeExportSettings,
  onExportPng,
  onExportSvg,
  onExportDxf,
  onCopyShareLink,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isEditingName, setIsEditingName] = useState(false);
  const [showThemeMenu, setShowThemeMenu] = useState(false);
  const [showExportDropdown, setShowExportDropdown] = useState(false);

  const currentThemeObj = DIAGRAM_THEMES[activeTheme];

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onUploadImage(file);
      e.target.value = '';
    }
  };

  return (
    <header className="h-14 bg-white border-b border-neutral-950 px-2 md:px-5 flex items-center justify-between gap-2 select-none z-30">
      {/* Left: BIG / OMA Style Architectural Wordmark + 3-Step Workflow Bar */}
      <div className="flex items-center h-full min-w-0 flex-1">
        {/* Stark Black Brand Block */}
        <button
          type="button"
          onClick={onShowIntro}
          title="소개 화면 보기"
          className="flex items-center gap-3 pr-3 md:pr-5 border-r border-neutral-950 h-full shrink-0 text-left"
        >
          <div className="h-7 px-1.5 bg-neutral-950 text-white flex items-center justify-center font-mono font-black text-xs tracking-tighter">
            LCB
          </div>
          <div className={workspaceView === 'editor' ? 'hidden 2xl:block' : 'hidden md:block'}>
            <div className="font-black text-xs tracking-[0.14em] uppercase text-neutral-950 leading-none">
              LCB SITE
            </div>
            <div className="font-mono text-[10px] text-neutral-500 mt-0.5 leading-none">
              건축 대지 분석
            </div>
          </div>
        </button>

        {/* 3-Step Architectural Workflow Navigation */}
        <nav className="flex items-center h-full border-r border-neutral-950 min-w-0 overflow-x-auto [scrollbar-width:none] [&>button]:shrink-0">
          {/* STEP 01: DESIGNATE SITE */}
          <button
            onClick={onOpenMapModal}
            className="h-full px-3 xl:px-4 flex items-center gap-2.5 border-r border-neutral-200 hover:bg-neutral-950 hover:text-white text-neutral-950 transition-colors group"
            title="브이월드 지도에서 대지를 지정하고 분석을 실행합니다"
          >
            <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 border border-neutral-950 group-hover:border-white">
              01
            </span>
            <div className="text-left">
              <div className="text-[11px] font-black uppercase tracking-wider leading-none">
                대지 지정
              </div>
              <div className={`${workspaceView === 'editor' ? 'hidden' : 'hidden xl:block'} text-[10px] text-neutral-500 group-hover:text-neutral-300 truncate max-w-[160px] mt-0.5 leading-none`}>
                {currentAddress || '주소 검색 및 구도 지정'}
              </div>
            </div>
          </button>

          {/* STEP 02: SITE ANALYSIS & GENERATED PLATES */}
          <button
            onClick={() => onChangeWorkspaceView('plate-deck')}
            className={`h-full px-3 xl:px-4 flex items-center gap-2.5 border-r border-neutral-200 transition-colors ${
              workspaceView === 'plate-deck'
                ? 'bg-neutral-950 text-white'
                : 'bg-white text-neutral-950 hover:bg-neutral-100'
            }`}
          >
            <span
              className={`font-mono text-[10px] font-bold px-1.5 py-0.5 border ${
                workspaceView === 'plate-deck'
                  ? 'border-white text-white'
                  : 'border-neutral-950 text-neutral-950'
              }`}
            >
              02
            </span>
            <div className="text-left">
              <div className="text-[11px] font-black uppercase tracking-wider leading-none">
                분석 · 도판 받기
              </div>
              <div
                className={`${workspaceView === 'editor' ? 'hidden' : 'hidden xl:block'} text-[10px] mt-0.5 leading-none ${
                  workspaceView === 'plate-deck'
                    ? 'text-neutral-300'
                    : 'text-neutral-500'
                }`}
              >
                도판 골라 담기 · A3 보드 · PNG/SVG
              </div>
            </div>
          </button>

          {/* STEP 03: PURE VECTOR STUDIO */}
          <button
            onClick={() => onChangeWorkspaceView('editor')}
            className={`h-full px-3 xl:px-4 flex items-center gap-2.5 border-r border-neutral-200 transition-colors ${
              workspaceView === 'editor'
                ? 'bg-neutral-950 text-white'
                : 'bg-white text-neutral-950 hover:bg-neutral-100'
            }`}
          >
            <span
              className={`font-mono text-[10px] font-bold px-1.5 py-0.5 border ${
                workspaceView === 'editor'
                  ? 'border-white text-white'
                  : 'border-neutral-950 text-neutral-950'
              }`}
            >
              03
            </span>
            <div className="text-left">
              <div className="text-[11px] font-black uppercase tracking-wider leading-none">
                벡터 편집
              </div>
              <div
                className={`${workspaceView === 'editor' ? 'hidden' : 'hidden xl:block'} text-[10px] mt-0.5 leading-none ${
                  workspaceView === 'editor'
                    ? 'text-neutral-300'
                    : 'text-neutral-500'
                }`}
              >
                도판 한 장을 열어 직접 수정
              </div>
            </div>
          </button>

          {/* STEP 04: ARCHIMAP + MASSLABS KOREA 2D/3D STUDIO */}
          <button
            onClick={() => onChangeWorkspaceView('archimap')}
            className={`h-full px-3 xl:px-4 flex items-center gap-2.5 transition-colors ${
              workspaceView === 'archimap'
                ? 'bg-red-600 text-white'
                : 'bg-white text-neutral-950 hover:bg-red-50'
            }`}
          >
            <span
              className={`font-mono text-[10px] font-bold px-1.5 py-0.5 border ${
                workspaceView === 'archimap'
                  ? 'border-white text-white'
                  : 'border-red-600 text-red-600'
              }`}
            >
              04
            </span>
            <div className="text-left">
              <div className="text-[11px] font-black uppercase tracking-wider leading-none">
                3D · 일조 · 법규 · 사업성
              </div>
              <div
                className={`${workspaceView === 'editor' ? 'hidden' : 'hidden xl:block'} text-[10px] mt-0.5 leading-none ${
                  workspaceView === 'archimap'
                    ? 'text-red-100'
                    : 'text-neutral-500'
                }`}
              >
                WebGL · 조례 · 주차 · 3DM/PDF
              </div>
            </div>
          </button>
        </nav>

        {/* Editable Project Title */}
        <div className={`${workspaceView === 'editor' ? 'hidden' : 'hidden 2xl:flex'} items-center px-4 min-w-0`}>
          {isEditingName ? (
            <input
              type="text"
              value={projectName}
              onChange={(e) => onChangeProjectName(e.target.value)}
              onBlur={() => setIsEditingName(false)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') setIsEditingName(false);
              }}
              autoFocus
              className="bg-neutral-100 px-2 py-1 text-xs font-bold text-neutral-950 border border-neutral-950 focus:outline-none w-48"
            />
          ) : (
            <button
              onClick={() => setIsEditingName(true)}
              className="text-xs font-bold text-neutral-800 hover:text-black border-b border-dashed border-neutral-400 pb-0.5 truncate max-w-[220px]"
              title="클릭하여 프로젝트명 편집"
            >
              {projectName}
            </button>
          )}
        </div>
      </div>

      {/* Center: Studio Controls (편집 화면에서만) */}
      <div className={`items-center gap-2 ${workspaceView === 'editor' ? 'flex' : 'hidden'}`}>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/svg+xml"
          onChange={handleFileChange}
          className="hidden"
        />

        {/* Theme Selector */}
        <div className="relative">
          <button
            onClick={() => setShowThemeMenu((v) => !v)}
            className="flex items-center gap-2 px-3 py-1.5 bg-white hover:bg-neutral-100 border border-neutral-950 text-xs font-bold text-neutral-950 transition-colors"
          >
            <span className="hidden 2xl:inline font-mono text-[10px] uppercase">
              팔레트: {currentThemeObj.name}
            </span>
            <span className="2xl:hidden text-[10px]">팔레트</span>
            <div className="flex items-center">
              {currentThemeObj.swatches.slice(0, 4).map((hex, i) => (
                <span
                  key={i}
                  className="w-2.5 h-2.5 border border-neutral-950"
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>
            <ChevronDown className="w-3.5 h-3.5" />
          </button>

          {showThemeMenu && (
            <>
              <div
                className="fixed inset-0 z-40"
                onClick={() => setShowThemeMenu(false)}
              />
              <div className="absolute left-0 mt-1 w-72 bg-white border border-neutral-950 shadow-xl p-1.5 z-50 space-y-1">
                <div className="px-2 py-1 font-mono text-[10px] font-bold uppercase text-neutral-500 border-b border-neutral-200">
                  도판 색 팔레트 고르기
                </div>
                {(Object.keys(DIAGRAM_THEMES) as DiagramThemeId[]).map(
                  (tKey) => {
                    const theme = DIAGRAM_THEMES[tKey];
                    const isSelected = activeTheme === tKey;
                    return (
                      <button
                        key={tKey}
                        onClick={() => {
                          onSelectTheme(tKey);
                          setShowThemeMenu(false);
                        }}
                        className={`w-full p-2 text-left transition-all flex items-center justify-between ${
                          isSelected
                            ? 'bg-neutral-950 text-white'
                            : 'hover:bg-neutral-100 text-neutral-950'
                        }`}
                      >
                        <div>
                          <div className="text-xs font-bold flex items-center gap-1.5">
                            <span>{theme.name}</span>
                            {isSelected && <Check className="w-3 h-3" />}
                          </div>
                          <div
                            className={`text-[10px] mt-0.5 ${
                              isSelected
                                ? 'text-neutral-300'
                                : 'text-neutral-500'
                            }`}
                          >
                            {theme.description}
                          </div>
                        </div>
                        <div className="flex items-center shrink-0">
                          {theme.swatches.map((hex, idx) => (
                            <span
                              key={idx}
                              className="w-3 h-3 border border-neutral-950"
                              style={{ backgroundColor: hex }}
                            />
                          ))}
                        </div>
                      </button>
                    );
                  }
                )}
              </div>
            </>
          )}
        </div>

        {/* History & Zoom Controls */}
        <div className="flex items-center border border-neutral-950 bg-white">
          <button
            onClick={onUndo}
            disabled={!canUndo}
            className="p-1.5 hover:bg-neutral-100 text-neutral-950 disabled:opacity-25 border-r border-neutral-200"
            title="실행 취소 (Ctrl+Z)"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onRedo}
            disabled={!canRedo}
            className="p-1.5 hover:bg-neutral-100 text-neutral-950 disabled:opacity-25 border-r border-neutral-950"
            title="다시 실행 (Ctrl+Y)"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={onZoomOut}
            className="p-1.5 hover:bg-neutral-100 text-neutral-950"
            title="축소"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onResetZoom}
            className="px-2 py-0.5 text-[11px] font-mono font-bold text-neutral-950 min-w-[48px] text-center"
            title="100% 초기화"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            onClick={onZoomIn}
            className="p-1.5 hover:bg-neutral-100 text-neutral-950 border-r border-neutral-950"
            title="확대"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={onToggleGrid}
            className={`p-1.5 border-r border-neutral-200 ${
              showGrid
                ? 'bg-neutral-950 text-white'
                : 'bg-white text-neutral-950 hover:bg-neutral-100'
            }`}
            title="그리드 토글"
          >
            <Grid className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={onClearElements}
            className="p-1.5 hover:bg-red-600 hover:text-white text-neutral-950 transition-colors"
            title="캔버스 초기화"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Global Permalink Share Button + Editor Export */}
      <div className="flex items-center gap-2 shrink-0">
        {onCopyShareLink && (
          <button
            onClick={onCopyShareLink}
            className="px-2.5 py-1.5 bg-neutral-100 hover:bg-neutral-950 hover:text-white text-neutral-950 text-[11px] font-black border border-neutral-950 flex items-center gap-1.5 transition-colors"
            title="현재 대지 좌표·주소·반경·작업 탭 상태를 그대로 복원하는 공유 링크를 클립보드에 복사합니다"
          >
            <Share2 className="w-3.5 h-3.5" />
            <span className={workspaceView === 'editor' ? 'hidden 2xl:inline' : 'hidden sm:inline'}>분석 링크 복사</span>
          </button>
        )}

      {/* Right: Pure Layered Vector Export (편집 화면에서만) */}
      <div className={`items-center gap-2 relative ${workspaceView === 'editor' ? 'flex' : 'hidden'}`}>
        <button
          onClick={onExportSvg}
          className="px-3.5 py-1.5 bg-neutral-950 hover:bg-neutral-800 text-white text-xs font-bold uppercase tracking-wider border border-neutral-950 transition-colors"
          title="건물·도로·화살표·궤적이 레이어별로 개별 선택되는 순수 SVG 벡터 다운로드"
        >
          SVG 받기<span className="hidden 2xl:inline"> (레이어별)</span>
        </button>

        <div className="flex items-center">
          <button
            onClick={onExportPng}
            className="px-3 py-1.5 bg-white hover:bg-neutral-100 text-neutral-950 text-xs font-bold uppercase border border-neutral-950"
          >
            PNG {exportSettings.scale}X
          </button>
          <button
            onClick={() => setShowExportDropdown((v) => !v)}
            aria-label="받기 설정 더 보기"
            title="받기 설정 더 보기"
            className="px-1.5 py-1.5 bg-white hover:bg-neutral-100 text-neutral-950 border-t border-b border-r border-neutral-950"
          >
            <ChevronDown className="w-4 h-4" />
          </button>
        </div>

        {showExportDropdown && (
          <>
            <div
              className="fixed inset-0 z-40"
              onClick={() => setShowExportDropdown(false)}
            />
            <div className="absolute right-0 top-11 w-72 bg-white border border-neutral-950 shadow-2xl p-3 z-50 space-y-2.5">
              <div className="font-mono text-[10px] font-bold text-neutral-500 uppercase border-b border-neutral-200 pb-1">
                ARCHITECTURAL EXPORT FORMATS
              </div>

              <label className="flex items-center justify-between p-2 bg-neutral-100 border border-neutral-300 cursor-pointer text-xs font-bold">
                <span>배경 지도 제외 (순수 벡터/투명만)</span>
                <input
                  type="checkbox"
                  checked={exportSettings.transparentDiagramOnly}
                  onChange={(e) =>
                    onChangeExportSettings({
                      transparentDiagramOnly: e.target.checked,
                    })
                  }
                  className="accent-neutral-950"
                />
              </label>

              <div className="grid grid-cols-3 gap-1">
                {([1, 2, 4] as const).map((s) => (
                  <button
                    key={s}
                    onClick={() => onChangeExportSettings({ scale: s })}
                    className={`py-1 font-mono text-xs font-bold border ${
                      exportSettings.scale === s
                        ? 'bg-neutral-950 border-neutral-950 text-white'
                        : 'bg-white border-neutral-300 text-neutral-800'
                    }`}
                  >
                    {s}X DPI
                  </button>
                ))}
              </div>

              <button
                onClick={() => {
                  onExportSvg();
                  setShowExportDropdown(false);
                }}
                className="w-full py-2 px-3 bg-neutral-950 hover:bg-neutral-800 text-white text-xs font-bold uppercase text-left flex items-center justify-between"
              >
                <span>01. LAYERED VECTOR (.SVG)</span>
                <span className="font-mono text-[10px] text-neutral-400">
                  ILLUSTRATOR
                </span>
              </button>

              <button
                onClick={() => {
                  onExportDxf();
                  setShowExportDropdown(false);
                }}
                className="w-full py-2 px-3 bg-white hover:bg-neutral-100 border border-neutral-950 text-neutral-950 text-xs font-bold uppercase text-left flex items-center justify-between"
              >
                <span>02. CAD LINEWORK (.DXF)</span>
                <span className="font-mono text-[10px] text-neutral-500">
                  AUTOCAD/RHINO
                </span>
              </button>

              <button
                onClick={() => {
                  onExportPng();
                  setShowExportDropdown(false);
                }}
                className="w-full py-2 px-3 bg-white hover:bg-neutral-100 border border-neutral-950 text-neutral-950 text-xs font-bold uppercase text-left flex items-center justify-between"
              >
                <span>03. RASTER PLATE (.PNG)</span>
                <span className="font-mono text-[10px] text-neutral-500">
                  {exportSettings.scale}X HIGH-RES
                </span>
              </button>
            </div>
          </>
        )}
      </div>
      </div>
    </header>
  );
};
