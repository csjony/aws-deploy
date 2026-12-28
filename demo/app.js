// The architecture page: a diagram whose parts open the Terraform behind them, with the
// security checks and tests CI ran on that code (data.json, written by demo/build.py).
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const D = await (await fetch("data.json")).json();

// Which part of the diagram each Terraform block belongs to.
function part(b) {
  const a = b.address;
  if (b.file === "github_oidc.tf") return "github";
  if (b.file === "autoscaling.tf") return "scaling";
  if (b.file === "ecr.tf") return "ecr";
  if (b.file === "monitoring.tf") return "alarms";
  if (b.file === "secrets.tf" || a === "random_password.jwt") return "secrets";
  if (b.file === "database.tf" || /\.db(_|$)|db_from_app/.test(a)) return "db";
  if (b.file === "alb.tf" || /\.alb(_|$)|alb_/.test(a)) return "alb";
  if (b.file === "ecs.tf" || /\.app(_|$)|app_/.test(a)) return "ecs";
  return "vpc";
}

const PARTS = {
  internet: { title: "The internet", sub: "users and API clients", text: "Requests reach only the load balancer. Nothing else in the design has a public entry point." },
  alb: { title: "Load balancer", sub: "public subnets, 2 zones", text: "Takes HTTP and HTTPS. With a certificate it serves TLS 1.3 and redirects port 80 to HTTPS. It drops malformed headers and is protected from accidental deletion." },
  ecs: { title: "ECS Fargate", sub: "expense-api tasks", text: "Runs the API with a read-only filesystem. Secrets arrive from Secrets Manager at start, never in the task definition. Only the load balancer may connect; a deploy that never gets healthy rolls back." },
  scaling: { title: "Autoscaling", sub: "CPU target tracking", text: "Keeps average CPU near the target by adding tasks quickly and removing them slowly, between desired_count and max_count." },
  db: { title: "RDS PostgreSQL 16", sub: "private subnets", text: "Encrypted, backed up for 7 days, protected from deletion, with no route to the internet. It accepts connections only from the API's security group, and only over TLS. Slow queries and schema changes are logged." },
  secrets: { title: "Secrets Manager", sub: "DATABASE_URL, JWT_SECRET", text: "Terraform generates both secrets; only the task's execution role can read them." },
  ecr: { title: "ECR", sub: "images", text: "Images are scanned when pushed, encrypted with KMS, and tags are immutable: each deploy pushes the commit it was built from. Old images expire after the newest 20." },
  alarms: { title: "Alarms", sub: "CloudWatch to email", text: "Alarms on 5xx errors, latency, unhealthy targets, API and database CPU, and database storage, sent through SNS to email." },
  github: { title: "GitHub Actions", sub: "OIDC, no stored keys", text: "The deploy role trusts GitHub's token only for pushes to main of one repository, and may only push to this image repository, register a task definition and update this one service." },
  vpc: { title: "VPC", sub: "network, flow logs", text: "Two zones, public subnets for the load balancer and tasks, private subnets for the database. The default security group allows nothing, and rejected connections are written to flow logs." },
};

// x, y, w, h for each box.
const BOX = {
  internet: [290, 10, 180, 50], github: [580, 10, 200, 50],
  alb: [140, 125, 210, 66], scaling: [380, 125, 150, 66], ecs: [140, 270, 210, 66], db: [140, 440, 210, 66],
  ecr: [580, 140, 200, 66], secrets: [580, 270, 200, 66], alarms: [580, 400, 200, 66],
};
const VPC = [100, 90, 450, 470];
const EDGES = [
  ["internet", "alb", "80 / 443"], ["alb", "ecs", "8000, only from the LB"], ["ecs", "db", "5432 + TLS, only from the API"],
  ["secrets", "ecs", "at start"], ["ecr", "ecs", "image"], ["github", "ecr", "push"], ["scaling", "ecs", ""], ["ecs", "alarms", "metrics"],
];

const blocks = D.blocks.map((b) => ({ ...b, part: part(b) }));
const passed = D.checkov.passed, skipped = D.checkov.skipped, failed = D.checkov.failed;
const resOf = (p) => blocks.filter((b) => b.part === p && b.kind === "resource");
const checksFor = (list, p) => list.filter((c) => resOf(p).some((b) => b.address === c.resource));

