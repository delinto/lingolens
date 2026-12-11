import { AnalysisResult, ExternalProviderId, TextRegion } from '../types';

export interface ExternalProviderMeta {
  id: ExternalProviderId;
  name: string;
  shortName: string;
  recommendationLevel: string;
  translationRating: string;
  bubblePlacementRating: string;
  ratingTier: 'high' | 'medium';
  endpoint: string;
  requiresKey: boolean;
  keyPlaceholder: string;
  docsUrl: string;
  docsLabel: string;
  description: string;
  defaultModel: string;
  suggestedModels: { id: string; label: string }[];
}

export const EXTERNAL_PROVIDERS: ExternalProviderMeta[] = [
  {
    id: 'openrouter',
    name: 'OpenRouter (Qwen-VL) — ★★★★★ Recomendado (Gratis)',
    shortName: 'OpenRouter',
    recommendationLevel: '★★★★★ Recomendado (Gratis)',
    translationRating: 'Excelente (nativo en chino/manhua)',
    bubblePlacementRating: 'Muy alta',
    ratingTier: 'high',
    endpoint: 'https://openrouter.ai/api/v1/chat/completions',
    requiresKey: true,
    keyPlaceholder: 'sk-or-v1-...',
    docsUrl: 'https://openrouter.ai/keys',
    docsLabel: 'Obtener API Key en OpenRouter ↗',
    description:
      'Acceso a múltiples modelos Vision (incluyendo Qwen-VL, excelente para manhua en chino, y modelos :free gratuitos).',
    defaultModel: 'auto:free-vision',
    suggestedModels: [
      { id: 'auto:free-vision', label: 'Automático — Mejor Vision Gratis activo (Recomendado)' },
      { id: 'qwen/qwen2.5-vl-72b-instruct', label: 'Qwen 2.5 VL 72B (Pago / Estable)' },
      { id: 'qwen/qwen2.5-vl-32b-instruct', label: 'Qwen 2.5 VL 32B (Pago / Económico)' },
    ],
  },
  {
    id: 'openai',
    name: 'OpenAI (GPT-4.1) — ★★★★★ Muy recomendado (Pago)',
    shortName: 'OpenAI',
    recommendationLevel: '★★★★★ Muy recomendado (Pago)',
    translationRating: 'Excelente y muy estable',
    bubblePlacementRating: 'Alta',
    ratingTier: 'high',
    endpoint: 'https://api.openai.com/v1/chat/completions',
    requiresKey: true,
    keyPlaceholder: 'sk-proj-...',
    docsUrl: 'https://platform.openai.com/api-keys',
    docsLabel: 'Obtener API Key en OpenAI Platform ↗',
    description:
      'Muy estable y sin saturaciones 503. Requiere saldo en cuenta de OpenAI.',
    defaultModel: 'gpt-4.1-mini',
    suggestedModels: [
      { id: 'gpt-4.1-mini', label: 'GPT-4.1 Mini (Recomendado)' },
      { id: 'gpt-4o-mini', label: 'GPT-4o Mini' },
      { id: 'gpt-4.1', label: 'GPT-4.1 (Máxima precisión)' },
    ],
  },
  {
    id: 'ollama',
    name: 'Ollama / LM Studio — ★★★★☆ Local GPU (Gratis)',
    shortName: 'Ollama Local',
    recommendationLevel: '★★★★☆ Recomendado si tienes GPU',
    translationRating: 'Muy buena (Qwen2.5-VL)',
    bubblePlacementRating: 'Alta',
    ratingTier: 'high',
    endpoint: 'http://localhost:11434/v1/chat/completions',
    requiresKey: false,
    keyPlaceholder: '(No requiere API Key)',
    docsUrl: 'https://ollama.com/library/qwen2.5vl',
    docsLabel: 'Ver modelos Vision en Ollama ↗',
    description:
      'Corre modelos Vision (como Qwen2.5-VL) directamente en tu propia PC, 100% gratis y sin límite de imágenes.',
    defaultModel: 'qwen2.5vl:7b',
    suggestedModels: [
      { id: 'qwen2.5vl:7b', label: 'Qwen 2.5 VL 7B (Recomendado)' },
      { id: 'qwen2.5vl:3b', label: 'Qwen 2.5 VL 3B (Liviano)' },
      { id: 'llama3.2-vision', label: 'Llama 3.2 Vision' },
    ],
  },
  {
    id: 'groq',
    name: 'Groq (Llama 4) — ★★★☆☆ Rápido / Respaldo (Gratis)',
    shortName: 'Groq',
    recommendationLevel: '★★★☆☆ Respaldo rápido (Gratis)',
    translationRating: 'Buena',
    bubblePlacementRating: 'Media (puede requerir ajustes)',
    ratingTier: 'medium',
    endpoint: 'https://api.groq.com/openai/v1/chat/completions',
    requiresKey: true,
    keyPlaceholder: 'gsk_...',
    docsUrl: 'https://console.groq.com/keys',
    docsLabel: 'Obtener API Key gratis en Groq ↗',
    description:
      'Inferencia ultrarrápida con capa gratuita generosa usando Llama 4 Scout / Maverick Vision.',
    defaultModel: 'meta-llama/llama-4-scout-17b-16e-instruct',
    suggestedModels: [
      { id: 'meta-llama/llama-4-scout-17b-16e-instruct', label: 'Llama 4 Scout 17B Vision' },
      { id: 'meta-llama/llama-4-maverick-17b-128e-instruct', label: 'Llama 4 Maverick 128E Vision' },
    ],
  },
  {
    id: 'mistral',
    name: 'Mistral AI (Pixtral) — ★★★☆☆ Alternativa (Gratis)',
    shortName: 'Mistral',
    recommendationLevel: '★★★☆☆ Alternativa (Gratis)',
    translationRating: 'Media–Buena',
    bubblePlacementRating: 'Media (puede requerir ajustes)',
    ratingTier: 'medium',
    endpoint: 'https://api.mistral.ai/v1/chat/completions',
    requiresKey: true,
    keyPlaceholder: 'API Key de Mistral...',
    docsUrl: 'https://console.mistral.ai/api-keys',
    docsLabel: 'Obtener API Key en Mistral Console ↗',
    description:
      'Modelos Vision de Mistral AI con capa gratuita disponible en La Plateforme.',
    defaultModel: 'pixtral-12b-2409',
    suggestedModels: [
      { id: 'pixtral-12b-2409', label: 'Pixtral 12B' },
      { id: 'mistral-small-latest', label: 'Mistral Small Vision (Latest)' },
      { id: 'pixtral-large-latest', label: 'Pixtral Large (Latest)' },
    ],
  },
];

