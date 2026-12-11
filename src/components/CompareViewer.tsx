import React, { useRef, useState } from 'react';
import { MoveHorizontal } from 'lucide-react';
import { BoundingBox, TextRegion, ViewMode } from '../types';

type DragMode = 'move' | 'nw' | 'ne' | 'sw' | 'se';

interface BoxDragState {
  regionId: string;
  mode: DragMode;
  startClientX: number;
  startClientY: number;
  startBox: BoundingBox;
  stageRect: DOMRect;
}

interface CompareViewerProps {
  originalUrl: string;
  translatedUrl: string | null;
  viewMode: ViewMode;
  regions: TextRegion[];
  selectedRegionId: string | null;
  onSelectRegion: (id: string | null) => void;
  onUpdateRegionBox?: (id: string, box: BoundingBox) => void;
  paintBrushColor?: string | null;
  paintInteraction?: 'paint' | 'move';
  onPaintRegion?: (id: string) => void;
  onAddRegionAt?: (normX: number, normY: number) => void;
}

export const CompareViewer: React.FC<CompareViewerProps> = ({
  originalUrl,
  translatedUrl,
  viewMode,
  regions,
  selectedRegionId,
  onSelectRegion,
  onUpdateRegionBox,
  paintBrushColor = null,
  paintInteraction = 'paint',
  onPaintRegion,
}) => {
  const [sliderPos, setSliderPos] = useState(50);
  const containerRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);
  const editStageRef = useRef<HTMLDivElement>(null);
  const boxDragRef = useRef<BoxDragState | null>(null);

  const updateSliderFromClientX = (clientX: number) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setSliderPos(Math.max(0, Math.min(100, pct)));
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    draggingRef.current = true;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    updateSliderFromClientX(e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!draggingRef.current) return;
    updateSliderFromClientX(e.clientX);
  };

  const handlePointerUp = () => {
    draggingRef.current = false;
  };

  if (!translatedUrl) {
    return (
      <div className="viewer-single">
        <img src={originalUrl} alt="Imagen original" className="viewer-img" />
      </div>
    );
  }

  if (viewMode === 'side-by-side') {
    return (
      <div className="viewer-side-by-side">
        <div className="compare-card">
          <div className="compare-card-label">Before</div>
          <img src={originalUrl} alt="Antes" className="viewer-img" />
        </div>
        <div className="compare-card">
          <div className="compare-card-label after">After (English)</div>
          <img src={translatedUrl} alt="Después" className="viewer-img" />
        </div>
      </div>
    );
  }

  if (viewMode === 'edit') {
    const isPainting = paintBrushColor !== null;
    const isTouchMoveInPaint = isPainting && paintInteraction === 'move';
    const MIN_SIZE = 24;

    const startBoxDrag = (
      e: React.PointerEvent,
      region: TextRegion,
      mode: DragMode
    ) => {
      if (!onUpdateRegionBox) return;
      // In Paint Brush mode:
      // - If paintInteraction === 'move' (mobile/touch friendly): primary touch/left-click or right-click moves/resizes.
      // - If paintInteraction === 'paint': right-click (button 2) moves/resizes; left-click/tap paints.
      // In normal Edit mode: left-click/touch or right-click moves/resizes.
      const allowedButton =
        !isPainting || isTouchMoveInPaint
          ? e.button === 0 || e.button === 2
          : e.button === 2;
      if (!allowedButton) return;

      const stageEl = editStageRef.current;
      if (!stageEl) return;

      e.preventDefault();
      e.stopPropagation();
      onSelectRegion(region.id);

      const stageRect = stageEl.getBoundingClientRect();
      if (stageRect.width < 1 || stageRect.height < 1) return;

      boxDragRef.current = {
        regionId: region.id,
        mode,
        startClientX: e.clientX,
        startClientY: e.clientY,
        startBox: { ...region.box },
        stageRect,
      };
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    };

    const handleBoxPointerMove = (e: React.PointerEvent) => {
      const drag = boxDragRef.current;
      if (!drag || !onUpdateRegionBox) return;

      e.preventDefault();
      const dx = ((e.clientX - drag.startClientX) / drag.stageRect.width) * 1000;
      const dy = ((e.clientY - drag.startClientY) / drag.stageRect.height) * 1000;
      const { xmin, ymin, xmax, ymax } = drag.startBox;

      let nextXmin = xmin;
      let nextYmin = ymin;
      let nextXmax = xmax;
      let nextYmax = ymax;

      if (drag.mode === 'move') {
        const w = xmax - xmin;
        const h = ymax - ymin;
        nextXmin = Math.max(0, Math.min(1000 - w, xmin + dx));
        nextYmin = Math.max(0, Math.min(1000 - h, ymin + dy));
        nextXmax = nextXmin + w;
        nextYmax = nextYmin + h;
      } else {
        if (drag.mode === 'nw' || drag.mode === 'sw') {
          nextXmin = Math.max(0, Math.min(xmax - MIN_SIZE, xmin + dx));
        }
        if (drag.mode === 'ne' || drag.mode === 'se') {
          nextXmax = Math.min(1000, Math.max(xmin + MIN_SIZE, xmax + dx));
        }
        if (drag.mode === 'nw' || drag.mode === 'ne') {
          nextYmin = Math.max(0, Math.min(ymax - MIN_SIZE, ymin + dy));
        }
        if (drag.mode === 'sw' || drag.mode === 'se') {
          nextYmax = Math.min(1000, Math.max(ymin + MIN_SIZE, ymax + dy));
        }
      }

      onUpdateRegionBox(drag.regionId, {
        xmin: Math.round(nextXmin),
        ymin: Math.round(nextYmin),
        xmax: Math.round(nextXmax),
        ymax: Math.round(nextYmax),
      });
    };

    const endBoxDrag = () => {
      boxDragRef.current = null;
    };

    const editableStage = (
      <div
        ref={editStageRef}
        className={`viewer-edit-stage ${isPainting ? 'paint-mode' : ''}`}
      >
        <img
          src={translatedUrl}
          alt="Modo edición"
          className="viewer-img"
          draggable={false}
          onClick={() => onSelectRegion(null)}
        />
        {regions
          .filter((r) => !r.hidden)
          .map((region, idx) => {
            const isSelected = region.id === selectedRegionId;
            return (
              <div
                key={region.id}
                role="button"
                tabIndex={0}
                className={`region-overlay ${isSelected ? 'selected' : ''} ${
                  isPainting && !isTouchMoveInPaint
                    ? 'paint-target'
                    : 'draggable-target'
                }`}
                style={{
                  top: `${region.box.ymin / 10}%`,
                  left: `${region.box.xmin / 10}%`,
                  width: `${(region.box.xmax - region.box.xmin) / 10}%`,
                  height: `${(region.box.ymax - region.box.ymin) / 10}%`,
                }}
                onPointerDown={(e) => startBoxDrag(e, region, 'move')}
                onPointerMove={handleBoxPointerMove}
                onPointerUp={endBoxDrag}
                onPointerCancel={endBoxDrag}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  if (isPainting && !isTouchMoveInPaint && onPaintRegion) {
                    onSelectRegion(region.id);
                    onPaintRegion(region.id);
                  } else {
                    onSelectRegion(region.id);
                  }
                }}
                title={
                  isPainting
                    ? `Clic izq: pintar bloque #${idx + 1} (${
                        paintBrushColor === '__AUTO__' ? 'Automático' : paintBrushColor
                      }) | Clic der + arrastrar: mover o redimensionar`
                    : `Bloque #${idx + 1} — Arrastra del centro para mover o de las esquinas para agrandar`
                }
              >
                <span className="region-badge">#{idx + 1}</span>

                {isSelected && onUpdateRegionBox && (
                  <>
                    <div
                      className="resize-handle nw"
                      onPointerDown={(e) => startBoxDrag(e, region, 'nw')}
                      onPointerMove={handleBoxPointerMove}
                      onPointerUp={endBoxDrag}
                      onPointerCancel={endBoxDrag}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                      }}
                      onClick={(e) => e.stopPropagation()}
                    />
                    <div
                      className="resize-handle ne"
                      onPointerDown={(e) => startBoxDrag(e, region, 'ne')}
                      onPointerMove={handleBoxPointerMove}
                      onPointerUp={endBoxDrag}
                      onPointerCancel={endBoxDrag}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                      }}
                      onClick={(e) => e.stopPropagation()}
                    />
                    <div
                      className="resize-handle sw"
                      onPointerDown={(e) => startBoxDrag(e, region, 'sw')}
                      onPointerMove={handleBoxPointerMove}
                      onPointerUp={endBoxDrag}
                      onPointerCancel={endBoxDrag}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                      }}
                      onClick={(e) => e.stopPropagation()}
                    />
                    <div
                      className="resize-handle se"
                      onPointerDown={(e) => startBoxDrag(e, region, 'se')}
                      onPointerMove={handleBoxPointerMove}
                      onPointerUp={endBoxDrag}
                      onPointerCancel={endBoxDrag}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                      }}
                      onClick={(e) => e.stopPropagation()}
                    />
                  </>
                )}
              </div>
            );
          })}
      </div>
    );

    return (
      <div className={`viewer-edit-wrapper ${isPainting ? 'paint-side-by-side' : ''}`}>
        {isPainting ? (
          <div className="viewer-side-by-side">
            <div className="compare-card">
              <div className="compare-card-label">Before (Original)</div>
              <img src={originalUrl} alt="Original" className="viewer-img" />
            </div>
            <div className="compare-card">
              <div className="compare-card-label after">After (Pintar globos)</div>
              {editableStage}
            </div>
          </div>
        ) : (
          editableStage
        )}
        <p className="edit-hint">
          {isPainting
            ? `Modo Pincel activo (${
                paintBrushColor === '__AUTO__' ? 'Automático' : paintBrushColor
              }): clic izquierdo pinta el globo | clic derecho + arrastrar mueve el globo o agranda sus esquinas. Esc para salir.`
            : 'Mantén clic en el centro de un globo para moverlo, o arrastra sus esquinas para agrandarlo junto con el texto.'}
        </p>
      </div>
    );
  }

  // Default: interactive Before / After slider
  return (
    <div
      ref={containerRef}
      className="slider-stage"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    >
      {/* After image (bottom full layer) */}
      <img
        src={translatedUrl}
        alt="Imagen traducida"
        className="slider-img"
        draggable={false}
      />

      {/* Before image (clipped top layer) */}
      <div
        className="slider-before-clip"
        style={{ clipPath: `inset(0 ${100 - sliderPos}% 0 0)` }}
      >
        <img
          src={originalUrl}
          alt="Imagen original"
          className="slider-img"
          draggable={false}
        />
      </div>

      {/* Badges */}
      <span className="slider-badge before">Before</span>
      <span className="slider-badge after">After (EN)</span>

      {/* Divider line + circular handle */}
      <div className="slider-divider" style={{ left: `${sliderPos}%` }}>
        <div className="slider-handle">
          <MoveHorizontal size={18} />
        </div>
      </div>
    </div>
  );
};
