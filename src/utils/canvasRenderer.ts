import { FontPreset, RenderOptions, TextRegion } from '../types';

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) =>
    Math.max(0, Math.min(255, Math.round(n)))
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function getContrastTextColor(hexColor: string): string {
  const clean = hexColor.replace('#', '');
  if (clean.length !== 6) return '#111111';
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return '#111111';
  const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
  return luminance > 135 ? '#111111' : '#ffffff';
}

function getFontFamily(preset: FontPreset): string {
  switch (preset) {
    case 'manga':
      return '"Comic Neue", "Anime Ace", "Comic Sans MS", cursive, sans-serif';
    case 'comic':
      return '"Bangers", "Comic Neue", Impact, sans-serif';
    case 'clean':
    default:
      return '"Inter", system-ui, -apple-system, sans-serif';
  }
}

/**
 * Samples the perimeter pixels of a bounding box to determine the most likely
 * background color (typically white inside a manga speech bubble, or colored
 * for signs/captions) and chooses a high-contrast text color.
 */
function sampleBoxColors(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  imgW: number,
  imgH: number
): { bg: string; fg: string } {
  const sx = Math.max(0, Math.floor(x));
  const sy = Math.max(0, Math.floor(y));
  const sw = Math.max(1, Math.min(imgW - sx, Math.ceil(w)));
  const sh = Math.max(1, Math.min(imgH - sy, Math.ceil(h)));

  try {
    const data = ctx.getImageData(sx, sy, sw, sh).data;
    const samples: [number, number, number][] = [];

    const pushPixel = (px: number, py: number) => {
      const idx = (py * sw + px) * 4;
      samples.push([data[idx], data[idx + 1], data[idx + 2]]);
    };

    const stepX = Math.max(1, Math.floor(sw / 16));
    const stepY = Math.max(1, Math.floor(sh / 16));

    // Sample top & bottom borders
    for (let px = 0; px < sw; px += stepX) {
      pushPixel(px, 0);
      pushPixel(px, sh - 1);
    }
    // Sample left & right borders
    for (let py = 0; py < sh; py += stepY) {
      pushPixel(0, py);
      pushPixel(sw - 1, py);
    }

    if (samples.length === 0) {
      return { bg: '#ffffff', fg: '#111111' };
    }

    // Sort perimeter pixels by luminance and take the central band (median 50%)
    // so neither dark text/outlines nor stray highlights skew the bubble background color.
    const sorted = [...samples].sort(
      (a, b) => a[0] + a[1] + a[2] - (b[0] + b[1] + b[2])
    );
    const startIdx = Math.floor(sorted.length * 0.25);
    const endIdx = Math.max(startIdx + 1, Math.ceil(sorted.length * 0.75));
    const midSlice = sorted.slice(startIdx, endIdx);
    const avgR = Math.round(
      midSlice.reduce((s, p) => s + p[0], 0) / midSlice.length
    );
    const avgG = Math.round(
      midSlice.reduce((s, p) => s + p[1], 0) / midSlice.length
    );
    const avgB = Math.round(
      midSlice.reduce((s, p) => s + p[2], 0) / midSlice.length
    );

    // Snap near-white manga bubbles to pure white for crisp seamless blending
    const luminance = 0.299 * avgR + 0.587 * avgG + 0.114 * avgB;
    if (luminance > 218 && Math.abs(avgR - avgG) < 20 && Math.abs(avgG - avgB) < 20) {
      return { bg: '#ffffff', fg: '#111111' };
    }

    const bg = rgbToHex(avgR, avgG, avgB);
    const fg = luminance > 135 ? '#111111' : '#ffffff';
    return { bg, fg };
  } catch {
    return { bg: '#ffffff', fg: '#111111' };
  }
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const paragraphs = text.split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;

    let currentLine = words[0];
    for (let i = 1; i < words.length; i++) {
      const testLine = `${currentLine} ${words[i]}`;
      if (ctx.measureText(testLine).width <= maxWidth) {
        currentLine = testLine;
      } else {
        lines.push(currentLine);
        currentLine = words[i];
      }
    }
    lines.push(currentLine);
  }

  return lines;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export function renderTranslatedImage(
  canvas: HTMLCanvasElement,
  image: HTMLImageElement,
  regions: TextRegion[],
  options: RenderOptions,
  selectedRegionId?: string | null
): string[] {
  const width = image.naturalWidth;
  const height = image.naturalHeight;
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return [];

  // 1. Draw original image
  ctx.drawImage(image, 0, 0, width, height);

  const fontFamily = getFontFamily(options.fontPreset);
  const fontWeight = options.fontPreset === 'comic' ? '400' : '700';
  const sampledPalette: string[] = [];

  // 2. Render each visible region
  for (const region of regions) {
    if (region.hidden) continue;

    const x = (region.box.xmin / 1000) * width;
    const y = (region.box.ymin / 1000) * height;
    const w = ((region.box.xmax - region.box.xmin) / 1000) * width;
    const h = ((region.box.ymax - region.box.ymin) / 1000) * height;

    if (w < 4 || h < 4) continue;

    const sampled = sampleBoxColors(ctx, x, y, w, h, width, height);
    sampledPalette.push(sampled.bg);
    const bgColor = region.bgColor || sampled.bg;
    const textColor =
      region.textColor ||
      (region.bgColor ? getContrastTextColor(region.bgColor) : sampled.fg);

    // Determine mask shape: in 'auto' mode use a tight rounded rect that erases
    // original text cleanly inside the existing speech bubble without drawing a new bubble
    const effectiveShape =
      region.shape ||
      (options.maskShape === 'auto' ? 'rounded' : options.maskShape);

    // Erase ONLY the original text area tightly inside the existing bubble
    const expandX = Math.min(w * 0.03, 6);
    const expandY = Math.min(h * 0.03, 6);
    const mx = Math.max(0, x - expandX);
    const my = Math.max(0, y - expandY);
    const mw = Math.min(width - mx, w + expandX * 2);
    const mh = Math.min(height - my, h + expandY * 2);

    ctx.save();
    ctx.fillStyle = bgColor;
    if (effectiveShape === 'ellipse') {
      ctx.beginPath();
      ctx.ellipse(
        mx + mw / 2,
        my + mh / 2,
        mw * 0.5,
        mh * 0.5,
        0,
        0,
        Math.PI * 2
      );
      ctx.fill();
    } else {
      drawRoundedRect(ctx, mx, my, mw, mh, Math.min(mw, mh) * 0.22);
      ctx.fill();
    }
    ctx.restore();

    // Prepare translated text
    const rawText = region.translatedText.trim();
    if (!rawText) continue;
    const displayText = options.uppercase ? rawText.toUpperCase() : rawText;

    // Inner text box with padding
    const padRatio = effectiveShape === 'ellipse' ? Math.max(options.paddingRatio, 0.14) : options.paddingRatio;
    const innerW = Math.max(10, w * (1 - padRatio * 2));
    const innerH = Math.max(10, h * (1 - padRatio * 2));

    // Binary search best font size to fit innerW x innerH
    const minFont = Math.max(8, Math.round(Math.min(width, height) * 0.011));
    const maxFont = Math.max(minFont + 4, Math.min(72, Math.round(innerH * 0.55)));

    let low = minFont;
    let high = maxFont;
    let bestSize = minFont;
    let bestLines: string[] = [displayText];

    while (low <= high) {
      const mid = Math.floor((low + high) / 2);
      ctx.font = `${fontWeight} ${mid}px ${fontFamily}`;
      const lines = wrapText(ctx, displayText, innerW);
      const lineHeight = mid * 1.18;
      const totalH = lines.length * lineHeight;
      const widest = lines.reduce(
        (max, line) => Math.max(max, ctx.measureText(line).width),
        0
      );

      if (totalH <= innerH && widest <= innerW * 1.02) {
        bestSize = mid;
        bestLines = lines;
        low = mid + 1;
      } else {
        high = mid - 1;
      }
    }

    // Apply user & global font scale
    const scale = (region.fontScale ?? 1) * options.globalFontScale;
    const finalSize = Math.max(8, Math.round(bestSize * scale));
    ctx.font = `${fontWeight} ${finalSize}px ${fontFamily}`;
    const finalLines = wrapText(ctx, displayText, innerW * 1.05);
    const lineHeight = finalSize * 1.18;
    const totalTextH = finalLines.length * lineHeight;

    const centerX = x + w / 2;
    const startY = y + h / 2 - totalTextH / 2 + lineHeight / 2;

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = textColor;

    if (options.showStroke) {
      ctx.lineWidth = Math.max(2, finalSize * 0.14);
      ctx.strokeStyle = bgColor;
      ctx.lineJoin = 'round';
    }

    finalLines.forEach((line, i) => {
      const ly = startY + i * lineHeight;
      if (options.showStroke) {
        ctx.strokeText(line, centerX, ly);
      }
      ctx.fillText(line, centerX, ly);
    });
    ctx.restore();

    // Highlight selected region in edit mode
    if (selectedRegionId && region.id === selectedRegionId) {
      ctx.save();
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = Math.max(3, Math.round(Math.min(width, height) * 0.004));
      ctx.setLineDash([8, 5]);
      ctx.strokeRect(x, y, w, h);
      ctx.restore();
    }
  }

  return sampledPalette;
}

