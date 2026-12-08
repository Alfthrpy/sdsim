// Spike A throughput measurement (A4). Run: node packages/engine/bench/bench.ts
// Lives outside src/ because it reads the wall clock, which the engine must never do.
import {
  Kernel,
  Recorder,
  RunSession,
  runMMcCallbacks,
  runMMcProcesses,
  type MMcConfig,
} from "../src/index.ts";

const config: MMcConfig = { lambda: 3.2, mu: 1, servers: 4, customers: 1_000_000, seed: 1 };

function measure(name: string, run: (c: MMcConfig) => { events: number }): void {
  run({ ...config, customers: 100_000 }); // warm-up for the JIT
  const rates: number[] = [];
  let perCustomer = 0;
  for (let i = 0; i < 5; i++) {
    const start = performance.now();
    const { events } = run(config);
    rates.push(events / ((performance.now() - start) / 1000));
    perCustomer = events / config.customers;
  }
  rates.sort((a, b) => a - b);
  const m = (r: number): string => (r / 1e6).toFixed(2);
  console.log(
    `${name}: ${perCustomer.toFixed(2)} events/customer, median ${m(rates[2] as number)} M events/s = ${m((rates[2] as number) / perCustomer)} M customers/s (min ${m(rates[0] as number)}, max ${m(rates[4] as number)})`,
  );
}

console.log(`node ${process.version}, ${config.customers} customers, M/M/4 rho 0.8`);
measure("callbacks", runMMcCallbacks);
measure("processes", runMMcProcesses);

// Kernel only: 1000 events always pending, each schedules its successor; no RNG, no model code.
function kernelOnly(): void {
  const total = 5_000_000;
  const rates: number[] = [];
  for (let round = 0; round < 6; round++) {
    const kernel = new Kernel();
    let scheduled = 0;
    const step = (): void => {
      if (scheduled < total) kernel.schedule(1 + (scheduled++ % 7), step);
    };
    for (let i = 0; i < 1000; i++) kernel.schedule(i % 7, step);
    const start = performance.now();
    kernel.run();
    if (round > 0) rates.push(kernel.eventsProcessed / ((performance.now() - start) / 1000));
  }
  rates.sort((a, b) => a - b);
  console.log(
    `kernel only: median ${((rates[2] as number) / 1e6).toFixed(2)} M events/s (min ${((rates[0] as number) / 1e6).toFixed(2)}, max ${((rates[4] as number) / 1e6).toFixed(2)})`,
  );
}
kernelOnly();

// The same loop through RunSession (50 000-event slices): shows that slicing and progress messages cost
// nothing measurable. The two loops differ in closure shape, so only "no slower" can be read from the numbers.
function sessionOverhead(): void {
  const total = 5_000_000;
  const rates: number[] = [];
  for (let round = 0; round < 6; round++) {
    const kernel = new Kernel();
    let scheduled = 0;
    const step = (): void => {
      if (scheduled < total) kernel.schedule(1 + (scheduled++ % 7), step);
    };
    for (let i = 0; i < 1000; i++) kernel.schedule(i % 7, step);
    const session = new RunSession<null, never, null, null>(
      () => ({
        kernel,
        endTime: Infinity,
        snapshot: () => null,
        result: () => null,
        leaks: () => [],
      }),
      () => {},
      { eventBudget: 10_000_000 },
    );
    session.handle({ type: "init", spec: null, seed: 1 });
    const start = performance.now();
    session.runToEnd("skip");
    if (round > 0) rates.push(kernel.eventsProcessed / ((performance.now() - start) / 1000));
  }
  rates.sort((a, b) => a - b);
  console.log(
    `kernel through RunSession: median ${((rates[2] as number) / 1e6).toFixed(2)} M events/s (min ${((rates[0] as number) / 1e6).toFixed(2)}, max ${((rates[4] as number) / 1e6).toFixed(2)})`,
  );
}
sessionOverhead();

// What recording costs per request: a logical offer and finish, a node arrive and finish, and the two
// gauge updates a pool-backed component makes (busy, queue length). Timestamps are precomputed.
function recordingCost(): void {
  const total = 2_000_000;
  const times = Array.from({ length: total }, (_, i) => i * 0.001);
  const rates: number[] = [];
  for (let round = 0; round < 4; round++) {
    const recorder = new Recorder(1);
    const node = recorder.node("n", 4);
    const start = performance.now();
    for (let i = 0; i < total; i++) {
      const t = times[i] as number;
      recorder.logical.offer(t);
      node.arrive(t);
      node.queueLength.set(t, i & 3);
      node.busy.set(t, 1 + (i & 3));
      node.finish(t, 0.005 + (i & 7) * 0.001, "ok");
      recorder.logical.finish(t, 0.006, "ok");
    }
    if (round > 0) rates.push(((performance.now() - start) * 1e6) / total);
  }
  rates.sort((a, b) => a - b);
  console.log(
    `recording one request: median ${(rates[1] as number).toFixed(0)} ns (min ${(rates[0] as number).toFixed(0)}, max ${(rates[2] as number).toFixed(0)})`,
  );
}
recordingCost();
