import crypto from 'node:crypto';
import { layoutText } from './font.mjs';

export const W = 840;
const FONT = `ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, 'Liberation Mono', monospace`;
const FADE_IN = 0.35;
const FADE_OUT = 0.45;
const HOLD = 5;
const PAUSE = 1;

export const esc = s => String(s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const n1 = v => String(Math.round(v * 100) / 100);
const fmt = v => Number(v).toLocaleString('en-US');

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class Anim {
  constructor() { this.used = new Set(); this.max = 0; }
  d(sec) {
    const q = Math.max(0, Math.round(sec * 20));
    this.used.add(q);
    this.max = Math.max(this.max, q / 20);
    return `d${q}`;
  }
  css() {
    return [...this.used].sort((a, b) => a - b).map(q => `.d${q}{animation-delay:${n1(q / 20)}s}`).join('');
  }
}

function doc({ w, h, title, anim, body, extraCss = '', defs = '' }) {
  const hold = anim.max + FADE_IN + HOLD;
  const T = hold + anim.max + FADE_OUT + PAUSE;
  const p = s => n1((s / T) * 100);
  const on = p(FADE_IN), off1 = p(hold), off2 = p(hold + FADE_OUT);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(title)}">
<title>${esc(title)}</title>
<style>
text{font-family:${FONT}}
.a{animation:b ${n1(T)}s linear infinite both}
.p{animation:p ${n1(T)}s ease-out infinite both;transform-box:fill-box;transform-origin:center}
.f{animation:f ${n1(T)}s linear infinite both}
.k{animation:k 1.1s steps(1) infinite}
@keyframes b{0%{opacity:0}${on}%{opacity:1}${off1}%{opacity:1}${off2}%{opacity:0}100%{opacity:0}}
@keyframes p{0%{opacity:0;transform:scale(.2)}${on}%{opacity:1;transform:scale(1)}${off1}%{opacity:1;transform:scale(1)}${off2}%{opacity:0;transform:scale(.2)}100%{opacity:0;transform:scale(.2)}}
@keyframes f{0%{fill-opacity:0}${on}%{fill-opacity:1}${off1}%{fill-opacity:1}${off2}%{fill-opacity:0}100%{fill-opacity:0}}
@keyframes k{0%{opacity:1}50%{opacity:0}}
${anim.css()}
${extraCss.replace(/\$T/g, n1(T)).replace(/\$P\(([\d.]+)\)/g, (_, s) => p(Number(s)))}
@media (prefers-reduced-motion:reduce){.a,.p,.f,.k,.s{animation:none!important}.s{opacity:0}}
</style>
${defs ? `<defs>${defs}</defs>` : ''}
${body}
</svg>
`;
}

const frame = (t, w, h, x = 0, y = 0) =>
  `<rect x="${x + 0.5}" y="${y + 0.5}" width="${w - 1}" height="${h - 1}" rx="8" fill="${t.card}" stroke="${t.border}"/>`;

function heading(t, x, y, label, cmd = '', extra = '') {
  const cx = x + 16 + label.length * 8.6 + 10;
  return `<rect x="${x}" y="${y - 10}" width="10" height="10" rx="1.5" fill="${t.accent}"/>`
    + `<text x="${x + 17}" y="${y}" font-size="14" font-weight="700" fill="${t.text}">${esc(label)}</text>`
    + (cmd ? `<text x="${cx}" y="${y}" font-size="12" fill="${t.muted}">${esc(cmd)}${extra ? `<tspan fill="${t.soft}" dx="10">${esc(extra)}</tspan>` : ''}</text>` : '');
}

function corner(t, anim, w, y = 14, delay = 0.2) {
  const x = w - 46;
  return `<g class="p ${anim.d(delay)}">`
    + `<rect x="${x}" y="${y}" width="7" height="7" rx="1" fill="${t.accent}"/>`
    + `<rect x="${x + 10}" y="${y}" width="7" height="7" rx="1" fill="${t.accent}"/>`
    + `<rect class="k" x="${x + 20}" y="${y}" width="7" height="7" rx="1" fill="${t.accent2}"/></g>`;
}

function wrap(text, max) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let cur = '';
  for (const w of words) {
    if (!cur) cur = w;
    else if ((cur + ' ' + w).length <= max) cur += ' ' + w;
    else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  return lines;
}

const clip = (s, max) => (s.length > max ? s.slice(0, max - 1) + '…' : s);

function lum(hex) {
  const v = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map(i => parseInt(v.slice(i, i + 2), 16) / 255)
    .map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function iconColor(t, hex) {
  if (!hex) return t.text;
  if (t.name === 'dark' && lum(hex) < 0.06) return t.text;
  if (t.name === 'light' && lum(hex) > 0.8) return t.text;
  return hex;
}

function icon(ic, x, y, size, fill) {
  const [, , vw, vh] = ic.viewBox.split(/\s+/).map(Number);
  const s = size / Math.max(vw, vh);
  return `<path transform="translate(${n1(x)} ${n1(y)}) scale(${n1(s * 1000) / 1000})" fill="${fill}" fill-rule="evenodd" d="${ic.d}"/>`;
}

export function header(t, { name, tagline, location, portrait, title }) {
  const H = 266;
  const anim = new Anim();
  const rand = rng(7);
  let body = frame(t, W, H);
  body += `<rect x="1" y="1" width="${W - 2}" height="${H - 2}" rx="8" fill="url(#glow)"/>`;

  const n = portrait.length;
  const cell = 5;
  const px = 14, py = 14, pw = 246, ph = H - 28;
  body += `<rect x="${px}" y="${py}" width="${pw}" height="${ph}" rx="6" fill="${t.panel}" stroke="${t.border}"/>`;
  const ox = px + (pw - n * cell) / 2 + 0.5;
  const oy = py + ph - n * cell - 4;
  let squares = '';
  portrait.forEach((row, gy) => row.forEach((lv, gx) => {
    if (lv < 0) return;
    const delay = 0.15 + rand() * 1.5 + ((n - gy) / n) * 0.7;
    squares += `<rect x="${ox + gx * cell}" y="${oy + gy * cell}" width="4" height="4" rx=".8" fill="${t.portrait[lv]}" class="a ${anim.d(delay)}"/>`;
  }));
  body += squares;

  const nx = px + pw + 14, nw = W - nx - 14;
  body += `<rect x="${nx}" y="${py}" width="${nw}" height="${ph}" rx="6" fill="${t.panel}" stroke="${t.border}"/>`;
  const L = layoutText(name);
  const c = Math.max(4, Math.floor(Math.min((nw - 44) / L.cols, 128 / L.rows)));
  const lx = nx + 22, ly = py + Math.round((ph - (L.rows * c + 50)) / 2);
  for (const cl of L.cells) {
    const delay = 0.4 + rand() * 1.6 + (cl.x / L.cols) * 0.4;
    body += `<rect x="${lx + cl.x * c}" y="${ly + cl.y * c}" width="${c - 2}" height="${c - 2}" rx="${n1(c / 7)}" fill="${t.accent}" class="a ${anim.d(delay)}"/>`;
  }
  const ty = ly + L.rows * c + 26;
  body += `<text x="${lx}" y="${ty}" font-size="14.5" font-weight="700" fill="${t.text}" class="a ${anim.d(2.3)}">${esc(clip(tagline, Math.floor((nw - 44) / 8.7)))}</text>`;
  body += `<g class="a ${anim.d(2.5)}"><rect x="${lx}" y="${ty + 14}" width="8" height="8" rx="1" fill="${t.accent}"/>`
    + `<text x="${lx + 15}" y="${ty + 22}" font-size="12" fill="${t.muted}">${esc(location)}</text></g>`;
  body += `<rect class="k" x="${lx + Math.min(tagline.length, Math.floor((nw - 44) / 8.7)) * 8.75 + 6}" y="${ty - 12}" width="8" height="15" fill="${t.accent}"/>`;
  body += corner(t, anim, W, 26);

  const defs = `<radialGradient id="glow" cx="0.17" cy="0.55" r="0.45"><stop offset="0" stop-color="${t.accent}" stop-opacity="${t.glow}"/><stop offset="1" stop-color="${t.accent}" stop-opacity="0"/></radialGradient>`;
  return doc({ w: W, h: H, title, anim, body, defs });
}

export function about(t, entries) {
  const anim = new Anim();
  const rowH = 27, top = 68;
  const H = top + (entries.length - 1) * rowH + 30;
  let body = frame(t, W, H) + heading(t, 22, 34, 'about', 'git log --graph');
  body += corner(t, anim, W);
  const gx = 36;
  entries.forEach((e, i) => {
    const y = top + i * rowH;
    const d = 0.3 + i * 0.32;
    if (i < entries.length - 1) {
      body += `<rect x="${gx - 1}" y="${y + 5}" width="2" height="${rowH - 10}" fill="${t.accent}" class="a ${anim.d(d + 0.18)}"/>`;
    }
    body += e.head
      ? `<rect x="${gx - 5}" y="${y - 5}" width="10" height="10" rx="1.5" fill="${t.card}" stroke="${t.accent}" stroke-width="2" class="p ${anim.d(d)}"/>`
      : `<rect x="${gx - 5}" y="${y - 5}" width="10" height="10" rx="1.5" fill="${t.accent}" class="p ${anim.d(d)}"/>`;
    const hash = crypto.createHash('sha1').update(e.msg).digest('hex').slice(0, 7);
    const headTxt = e.head ? `(HEAD -> main) ` : '';
    const room = Math.floor((W - 58 - 7 * 7.8 - 12 - 110) / 7.8) - headTxt.length;
    body += `<text x="58" y="${y + 4.5}" font-size="13" class="a ${anim.d(d + 0.08)}">`
      + `<tspan fill="${t.muted}">${hash}</tspan> `
      + (e.head ? `<tspan fill="${t.accent}" font-weight="700">${esc(headTxt.trim())}</tspan> ` : '')
      + `<tspan fill="${t.text}" font-weight="700">${esc(clip(e.msg, room))}</tspan></text>`;
    if (e.when) {
      body += `<text x="${W - 22}" y="${y + 4}" font-size="11" text-anchor="end" fill="${t.muted}" class="a ${anim.d(d + 0.12)}">${esc(e.when)}</text>`;
    }
  });
  return doc({ w: W, h: H, title: 'about — git log --graph', anim, body });
}

export function stack(t, items, icons) {
  const anim = new Anim();
  const perRow = 10, gap = 8, x0 = 22, top = 54, tileH = 78;
  const tileW = (W - 2 * x0 - (perRow - 1) * gap) / perRow;
  const rows = Math.ceil(items.length / perRow);
  const H = top + rows * tileH + (rows - 1) * gap + 22;
  let body = frame(t, W, H) + heading(t, 22, 34, 'stack', 'ls ~/stack | wc -l', String(items.length));
  body += corner(t, anim, W);
  items.forEach((it, i) => {
    const col = i % perRow, row = Math.floor(i / perRow);
    const x = x0 + col * (tileW + gap), y = top + row * (tileH + gap);
    const ic = icons[it.icon];
    const color = iconColor(t, it.color || ic?.hex);
    body += `<g class="p ${anim.d(0.25 + i * 0.07)}">`
      + `<rect x="${n1(x)}" y="${y}" width="${n1(tileW)}" height="${tileH}" rx="6" fill="${t.tile}" stroke="${t.border}"/>`
      + (ic ? icon(ic, x + tileW / 2 - 14, y + 14, 28, color) : '')
      + `<text x="${n1(x + tileW / 2)}" y="${y + 63}" font-size="10.5" text-anchor="middle" fill="${t.soft}">${esc(clip(it.label, 11))}</text>`
      + `</g>`;
  });
  return doc({ w: W, h: H, title: `stack — ${items.map(i => i.label).join(', ')}`, anim, body });
}

export function stats(t, bars, langs) {
  const anim = new Anim();
  const H = 266;
  const LW = 508, RX = LW + 16, RW = W - RX;
  let body = frame(t, LW, H) + frame(t, RW, H, RX, 0);
  body += heading(t, 22, 34, 'stats');
  body += heading(t, RX + 22, 34, 'languages');
  body += corner(t, anim, W);

  const maxSlabs = 13, slabH = 8, slabGap = 3, base = 222;
  const maxV = Math.max(1, ...bars.map(b => b.value));
  const step = (LW - 44) / bars.length, barW = 56;
  bars.forEach((b, i) => {
    const slabs = b.value <= 0 ? 0 : Math.max(1, Math.round(maxSlabs * Math.log10(b.value + 1) / Math.log10(maxV + 1)));
    const x = 22 + i * step + (step - barW) / 2;
    const d0 = 0.3 + i * 0.2;
    for (let k = 0; k < slabs; k++) {
      const y = base - (k + 1) * slabH - k * slabGap;
      const fill = k === slabs - 1 ? t.accent2 : t.accent;
      body += `<rect x="${n1(x)}" y="${y}" width="${barW}" height="${slabH}" rx="1.2" fill="${fill}" class="a ${anim.d(d0 + k * 0.06)}"/>`;
    }
    const topY = base - slabs * (slabH + slabGap) - 8;
    body += `<text x="${n1(x + barW / 2)}" y="${topY}" font-size="14" font-weight="700" text-anchor="middle" fill="${t.text}" class="a ${anim.d(d0 + slabs * 0.06 + 0.05)}">${fmt(b.value)}</text>`;
    body += `<rect x="${n1(x)}" y="${base + 3}" width="${barW}" height="2" fill="${t.dim}"/>`;
    body += `<text x="${n1(x + barW / 2)}" y="${base + 24}" font-size="11" text-anchor="middle" fill="${t.muted}">${esc(b.label)}</text>`;
  });

  const total = langs.reduce((s, l) => s + l.value, 0) || 1;
  const exact = langs.map(l => (l.value / total) * 100);
  const cells = exact.map(Math.floor);
  let left = 100 - cells.reduce((a, b) => a + b, 0);
  exact.map((v, i) => [v - Math.floor(v), i]).sort((a, b) => b[0] - a[0]).forEach(([, i]) => { if (left-- > 0) cells[i]++; });
  const wc = 13, wx = RX + 22, wy = 58;
  let k = 0;
  cells.forEach((cnt, li) => {
    for (let j = 0; j < cnt; j++, k++) {
      const gx = k % 10, gy = Math.floor(k / 10);
      body += `<rect x="${wx + gx * wc}" y="${wy + gy * wc}" width="11" height="11" rx="1.5" fill="${t.langs[li % t.langs.length]}" class="a ${anim.d(0.3 + k * 0.018)}"/>`;
    }
  });
  const lx = wx + 10 * wc + 16;
  langs.forEach((l, i) => {
    const y = wy + 10 + i * 21;
    const pct = (exact[i]).toFixed(1) + '%';
    body += `<g class="a ${anim.d(0.5 + i * 0.15)}">`
      + `<rect x="${lx}" y="${y - 9}" width="10" height="10" rx="1.5" fill="${t.langs[i % t.langs.length]}"/>`
      + `<text x="${lx + 16}" y="${y}" font-size="11" fill="${t.soft}">${esc(clip(l.name, 10))}</text>`
      + `<text x="${W - 20}" y="${y}" font-size="10.5" text-anchor="end" fill="${t.muted}">${pct}</text></g>`;
  });
  return doc({
    w: W, h: H, anim, body,
    title: `stats — ${bars.map(b => `${b.label} ${b.value}`).join(', ')}; languages — ${langs.map((l, i) => `${l.name} ${exact[i].toFixed(1)}%`).join(', ')}`,
  });
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fmtDay = iso => { const d = new Date(iso + 'T00:00:00Z'); return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`; };

