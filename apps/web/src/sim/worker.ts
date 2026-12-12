// The Worker entry: the only simulation file that touches postMessage. Each seed is one engine RunSession
// (init, edit, run in skip mode), stepped one slice at a time so that a newer request can supersede it.
import { RunSession, type FromEngine } from "@sdsim/engine";
import { factory } from "./model.ts";
import type { Edit, FromWorker, LabSpec, Recording, ToWorker } from "./types.ts";

const scope = self as unknown as {
  postMessage(message: FromWorker): void;
  onmessage: ((event: MessageEvent<ToWorker>) => void) | null;
};

let latest = 0;
const yieldToInbox = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

async function runSeed(
  id: number,
  spec: LabSpec,
  edits: readonly Edit[],
  seed: number,
): Promise<Recording | "superseded"> {
  let outcome: FromEngine<null, Recording> | undefined;
  const session = new RunSession<LabSpec, Edit, null, Recording>(factory, (message) => {
    if (message.type === "result" || message.type === "error") outcome = message;
  });
  session.handle({ type: "init", spec, seed });
  if (edits.length > 0) session.handle({ type: "edit", changes: edits });
  if (outcome?.type === "error") throw new RunError(outcome.kind, outcome.message ?? "");
  session.handle({ type: "run", mode: "skip" });
  while (session.step()) {
    await yieldToInbox();
    if (latest !== id) {
      session.handle({ type: "cancel" });
      return "superseded";
    }
  }
  const done = outcome as FromEngine<null, Recording> | undefined;
  if (done?.type === "error") throw new RunError(done.kind, done.message ?? "");
  if (done?.type !== "result") throw new RunError("failed", "the run ended without a result");
  if (done.status === "budget_exceeded" || done.result === undefined)
    throw new RunError("budget", "event budget exceeded");
  return done.result;
}

class RunError extends Error {
  constructor(
    readonly kind: string,
    message: string,
  ) {
    super(message);
  }
}

scope.onmessage = async (event) => {
  const message = event.data;
  if (message?.type !== "run") return;
  const { id, spec, edits, seeds } = message;
  latest = id;
  try {
    for (const seed of seeds) {
      const recording = await runSeed(id, spec, edits, seed);
      if (recording === "superseded") return;
      scope.postMessage({ type: "seed", id, recording });
    }
    scope.postMessage({ type: "done", id });
  } catch (error) {
    const kind = error instanceof RunError ? error.kind : "failed";
    scope.postMessage({ type: "error", id, kind, message: String((error as Error)?.message) });
  }
};
