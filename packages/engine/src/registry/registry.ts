import type { ComponentModule } from "./descriptor.ts";
import { checkDescriptor } from "./check.ts";
import { RegistryError } from "./problems.ts";

/**
 * `curated`: in the list the contract catalog is generated from (honesty label backed by evidence tests).
 * Only the code that builds that list (`packages/components`) may pass it; the registry cannot check this.
 * `unverified`: registered from outside that list, such as a sandbox component; it never reaches the
 * catalog and reports show it as such (ADR 0003 #1, PLAN 9.3).
 */
export type Trust = "curated" | "unverified";

export interface RegistryEntry {
  readonly module: ComponentModule;
  readonly trust: Trust;
}

/** Component types by id. The engine knows no concrete component; everything it can build is in here. */
export class Registry {
  readonly #entries = new Map<string, RegistryEntry>();

  /** Add a component. Throws `RegistryError` if its descriptor is inconsistent or its id is taken. */
  register(module: ComponentModule, trust: Trust = "unverified"): void {
    const problems = checkDescriptor(module.descriptor);
    if (this.#entries.has(module.descriptor.id)) {
      problems.push({
        rule: "D06",
        path: "id",
        message: `"${module.descriptor.id}" is already registered`,
      });
    }
    if (problems.length > 0)
      throw new RegistryError(`descriptor "${module.descriptor.id}"`, problems);
    this.#entries.set(module.descriptor.id, { module, trust });
  }

  get(id: string): RegistryEntry | undefined {
    return this.#entries.get(id);
  }

  /** Entries in registration order. */
  list(): readonly RegistryEntry[] {
    return [...this.#entries.values()];
  }
}
