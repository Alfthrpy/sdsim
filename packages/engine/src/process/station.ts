import type { Kernel } from "../kernel/kernel.ts";
import { hold, type Process } from "./commands.ts";
import { Pool } from "./pool.ts";

/**
 * A queue in front of `servers` identical servers, each serving one request at a time: the M/M/c box.
 * `serve` takes a server, works for one sampled service time, and gives the server back. Use a bare
 * `Pool` instead when the slot must stay held across a call to another node.
 */
export class Station {
  readonly pool: Pool;
  readonly #sample: () => number;

  constructor(kernel: Kernel, servers: number, sample: () => number) {
    this.pool = new Pool(kernel, servers);
    this.#sample = sample;
  }

  /** Wait for a server, work for one service time, release. Use as `yield* station.serve()`. */
  *serve(): Process {
    yield this.pool.acquire();
    yield hold(this.#sample());
    this.pool.release();
  }
}
