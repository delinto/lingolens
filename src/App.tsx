import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Sparkles,
  Upload,
  Languages,
  Download,
  SlidersHorizontal,
  Columns2,
  MousePointerClick,
  KeyRound,
  Cpu,
  Copy,
  Check,
  Eye,
  EyeOff,
  Trash2,
  Plus,
  Wand2,
  Image as ImageIcon,
  AlertCircle,
  X,
  Layers,
  Square,
  FolderArchive,
  RotateCcw,
  Globe,
  Settings2,
  Paintbrush,
  History,
} from 'lucide-react';
import {
  AnalysisResult,
  AppSection,
  BatchImageItem,
  EngineMode,
  ExternalProviderId,
  FontPreset,
  MaskShape,
  RenderOptions,
  TextRegion,
  ViewMode,
} from './types';
import { analyzeAndTranslateWithGemini } from './services/geminiService';
import {
  analyzeAndTranslateWithExternalAI,
  EXTERNAL_PROVIDERS,
  ExternalProviderConfig,
} from './services/externalVisionService';
import {
  analyzeAndTranslateLocally,
  LOCAL_LANGUAGE_OPTIONS,
} from './services/localOcrService';
import {
  buildComparisonDataUrl,
  loadImageElement,
  renderTranslatedImage,
  renderTranslatedWithColors,
} from './utils/canvasRenderer';
import { createSampleMangaPage } from './utils/sampleImage';
import { CompareViewer } from './components/CompareViewer';
import { BatchQueueBar } from './components/BatchQueueBar';
import { BulkExportModal, BulkSourceMode } from './components/BulkExportModal';
import {
  deleteHistorySession,
  HistorySession,
  listHistorySessions,
  saveHistorySession,
} from './utils/historyDb';
import { saveDataUrlFile } from './utils/fileDownload';

const STORAGE_KEY_API = 'lingolens_gemini_api_key';
const STORAGE_KEY_EXTERNAL = 'lingolens_external_ai_configs';

function loadExternalConfigs(): Record<ExternalProviderId, ExternalProviderConfig> {
  const defaults = Object.fromEntries(
    EXTERNAL_PROVIDERS.map((p) => [
      p.id,
      {
        apiKey: '',
        model: p.defaultModel,
        customEndpoint: p.id === 'ollama' ? p.endpoint : undefined,
      },
    ])
  ) as Record<ExternalProviderId, ExternalProviderConfig>;

  try {
    const raw = localStorage.getItem(STORAGE_KEY_EXTERNAL);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<
      Record<ExternalProviderId, Partial<ExternalProviderConfig>>
    >;
    for (const p of EXTERNAL_PROVIDERS) {
      if (parsed[p.id]) {
        defaults[p.id] = {
          ...defaults[p.id],
          ...parsed[p.id],
        };
      }
    }
  } catch {
    // ignore storage errors
  }
  return defaults;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('No se pudo leer el archivo.'));
    };
    reader.onerror = () => reject(new Error('Error al leer el archivo.'));
    reader.readAsDataURL(file);
  });
}

function sanitizeFilename(name: string): string {
  const base = name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9._-]/g, '_');
  return base || 'page';
}

