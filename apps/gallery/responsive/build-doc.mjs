#!/usr/bin/env node
// Generates data-backed sections of apps/gallery/responsive/devices.md
// from responsive/devices.json. Zero dependencies.
// Usage: node apps/gallery/responsive/build-doc.mjs [--check]
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const data = JSON.parse(await readFile(path.join(here, 'devices.json'), 'utf8'));
const docPath = path.join(here, 'devices.md');
const checkOnly = process.argv.includes('--check');

const QUALITY = { measured: '실측 dp', catalog: '공개 프로필', estimate: '추정', guide: '검증 기준' };
const SOURCE = {
  windowinsets: 'Window Insets',
  breakpane: 'Breakpane',
  '1440px': '1440px',
  ihb: 'iHateBugs',
  samsung: '삼성 사양',
  m3: 'Material 3',
  apple: 'Apple/Breakpane',
};
const GROUP_TITLE = {
  fold: 'Galaxy Z Fold',
  flip: 'Galaxy Z Flip',
  mobile: '모바일',
  tablet: '태블릿',
  pc: 'PC · 노트북',
  boundary: '경계 · 스트레스',
};

const ppi = (device) =>
  device.inches && device.panelWidth && device.panelHeight
    ? Math.round(Math.hypot(device.panelWidth, device.panelHeight) / device.inches)
    : null;
const evidence = (device) => {
  const q = QUALITY[device.quality] || device.quality || '—';
  const s = SOURCE[device.source];
  return s ? `${q} · ${s}` : q;
};
const cell = (value) => String(value ?? '—').replace(/\|/g, '\\|').replace(/\n/g, ' ');

function table(devices, columns, rowFn) {
  const head = `| ${columns.map((c) => c.label).join(' | ')} |`;
  const sep = `| ${columns.map((c) => (c.align === 'right' ? '---:' : '---')).join(' | ')} |`;
  return [head, sep, ...devices.map((d) => `| ${rowFn(d).map(cell).join(' | ')} |`)].join('\n');
}

function foldTable() {
  const list = data.devices.filter((d) => d.group === 'fold');
  return table(
    list,
    [
      { label: '모델' },
      { label: '화면' },
      { label: '인치', align: 'right' },
      { label: '패널 px' },
      { label: 'DPR', align: 'right' },
      { label: 'CSS 뷰포트' },
      { label: 'PPI(계산)', align: 'right' },
      { label: '근거' },
    ],
    (d) => [
      `${d.model} (${d.year ?? '—'})`,
      d.state || '기본',
      d.inches ? `${d.inches}″` : '—',
      d.panelWidth ? `${d.panelWidth}×${d.panelHeight}` : '—',
      d.dpr ? `${d.dpr}×` : '—',
      `${d.width}×${d.height}`,
      ppi(d) ?? '—',
      evidence(d),
    ],
  );
}

function flipTable() {
  const list = data.devices.filter((d) => d.group === 'flip');
  return table(
    list,
    [
      { label: '모델' },
      { label: '화면' },
      { label: '인치', align: 'right' },
      { label: '패널 px' },
      { label: 'DPR', align: 'right' },
      { label: 'CSS 뷰포트' },
      { label: 'PPI(계산)', align: 'right' },
      { label: '근거' },
    ],
    (d) => [
      `${d.model} (${d.year ?? '—'})`,
      d.state || '기본',
      d.inches ? `${d.inches}″` : '—',
      d.panelWidth ? `${d.panelWidth}×${d.panelHeight}` : '—',
      d.dpr ? `${d.dpr}×` : '—',
      `${d.width}×${d.height}`,
      ppi(d) ?? '—',
      evidence(d),
    ],
  );
}

function otherTable() {
  const order = ['mobile', 'tablet', 'pc', 'boundary'];
  const list = order.flatMap((group) => data.devices.filter((d) => d.group === group));
  return table(
    list,
    [
      { label: '그룹' },
      { label: '기기' },
      { label: '상태' },
      { label: 'CSS 뷰포트' },
      { label: 'DPR', align: 'right' },
      { label: '패널 px' },
      { label: '화면', align: 'right' },
      { label: 'PPI(계산)', align: 'right' },
      { label: '근거' },
    ],
    (d) => [
      GROUP_TITLE[d.group] || d.group,
      d.model,
      d.state || '—',
      `${d.width}×${d.height}`,
      d.dpr ? `${d.dpr}×` : '—',
      d.panelWidth ? `${d.panelWidth}×${d.panelHeight}` : '—',
      d.inches ? `${d.inches}″` : '—',
      ppi(d) ?? '—',
      `${evidence(d)}${d.web === false ? ' (웹 대상 아님)' : ''}`,
    ],
  );
}

function stats() {
  const counts = data.meta.groups.map((g) => `${g.label} ${data.devices.filter((d) => d.group === g.id).length}개`);
  const nonWeb = data.devices.filter((d) => d.web === false).map((d) => `${d.model} ${d.state}`);
  return [
    `- 데이터 원본: \`apps/gallery/responsive/devices.json\` (${data.meta.updated} 기준)`,
    `- 프리셋 ${data.devices.length}개: ${counts.join(', ')}`,
    `- Material 3 폭 구간 ${data.meta.breakpoints.length}개, 대상 페이지 ${data.targets.length}개, 출처 ${data.meta.sources.length}개`,
    nonWeb.length ? `- 웹 대상 아님: ${nonWeb.join(', ')}` : '- 웹 대상 아님: 없음',
  ].join('\n');
}

const replacements = [
  ['STATS', stats()],
  ['FOLD', foldTable()],
  ['FLIP', flipTable()],
  ['OTHER', otherTable()],
];

const source = await readFile(docPath, 'utf8');
let next = source;
for (const [name, content] of replacements) {
  const pattern = new RegExp(
    `(<!-- AUTO:${name}:START -->)[\\s\\S]*?(<!-- AUTO:${name}:END -->)`,
    'm',
  );
  if (!pattern.test(next)) {
    console.error(`missing AUTO markers for ${name} in apps/gallery/responsive/devices.md`);
    process.exit(1);
  }
  next = next.replace(pattern, `$1\n${content}\n$2`);
}

if (checkOnly) {
  if (next !== source) {
    console.error('responsive device doc is out of date. Run: node apps/gallery/responsive/build-doc.mjs');
    process.exit(1);
  }
  console.log(`responsive doc check ok: ${data.devices.length} presets, ${data.targets.length} targets, generated tables match devices.json`);
} else {
  await writeFile(docPath, next, 'utf8');
  console.log(`updated apps/gallery/responsive/devices.md (${data.devices.length} presets)`);
}
