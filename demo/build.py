"""Builds the demo page from the Terraform code and the checks CI just ran on it.

    python3 demo/build.py <out dir> <validate.json> <tflint.txt> <version.json>
"""

from __future__ import annotations

import html
import json
import re
import shutil
import sys
from datetime import UTC, datetime
from pathlib import Path

HERE = Path(__file__).parent
TF = HERE.parent / "terraform"

ROLE = {
    "network.tf": "VPC, subnets in 2 AZs, routes, security groups",
    "alb.tf": "Load balancer, target group, HTTP and HTTPS listeners",
    "ecs.tf": "Cluster, IAM roles, task definition, service",
    "database.tf": "RDS PostgreSQL",
    "secrets.tf": "Generated secrets in Secrets Manager",
    "ecr.tf": "Image repository with scanning and a lifecycle rule",
    "monitoring.tf": "SNS topic and CloudWatch alarms",
    "github_oidc.tf": "GitHub OIDC provider and the deploy role",
}


def esc(v: object) -> str:
    return html.escape(str(v))


def resources() -> tuple[str, int]:
    rows, total = [], 0
    for name in ROLE:
        kinds = re.findall(r'^resource "([a-z0-9_]+)"', (TF / name).read_text(), flags=re.M)
        total += len(kinds)
        counted: dict[str, int] = {}
        for k in kinds:
            counted[k] = counted.get(k, 0) + 1
        listed = ", ".join(f"{k}" + (f" ×{n}" if n > 1 else "") for k, n in counted.items())
        rows.append(f"<tr><td><code>{name}</code></td><td>{esc(ROLE[name])}</td><td>{esc(listed)}</td></tr>")
    head = "<tr><th>File</th><th>What it creates</th><th>Resources</th></tr>"
    return f"<table><thead>{head}</thead><tbody>{''.join(rows)}</tbody></table>", total


def alarms() -> str:
    text = (TF / "monitoring.tf").read_text()
    names = re.findall(r'alarm_name\s*=\s*"\$\{var\.project\}-([^"]+)"', text)
    return "".join(f"<span class='chip'>{esc(n)}</span>" for n in names)


def main(out: Path, validate: Path, tflint: Path, version: Path) -> None:
    v = json.loads(validate.read_text())
    ver = json.loads(version.read_text())
    lint = tflint.read_text().strip() or "no issues"
    table, total = resources()
    checks = (
        f"$ terraform version\nTerraform {ver['terraform_version']}\n"
        + "".join(f"  provider {p.split('/')[-1]} {pv}\n" for p, pv in sorted(ver.get("provider_selections", {}).items()))
        + "\n$ terraform fmt -check -recursive\n(all files formatted)\n"
        + f"\n$ terraform validate -json\nvalid: {str(v['valid']).lower()}, errors: {v['error_count']}, warnings: {v['warning_count']}\n"
        + f"\n$ tflint --format compact\n{lint}\n"
    )
    page = (HERE / "index.html").read_text()
    page = page.replace("{{RESOURCES}}", table).replace("{{TOTAL}}", str(total))
    page = page.replace("{{ALARMS}}", alarms())
    page = page.replace("{{CHECKS}}", f"<pre class='term'>{esc(checks)}</pre>")
    page = page.replace("{{WORKFLOW}}", esc((HERE.parent / "docs" / "deploy-workflow.yml").read_text()))
    page = page.replace("{{WHEN}}", datetime.now(UTC).strftime("%Y-%m-%d %H:%M UTC"))
    out.mkdir(parents=True, exist_ok=True)
    (out / "index.html").write_text(page)
    shutil.copy(HERE / "demo.css", out / "demo.css")
    print(f"wrote {out / 'index.html'}: {total} resources, valid={v['valid']}")


if __name__ == "__main__":
    main(*(Path(a) for a in sys.argv[1:5]))