const TESTS = {
  db: ["database_is_private_encrypted_and_tls_only", "only_the_load_balancer_reaches_the_api_and_only_the_api_the_database"],
  ecs: ["the_container_is_locked_down_and_gets_secrets_from_secrets_manager", "only_the_load_balancer_reaches_the_api_and_only_the_api_the_database"],
  alb: ["http_redirects_to_https_once_there_is_a_certificate", "without_a_certificate_it_serves_http_for_a_first_deploy"],
  ecr: ["images_are_immutable_and_scanned"],
  scaling: ["autoscaling_follows_the_variables", "rejects_too_many_tasks"],
  vpc: ["only_the_load_balancer_reaches_the_api_and_only_the_api_the_database"],
};
const human = (n) => n.replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase());
const runStatus = Object.fromEntries(D.tests.runs.map((r) => [r.name, r.status]));

// ---- Diagram ----
const centre = (k) => { const [x, y, w, h] = BOX[k]; return [x + w / 2, y + h / 2]; };
function edge([a, b, label]) {
  const [ax, ay] = centre(a), [bx, by] = centre(b);
  const [x1, y1, w1, h1] = BOX[a], [x2, y2, w2, h2] = BOX[b];
  let sx, sy, ex, ey;
  if (Math.abs(ax - bx) < 40) { sx = ax; ex = bx; sy = ay < by ? y1 + h1 : y1; ey = ay < by ? y2 : y2 + h2; }
  else { sy = ay; ey = by; sx = ax < bx ? x1 + w1 : x1; ex = ax < bx ? x2 : x2 + w2; if (Math.abs(ay - by) > 40) { sy = ay; ey = by; } }
  const path = Math.abs(ay - by) > 40 && Math.abs(ax - bx) > 40 ? `M${sx},${sy} C${(sx + ex) / 2},${sy} ${(sx + ex) / 2},${ey} ${ex},${ey}` : `M${sx},${sy} L${ex},${ey}`;
  const lx = (sx + ex) / 2 + (Math.abs(ax - bx) < 40 ? 8 : 0), ly = (sy + ey) / 2 - (Math.abs(ax - bx) < 40 ? 0 : 6);
  return [`<path class="edge" d="${path}"/>`, label ? `<text class="edge-label" x="${lx}" y="${ly}">${esc(label)}</text>` : ""];
}
let svg = `<defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor" style="color:var(--muted)"/></marker></defs>`;
svg += `<g class="box" data-part="vpc"><rect class="zone" x="${VPC[0]}" y="${VPC[1]}" width="${VPC[2]}" height="${VPC[3]}" rx="14" style="fill:transparent;stroke:var(--line);stroke-dasharray:6 4"/></g>`;
svg += `<text class="zone-label" x="${VPC[0] + 12}" y="${VPC[1] + VPC[3] - 8}">VPC · click the border for the network</text>`;
svg += `<rect class="zone" x="120" y="105" width="420" height="250" rx="10"/><text class="zone-label" x="132" y="349">public subnets</text>`;
svg += `<rect class="zone" x="120" y="415" width="420" height="130" rx="10"/><text class="zone-label" x="530" y="537" text-anchor="end">private subnets, no internet route</text>`;
const edges = EDGES.map(edge);
svg += edges.map((e) => e[0]).join("");
for (const [k, [x, y, w, h]] of Object.entries(BOX)) {
  const ok = checksFor(passed, k).length, acc = checksFor(skipped, k).length;
  svg += `<g class="box" data-part="${k}" tabindex="0" role="button" aria-label="${esc(PARTS[k].title)}">
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10"/>
    <text x="${x + 12}" y="${y + 21}">${esc(PARTS[k].title)}</text><text class="sub" x="${x + 12}" y="${y + 38}">${esc(PARTS[k].sub)}</text>
    ${ok || acc ? `<text class="shield" x="${x + 12}" y="${y + 56}">${ok ? `✓ ${ok} checks` : ""}${acc ? `<tspan style="fill:var(--warn)">${ok ? " · " : ""}${acc} accepted</tspan>` : ""}</text>` : ""}</g>`;
}
svg += edges.map((e) => e[1]).join(""); // labels last, with a halo, so no line runs through them
$("diagram").innerHTML = svg;

