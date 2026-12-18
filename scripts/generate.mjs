import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchStats, streaks } from './lib/github.mjs';
import { decodePNG, isPNG, pixelate } from './lib/png.mjs';
import { THEMES } from './lib/theme.mjs';
import * as cards from './lib/cards.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rel = (...p) => path.join(root, ...p);
const readJSON = async p => JSON.parse(await fs.readFile(rel(p), 'utf8'));
const writeJSON = (p, v) => fs.writeFile(rel(p), JSON.stringify(v, null, 1) + '\n');

const cfg = await readJSON('config.json');
const icons = await readJSON('data/icons.json');
const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN || '';

let stats;
try {
  stats = await fetchStats(cfg.login, token, cfg.languages.exclude || []);
  await writeJSON('data/stats.json', { updated: new Date().toISOString(), ...stats });
  console.log(`✓ GitHub data for ${stats.login}${token ? ' (token)' : ' (public API)'}`);
} catch (e) {
  console.warn(`! could not fetch GitHub data: ${e.message}\n  using data/stats.json`);
  stats = await readJSON('data/stats.json');
}

async function loadPortrait() {
  try {
    let buf;
    if (cfg.portrait && cfg.portrait !== 'avatar') buf = await fs.readFile(rel(cfg.portrait));
    else {
      const url = `${stats.avatarUrl}${stats.avatarUrl.includes('?') ? '&' : '?'}s=240`;
      buf = Buffer.from(await (await fetch(url)).arrayBuffer());
    }
    if (!isPNG(buf)) throw new Error('image is not a PNG (upload a PNG avatar or set "portrait" to a PNG in the repo)');
    const grid = pixelate(decodePNG(buf), 46, 7);
    await writeJSON('data/portrait.json', grid);
    return grid;
  } catch (e) {
    console.warn(`! portrait: ${e.message}; using data/portrait.json`);
    return readJSON('data/portrait.json');
  }
}
const portrait = await loadPortrait();

const LABELS = { commits: 'commits', prs: 'PRs', issues: 'issues', stars: 'stars', followers: 'followers', repos: 'repos', following: 'following' };
const bars = cfg.stats.map(k => ({ label: LABELS[k] || k, value: stats[k] ?? 0 }));

let langSrc = stats.languages || {};
let langNote = 'GitHub';
if (!Object.keys(langSrc).length) { langSrc = cfg.languages.fallback; langNote = 'config.json'; }
const sorted = Object.entries(langSrc).sort((a, b) => b[1] - a[1]);
const top = cfg.languages.top || 5;
const langs = sorted.slice(0, top).map(([name, value]) => ({ name, value }));
const rest = sorted.slice(top).reduce((s, [, v]) => s + v, 0);
if (rest > 0) langs.push({ name: 'Other', value: rest });

const days = stats.calendar.days;
const st = streaks(days);

const files = {};
for (const t of Object.values(THEMES)) {
  const out = (name, svg) => { files[`assets/${t.name}/${name}.svg`] = svg; };
  out('header', cards.header(t, {
    name: cfg.name, tagline: cfg.tagline, location: cfg.location, portrait,
    title: `${cfg.fullName} — ${cfg.tagline}`,
  }));
  out('about', cards.about(t, cfg.about));
  out('stack', cards.stack(t, cfg.stack, icons));
  out('stats', cards.stats(t, bars, langs));
  out('streak', cards.streak(t, days, stats.calendar.total, st));
  out('projects', cards.title(t, 'projects', 'gh repo list --pinned'));
  cfg.projects.forEach((p, i) => out(`project-${i + 1}`, cards.project(t, p, icons, i)));
  cfg.links.forEach((l, i) => out(`link-${i + 1}`, cards.link(t, l, icons, i)));
  out('footer', cards.footer(t, stats.commits || stats.calendar.total));
}
for (const dir of ['assets/dark', 'assets/light']) {
  await fs.rm(rel(dir), { recursive: true, force: true });
  await fs.mkdir(rel(dir), { recursive: true });
}
for (const [f, svg] of Object.entries(files)) await fs.writeFile(rel(f), svg);

const pic = (name, alt, width = '100%') =>
  `<picture><source media="(prefers-color-scheme: dark)" srcset="assets/dark/${name}.svg"><img src="assets/light/${name}.svg" alt="${cards.esc(alt)}" width="${width}"></picture>`;
const pairs = [];
for (let i = 0; i < cfg.projects.length; i += 2) {
  pairs.push(cfg.projects.slice(i, i + 2).map((p, k) =>
    `<a href="${p.url}">${pic(`project-${i + k + 1}`, `${p.name}: ${p.description}`, '49%')}</a>`).join('\n'));
}
const readme = `<div align="center">

${pic('header', `${cfg.fullName} — ${cfg.tagline}`)}
${pic('about', 'about — git log --graph')}
${pic('stack', `stack: ${cfg.stack.map(s => s.label).join(', ')}`)}
${pic('stats', `stats: ${bars.map(b => `${b.value} ${b.label}`).join(', ')}`)}
${pic('streak', `${stats.calendar.total} contributions in the last year`)}
${pic('projects', 'projects')}
${pairs.join('\n')}

${cfg.links.map((l, i) => `<a href="${l.url}">${pic(`link-${i + 1}`, l.label, '160')}</a>`).join('\n')}

${pic('footer', 'git push origin main')}

</div>
`;
await fs.writeFile(rel('README.md'), readme);

console.log(`✓ ${Object.keys(files).length} SVGs, README.md`);
console.log(`  commits ${stats.commits} · PRs ${stats.prs} · issues ${stats.issues} · followers ${stats.followers} · repos ${stats.repos}`);
console.log(`  ${stats.calendar.total} contributions · streak ${st.current.len} (longest ${st.longest.len}) · languages from ${langNote}`);
