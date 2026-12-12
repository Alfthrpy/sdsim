import { describe, expect, it } from "vitest";
import { concepts } from "../src/content.ts";
import { isRight, parseNum } from "../src/pages/Quiz.tsx";

describe("quiz answers", () => {
  it("reads numbers the Indonesian way", () => {
    expect(parseNum("6,6")).toBe(6.6);
    expect(parseNum("1.500")).toBe(1500);
    expect(parseNum("1.500,5")).toBe(1500.5);
    expect(parseNum(" 520 ")).toBe(520);
    expect(parseNum("")).toBeNull();
    expect(parseNum("abc")).toBeNull();
  });

  it("accepts every question's own answer key", () => {
    for (const c of concepts)
      for (const q of c.questions) {
        const key =
          q.type === "match"
            ? Object.fromEntries(q.pairs.map((_, i) => [i, i]))
            : q.type === "estimate"
              ? (q.answer.min + q.answer.max) / 2
              : q.answer;
        expect(isRight(q, key), q.id).toBe(true);
      }
  });

  it("counts 74 questions across the 8 concepts", () => {
    expect(concepts.length).toBe(8);
    expect(concepts.reduce((n, c) => n + c.questions.length, 0)).toBe(74);
  });
});
