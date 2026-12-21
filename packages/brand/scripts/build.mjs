#!/usr/bin/env node
// Builds the Carrot brand SVG assets from traced-paths.json + brand.config.json (zero dependencies).
// Usage: node scripts/build.mjs
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const pkg = path.resolve(here, '..');
const data = JSON.parse(await readFile(path.join(here, 'traced-paths.json'), 'utf8'));
const config = JSON.parse(await readFile(path.join(pkg, 'brand.config.json'), 'utf8'));
const fontB64 = (await readFile(path.join(pkg, 'fonts', 'LuckiestGuy-Regular.woff2'))).toString('base64');

const PALETTE = data.palette;
const [tx, ty] = config.viewBox.offset;
const SIZE = config.viewBox.size;
const [ax0, ay0, ax1, ay1] = data.artBounds;
const pad = 24;
const tightViewBox = `${ax0 - pad} ${ay0 - pad} ${ax1 - ax0 + pad * 2} ${ay1 - ay0 + pad * 2}`;
const squareSide = ax1 - ax0 + pad * 2;
const squareY = (ay0 + ay1) / 2 - squareSide / 2;
const squareViewBox = `${ax0 - pad} ${squareY} ${squareSide} ${squareSide}`;

const paths = (layers, indent = '    ') =>
  layers
    .map(
      (layer) =>
        `${indent}<path data-layer="${layer.name}" fill="${layer.fill}" fill-rule="evenodd" d="${layer.d}"/>`,
    )
    .join('\n');

const xmlHead = '<?xml version="1.0" encoding="UTF-8"?>\n';
const titleCase = (text) => text.charAt(0) + text.slice(1).toLowerCase();

/* ---------- original traced ASSIST variant (kept as a product badge) ---------- */
const canonical = `${xmlHead}<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SIZE} ${SIZE}" width="${SIZE}" height="${SIZE}" role="img" aria-labelledby="badge-title badge-desc">
  <title id="badge-title">Carrot Assist</title>
  <desc id="badge-desc">Carrot mascot giving a thumbs up inside a broken white ring, with arched CARROT and ASSIST lettering.</desc>
  <g transform="translate(${tx} ${ty})">
    <g id="emblem">
${paths(data.art)}
    </g>
    <g id="wordmark-top">
${paths(data.wordmarkTop)}
    </g>
    <g id="wordmark-bottom">
${paths(data.wordmarkBottom)}
    </g>
  </g>
</svg>
`;

/* ---------- editable badge template (live text on two arcs) ---------- */
const point = (cx, cy, r, deg) => {
  const a = (deg * Math.PI) / 180;
  return [+(cx + r * Math.cos(a)).toFixed(2), +(cy + r * Math.sin(a)).toFixed(2)];
};
const arc = (label) => {
  const { cx, cy, r, startAngle, endAngle, sweep } = label.arc;
  const [x1, y1] = point(cx + tx, cy + ty, r, startAngle);
  const [x2, y2] = point(cx + tx, cy + ty, r, endAngle);
  return `M${x1} ${y1} A${r} ${r} 0 0 ${sweep} ${x2} ${y2}`;
};
const TOP = config.label.top;
const BOTTOM = config.label.bottom;
const TOP_LABEL = config.defaults.top;
const BOTTOM_LABEL = config.defaults.bottom;
const FULL_NAME = `${titleCase(TOP_LABEL)} ${titleCase(BOTTOM_LABEL)}`;
const px = (value) => `${Number(value)}px`;

