import Tesseract, { Worker } from 'tesseract.js';
import { AnalysisResult, TextRegion } from '../types';

export interface LocalLanguageOption {
  code: string;
  tessLang: string;
  label: string;
  iso: string;
  gtLang: string;
  isVertical?: boolean;
}

export const LOCAL_LANGUAGE_OPTIONS: LocalLanguageOption[] = [
  {
    code: 'chi_sim',
    tessLang: 'chi_sim',
    label: 'Chino Simplificado (Manhua)',
    iso: 'zh',
    gtLang: 'zh-CN',
  },
  {
    code: 'chi_sim_vert',
    tessLang: 'chi_sim_vert',
    label: 'Chino Simplificado (Vertical)',
    iso: 'zh',
    gtLang: 'zh-CN',
    isVertical: true,
  },
  {
    code: 'jpn_vert',
    tessLang: 'jpn_vert',
    label: 'Japonés (Vertical / Manga)',
    iso: 'ja',
    gtLang: 'ja',
    isVertical: true,
  },
  {
    code: 'jpn',
    tessLang: 'jpn',
    label: 'Japonés (Horizontal)',
    iso: 'ja',
    gtLang: 'ja',
  },
  {
    code: 'kor',
    tessLang: 'kor',
    label: 'Coreano (Manhwa)',
    iso: 'ko',
    gtLang: 'ko',
  },
  { code: 'spa', tessLang: 'spa', label: 'Español', iso: 'es', gtLang: 'es' },
  { code: 'fra', tessLang: 'fra', label: 'Francés', iso: 'fr', gtLang: 'fr' },
  { code: 'por', tessLang: 'por', label: 'Portugués', iso: 'pt', gtLang: 'pt' },
  { code: 'deu', tessLang: 'deu', label: 'Alemán', iso: 'de', gtLang: 'de' },
  { code: 'ita', tessLang: 'ita', label: 'Italiano', iso: 'it', gtLang: 'it' },
  { code: 'rus', tessLang: 'rus', label: 'Ruso', iso: 'ru', gtLang: 'ru' },
];

interface RawBox {
  text: string;
  confidence: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

// Reuse Tesseract worker across bulk images of the same language
let cachedWorker: Worker | null = null;
let cachedLang: string | null = null;
let activeProgressCallback: ((status: string, progress: number) => void) | null = null;

async function getOrCreateWorker(option: LocalLanguageOption): Promise<Worker> {
  if (cachedWorker && cachedLang === option.tessLang) {
    return cachedWorker;
  }
  if (cachedWorker) {
    try {
      await cachedWorker.terminate();
    } catch {
      // ignore termination errors
    }
    cachedWorker = null;
    cachedLang = null;
  }

  const worker = await Tesseract.createWorker(option.tessLang, undefined, {
    logger: (m) => {
      if (activeProgressCallback && m.status && typeof m.progress === 'number') {
        activeProgressCallback(
          m.status === 'recognizing text'
            ? 'Reconociendo globos de texto...'
            : `Preparando OCR (${m.status})...`,
          Math.round(15 + m.progress * 55)
        );
      }
    },
  });

  // PSM.AUTO (3) keeps multi-line speech bubbles intact instead of dropping lines
  await worker.setParameters({
    tessedit_pageseg_mode: Tesseract.PSM.AUTO,
    preserve_interword_spaces: '0',
  });

  cachedWorker = worker;
  cachedLang = option.tessLang;
  return worker;
}

/**
 * Upscales small images and applies local illumination normalization (dividing
 * luminance by a locally blurred background estimate). This turns even
 * semi-transparent manhua speech bubbles over dark/colorful artwork into crisp
 * black text on a clean white background so Tesseract reads every line.
 */
async function preprocessImageForOcr(
  imageDataUrl: string
): Promise<{
  ocrDataUrl: string;
  scaleX: number;
  scaleY: number;
}> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const origW = img.naturalWidth;
        const origH = img.naturalHeight;

        // Upscale up to 2x for crisp CJK strokes, capped to keep OCR fast
        let scale = origW < 1200 ? 2 : origW < 1600 ? 1.5 : 1;
        const maxPixels = 5_200_000;
        if (origW * scale * (origH * scale) > maxPixels) {
          scale = Math.max(1, Math.sqrt(maxPixels / (origW * origH)));
        }

