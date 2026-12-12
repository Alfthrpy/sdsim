import type { LabSpec } from "../content.ts";
import type { Edits, RunResult } from "./types.ts";
import type { RunMessage, RunRequest } from "./worker.ts";

/** Runs labs in one Web Worker, one run at a time, so the page never blocks while the engine works. */
export class LabRunner {
  private worker: Worker | null = null;
  private next = 1;
  private chain: Promise<unknown> = Promise.resolve();

  private get w(): Worker {
    this.worker ??= new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    return this.worker;
  }

  run(
    spec: LabSpec,
    edits: Edits,
    seeds: number[],
    onProgress?: (done: number) => void,
  ): Promise<RunResult> {
    const task = this.chain.then(
      () =>
        new Promise<RunResult>((resolve, reject) => {
          const id = this.next++;
          const w = this.w;
          const onMessage = (e: MessageEvent<RunMessage>): void => {
            const m = e.data;
            if (m.id !== id) return;
            if (m.type === "progress") onProgress?.(m.done);
            else {
              w.removeEventListener("message", onMessage);
              w.removeEventListener("error", onError);
              if (m.type === "done") resolve(m.result);
              else reject(new Error(m.message));
            }
          };
          const onError = (e: ErrorEvent): void => {
            w.removeEventListener("message", onMessage);
            w.removeEventListener("error", onError);
            this.worker?.terminate();
            this.worker = null;
            reject(new Error(e.message));
          };
          w.addEventListener("message", onMessage);
          w.addEventListener("error", onError);
          const req: RunRequest = { id, spec, edits: { ...edits }, seeds };
          w.postMessage(req);
        }),
    );
    this.chain = task.catch(() => undefined);
    return task;
  }

  dispose(): void {
    this.worker?.terminate();
    this.worker = null;
  }
}
