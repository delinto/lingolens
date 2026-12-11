import { AnalysisResult } from '../types';

/**
 * Generates a crisp synthetic Japanese manga page so the user can immediately
 * test the Before/After slider, bubble editor, and PNG export with one click.
 */
export function createSampleMangaPage(): {
  dataUrl: string;
  demoAnalysis: AnalysisResult;
} {
  const w = 720;
  const h = 960;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Paper background
  ctx.fillStyle = '#f8f8f6';
  ctx.fillRect(0, 0, w, h);

  // Outer manga border
  ctx.strokeStyle = '#111111';
  ctx.lineWidth = 6;
  ctx.strokeRect(24, 24, w - 48, h - 48);

  // Panel 1 (top)
  ctx.fillStyle = '#e5e7eb';
  ctx.fillRect(36, 36, w - 72, 410);
  ctx.strokeStyle = '#111111';
  ctx.lineWidth = 4;
  ctx.strokeRect(36, 36, w - 72, 410);

  // Dramatic speedlines in Panel 1
  ctx.save();
  ctx.beginPath();
  ctx.rect(36, 36, w - 72, 410);
  ctx.clip();
  ctx.strokeStyle = 'rgba(17,17,17,0.18)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 42; i++) {
    const angle = (i / 42) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(w / 2 + Math.cos(angle) * 110, 260 + Math.sin(angle) * 90);
    ctx.lineTo(w / 2 + Math.cos(angle) * 520, 260 + Math.sin(angle) * 420);
    ctx.stroke();
  }
  // Stylized character silhouette (straw hat hero)
  ctx.fillStyle = '#1f2937';
  ctx.beginPath();
  ctx.arc(w / 2, 290, 68, 0, Math.PI * 2);
  ctx.fill();
  // Hat brim
  ctx.fillStyle = '#facc15';
  ctx.strokeStyle = '#111111';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.ellipse(w / 2, 232, 92, 22, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  // Hat dome
  ctx.beginPath();
  ctx.arc(w / 2, 232, 52, Math.PI, 0);
  ctx.fill();
  ctx.stroke();
  // Hat ribbon
  ctx.fillStyle = '#dc2626';
  ctx.fillRect(w / 2 - 50, 218, 100, 12);
  // Big grin
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(w / 2, 304, 34, 0, Math.PI);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // Panel 2 (bottom left)
  ctx.fillStyle = '#f3f4f6';
  ctx.fillRect(36, 466, 320, 458);
  ctx.strokeStyle = '#111111';
  ctx.lineWidth = 4;
  ctx.strokeRect(36, 466, 320, 458);

  // Panel 3 (bottom right)
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(376, 466, 308, 458);
  ctx.strokeStyle = '#111111';
  ctx.lineWidth = 4;
  ctx.strokeRect(376, 466, 308, 458);

  // Helper to draw a manga speech bubble with vertical Japanese text
  const drawBubble = (
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    columns: string[]
  ) => {
    ctx.save();
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#111111';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#111111';
    ctx.font = '700 24px "Yu Gothic", "Meiryo", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const colGap = 30;
    const startX = cx + ((columns.length - 1) * colGap) / 2;

    columns.forEach((col, cIdx) => {
      const chars = [...col];
      const charGap = 27;
      const startY = cy - ((chars.length - 1) * charGap) / 2;
      chars.forEach((ch, rIdx) => {
        ctx.fillText(ch, startX - cIdx * colGap, startY + rIdx * charGap);
      });
    });
    ctx.restore();
  };

  // Bubble 1 (top left)
  drawBubble(145, 165, 88, 108, ['とてもよく', '眠れた！']);
  // Bubble 2 (top right)
  drawBubble(575, 165, 86, 105, ['ここは', 'どこだ！？']);
  // Bubble 3 (bottom left)
  drawBubble(196, 675, 118, 140, ['海で死ぬと', '思ったけど', '助かった！']);
  // Bubble 4 (bottom right)
  drawBubble(530, 695, 116, 132, ['さあ、新しい', '冒険の', '始まりだ！']);

  const demoAnalysis: AnalysisResult = {
    detectedLanguage: 'Japanese',
    languageCode: 'ja',
    confidence: '99% (Demo)',
    engineUsed: 'gemini',
    regions: [
      {
        id: 'demo-1',
        box: { ymin: 78, xmin: 92, ymax: 266, xmax: 310 },
        originalText: 'とてもよく眠れた！',
        translatedText: 'I slept so well!',
        isSpeechBubble: true,
        fontScale: 1,
      },
      {
        id: 'demo-2',
        box: { ymin: 78, xmin: 690, ymax: 266, xmax: 908 },
        originalText: 'ここはどこだ！？',
        translatedText: 'Where am I?!',
        isSpeechBubble: true,
        fontScale: 1,
      },
      {
        id: 'demo-3',
        box: { ymin: 575, xmin: 122, ymax: 830, xmax: 422 },
        originalText: '海で死ぬと思ったけど助かった！',
        translatedText: 'I thought I was going to die at sea, but I am saved!',
        isSpeechBubble: true,
        fontScale: 1,
      },
      {
        id: 'demo-4',
        box: { ymin: 600, xmin: 588, ymax: 845, xmax: 882 },
        originalText: 'さあ、新しい冒険の始まりだ！',
        translatedText: 'Now, a brand new adventure begins!',
        isSpeechBubble: true,
        fontScale: 1,
      },
    ],
  };

  return { dataUrl: canvas.toDataURL('image/png'), demoAnalysis };
}