export function streak(t, days, total, st) {
  const anim = new Anim();
  const cell = 11, x0 = 56, y0 = 86;
  const first = new Date(days[0].date + 'T00:00:00Z').getUTCDay();
  const pos = days.map((d, i) => ({ ...d, col: Math.floor((i + first) / 7), row: (i + first) % 7 }));
  const cols = pos[pos.length - 1].col + 1;
  const H = 214;
  let body = frame(t, W, H) + heading(t, 22, 34, 'streak');
  body += corner(t, anim, W);
  const starts = [];
  for (let col = 0, prev = -1; col < cols; col++) {
    const d = pos.find(q => q.col === col);
    const m = new Date(d.date + 'T00:00:00Z').getUTCMonth();
    if (m !== prev) starts.push({ col, m });
    prev = m;
  }
  starts.filter((s, i) => !(starts[i + 1] && starts[i + 1].col - s.col < 4) && s.col < cols - 2).forEach(s => {
    body += `<text x="${x0 + s.col * cell}" y="${y0 - 9}" font-size="10" fill="${t.muted}">${MONTHS[s.m]}</text>`;
  });
  [['Mon', 1], ['Wed', 3], ['Fri', 5]].forEach(([l, r]) => {
    body += `<text x="22" y="${y0 + r * cell + 8}" font-size="10" fill="${t.muted}">${l}</text>`;
  });
  const sweep = 0.032;
  for (const d of pos) {
    const fill = d.level > 0 ? t.levels[d.level] : t.empty;
    body += `<rect x="${x0 + d.col * cell}" y="${y0 + d.row * cell}" width="9" height="9" rx="1.5" fill="${fill}" class="a ${anim.d(0.2 + d.col * sweep + d.row * 0.006)}"/>`;
  }
  let scan = '';
  for (let c = 0; c < 2; c++) for (let r = 0; r < 7; r++) {
    scan += `<rect x="${x0 + (c - 1) * cell}" y="${y0 + r * cell}" width="9" height="9" rx="1.5" fill="${t.scan}" opacity="${c ? 0.95 : 0.45}"/>`;
  }
  body += `<g class="s">${scan}</g>`;
  const sweepEnd = 0.2 + cols * sweep;
  const extraCss = `.s{opacity:0;animation:s $Ts linear infinite both;animation-delay:.2s}`
    + `@keyframes s{0%{opacity:1;transform:translateX(0);animation-timing-function:steps(${cols},end)}`
    + `$P(${n1(sweepEnd - 0.2)})%{opacity:1;transform:translateX(${cols * cell}px)}`
    + `$P(${n1(sweepEnd - 0.15)})%{opacity:0;transform:translateX(${cols * cell}px)}100%{opacity:0;transform:translateX(${cols * cell}px)}}`;

  const sx = x0 + cols * cell + 22;
  const range = s => (s.len ? `${fmtDay(s.from)} – ${fmtDay(s.to)}` : '—');
  const block = (y, big, label, sub, d, color) =>
    `<g class="a ${anim.d(d)}"><text x="${sx}" y="${y}" font-size="${big.size}" font-weight="700" fill="${color}">${esc(big.text)}</text>`
    + `<text x="${sx}" y="${y + 15}" font-size="10.5" fill="${t.muted}">${esc(label)}</text>`
    + (sub ? `<text x="${sx}" y="${y + 28}" font-size="10" fill="${t.muted}" opacity=".75">${esc(sub)}</text>` : '') + `</g>`;
  const dayWord = n => `${fmt(n)} ${n === 1 ? 'day' : 'days'}`;
  body += block(72, { text: fmt(total), size: 22 }, 'contributions · 1 year', '', 1.9, t.accent);
  body += block(118, { text: dayWord(st.current.len), size: 15 }, 'current streak', range(st.current), 2.1, t.text);
  body += block(162, { text: dayWord(st.longest.len), size: 15 }, 'longest streak', range(st.longest), 2.3, t.text);
  return doc({
    w: W, h: H, anim, body, extraCss,
    title: `streak — ${total} contributions in the last year, current streak ${st.current.len} days, longest ${st.longest.len} days`,
  });
}

