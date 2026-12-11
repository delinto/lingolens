export type EngineMode = 'gemini' | 'local' | 'external';

export type AppSection = 'gemini' | 'external' | 'rename';

export type ExternalProviderId =
  | 'openrouter'
  | 'groq'
  | 'mistral'
  | 'openai'
  | 'ollama';

export type ViewMode = 'slider' | 'side-by-side' | 'edit';

export type FontPreset = 'manga' | 'comic' | 'clean';

export type MaskShape = 'auto' | 'ellipse' | 'rounded';

export type BatchItemStatus = 'idle' | 'analyzing' | 'done' | 'error';

export interface BoundingBox {
  /** Normalized 0..1000 coordinates */
  ymin: number;
  xmin: number;
  ymax: number;
  xmax: number;
}

export interface TextRegion {
  id: string;
  box: BoundingBox;
  originalText: string;
  translatedText: string;
  isSpeechBubble: boolean;
  /** Optional user overrides */
  fontScale?: number;
  bgColor?: string;
  textColor?: string;
  shape?: 'ellipse' | 'rounded';
  hidden?: boolean;
}

export interface AnalysisResult {
  detectedLanguage: string;
  languageCode: string;
  confidence: string;
  engineUsed: EngineMode;
  regions: TextRegion[];
}

export interface RenderOptions {
  fontPreset: FontPreset;
  uppercase: boolean;
  maskShape: MaskShape;
  paddingRatio: number;
  globalFontScale: number;
  showStroke: boolean;
}

export interface BatchImageItem {
  id: string;
  name: string;
  originalUrl: string;
  width: number;
  height: number;
  status: BatchItemStatus;
  analysis: AnalysisResult | null;
  regions: TextRegion[];
  translatedUrl: string | null;
  sampledColors?: string[];
  error?: string;
}
