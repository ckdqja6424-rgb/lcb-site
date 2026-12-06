import React, { useState } from 'react';
import {
  Trash2,
  Copy,
  ArrowUp,
  ArrowDown,
  Eye,
  EyeOff,
  Lock,
  Unlock,
  Ungroup,
  ChevronDown,
  ChevronRight,
  RotateCcw,
} from 'lucide-react';
import {
  BackgroundSettings,
  CustomElementProps,
  DashStyleType,
  ExportSettings,
  FabricDiagramObject,
  LayerItem,
} from '../types/diagram';
import {
  PLATE_VECTOR_LAYER_GROUPS,
  SITEDIA_PLATES,
  SiteDiaPlateId,
} from '../utils/sitediaPlates';

interface RightInspectorProps {
  activePlateId: SiteDiaPlateId;
  onSelectPlateLayer: (plateId: SiteDiaPlateId) => void;
  onResetCurrentPlateLayer: () => void;
  selectedObject: FabricDiagramObject | null;
  onUpdateSelectedProps: (newProps: Partial<CustomElementProps>) => void;
  onUngroupSelected: () => void;
  onBringForward: () => void;
  onSendBackward: () => void;
  onDuplicateSelected: () => void;
  onDeleteSelected: () => void;
  onAlignSelected?: (
    dir: 'left' | 'center-x' | 'right' | 'top' | 'center-y' | 'bottom'
  ) => void;
  bgSettings: BackgroundSettings;
  showUnderlayMap?: boolean;
  onToggleUnderlayMap?: () => void;
  onUpdateBgSettings: (newBg: Partial<BackgroundSettings>) => void;
  onOpenMapModal: () => void;
  layers: LayerItem[];
  onSelectLayer: (id: string) => void;
  onToggleLayerVisibility: (id: string) => void;
  onToggleLayerLock: (id: string) => void;
  onToggleGroupVisibility: (vectorLayerGroup: string) => void;
  onToggleGroupLock: (vectorLayerGroup: string) => void;
  exportSettings: ExportSettings;
  onChangeExportSettings: (settings: Partial<ExportSettings>) => void;
  onExportPng: () => void;
  onExportSvg: () => void;
}

const ARCHITECTURAL_PALETTE = [
  '#0a0a0a', // Stark Black
  '#525252', // Charcoal Gray
  '#a3a3a3', // Mid Gray
  '#e5e5e5', // Light Concrete
  '#ffffff', // Pure White
  '#ef4444', // Architectural Red
  '#f59e0b', // Solar Amber
  '#10b981', // Ecology Green
  '#0284c7', // Wind Cyan
  '#2563eb', // Transit Blue
  '#7c3aed', // Zoning Violet
];