export function title(t, label, cmd) {
  const anim = new Anim();
  const H = 40;
  const body = heading(t, 22, 26, label, cmd);
  return doc({ w: W, h: H, title: `${label} — ${cmd}`, anim, body });
}

export function project(t, p, icons, i = 0) {
  const anim = new Anim();
  const w = 412, H = 152;
  let body = frame(t, w, H);
  body += corner(t, anim, w, 18, 0.15);
  body += `<g class="a ${anim.d(0.2)}">${icon(icons.repo, 20, 20, 16, t.muted)}</g>`;
  const name = clip(p.name, 26);
  body += `<text x="44" y="33" font-size="15" font-weight="700" fill="${t.accent}" xml:space="preserve">`;
  [...name].forEach((ch, k) => { body += `<tspan class="f ${anim.d(0.3 + k * 0.035)}">${esc(ch)}</tspan>`; });
  body += `</text>`;
  const bx = 44 + name.length * 9.1 + 10;
  if (p.badge) {
    const bw = p.badge.length * 6.4 + 14;
    body += `<g class="a ${anim.d(0.4 + name.length * 0.035)}"><rect x="${n1(bx)}" y="19" width="${n1(bw)}" height="19" rx="9.5" fill="none" stroke="${t.border}"/>`
      + `<text x="${n1(bx + bw / 2)}" y="32" font-size="10.5" text-anchor="middle" fill="${t.muted}">${esc(p.badge)}</text></g>`;
  }
  wrap(p.description, 52).slice(0, 3).forEach((line, k) => {
    body += `<text x="20" y="${64 + k * 18}" font-size="12" fill="${t.muted}" class="a ${anim.d(0.9 + k * 0.12)}">${esc(line)}</text>`;
  });
  let x = 20;
  (p.tags || []).forEach((tag, k) => {
    if (x > w - 40) return;
    const d = anim.d(1.3 + k * 0.1);
    if (k === 0) {
      body += `<g class="a ${d}"><rect x="${x}" y="${H - 31}" width="10" height="10" rx="5" fill="${t.accent}"/>`
        + `<text x="${x + 16}" y="${H - 22}" font-size="11.5" fill="${t.text}">${esc(tag)}</text></g>`;
      x += 16 + tag.length * 6.9 + 16;
    } else {
      body += `<text x="${x}" y="${H - 22}" font-size="11.5" fill="${t.muted}" class="a ${d}">${esc(tag)}</text>`;
      x += tag.length * 6.9 + 16;
    }
  });
  return doc({ w, h: H, title: `${p.name} — ${p.description}`, anim, body });
}

