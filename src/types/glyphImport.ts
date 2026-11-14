export interface ImportLayer {
  id: number;
  order: number;
  originalName: string;
  character: string;
  groupPath: string;
  hidden: boolean;
  left: number;
  top: number;
  width: number;
  height: number;
  selected: boolean;
  excluded: boolean;
  skipped?: string;
  error?: string;
  preview?: string;
}
export interface AnalyzedLayer extends ImportLayer {
  ready: boolean;
  duplicate: boolean;
  filename: string;
  status: "Ready" | "Needs Review" | "Skipped" | "Error";
}
export type WorkerReply =
  | { type: "layer"; layer: ImportLayer; thumbnail?: Blob }
  | { type: "done"; width: number; height: number }
  | { type: "error"; message: string }
  | { type: "png"; requestId: number; blob?: Blob; error?: string };