export interface ExternalProviderConfig {
  apiKey: string;
  model: string;
  customEndpoint?: string;
}

const REQUEST_TIMEOUT_MS = 65_000;

let cachedOpenRouterFreeVision: string[] | null = null;

/**
 * Queries OpenRouter's live public catalog to discover Vision-capable models
 * that are actually FREE right now, prioritizing Qwen-VL, Mistral, Llama, Gemma.
 */
async function discoverOpenRouterFreeVisionModels(): Promise<string[]> {
  if (cachedOpenRouterFreeVision && cachedOpenRouterFreeVision.length > 0) {
    return cachedOpenRouterFreeVision;
  }
  try {
    const res = await fetch('https://openrouter.ai/api/v1/models');
    if (!res.ok) return [];
    const json = await res.json();
    const models: Array<{
      id?: string;
      architecture?: { input_modalities?: string[]; modality?: string };
      pricing?: { prompt?: string; completion?: string };
    }> = json?.data || [];

    const scoreModel = (id: string): number => {
      const lower = id.toLowerCase();
      if (lower.includes('qwen') && lower.includes('vl')) return 100;
      if (lower.includes('qwen')) return 90;
      if (lower.includes('mistral') || lower.includes('pixtral')) return 80;
      if (lower.includes('llama') && (lower.includes('4') || lower.includes('vision'))) return 75;
      if (lower.includes('gemma')) return 65;
      return 50;
    };

    const freeVision = models
      .filter((m) => {
        if (!m.id) return false;
        const isFree =
          m.id.endsWith(':free') ||
          (m.pricing?.prompt === '0' && m.pricing?.completion === '0');
        if (!isFree) return false;
        const modalities = m.architecture?.input_modalities || [];
        const modalityStr = m.architecture?.modality || '';
        return modalities.includes('image') || /image/i.test(modalityStr);
      })
      .map((m) => m.id as string)
      .sort((a, b) => scoreModel(b) - scoreModel(a))
      .slice(0, 6);

    cachedOpenRouterFreeVision = freeVision;
    return freeVision;
  } catch {
    return [];
  }
}

