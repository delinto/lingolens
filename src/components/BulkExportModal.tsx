import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Download,
  FolderArchive,
  FileImage,
  File as FileIcon,
  RotateCcw,
  Upload,
  Trash2,
  X,
  ArrowUp,
  ArrowDown,
  Languages,
} from 'lucide-react';
import { BatchImageItem, RenderOptions } from '../types';
import { renderTranslatedDataUrl } from '../utils/canvasRenderer';
import { createZipBlob, dataUrlToUint8Array } from '../utils/zipExporter';
import { saveBlobFile } from '../utils/fileDownload';

export type BulkSourceMode = 'translator' | 'custom';

interface StandaloneFileItem {
  id: string;
  file: File;
  name: string;
  ext: string;
  previewUrl: string | null;
}

interface BulkExportModalProps {
  items: BatchImageItem[];
  renderOptions: RenderOptions;
  initialSource?: BulkSourceMode;
  onClose: () => void;
}

function sanitizeSegment(raw: string): string {
  return raw.replace(/[\\/:*?"<>|]/g, '_');
}

function getFileExtension(filename: string): string {
  const idx = filename.lastIndexOf('.');
  if (idx <= 0 || idx === filename.length - 1) return '';
  return filename.slice(idx); // includes leading dot, e.g. ".jpg"
}

export const BulkExportModal: React.FC<BulkExportModalProps> = ({
  items,
  renderOptions,
  initialSource,
  onClose,
}) => {
  const analyzedCount = useMemo(
    () => items.filter((i) => i.status === 'done').length,
    [items]
  );

  const [sourceMode, setSourceMode] = useState<BulkSourceMode>(() => {
    if (initialSource) return initialSource;
    return analyzedCount > 0 ? 'translator' : 'custom';
  });

  // Standalone files chosen directly in the Renamer tab
  const [customFiles, setCustomFiles] = useState<StandaloneFileItem[]>([]);
  const [isDragOver, setIsDragOver] = useState(false);
  const customInputRef = useRef<HTMLInputElement | null>(null);

  // Shared bulk rename pattern controls
  const [prefix, setPrefix] = useState('');
  const [suffix, setSuffix] = useState('');
  const [startNumber, setStartNumber] = useState(1);
  const [digits, setDigits] = useState(3);
  const [includeUnanalyzed, setIncludeUnanalyzed] = useState(false);
  const [zipName, setZipName] = useState('archivos-renombrados');
  const [customNames, setCustomNames] = useState<Record<string, string>>({});
  const [excludedIds, setExcludedIds] = useState<Record<string, boolean>>({});
  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState<{ done: number; total: number } | null>(
    null
  );
  const [exportError, setExportError] = useState<string | null>(null);

  // Sync zipName suggestion when switching source if user hasn't customized it
  useEffect(() => {
    setZipName((prev) => {
      if (sourceMode === 'translator' && prev === 'archivos-renombrados') {
        return 'manga-traducido';
      }
      if (sourceMode === 'custom' && prev === 'manga-traducido') {
        return 'archivos-renombrados';
      }
      return prev;
    });
  }, [sourceMode]);

  // Clean up object URLs on unmount
  const customFilesRef = useRef<StandaloneFileItem[]>([]);
  customFilesRef.current = customFiles;
  useEffect(() => {
    return () => {
      for (const f of customFilesRef.current) {
        if (f.previewUrl) URL.revokeObjectURL(f.previewUrl);
      }
    };
  }, []);

  const handleAddCustomFiles = (fileList: FileList | File[]) => {
    const arr = Array.from(fileList);
    if (arr.length === 0) return;

    arr.sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
    );

    const added: StandaloneFileItem[] = arr.map((file) => ({
      id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      file,
      name: file.name,
      ext: getFileExtension(file.name),
      previewUrl: file.type.startsWith('image/') ? URL.createObjectURL(file) : null,
    }));

    setCustomFiles((prev) => [...prev, ...added]);
    setExportError(null);
  };

  const handleRemoveCustomFile = (id: string) => {
    setCustomFiles((prev) => {
      const target = prev.find((f) => f.id === id);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((f) => f.id !== id);
    });
  };

  const handleMoveCustomFile = (index: number, delta: -1 | 1) => {
    setCustomFiles((prev) => {
      const nextIdx = index + delta;
      if (nextIdx < 0 || nextIdx >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(index, 1);
      copy.splice(nextIdx, 0, moved);
      return copy;
    });
  };

  const handleClearCustomFiles = () => {
    for (const f of customFiles) {
      if (f.previewUrl) URL.revokeObjectURL(f.previewUrl);
    }
    setCustomFiles([]);
  };

  const eligibleTranslatorItems = useMemo(() => {
    if (includeUnanalyzed) return items;
    return items.filter((i) => i.status === 'done');
  }, [items, includeUnanalyzed]);

  const unanalyzedCount = useMemo(
    () => items.filter((i) => i.status !== 'done').length,
    [items]
  );

  // Unified list of rows for whichever sourceMode is active
  const rows = useMemo(() => {
    let seq = Math.max(0, startNumber);

    if (sourceMode === 'translator') {
      return eligibleTranslatorItems.map((item) => {
        const included = !excludedIds[item.id];
        const numStr = String(seq).padStart(digits, '0');
        if (included) seq++;

        const autoBase = `${sanitizeSegment(prefix)}${numStr}${sanitizeSegment(suffix)}`;
        const finalBase =
          customNames[item.id] !== undefined
            ? sanitizeSegment(customNames[item.id])
            : autoBase;
        const visibleBubbles = item.regions.filter((r) => !r.hidden).length;
        const badge =
          item.status !== 'done'
            ? 'Sin analizar (original)'
            : visibleBubbles > 0
              ? `${visibleBubbles} globo(s) traducido(s)`
              : 'Analizada (sin globos / original)';

        return {
          kind: 'translator' as const,
          id: item.id,
          origName: item.name,
          previewUrl: item.translatedUrl || item.originalUrl,
          badge,
          ext: '.png',
          included,
          autoBase,
          finalName: `${finalBase || numStr}.png`,
          translatorItem: item,
          customFile: null as File | null,
        };
      });
    }

    return customFiles.map((cf) => {
      const included = !excludedIds[cf.id];
      const numStr = String(seq).padStart(digits, '0');
      if (included) seq++;

      const autoBase = `${sanitizeSegment(prefix)}${numStr}${sanitizeSegment(suffix)}`;
      const finalBase =
        customNames[cf.id] !== undefined
          ? sanitizeSegment(customNames[cf.id])
          : autoBase;
      const sizeKb = Math.max(1, Math.round(cf.file.size / 1024));
      const badge = `${cf.ext ? cf.ext.slice(1).toUpperCase() : 'ARCHIVO'} • ${
        sizeKb >= 1024 ? `${(sizeKb / 1024).toFixed(1)} MB` : `${sizeKb} KB`
      }`;

      return {
        kind: 'custom' as const,
        id: cf.id,
        origName: cf.name,
        previewUrl: cf.previewUrl,
        badge,
        ext: cf.ext,
        included,
        autoBase,
        finalName: `${finalBase || numStr}${cf.ext}`,
        translatorItem: null as BatchImageItem | null,
        customFile: cf.file,
      };
    });
  }, [
    sourceMode,
    eligibleTranslatorItems,
    customFiles,
    excludedIds,
    startNumber,
    digits,
    prefix,
    suffix,
    customNames,
  ]);

  const selectedRows = useMemo(() => rows.filter((r) => r.included), [rows]);

  const sampleExt = useMemo(() => {
    if (sourceMode === 'translator') return '.png';
    return customFiles[0]?.ext || '.png';
  }, [sourceMode, customFiles]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isExporting) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isExporting, onClose]);

  const handleDownloadZip = async () => {
    if (selectedRows.length === 0) return;
    setExportError(null);
    setIsExporting(true);
    setExportProgress({ done: 0, total: selectedRows.length });

    try {
      const usedNames = new Set<string>();
      const entries = [];

      for (let i = 0; i < selectedRows.length; i++) {
        const row = selectedRows[i];
        let bytes: Uint8Array;

        if (row.kind === 'translator' && row.translatorItem) {
          const cleanUrl = await renderTranslatedDataUrl(
            row.translatorItem.originalUrl,
            row.translatorItem.regions,
            renderOptions
          );
          bytes = dataUrlToUint8Array(cleanUrl);
        } else if (row.customFile) {
          const buf = await row.customFile.arrayBuffer();
          bytes = new Uint8Array(buf);
        } else {
          continue;
        }

        // Deduplicate filenames inside the ZIP if user typed duplicates
        let name = row.finalName;
        if (usedNames.has(name.toLowerCase())) {
          const ext = row.ext;
          const stem = ext ? name.slice(0, -ext.length) : name;
          let dup = 2;
          while (usedNames.has(`${stem}_${dup}${ext}`.toLowerCase())) {
            dup++;
          }
          name = `${stem}_${dup}${ext}`;
        }
        usedNames.add(name.toLowerCase());

        entries.push({ name, data: bytes });
        setExportProgress({ done: i + 1, total: selectedRows.length });
      }

      const zipBlob = createZipBlob(entries);
      const cleanZip =
        sanitizeSegment(zipName.trim()) ||
        (sourceMode === 'translator' ? 'manga-traducido' : 'archivos-renombrados');
      const finalZipName = cleanZip.toLowerCase().endsWith('.zip')
        ? cleanZip
        : `${cleanZip}.zip`;
      await saveBlobFile(zipBlob, finalZipName);
    } catch {
      setExportError('No se pudo generar el archivo ZIP. Intenta nuevamente.');
    } finally {
      setIsExporting(false);
      setExportProgress(null);
    }
  };

  return (
    <div className="bulk-export-page">
      <div className="bulk-export-header">
        <div className="bulk-export-header-left">
          <button
            type="button"
            className="btn-secondary"
            onClick={onClose}
            disabled={isExporting}
          >
            <ArrowLeft size={15} />
            Volver al traductor
          </button>
          <div>
            <h2>Renombrar y exportar en lote</h2>
            <span className="bulk-export-sub">
              Renombra en serie (001, 002, 003...) tanto tus páginas traducidas como cualquier
              conjunto de archivos de tu PC.
            </span>
          </div>
        </div>

        <button
          type="button"
          className="btn-primary"
          onClick={handleDownloadZip}
          disabled={isExporting || selectedRows.length === 0}
        >
          <FolderArchive size={16} />
          {isExporting && exportProgress
            ? `Empaquetando ${exportProgress.done}/${exportProgress.total}...`
            : `Descargar ZIP (${selectedRows.length} archivos)`}
        </button>
      </div>

      {/* Source Switcher: Translator Queue vs Standalone Files */}
      <div className="bulk-source-bar">
        <div className="engine-pill">
          <button
            type="button"
            className={sourceMode === 'translator' ? 'active' : ''}
            onClick={() => setSourceMode('translator')}
            disabled={isExporting}
          >
            <Languages size={14} />
            Del traductor ({analyzedCount} analizadas{items.length > analyzedCount ? ` / ${items.length} total` : ''})
          </button>
          <button
            type="button"
            className={sourceMode === 'custom' ? 'active' : ''}
            onClick={() => setSourceMode('custom')}
            disabled={isExporting}
          >
            <Upload size={14} />
            Archivos libres ({customFiles.length})
          </button>
        </div>

        {sourceMode === 'custom' && (
          <div className="bulk-source-actions">
            <button
              type="button"
              className="btn-secondary"
              onClick={() => customInputRef.current?.click()}
              disabled={isExporting}
            >
              <Upload size={14} />
              {customFiles.length > 0 ? 'Agregar más archivos' : 'Seleccionar archivos'}
            </button>
            {customFiles.length > 0 && (
              <button
                type="button"
                className="icon-btn danger"
                onClick={handleClearCustomFiles}
                disabled={isExporting}
                title="Limpiar lista"
              >
                <Trash2 size={14} />
              </button>
            )}
            <input
              ref={customInputRef}
              type="file"
              multiple
              hidden
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  handleAddCustomFiles(e.target.files);
                }
                e.target.value = '';
              }}
            />
          </div>
        )}
      </div>

      {/* Bulk Rename Controls Card */}
      <div className="panel-card bulk-rename-controls">
        <div className="bulk-rename-grid">
          <label className="field">
            <span>Prefijo (opcional)</span>
            <input
              type="text"
              className="text-input"
              placeholder="Ej: cap01_ o dejar vacío"
              value={prefix}
              onChange={(e) => setPrefix(e.target.value)}
              disabled={isExporting}
            />
          </label>

          <label className="field">
            <span>Número inicial</span>
            <input
              type="number"
              className="text-input"
              min={0}
              max={9999}
              value={startNumber}
              onChange={(e) => setStartNumber(Math.max(0, Number(e.target.value) || 0))}
              disabled={isExporting}
            />
          </label>

          <label className="field">
            <span>Formato de numeración</span>
            <select
              value={digits}
              onChange={(e) => setDigits(Number(e.target.value))}
              disabled={isExporting}
            >
              <option value={3}>3 dígitos (001, 002, 003...)</option>
              <option value={4}>4 dígitos (0001, 0002, 0003...)</option>
              <option value={2}>2 dígitos (01, 02, 03...)</option>
            </select>
          </label>

          <label className="field">
            <span>Sufijo (opcional)</span>
            <input
              type="text"
              className="text-input"
              placeholder="Ej: _en o dejar vacío"
              value={suffix}
              onChange={(e) => setSuffix(e.target.value)}
              disabled={isExporting}
            />
          </label>

          <label className="field">
            <span>Nombre del archivo .ZIP</span>
            <input
              type="text"
              className="text-input"
              placeholder="archivos-renombrados"
              value={zipName}
              onChange={(e) => setZipName(e.target.value)}
              disabled={isExporting}
            />
          </label>
        </div>

        <div className="bulk-rename-footer-row">
          <div className="bulk-rename-toggles">
            {sourceMode === 'translator' && unanalyzedCount > 0 && (
              <label className="checkbox-inline">
                <input
                  type="checkbox"
                  checked={includeUnanalyzed}
                  onChange={(e) => setIncludeUnanalyzed(e.target.checked)}
                  disabled={isExporting}
                />
                <span>
                  Incluir también las {unanalyzedCount} imagen(es) no analizadas aún
                </span>
              </label>
            )}
          </div>

          <div className="bulk-rename-preview-pill">
            Vista previa:{' '}
            <code>
              {`${sanitizeSegment(prefix)}${String(startNumber).padStart(digits, '0')}${sanitizeSegment(suffix)}${sampleExt}`}
            </code>
            {Object.keys(customNames).length > 0 && (
              <button
                type="button"
                className="btn-mini"
                onClick={() => setCustomNames({})}
                disabled={isExporting}
                title="Restablecer nombres editados manualmente"
              >
                <RotateCcw size={12} />
                Restablecer nombres
              </button>
            )}
          </div>
        </div>
      </div>

      {exportError && <div className="alert-error">{exportError}</div>}

      {/* Files List / Dropzone */}
      <div
        className={`panel-card bulk-export-list-card ${
          sourceMode === 'custom' && isDragOver ? 'drag-over' : ''
        }`}
        onDragOver={(e) => {
          if (sourceMode !== 'custom') return;
          e.preventDefault();
          setIsDragOver(true);
        }}
        onDragLeave={() => setIsDragOver(false)}
        onDrop={(e) => {
          if (sourceMode !== 'custom') return;
          e.preventDefault();
          setIsDragOver(false);
          if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            handleAddCustomFiles(e.dataTransfer.files);
          }
        }}
      >
        <div className="panel-header-row">
          <div className="panel-title">
            Archivos a descargar ({selectedRows.length} de {rows.length})
          </div>
          <span className="export-meta">
            Puedes editar cualquier nombre individualmente o desmarcar archivos.
          </span>
        </div>

        {rows.length === 0 ? (
          sourceMode === 'custom' ? (
            <div className="bulk-custom-dropzone">
              <div className="dropzone-icon">
                <Upload size={28} />
              </div>
              <h3>Arrastra aquí cualquier archivo para renombrarlo en lote</h3>
              <p>
                Puedes cargar imágenes (PNG, JPG, WebP) o cualquier otro tipo de archivo. Se
                conservará su extensión original y se numerarán como <code>001, 002, 003...</code>
              </p>
              <button
                type="button"
                className="btn-primary"
                onClick={() => customInputRef.current?.click()}
              >
                <Upload size={15} />
                Seleccionar archivos
              </button>
            </div>
          ) : (
            <p className="panel-empty">
              No hay imágenes analizadas en el traductor todavía. Puedes activar la casilla
              superior para incluir imágenes sin analizar, o cambiar a la pestaña{' '}
              <strong>Archivos libres</strong> para subir cualquier archivo desde tu PC.
            </p>
          )
        ) : (
          <div className="bulk-export-table">
            {rows.map((row, idx) => (
              <div
                key={row.id}
                className={`bulk-export-row ${row.included ? '' : 'excluded'}`}
              >
                <input
                  type="checkbox"
                  checked={row.included}
                  onChange={(e) =>
                    setExcludedIds((prev) => ({
                      ...prev,
                      [row.id]: !e.target.checked,
                    }))
                  }
                  disabled={isExporting}
                />

                {row.previewUrl ? (
                  <img
                    src={row.previewUrl}
                    alt={row.origName}
                    className="bulk-export-thumb"
                  />
                ) : (
                  <div className="bulk-export-thumb bulk-export-thumb-file">
                    <FileIcon size={20} />
                  </div>
                )}

                <div className="bulk-export-orig">
                  <span className="bulk-export-orig-name" title={row.origName}>
                    {row.previewUrl ? <FileImage size={13} /> : <FileIcon size={13} />}
                    {row.origName}
                  </span>
                  <span className="bulk-export-badge">{row.badge}</span>
                </div>

                <span className="bulk-export-arrow">→</span>

                <div className="bulk-export-name-input-wrap">
                  <input
                    type="text"
                    className="text-input"
                    value={
                      customNames[row.id] !== undefined
                        ? customNames[row.id]
                        : row.autoBase
                    }
                    onChange={(e) =>
                      setCustomNames((prev) => ({
                        ...prev,
                        [row.id]: e.target.value,
                      }))
                    }
                    disabled={!row.included || isExporting}
                  />
                  {row.ext && <span className="bulk-export-ext">{row.ext}</span>}

                  {sourceMode === 'custom' && (
                    <div className="bulk-row-order-btns">
                      <button
                        type="button"
                        className="icon-btn"
                        onClick={() => handleMoveCustomFile(idx, -1)}
                        disabled={idx === 0 || isExporting}
                        title="Subir"
                      >
                        <ArrowUp size={12} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        onClick={() => handleMoveCustomFile(idx, 1)}
                        disabled={idx === rows.length - 1 || isExporting}
                        title="Bajar"
                      >
                        <ArrowDown size={12} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn danger"
                        onClick={() => handleRemoveCustomFile(row.id)}
                        disabled={isExporting}
                        title="Quitar archivo"
                      >
                        <X size={12} />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {selectedRows.length > 0 && (
          <div className="bulk-export-bottom-bar">
            <button
              type="button"
              className="btn-secondary"
              onClick={onClose}
              disabled={isExporting}
            >
              Volver al traductor
            </button>
            <button
              type="button"
              className="btn-primary"
              onClick={handleDownloadZip}
              disabled={isExporting}
            >
              <Download size={15} />
              {isExporting && exportProgress
                ? `Generando ZIP (${exportProgress.done}/${exportProgress.total})...`
                : `Descargar ZIP (${selectedRows.length} archivos)`}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
