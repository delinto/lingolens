import { AnalysisResult, TextRegion } from '../types';

const GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/models';

const PRIMARY_MODEL = 'gemini-3.8-flash';
const REQUEST_TIMEOUT_MS = 45_000;
const MAX_RETRY_ROUNDS = 5;
const ROUND_BACKOFF_SECONDS = [4, 8, 12, 16];

function isDailyQuotaExhausted(message: string): boolean {
  return (
    /limit:\s*0\b/i.test(message) ||
    /per day/i.test(message) ||
    /retry in \d+h/i.test(message)
  );
}

function parseShortRetrySeconds(message: string): number | null {
  // Matches e.g. "Please retry in 18.42s" (ignores multi-hour daily resets)
  if (/retry in \d+h/i.test(message)) return null;
  const m = message.match(/retry in (\d+(?:\.\d+)?)s/i);
  if (!m) return null;
  const secs = Math.ceil(parseFloat(m[1])) + 1;
  if (secs > 0 && secs <= 55) return secs;
  return null;
}

function sleepCountdown(
  seconds: number,
  signal: AbortSignal | undefined,
  onTick: (remaining: number) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('Análisis cancelado por el usuario.'));
      return;
    }

    let remaining = Math.max(1, Math.ceil(seconds));
    onTick(remaining);

    const onAbort = () => {
      window.clearInterval(intervalId);
      reject(new Error('Análisis cancelado por el usuario.'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    const intervalId = window.setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        window.clearInterval(intervalId);
        signal?.removeEventListener('abort', onAbort);
        resolve();
      } else {
        onTick(remaining);
      }
    }, 1000);
  });
}

let cachedAvailableModels: string[] | null = null;

/**
 * Discovers currently available Gemini Flash / Flash-Lite models for the
 * user's API key (excluding paid-only Pro models that return limit: 0 on Free Tier).
 */
async function discoverFallbackModels(apiKey: string): Promise<string[]> {
  if (cachedAvailableModels) return cachedAvailableModels;
  try {
    const res = await fetch(
      `${GEMINI_BASE_URL}?key=${encodeURIComponent(apiKey)}&pageSize=100`
    );
    if (!res.ok) return [];
    const json = await res.json();
    const models: Array<{ name?: string; supportedGenerationMethods?: string[] }> =
      json?.models || [];

    const flashModels = models
      .filter(
        (m) =>
          m.name &&
          m.supportedGenerationMethods?.includes('generateContent') &&
          /^models\/gemini-/i.test(m.name) &&
          /flash/i.test(m.name) &&
          !/embedding|tts|audio|live|image|robotics|computer|deep-research/i.test(m.name)
      )
      .map((m) => (m.name as string).replace(/^models\//, ''))
      .filter((name) => name !== PRIMARY_MODEL)
      .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
      .slice(0, 4);

    cachedAvailableModels = flashModels;
    return cachedAvailableModels;
  } catch {
    return [];
  }
}

interface GeminiRawRegion {
  box_2d: [number, number, number, number];
  original_text: string;
  translated_text: string;
  is_speech_bubble: boolean;
}

interface GeminiRawResponse {
  detected_language: string;
  language_code: string;
  confidence: string;
  regions: GeminiRawRegion[];
}

/**
 * Compresses and optionally downscales the image copy sent to Gemini so uploads
 * are fast and reliable without affecting the full-resolution canvas output
 * (since Gemini returns normalized 0..1000 coordinates).
 */
async function prepareImageForGemini(
  imageDataUrl: string
): Promise<{ mimeType: string; base64Data: string }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const origW = img.naturalWidth;
        const origH = img.naturalHeight;
        const maxWidth = 1600;
        const maxPixels = 2_800_000;

        let targetW = origW;
        let targetH = origH;

        if (targetW > maxWidth) {
          const ratio = maxWidth / targetW;
          targetW = Math.round(targetW * ratio);
          targetH = Math.round(targetH * ratio);
        }
        if (targetW * targetH > maxPixels) {
          const ratio = Math.sqrt(maxPixels / (targetW * targetH));
          targetW = Math.max(1, Math.round(targetW * ratio));
          targetH = Math.max(1, Math.round(targetH * ratio));
        }

        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('no ctx');

        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.drawImage(img, 0, 0, targetW, targetH);

        const jpegUrl = canvas.toDataURL('image/jpeg', 0.85);
        const [, base64Data] = jpegUrl.split(',');
        resolve({ mimeType: 'image/jpeg', base64Data });
      } catch {
        const [header, base64Data] = imageDataUrl.split(',');
        const mimeMatch = header.match(/data:(.*?);base64/);
        resolve({
          mimeType: mimeMatch ? mimeMatch[1] : 'image/jpeg',
          base64Data,
        });
      }
    };
    img.onerror = () => {
      const [header, base64Data] = imageDataUrl.split(',');
      const mimeMatch = header.match(/data:(.*?);base64/);
      resolve({
        mimeType: mimeMatch ? mimeMatch[1] : 'image/jpeg',
        base64Data,
      });
    };
    img.src = imageDataUrl;
  });
}