interface RawVisionRegion {
  box_2d: [number, number, number, number];
  original_text: string;
  translated_text: string;
  is_speech_bubble?: boolean;
}

interface RawVisionResponse {
  detected_language?: string;
  language_code?: string;
  confidence?: string;
  regions?: RawVisionRegion[];
}

async function prepareImageForExternalVision(
  imageDataUrl: string
): Promise<{ dataUrl: string; sentW: number; sentH: number }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const origW = img.naturalWidth;
        const origH = img.naturalHeight;
        const maxWidth = 1500;
        const maxPixels = 2_400_000;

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

        resolve({
          dataUrl: canvas.toDataURL('image/jpeg', 0.85),
          sentW: targetW,
          sentH: targetH,
        });
      } catch {
        resolve({ dataUrl: imageDataUrl, sentW: 1000, sentH: 1000 });
      }
    };
    img.onerror = () => resolve({ dataUrl: imageDataUrl, sentW: 1000, sentH: 1000 });
    img.src = imageDataUrl;
  });
}

function extractJsonObject(rawContent: string): RawVisionResponse {
  const trimmed = rawContent.trim();

  // 1. Direct parse
  try {
    return JSON.parse(trimmed) as RawVisionResponse;
  } catch {
    // continue
  }

  // 2. Strip markdown code fences if present
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch?.[1]) {
    try {
      return JSON.parse(fenceMatch[1].trim()) as RawVisionResponse;
    } catch {
      // continue
    }
  }

  // 3. Extract outermost {...} block
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    try {
      return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1)) as RawVisionResponse;
    } catch {
      // continue
    }
  }

  throw new Error(
    'El modelo devolvió una respuesta sin formato JSON válido. Prueba con otro modelo Vision.'
  );
}

/**
 * Normalizes box coordinates to 0..1000, gracefully handling models that output
 * 0..1 floats or raw pixel coordinates relative to sentW/sentH.
 */
function normalizeBox(
  rawBox: [number, number, number, number],
  sentW: number,
  sentH: number
): { ymin: number; xmin: number; ymax: number; xmax: number } {
  const nums = rawBox.map((n) => Number(n) || 0);
  const maxVal = Math.max(...nums);

  let [a, b, c, d] = nums;

  if (maxVal <= 1.05 && maxVal > 0) {
    // 0..1 normalized floats
    a *= 1000;
    b *= 1000;
    c *= 1000;
    d *= 1000;
  } else if (maxVal > 1005) {
    // Raw pixel coordinates on sentW x sentH
    a = (a / Math.max(1, sentH)) * 1000;
    b = (b / Math.max(1, sentW)) * 1000;
    c = (c / Math.max(1, sentH)) * 1000;
    d = (d / Math.max(1, sentW)) * 1000;
  }

  const clamp = (v: number) => Math.max(0, Math.min(1000, Math.round(v)));
  const y1 = clamp(a);
  const x1 = clamp(b);
  const y2 = clamp(c);
  const x2 = clamp(d);

  return {
    ymin: Math.min(y1, y2),
    xmin: Math.min(x1, x2),
    ymax: Math.max(y1, y2),
    xmax: Math.max(x1, x2),
  };
}

