/** One finding about a descriptor or a parameter set, in the shape of PLAN 9.5. */
export interface Problem {
  /** Check id: C03 (type id unknown), C04 (value outside the catalog), C13 (unknown parameter, node or edge end), D01-D09 (descriptor self-consistency, contract/RULES.md). */
  readonly rule: string;
  /** Where, as a path such as `parameters[1].default` or `params.servers`. */
  readonly path: string;
  readonly message: string;
}

/** A registry or network call failed; `problems` lists every finding, not only the first. */
export class RegistryError extends Error {
  readonly problems: readonly Problem[];

  constructor(subject: string, problems: readonly Problem[]) {
    super(`${subject}: ${problems.map((p) => `${p.path}: ${p.message} (${p.rule})`).join("; ")}`);
    this.name = "RegistryError";
    this.problems = problems;
  }
}