        const targetW = Math.round(origW * scale);
        const targetH = Math.round(origH * scale);

        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          resolve({ ocrDataUrl: imageDataUrl, scaleX: 1, scaleY: 1 });
          return;
        }

        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, targetW, targetH);

        // Build local background estimate using a blurred copy
        const bgCanvas = document.createElement('canvas');
        bgCanvas.width = targetW;
        bgCanvas.height = targetH;
        const bgCtx = bgCanvas.getContext('2d', { willReadFrequently: true });

        if (!bgCtx) {
          resolve({
            ocrDataUrl: canvas.toDataURL('image/png'),
            scaleX: origW / targetW,
            scaleY: origH / targetH,
          });
          return;
        }

        const blurRadius = Math.max(10, Math.round(Math.min(targetW, targetH) * 0.018));
        bgCtx.filter = `blur(${blurRadius}px)`;
        bgCtx.drawImage(canvas, 0, 0, targetW, targetH);

        const srcData = ctx.getImageData(0, 0, targetW, targetH);
        const bgData = bgCtx.getImageData(0, 0, targetW, targetH).data;
        const d = srcData.data;

        for (let i = 0; i < d.length; i += 4) {
          const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
          const bgLum = 0.299 * bgData[i] + 0.587 * bgData[i + 1] + 0.114 * bgData[i + 2];

          // Divide by local background to flatten semi-transparent bubbles & gradients
          const normalized = bgLum > 25 ? (lum / bgLum) * 245 : lum;
          // Gentle contrast boost preserving stroke edges
          let v = (normalized - 185) * 2.2 + 185;
          if (v > 235) v = 255;
          else if (v < 25) v = 0;
          else v = Math.max(0, Math.min(255, Math.round(v)));

          d[i] = v;
          d[i + 1] = v;
          d[i + 2] = v;
        }
        ctx.putImageData(srcData, 0, 0);

        resolve({
          ocrDataUrl: canvas.toDataURL('image/png'),
          scaleX: origW / targetW,
          scaleY: origH / targetH,
        });
      } catch {
        resolve({ ocrDataUrl: imageDataUrl, scaleX: 1, scaleY: 1 });
      }
    };
    img.onerror = () => resolve({ ocrDataUrl: imageDataUrl, scaleX: 1, scaleY: 1 });
    img.src = imageDataUrl;
  });
}

/**
 * Cleans OCR output for the selected language and rejects obvious artwork gibberish.
 * Critically removes stray spaces between Chinese/Japanese characters so translators
 * don't translate each character individually into nonsense.
 */
function cleanAndValidateLine(
  rawText: string,
  confidence: number,
  iso: string
): string | null {
  let text = rawText.replace(/\s+/g, ' ').trim();
  if (!text) return null;

  if (iso === 'zh' || iso === 'ja') {
    // Remove ALL spaces between CJK characters & CJK punctuation
    text = text.replace(
      /([\u3000-\u303F\u3040-\u30FF\u4E00-\u9FFF\uFF00-\uFFEF])\s+(?=[\u3000-\u303F\u3040-\u30FF\u4E00-\u9FFF\uFF00-\uFFEF])/g,
      '$1'
    );
    text = text.replace(/^[|~`^_\\/<>{}[\]]+|[|~`^_\\/<>{}[\]]+$/g, '').trim();

    const cjkChars = text.match(/[\u3040-\u30FF\u4E00-\u9FFF]/g) || [];
    if (cjkChars.length === 0) return null;

    const nonSpaceLen = text.replace(/\s/g, '').length;
    if (cjkChars.length / Math.max(1, nonSpaceLen) < 0.35) return null;

    if (cjkChars.length === 1 && confidence < 58) return null;
    if (confidence < 28) return null;
    return text;
  }

  if (iso === 'ko') {
    const koChars = text.match(/[\uAC00-\uD7AF]/g) || [];
    if (koChars.length === 0) return null;
    if (koChars.length === 1 && confidence < 55) return null;
    if (confidence < 30) return null;
    return text;
  }

  const letters = text.match(/[A-Za-zÀ-ÿ\u0400-\u04FF]/g) || [];
  if (letters.length < 2) return null;
  if (confidence < 32) return null;
  return text;
}

function detectLanguageFromText(
  text: string,
  fallback: LocalLanguageOption
): { name: string; iso: string; gtLang: string } {
  const jpKanaRegex = /[\u3040-\u309F\u30A0-\u30FF]/;
  const koRegex = /[\uAC00-\uD7AF\u1100-\u11FF]/;
  const zhRegex = /[\u4E00-\u9FFF]/;
  const ruRegex = /[\u0400-\u04FF]/;

  if (jpKanaRegex.test(text)) return { name: 'Japanese', iso: 'ja', gtLang: 'ja' };
  if (koRegex.test(text)) return { name: 'Korean', iso: 'ko', gtLang: 'ko' };
  if (zhRegex.test(text)) {
    return { name: 'Chinese (Simplified)', iso: 'zh', gtLang: 'zh-CN' };
  }
  if (ruRegex.test(text)) return { name: 'Russian', iso: 'ru', gtLang: 'ru' };

  return {
    name: fallback.label.split('(')[0].trim(),
    iso: fallback.iso,
    gtLang: fallback.gtLang,
  };
}

