/// <reference lib="webworker" />
import type { LabSpec } from "../content.ts";
import { runLab, type Edits } from "./sim.ts";

export interface RunRequest {
  id: number;
  spec: LabSpec;
  edits: Edits;
  seeds: number[];
}

export type RunMessage =
  | { id: number; type: "progress"; done: number }
  | { id: number; type: "done"; result: ReturnType<typeof runLab> }
  | { id: number; type: "error"; message: string };

const post = (m: RunMessage): void =>
  (self as unknown as DedicatedWorkerGlobalScope).postMessage(m);

self.onmessage = (e: MessageEvent<RunRequest>): void => {
  const { id, spec, edits, seeds } = e.data;
  try {
    const result = runLab(spec, edits, seeds, (done) => post({ id, type: "progress", done }));
    post({ id, type: "done", result });
  } catch (err) {
    post({ id, type: "error", message: err instanceof Error ? err.message : String(err) });
  }
};