function show(k) {
  document.querySelectorAll("#diagram .box").forEach((g) => g.classList.toggle("on", g.dataset.part === k));
  const p = PARTS[k];
  const res = resOf(k);
  const ok = checksFor(passed, k), acc = checksFor(skipped, k), bad = checksFor(failed, k);
  const tests = (TESTS[k] ?? []).map((t) => `<li><span class="pill ${runStatus[t] === "pass" ? "ok" : "bad"}">${runStatus[t] ?? "?"}</span> ${esc(human(t))}</li>`).join("");
  $("detail").innerHTML = `<h3>${esc(p.title)}</h3><p class="muted small">${esc(p.text)}</p>
    ${res.length ? `<p class="small"><span class="pill ok">${ok.length} checks passed</span> ${acc.length ? `<span class="pill acc">${acc.length} accepted</span>` : ""} ${bad.length ? `<span class="pill bad">${bad.length} failed</span>` : ""}</p>` : ""}
    ${acc.length ? `<ul>${acc.map((c) => `<li><b>${esc(c.name)}</b>: ${esc(c.reason)}</li>`).join("")}</ul>` : ""}
    ${tests ? `<h3 style="font-size:13px;color:var(--muted);margin-top:12px">Tests</h3><ul style="padding-left:0;list-style:none">${tests}</ul>` : ""}
    ${res.length ? `<h3 style="font-size:13px;color:var(--muted);margin-top:12px">Terraform (${res.length} resources)</h3>` : ""}
    ${res.map((b) => `<details class="res"><summary>${esc(b.address)}<span>${esc(b.file)}:${b.line}</span></summary><pre class="term">${esc(b.code)}</pre></details>`).join("")}`;
}
$("diagram").addEventListener("click", (e) => { const g = e.target.closest(".box"); if (g) show(g.dataset.part); });
$("diagram").addEventListener("keydown", (e) => { const g = e.target.closest(".box"); if (g && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); show(g.dataset.part); } });
show("db");

// ---- Stats ----
const resources = blocks.filter((b) => b.kind === "resource").length;
const testsPassed = D.tests.runs.filter((r) => r.status === "pass").length;
$("stats").innerHTML = [
  [resources, `resources in ${D.files.length} files`],
  [passed.length, "security checks passed", "ok"],
  [skipped.length, "accepted on purpose", "warn"],
  [failed.length, "security checks failed", failed.length ? "warn" : "ok"],
  [`${testsPassed}/${D.tests.runs.length}`, "Terraform tests passed", testsPassed === D.tests.runs.length ? "ok" : "warn"],
].map(([b, s, c]) => `<div class="stat ${c || ""}"><b>${esc(b)}</b><span>${esc(s)}</span></div>`).join("");

// ---- Security scan ----
const built = D.built.slice(0, 16).replace("T", " ");
$("scan-note").textContent = `Checkov ${D.checkov.version} scanned the Terraform in CI on ${built} UTC: ${passed.length} checks passed, ${failed.length} failed, and ${skipped.length} are accepted with a reason written next to the resource, so the next reviewer sees why. CI fails on any new finding.`;
$("accepted").innerHTML = skipped.map((c) => `<tr><td><code>${esc(c.id)}</code><br><span class="small">${esc(c.name)}</span></td><td><code>${esc(c.resource)}</code></td><td class="small">${esc(c.reason)}</td></tr>`).join("");
const byCheck = new Map();
for (const c of passed) { const e = byCheck.get(c.id) ?? { name: c.name, res: [] }; e.res.push(c.resource); byCheck.set(c.id, e); }
$("passed-summary").textContent = `Show the ${byCheck.size} kinds of check that passed (${passed.length} in all)`;
$("passed").innerHTML = [...byCheck.entries()].map(([id, e]) => `<tr><td><code>${esc(id)}</code> ${esc(e.name)}</td><td class="small">${e.res.map((r) => `<code>${esc(r)}</code>`).join(" ")}</td></tr>`).join("");

// ---- Tests ----
$("tests-note").textContent = `terraform test plans and applies the whole configuration against a mocked AWS provider, so it needs no account, and checks what the design depends on. ${D.tests.summary}`;
$("test-list").innerHTML = D.tests.runs.map((r) => `<li><span class="pill ${r.status === "pass" ? "ok" : "bad"}">${esc(r.status)}</span> ${esc(human(r.name))}</li>`).join("");
const providers = Object.entries(D.providers).map(([p, v]) => `  provider ${p} ${v}`).join("\n");
$("checks").textContent = `$ terraform version\nTerraform ${D.terraform}\n${providers}\n\n$ terraform fmt -check -recursive\n(all files formatted)\n\n$ terraform validate\nvalid: ${D.validate.valid}, errors: ${D.validate.errors}, warnings: ${D.validate.warnings}\n\n$ tflint --format compact\n${D.tflint || "no issues"}`;
$("workflow").textContent = D.workflow;
document.body.dataset.ready = "1";