const template = `${xmlHead}<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SIZE} ${SIZE}" width="${SIZE}" height="${SIZE}" role="img" aria-labelledby="badge-title badge-desc" data-carrot-badge="true" data-default-top="${TOP_LABEL}" data-default-bottom="${BOTTOM_LABEL}" data-brand-config-version="${config.version}">
  <title id="badge-title">${FULL_NAME} badge</title>
  <desc id="badge-desc">Carrot mascot giving a thumbs up inside a broken white ring. The top and bottom labels are live text and can be replaced; defaults are ${TOP_LABEL} and ${BOTTOM_LABEL}.</desc>
  <defs>
    <style>
      @font-face { font-family: 'Carrot Badge'; src: url(data:font/woff2;base64,${fontB64}) format('woff2'); font-display: block; }
      .badge-label { font-family: 'Carrot Badge', 'Luckiest Guy', 'Pretendard Variable', 'Pretendard', 'Arial Black', sans-serif; font-weight: 400; fill: var(--carrot-badge-label-fill, ${PALETTE.paper}); stroke: var(--carrot-badge-label-stroke, ${PALETTE.ink}); stroke-linejoin: round; stroke-linecap: round; paint-order: stroke fill; text-anchor: middle; }
      .badge-label-top { font-size: ${px(TOP.maxSize)}; letter-spacing: ${px(TOP.tracking)}; stroke-width: ${TOP.stroke}; }
      .badge-label-bottom { font-size: ${px(BOTTOM.maxSize)}; letter-spacing: ${px(BOTTOM.tracking)}; stroke-width: ${BOTTOM.stroke}; }
    </style>
    <path id="badge-arc-top" d="${arc(TOP)}"/>
    <path id="badge-arc-bottom" d="${arc(BOTTOM)}"/>
  </defs>
  <g transform="translate(${tx} ${ty})">
    <g id="emblem">
${paths(data.art)}
    </g>
  </g>
  <g id="labels">
    <text id="badge-label-top" class="badge-label badge-label-top" data-badge-label="top" data-max-size="${TOP.maxSize}" data-min-size="${TOP.minSize}" data-fit-ratio="${TOP.fitRatio}" data-tracking-max="${TOP.trackingMax}" data-stroke="${TOP.stroke}"><textPath href="#badge-arc-top" startOffset="50%">${TOP_LABEL}</textPath></text>
    <text id="badge-label-bottom" class="badge-label badge-label-bottom" data-badge-label="bottom" data-max-size="${BOTTOM.maxSize}" data-min-size="${BOTTOM.minSize}" data-fit-ratio="${BOTTOM.fitRatio}" data-tracking-max="${BOTTOM.trackingMax}" data-stroke="${BOTTOM.stroke}"><textPath href="#badge-arc-bottom" startOffset="50%">${BOTTOM_LABEL}</textPath></text>
  </g>
</svg>
`;

/* ---------- emblem / mark variants ---------- */
const emblem = `${xmlHead}<svg xmlns="http://www.w3.org/2000/svg" viewBox="${tightViewBox}" role="img" aria-labelledby="emblem-title emblem-desc">
  <title id="emblem-title">Carrot emblem</title>
  <desc id="emblem-desc">Carrot mascot giving a thumbs up inside a broken white ring.</desc>
  <g id="emblem">
${paths(data.art, '    ')}
  </g>
</svg>
`;

const emblemSquare = `${xmlHead}<svg xmlns="http://www.w3.org/2000/svg" viewBox="${squareViewBox}" role="img" aria-labelledby="emblem-title emblem-desc">
  <title id="emblem-title">Carrot emblem</title>
  <desc id="emblem-desc">Carrot mascot giving a thumbs up inside a broken white ring.</desc>
  <g id="emblem">
${paths(data.art, '    ')}
  </g>
</svg>
`;

const lineInk = `${xmlHead}<svg xmlns="http://www.w3.org/2000/svg" viewBox="${tightViewBox}" fill="${PALETTE.ink}" role="img" aria-labelledby="line-title line-desc">
  <title id="line-title">Carrot emblem, line</title>
  <desc id="line-desc">One-colour line drawing of the Carrot mascot inside a broken ring.</desc>
  <g id="emblem-line" fill="${PALETTE.ink}">
    <path fill-rule="evenodd" d="${data.artLine[0].d}"/>
  </g>
</svg>
`;
const linePaper = `${xmlHead}<svg xmlns="http://www.w3.org/2000/svg" viewBox="${tightViewBox}" fill="${PALETTE.paper}" role="img" aria-labelledby="line-title line-desc">
  <title id="line-title">Carrot emblem, line (paper)</title>
  <desc id="line-desc">One-colour paper line drawing of the Carrot mascot inside a broken ring.</desc>
  <g id="emblem-line" fill="${PALETTE.paper}">
    <path fill-rule="evenodd" d="${data.artLine[0].d}"/>
  </g>
</svg>
`;

const favicon = emblemSquare.replace(
  '<title id="emblem-title">Carrot emblem</title>',
  '<title id="emblem-title">Carrot</title>',
);

const outputs = {
  'assets/badge/carrot-assist-badge.svg': canonical,
  'assets/badge/carrot-badge-template.svg': template,
  'assets/mark/carrot-emblem.svg': emblem,
  'assets/mark/carrot-emblem-square.svg': emblemSquare,
  'assets/mark/carrot-emblem-line-ink.svg': lineInk,
  'assets/mark/carrot-emblem-line-paper.svg': linePaper,
  'assets/icons/favicon.svg': favicon,
};

for (const [rel, content] of Object.entries(outputs)) {
  const file = path.join(pkg, rel);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, content, 'utf8');
  console.log(`${rel}\t${(Buffer.byteLength(content) / 1024).toFixed(1)} KB`);
}
console.log(`tight viewBox: ${tightViewBox}; square viewBox: ${squareViewBox}; defaults: ${TOP_LABEL} / ${BOTTOM_LABEL}`);
