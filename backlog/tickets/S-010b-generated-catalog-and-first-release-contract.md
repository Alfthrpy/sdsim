---
id: S-010b
title: "Generated catalog and first release (contract-v0.1.0)"
milestone: S2
type: contract
owner: agent
review: agent
status: in-progress
priority: high
depends_on: [S-010, S-022, S-023a, S-024, S-025a]
estimate: 1
outputs:
  - contract/
---

## Context

Part of the MVP path (BG1 + BG2, "early access"). Source row: `docs/PLAN.md` section 8.3, ticket S-010b. The PLAN row is the spec; expand this ticket's Tasks when it is claimed, and split it if it will not fit one session.

## Tasks

contract/build.ts builds catalog.json from curated descriptors (committed), changelog, checks S01, S02, S05, S06; tag contract-v0.1.0.

## Done criteria

- [ ] The PLAN row's outputs exist and behave as described above
- [ ] Definition of done in `docs/PLAN.md` section 9.7 is met
- [ ] `python scripts/validate.py` passes

## Notes

**Result.** `contract/catalog.json` (generated from `curated`: api-server, cache, client, db, service; no policies or scenarios yet), `contract/src/catalog.ts` (`buildCatalog`, `checkCatalog` = S01, L01, S05, S06; `checkSemver`/`breakingChanges` = S02; `checkLabAgainstCatalog` = C03 and C04 for nodes and allowed edits), `contract/test/catalog.test.ts`, CHANGELOG, RULES, README.

**Deviations from the ticket text, and why**
- There is no `contract/build.ts`. The plain Node CLI cannot import the schemas yet (JSON imports without attributes, see the contract README), so the build is a Vitest file snapshot: `npm run catalog` rewrites `catalog.json` (`vitest -u`), and `npm test` fails when the committed file differs from what the descriptors generate. That is the CI check.
- **The tag `contract-v0.1.0` is not pushed.** A release is an outward action that needs the owner's go-ahead (AGENTS golden rule 9); S-012 (release workflow) also does not exist yet. To release: `git tag contract-v0.1.0 && git push origin contract-v0.1.0` on main after this PR merges. The CHANGELOG heading says so.
- S02 needs the previous release's catalog. With no earlier tag there is nothing to diff, so it is unit-tested on synthetic catalogs only and enforced only from 1.0.0 (PLAN 9.6); S-012 supplies the previous catalog.
- S06 is implemented but runs only when a registry id set is given; no descriptor lists `sources` yet, so it is not run against sdlab.
- C03 and C04 on a lab spec are included (RULES said "catalog (S-010b)"), for node types, node parameters and allowed edits. Metric, scenario and policy ids are not checked: S-108 and S-030a. The checksum (C11) is tested as a property (any content change changes it); no checksum field is stored in `catalog.json` yet, it belongs to the release tooling (S-012).

**For sdlab:** with the catalog, `caching-basics/lab.yaml` as it is today fails C04 (`keys` and `skew` on the cache node); the fixture with them under `traffic` passes. Labs using `cores` or `index_count` fail C04 (OD-5).
