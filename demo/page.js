import { drawMap } from './map.js';
import { stories } from './stories.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const D = await (await fetch('data.json')).json();
const REPO = 'https://github.com/csjony/aws-deploy/blob/main/terraform/';

/* ---- which part of the drawing each Terraform block belongs to ---- */
function part(b) {
  const a = b.address;
  if (b.file === 'github_oidc.tf') return 'github';
  if (b.file === 'autoscaling.tf') return 'api';
  if (b.file === 'ecr.tf') return 'ecr';
  if (b.file === 'monitoring.tf') return 'alarms';
  if (b.file === 'secrets.tf') return 'secrets';
  if (b.file === 'database.tf' || /\.db(_|$)|db_from_app/.test(a)) return 'db';
  if (b.file === 'alb.tf' || /\.alb(_|$)|alb_/.test(a)) return 'alb';
  if (b.file === 'ecs.tf' || /\.app(_|$)|app_/.test(a)) return 'api';
  return 'vpc';
}
const ABOUT = {
  internet: ['The internet', 'Requests reach the load balancer and nothing else. No other part has a public door.'],
  alb: ['Load balancer', 'Takes HTTP and HTTPS in two zones. With a certificate it serves TLS 1.3 and sends port 80 to HTTPS.'],
  api: ['API on Fargate', 'Runs the API with a read-only file system. Secrets arrive when a task starts, and the number of tasks follows the CPU.'],
  db: ['PostgreSQL on RDS', 'Encrypted, backed up for 7 days and protected from deletion. It has no way to the internet and answers only the API, only over TLS.'],
  secrets: ['Secrets Manager', 'Terraform makes the database password and the signing secret, and keeps no copy of them in its state. Only the role that starts tasks can read them.'],
  ecr: ['Image store (ECR)', 'Images are scanned when they arrive, and a tag can never be moved to another image. The newest 20 are kept.'],
  alarms: ['Alarms', 'Errors, slow answers, unhealthy tasks, CPU and a filling disk each send an e-mail.'],
  github: ['GitHub Actions', 'Deploys without a stored key. AWS trusts pushes to main of one repository, for this one service.'],
  vpc: ['Private network (VPC)', 'Two zones, public subnets for the load balancer and the tasks, private ones for the database. Refused connections are logged.'],
};
/** A test's name as a sentence. */
const human = (n) => n.replaceAll('_', ' ').replace(/\b(api|tls|http|https)\b/g, (w) => w.toUpperCase()).replace('cloudwatch', 'CloudWatch').replace('secrets manager', 'Secrets Manager').replace('private encrypted and', 'private, encrypted and').replace(/^./, (c) => c.toUpperCase());
const blocks = D.blocks.map((b) => ({ ...b, part: part(b) }));
const { passed, skipped, failed } = D.checkov;
const resOf = (p) => blocks.filter((b) => b.part === p && b.kind === 'resource');
const checksOf = (list, p) => list.filter((c) => resOf(p).some((b) => b.address === c.resource));

/* ---- code, with the line that matters marked ---- */
const code = (address, mark) => {
  const b = blocks.find((x) => x.address === address);
  const lines = b.code.split('\n').filter((l) => !l.includes('checkov:skip'));
  let at = mark ? lines.findIndex((l) => l.includes(mark)) : -1;
  // A long block shows the lines around the one that matters.
  const from = lines.length > 14 && at > 6 ? at - 4 : 0;
  const shown = lines.slice(from, from + 13);
  const html = shown.map((l, i) => (i + from === at ? `<mark>${esc(l) || ' '}</mark>` : esc(l))).join('\n');
  return `<figure><figcaption><a href="${REPO}${b.file}#L${b.line}">${esc(b.file)}</a> ${esc(address)}</figcaption><pre tabindex="0">${from ? '…\n' : ''}${html}${from + 13 < lines.length ? '\n…' : ''}</pre></figure>`;
};

const map = drawMap($('map'), { counts: Object.fromEntries(Object.keys(ABOUT).map((p) => [p, checksOf(passed, p).length])), onPick: (p) => pick(p) });
$('map').querySelector('.zone.vpc').onclick = () => pick('vpc');

