import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');
const ICONS_DIR = path.join(PROJECT_ROOT, 'icons');

const SIZES = [16, 32, 48, 128];
const SUPERSAMPLE = 4;

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let c = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    c = CRC_TABLE[(c ^ buffer[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);

  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);

  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePngRgba(width, height, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type: RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter: None
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });

  return Buffer.concat([
    PNG_SIGNATURE,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function mix(a, b, t) {
  return a + (b - a) * t;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function sdRoundedRect(px, py, cx, cy, hx, hy, r) {
  const qx = Math.abs(px - cx) - (hx - r);
  const qy = Math.abs(py - cy) - (hy - r);
  const ox = Math.max(qx, 0);
  const oy = Math.max(qy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - r;
}

function sdSegment(px, py, ax, ay, bx, by) {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const denom = bax * bax + bay * bay;
  const h = denom > 0 ? clamp((pax * bax + pay * bay) / denom, 0, 1) : 0;
  return Math.hypot(pax - bax * h, pay - bay * h);
}

function sdStar4(px, py, cx, cy, radius) {
  const dx = Math.abs(px - cx);
  const dy = Math.abs(py - cy);
  const p = 0.52;
  const d = (Math.pow(dx / radius, p) + Math.pow(dy / radius, p)) ** (1 / p) - 1;
  return d * radius * 0.48;
}

function blendOver(dst, sr, sg, sb, sa) {
  const a = clamp(sa, 0, 1);
  if (a <= 0) {
    return;
  }
  const inv = 1 - a;
  dst[0] = sr * a + dst[0] * inv;
  dst[1] = sg * a + dst[1] * inv;
  dst[2] = sb * a + dst[2] * inv;
  dst[3] = a + dst[3] * inv;
}

function sampleIcon(x, y, size) {
  const aa = 1.15 / (size * 0.5);
  const isSmall = size <= 20;

  // Normalized coordinates in [-1, 1]
  const bgDist = sdRoundedRect(x, y, 0, 0, 0.94, 0.94, 0.42);
  const bgMask = 1 - smoothstep(-aa, aa, bgDist);
  if (bgMask <= 0) {
    return [0, 0, 0, 0];
  }

  // Deep midnight rounded-square gradient (#181e2c -> #12161f -> #0b0e16)
  const vGrad = clamp((y + 0.94) / 1.88, 0, 1);
  let r = mix(24, 12, vGrad);
  let g = mix(31, 16, vGrad);
  let b = mix(46, 24, vGrad);

  // Subtle ambient cyan glow behind the TV
  const centerGlow = Math.exp(-((x * x + (y - 0.08) * (y - 0.08)) / 0.58));
  r += 6 * centerGlow * 0.45;
  g += 182 * centerGlow * 0.16;
  b += 242 * centerGlow * 0.2;

  const col = [r, g, b, 1];

  // Subtle cyan rim highlight inside the rounded square
  const rimWidth = isSmall ? 0.085 : 0.055;
  const rimInner = smoothstep(-rimWidth - aa, -rimWidth + aa, bgDist);
  const rimTopBias = mix(0.46, 0.16, vGrad);
  blendOver(col, 6, 182, 242, rimInner * rimTopBias);

  // TV geometry
  const tvCx = 0;
  const tvCy = 0.14;
  const tvHx = 0.62;
  const tvHy = 0.43;
  const tvRadius = 0.19;
  const strokeHalf = isSmall ? 0.072 : 0.056;

  const tvSdf = sdRoundedRect(x, y, tvCx, tvCy, tvHx, tvHy, tvRadius);

  // Inner TV screen dark fill
  const screenMask = 1 - smoothstep(-aa, aa, tvSdf + strokeHalf * 0.55);
  if (screenMask > 0) {
    const scrGrad = clamp((y - (tvCy - tvHy)) / (tvHy * 2), 0, 1);
    const sr = mix(10, 7, scrGrad);
    const sg = mix(15, 10, scrGrad);
    const sb = mix(24, 17, scrGrad);
    blendOver(col, sr, sg, sb, screenMask * 0.94);

    // Moon glow confined softly inside the TV screen
    const moonGlowDist = Math.hypot(x + 0.02, y - 0.13);
    const moonGlow = Math.exp(-(moonGlowDist * moonGlowDist) / 0.11);
    blendOver(col, 56, 208, 255, screenMask * moonGlow * 0.28);
  }

  // Two cute top antennas sprouting from TV top edge
  const antRadius = isSmall ? 0.068 : 0.054;
  const dAntL = sdSegment(x, y, -0.15, -0.29, -0.4, -0.61) - antRadius;
  const dAntR = sdSegment(x, y, 0.15, -0.29, 0.4, -0.61) - antRadius;
  const dTvFrame = Math.abs(tvSdf) - strokeHalf;
  const dBili = Math.min(dTvFrame, Math.min(dAntL, dAntR));

  // Soft outer cyan bloom around TV frame & antennas
  if (dBili > 0 && dBili < 0.14) {
    const bloom = Math.exp(-(dBili * dBili) / 0.0045) * 0.24;
    blendOver(col, 6, 182, 242, bloom);
  }

  // Iconic Bilibili cyan (#06B6F2) with gentle top highlight
  const biliMask = 1 - smoothstep(-aa, aa, dBili);
  if (biliMask > 0) {
    const sheen = clamp((-y + 0.65) / 1.35, 0, 1);
    const br = mix(6, 48, sheen * 0.45);
    const bg = mix(174, 212, sheen * 0.55);
    const bb = mix(236, 255, sheen * 0.45);
    blendOver(col, br, bg, bb, biliMask);
  }

  // Crescent moon inside the TV screen
  const moonOuter = Math.hypot(x + 0.055, y - 0.145) - (isSmall ? 0.255 : 0.245);
  const moonCut = Math.hypot(x - 0.08, y - 0.055) - (isSmall ? 0.21 : 0.205);
  const moonSdf = Math.max(moonOuter, -moonCut);

  if (moonSdf > 0 && moonSdf < 0.16) {
    const halo = Math.exp(-(moonSdf * moonSdf) / 0.0055) * 0.36;
    blendOver(col, 56, 208, 255, halo);
  }

  const moonMask = 1 - smoothstep(-aa, aa, moonSdf);
  if (moonMask > 0) {
    const mGrad = clamp((x + 0.28 + (y - 0.02)) / 0.52, 0, 1);
    const mr = mix(238, 120, mGrad * 0.72);
    const mg = mix(250, 224, mGrad * 0.72);
    const mb = 255;
    blendOver(col, mr, mg, mb, moonMask);
  }

  // Tiny glowing star spark nestled beside the crescent
  const starX = 0.225;
  const starY = 0.015;
  const starRadius = isSmall ? 0.11 : 0.095;
  const starSdf = sdStar4(x, y, starX, starY, starRadius);

  const starDist = Math.hypot(x - starX, y - starY);
  if (starDist < 0.22) {
    const sparkHalo = Math.exp(-(starDist * starDist) / 0.009) * 0.48;
    blendOver(col, 56, 208, 255, sparkHalo);
  }

  const starMask = 1 - smoothstep(-aa, aa, starSdf);
  if (starMask > 0) {
    blendOver(col, 240, 251, 255, starMask);
  }

  // Apply outer rounded-square alpha mask
  return [col[0], col[1], col[2], col[3] * bgMask];
}

function renderIconRgba(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const invSamples = 1 / (SUPERSAMPLE * SUPERSAMPLE);

  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      let accR = 0;
      let accG = 0;
      let accB = 0;
      let accA = 0;

      for (let sy = 0; sy < SUPERSAMPLE; sy += 1) {
        const fy = ((py + (sy + 0.5) / SUPERSAMPLE) / size) * 2 - 1;
        for (let sx = 0; sx < SUPERSAMPLE; sx += 1) {
          const fx = ((px + (sx + 0.5) / SUPERSAMPLE) / size) * 2 - 1;
          const [sr, sg, sb, sa] = sampleIcon(fx, fy, size);
          // Premultiplied accumulation prevents dark fringes on transparent edges
          accR += sr * sa;
          accG += sg * sa;
          accB += sb * sa;
          accA += sa;
        }
      }

      const avgA = accA * invSamples;
      const offset = (py * size + px) * 4;

      if (avgA > 0.0001) {
        const unpremul = 1 / (avgA * (SUPERSAMPLE * SUPERSAMPLE));
        rgba[offset] = clamp(Math.round(accR * unpremul), 0, 255);
        rgba[offset + 1] = clamp(Math.round(accG * unpremul), 0, 255);
        rgba[offset + 2] = clamp(Math.round(accB * unpremul), 0, 255);
        rgba[offset + 3] = clamp(Math.round(avgA * 255), 0, 255);
      } else {
        rgba[offset] = 0;
        rgba[offset + 1] = 0;
        rgba[offset + 2] = 0;
        rgba[offset + 3] = 0;
      }
    }
  }

  return rgba;
}

function main() {
  fs.mkdirSync(ICONS_DIR, { recursive: true });

  for (const size of SIZES) {
    const rgba = renderIconRgba(size);
    const png = encodePngRgba(size, size, rgba);
    const outPath = path.join(ICONS_DIR, `icon${size}.png`);
    fs.writeFileSync(outPath, png);
    console.log(`Generated ${outPath} (${png.length} bytes, ${size}x${size})`);
  }
}

main();
