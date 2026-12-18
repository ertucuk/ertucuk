import zlib from 'node:zlib';

const SIG = [137, 80, 78, 71, 13, 10, 26, 10];

export function isPNG(buf) {
  return SIG.every((b, i) => buf[i] === b);
}

export function decodePNG(buf) {
  if (!isPNG(buf)) throw new Error('not a PNG');
  let pos = 8;
  let width, height, bitDepth, colorType, interlace;
  let palette = null;
  let trns = null;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('ascii', pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      interlace = data[12];
    } else if (type === 'PLTE') palette = data;
    else if (type === 'tRNS') trns = data;
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    pos += 12 + len;
  }
  if (bitDepth !== 8 || interlace !== 0) throw new Error(`unsupported PNG (depth ${bitDepth}, interlace ${interlace})`);
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colorType];
  if (!channels) throw new Error(`unsupported color type ${colorType}`);

  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const px = Buffer.alloc(stride * height);
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const out = px.subarray(y * stride, (y + 1) * stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? out[x - channels] : 0;
      const b = prev[x];
      const c = x >= channels ? prev[x - channels] : 0;
      let v = line[x];
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      out[x] = v & 255;
    }
    prev = out;
  }

  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const s = i * channels;
    let r, g, b, a = 255;
    if (colorType === 0) { r = g = b = px[s]; }
    else if (colorType === 2) { r = px[s]; g = px[s + 1]; b = px[s + 2]; }
    else if (colorType === 3) {
      const k = px[s];
      r = palette[k * 3]; g = palette[k * 3 + 1]; b = palette[k * 3 + 2];
      if (trns && k < trns.length) a = trns[k];
    } else if (colorType === 4) { r = g = b = px[s]; a = px[s + 1]; }
    else { r = px[s]; g = px[s + 1]; b = px[s + 2]; a = px[s + 3]; }
    rgba.set([r, g, b, a], i * 4);
  }
  return { width, height, data: rgba };
}

export function pixelate(img, n = 46, levels = 7) {
  const { width: w, height: h, data } = img;
  let x0 = w, y0 = h, x1 = 0, y1 = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (data[(y * w + x) * 4 + 3] > 40) {
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
  }
  if (x1 <= x0 || y1 <= y0) { x0 = 0; y0 = 0; x1 = w - 1; y1 = h - 1; }
  const side = Math.max(x1 - x0 + 1, y1 - y0 + 1);
  const cx = (x0 + x1) / 2;
  const sx = cx - side / 2;
  const sy = y1 + 1 - side;
  const cell = side / n;

  const lum = [];
  const grid = [];
  for (let gy = 0; gy < n; gy++) {
    const row = [];
    for (let gx = 0; gx < n; gx++) {
      let sa = 0, sl = 0, cnt = 0;
      const ax = sx + gx * cell, ay = sy + gy * cell;
      for (let yy = Math.floor(ay); yy < Math.ceil(ay + cell); yy++) {
        for (let xx = Math.floor(ax); xx < Math.ceil(ax + cell); xx++) {
          cnt++;
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          const i = (yy * w + xx) * 4;
          const a = data[i + 3] / 255;
          sa += a;
          sl += a * (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255;
        }
      }
      const alpha = cnt ? sa / cnt : 0;
      const l = sa ? sl / sa : 0;
      const visible = alpha > 0.5 && !(l > 0.97);
      row.push(visible ? l : null);
      if (visible) lum.push(l);
    }
    grid.push(row);
  }
  lum.sort((a, b) => a - b);
  const lo = lum[Math.floor(lum.length * 0.03)] ?? 0;
  const hi = lum[Math.floor(lum.length * 0.97)] ?? 1;
  return grid.map(row => row.map(l => {
    if (l === null) return -1;
    const t = Math.min(1, Math.max(0, (l - lo) / Math.max(1e-6, hi - lo)));
    return Math.min(levels - 1, Math.floor(t * levels));
  }));
}
