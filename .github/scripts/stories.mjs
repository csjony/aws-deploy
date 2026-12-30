// Plays every story on the page the way a visitor would, on a desktop and a phone, and checks what each one ends
// on against the Terraform: node stories.mjs <url> <shots folder>
import { mkdirSync, readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { AxeBuilder } from '@axe-core/playwright';

const [url, shots] = process.argv.slice(2);
mkdirSync(shots, { recursive: true });
const tf = (f) => readFileSync(new URL(`../../terraform/${f}`, import.meta.url), 'utf8');
const defaultOf = (name) => Number(new RegExp(`variable "${name}" \\{[\\s\\S]*?default\\s*=\\s*(\\d+)`).exec(tf('variables.tf'))[1]);

const browser = await chromium.launch();
for (const [name, viewport] of [['desktop', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844 }]]) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: name === 'desktop' ? 1 : 2 });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const played = (id) => page.waitForFunction((x) => document.body.dataset.done === x, id, { timeout: 40_000 });
  const steps = () => page.locator('.steps li').evaluateAll((l) => l.map((x) => [x.className.replace('now', '').trim(), x.innerText]));
  const shot = (n) => name === 'desktop' && page.screenshot({ path: `${shots}/${n}.png` });

  await page.goto(url);
  await played('request');
  assert.equal((await steps()).length, 4);
  await shot('request');

  const story = async (id) => {
    await page.locator(`[data-story="${id}"]`).click();
    await played(id);
    await shot(id);
    assert.ok(await page.locator('.steps li').last().isVisible(), `${id}: the last step shows`);
    assert.equal(await page.locator('#code mark').count(), 1, `${id}: the line that decides is marked`);
    return steps();
  };
  const attack = await story('attack');
  assert.deepEqual(attack.slice(0, 3).map(([tone]) => tone), ['no', 'no', 'no'], 'all three back doors are refused');
  const traffic = await story('traffic');
  assert.ok(traffic.some(([, t]) => t.startsWith(`${defaultOf('max_count')} tasks`)), 'scales to max_count');
  const release = await story('release');
  assert.match(release.at(-1)[1], /puts version 1 back/);
  await story('fork');
  await story('errors');

  // Each part opens its own Terraform, by mouse and by keyboard.
  for (const [part, file] of [['db', 'aws_db_instance.main'], ['alb', 'aws_lb.main'], ['github', 'aws_iam_role.github_deploy']]) {
    await page.locator(`.box[data-part="${part}"]`).focus();
    await page.keyboard.press('Enter');
    await page.locator('#panel summary', { hasText: new RegExp(`^${file.replace('.', '\\.')}$`) }).click();
    assert.ok(await page.locator('#panel details[open] pre').isVisible());
  }
  await page.evaluate(() => scrollTo(0, 0));
  await shot('part');

  // Words stay inside their boxes.
  const spill = await page.evaluate(() => [...document.querySelectorAll('#map .box')].flatMap((g) => {
    const box = g.querySelector('rect').getBoundingClientRect();
    return [...g.querySelectorAll('text:not(.badge-text)')].filter((t) => { const r = t.getBoundingClientRect(); return r.right > box.right + 1 || r.bottom > box.bottom + 1 || r.left < box.left; }).map((t) => t.textContent);
  }));
  assert.deepEqual(spill, [], 'no words outside their box');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, 'no sideways scroll');
  const axe = await new AxeBuilder({ page }).analyze();
  assert.deepEqual(axe.violations.map((v) => `${v.id}: ${v.nodes[0].target}`), []);
  assert.deepEqual(errors, []);
  console.log(`${name}: six stories played, parts open, nothing spills, no accessibility faults`);
  await context.close();
}
await browser.close();