/**
 * Generates a downloadable side-by-side "Before / After" comparison PNG
 * matching the classic manga translator showcase layout.
 */
export function buildComparisonDataUrl(
  originalImage: HTMLImageElement,
  translatedCanvas: HTMLCanvasElement
): string {
  const w = originalImage.naturalWidth;
  const h = originalImage.naturalHeight;
  const gap = Math.max(16, Math.round(w * 0.03));
  const headerH = Math.max(48, Math.round(h * 0.08));
  const pad = Math.max(16, Math.round(w * 0.025));

  const out = document.createElement('canvas');
  out.width = w * 2 + gap + pad * 2;
  out.height = h + headerH + pad * 2;

  const ctx = out.getContext('2d');
  if (!ctx) return translatedCanvas.toDataURL('image/png');

  ctx.fillStyle = '#0f1117';
  ctx.fillRect(0, 0, out.width, out.height);

  // Headers
  const fontSize = Math.max(22, Math.round(headerH * 0.55));
  ctx.font = `700 ${fontSize}px "Space Grotesk", "Inter", sans-serif`;
  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('Before', pad + w / 2, pad + headerH / 2);
  ctx.fillText('After', pad + w + gap + w / 2, pad + headerH / 2);

  // Images
  ctx.drawImage(originalImage, pad, pad + headerH, w, h);
  ctx.drawImage(translatedCanvas, pad + w + gap, pad + headerH, w, h);

  return out.toDataURL('image/png');
}

export function loadImageElement(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('No se pudo cargar la imagen.'));
    img.src = url;
  });
}

export async function renderTranslatedWithColors(
  imageUrl: string,
  regions: TextRegion[],
  options: RenderOptions
): Promise<{ dataUrl: string; sampledColors: string[] }> {
  const img = await loadImageElement(imageUrl);
  const canvas = document.createElement('canvas');
  const sampledColors = renderTranslatedImage(canvas, img, regions, options, null);
  return { dataUrl: canvas.toDataURL('image/png'), sampledColors };
}

export async function renderTranslatedDataUrl(
  imageUrl: string,
  regions: TextRegion[],
  options: RenderOptions
): Promise<string> {
  const { dataUrl } = await renderTranslatedWithColors(imageUrl, regions, options);
  return dataUrl;
}