/**
 * Transitive clustering of nearby OCR lines belonging to the SAME speech bubble,
 * using tight adaptive thresholds so separate speech bubbles never merge into one giant box.
 */
function clusterBoxes(
  boxes: RawBox[],
  imgW: number,
  imgH: number,
  isVertical: boolean,
  iso: string
): RawBox[] {
  if (boxes.length === 0) return [];

  const groups: RawBox[][] = boxes.map((b) => [b]);

  const getBounds = (group: RawBox[]) => {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    let confSum = 0;
    for (const b of group) {
      if (b.x0 < x0) x0 = b.x0;
      if (b.y0 < y0) y0 = b.y0;
      if (b.x1 > x1) x1 = b.x1;
      if (b.y1 > y1) y1 = b.y1;
      confSum += b.confidence;
    }
    return { x0, y0, x1, y1, confidence: confSum / group.length };
  };

  const canMerge = (a: RawBox[], b: RawBox[]): boolean => {
    for (const ba of a) {
      const aw = ba.x1 - ba.x0;
      const ah = ba.y1 - ba.y0;
      for (const bb of b) {
        const bw = bb.x1 - bb.x0;
        const bh = bb.y1 - bb.y0;

        const refSize = isVertical ? Math.max(aw, bw) : Math.max(ah, bh);

        const maxGapX = isVertical
          ? Math.min(imgW * 0.035, Math.max(12, refSize * 1.25))
          : Math.min(imgW * 0.03, Math.max(10, refSize * 1.1));

        const maxGapY = isVertical
          ? Math.min(imgH * 0.03, Math.max(10, refSize * 1.1))
          : Math.min(imgH * 0.04, Math.max(12, refSize * 1.45));

        const overlapX = ba.x0 <= bb.x1 + maxGapX && ba.x1 >= bb.x0 - maxGapX;
        const overlapY = ba.y0 <= bb.y1 + maxGapY && ba.y1 >= bb.y0 - maxGapY;

        if (overlapX && overlapY) {
          const merged = getBounds([...a, ...b]);
          const mw = merged.x1 - merged.x0;
          const mh = merged.y1 - merged.y0;
          if (mw > imgW * 0.82 && mh > imgH * 0.45) {
            return false;
          }
          return true;
        }
      }
    }
    return false;
  };

  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 0; i < groups.length; i++) {
      for (let j = i + 1; j < groups.length; j++) {
        if (canMerge(groups[i], groups[j])) {
          groups[i].push(...groups[j]);
          groups.splice(j, 1);
          changed = true;
          break;
        }
      }
      if (changed) break;
    }
  }

  const joiner = iso === 'ja' || iso === 'zh' ? '' : ' ';

  return groups.map((group) => {
    const sorted = [...group].sort((a, b) => {
      if (isVertical) {
        const dx = b.x0 - a.x0;
        if (Math.abs(dx) > 8) return dx;
        return a.y0 - b.y0;
      }
      const dy = a.y0 - b.y0;
      if (Math.abs(dy) > 8) return dy;
      return a.x0 - b.x0;
    });

    const bounds = getBounds(sorted);
    let text = sorted
      .map((s) => s.text.trim())
      .filter(Boolean)
      .join(joiner)
      .trim();

    if (iso === 'zh' || iso === 'ja') {
      text = text.replace(
        /([\u3000-\u303F\u3040-\u30FF\u4E00-\u9FFF\uFF00-\uFFEF])\s+(?=[\u3000-\u303F\u3040-\u30FF\u4E00-\u9FFF\uFF00-\uFFEF])/g,
        '$1'
      );
    }

    return {
      text,
      ...bounds,
    };
  });
}

/**
 * Translates text to English using Google Translate's free public endpoint first
 * (far better quality for Simplified Chinese / Japanese / Korean) with MyMemory as fallback.
 */