export async function analyzeAndTranslateWithExternalAI(
  imageDataUrl: string,
  providerId: ExternalProviderId,
  config: ExternalProviderConfig,
  onProgress?: (status: string, progress: number) => void,
  externalSignal?: AbortSignal
): Promise<AnalysisResult> {
  const meta =
    EXTERNAL_PROVIDERS.find((p) => p.id === providerId) || EXTERNAL_PROVIDERS[0];

  const trimmedKey = config.apiKey.trim();
  if (meta.requiresKey && !trimmedKey) {
    throw new Error(`Ingresa tu API Key de ${meta.shortName} para usar este motor.`);
  }

  const requestedModel = config.model.trim() || meta.defaultModel;
  const endpoint =
    (providerId === 'ollama' && config.customEndpoint?.trim()) || meta.endpoint;

  // Build candidate model list (for OpenRouter free mode, auto-discover live free Vision models)
  let modelsToTry: string[] = [requestedModel];
  let discoveredFree = false;

  if (providerId === 'openrouter' && requestedModel === 'auto:free-vision') {
    onProgress?.('Buscando modelos Vision gratuitos activos en OpenRouter...', 10);
    const liveFree = await discoverOpenRouterFreeVisionModels();
    discoveredFree = true;
    if (liveFree.length === 0) {
      throw new Error(
        'OpenRouter no tiene modelos Vision gratuitos disponibles en este momento. Puedes probar Groq, Mistral o cargar saldo en OpenRouter.'
      );
    }
    modelsToTry = liveFree;
  }

  onProgress?.(`Optimizando imagen para ${meta.shortName}...`, 15);
  const { dataUrl: preparedUrl, sentW, sentH } =
    await prepareImageForExternalVision(imageDataUrl);

  const prompt = `You are an expert OCR, language analyst, and manga/manhwa/manhua translator.
Analyze the provided comic/manga image carefully and return ONLY a valid JSON object (no markdown, no extra commentary) with this exact structure:
{
  "detected_language": "Chinese (Simplified)",
  "language_code": "zh",
  "confidence": "High",
  "regions": [
    {
      "box_2d": [ymin, xmin, ymax, xmax],
      "original_text": "exact original text",
      "translated_text": "natural idiomatic English translation",
      "is_speech_bubble": true
    }
  ]
}

Rules:
1. Detect EVERY distinct text block or speech bubble in the image (including vertical Japanese/Chinese/Korean manga dialogue).
2. Group all lines belonging to the SAME speech bubble or caption box into ONE region.
3. NEVER merge separate speech bubbles into one large box; each speech bubble must be its own separate region.
4. Ignore background sound effects (SFX) drawn into artwork unless inside a speech bubble or clearly readable standalone captions.
5. "box_2d" MUST be [ymin, xmin, ymax, xmax] normalized to integers from 0 to 1000 covering ONLY the text area strictly INSIDE the existing speech bubble/box.
6. Translate "translated_text" into natural, idiomatic English appropriate for manga/manhwa dialogue.
7. If there is no readable text in the image, return "regions": [].`;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (trimmedKey) {
    headers.Authorization = `Bearer ${trimmedKey}`;
  }
  if (providerId === 'openrouter') {
    headers['HTTP-Referer'] = window.location.origin;
    headers['X-Title'] = 'LingoLens Manga Translator';
  }

  let lastError = `No se pudo conectar con ${meta.shortName}.`;

  for (let i = 0; i < modelsToTry.length; i++) {
    if (externalSignal?.aborted) {
      throw new Error('Análisis cancelado por el usuario.');
    }

    const model = modelsToTry[i];
    onProgress?.(
      i === 0
        ? `Analizando con ${meta.shortName} (${model})...`
        : `Probando modelo Vision gratuito alternativo (${model})...`,
      Math.min(82, 30 + i * 12)
    );

    const body = {
      model,
      temperature: 0.1,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: prompt },
            {
              type: 'image_url',
              image_url: { url: preparedUrl },
            },
          ],
        },
      ],
    };

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    const onExternalAbort = () => controller.abort();
    externalSignal?.addEventListener('abort', onExternalAbort);

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      if (!response.ok) {
        let message = `Error de ${meta.shortName} (${response.status})`;
        try {
          const errJson = await response.json();
          if (errJson?.error?.message) {
            message = errJson.error.message;
          } else if (typeof errJson?.message === 'string') {
            message = errJson.message;
          }
        } catch {
          // ignore json parse error
        }

        lastError = message;

        // Auth error: stop immediately
        if (response.status === 401 || response.status === 403) {
          throw new Error(`API Key inválida de ${meta.shortName}: ${message}`);
        }

        // For OpenRouter, if a :free model is unavailable/rate-limited/saturated, auto-discover live free Vision models
        if (
          providerId === 'openrouter' &&
          (model.endsWith(':free') || discoveredFree) &&
          (response.status === 404 ||
            response.status === 400 ||
            response.status === 402 ||
            response.status === 429 ||
            response.status === 503)
        ) {
          if (!discoveredFree) {
            discoveredFree = true;
            const liveFree = await discoverOpenRouterFreeVisionModels();
            for (const m of liveFree) {
              if (!modelsToTry.includes(m)) modelsToTry.push(m);
            }
          }
          continue;
        }

        throw new Error(message);
      }

      onProgress?.('Procesando globos detectados...', 88);
      const data = await response.json();
      const content = data?.choices?.[0]?.message?.content;
      const rawText =
        typeof content === 'string'
          ? content
          : Array.isArray(content)
            ? content
                .map((part: { text?: string }) => part?.text || '')
                .join('\n')
            : '';

      if (!rawText.trim()) {
        lastError = `${meta.shortName} (${model}) no devolvió respuesta analizable.`;
        if (providerId === 'openrouter' && i < modelsToTry.length - 1) continue;
        throw new Error(lastError);
      }

      const parsed = extractJsonObject(rawText);

      const regions: TextRegion[] = (parsed.regions || [])
        .filter(
          (r) =>
            Array.isArray(r.box_2d) &&
            r.box_2d.length === 4 &&
            typeof r.translated_text === 'string' &&
            r.translated_text.trim().length > 0
        )
        .map((r, idx) => ({
          id: `ext-${idx + 1}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          box: normalizeBox(r.box_2d, sentW, sentH),
          originalText: (r.original_text || '').trim(),
          translatedText: r.translated_text.trim(),
          isSpeechBubble: r.is_speech_bubble !== false,
          fontScale: 1,
        }));

      return {
        detectedLanguage: parsed.detected_language || 'Auto',
        languageCode: parsed.language_code || 'auto',
        confidence: `${meta.shortName} (${model.split('/').pop()})`,
        engineUsed: 'external',
        regions,
      };
    } catch (err) {
      if (externalSignal?.aborted) {
        throw new Error('Análisis cancelado por el usuario.');
      }
      if (err instanceof DOMException && err.name === 'AbortError') {
        lastError = `${meta.shortName} (${model}) tardó demasiado (${REQUEST_TIMEOUT_MS / 1000}s).`;
        if (providerId === 'openrouter' && i < modelsToTry.length - 1) continue;
        throw new Error(lastError);
      }
      if (
        providerId === 'ollama' &&
        err instanceof TypeError &&
        /fetch/i.test(err.message)
      ) {
        throw new Error(
          'No se pudo conectar con Ollama local. Asegúrate de que Ollama esté corriendo con OLLAMA_ORIGINS=*.'
        );
      }
      if (err instanceof Error && err.message.startsWith('API Key inválida')) {
        throw err;
      }
      lastError = err instanceof Error ? err.message : lastError;
      if (providerId === 'openrouter' && i < modelsToTry.length - 1) continue;
      throw err;
    } finally {
      window.clearTimeout(timeoutId);
      externalSignal?.removeEventListener('abort', onExternalAbort);
    }
  }

  throw new Error(lastError);
}
