import { SimInvariantError } from "../kernel/errors.ts";
import type { Kernel } from "../kernel/kernel.ts";
import type { Command } from "./commands.ts";

/**
 * A pool of identical slots (threads, connections, servers) with a FIFO line of waiters.
 * A process takes a slot with `yield pool.acquire()` and gives it back with `release()`; it may keep the
 * slot while it calls another node (ADR 0003, gate G2).
 */
export class Pool {
  readonly #kernel: Kernel;
  readonly #capacity: number;
  #busy = 0;
  readonly #waiting: Array<() => void> = [];
  #head = 0;
  readonly #grantSlot = (resume: () => void): boolean => {
    if (this.#busy < this.#capacity) {
      this.#busy++;
      return true;
    }
    this.#waiting.push(resume);
    return false;
  };

  constructor(kernel: Kernel, capacity: number) {
    if (!Number.isInteger(capacity) || capacity < 1) {
      throw new RangeError(`capacity must be an integer >= 1, got ${capacity}`);
    }
    this.#kernel = kernel;
    this.#capacity = capacity;
  }

  /**
   * The command that takes a slot, waiting in line if none is free. The runtime calls the command's
   * `grant`: it takes a slot now (returns true) or queues the resume callback (returns false).
   */
  acquire(): Command {
    return { kind: "acquire", grant: this.#grantSlot };
  }

  /** Slots currently granted. */
  get busy(): number {
    return this.#busy;
  }

  get capacity(): number {
    return this.#capacity;
  }

  /** Number of processes waiting for a slot. After a run that drained, non-zero means processes are stuck; a run stopped by a time limit may legitimately leave a line. */
  get waiting(): number {
    return this.#waiting.length - this.#head;
  }

  /**
   * Free a slot; the next waiter gets it at the same simulated time, in FIFO order.
   * Contract: a process must release exactly once per granted acquire, before its `reply` (the reply ends
   * the generator, so nothing after it runs), also when it ends early; a slot that is never released
   * is leaked silently, so a drained run should end with `busy === 0`. The pool does not know which
   * process owns a slot.
   */
  release(): void {
    if (this.#busy < 1) throw new SimInvariantError("release without a granted acquire");
    if (this.#head < this.#waiting.length) {
      const resume = this.#waiting[this.#head] as () => void;
      this.#waiting[this.#head++] = undefined as unknown as () => void;
      if (this.#head > 1024 && this.#head * 2 > this.#waiting.length) {
        this.#waiting.splice(0, this.#head);
        this.#head = 0;
      }
      this.#kernel.schedule(0, resume);
    } else {
      this.#busy--;
    }
  }
}
