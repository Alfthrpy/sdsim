import { describe, expect, test } from "vitest";
import { Gate, hold, Kernel, spawn, type Process } from "../src/index.ts";

describe("Gate", () => {
  test("parks processes until it opens, then resumes them in the order they waited, at the opening time", () => {
    const kernel = new Kernel();
    const gate = new Gate(kernel);
    const woke: Array<[string, number]> = [];
    const waiter = (name: string, at: number): Process =>
      (function* () {
        yield hold(at);
        yield gate.wait();
        woke.push([name, kernel.now]);
      })();
    spawn(kernel, waiter("a", 1));
    spawn(kernel, waiter("b", 2));
    spawn(kernel, waiter("c", 2));
    spawn(
      kernel,
      (function* (): Process {
        yield hold(5);
        expect(gate.waiting).toBe(3);
        gate.open();
        expect(gate.waiting).toBe(0);
        woke.push(["opener", kernel.now]);
      })(),
    );
    kernel.run();
    // the opener finishes its own step first: nobody runs inside the step that opened the gate
    expect(woke).toEqual([
      ["opener", 5],
      ["a", 5],
      ["b", 5],
      ["c", 5],
    ]);
  });

  test("is reusable: a process that waits after an opening parks until the next one", () => {
    const kernel = new Kernel();
    const gate = new Gate(kernel);
    const woke: number[] = [];
    spawn(
      kernel,
      (function* (): Process {
        yield hold(1);
        gate.open(); // nobody is parked: nothing happens
        yield hold(1);
        yield gate.wait();
        woke.push(kernel.now);
      })(),
    );
    spawn(
      kernel,
      (function* (): Process {
        yield hold(4);
        gate.open();
      })(),
    );
    kernel.run();
    expect(woke).toEqual([4]);
  });

  test("a process that is never released shows as waiting after the run drained", () => {
    const kernel = new Kernel();
    const gate = new Gate(kernel);
    spawn(
      kernel,
      (function* (): Process {
        yield gate.wait();
      })(),
    );
    kernel.run();
    expect(gate.waiting).toBe(1);
  });
});