export const RightInspector: React.FC<RightInspectorProps> = ({
  activePlateId,
  onSelectPlateLayer,
  onResetCurrentPlateLayer,
  selectedObject,
  onUpdateSelectedProps,
  onUngroupSelected,
  onBringForward,
  onSendBackward,
  onDuplicateSelected,
  onDeleteSelected,
  onAlignSelected,
  bgSettings,
  showUnderlayMap,
  onToggleUnderlayMap,
  onUpdateBgSettings,
  onOpenMapModal,
  layers,
  onSelectLayer,
  onToggleLayerVisibility,
  onToggleLayerLock,
  onToggleGroupVisibility,
  onToggleGroupLock,
  exportSettings,
  onChangeExportSettings,
  onExportPng,
  onExportSvg,
}) => {
  const customProps = selectedObject?.customProps || {};
  const diagramType = selectedObject?.diagramType;
  const isGroupObject = selectedObject?.type === 'group';

  const currentPlateMeta =
    SITEDIA_PLATES.find((p) => p.id === activePlateId) || SITEDIA_PLATES[0];

  // Expand L01 (Target Site) and L02 (Plate Diagrams) by default so the layer tree is clean and never overwhelming
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({
    '01_TARGET_SITE': true,
    '02_PLATE_DIAGRAMS': true,
    '03_ZONING_GREEN_TOPO': false,
    '04_ROAD_AND_PARCEL': false,
    '05_CONTEXT_BUILDINGS': false,
    '06_FRAME_AND_LABELS': false,
  });

  const toggleGroupExpand = (groupId: string) => {
    setExpandedGroups((prev) => ({
      ...prev,
      [groupId]: !prev[groupId],
    }));
  };

  return (
    <aside className="w-72 shrink-0 bg-white border-l border-neutral-950 flex flex-col h-[calc(100vh-3.5rem)] overflow-y-auto select-none z-20">
      {/* SECTION 0: ACTIVE PLATE LAYER WORKSPACE SWITCHER */}
      <div className="p-3.5 bg-neutral-950 text-white border-b border-neutral-950">
        <div className="flex items-center justify-between mb-1.5">
          <span className="font-mono text-[10px] font-bold text-neutral-400 uppercase tracking-wider">
            편집 중인 도판
          </span>
          <button
            onClick={onResetCurrentPlateLayer}
            className="px-2 py-0.5 bg-neutral-800 hover:bg-neutral-700 text-neutral-200 font-mono text-[10px] flex items-center gap-1 border border-neutral-700"
            title="현재 도판의 레이어를 초기 분석 상태로 리셋합니다"
          >
            <RotateCcw className="w-3 h-3" />
            <span>초기화</span>
          </button>
        </div>

        <select
          value={activePlateId}
          onChange={(e) =>
            onSelectPlateLayer(e.target.value as SiteDiaPlateId)
          }
          className="w-full px-2.5 py-2 bg-white text-neutral-950 font-black text-xs border border-white focus:outline-none cursor-pointer"
        >
          {SITEDIA_PLATES.map((plate) => (
            <option key={plate.id} value={plate.id}>
              PLATE {plate.code} // {plate.titleKo} ({plate.titleEn})
            </option>
          ))}
        </select>

        <div className="mt-1.5 text-[10px] text-neutral-400 leading-snug">
          도판을 전환해도 레이어가 겹쳐 쌓이지 않으며, 각 도판별로 개별 편집 상태가 독립 유지됩니다.
        </div>
      </div>

      {/* SECTION 1: SELECTED VECTOR ELEMENT INSPECTOR */}
      <div className="p-4 border-b border-neutral-950">
        <div className="font-mono text-[10px] font-bold text-neutral-500 uppercase tracking-wider mb-2">
          01 · 선택한 요소
        </div>

        {!selectedObject ? (
          <div className="p-3.5 bg-neutral-100 border border-neutral-950">
            <div className="text-xs font-black text-neutral-950 mb-1">
              [{currentPlateMeta.titleKo}] 개별 벡터 선택 대기중
            </div>
            <p className="text-[11px] text-neutral-600 leading-relaxed">
              캔버스 또는 아래 <strong>도판 세부 레이어(L01~L06)</strong>에서 건물·도로·화살표·대지경계를 클릭해 개별 편집하세요.
            </p>
          </div>
        ) : (
          <div className="space-y-3.5">
            {/* Object Header & Actions */}
            <div className="p-2.5 bg-neutral-950 text-white flex items-center justify-between">
              <div className="truncate pr-2">
                <div className="font-mono text-[9px] text-neutral-400 uppercase">
                  {selectedObject.vectorLayer || 'VECTOR'} //{' '}
                  {selectedObject.type?.toUpperCase()}
                </div>
                <div className="text-xs font-bold truncate">
                  {selectedObject.diagramLabel || 'VECTOR OBJECT'}
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  onClick={onBringForward}
                  className="p-1.5 bg-neutral-800 hover:bg-neutral-700 text-white"
                  title="앞으로 가져오기"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={onSendBackward}
                  className="p-1.5 bg-neutral-800 hover:bg-neutral-700 text-white"
                  title="뒤로 보내기"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={onDuplicateSelected}
                  className="p-1.5 bg-neutral-800 hover:bg-neutral-700 text-white"
                  title="복제 (Ctrl+D)"
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={onDeleteSelected}
                  className="p-1.5 bg-red-600 hover:bg-red-500 text-white"
                  title="삭제 (Delete)"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* UNGROUP BUTTON FOR COMPOSITE SYMBOLS */}
            {isGroupObject && (
              <button
                onClick={onUngroupSelected}
                className="w-full py-2 px-3 bg-neutral-100 hover:bg-neutral-950 hover:text-white text-neutral-950 border border-neutral-950 text-xs font-black flex items-center justify-center gap-2 transition-colors"
                title="복합 그룹 기호를 개별 선·도형·텍스트 벡터로 분해하여 각각 따로 선택할 수 있게 합니다"
              >
                <Ungroup className="w-4 h-4" />
                <span>그룹 해제 (세부 벡터 개별 분리)</span>
              </button>
            )}

            {/* ALIGNMENT TOOLS (Single to Canvas / Multi-Selection Bounding Box) */}
            {onAlignSelected && (
              <div>
                <div className="font-mono text-[10px] font-bold text-neutral-500 uppercase mb-1">
                  정렬 (다중 선택 시 선택 영역 기준 · 단일 선택 시 캔버스 기준)
                </div>
                <div className="grid grid-cols-6 border border-neutral-950 text-[10px] font-bold">
                  {(
                    [
                      ['left', '좌'],
                      ['center-x', '가로중'],
                      ['right', '우'],
                      ['top', '상'],
                      ['center-y', '세로중'],
                      ['bottom', '하'],
                    ] as const
                  ).map(([dir, label], idx) => (
                    <button
                      key={dir}
                      onClick={() => onAlignSelected(dir)}
                      className={`py-1.5 bg-white hover:bg-neutral-950 hover:text-white text-neutral-950 transition-colors ${
                        idx > 0 ? 'border-l border-neutral-950' : ''
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Fill & Stroke Color Palette */}
            {diagramType !== 'text-label' && (
              <div>
                <div className="flex items-center justify-between text-xs font-bold text-neutral-950 mb-1.5">
                  <span>색상</span>
                  <input
                    type="color"
                    value={
                      customProps.fillColor ||
                      customProps.strokeColor ||
                      '#0a0a0a'
                    }
                    onChange={(e) =>
                      onUpdateSelectedProps({
                        strokeColor: e.target.value,
                        fillColor: e.target.value,
                      })
                    }
                    className="w-5 h-5 cursor-pointer bg-transparent border border-neutral-950"
                  />
                </div>
                <div className="grid grid-cols-11 gap-1">
                  {ARCHITECTURAL_PALETTE.map((hex) => (
                    <button
                      key={hex}
                      onClick={() =>
                        onUpdateSelectedProps({
                          strokeColor: hex,
                          fillColor: hex,
                        })
                      }
                      className={`h-5 border border-neutral-950 transition-transform ${
                        customProps.fillColor === hex ||
                        customProps.strokeColor === hex
                          ? 'scale-110 ring-2 ring-neutral-950'
                          : 'hover:scale-105'
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
              </div>
            )}

            {/* Opacity & Stroke Width */}
            <div className="space-y-3 pt-2 border-t border-neutral-200">
              <div>
                <div className="flex justify-between text-xs font-bold text-neutral-800 mb-1">
                  <span>투명도</span>
                  <span className="font-mono">
                    {Math.round((customProps.fillOpacity ?? 1) * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.05}
                  max={1}
                  step={0.05}
                  value={customProps.fillOpacity ?? 1}
                  onChange={(e) =>
                    onUpdateSelectedProps({
                      fillOpacity: parseFloat(e.target.value),
                    })
                  }
                  className="w-full accent-neutral-950 h-1.5 bg-neutral-200 cursor-pointer"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs font-bold text-neutral-800 mb-1">
                  <span>선 두께</span>
                  <span className="font-mono">
                    {customProps.strokeWidth ?? 2}px
                  </span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={24}
                  step={0.5}
                  value={customProps.strokeWidth ?? 2}
                  onChange={(e) =>
                    onUpdateSelectedProps({
                      strokeWidth: parseFloat(e.target.value),
                    })
                  }
                  className="w-full accent-neutral-950 h-1.5 bg-neutral-200 cursor-pointer"
                />
              </div>

              {/* Line Style */}
              <div className="grid grid-cols-3 border border-neutral-950">
                {(
                  [
                    { id: 'solid', label: '실선' },
                    { id: 'dashed', label: '파선' },
                    { id: 'dotted', label: '점선' },
                  ] as Array<{ id: DashStyleType; label: string }>
                ).map((item, idx) => (
                  <button
                    key={item.id}
                    onClick={() => onUpdateSelectedProps({ dashType: item.id })}
                    className={`py-1.5 font-mono text-[10px] font-bold ${
                      idx > 0 ? 'border-l border-neutral-950' : ''
                    } ${
                      (customProps.dashType || 'solid') === item.id
                        ? 'bg-neutral-950 text-white'
                        : 'bg-white text-neutral-800 hover:bg-neutral-100'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            {/* FLOW ARROW SPECIFIC */}
            {diagramType === 'flow-arrow' && (
              <div className="space-y-3 pt-2 border-t border-neutral-200">
                <div>
                  <div className="flex justify-between text-xs font-bold text-neutral-800 mb-1">
                    <span>곡선 휘어짐</span>
                    <span className="font-mono">
                      {customProps.curvature || 0}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-160}
                    max={160}
                    step={5}
                    value={customProps.curvature ?? 0}
                    onChange={(e) =>
                      onUpdateSelectedProps({
                        curvature: parseInt(e.target.value, 10),
                      })
                    }
                    className="w-full accent-neutral-950 h-1.5 bg-neutral-200 cursor-pointer"
                  />
                </div>

                <div>
                  <label className="block font-mono text-[10px] font-bold text-neutral-500 uppercase mb-1">
                    배지 글자
                  </label>
                  <input
                    type="text"
                    value={customProps.badgeText ?? ''}
                    onChange={(e) =>
                      onUpdateSelectedProps({ badgeText: e.target.value })
                    }
                    className="w-full px-2.5 py-1.5 bg-neutral-100 border border-neutral-950 text-xs font-bold text-neutral-950 focus:outline-none"
                  />
                </div>
              </div>
            )}

            {/* TEXT LABEL SPECIFIC */}
            {diagramType === 'text-label' && (
              <div className="space-y-3 pt-2 border-t border-neutral-200">
                <div>
                  <label className="block font-mono text-[10px] font-bold text-neutral-500 uppercase mb-1">
                    라벨 글자
                  </label>
                  <input
                    type="text"
                    value={customProps.text ?? ''}
                    onChange={(e) =>
                      onUpdateSelectedProps({ text: e.target.value })
                    }
                    className="w-full px-2.5 py-1.5 bg-neutral-100 border border-neutral-950 text-xs font-bold text-neutral-950 focus:outline-none"
                  />
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* SECTION 2: PER-PLATE LAYER GROUPS & INDIVIDUAL VECTORS */}
      <div className="p-4 border-b border-neutral-950 flex-1 overflow-y-auto min-h-[220px]">
        <div className="flex items-center justify-between mb-2">
          <span className="font-mono text-[10px] font-bold text-neutral-500 uppercase">
            02 · 도판 {currentPlateMeta.code} 레이어 ({layers.length}개)
          </span>
        </div>

        <div className="space-y-2">
          {PLATE_VECTOR_LAYER_GROUPS.map((group) => {
            const groupItems = layers.filter(
              (l) => (l.vectorLayer || '02_PLATE_DIAGRAMS') === group.id
            );
            if (groupItems.length === 0) return null;

            const isExpanded =
              expandedGroups[group.id] ||
              groupItems.some((item) => item.id === selectedObject?.id);
            const allVisible = groupItems.every((i) => i.visible);
            const allLocked = groupItems.every((i) => i.locked);
            const hasSelectedChild = groupItems.some(
              (i) => i.id === selectedObject?.id
            );

            return (
              <div
                key={group.id}
                className={`border ${
                  hasSelectedChild
                    ? 'border-neutral-950'
                    : 'border-neutral-300'
                } bg-white`}
              >
                {/* Layer Group Header Bar */}
                <div
                  onClick={() => toggleGroupExpand(group.id)}
                  className={`px-2.5 py-2 flex items-center justify-between cursor-pointer transition-colors ${
                    hasSelectedChild
                      ? 'bg-neutral-950 text-white'
                      : 'bg-neutral-100 hover:bg-neutral-200 text-neutral-950'
                  }`}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    {isExpanded ? (
                      <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span className="font-mono text-[10px] font-black shrink-0">
                      {group.code}
                    </span>
                    <span className="text-xs font-bold truncate">
                      {group.titleKo.split(' (')[0]}
                    </span>
                    <span className="font-mono text-[10px] opacity-70 shrink-0">
                      ({groupItems.length})
                    </span>
                  </div>

                  <div
                    className="flex items-center gap-1 shrink-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      onClick={() => onToggleGroupVisibility(group.id)}
                      className="p-1 opacity-80 hover:opacity-100"
                      title="이 레이어 그룹 전체 표시/숨김"
                    >
                      {allVisible ? (
                        <Eye className="w-3.5 h-3.5" />
                      ) : (
                        <EyeOff className="w-3.5 h-3.5 opacity-40" />
                      )}
                    </button>
                    <button
                      onClick={() => onToggleGroupLock(group.id)}
                      className="p-1 opacity-80 hover:opacity-100"
                      title="이 레이어 그룹 전체 잠금/해제"
                    >
                      {allLocked ? (
                        <Lock className="w-3.5 h-3.5" />
                      ) : (
                        <Unlock className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Expanded Individual Vector Objects in this Layer Group */}
                {isExpanded && (
                  <div className="divide-y divide-neutral-100 max-h-48 overflow-y-auto bg-white">
                    {groupItems.map((layer) => {
                      const isSelected = selectedObject?.id === layer.id;
                      return (
                        <div
                          key={layer.id}
                          onClick={() => onSelectLayer(layer.id)}
                          className={`flex items-center justify-between px-3 py-1.5 text-[11px] cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-neutral-900 text-white font-bold'
                              : 'bg-white hover:bg-neutral-100 text-neutral-800'
                          }`}
                        >
                          <span className="truncate pr-2">{layer.label}</span>
                          <div
                            className="flex items-center gap-1 shrink-0"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              onClick={() => onToggleLayerVisibility(layer.id)}
                              className="p-0.5 opacity-75 hover:opacity-100"
                              aria-label={layer.visible ? '레이어 숨기기' : '레이어 보이기'}
                              title={layer.visible ? '레이어 숨기기' : '레이어 보이기'}
                            >
                              {layer.visible ? (
                                <Eye className="w-3 h-3" />
                              ) : (
                                <EyeOff className="w-3 h-3 opacity-40" />
                              )}
                            </button>
                            <button
                              onClick={() => onToggleLayerLock(layer.id)}
                              className="p-0.5 opacity-75 hover:opacity-100"
                              aria-label={layer.locked ? '레이어 잠금 해제' : '레이어 잠그기'}
                              title={layer.locked ? '레이어 잠금 해제' : '레이어 잠그기'}
                            >
                              {layer.locked ? (
                                <Lock className="w-3 h-3" />
                              ) : (
                                <Unlock className="w-3 h-3" />
                              )}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* SECTION 3: UNDERLAY SATELLITE / CADASTRAL MAP CONTROL */}
      <div className="p-4 border-b border-neutral-950 bg-neutral-50">
        <div className="flex items-center justify-between mb-2">
          <span className="font-mono text-[10px] font-bold text-neutral-500 uppercase">
            03 · 배경 지도 (브이월드)
          </span>
          <button
            onClick={onOpenMapModal}
            className="font-mono text-[10px] font-black text-neutral-950 underline"
          >
            대지 변경 →
          </button>
        </div>

        <div className="space-y-2">
          {onToggleUnderlayMap && (
            <button
              onClick={onToggleUnderlayMap}
              className={`w-full py-1.5 text-xs font-black border border-neutral-950 transition-colors ${
                showUnderlayMap
                  ? 'bg-emerald-600 text-white'
                  : 'bg-white hover:bg-neutral-100 text-neutral-950'
              }`}
            >
              위성 항공영상 밑그림 {showUnderlayMap ? '표시 중 (끄기)' : '켜기'}
            </button>
          )}

          <div className="flex items-center justify-between text-xs font-bold text-neutral-800">
            <span>위성/지적도 밑그림 투명도</span>
            <span className="font-mono">
              {Math.round(bgSettings.opacity * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={bgSettings.opacity}
            onChange={(e) =>
              onUpdateBgSettings({ opacity: parseFloat(e.target.value) })
            }
            className="w-full accent-neutral-950 h-1.5 bg-neutral-200 cursor-pointer"
          />

          <div className="grid grid-cols-2 border border-neutral-950">
            <button
              onClick={() =>
                onUpdateBgSettings({ grayscale: !bgSettings.grayscale })
              }
              className={`py-1.5 text-[11px] font-bold ${
                bgSettings.grayscale
                  ? 'bg-neutral-950 text-white'
                  : 'bg-white text-neutral-950 hover:bg-neutral-100'
              }`}
            >
              흑백 모드 {bgSettings.grayscale ? 'ON' : 'OFF'}
            </button>
            <button
              onClick={() => onUpdateBgSettings({ invert: !bgSettings.invert })}
              className={`py-1.5 text-[11px] font-bold border-l border-neutral-950 ${
                bgSettings.invert
                  ? 'bg-neutral-950 text-white'
                  : 'bg-white text-neutral-950 hover:bg-neutral-100'
              }`}
            >
              색상 반전 {bgSettings.invert ? 'ON' : 'OFF'}
            </button>
          </div>
        </div>
      </div>

    </aside>
  );
};