/* ---- stories ---- */
const all = stories(D);
$('stories').innerHTML = all.map((s) => `<button type="button" data-story="${s.id}" aria-pressed="false">${esc(s.name)}</button>`).join('');
let run = 0;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function play(id) {
  const mine = ++run;
  const s = all.find((x) => x.id === id);
  for (const b of $('stories').children) b.setAttribute('aria-pressed', String(b.dataset.story === id));
  map.pick(null);
  map.clear();
  map.tasks([{ v: 'v1' }]);
  $('panel').innerHTML = `<h2>${esc(s.name)}</h2><p class="say">${esc(s.say)}</p><ol class="steps"></ol><div id="code"></div>`;
  const list = $('panel').querySelector('.steps');
  const show = (i) => {
    [...list.children].forEach((li, k) => li.classList.toggle('now', k === i));
    $('code').innerHTML = code(s.steps[i].code, s.steps[i].mark);
  };
  for (const [i, st] of s.steps.entries()) {
    const li = document.createElement('li');
    li.className = st.tone ?? '';
    li.innerHTML = `<button type="button">${esc(st.text)}</button>${st.note ? `<p>${esc(st.note)}</p>` : ''}`;
    li.firstChild.onclick = () => show(i);
    list.append(li);
    show(i);
    $('caption').textContent = st.text;
    $('caption').className = `caption ${st.tone ?? ''}`;
    const least = wait(matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 1900 + st.text.length * 14);
    await st.play(map);
    await least;
    if (mine !== run) return;
  }
  list.insertAdjacentHTML('afterend', `${s.tests.length ? `<p class="tested">${s.tests.map((t) => `<span>${t.status === 'pass' ? '✓' : '✗'}</span> Tested on every push: “${esc(human(t.name))}”`).join('<br>')}</p>` : ''}<p><button type="button" class="again">Play again</button></p>`);
  $('panel').querySelector('.again').onclick = () => play(id);
  document.body.dataset.done = id;
}
for (const b of $('stories').children) b.onclick = () => play(b.dataset.story);

/* ---- one part ---- */
function pick(p) {
  run++;
  for (const b of $('stories').children) b.setAttribute('aria-pressed', 'false');
  map.clear();
  map.pick(p);
  $('caption').textContent = '';
  const [name, text] = ABOUT[p];
  const res = resOf(p), ok = checksOf(passed, p), acc = checksOf(skipped, p);
  $('panel').innerHTML = `<h2>${esc(name)}</h2><p class="say">${esc(text)}</p>
    ${res.length ? `<p class="tested"><span>✓</span> ${ok.length} security checks passed${acc.length ? `, ${acc.length} accepted for a reason` : ''}</p>` : ''}
    ${acc.length ? `<ul class="accepted">${acc.map((c) => `<li><b>${esc(c.name)}</b> ${esc(c.reason)}</li>`).join('')}</ul>` : ''}
    ${res.length ? `<h3>Its Terraform, ${res.length} resources</h3>${res.map((b) => `<details><summary>${esc(b.address)}</summary>${code(b.address).replace(/(<pre[^>]*>)[\s\S]*(<\/pre>)/, `$1${esc(b.code).replaceAll('$', '$$$$')}$2`)}</details>`).join('')}` : ''}`;
  if (innerWidth <= 820) $('panel').scrollIntoView({ block: 'start', behavior: 'smooth' });
}

/* ---- the proof ---- */
const resources = blocks.filter((b) => b.kind === 'resource').length;
const good = D.tests.runs.filter((r) => r.status === 'pass').length;
const built = new Date(D.built).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
$('proof-line').innerHTML = `<b>${resources}</b> resources, <b>${good} of ${D.tests.runs.length}</b> tests passed, <b>${passed.length}</b> security checks passed and <b>${failed.length}</b> failed, on ${built}.`;
$('tests').innerHTML = D.tests.runs.map((r) => `<li class="${r.status}">${esc(human(r.name))}</li>`).join('');
$('accepted-title').textContent = `${skipped.length} findings accepted, each with its reason in the code`;
$('accepted').innerHTML = skipped.map((c) => `<li><b>${esc(c.name)}</b> <code>${esc(c.resource)}</code><br>${esc(c.reason)}</li>`).join('');
$('workflow').textContent = D.workflow;
document.body.dataset.ready = '1';
play(new URLSearchParams(location.search).get('story') ?? 'request');
