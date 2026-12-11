import React, { useEffect, useRef } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  AlertTriangle,
  Loader2,
  Plus,
  Trash2,
  X,
  Layers,
} from 'lucide-react';
import { BatchImageItem } from '../types';

interface BatchQueueBarProps {
  items: BatchImageItem[];
  activeId: string | null;
  isBulkRunning: boolean;
  onSelect: (id: string) => void;
  onRemove: (id: string) => void;
  onClearAll: () => void;
  onAddMore: () => void;
}

export const BatchQueueBar: React.FC<BatchQueueBarProps> = ({
  items,
  activeId,
  isBulkRunning,
  onSelect,
  onRemove,
  onClearAll,
  onAddMore,
}) => {
  const activeThumbRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    activeThumbRef.current?.scrollIntoView({
      behavior: 'smooth',
      inline: 'nearest',
      block: 'nearest',
    });
  }, [activeId]);

  if (items.length === 0) return null;

  const activeIdx = items.findIndex((i) => i.id === activeId);
  const doneCount = items.filter((i) => i.status === 'done').length;

  const handlePrev = () => {
    if (activeIdx > 0) onSelect(items[activeIdx - 1].id);
  };

  const handleNext = () => {
    if (activeIdx >= 0 && activeIdx < items.length - 1) {
      onSelect(items[activeIdx + 1].id);
    }
  };

  return (
    <div className="batch-bar">
      <div className="batch-bar-head">
        <div className="batch-bar-title">
          <Layers size={15} />
          <span>
            Cola de imágenes ({items.length})
          </span>
          <span className="batch-bar-stats">
            {doneCount}/{items.length} traducidas
          </span>
        </div>

        <div className="batch-bar-controls">
          {items.length > 1 && (
            <div className="batch-nav">
              <button
                type="button"
                className="icon-btn"
                onClick={handlePrev}
                disabled={activeIdx <= 0}
                title="Imagen anterior"
              >
                <ChevronLeft size={15} />
              </button>
              <span className="batch-nav-pos">
                {activeIdx >= 0 ? activeIdx + 1 : 0} / {items.length}
              </span>
              <button
                type="button"
                className="icon-btn"
                onClick={handleNext}
                disabled={activeIdx < 0 || activeIdx >= items.length - 1}
                title="Imagen siguiente"
              >
                <ChevronRight size={15} />
              </button>
            </div>
          )}

          <button
            type="button"
            className="btn-mini"
            onClick={onAddMore}
            disabled={isBulkRunning}
            title="Agregar más imágenes a la cola"
          >
            <Plus size={13} />
            Agregar
          </button>

          <button
            type="button"
            className="icon-btn danger"
            onClick={onClearAll}
            disabled={isBulkRunning}
            title="Limpiar toda la cola"
          >
            <Trash2 size={14} />
          </button>
        </div>
      </div>

      <div className="batch-strip">
        {items.map((item, idx) => {
          const isActive = item.id === activeId;
          return (
            <div
              key={item.id}
              ref={isActive ? activeThumbRef : null}
              className={`batch-thumb ${isActive ? 'active' : ''} status-${item.status}`}
              onClick={() => onSelect(item.id)}
              title={
                item.error
                  ? `${item.name} — Error: ${item.error}`
                  : `${item.name} (${item.regions.length} globos)`
              }
            >
              <img
                src={item.translatedUrl || item.originalUrl}
                alt={item.name}
                className="batch-thumb-img"
              />
              <span className="batch-thumb-idx">#{idx + 1}</span>

              {!isBulkRunning && (
                <button
                  type="button"
                  className="batch-thumb-del"
                  onClick={(e) => {
                    e.stopPropagation();
                    onRemove(item.id);
                  }}
                  title="Quitar de la cola"
                >
                  <X size={11} />
                </button>
              )}

              <div className="batch-thumb-foot">
                <span className="batch-thumb-name">{item.name}</span>
                <span className={`batch-status-icon ${item.status}`}>
                  {item.status === 'analyzing' && <Loader2 size={12} className="spin-icon" />}
                  {item.status === 'done' && <CheckCircle2 size={12} />}
                  {item.status === 'error' && <AlertTriangle size={12} />}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
