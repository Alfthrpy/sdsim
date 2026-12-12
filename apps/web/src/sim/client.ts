// The page's side of the Worker bridge: one Worker per page, one request at a time (a new request
// supersedes the one in flight, whose answers are ignored).
import type { Edit, FromWorker, LabSpec, Recording } from "./types.ts";

export class SimError extends Error {
  constructor(
    readonly kind: string,
    message: string,
  ) {
    super(message);
  }
}

let worker: Worker | undefined;
let next = 0;

function getWorker(): Worker {
  worker ??= new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  return worker;
}

export function workersSupported(): boolean {
  return typeof Worker !== "undefined";
}

/** Runs `seeds` of the lab with `edits`; `onSeed` sees each recording as it comes. */
export function simulate(
  spec: LabSpec,
  edits: readonly Edit[],
  seeds: readonly number[],
  onSeed?: (recording: Recording, index: number) => void,
): Promise<Recording[]> {
  const id = ++next;
  const w = getWorker();
  return new Promise((resolve, reject) => {
    const out: Recording[] = [];
    const listen = (event: MessageEvent<FromWorker>): void => {
      const m = event.data;
      if (m.id !== id) {
        if (next !== id) w.removeEventListener("message", listen);
        return;
      }
      if (m.type === "seed") {
        out.push(m.recording);
        onSeed?.(m.recording, out.length - 1);
      } else {
        w.removeEventListener("message", listen);
        if (m.type === "done") resolve(out);
        else reject(new SimError(m.kind, m.message));
      }
    };
    w.addEventListener("message", listen);
    w.postMessage({ type: "run", id, spec, edits, seeds });
  });
}
