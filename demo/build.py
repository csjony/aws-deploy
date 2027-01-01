"""Builds the demo page from the Terraform code and the checks CI just ran on it.

    python3 demo/build.py <out dir> <validate.json> <tflint.txt> <version.json> <test.txt> <checkov.json>
"""

from __future__ import annotations

import json
import re
import shutil
import sys
from datetime import UTC, datetime
from pathlib import Path

HERE = Path(__file__).parent
TF = HERE.parent / "terraform"

ROLE = {
    "network.tf": "VPC, subnets in 2 AZs, routes, security groups, flow logs",
    "alb.tf": "Load balancer, target group, HTTP and HTTPS listeners",
    "ecs.tf": "Cluster, IAM roles, task definition, service",
    "autoscaling.tf": "CPU target tracking for the API tasks",
    "database.tf": "RDS PostgreSQL and its parameters",
    "secrets.tf": "Generated secrets in Secrets Manager",
    "ecr.tf": "Image repository with scanning and a lifecycle rule",
    "monitoring.tf": "SNS topic and CloudWatch alarms",
    "github_oidc.tf": "GitHub OIDC provider and the deploy role",
}

BLOCK = re.compile(r'^(resource|data|ephemeral) "([a-z0-9_]+)" "([a-z0-9_]+)" \{', re.M)


def blocks() -> list[dict[str, object]]:
    """Every resource, data and ephemeral block, with its file, first line and code."""
    found = []
    for name in ROLE:
        text = (TF / name).read_text()
        lines = text.splitlines()
        for m in BLOCK.finditer(text):
            start = text[: m.start()].count("\n")
            depth, end = 0, start
            for i in range(start, len(lines)):
                depth += lines[i].count("{") - lines[i].count("}")
                if depth == 0:
                    end = i
                    break
            found.append(
                {
                    "kind": m[1],
                    "type": m[2],
                    "name": m[3],
                    "address": f"{'' if m[1] == 'resource' else m[1] + '.'}{m[2]}.{m[3]}",
                    "file": name,
                    "line": start + 1,
                    "code": "\n".join(lines[start : end + 1]),
                }
            )
    return found


def defaults() -> dict[str, object]:
    """The default of every simple variable, so the page works with the numbers a first apply would use."""
    text = (TF / "variables.tf").read_text()
    found = {}
    for name, body in re.findall(r'^variable "([a-z0-9_]+)" \{\n(.*?)^\}', text, re.M | re.S):
        if m := re.search(r"^  default\s*=\s*(.+)$", body, re.M):
            found[name] = json.loads(m[1])
    return found


def checkov(path: Path) -> dict[str, object]:
    raw = json.loads(path.read_text())
    report = raw[0] if isinstance(raw, list) else raw
    results = report["results"]

    def slim(c: dict[str, object], with_reason: bool = False) -> dict[str, object]:
        out = {
            "id": c["check_id"],
            "name": c["check_name"],
            "resource": c["resource"],
            "file": str(c["file_path"]).lstrip("/"),
        }
        if with_reason:
            out["reason"] = (c.get("check_result") or {}).get("suppress_comment", "")  # type: ignore[union-attr]
        return out

    return {
        "version": report["summary"].get("checkov_version", ""),
        "passed": [slim(c) for c in results.get("passed_checks", [])],
        "failed": [slim(c) for c in results.get("failed_checks", [])],
        "skipped": [slim(c, True) for c in results.get("skipped_checks", [])],
    }


def tests(path: Path) -> dict[str, object]:
    text = path.read_text()
    runs = [{"name": n, "status": s} for n, s in re.findall(r'run "([^"]+)"\.\.\. (pass|fail|skip)', text)]
    summary = re.search(r"(Success!|Failure!) (\d+) passed, (\d+) failed", text)
    return {"runs": runs, "summary": summary[0] if summary else text.strip().splitlines()[-1:]}


def main(out: Path, validate: Path, tflint: Path, version: Path, test: Path, scan: Path) -> None:
    v = json.loads(validate.read_text())
    ver = json.loads(version.read_text())
    found = blocks()
    data = {
        "built": datetime.now(UTC).isoformat(timespec="seconds"),
        "terraform": ver["terraform_version"],
        "providers": {p.split("/")[-1]: pv for p, pv in sorted(ver.get("provider_selections", {}).items())},
        "validate": {"valid": v["valid"], "errors": v["error_count"], "warnings": v["warning_count"]},
        "tflint": tflint.read_text().strip(),
        "files": [{"file": f, "role": r} for f, r in ROLE.items()],
        "blocks": found,
        "vars": defaults(),
        "checkov": checkov(scan),
        "tests": tests(test),
        "workflow": (HERE.parent / "docs" / "deploy-workflow.yml").read_text(),
    }
    out.mkdir(parents=True, exist_ok=True)
    (out / "data.json").write_text(json.dumps(data))
    for f in ("index.html", "map.js", "stories.js", "page.js", "page.css", "icon.svg"):
        shutil.copy(HERE / f, out / f)
    shutil.copytree(HERE / "fonts", out / "fonts", dirs_exist_ok=True)
    resources = sum(1 for b in found if b["kind"] == "resource")
    print(
        f"wrote {out}: {resources} resources, valid={v['valid']}, "
        f"checkov {len(data['checkov']['passed'])} passed / {len(data['checkov']['failed'])} failed / "
        f"{len(data['checkov']['skipped'])} accepted, tests: {data['tests']['summary']}"
    )


if __name__ == "__main__":
    main(*(Path(a) for a in sys.argv[1:7]))
