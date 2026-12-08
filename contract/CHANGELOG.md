# Contract changelog

## 0.1.0 (S-010 schema and fixtures, S-010b catalog; the `contract-v0.1.0` tag waits for the owner's go-ahead)

Not released. The 0.x line may break in a minor (PLAN 9.6). What this version defines:

- **Lab spec structure** (`lab-spec.schema.json`): the fields of `sdlab/docs/conventions/content-schema.md` section 5, unknown fields rejected everywhere.
- **Traffic owns key popularity** (ADR 0003 #3, PLAN R24): `traffic.keys` (integer, at least 1) and `traffic.skew` (number, 0 or more). The cache node no longer carries `keys` and `skew`; `cache.capacity_pct` is a percentage of `traffic.keys`.
- **Case and play fields** (docs/design/lab-flow.md, S-103): optional `case` (`story` required; `symptom`; `timeline: [{at_s, caption}]`; `observe: [node ids]`) and `play` (`speeds`, `default_speed`). The design called the first one `scenario`; it is `case` because `scenarios` already names the hidden catalog scenarios of diagnose mode.
- **Edge policies**: `{from, to, policies: [id | {id, params}]}`.
- **Scenario entries**: `{id, at_s, duration_s?, params?}`; parameters are defined by the scenario's descriptor.
- **Predicate arguments** (new, only `param-unchanged` and `param-range` are used by a real lab so far, so the other six are proposals): `has-node {type, min?}`, `has-edge {from, to}`, `node-between {node, from, to}`, `param-unchanged {node, param}`, `param-range {node, param, min?, max?}` (at least one bound), `count-le {type, max}`, `policy-present {from, to, policy}`, `no-spof {type}`.
- **Numeric edits**: in tune and diagnose mode every edit value (`reference_solution`, `wrong_answers[].edits`) is a number, as sdlab requires; build mode accepts any scalar.
- **Limits**: see `RULES.md` (rate 500, keys 1,000,000, skew 3, duration 120 minutes, times 3600 s).
- **Descriptor format** (`descriptor.schema.json`): component, policy and scenario entries with parameters (`number`, `integer`, `enum`, `boolean`; unit, range, default), metrics (id, unit, aggregates), honesty label (`modeled` needs evidence ids of kind V1, V3, V4 or V10; `illustrative` needs an assumption id `A-x`). Units: `fraction`, `ms`, `s`, `rps`, `count`, `percent`, `none`.

- **Indonesian strings** (`i18n/id.yaml`, S-013): one flat map of keys to strings. A key has the shape of a descriptor `label_key` (`component.cache`, `param.capacity-pct`, `metric.cache-hit-ratio`); ids with underscores are written with hyphens. Groups: `ui.*` (flow chrome, grading result, hints, errors), `state.*` (ok, strained, failing), `honesty.*`, `component.*` (all 12 of MP 4.3), `param.*` and `traffic.*` (those of the four lab specs in sdlab today), `policy.*`, `scenario.*`, `metric.*` (MP 4.5 plus `latency_ms` and `node_status`), `aggregate.*`, `unit.*`, and `mechanism.*` (generic one-line templates with `{node}`, `{other}` and metric placeholders). Adding a key is a minor change; renaming or removing one is a major change once 1.0.0 is out (a key is referenced by descriptors and by the UI). Units `fraction`, `count` and `none` have no key: a fraction is shown as a percentage and the other two show no unit.
- **Keys for `service` and `api-server`** (S-022): `component.service` (+ `.description`), `param.servers`, `param.service-cv`, `param.queue-limit`, `param.discipline`, `param.downstream` (some with `.description`). Added only; nothing renamed.
- **Keys for `cache`** (S-024): `param.hit-ms`, `param.coalesce` (both with `.description`). Added only.

- **The catalog** (`catalog.json`, S-010b): the descriptors of `curated` in `packages/components` (client, db, service, api-server, cache), sorted by id, with empty `policies` and `scenarios` lists (scenario injectors come with S-030a, edge policies with S-023b). It is generated: `npm run catalog` rewrites it, `npm test` fails when it differs from the descriptors. Checks: S01 (valid descriptors, unique ids, a changelog entry for the version), L01, S05 (evidence ids are titles of validation tests), S06 (sources exist in the sdlab registry, run when the registry is at hand), S02 (semver guard against the previous release, see `RULES.md`), and for lab specs C03 and C04 on nodes and allowed edits (`checkLabAgainstCatalog`). Metric ids, scenario ids and policy ids of a lab spec are **not** checked yet (S-108, S-030a).

### What `sdlab` has to do before it vendors 0.1.0 (proposals, PLAN 10.4)

1. Move `keys` and `skew` from the cache node to `traffic` in `caching-basics/lab.yaml` and in content-schema section 5 and the lab template.
2. Accept `case` and `play` in its validator (it rejects them as unknown fields today).
3. Tighten what the schema already checks and sdlab does not, or sdlab will fail the specs it accepts today once it vendors the schema: unknown fields in `topology`, edge mappings, `traffic`, schedule items and edits; node parameter value types; `traffic.keys` and `traffic.skew`; upper bounds; negative times; the shape of node types, concept ids and metric ids; palette items; predicate arguments; an empty `scenarios` list in tune mode and an empty `allowed_edits` list in build mode; `targets` that is not a list. The list is the `differs` cases in `contract/fixtures/cases.yaml`; `python contract/scripts/check_against_sdlab.py ../sdlab` prints it.
4. Quote words that YAML 1.1 reads as booleans if they are meant as text (`no`, `on`, `y`).
5. `traffic.schedule` is a list of **steps**: from `at_s` the rate is `rate` until the next entry (the engine does not interpolate, S-023a). A lab that wants a ramp writes several steps. Entries with the same `at_s` are allowed and the last one wins. Defaults when `traffic` omits a field: `read_share` 1, `keys` 1000, `skew` 0.

### Not enforced by 0.1.0

The schema alone does not enforce the move of `keys` and `skew` off the cache node (node `params` accept any scalar); the catalog check C04 does: `checkLabAgainstCatalog` refuses `keys` and `skew` on a cache node, and any parameter a component does not declare (`cores`, `index_count`). The metric `node_status` (S-103) is a derived series defined with the descriptors in S-010b, not in this schema.
