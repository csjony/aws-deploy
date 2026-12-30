// The drawing: boxes, the ways between them, and a dot that travels them. Two layouts, wide and tall, so the
// words stay readable on a phone.
const WIDE = {
  view: [900, 604],
  zones: { vpc: [170, 74, 566, 402], public: [188, 112, 362, 346], private: [568, 112, 150, 346] },
  boxes: { internet: [12, 238, 128, 86], alb: [204, 238, 134, 86], api: [374, 152, 160, 258], db: [582, 238, 122, 86], alarms: [766, 238, 122, 86], github: [204, 520, 134, 70], ecr: [374, 520, 160, 70], secrets: [582, 520, 154, 70] },
  slot: (i) => [388, 192 + i * 53, 132, 45],
  ways: {
    'internet-alb': 'M140,281 H204', 'alb-api': 'M338,281 H374', 'api-db': 'M534,281 H582', 'api-alarms': 'M454,152 V36 H827 V238', 'github-ecr': 'M338,555 H374', 'ecr-api': 'M454,520 V410',
    'secrets-api': 'M659,520 V496 H500 V410', 'internet-db': 'M76,238 V20 H643 V238', 'internet-api': 'M76,238 V20 H430 V152', 'alb-db': 'M271,324 V436 H643 V324', 'github-api': 'M271,520 V500 H420 V410',
  },
};
const TALL = {
  view: [380, 656],
  zones: { vpc: [6, 84, 368, 400], public: [16, 112, 348, 236], private: [16, 360, 348, 114] },
  boxes: { internet: [118, 4, 144, 54], alb: [126, 122, 160, 58], api: [26, 212, 328, 104], db: [126, 384, 160, 58], alarms: [270, 584, 104, 62], github: [6, 510, 110, 62], ecr: [138, 510, 104, 62], secrets: [264, 510, 110, 62] },
  slot: (i) => [34 + i * 79, 246, 73, 60],
  ways: {
    'internet-alb': 'M206,58 V122', 'alb-api': 'M206,180 V212', 'api-db': 'M206,316 V384', 'api-alarms': 'M354,264 H377 V615 H374', 'github-ecr': 'M116,541 H138', 'ecr-api': 'M180,510 V496 H60 V316',
    'secrets-api': 'M319,510 V316', 'internet-db': 'M118,31 H10 V413 H126', 'internet-api': 'M118,31 H10 V264 H26', 'alb-db': 'M126,151 H20 V413 H126', 'github-api': 'M61,510 V316',
  },
};
const LABEL = {
  internet: ['The internet', 'people, and others'], alb: ['Load balancer', 'the only way in'], api: ['API on Fargate', ''], db: ['PostgreSQL', 'on RDS'], alarms: ['Alarms', 'by e-mail'],
  github: ['GitHub', 'no stored keys'], ecr: ['Image store', 'ECR'], secrets: ['Secrets', 'Secrets Manager'],
};
const NS = 'http://www.w3.org/2000/svg';
const calm = matchMedia('(prefers-reduced-motion: reduce)');