async function translateFreeToEnglish(text: string, gtLang: string): Promise<string> {
  const cleaned = text.trim();
  if (!cleaned) return '';
  if (gtLang === 'en') return cleaned;

  // 1. Primary: Google Translate public gtx endpoint
  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(
      gtLang
    )}&tl=en&dt=t&q=${encodeURIComponent(cleaned.slice(0, 800))}`;
    const res = await fetch(url);
    if (res.ok) {
      const json = await res.json();
      if (Array.isArray(json?.[0])) {
        const joined = json[0]
          .map((seg: unknown) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
          .join('')
          .trim();
        if (joined) return joined;
      }
    }
  } catch {
    // fall through to MyMemory
  }

  // 2. Fallback: MyMemory
  try {
    const langPair = `${gtLang}|en`;
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(
      cleaned.slice(0, 450)
    )}&langpair=${encodeURIComponent(langPair)}`;
    const res = await fetch(url);
    if (!res.ok) return cleaned;
    const json = await res.json();
    const translated = json?.responseData?.translatedText;
    if (typeof translated === 'string' && translated.trim()) {
      return translated.trim();
    }
    return cleaned;
  } catch {
    return cleaned;
  }
}

export async function analyzeAndTranslateLocally(
  imageDataUrl: string,
  imgWidth: number,
  imgHeight: number,
  langCode: string,
  onProgress?: (status: string, progress: number) => void
): Promise<AnalysisResult> {
  const langOption =
    LOCAL_LANGUAGE_OPTIONS.find((l) => l.code === langCode) || LOCAL_LANGUAGE_OPTIONS[0];

  onProgress?.('Normalizando fondo de globos para OCR...', 8);
  const { ocrDataUrl, scaleX, scaleY } = await preprocessImageForOcr(imageDataUrl);

  onProgress?.(`Cargando motor OCR (${langOption.label})...`, 15);
  activeProgressCallback = onProgress ?? null;

  let result: Tesseract.RecognizeResult;
  try {
    const worker = await getOrCreateWorker(langOption);
    result = await worker.recognize(ocrDataUrl, {}, { blocks: true, text: true });
  } finally {
    activeProgressCallback = null;
  }

  const rawBoxes: RawBox[] = [];
  const blocks = result.data.blocks || [];

  for (const block of blocks) {
    for (const para of block.paragraphs || []) {
      const lines = para.lines || [];
      const items =
        lines.length > 0
          ? lines.map((l) => ({
              text: l.text || '',
              confidence: l.confidence,
              bbox: l.bbox,
            }))
          : [
              {
                text: para.text || '',
                confidence: para.confidence,
                bbox: para.bbox,
              },
            ];

      for (const item of items) {
        const cleaned = cleanAndValidateLine(
          item.text,
          item.confidence,
          langOption.iso
        );
        if (!cleaned) continue;

        const x0 = item.bbox.x0 * scaleX;
        const y0 = item.bbox.y0 * scaleY;
        const x1 = item.bbox.x1 * scaleX;
        const y1 = item.bbox.y1 * scaleY;
        const w = x1 - x0;
        const h = y1 - y0;

        if (w < 8 || h < 8) continue;
        // Ignore bogus full-page boxes
        if (w > imgWidth * 0.88 && h > imgHeight * 0.65) continue;

        rawBoxes.push({
          text: cleaned,
          confidence: item.confidence,
          x0,
          y0,
          x1,
          y1,
        });
      }
    }
  }

  const isVertical = Boolean(langOption.isVertical);
  const clustered = clusterBoxes(rawBoxes, imgWidth, imgHeight, isVertical, langOption.iso);
  const fullText = clustered.map((c) => c.text).join(' ');
  const detected = detectLanguageFromText(fullText, langOption);

  onProgress?.('Traduciendo globos al inglés...', 75);

  const regions: TextRegion[] = [];
  for (let i = 0; i < clustered.length; i++) {
    const c = clustered[i];
    if (!c.text) continue;
    const translated = await translateFreeToEnglish(c.text, detected.gtLang);
    onProgress?.(
      `Traduciendo globo ${i + 1} de ${clustered.length}...`,
      Math.round(75 + ((i + 1) / Math.max(1, clustered.length)) * 25)
    );

    regions.push({
      id: `local-${i + 1}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      box: {
        ymin: Math.max(0, Math.min(1000, Math.round((c.y0 / imgHeight) * 1000))),
        xmin: Math.max(0, Math.min(1000, Math.round((c.x0 / imgWidth) * 1000))),
        ymax: Math.max(0, Math.min(1000, Math.round((c.y1 / imgHeight) * 1000))),
        xmax: Math.max(0, Math.min(1000, Math.round((c.x1 / imgWidth) * 1000))),
      },
      originalText: c.text,
      translatedText: translated,
      isSpeechBubble: true,
      fontScale: 1,
    });
  }

  return {
    detectedLanguage: detected.name,
    languageCode: detected.iso,
    confidence: `${Math.round(result.data.confidence || 0)}% OCR`,
    engineUsed: 'local',
    regions,
  };
}