export async function analyzeAndTranslateWithGemini(
  imageDataUrl: string,
  apiKey: string,
  onProgress?: (status: string, progress: number) => void,
  externalSignal?: AbortSignal
): Promise<AnalysisResult> {
  const trimmedKey = apiKey.trim();
  if (!trimmedKey) {
    throw new Error('Ingresa tu API Key de Gemini para usar el modo IA Vision.');
  }

  onProgress?.('Optimizando imagen para envío rápido...', 12);
  const { mimeType, base64Data } = await prepareImageForGemini(imageDataUrl);

  const prompt = `You are an expert OCR, language analyst, and manga/comic/image translator.
Analyze the provided image carefully:
1. Identify the primary language of the text in the image (e.g., "Japanese", "Korean", "Chinese", "Spanish", "French", etc.) and its ISO 639-1 code (e.g., "ja", "ko", "zh", "es", "fr").
2. Detect every distinct text block or speech bubble in the image (including vertical Japanese/Chinese/Korean manga dialogue).
   - Group all lines belonging to the SAME speech bubble or text box into ONE single region.
   - NEVER merge separate speech bubbles into one large box; each speech bubble must be its own separate region.
   - Ignore large background sound effects (SFX) drawn into artwork unless they are inside a speech bubble or clearly readable standalone captions.
   - For each region, provide tight bounding box coordinates "box_2d" as [ymin, xmin, ymax, xmax] normalized to integers from 0 to 1000 covering ONLY the text area strictly INSIDE the existing speech bubble/box (stay inside the bubble outline so erasing the box preserves the original bubble border without creating a new bubble).
3. Transcribe the exact original text and translate it into natural, idiomatic English appropriate for the context (e.g., punchy manga dialogue if it is a comic/manga).
4. Set "is_speech_bubble" to true if the text sits inside a rounded comic/manga speech bubble, false if it is a rectangular box, sign, or caption.`;

  const body = {
    contents: [
      {
        parts: [
          { text: prompt },
          {
            inline_data: {
              mime_type: mimeType,
              data: base64Data,
            },
          },
        ],
      },
    ],
    safetySettings: [
      { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_NONE' },
      { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_NONE' },
      { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_NONE' },
      { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_NONE' },
      { category: 'HARM_CATEGORY_CIVIC_INTEGRITY', threshold: 'BLOCK_NONE' },
    ],
    generationConfig: {
      temperature: 0.1,
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'OBJECT',
        properties: {
          detected_language: { type: 'STRING' },
          language_code: { type: 'STRING' },
          confidence: { type: 'STRING' },
          regions: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                box_2d: {
                  type: 'ARRAY',
                  items: { type: 'INTEGER' },
                  minItems: 4,
                  maxItems: 4,
                },
                original_text: { type: 'STRING' },
                translated_text: { type: 'STRING' },
                is_speech_bubble: { type: 'BOOLEAN' },
              },
              required: [
                'box_2d',
                'original_text',
                'translated_text',
                'is_speech_bubble',
              ],
            },
          },
        },
        required: ['detected_language', 'language_code', 'confidence', 'regions'],
      },
    },
  };

  const payload = JSON.stringify(body);
  let lastErrorMessage = 'No se pudo conectar con Gemini API.';

  // Start with primary model; only discover live fallback models if primary fails
  const modelsToTry: string[] = [PRIMARY_MODEL];
  const exhaustedModels = new Set<string>();
  let discoveredFallbacks = false;

  const enqueueFallbacksIfNeeded = async () => {
    if (!discoveredFallbacks) {
      discoveredFallbacks = true;
      const extras = await discoverFallbackModels(trimmedKey);
      for (const m of extras) {
        if (!modelsToTry.includes(m)) modelsToTry.push(m);
      }
    }
  };

  for (let round = 1; round <= MAX_RETRY_ROUNDS; round++) {
    if (externalSignal?.aborted) {
      throw new Error('Análisis cancelado por el usuario.');
    }

    let suggestedWaitSec: number | null = null;
    let triedAnyInRound = false;

    for (let i = 0; i < modelsToTry.length; i++) {
      if (externalSignal?.aborted) {
        throw new Error('Análisis cancelado por el usuario.');
      }

      const model = modelsToTry[i];
      if (exhaustedModels.has(model)) continue;
      triedAnyInRound = true;

      onProgress?.(
        round === 1 && i === 0
          ? `Analizando con ${model}...`
          : `Reintentando con ${model} (intento ${round}/${MAX_RETRY_ROUNDS})...`,
        Math.min(82, 18 + round * 10 + i * 6)
      );

      const timeoutMs = REQUEST_TIMEOUT_MS;
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);
      const onExternalAbort = () => controller.abort();
      externalSignal?.addEventListener('abort', onExternalAbort);

      try {
        const response = await fetch(
          `${GEMINI_BASE_URL}/${model}:generateContent?key=${encodeURIComponent(trimmedKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: payload,
            signal: controller.signal,
          }
        );

        if (!response.ok) {
          let message = `Error de Gemini API (${response.status})`;
          try {
            const errJson = await response.json();
            if (errJson?.error?.message) {
              message = errJson.error.message;
            }
          } catch {
            // ignore json parse error
          }

          if (response.status !== 404 || i === 0) {
            lastErrorMessage = message;
          }

          // Auth error (401/403): stop immediately
          if (response.status === 401 || response.status === 403) {
            throw new Error(`API Key inválida o sin permisos: ${message}`);
          }

          // Model permanently unavailable (404/400) or daily quota exhausted: don't retry this model
          if (
            response.status === 404 ||
            response.status === 400 ||
            (response.status === 429 && isDailyQuotaExhausted(message))
          ) {
            exhaustedModels.add(model);
            await enqueueFallbacksIfNeeded();
            continue;
          }

          // Temporary overload (503) or per-minute RPM limit (429): eligible for retry
          if (response.status === 503 || response.status === 429) {
            const hintSec = parseShortRetrySeconds(message);
            if (hintSec !== null) {
              suggestedWaitSec =
                suggestedWaitSec === null ? hintSec : Math.min(suggestedWaitSec, hintSec);
            }
            await enqueueFallbacksIfNeeded();
            continue;
          }

          throw new Error(message);
        }

        onProgress?.('Procesando globos detectados...', 90);
        const data = await response.json();
        const blockReason: string | undefined = data?.promptFeedback?.blockReason;
        const candidate = data?.candidates?.[0];
        const finishReason: string | undefined = candidate?.finishReason;

        const parts: Array<{ text?: string; thought?: boolean }> =
          candidate?.content?.parts || [];
        const rawText: string | undefined =
          parts.find((p) => !p.thought && typeof p.text === 'string' && p.text.trim())
            ?.text ||
          parts.find((p) => typeof p.text === 'string' && p.text.trim())?.text;

        if (!rawText) {
          const reason = blockReason || finishReason;
          if (
            reason &&
            /SAFETY|PROHIBITED|BLOCKLIST|RECITATION|IMAGE/i.test(reason)
          ) {
            throw new Error(
              `FATAL_CONTENT_BLOCK:Gemini bloqueó esta imagen por filtro de contenido (${reason}). Puedes intentar traducir esta página desde la pestaña "IAs Externas".`
            );
          }
          throw new Error(
            `Gemini no devolvió texto analizable${reason ? ` (${reason})` : ''}.`
          );
        }

        let parsed: GeminiRawResponse;
        try {
          parsed = JSON.parse(rawText) as GeminiRawResponse;
        } catch {
          throw new Error('La respuesta de Gemini no tuvo formato JSON válido.');
        }

        const regions: TextRegion[] = (parsed.regions || [])
          .filter(
            (r) =>
              Array.isArray(r.box_2d) &&
              r.box_2d.length === 4 &&
              r.translated_text?.trim()
          )
          .map((r, idx) => {
            const [ymin, xmin, ymax, xmax] = r.box_2d.map((n) =>
              Math.max(0, Math.min(1000, Math.round(n)))
            );
            return {
              id: `region-${idx + 1}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              box: {
                ymin: Math.min(ymin, ymax),
                xmin: Math.min(xmin, xmax),
                ymax: Math.max(ymin, ymax),
                xmax: Math.max(xmin, xmax),
              },
              originalText: r.original_text.trim(),
              translatedText: r.translated_text.trim(),
              isSpeechBubble: Boolean(r.is_speech_bubble),
              fontScale: 1,
            };
          });

        return {
          detectedLanguage: parsed.detected_language || 'Unknown',
          languageCode: parsed.language_code || 'auto',
          confidence: `${parsed.confidence || 'High'} (${model})`,
          engineUsed: 'gemini',
          regions,
        };
      } catch (err) {
        if (externalSignal?.aborted) {
          throw new Error('Análisis cancelado por el usuario.');
        }
        if (err instanceof DOMException && err.name === 'AbortError') {
          lastErrorMessage = `El modelo ${model} tardó demasiado (${timeoutMs / 1000}s) por alta demanda.`;
          await enqueueFallbacksIfNeeded();
          continue;
        }
        if (err instanceof Error && err.message.startsWith('API Key inválida')) {
          throw err;
        }
        if (err instanceof Error && err.message.startsWith('FATAL_CONTENT_BLOCK:')) {
          throw new Error(err.message.replace('FATAL_CONTENT_BLOCK:', ''));
        }
        lastErrorMessage =
          err instanceof Error ? err.message : 'Error de red al contactar Gemini.';
      } finally {
        window.clearTimeout(timeoutId);
        externalSignal?.removeEventListener('abort', onExternalAbort);
      }
    }

    // If every discovered model is permanently exhausted (daily limit / 404), stop immediately
    const hasRetryableModel = modelsToTry.some((m) => !exhaustedModels.has(m));
    if (!triedAnyInRound || !hasRetryableModel || round === MAX_RETRY_ROUNDS) {
      break;
    }

    const waitSec =
      suggestedWaitSec ??
      ROUND_BACKOFF_SECONDS[Math.min(round - 1, ROUND_BACKOFF_SECONDS.length - 1)];

    await sleepCountdown(waitSec, externalSignal, (rem) => {
      onProgress?.(
        `Gemini saturado/límite por minuto. Reintentando en ${rem}s (intento ${
          round + 1
        }/${MAX_RETRY_ROUNDS})...`,
        Math.min(85, 22 + round * 12)
      );
    });
  }

  throw new Error(
    `Los servidores de Gemini están saturados o sin cuota en este momento (${lastErrorMessage}).`
  );
}
