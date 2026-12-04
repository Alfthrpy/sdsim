#!/usr/bin/env python3
"""Check that contract/i18n/id.yaml labels everything the lab specs of sdlab use.

  python contract/scripts/check_i18n_against_sdlab.py ../sdlab

Reads content/concepts/*/lab.yaml and content/incidents/*.lab.yaml and lists every node type, node
parameter, text-valued parameter, allowed edit, palette type, scenario, policy, metric, aggregate, operator and
traffic field that has no key in id.yaml. Parameters of scenarios and policies are not
collected yet. Prints one line per lab, then the missing keys. Exit status 1 when a key is missing or a spec
cannot be read. Needs PyYAML and a checkout of sdlab. Not run in CI (sdsim's CI has no sdlab checkout); S-053 runs
the drift check with it.
"""
import sys
from pathlib import Path

import yaml

HERE = Path(__file__).resolve().parent.parent
SDLAB = Path(sys.argv[1] if len(sys.argv) > 1 else "../sdlab").resolve()

OPS = {"<=": "le", ">=": "ge", "<": "lt", ">": "gt"}
# `keys` and `skew` still sit on the cache node in sdlab until R24 moves them to `traffic`.
LEGACY_NODE_PARAMS = {"keys": "traffic.keys", "skew": "traffic.skew"}


def kebab(name):
    return str(name).replace("_", "-")


def needs(spec):
    out = set()
    for node in spec.get("topology", {}).get("nodes", []):
        out.add(f"component.{node['type']}")
        for name, value in (node.get("params") or {}).items():
            out.add(LEGACY_NODE_PARAMS.get(name, f"param.{kebab(name)}"))
            if isinstance(value, str):
                out.add(f"value.{kebab(value)}")
    for edge in spec.get("topology", {}).get("edges", []):
        if isinstance(edge, dict):
            for policy in edge.get("policies") or []:
                out.add(f"policy.{policy if isinstance(policy, str) else policy['id']}")
    for name in (spec.get("traffic") or {}):
        if name in ("keys", "skew", "read_share"):
            out.add(f"traffic.{kebab(name)}")
    out.add("traffic.rate")
    for scenario in spec.get("scenarios", []) or []:
        sid = scenario if isinstance(scenario, str) else scenario.get("id")
        if sid:
            out.add(f"scenario.{sid}")
    for edit in spec.get("allowed_edits", []) or []:
        out.add(LEGACY_NODE_PARAMS.get(edit["param"], f"param.{kebab(edit['param'])}"))
    for item in spec.get("palette", []) or []:
        out.add(f"component.{item['type']}")
    for target in spec.get("targets", []) or []:
        out.add(f"metric.{kebab(target['metric'])}")
        out.add(f"aggregate.{target['aggregate']}")
        if target["op"] in OPS:
            out.add(f"ui.check.op-{OPS[target['op']]}")
    return out


def main():
    labels = yaml.safe_load((HERE / "i18n" / "id.yaml").read_text(encoding="utf-8"))
    files = sorted((SDLAB / "content" / "concepts").glob("*/lab.yaml")) + sorted(
        (SDLAB / "content" / "incidents").glob("*.lab.yaml")
    )
    if not files:
        print(f"no lab specs under {SDLAB}")
        return 1
    missing = {}
    skipped = 0
    for path in files:
        try:
            spec = yaml.safe_load(path.read_text(encoding="utf-8"))
            wanted = needs(spec)
        except (yaml.YAMLError, AttributeError, KeyError, TypeError) as exc:
            print(f"SKIPPED {path.relative_to(SDLAB)}: {exc!r}")
            skipped += 1
            continue
        lab = spec.get("id", path.name)
        absent = sorted(k for k in wanted if k not in labels)
        for key in absent:
            missing.setdefault(key, []).append(lab)
        print(f"{lab}: {len(wanted)} keys needed, {len(absent)} missing")
    for key, labs in sorted(missing.items()):
        print(f"MISSING {key}  (used by {', '.join(labs)})")
    print(f"{len(files)} lab specs, {skipped} skipped, {len(missing)} missing keys")
    return 1 if missing or skipped else 0


if __name__ == "__main__":
    sys.exit(main())