export function drawMap(svg, { onPick, counts }) {
  let L;
  let tasks = [{ v: 'v1', on: true }];
  const el = (tag, at, parent, text) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(at)) e.setAttribute(k, v); if (text !== undefined) e.textContent = text; parent?.append(e); return e; };
  const tall = matchMedia('(max-width: 820px)');

  function draw() {
    L = tall.matches ? TALL : WIDE;
    svg.setAttribute('viewBox', `0 0 ${L.view.join(' ')}`);
    svg.replaceChildren();
    for (const [k, [x, y, w, h]] of Object.entries(L.zones)) {
      const g = el('g', { class: `zone ${k}`, 'data-part': k === 'vpc' ? 'vpc' : '' }, svg);
      el('rect', { x, y, width: w, height: h, rx: k === 'vpc' ? 16 : 10 }, g);
      el('text', { x: x + 14, y: y + 21 }, g, { vpc: 'Private network (VPC)', public: 'Public subnets', private: 'Private subnets' }[k]);
    }
    for (const w of ['internet-alb', 'alb-api', 'api-db', 'api-alarms', 'github-ecr', 'ecr-api', 'secrets-api']) el('path', { d: L.ways[w], class: 'way', 'data-way': w }, svg);
    for (const [k, [x, y, w, h]] of Object.entries(L.boxes)) {
      const g = el('g', { class: 'box', 'data-part': k, tabindex: 0, role: 'button' }, svg);
      el('rect', { x, y, width: w, height: h, rx: 9 }, g);
      const small = tall.matches;
      el('text', { class: 'name', x: x + 12, y: y + (small ? 23 : 28) }, g, LABEL[k][0]);
      if (LABEL[k][1]) el('text', { class: 'sub', x: x + 12, y: y + (small ? 41 : 48) }, g, small && k === 'secrets' ? 'kept by AWS' : LABEL[k][1]);
      if (k === 'api') el('g', { class: 'slots' }, g);
      if (counts[k] && !(small && !['alb', 'api', 'db'].includes(k))) {
        // The badge sits on the edge, clear of the words.
        const t = `✓ ${counts[k]}`;
        el('rect', { class: 'badge', x: x + w - 50, y: y - 10, width: 42, height: 20, rx: 10 }, g);
        el('text', { class: 'badge-text', x: x + w - 29, y: y + 4.5, 'text-anchor': 'middle' }, g, t);
      }
      g.onclick = () => onPick(k);
      g.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(k); } };
    }
    el('g', { class: 'traffic' }, svg);
    slots();
  }
  function slots() {
    const g = svg.querySelector('.slots');
    g.replaceChildren();
    for (let i = 0; i < 4; i++) {
      const [x, y, w, h] = L.slot(i);
      const t = tasks[i];
      const s = el('g', { class: `slot ${t ? (t.state ?? 'on') : 'free'}` }, g);
      el('rect', { x, y, width: w, height: h, rx: 6 }, s);
      if (t) {
        el('text', { x: x + 9, y: y + (tall.matches ? 25 : 19) }, s, `Task ${t.v}`);
        el('text', { class: 'load', x: x + 9, y: y + (tall.matches ? 44 : 36) }, s, t.note ?? 'healthy');
        if (t.cpu) el('rect', { class: 'cpu', x, y: y + h - 4, width: (w * Math.min(100, t.cpu)) / 100, height: 4, rx: 2 }, s);
      }
    }
  }
  /** One dot along a way; resolves when it arrives, or where it is stopped (stop: 0 to 1). */
  function send(way, { tone = 'go', stop = 1, back = false, ms = 850, label } = {}) {
    const path = el('path', { d: L.ways[way], class: `trace ${tone}` });
    const layer = svg.querySelector('.traffic');
    layer.append(path);
    const len = path.getTotalLength();
    path.setAttribute('stroke-dasharray', `0 ${len}`);
    const dot = el('circle', { r: 7, class: `dot ${tone}` }, layer);
    return new Promise((done) => {
      const t0 = performance.now();
      const end = () => {
        const p = path.getPointAtLength(len * (back ? 1 - stop : stop));
        if (tone === 'no') {
          dot.remove();
          const x = el('g', { class: 'cross', transform: `translate(${p.x} ${p.y})` }, layer);
          el('circle', { r: 13 }, x);
          el('path', { d: 'M-5,-5 L5,5 M5,-5 L-5,5' }, x);
          if (label && !tall.matches) el('text', { x: 19, y: 5 }, x, label);
        } else setTimeout(() => dot.remove(), 120);
        done();
      };
      const step = (t) => {
        const k = calm.matches ? 1 : Math.min(1, (t - t0) / ms);
        const e = (k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2) * stop;
        const p = path.getPointAtLength(len * (back ? 1 - e : e));
        dot.setAttribute('cx', p.x);
        dot.setAttribute('cy', p.y);
        if (!back) path.setAttribute('stroke-dasharray', `${len * e} ${len}`);
        if (k < 1 && dot.isConnected) requestAnimationFrame(step); else end();
      };
      requestAnimationFrame(step);
    });
  }
  draw();
  tall.addEventListener('change', draw);
  return {
    send,
    tasks(next) { tasks = next; slots(); },
    clear() { svg.querySelector('.traffic').replaceChildren(); for (const b of svg.querySelectorAll('.box, .zone')) b.classList.remove('hit', 'bad'); },
    mark(part, cls = 'hit') { svg.querySelector(`.box[data-part="${part}"]`)?.classList.add(cls); },
    pick(part) { for (const b of svg.querySelectorAll('[data-part]')) b.classList.toggle('on', !!part && b.dataset.part === part); },
  };
}