export default function App() {
  const [section, setSection] = useState<AppSection>('gemini');
  const [lastStudioSection, setLastStudioSection] = useState<'gemini' | 'external'>(
    'gemini'
  );

  // Separate queues for Gemini main translator vs External Vision AIs section
  const [geminiItems, setGeminiItems] = useState<BatchImageItem[]>([]);
  const [geminiActiveId, setGeminiActiveId] = useState<string | null>(null);
  const [externalItems, setExternalItems] = useState<BatchImageItem[]>([]);
  const [externalActiveId, setExternalActiveId] = useState<string | null>(null);

  const [activeImageEl, setActiveImageEl] = useState<HTMLImageElement | null>(null);

  const [engineMode, setEngineMode] = useState<EngineMode>('gemini');
  const [apiKey, setApiKey] = useState<string>(
    () =>
      localStorage.getItem(STORAGE_KEY_API) ||
      (import.meta.env.VITE_GEMINI_API_KEY as string) ||
      ''
  );
  const [showKeyModal, setShowKeyModal] = useState(false);
  const [localLang, setLocalLang] = useState<string>('chi_sim');

  // External Vision AI provider state
  const [externalProvider, setExternalProvider] =
    useState<ExternalProviderId>('openrouter');
  const [externalConfigs, setExternalConfigs] = useState<
    Record<ExternalProviderId, ExternalProviderConfig>
  >(loadExternalConfigs);
  const [showExternalModal, setShowExternalModal] = useState(false);

  const isExternalSection = section === 'external';
  const showBulkExport = section === 'rename';

  const items = isExternalSection ? externalItems : geminiItems;
  const activeId = isExternalSection ? externalActiveId : geminiActiveId;
  const setItems = useCallback(
    (updater: React.SetStateAction<BatchImageItem[]>) => {
      if (isExternalSection) setExternalItems(updater);
      else setGeminiItems(updater);
    },
    [isExternalSection]
  );
  const setActiveId = useCallback(
    (updater: React.SetStateAction<string | null>) => {
      if (isExternalSection) setExternalActiveId(updater);
      else setGeminiActiveId(updater);
    },
    [isExternalSection]
  );

  const activeExternalMeta = useMemo(
    () =>
      EXTERNAL_PROVIDERS.find((p) => p.id === externalProvider) ||
      EXTERNAL_PROVIDERS[0],
    [externalProvider]
  );
  const activeExternalConfig = externalConfigs[externalProvider];

  const updateExternalConfig = (
    providerId: ExternalProviderId,
    patch: Partial<ExternalProviderConfig>
  ) => {
    setExternalConfigs((prev) => {
      const next = {
        ...prev,
        [providerId]: { ...prev[providerId], ...patch },
      };
      try {
        localStorage.setItem(STORAGE_KEY_EXTERNAL, JSON.stringify(next));
      } catch {
        // ignore quota errors
      }
      return next;
    });
  };

  const [selectedRegionId, setSelectedRegionId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>('slider');

  const [isLoading, setIsLoading] = useState(false);
  const [isBulkRunning, setIsBulkRunning] = useState(false);
  const [bulkInitialSource, setBulkInitialSource] = useState<BulkSourceMode | undefined>(
    undefined
  );
  const [progressText, setProgressText] = useState('');
  const [progressPct, setProgressPct] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedAll, setCopiedAll] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [hiddenColors, setHiddenColors] = useState<string[]>([]);
  const [paintBrushColor, setPaintBrushColor] = useState<string | null>(null);
  const [paintInteraction, setPaintInteraction] = useState<'paint' | 'move'>('paint');
  const [isDeletingColors, setIsDeletingColors] = useState(false);
  const [historySessions, setHistorySessions] = useState<HistorySession[]>([]);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [colorMenu, setColorMenu] = useState<{
    hex: string;
    x: number;
    y: number;
  } | null>(null);

  const geminiSessionIdRef = useRef<string>(`session-gemini-${Date.now()}`);
  const externalSessionIdRef = useRef<string>(`session-external-${Date.now()}`);

  const [renderOptions, setRenderOptions] = useState<RenderOptions>({
    fontPreset: 'manga',
    uppercase: true,
    maskShape: 'auto',
    paddingRatio: 0.12,
    globalFontScale: 1,
    showStroke: false,
  });

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cancelBulkRef = useRef<boolean>(false);
  const abortControllerRef = useRef<AbortController | null>(null);

  const activeItem = useMemo(
    () => items.find((i) => i.id === activeId) ?? null,
    [items, activeId]
  );

  const regions = activeItem?.regions ?? [];
  const analysis = activeItem?.analysis ?? null;
  const imageUrl = activeItem?.originalUrl ?? null;
  const translatedUrl = activeItem?.translatedUrl ?? null;

  // Count ALL analyzed images (including pages with 0 bubbles or deleted bubbles)
  const doneItemsCount = useMemo(
    () => items.filter((i) => i.status === 'done').length,
    [items]
  );

  const pendingItemsCount = useMemo(
    () => items.filter((i) => i.status !== 'done').length,
    [items]
  );

  const errorItemsCount = useMemo(
    () => items.filter((i) => i.status === 'error').length,
    [items]
  );

  const isProhibitedError = (msg?: string) =>
    Boolean(msg && /PROHIBITED_CONTENT/i.test(msg));

  const prohibitedItemsCount = useMemo(
    () =>
      items.filter((i) => i.status === 'error' && isProhibitedError(i.error)).length,
    [items]
  );

  // Collect all unique box colors sampled across the analysis of ALL loaded images
  const allAnalysisColors = useMemo(() => {
    const rawColors: string[] = [];
    for (const item of items) {
      if (item.sampledColors) {
        rawColors.push(...item.sampledColors);
      }
      for (const r of item.regions) {
        if (r.bgColor) rawColors.push(r.bgColor);
      }
    }

    const parseHex = (hex: string): [number, number, number] | null => {
      const clean = hex.trim().replace('#', '');
      if (clean.length !== 6) return null;
      const r = parseInt(clean.slice(0, 2), 16);
      const g = parseInt(clean.slice(2, 4), 16);
      const b = parseInt(clean.slice(4, 6), 16);
      if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return null;
      return [r, g, b];
    };

    const hiddenSet = new Set(hiddenColors.map((c) => c.toLowerCase()));
    const unique: { hex: string; rgb: [number, number, number]; lum: number }[] = [];
    for (const c of rawColors) {
      const hex = c.toLowerCase();
      if (hiddenSet.has(hex)) continue;
      const rgb = parseHex(hex);
      if (!rgb) continue;
      const isNearDup = unique.some(
        (u) =>
          Math.abs(u.rgb[0] - rgb[0]) +
            Math.abs(u.rgb[1] - rgb[1]) +
            Math.abs(u.rgb[2] - rgb[2]) <=
          24
      );
      if (!isNearDup) {
        const lum = 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2];
        unique.push({ hex, rgb, lum });
      }
    }

    return unique.sort((a, b) => b.lum - a.lum).map((u) => u.hex);
  }, [items, hiddenColors]);

  // Close color context menu on any outside click, Escape, or scroll
  useEffect(() => {
    if (!colorMenu) return;
    const close = () => setColorMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('click', close);
    window.addEventListener('keydown', onKey);
    window.addEventListener('scroll', close, true);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', close, true);
    };
  }, [colorMenu]);

  // Load saved local history sessions from IndexedDB on mount
  useEffect(() => {
    listHistorySessions().then(setHistorySessions);
  }, []);

  // Auto-save Gemini session to local IndexedDB history (keeps last 5 sessions)
  useEffect(() => {
    if (isLoading) return;
    if (!geminiItems.some((i) => i.status === 'done')) return;
    const timer = window.setTimeout(() => {
      saveHistorySession({
        id: geminiSessionIdRef.current,
        section: 'gemini',
        items: geminiItems,
      }).then(setHistorySessions);
    }, 1400);
    return () => window.clearTimeout(timer);
  }, [geminiItems, isLoading]);

  // Auto-save External AI session to local IndexedDB history (keeps last 5 sessions)
  useEffect(() => {
    if (isLoading) return;
    if (!externalItems.some((i) => i.status === 'done')) return;
    const timer = window.setTimeout(() => {
      saveHistorySession({
        id: externalSessionIdRef.current,
        section: 'external',
        items: externalItems,
      }).then(setHistorySessions);
    }, 1400);
    return () => window.clearTimeout(timer);
  }, [externalItems, isLoading]);

  // Escape key exits Paint Brush Mode
  useEffect(() => {
    if (paintBrushColor === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPaintBrushColor(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [paintBrushColor]);

  // Navigate between images with Left / Right arrow keys
  useEffect(() => {
    if (
      showBulkExport ||
      showKeyModal ||
      showExternalModal ||
      showHistoryModal ||
      items.length < 2
    ) {
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      const activeIdx = items.findIndex((i) => i.id === activeId);
      if (activeIdx === -1) return;

      if (e.key === 'ArrowLeft' && activeIdx > 0) {
        e.preventDefault();
        setActiveId(items[activeIdx - 1].id);
        setSelectedRegionId(null);
      } else if (e.key === 'ArrowRight' && activeIdx < items.length - 1) {
        e.preventDefault();
        setActiveId(items[activeIdx + 1].id);
        setSelectedRegionId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [items, activeId, showBulkExport, showKeyModal]);

  // Load HTMLImageElement whenever the active item's originalUrl changes
  useEffect(() => {
    let cancelled = false;
    if (!imageUrl) {
      setActiveImageEl(null);
      return;
    }
    loadImageElement(imageUrl)
      .then((img) => {
        if (!cancelled) setActiveImageEl(img);
      })
      .catch(() => {
        if (!cancelled) setActiveImageEl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [imageUrl]);

  // Re-render active item's translated preview whenever its regions, image, or renderOptions change
  useEffect(() => {
    if (!activeItem || !activeImageEl) return;
    if (activeItem.regions.length === 0) {
      if (activeItem.translatedUrl !== null) {
        setItems((prev) =>
          prev.map((it) =>
            it.id === activeItem.id ? { ...it, translatedUrl: null } : it
          )
        );
      }
      return;
    }

    if (!canvasRef.current) {
      canvasRef.current = document.createElement('canvas');
    }
    const sampledColors = renderTranslatedImage(
      canvasRef.current,
      activeImageEl,
      activeItem.regions,
      renderOptions,
      viewMode === 'edit' ? selectedRegionId : null
    );
    const nextUrl = canvasRef.current.toDataURL('image/png');
    setItems((prev) =>
      prev.map((it) =>
        it.id === activeItem.id
          ? {
              ...it,
              translatedUrl: nextUrl,
              sampledColors: sampledColors.length > 0 ? sampledColors : it.sampledColors,
            }
          : it
      )
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeItem?.id, activeItem?.regions, activeImageEl, renderOptions, selectedRegionId, viewMode]);

  const handleFilesSelected = useCallback(async (fileList: FileList | File[]) => {
    const arr = Array.from(fileList).filter((f) => f.type.startsWith('image/'));
    if (arr.length === 0) {
      setErrorMsg('Por favor selecciona al menos un archivo de imagen (PNG, JPG, WebP).');
      return;
    }

    // Natural sort so page_1, page_2, ..., page_10 stay in chapter order
    arr.sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
    );

    setErrorMsg(null);
    const newItems: BatchImageItem[] = [];

    for (const file of arr) {
      try {
        const dataUrl = await readFileAsDataUrl(file);
        const img = await loadImageElement(dataUrl);
        newItems.push({
          id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          name: file.name,
          originalUrl: dataUrl,
          width: img.naturalWidth,
          height: img.naturalHeight,
          status: 'idle',
          analysis: null,
          regions: [],
          translatedUrl: null,
        });
      } catch {
        // skip unreadable image
      }
    }

    if (newItems.length === 0) {
      setErrorMsg('No se pudieron cargar las imágenes seleccionadas.');
      return;
    }

    setItems((prev) => [...prev, ...newItems]);
    setActiveId((prev) => prev ?? newItems[0].id);
    setSelectedRegionId(null);
  }, [setItems, setActiveId]);

  // Support Ctrl+V image paste anywhere in the window
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const clipItems = e.clipboardData?.items;
      if (!clipItems) return;
      const files: File[] = [];
      for (const item of clipItems) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) files.push(file);
        }
      }
      if (files.length > 0) {
        handleFilesSelected(files);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [handleFilesSelected]);

  const handleLoadDemo = async () => {
    setErrorMsg(null);
    const { dataUrl, demoAnalysis } = createSampleMangaPage();
    const img = await loadImageElement(dataUrl);
    const { dataUrl: renderedUrl, sampledColors } = await renderTranslatedWithColors(
      dataUrl,
      demoAnalysis.regions,
      renderOptions
    );
    const demoItem: BatchImageItem = {
      id: `demo-${Date.now()}`,
      name: 'manga_ejemplo.png',
      originalUrl: dataUrl,
      width: img.naturalWidth,
      height: img.naturalHeight,
      status: 'done',
      analysis: demoAnalysis,
      regions: demoAnalysis.regions,
      translatedUrl: renderedUrl,
      sampledColors,
    };
    setItems((prev) => [...prev, demoItem]);
    setActiveId(demoItem.id);
    setSelectedRegionId(null);
    setViewMode('slider');
  };

  const analyzeSingleItem = async (
    item: BatchImageItem,
    onProgress?: (status: string, pct: number) => void,
    signal?: AbortSignal
  ): Promise<AnalysisResult> => {
    if (isExternalSection) {
      return analyzeAndTranslateWithExternalAI(
        item.originalUrl,
        externalProvider,
        activeExternalConfig,
        onProgress,
        signal
      );
    }
    if (engineMode === 'gemini') {
      return analyzeAndTranslateWithGemini(
        item.originalUrl,
        apiKey,
        onProgress,
        signal
      );
    }
    return analyzeAndTranslateLocally(
      item.originalUrl,
      item.width,
      item.height,
      localLang,
      onProgress
    );
  };

  const ensureEngineConfigured = (): boolean => {
    if (isExternalSection) {
      if (activeExternalMeta.requiresKey && !activeExternalConfig.apiKey.trim()) {
        setShowExternalModal(true);
        return false;
      }
      return true;
    }
    if (engineMode === 'gemini' && !apiKey.trim()) {
      setShowKeyModal(true);
      return false;
    }
    return true;
  };

  const handleAnalyzeActive = async () => {
    if (!activeItem) return;
    setErrorMsg(null);

    if (!ensureEngineConfigured()) return;

    const controller = new AbortController();
    abortControllerRef.current = controller;

    const targetId = activeItem.id;
    setIsLoading(true);
    setProgressPct(15);
    setProgressText(
      isExternalSection
        ? `Analizando globos de "${activeItem.name}" con ${activeExternalMeta.shortName}...`
        : engineMode === 'gemini'
          ? `Analizando globos de "${activeItem.name}" con Gemini Vision...`
          : `Iniciando OCR local en "${activeItem.name}"...`
    );

    setItems((prev) =>
      prev.map((it) =>
        it.id === targetId ? { ...it, status: 'analyzing', error: undefined } : it
      )
    );

    try {
      const result = await analyzeSingleItem(
        activeItem,
        (status, pct) => {
          setProgressText(status);
          setProgressPct(pct);
        },
        controller.signal
      );

      const rendered =
        result.regions.length > 0
          ? await renderTranslatedWithColors(
              activeItem.originalUrl,
              result.regions,
              renderOptions
            )
          : null;

      setItems((prev) =>
        prev.map((it) =>
          it.id === targetId
            ? {
                ...it,
                status: 'done',
                analysis: result,
                regions: result.regions,
                translatedUrl: rendered?.dataUrl ?? null,
                sampledColors: rendered?.sampledColors ?? [],
                error: undefined,
              }
            : it
        )
      );
      setSelectedRegionId(result.regions[0]?.id ?? null);

      if (result.regions.length === 0) {
        setErrorMsg(
          'No se detectó texto legible en los globos de esta imagen. Puedes probar el otro motor o agregar bloques manualmente.'
        );
      }
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Ocurrió un error inesperado al analizar la imagen.';
      setErrorMsg(msg);
      setItems((prev) =>
        prev.map((it) =>
          it.id === targetId ? { ...it, status: 'error', error: msg } : it
        )
      );
    } finally {
      setIsLoading(false);
      setProgressText('');
      setProgressPct(0);
    }
  };

  const handleAnalyzeBulk = async (onlyErrors = false) => {
    if (items.length === 0) return;
    setErrorMsg(null);

    if (!ensureEngineConfigured()) return;

    // Process only failed items if requested, otherwise pending/error items, or all if all done
    const targets = onlyErrors
      ? items.filter((i) => i.status === 'error')
      : items.some((i) => i.status !== 'done')
        ? items.filter((i) => i.status !== 'done')
        : [...items];

    if (targets.length === 0) return;

    cancelBulkRef.current = false;
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setIsBulkRunning(true);
    setIsLoading(true);

    let failedCount = 0;

    try {
      for (let i = 0; i < targets.length; i++) {
        if (cancelBulkRef.current || controller.signal.aborted) break;

        const target = targets[i];
        const basePct = (i / targets.length) * 100;
        const slicePct = 100 / targets.length;

        setActiveId(target.id);
        setProgressPct(Math.round(basePct + slicePct * 0.1));
        setProgressText(
          `Lote ${i + 1}/${targets.length} — Analizando "${target.name}"...`
        );

        setItems((prev) =>
          prev.map((it) =>
            it.id === target.id
              ? { ...it, status: 'analyzing', error: undefined }
              : it
          )
        );

        try {
          const result = await analyzeSingleItem(
            target,
            (stepStatus, stepPct) => {
              setProgressText(
                `Lote ${i + 1}/${targets.length} (${target.name}) — ${stepStatus}`
              );
              setProgressPct(Math.round(basePct + (stepPct / 100) * slicePct));
            },
            controller.signal
          );

          const rendered =
            result.regions.length > 0
              ? await renderTranslatedWithColors(
                  target.originalUrl,
                  result.regions,
                  renderOptions
                )
              : null;

          setItems((prev) =>
            prev.map((it) =>
              it.id === target.id
                ? {
                    ...it,
                    status: 'done',
                    analysis: result,
                    regions: result.regions,
                    translatedUrl: rendered?.dataUrl ?? null,
                    sampledColors: rendered?.sampledColors ?? [],
                    error: undefined,
                  }
                : it
            )
          );

          // Brief abortable cooldown between pages in Gemini bulk to avoid RPM 429 bursts
          if (
            !isExternalSection &&
            engineMode === 'gemini' &&
            i < targets.length - 1 &&
            !cancelBulkRef.current &&
            !controller.signal.aborted
          ) {
            setProgressText(
              `Lote ${i + 1}/${targets.length} listo — Pausa breve (3s) para cuidar el límite por minuto...`
            );
            await new Promise<void>((resolve) => {
              const t = window.setTimeout(resolve, 2800);
              controller.signal.addEventListener(
                'abort',
                () => {
                  window.clearTimeout(t);
                  resolve();
                },
                { once: true }
              );
            });
          }
        } catch (err) {
          failedCount++;
          const msg =
            err instanceof Error ? err.message : 'Error al procesar imagen.';
          setItems((prev) =>
            prev.map((it) =>
              it.id === target.id ? { ...it, status: 'error', error: msg } : it
            )
          );
        }
      }

      if (failedCount > 0) {
        setErrorMsg(
          `Lote finalizado con ${failedCount} imagen(es) con error. Selecciona una imagen en rojo para ver el motivo exacto o reintenta las fallidas.`
        );
      }
    } finally {
      setIsBulkRunning(false);
      setIsLoading(false);
      setProgressText('');
      setProgressPct(0);
    }
  };

  const handleCancelAnalysis = () => {
    cancelBulkRef.current = true;
    abortControllerRef.current?.abort();
    setProgressText('Cancelando...');
  };

  /**
   * Manual OpenRouter fallback (auto:free-vision) strictly for pages blocked
   * by Gemini with PROHIBITED_CONTENT, keeping the result inside the current queue.
   */
  const handleTranslateActiveWithOpenRouter = async () => {
    if (!activeItem) return;
    setErrorMsg(null);

    const openRouterKey = externalConfigs.openrouter?.apiKey?.trim() || '';
    if (!openRouterKey) {
      setExternalProvider('openrouter');
      setShowExternalModal(true);
      setErrorMsg(
        'Ingresa tu API Key de OpenRouter para traducir esta imagen bloqueada.'
      );
      return;
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;
    const targetId = activeItem.id;
    setIsLoading(true);
    setProgressPct(15);
    setProgressText(
      `Traduciendo "${activeItem.name}" con OpenRouter (auto Vision gratis)...`
    );

    setItems((prev) =>
      prev.map((it) =>
        it.id === targetId ? { ...it, status: 'analyzing', error: undefined } : it
      )
    );

    try {
      const result = await analyzeAndTranslateWithExternalAI(
        activeItem.originalUrl,
        'openrouter',
        { apiKey: openRouterKey, model: 'auto:free-vision' },
        (status, pct) => {
          setProgressText(status);
          setProgressPct(pct);
        },
        controller.signal
      );

      const rendered =
        result.regions.length > 0
          ? await renderTranslatedWithColors(
              activeItem.originalUrl,
              result.regions,
              renderOptions
            )
          : null;

      setItems((prev) =>
        prev.map((it) =>
          it.id === targetId
            ? {
                ...it,
                status: 'done',
                analysis: result,
                regions: result.regions,
                translatedUrl: rendered?.dataUrl ?? null,
                sampledColors: rendered?.sampledColors ?? [],
                error: undefined,
              }
            : it
        )
      );
      setSelectedRegionId(result.regions[0]?.id ?? null);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Ocurrió un error al traducir con OpenRouter.';
      setErrorMsg(msg);
      setItems((prev) =>
        prev.map((it) =>
          it.id === targetId ? { ...it, status: 'error', error: msg } : it
        )
      );
    } finally {
      setIsLoading(false);
      setProgressText('');
      setProgressPct(0);
    }
  };

  const handleTranslateProhibitedBulkWithOpenRouter = async () => {
    const targets = items.filter(
      (i) => i.status === 'error' && isProhibitedError(i.error)
    );
    if (targets.length === 0) return;
    setErrorMsg(null);

    const openRouterKey = externalConfigs.openrouter?.apiKey?.trim() || '';
    if (!openRouterKey) {
      setExternalProvider('openrouter');
      setShowExternalModal(true);
      setErrorMsg(
        'Ingresa tu API Key de OpenRouter para traducir las imágenes bloqueadas.'
      );
      return;
    }

    cancelBulkRef.current = false;
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setIsBulkRunning(true);
    setIsLoading(true);

    let failedCount = 0;

    try {
      for (let i = 0; i < targets.length; i++) {
        if (cancelBulkRef.current || controller.signal.aborted) break;

        const target = targets[i];
        const basePct = (i / targets.length) * 100;
        const slicePct = 100 / targets.length;

        setActiveId(target.id);
        setProgressPct(Math.round(basePct + slicePct * 0.1));
        setProgressText(
          `OpenRouter ${i + 1}/${targets.length} — Analizando "${target.name}"...`
        );

        setItems((prev) =>
          prev.map((it) =>
            it.id === target.id
              ? { ...it, status: 'analyzing', error: undefined }
              : it
          )
        );

        try {
          const result = await analyzeAndTranslateWithExternalAI(
            target.originalUrl,
            'openrouter',
            { apiKey: openRouterKey, model: 'auto:free-vision' },
            (stepStatus, stepPct) => {
              setProgressText(
                `OpenRouter ${i + 1}/${targets.length} (${target.name}) — ${stepStatus}`
              );
              setProgressPct(Math.round(basePct + (stepPct / 100) * slicePct));
            },
            controller.signal
          );

          const rendered =
            result.regions.length > 0
              ? await renderTranslatedWithColors(
                  target.originalUrl,
                  result.regions,
                  renderOptions
                )
              : null;

          setItems((prev) =>
            prev.map((it) =>
              it.id === target.id
                ? {
                    ...it,
                    status: 'done',
                    analysis: result,
                    regions: result.regions,
                    translatedUrl: rendered?.dataUrl ?? null,
                    sampledColors: rendered?.sampledColors ?? [],
                    error: undefined,
                  }
                : it
            )
          );
        } catch (err) {
          failedCount++;
          const msg =
            err instanceof Error ? err.message : 'Error al procesar con OpenRouter.';
          setItems((prev) =>
            prev.map((it) =>
              it.id === target.id ? { ...it, status: 'error', error: msg } : it
            )
          );
        }
      }

      if (failedCount > 0) {
        setErrorMsg(
          `OpenRouter finalizó con ${failedCount} imagen(es) con error.`
        );
      }
    } finally {
      setIsBulkRunning(false);
      setIsLoading(false);
      setProgressText('');
      setProgressPct(0);
    }
  };

  const handleSaveApiKey = (val: string) => {
    setApiKey(val);
    localStorage.setItem(STORAGE_KEY_API, val.trim());
  };

  const updateActiveRegions = (updater: (prev: TextRegion[]) => TextRegion[]) => {
    if (!activeId) return;
    setItems((prev) =>
      prev.map((it) =>
        it.id === activeId ? { ...it, regions: updater(it.regions) } : it
      )
    );
  };

  const updateRegion = (id: string, patch: Partial<TextRegion>) => {
    updateActiveRegions((prev) =>
      prev.map((r) => (r.id === id ? { ...r, ...patch } : r))
    );
  };

  const deleteRegion = (id: string) => {
    updateActiveRegions((prev) => prev.filter((r) => r.id !== id));
    if (selectedRegionId === id) setSelectedRegionId(null);
  };

  const addManualRegion = () => {
    const newRegion: TextRegion = {
      id: `manual-${Date.now()}`,
      box: { ymin: 380, xmin: 320, ymax: 540, xmax: 680 },
      originalText: '(Texto manual)',
      translatedText: 'New translated text',
      isSpeechBubble: true,
      fontScale: 1,
    };
    updateActiveRegions((prev) => [...prev, newRegion]);
    setSelectedRegionId(newRegion.id);
    setViewMode('edit');
  };

  const handleRemoveItem = (id: string) => {
    setItems((prev) => {
      const next = prev.filter((i) => i.id !== id);
      if (activeId === id) {
        setActiveId(next[0]?.id ?? null);
        setSelectedRegionId(null);
      }
      return next;
    });
  };

  const handleClearAll = () => {
    setItems([]);
    setActiveId(null);
    setSelectedRegionId(null);
    setPaintBrushColor(null);
    setErrorMsg(null);
    if (isExternalSection) {
      externalSessionIdRef.current = `session-external-${Date.now()}`;
    } else {
      geminiSessionIdRef.current = `session-gemini-${Date.now()}`;
    }
  };

  const handleActivatePaintBrush = (color: string) => {
    if (paintBrushColor === color) {
      setPaintBrushColor(null);
      setPaintInteraction('paint');
      return;
    }
    setPaintBrushColor(color);
    setPaintInteraction('paint');
    setViewMode('edit');
  };

  const handlePaintRegion = (regionId: string) => {
    if (paintBrushColor === null) return;
    if (paintBrushColor === '__AUTO__') {
      updateRegion(regionId, { bgColor: undefined, textColor: undefined });
    } else {
      updateRegion(regionId, { bgColor: paintBrushColor, textColor: undefined });
    }
  };

  const handleLoadHistorySession = (session: HistorySession) => {
    if (session.section === 'external') {
      externalSessionIdRef.current = session.id;
      setExternalItems(session.items);
      setExternalActiveId(session.items[0]?.id ?? null);
      setSection('external');
      setLastStudioSection('external');
    } else {
      geminiSessionIdRef.current = session.id;
      setGeminiItems(session.items);
      setGeminiActiveId(session.items[0]?.id ?? null);
      setSection('gemini');
      setLastStudioSection('gemini');
    }
    setSelectedRegionId(null);
    setPaintBrushColor(null);
    setErrorMsg(null);
    setShowHistoryModal(false);
  };

  const handleDeleteHistorySession = async (id: string) => {
    const updated = await deleteHistorySession(id);
    setHistorySessions(updated);
  };

  const handleDownloadTranslated = async () => {
    if (!activeItem || !activeImageEl) return;
    const cleanCanvas = document.createElement('canvas');
    renderTranslatedImage(
      cleanCanvas,
      activeImageEl,
      activeItem.regions,
      renderOptions,
      null
    );
    await saveDataUrlFile(
      cleanCanvas.toDataURL('image/png'),
      `${sanitizeFilename(activeItem.name)}_en.png`
    );
  };

  const handleDownloadComparison = async () => {
    if (!activeItem || !activeImageEl) return;
    const cleanCanvas = document.createElement('canvas');
    renderTranslatedImage(
      cleanCanvas,
      activeImageEl,
      activeItem.regions,
      renderOptions,
      null
    );
    const compUrl = buildComparisonDataUrl(activeImageEl, cleanCanvas);
    await saveDataUrlFile(
      compUrl,
      `${sanitizeFilename(activeItem.name)}_before_after.png`
    );
  };

  const handleCopyAll = async () => {
    const text = regions
      .filter((r) => !r.hidden)
      .map(
        (r, i) =>
          `#${i + 1}\nOriginal: ${r.originalText}\nEnglish: ${r.translatedText}`
      )
      .join('\n\n');
    await navigator.clipboard.writeText(text);
    setCopiedAll(true);
    setTimeout(() => setCopiedAll(false), 1800);
  };

  return (
    <div className="app-shell">
      {/* Top Navbar */}
      <header className="topbar">
        <div className="brand">
          <div className="brand-icon">
            <Languages size={20} />
          </div>
          <div>
            <h1>LingoLens</h1>
            <span className="brand-sub">
              Traductor de manga/manhwa en globos originales + modo Bulk
            </span>
          </div>
        </div>

        {/* Main Section Navigation (always accessible) */}
        <nav className="main-nav-pill" aria-label="Secciones principales">
          <button
            type="button"
            className={section === 'gemini' ? 'active' : ''}
            onClick={() => {
              setSection('gemini');
              setLastStudioSection('gemini');
              setSelectedRegionId(null);
              setErrorMsg(null);
            }}
            disabled={isBulkRunning}
          >
            <Sparkles size={14} />
            Gemini
          </button>
          <button
            type="button"
            className={section === 'external' ? 'active' : ''}
            onClick={() => {
              setSection('external');
              setLastStudioSection('external');
              setSelectedRegionId(null);
              setErrorMsg(null);
            }}
            disabled={isBulkRunning}
          >
            <Globe size={14} />
            IAs Externas
          </button>
          <button
            type="button"
            className={section === 'rename' ? 'active' : ''}
            onClick={() => {
              setBulkInitialSource(undefined);
              setSection('rename');
            }}
            disabled={isBulkRunning}
          >
            <FolderArchive size={14} />
            Renombrar en lote
          </button>
        </nav>

        <div className="topbar-actions">
          {isExternalSection ? (
            <>
              <select
                className="lang-select"
                value={externalProvider}
                onChange={(e) =>
                  setExternalProvider(e.target.value as ExternalProviderId)
                }
                disabled={isLoading}
                aria-label="Proveedor de IA Externa"
              >
                {EXTERNAL_PROVIDERS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>

              <button
                type="button"
                className={`btn-ghost ${
                  !activeExternalMeta.requiresKey || activeExternalConfig.apiKey.trim()
                    ? 'key-ok'
                    : 'key-missing'
                }`}
                onClick={() => setShowExternalModal(true)}
              >
                <Settings2 size={15} />
                {!activeExternalMeta.requiresKey
                  ? `Configurar ${activeExternalMeta.shortName}`
                  : activeExternalConfig.apiKey.trim()
                    ? `${activeExternalMeta.shortName} listo`
                    : `Configurar API Key`}
              </button>
            </>
          ) : (
            <>
              {/* Engine Toggle (Gemini / Local) */}
              <div className="engine-pill">
                <button
                  type="button"
                  className={engineMode === 'gemini' ? 'active' : ''}
                  onClick={() => setEngineMode('gemini')}
                  disabled={isLoading}
                  title="Mayor precisión para manga, texto vertical y autodetección de idioma"
                >
                  <Sparkles size={14} />
                  IA Vision (Gemini)
                </button>
                <button
                  type="button"
                  className={engineMode === 'local' ? 'active' : ''}
                  onClick={() => setEngineMode('local')}
                  disabled={isLoading}
                  title="OCR local en el navegador sin API key"
                >
                  <Cpu size={14} />
                  Local (Sin Key)
                </button>
              </div>

              {engineMode === 'gemini' ? (
                <button
                  type="button"
                  className={`btn-ghost ${apiKey.trim() ? 'key-ok' : 'key-missing'}`}
                  onClick={() => setShowKeyModal(true)}
                >
                  <KeyRound size={15} />
                  {apiKey.trim() ? 'API Key lista' : 'Configurar API Key'}
                </button>
              ) : (
                <select
                  className="lang-select"
                  value={localLang}
                  onChange={(e) => setLocalLang(e.target.value)}
                  disabled={isLoading}
                  aria-label="Idioma origen para OCR local"
                >
                  {LOCAL_LANGUAGE_OPTIONS.map((opt) => (
                    <option key={opt.code} value={opt.code}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              )}
            </>
          )}

          <button
            type="button"
            className="btn-ghost"
            onClick={() => setShowHistoryModal(true)}
            disabled={isBulkRunning}
            title="Historial local de tus últimas 5 sesiones de traducción"
          >
            <History size={15} />
            Historial ({historySessions.length})
          </button>

          <button
            type="button"
            className="btn-ghost"
            onClick={handleLoadDemo}
            disabled={isLoading || showBulkExport}
          >
            <ImageIcon size={15} />
            Probar ejemplo
          </button>
        </div>
      </header>

      {/* Main Studio Layout or Dedicated Bulk Export & Rename Section */}
      {showBulkExport ? (
        <BulkExportModal
          items={lastStudioSection === 'external' ? externalItems : geminiItems}
          renderOptions={renderOptions}
          initialSource={bulkInitialSource}
          onClose={() => setSection(lastStudioSection)}
        />
      ) : (
      <main className="studio">
        {/* Left: Canvas / Viewer Workspace */}
        <section className="workspace">
          {/* Viewer Toolbar */}
          <div className="workspace-bar">
            <div className="workspace-left-tools">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => fileInputRef.current?.click()}
                disabled={isBulkRunning}
              >
                <Upload size={15} />
                {items.length > 0 ? 'Subir más imágenes' : 'Subir imágenes'}
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                hidden
                onChange={(e) => {
                  if (e.target.files && e.target.files.length > 0) {
                    handleFilesSelected(e.target.files);
                  }
                  e.target.value = '';
                }}
              />

              {activeItem && (
                <>
                  <button
                    type="button"
                    className={items.length > 1 ? 'btn-secondary' : 'btn-primary'}
                    onClick={handleAnalyzeActive}
                    disabled={isLoading}
                  >
                    <Wand2 size={15} />
                    {isLoading && !isBulkRunning
                      ? 'Analizando...'
                      : isExternalSection
                        ? items.length > 1
                          ? `Traducir con ${activeExternalMeta.shortName}`
                          : 'Analizar y traducir'
                        : engineMode === 'gemini'
                          ? 'Traducir con Gemini'
                          : 'Traducir (Local)'}
                  </button>

                  {!isExternalSection && (
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={handleTranslateActiveWithOpenRouter}
                      disabled={isLoading}
                      title="Traducir esta página con OpenRouter (selección automática de modelo Vision gratis)"
                    >
                      <Globe size={15} />
                      Traducir con OpenRouter
                    </button>
                  )}
                </>
              )}

              {items.length > 1 && !isBulkRunning && (
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => handleAnalyzeBulk(false)}
                  disabled={isLoading}
                >
                  <Layers size={15} />
                  {pendingItemsCount > 0
                    ? `Traducir lote (${pendingItemsCount})`
                    : `Retraducir lote (${items.length})`}
                </button>
              )}

              {isLoading && (
                <button
                  type="button"
                  className="btn-danger"
                  onClick={handleCancelAnalysis}
                >
                  <Square size={13} />
                  {isBulkRunning ? 'Detener lote' : 'Cancelar'}
                </button>
              )}
            </div>

            {translatedUrl && (
              <div className="view-switcher">
                <button
                  type="button"
                  className={viewMode === 'slider' ? 'active' : ''}
                  onClick={() => {
                    setViewMode('slider');
                    setPaintBrushColor(null);
                  }}
                >
                  <SlidersHorizontal size={14} />
                  Slider
                </button>
                <button
                  type="button"
                  className={viewMode === 'side-by-side' ? 'active' : ''}
                  onClick={() => {
                    setViewMode('side-by-side');
                    setPaintBrushColor(null);
                  }}
                >
                  <Columns2 size={14} />
                  Lado a lado
                </button>
                <button
                  type="button"
                  className={viewMode === 'edit' ? 'active' : ''}
                  onClick={() => setViewMode('edit')}
                >
                  <MousePointerClick size={14} />
                  Editar globos
                </button>
              </div>
            )}
          </div>

          {/* Bulk Queue Strip */}
          <BatchQueueBar
            items={items}
            activeId={activeId}
            isBulkRunning={isBulkRunning}
            onSelect={(id) => {
              setActiveId(id);
              setSelectedRegionId(null);
            }}
            onRemove={handleRemoveItem}
            onClearAll={handleClearAll}
            onAddMore={() => fileInputRef.current?.click()}
          />

          {activeItem?.status === 'error' && activeItem.error && (
            <div className="alert-error">
              <AlertCircle size={16} />
              <span>
                <strong>Error en &ldquo;{activeItem.name}&rdquo;:</strong> {activeItem.error}
              </span>
              {!isLoading && (
                <div className="alert-actions">
                  {!isExternalSection && isProhibitedError(activeItem.error) && (
                    <button
                      type="button"
                      className="alert-openrouter-btn"
                      onClick={handleTranslateActiveWithOpenRouter}
                      title="Traducir manualmente esta página con OpenRouter (selección automática de modelo Vision gratis)"
                    >
                      <Globe size={13} />
                      Traducir con OpenRouter
                    </button>
                  )}
                  <button
                    type="button"
                    className="alert-retry-btn"
                    onClick={handleAnalyzeActive}
                  >
                    <RotateCcw size={13} />
                    Reintentar esta imagen
                  </button>
                </div>
              )}
            </div>
          )}

          {errorMsg && errorMsg !== activeItem?.error && (
            <div className="alert-error">
              <AlertCircle size={16} />
              <span>{errorMsg}</span>
              {!isLoading && (
                <div className="alert-actions">
                  {!isExternalSection && prohibitedItemsCount > 0 && (
                    <button
                      type="button"
                      className="alert-openrouter-btn"
                      onClick={handleTranslateProhibitedBulkWithOpenRouter}
                      title="Traducir manualmente con OpenRouter (auto Vision gratis) solo las páginas con PROHIBITED_CONTENT"
                    >
                      <Globe size={13} />
                      Traducir bloqueadas con OpenRouter ({prohibitedItemsCount})
                    </button>
                  )}
                  {errorItemsCount > 0 && (
                    <button
                      type="button"
                      className="alert-retry-btn"
                      onClick={() => handleAnalyzeBulk(true)}
                    >
                      <RotateCcw size={13} />
                      Reintentar con error ({errorItemsCount})
                    </button>
                  )}
                </div>
              )}
              <button
                type="button"
                className="alert-close-btn"
                onClick={() => setErrorMsg(null)}
                title="Cerrar aviso"
              >
                <X size={14} />
              </button>
            </div>
          )}

          {isLoading && (
            <div className="progress-banner">
              <div className="progress-info">
                <span className="spinner" />
                <span>{progressText}</span>
              </div>
              <div className="progress-track">
                <div
                  className="progress-fill"
                  style={{ width: `${Math.max(8, progressPct)}%` }}
                />
              </div>
            </div>
          )}

          {/* Quick Paint-Style Color Brush Bar */}
          {translatedUrl && regions.length > 0 && (
            <div className={`paint-bar ${paintBrushColor !== null ? 'active' : ''}`}>
              <div className="paint-bar-label">
                <Paintbrush size={14} />
                <span>
                  {paintBrushColor !== null ? 'Pincel activo:' : 'Pincel rápido:'}
                </span>
              </div>

              <div className="paint-bar-swatches">
                <button
                  type="button"
                  className={`color-swatch auto-swatch ${
                    paintBrushColor === '__AUTO__' ? 'active' : ''
                  }`}
                  onClick={() => handleActivatePaintBrush('__AUTO__')}
                  title="Pincel Automático — clic en cualquier globo para restaurar su color original"
                >
                  A
                </button>

                {allAnalysisColors.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    className={`color-swatch ${
                      paintBrushColor === hex ? 'active' : ''
                    } ${isDeletingColors ? 'delete-mode' : ''}`}
                    style={{ backgroundColor: hex }}
                    onClick={() => {
                      if (isDeletingColors) {
                        setHiddenColors((prev) =>
                          prev.includes(hex) ? prev : [...prev, hex]
                        );
                        if (paintBrushColor === hex) setPaintBrushColor(null);
                        return;
                      }
                      handleActivatePaintBrush(hex);
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setColorMenu({
                        hex,
                        x: Math.min(e.clientX, window.innerWidth - 190),
                        y: Math.min(e.clientY, window.innerHeight - 60),
                      });
                    }}
                    title={
                      isDeletingColors
                        ? `Toca para eliminar ${hex} del listado`
                        : `Pincel ${hex} — Clic para activar | Clic derecho para eliminar`
                    }
                  />
                ))}

                <label
                  className="color-picker-swatch"
                  title="Elegir color personalizado para el pincel"
                >
                  <input
                    type="color"
                    value={
                      paintBrushColor && paintBrushColor !== '__AUTO__'
                        ? paintBrushColor
                        : '#ffffff'
                    }
                    onChange={(e) => {
                      setPaintBrushColor(e.target.value);
                      setViewMode('edit');
                    }}
                  />
                  <span>+</span>
                </label>
              </div>

              <div className="paint-bar-right">
                {allAnalysisColors.length > 0 && (
                  <button
                    type="button"
                    className={`color-restore-btn ${isDeletingColors ? 'danger-active' : ''}`}
                    onClick={() => setIsDeletingColors((v) => !v)}
                    title="Activar modo táctil para borrar colores del listado con 1 toque"
                  >
                    <Trash2 size={12} />
                    {isDeletingColors ? 'Listo' : 'Borrar'}
                  </button>
                )}
                {hiddenColors.length > 0 && (
                  <button
                    type="button"
                    className="color-restore-btn"
                    onClick={() => setHiddenColors([])}
                    title="Restaurar colores ocultos"
                  >
                    Restaurar ({hiddenColors.length})
                  </button>
                )}
                {paintBrushColor !== null ? (
                  <>
                    <div className="paint-mode-toggle" role="group" aria-label="Acción en modo pincel">
                      <button
                        type="button"
                        className={paintInteraction === 'paint' ? 'active' : ''}
                        onClick={() => setPaintInteraction('paint')}
                      >
                        Pintar
                      </button>
                      <button
                        type="button"
                        className={paintInteraction === 'move' ? 'active' : ''}
                        onClick={() => setPaintInteraction('move')}
                      >
                        Mover / Agrandar
                      </button>
                    </div>
                    <button
                      type="button"
                      className="paint-exit-btn"
                      onClick={() => {
                        setPaintBrushColor(null);
                        setPaintInteraction('paint');
                      }}
                    >
                      <X size={12} />
                      Salir
                    </button>
                  </>
                ) : (
                  <span className="paint-bar-hint">
                    Elige un color y toca cualquier globo
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Dropzone or Viewer */}
          <div
            className={`stage-area ${isDragOver ? 'drag-over' : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragOver(true);
            }}
            onDragLeave={() => setIsDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragOver(false);
              if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                handleFilesSelected(e.dataTransfer.files);
              }
            }}
          >
            {!imageUrl ? (
              <div className="empty-dropzone">
                <div className="dropzone-icon">
                  <Upload size={32} />
                </div>
                <h2>Arrastra una o varias páginas de manga/manhwa aquí</h2>
                <p>
                  Detectamos cada globo de texto original, borramos únicamente el texto interior sin
                  crear globos nuevos y colocamos la traducción al inglés en su lugar. Soporta
                  procesamiento en lote (bulk).
                </p>
                <div className="dropzone-actions">
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Upload size={16} />
                    Seleccionar imágenes (1 o varias)
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={handleLoadDemo}
                  >
                    <Sparkles size={16} />
                    Cargar manga de ejemplo
                  </button>
                </div>
                <span className="dropzone-tip">
                  También puedes pegar capturas con <kbd>Ctrl</kbd> + <kbd>V</kbd>
                </span>
              </div>
            ) : (
              <CompareViewer
                originalUrl={imageUrl}
                translatedUrl={translatedUrl}
                viewMode={viewMode}
                regions={regions}
                selectedRegionId={selectedRegionId}
                onSelectRegion={setSelectedRegionId}
                onUpdateRegionBox={(id, box) => updateRegion(id, { box })}
                paintBrushColor={paintBrushColor}
                paintInteraction={paintInteraction}
                onPaintRegion={handlePaintRegion}
              />
            )}
          </div>

          {/* Bottom Export Bar */}
          {(translatedUrl || doneItemsCount > 0) && (
            <div className="export-bar">
              <span className="export-meta">
                {translatedUrl
                  ? `${regions.filter((r) => !r.hidden).length} globos traducidos en esta página`
                  : `${doneItemsCount} página(s) lista(s) para exportar`}
              </span>
              <div className="export-buttons">
                {doneItemsCount > 0 && (
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => {
                      setLastStudioSection(isExternalSection ? 'external' : 'gemini');
                      setBulkInitialSource('translator');
                      setSection('rename');
                    }}
                    disabled={isBulkRunning}
                  >
                    <FolderArchive size={15} />
                    Descargar en lote ({doneItemsCount})
                  </button>
                )}
                {translatedUrl && (
                  <>
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={handleDownloadComparison}
                    >
                      <Columns2 size={15} />
                      Before / After
                    </button>
                    <button
                      type="button"
                      className="btn-primary"
                      onClick={handleDownloadTranslated}
                    >
                      <Download size={15} />
                      Descargar PNG
                    </button>
                  </>
                )}
              </div>
            </div>
          )}
        </section>

        {/* Right: Analysis, Typography & Bubble Editor Sidebar */}
        <aside className="sidebar">
          {/* Detected Language Card */}
          <div className="panel-card">
            <div className="panel-title">Análisis de Idioma</div>
            {analysis ? (
              <div className="lang-summary">
                <div className="lang-flow">
                  <div className="lang-chip detected">
                    <span className="lang-code">{analysis.languageCode.toUpperCase()}</span>
                    <span>{analysis.detectedLanguage}</span>
                  </div>
                  <span className="lang-arrow">→</span>
                  <div className="lang-chip target">
                    <span className="lang-code">EN</span>
                    <span>English</span>
                  </div>
                </div>
                <div className="lang-meta-row">
                  <span>
                    Motor:{' '}
                    {analysis.engineUsed === 'gemini'
                      ? 'Gemini Vision'
                      : analysis.engineUsed === 'external'
                        ? 'IA Externa Vision'
                        : 'Tesseract Local'}
                  </span>
                  <span>Confianza: {analysis.confidence}</span>
                </div>
              </div>
            ) : (
              <p className="panel-empty">
                Sube una o varias imágenes y presiona <strong>Analizar y traducir</strong> (o{' '}
                <strong>Traducir lote</strong>) para reemplazar el texto dentro de cada globo.
              </p>
            )}
          </div>

          {/* Style Controls */}
          <div className="panel-card">
            <div className="panel-title">Estilo del Texto Traducido</div>
            <div className="style-grid">
              <label className="field">
                <span>Tipografía</span>
                <select
                  value={renderOptions.fontPreset}
                  onChange={(e) =>
                    setRenderOptions((o) => ({
                      ...o,
                      fontPreset: e.target.value as FontPreset,
                    }))
                  }
                >
                  <option value="manga">Manga (Comic Neue)</option>
                  <option value="comic">Cómic Impacto (Bangers)</option>
                  <option value="clean">Moderna Limpia (Inter)</option>
                </select>
              </label>

              <label className="field">
                <span>Forma de borrado</span>
                <select
                  value={renderOptions.maskShape}
                  onChange={(e) =>
                    setRenderOptions((o) => ({
                      ...o,
                      maskShape: e.target.value as MaskShape,
                    }))
                  }
                >
                  <option value="auto">Automático (Ajustado)</option>
                  <option value="rounded">Rectángulo suave</option>
                  <option value="ellipse">Óvalo interior</option>
                </select>
              </label>

              <label className="field full">
                <span>
                  Tamaño global ({Math.round(renderOptions.globalFontScale * 100)}%)
                </span>
                <input
                  type="range"
                  min={0.6}
                  max={1.5}
                  step={0.05}
                  value={renderOptions.globalFontScale}
                  onChange={(e) =>
                    setRenderOptions((o) => ({
                      ...o,
                      globalFontScale: parseFloat(e.target.value),
                    }))
                  }
                />
              </label>

              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={renderOptions.uppercase}
                  onChange={(e) =>
                    setRenderOptions((o) => ({ ...o, uppercase: e.target.checked }))
                  }
                />
                <span>MAYÚSCULAS (estilo manga)</span>
              </label>

              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={renderOptions.showStroke}
                  onChange={(e) =>
                    setRenderOptions((o) => ({ ...o, showStroke: e.target.checked }))
                  }
                />
                <span>Contorno de contraste</span>
              </label>
            </div>
          </div>

          {/* Detected Regions List */}
          <div className="panel-card regions-card">
            <div className="panel-header-row">
              <div className="panel-title">
                Globos detectados ({regions.length})
              </div>
              <div className="panel-mini-actions">
                {imageUrl && (
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={addManualRegion}
                    title="Agregar globo manual"
                  >
                    <Plus size={14} />
                  </button>
                )}
                {regions.length > 0 && (
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={handleCopyAll}
                    title="Copiar todas las traducciones"
                  >
                    {copiedAll ? <Check size={14} /> : <Copy size={14} />}
                  </button>
                )}
              </div>
            </div>

            {regions.length === 0 ? (
              <p className="panel-empty">
                Aquí aparecerá cada globo de diálogo original junto con su traducción editable al
                inglés.
              </p>
            ) : (
              <div className="regions-list">
                {regions.map((region, idx) => {
                  const isSelected = region.id === selectedRegionId;
                  return (
                    <div
                      key={region.id}
                      className={`region-item ${isSelected ? 'selected' : ''} ${
                        region.hidden ? 'hidden-region' : ''
                      }`}
                      onClick={() => setSelectedRegionId(region.id)}
                    >
                      <div className="region-item-head">
                        <span className="region-num">
                          #{idx + 1}
                          {region.bgColor && (
                            <span
                              className="region-color-dot"
                              style={{ backgroundColor: region.bgColor }}
                              title={`Color manual: ${region.bgColor}`}
                            />
                          )}
                        </span>
                        <div className="region-item-actions">
                          <button
                            type="button"
                            className="icon-btn"
                            title={region.hidden ? 'Mostrar' : 'Ocultar'}
                            onClick={(e) => {
                              e.stopPropagation();
                              updateRegion(region.id, { hidden: !region.hidden });
                            }}
                          >
                            {region.hidden ? <EyeOff size={13} /> : <Eye size={13} />}
                          </button>
                          <button
                            type="button"
                            className="icon-btn danger"
                            title="Eliminar bloque"
                            onClick={(e) => {
                              e.stopPropagation();
                              deleteRegion(region.id);
                            }}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>

                      <div className="region-original" title="Texto original detectado">
                        {region.originalText}
                      </div>

                      <textarea
                        className="region-input"
                        rows={2}
                        value={region.translatedText}
                        onChange={(e) =>
                          updateRegion(region.id, { translatedText: e.target.value })
                        }
                        placeholder="Traducción en inglés..."
                      />

                      {isSelected && (
                        <div className="region-fine-controls">
                          <label>
                            <span>Escala: {Math.round((region.fontScale ?? 1) * 100)}%</span>
                            <input
                              type="range"
                              min={0.5}
                              max={1.8}
                              step={0.05}
                              value={region.fontScale ?? 1}
                              onChange={(e) =>
                                updateRegion(region.id, {
                                  fontScale: parseFloat(e.target.value),
                                })
                              }
                            />
                          </label>
                          <div className="nudge-grid">
                            <span>Posición (Y / X)</span>
                            <div className="nudge-inputs">
                              <input
                                type="number"
                                min={0}
                                max={990}
                                value={region.box.ymin}
                                onChange={(e) => {
                                  const v = Number(e.target.value);
                                  const h = region.box.ymax - region.box.ymin;
                                  updateRegion(region.id, {
                                    box: {
                                      ...region.box,
                                      ymin: v,
                                      ymax: Math.min(1000, v + h),
                                    },
                                  });
                                }}
                                title="Arriba (Y)"
                              />
                              <input
                                type="number"
                                min={0}
                                max={990}
                                value={region.box.xmin}
                                onChange={(e) => {
                                  const v = Number(e.target.value);
                                  const w = region.box.xmax - region.box.xmin;
                                  updateRegion(region.id, {
                                    box: {
                                      ...region.box,
                                      xmin: v,
                                      xmax: Math.min(1000, v + w),
                                    },
                                  });
                                }}
                                title="Izquierda (X)"
                              />
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </aside>
      </main>
      )}

      {/* Color Swatch Right-Click Context Menu */}
      {colorMenu && (
        <div
          className="color-context-menu"
          style={{ top: colorMenu.y, left: colorMenu.x }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            className="color-context-item danger"
            onClick={() => {
              setHiddenColors((prev) =>
                prev.includes(colorMenu.hex) ? prev : [...prev, colorMenu.hex]
              );
              setColorMenu(null);
            }}
          >
            <span
              className="region-color-dot"
              style={{ backgroundColor: colorMenu.hex }}
            />
            <Trash2 size={13} />
            Eliminar {colorMenu.hex}
          </button>
        </div>
      )}

      {/* Local History Modal (Last 5 Sessions in IndexedDB) */}
      {showHistoryModal && (
        <div className="modal-backdrop" onClick={() => setShowHistoryModal(false)}>
          <div
            className="modal-box history-modal-box"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <h3>Historial local (últimas 5 sesiones)</h3>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setShowHistoryModal(false)}
              >
                <X size={16} />
              </button>
            </div>

            <p className="modal-desc">
              Se guarda automáticamente en tu navegador (<code>IndexedDB</code>) cada vez que
              terminas o editas una traducción. Puedes cerrar o recargar la página sin perder tus
              últimas 5 sesiones.
            </p>

            {historySessions.length === 0 ? (
              <div className="history-empty">
                Todavía no hay sesiones guardadas. En cuanto traduzcas al menos una imagen,
                aparecerá aquí automáticamente.
              </div>
            ) : (
              <div className="history-list">
                {historySessions.map((s) => (
                  <div key={s.id} className="history-item">
                    <img
                      src={s.thumbnailUrl}
                      alt={s.title}
                      className="history-thumb"
                    />
                    <div className="history-info">
                      <div className="history-title-row">
                        <span className="history-title" title={s.title}>
                          {s.title}
                        </span>
                        <span className={`history-badge ${s.section}`}>
                          {s.section === 'external' ? 'IAs Externas' : 'Gemini'}
                        </span>
                      </div>
                      <div className="history-meta">
                        <span>
                          {s.translatedCount}/{s.pageCount} páginas traducidas
                        </span>
                        <span>•</span>
                        <span>
                          {new Date(s.updatedAt).toLocaleString('es-AR', {
                            day: '2-digit',
                            month: '2-digit',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                    </div>
                    <div className="history-actions">
                      <button
                        type="button"
                        className="btn-primary btn-sm"
                        onClick={() => handleLoadHistorySession(s)}
                      >
                        Cargar
                      </button>
                      <button
                        type="button"
                        className="icon-btn danger"
                        onClick={() => handleDeleteHistorySession(s.id)}
                        title="Eliminar del historial"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* External Vision AI Configuration Modal */}
      {showExternalModal && (
        <div className="modal-backdrop" onClick={() => setShowExternalModal(false)}>
          <div className="modal-box" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Configurar IA Externa ({activeExternalMeta.shortName})</h3>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setShowExternalModal(false)}
              >
                <X size={16} />
              </button>
            </div>

            <label className="field">
              <span>Proveedor</span>
              <select
                value={externalProvider}
                onChange={(e) =>
                  setExternalProvider(e.target.value as ExternalProviderId)
                }
              >
                {EXTERNAL_PROVIDERS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>

            <div className={`provider-rating-card tier-${activeExternalMeta.ratingTier}`}>
              <div className="provider-rating-title">
                {activeExternalMeta.recommendationLevel}
              </div>
              <div className="provider-rating-metrics">
                <span>
                  <strong>Traducción:</strong> {activeExternalMeta.translationRating}
                </span>
                <span>
                  <strong>Globos:</strong> {activeExternalMeta.bubblePlacementRating}
                </span>
              </div>
            </div>

            <p className="modal-desc">{activeExternalMeta.description}</p>

            {activeExternalMeta.requiresKey && (
              <label className="field">
                <span>API Key de {activeExternalMeta.shortName}</span>
                <input
                  type="password"
                  className="modal-input"
                  placeholder={activeExternalMeta.keyPlaceholder}
                  value={activeExternalConfig.apiKey}
                  onChange={(e) =>
                    updateExternalConfig(externalProvider, { apiKey: e.target.value })
                  }
                />
              </label>
            )}

            {externalProvider === 'ollama' && (
              <label className="field">
                <span>Endpoint local (Ollama / LM Studio)</span>
                <input
                  type="text"
                  className="modal-input"
                  placeholder="http://localhost:11434/v1/chat/completions"
                  value={
                    activeExternalConfig.customEndpoint || activeExternalMeta.endpoint
                  }
                  onChange={(e) =>
                    updateExternalConfig(externalProvider, {
                      customEndpoint: e.target.value,
                    })
                  }
                />
              </label>
            )}

            <label className="field">
              <span>Modelos Vision recomendados</span>
              <select
                value={
                  activeExternalMeta.suggestedModels.some(
                    (m) => m.id === activeExternalConfig.model
                  )
                    ? activeExternalConfig.model
                    : '__custom__'
                }
                onChange={(e) => {
                  if (e.target.value !== '__custom__') {
                    updateExternalConfig(externalProvider, { model: e.target.value });
                  }
                }}
              >
                {activeExternalMeta.suggestedModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
                <option value="__custom__">Otro modelo (escribir abajo)...</option>
              </select>
            </label>

            <label className="field">
              <span>ID exacto del modelo</span>
              <input
                type="text"
                className="modal-input"
                placeholder={activeExternalMeta.defaultModel}
                value={activeExternalConfig.model}
                onChange={(e) =>
                  updateExternalConfig(externalProvider, { model: e.target.value })
                }
              />
            </label>

            <div className="modal-footer">
              <a
                href={activeExternalMeta.docsUrl}
                target="_blank"
                rel="noreferrer"
                className="modal-link"
              >
                {activeExternalMeta.docsLabel}
              </a>
              <div className="modal-btns">
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => setShowExternalModal(false)}
                >
                  Guardar y cerrar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Gemini API Key Modal */}
      {showKeyModal && (
        <div className="modal-backdrop" onClick={() => setShowKeyModal(false)}>
          <div className="modal-box" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Configurar API Key de Gemini</h3>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setShowKeyModal(false)}
              >
                <X size={16} />
              </button>
            </div>
            <p className="modal-desc">
              El modo <strong>IA Vision (Gemini 3.8 Flash)</strong> detecta automáticamente
              cualquier idioma (incluso japonés vertical en manga), ubica cada globo con precisión y
              lo traduce a inglés natural. Tu clave se guarda únicamente en tu navegador (
              <code>localStorage</code>).
            </p>
            <input
              type="password"
              className="modal-input"
              placeholder="AIzaSy..."
              value={apiKey}
              onChange={(e) => handleSaveApiKey(e.target.value)}
            />
            <div className="modal-footer">
              <a
                href="https://aistudio.google.com/apikey"
                target="_blank"
                rel="noreferrer"
                className="modal-link"
              >
                Obtener API Key gratis en Google AI Studio ↗
              </a>
              <div className="modal-btns">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => {
                    setEngineMode('local');
                    setShowKeyModal(false);
                  }}
                >
                  Usar modo Local gratis
                </button>
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => setShowKeyModal(false)}
                >
                  Guardar y cerrar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
