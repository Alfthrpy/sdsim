import { describe, expect, it } from "vitest";
import { conceptById } from "../src/content.ts";
import { engineParams, labPassed, rulesHold, runLab } from "../src/lab/sim.ts";

const lab = conceptById("single-machine-limits")?.lab;
const SEEDS = [1, 2, 3, 4, 5];

describe("single-machine-limits lab on the real engine", () => {
  it("is the one Unit 0 lab the web app runs", () => {
    expect(lab).not.toBeNull();
    expect(conceptById("indexes-query-basics")?.lab).toBeNull();
    expect(conceptById("connection-pooling")?.lab).toBeNull();
  });

  it("maps the lab's cores to the db's slots", () => {
    if (!lab) throw new Error("no lab");
    const db = engineParams(lab, { "db.cores": 12 }).find((n) => n.id === "db");
    expect(db?.params["pool"]).toBe(12);
    expect(db?.params["cores"]).toBeUndefined();
  });

  it("passes the reference solution on every graded seed", () => {
    if (!lab) throw new Error("no lab");
    const edits = Object.fromEntries(
      lab.reference_solution.map((e) => [`${e.node}.${e.param}`, e.value]),
    );
    const r = runLab(lab, edits, SEEDS);
    expect(r.passed).toBe(SEEDS.length);
    expect(labPassed(lab, r, SEEDS.length)).toBe(true);
    expect(r.play.seconds).toBe(600);
    expect(r.play.bins.util.length).toBe(120);
  });

  it("fails each wrong answer of the spec", () => {
    if (!lab) throw new Error("no lab");
    for (const wrong of lab.wrong_answers) {
      const edits = Object.fromEntries(wrong.edits.map((e) => [`${e.node}.${e.param}`, e.value]));
      const r = runLab(lab, edits, SEEDS);
      expect(labPassed(lab, r, SEEDS.length), JSON.stringify(edits)).toBe(false);
    }
  });

  it("fails 64 cores on the budget rule alone", () => {
    if (!lab) throw new Error("no lab");
    expect(rulesHold(lab, { "db.cores": 64 }).every((x) => x.pass)).toBe(false);
    expect(rulesHold(lab, { "db.cores": 16 }).every((x) => x.pass)).toBe(true);
  });
});
