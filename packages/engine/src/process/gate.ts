import type { Kernel } from "../kernel/kernel.ts";
import type { Command } from "./commands.ts";

/**
 * A wait point many processes can park on and one process can open: the engine's single-flight primitive.
 * `yield gate.wait()` parks the process; `gate.open()` resumes every parked process, in the order they
 * waited, each as its own event at the current simulated time (so a resumed process never runs inside the
 * step of the process that opened the gate). A gate stays usable after it opened: later waiters park again
 * until the next `open()`.
 *
 * A gate carries no value. The opener leaves the answer where the waiters can read it (a variable in the
 * behavior) before it opens.
 */
export class Gate {
  readonly #kernel: Kernel;
  #parked: Array<() => void> = [];
  readonly #park = (resume: () => void): boolean => {
    this.#parked.push(resume);
    return false;
  };

  constructor(kernel: Kernel) {
    this.#kernel = kernel;
  }

  /** The command that parks the calling process until the next `open()`. */
  wait(): Command {
    return { kind: "acquire", grant: this.#park };
  }

  /** Resume every parked process, in the order they parked. */
  open(): void {
    const parked = this.#parked;
    this.#parked = [];
    for (const resume of parked) this.#kernel.schedule(0, resume);
  }

  /** Processes parked now. After a run that drained, non-zero means they are stuck for good. */
  get waiting(): number {
    return this.#parked.length;
  }
}