export function link(t, l, icons, i = 0) {
  const anim = new Anim();
  const w = 160, H = 46;
  const ic = icons[l.icon];
  const tw = l.label.length * 7.8;
  const total = 18 + 9 + tw;
  const x = (w - total) / 2;
  let body = frame(t, w, H);
  body += `<g class="p ${anim.d(0.2 + i * 0.12)}">${ic ? icon(ic, x, 14, 18, iconColor(t, l.color || ic.hex)) : ''}</g>`;
  body += `<text x="${n1(x + 27)}" y="28" font-size="13" font-weight="700" fill="${t.text}" class="a ${anim.d(0.35 + i * 0.12)}">${esc(l.label)}</text>`;
  return doc({ w, h: H, title: l.label, anim, body });
}

export function footer(t, objects) {
  const anim = new Anim();
  const H = 132;
  let body = frame(t, W, H);
  const cmd = 'git push origin main';
  body += `<text x="22" y="36" font-size="14" font-weight="700" xml:space="preserve"><tspan fill="${t.accent}" class="f ${anim.d(0.2)}">$</tspan><tspan> </tspan>`;
  [...cmd].forEach((ch, k) => { body += `<tspan fill="${t.text}" class="f ${anim.d(0.35 + k * 0.055)}">${esc(ch)}</tspan>`; });
  body += `</text>`;
  const typed = 0.35 + cmd.length * 0.055;
  body += `<text x="22" y="60" font-size="12" fill="${t.muted}" class="a ${anim.d(typed + 0.2)}">Writing objects: 100% (${fmt(objects)}/${fmt(objects)}), done.</text>`;
  const n = Math.floor((W - 44 + 3) / 15);
  for (let k = 0; k < n; k++) {
    body += `<rect x="${22 + k * 15}" y="72" width="12" height="12" rx="1.5" fill="${k % 9 === 8 ? t.accent2 : t.accent}" class="a ${anim.d(typed + 0.3 + k * 0.025)}"/>`;
  }
  const done = typed + 0.3 + n * 0.025 + 0.15;
  body += `<g class="a ${anim.d(done)}"><text x="22" y="112" font-size="12.5" fill="${t.soft}">Everything up-to-date</text>`
    + `<rect class="k" x="${22 + 21 * 7.6 + 8}" y="101" width="8" height="14" fill="${t.accent}"/></g>`;
  return doc({ w: W, h: H, title: `git push origin main — ${objects} objects`, anim, body });
}
