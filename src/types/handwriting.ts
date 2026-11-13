export const RENDER_SCALE = 2;
export const ARTWORK_PADDING = 4;
export const ARTWORK_HORIZONTAL_PADDING = 0;
export const MAX_LETTER_SPACING = 80;
export const ARTWORK_SIZE = { width: 480, height: 360 } as const;

export interface RenderSettings {
  color: string;
  fontSize: number;
  letterSpacing: number;
  orientation: "horizontal" | "vertical";
  backgroundColor: string | null;
}
export interface RenderResult {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
}
export interface Glyph {
  image: HTMLImageElement;
  bounds: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
}
export const defaultSettings: Readonly<RenderSettings> = {
  color: "#293c35",
  fontSize: 160,
  letterSpacing: 16,
  orientation: "horizontal",
  backgroundColor: null,
};
