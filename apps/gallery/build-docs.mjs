#!/usr/bin/env node
// Generates the Carrot Web design-system docs site: shared shell (topbar, collapsible sidebar,
// on-this-page TOC, mobile drawer), Getting started overview/resources, category overviews,
// and component/ foundation/ template pages. Run: node build-docs.mjs
import { buildGalleryLive } from '../web/scripts/build-gallery-live.mjs';
import { loadGalleryTokens, renderTokenDirectory, syncCatalogLabels } from './token-directory.mjs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
  flattenTokens,
  formatCssValue,
  isPureRef,
  refTarget,
  toVarName,
  contrastPairs,
} from '../../packages/tokens/tokens-core.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const contentDir = path.join(root, 'content');
const manifest = JSON.parse(await readFile(path.join(contentDir, 'docs.manifest.json'), 'utf8'));
const tokensRoot = path.join(root, '..', '..', 'packages', 'tokens');
const tokenManifest = JSON.parse(await readFile(path.join(tokensRoot, 'dist', 'tokens.manifest.json'), 'utf8'));
const pairCount = contrastPairs().length;
const highContrastCount = (tokenManifest.highContrastOverrides?.dark ?? 0) + (tokenManifest.highContrastOverrides?.light ?? 0);
const tokenCounts = tokenManifest.counts;
const [galleryTokens, settings, devices] = await Promise.all([
  loadGalleryTokens(tokensRoot),
  ...[
    '../web/src/entities/settings-catalog/generated/settings-catalog.json', 'responsive/devices.json',
  ].map(async (file) => JSON.parse(await readFile(path.join(root, file), 'utf8'))),
]);
const settingsStats = {
  total: settings.items.length,
  categories: settings.categories.length,
  groups: settings.categories.flatMap((category) => category.groups).length,
  visible: settings.items.filter((item) => !item.searchOnly && !item.detailParent).length,
  detail: settings.items.filter((item) => item.detailParent).length,
  searchOnly: settings.items.filter((item) => item.searchOnly).length,
  ...Object.fromEntries(settings.categories.map(({ id, groups }) => [id, groups.reduce((sum, group) => sum + group.count, 0)])),
};
const tokenStats = {
  primitive: tokenCounts.primitive,
  semantic: tokenCounts.semantic,
  component: tokenCounts.component,
  componentFiles: tokenCounts.componentFiles,
  publicTokens: tokenCounts.semantic + tokenCounts.component,
  highContrast: highContrastCount,
  contrastPairs: pairCount,
  contrasts: pairCount * 4,
};
function applyDocStats(raw) {
  const resolved = raw.replace(/\{\{\s*value\.([\w.-]+)\s*\}\}/g, (_, key) => esc(galleryTokens.value(key)));
  return resolved.replace(/\{\{\s*(token|settings)\.([a-zA-Z]+)\s*\}\}/g, (match, group, key) => {
    const stats = group === 'token' ? tokenStats : settingsStats;
    if (!Object.hasOwn(stats, key)) throw new Error(`Unknown stats placeholder: ${match}`);
    return String(stats[key]);
  });
}

const GETTING_STARTED = manifest.gettingStarted ?? [
  { slug: 'index', title: 'Overview', summary: '디자인 시스템 개요' },
  { slug: 'resources', title: 'Resources', summary: '도구와 리소스' },
];

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const decodeEntities = (s) =>
  s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ');

const SEARCH_ICON = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 4.5 4.5"/></svg>`;
const CLOSE_ICON = `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M3.5 3.5l9 9M12.5 3.5l-9 9"/></svg>`;
const MENU_ICON = `<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M2.5 5h13M2.5 9h13M2.5 13h13"/></svg>`;

const live = await buildGalleryLive();
const foundationExamples = new Map([['motion', 'sliding-indicator'], ['accessibility', 'skip-link']]);
const foundationByExample = new Map([...foundationExamples].map(([page, example]) => [example, page]));
const docPath = (slug) => foundationByExample.has(slug)
  ? 'foundations/' + foundationByExample.get(slug) + '.html' : 'components/' + slug + '.html';
const docSlugs = new Set(manifest.components.map((item) => item.slug));
if (docSlugs.size !== manifest.components.length) throw new Error('Duplicate component document slug');
const tokenGroup = (item) => item.tokenGroup ?? item.slug;

const tokenMaps = new Map();
async function componentTokens(slug) {
  if (!tokenMaps.has(slug)) {
    const file = path.join(tokensRoot, 'src', 'components', slug + '.tokens.json');
    const tokens = flattenTokens(JSON.parse(await readFile(file, 'utf8')));
    if (!tokens.size) throw new Error('Missing component tokens: ' + file);
    tokenMaps.set(slug, tokens);
  }
  return tokenMaps.get(slug);
}

// Descriptors may group siblings (padding.x/y) or use a prefix (button.fg.*).
const publicVars = new Set();
for (const { file } of tokenManifest.sources) {
  if (!file.startsWith('src/components/') && file !== 'src/semantic.dark.tokens.json') continue;
  const tokens = file.startsWith('src/components/')
    ? await componentTokens(path.basename(file, '.tokens.json'))
    : galleryTokens.semantic;
  for (const key of tokens.keys()) publicVars.add(toVarName(key));
}
for (const item of manifest.components) await componentTokens(tokenGroup(item));
for (const { slug, name, tokens } of live.values()) {
  if (!docSlugs.has(slug) && !manifest.foundations.some((x) => x.slug === foundationByExample.get(slug))) {
    throw new Error('Missing example document: ' + slug);
  }
  for (const key of tokens) {
    const parts = key.split('.');
    for (const suffix of parts.pop().split('/')) {
      const variable = toVarName([...parts, suffix].join('.'));
      const exists = suffix === '*'
        ? [...publicVars].some((v) => v.startsWith(variable.slice(0, -1)))
        : publicVars.has(variable);
      if (!exists) throw new Error(name + ' references an unknown public token: ' + key);
    }
  }
}

function liveAssets(base) {
  return `<link rel="stylesheet" href="${base}dist/examples.css" />
  <script type="module" src="${base}dist/examples.js"></script>`;
}

function liveSection(meta, catalog = false) {
  const { name, slug, status, summary, api } = meta;
  const title = catalog
    ? `<h3><a href="${docPath(slug)}#live-${slug}">${esc(name)}</a></h3>`
    : `<h2 id="live-${slug}">${esc(name)} 직접 사용하기</h2>`;
  return `<section class="live-example">
    ${title}
    <p><code>@carrot/ui</code> · ${esc(status)} · ${esc(summary)}</p>
    <p>주요 API <code>${esc(api)}</code></p>
    <div data-live-demo="${slug}">예시를 불러오는 중입니다.</div>
  </section>`;
}

function implementationLabel(slug) {
  const meta = live.get(slug);
  return meta ? '@carrot/ui · ' + meta.status : '설계 패턴 · 공용 컴포넌트 미제공';
}

const COMPONENT_GROUPS = [
  { title: '입력과 선택', slugs: ['button', 'icon-button', 'field', 'number-field', 'textarea', 'search-field', 'select', 'switch', 'checkbox', 'radio', 'media-controls', 'slider', 'segmented', 'toggle-group', 'chip'] },
  { title: '내비게이션과 오버레이', slugs: ['tabs', 'breadcrumb', 'pagination', 'menu', 'dropdown', 'command-palette', 'tooltip', 'popover', 'dialog', 'drawer', 'alert-dialog'] },
  { title: '피드백과 로딩', slugs: ['badge', 'banner', 'toast', 'empty-state', 'progress', 'spinner', 'skeleton'] },
  { title: '레이아웃과 데이터', slugs: ['top', 'row', 'readout', 'stat-card', 'card', 'divider', 'avatar', 'link', 'kbd', 'code-block', 'timeline', 'scroll-area', 'accordion', 'table'] },
];

function groupedComponents() {
  const known = new Set(COMPONENT_GROUPS.flatMap((g) => g.slugs));
  const groups = COMPONENT_GROUPS.map((g) => ({
    title: g.title,
    items: g.slugs.map((slug) => manifest.components.find((c) => c.slug === slug)).filter(Boolean),
  }));
  const rest = manifest.components.filter((c) => !known.has(c.slug));
  if (rest.length) groups.push({ title: '기타', items: rest });
  return groups;
}

// ---------------------------------------------------------------------------
// Navigation
// ---------------------------------------------------------------------------
function toolLinks(base) {
  const pkg = base === '' ? '../../packages' : '../../../packages';
  return [
    [`${base}responsive/`, 'Responsive Lab', '기기 프리셋 폴드 반응형 검증'],
    [`${base}catalog.html`, '라이브 카탈로그', '토큰 컴포넌트 보드 데모 검증'],
    [`${pkg}/brand/preview/index.html`, '브랜드 보드', '배지 라벨 엠블럼 자산'],
  ];
}

function navHtml(base, activePath) {
  const cur = (sitePath) => (sitePath === activePath ? ' aria-current="page"' : '');
  const docLink = (sitePath, label, keywords = '') =>
    `<a href="${base}${sitePath}" data-doc-link="${esc(`${label} ${keywords}`.trim())}"${cur(sitePath)}>${esc(label)}</a>`;
  const activeGroup = activePath.startsWith('foundations/')
    ? 'foundations'
    : activePath.startsWith('components/')
      ? 'components'
      : activePath.startsWith('templates/')
        ? 'templates'
        : 'getting-started';
  const group = (key, label, body, count = null) => {
    const open = key === activeGroup;
    return `<details class="docs-nav__group" data-nav-group="${key}" data-default-open="${open}"${open ? ' open' : ''}>
        <summary class="docs-nav__summary"><span class="docs-nav__label">${esc(label)}</span><span class="docs-nav__meta">${count != null ? `<span class="docs-nav__count">${count}</span>` : ''}<span class="docs-nav__chev" aria-hidden="true"></span></span></summary>
        <div class="docs-nav__group-body">${body}</div>
      </details>`;
  };

  const gettingLinks = GETTING_STARTED.map((item) => {
    const sitePath = item.slug === 'index' ? 'index.html' : `${item.slug}.html`;
    return docLink(sitePath, item.title, item.summary);
  }).join('');
  const gettingBody = `<div class="docs-nav__links" data-doc-group>${gettingLinks}</div>`;

  const foundLinks = [
    docLink('foundations/index.html', 'Foundations 개요', 'foundations index 전체 목록'),
    ...manifest.foundations.map((item) => docLink(`foundations/${item.slug}.html`, item.title, `foundations ${item.slug} ${item.summary}`)),
  ].join('');
  const foundBody = `<div class="docs-nav__links" data-doc-group>${foundLinks}</div>`;

  const compOverview = `<div class="docs-nav__links docs-nav__links--overview" data-doc-group>${docLink('components/index.html', 'Components 개요', 'components index 전체 목록')}</div>`;
  const compGroups = groupedComponents()
    .map(
      (g) =>
        `<div class="docs-nav__subgroup" data-doc-group><p class="docs-nav__sub">${esc(g.title)}</p><div class="docs-nav__links">${g.items
          .map((item) => docLink(`components/${item.slug}.html`, item.title, `components ${g.title} ${item.slug} ${item.summary}`))
          .join('')}</div></div>`,
    )
    .join('');
  const compBody = compOverview + compGroups;

  const tplLinks = manifest.templates
    .map((item) => docLink(`templates/${item.slug}.html`, item.slug === 'index' ? '템플릿 개요' : item.title, `templates ${item.slug} ${item.summary}`))
    .join('');
  const tplBody = `<div class="docs-nav__links" data-doc-group>${tplLinks}</div>`;

  const toolsBody = `<div class="docs-nav__tools" data-doc-group><p class="docs-nav__tools-title">도구</p><div class="docs-nav__links">${toolLinks(base)
    .map(
      ([href, label, keywords]) =>
        `<a href="${href}" target="_blank" rel="noopener" data-doc-link="${esc(`${label} ${keywords} (새 창)`)}">${esc(label)}<span class="docs-nav__ext" aria-hidden="true">↗</span><span class="sr-only"> (새 창)</span></a>`,
    )
    .join('')}</div></div>`;

  return `<div class="docs-nav__filter"><span class="docs-nav__filter-icon">${SEARCH_ICON}</span><input type="search" data-doc-filter placeholder="찾기 (Button, 토큰…)" aria-label="문서 찾기" autocomplete="off" spellcheck="false" /><kbd class="docs-nav__filter-kbd" aria-hidden="true">/</kbd></div>
      <p class="sr-only" data-doc-status aria-live="polite"></p>
      <p class="docs-nav__empty" data-doc-empty hidden>검색 결과가 없습니다.</p>
      ${group('getting-started', 'Getting started', gettingBody)}
      ${group('foundations', 'Foundations', foundBody, manifest.foundations.length)}
      ${group('components', 'Components', compBody, manifest.components.length)}
      ${group('templates', 'Templates', tplBody, manifest.templates.length)}
      ${toolsBody}`;
}

// ---------------------------------------------------------------------------
// TOC + page shell
// ---------------------------------------------------------------------------
function prepareToc(body, { tokens = false } = {}) {
  let n = 0;
  const tocItems = [];
  const out = body.replace(/<h2(\s[^>]*)?>([\s\S]*?)<\/h2>/g, (m, attrs = '', inner) => {
    const idm = attrs.match(/\sid="([^"]+)"/);
    let id = idm ? idm[1] : '';
    let nextAttrs = attrs;
    if (!id) {
      id = `sec-${++n}`;
      nextAttrs = `${attrs} id="${id}"`;
    }
    const label = decodeEntities(inner.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
    tocItems.push({ id, label });
    return `<h2${nextAttrs}>${inner}</h2>`;
  });
  if (tokens) tocItems.push({ id: 'doc-tokens', label: '컴포넌트 토큰', tokens: true });
  return { body: out, tocItems };
}

function tocHtml(items) {
  if (!items.length) return '';
  return `<nav class="doc-toc" aria-label="이 페이지에서">
        <p class="doc-toc__heading">이 페이지에서</p>
        <ul class="doc-toc__list">
          ${items.map((it) => `<li><a href="#${esc(it.id)}"${it.tokens ? ' data-toc-tokens' : ''}>${esc(it.label)}</a></li>`).join('\n          ')}
        </ul>
      </nav>`;
}

function layout({
  title,
  summary,
  categoryLabel,
  category,
  slug,
  body,
  tocItems = [],
  overview = null,
  pager = '',
  base = '../',
  activePath,
  isHome = false,
  crumbLast = null,
}) {
  const pageTitle = `${title} | Carrot Web Design System`;
  const rootBack = base === '' ? '../../' : '../../../';
  const brandBase = `${rootBack}packages/brand/`;
  const cssBase = base === '' ? 'assets/' : '../assets/';
  const nav = navHtml(base, activePath);
  const toc = tocHtml(tocItems);
  const shellClass = toc ? 'doc-shell' : 'doc-shell doc-shell--no-toc';

  let crumbs = '';
  if (!isHome) {
    const last = crumbLast ?? (overview ? categoryLabel : title);
    if (overview) {
      crumbs = `<nav class="doc-crumbs" aria-label="현재 위치"><a href="${base}index.html">Overview</a><span aria-hidden="true">/</span><span aria-current="page">${esc(last)}</span></nav>`;
    } else {
      const catHref = ['foundations', 'components', 'templates'].includes(category) ? `${category}/index.html` : 'index.html';
      crumbs = `<nav class="doc-crumbs" aria-label="현재 위치"><a href="${base}index.html">Overview</a><span aria-hidden="true">/</span><a href="${base}${catHref}">${esc(categoryLabel)}</a><span aria-hidden="true">/</span><span aria-current="page">${esc(title)}</span></nav>`;
    }
  }

  return `<!doctype html>
<html lang="ko" data-theme="dark">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content" />
  <meta name="description" content="${esc(summary)}" />
  <title>${esc(pageTitle)}</title>
  <link rel="icon" href="${brandBase}assets/icons/favicon.svg" type="image/svg+xml" />
  <link rel="icon" href="${brandBase}assets/icons/favicon.ico" sizes="any" />
  <script>
    // Pre-paint theme (same storage key as the docs toggle); default stays dark.
    (function () {
      try {
        var t = localStorage.getItem('cw-tokens-theme');
        if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
      } catch (e) {}
    })();
  </script>
  <link rel="stylesheet" href="${brandBase}fonts.css" />
  <link rel="stylesheet" href="${rootBack}packages/tokens/dist/tokens.css" />
  <link rel="stylesheet" href="${cssBase}site-chrome.css" />
  <link rel="stylesheet" href="${cssBase}docs.css" />${body.includes('data-live-demo=') || body.includes('data-loading-sample') ? '\n  ' + liveAssets(base) : ''}
</head>
<body>
  <a class="skip-link" href="#docMain">본문으로 건너뛰기</a>
  <header class="docs-topbar">
    <div class="docs-topbar__left">
      <button class="docs-menu-btn" type="button" data-mobile-nav-open aria-haspopup="dialog" aria-controls="docsNavDialog">${MENU_ICON}<span>메뉴</span></button>
      <a class="docs-brand" href="${base}index.html">
        <img class="docs-brand__mark" src="${brandBase}assets/mark/carrot-emblem-square.svg" alt="" width="24" height="24" />
        <span class="docs-brand__name">Carrot Web</span>
        <span class="docs-brand__sep" aria-hidden="true">/</span>
        <span class="docs-brand__crumb">Design System</span>
      </a>
    </div>
    <div class="docs-topbar__actions">
      <span class="docs-version">v1.3</span>
      <button class="docs-theme-btn" data-theme-toggle type="button">라이트로 보기</button>
    </div>
  </header>
  <div class="docs-layout">
    <aside class="docs-side">
      <nav class="docs-nav" data-docs-nav aria-label="디자인 시스템 문서">
        ${nav}
      </nav>
    </aside>
    <main class="docs-main" id="docMain" tabindex="-1">
      <div class="${shellClass}">
        <article class="doc-article">
          ${crumbs}
          ${body}
          ${pager ? `          ${pager}\n` : ''}          <footer class="doc-footer"><span>Carrot Web Design System · Warm Graphite &amp; Ember v1.3</span><a href="${base}index.html">개요로 돌아가기</a></footer>
        </article>
        ${toc ? `        ${toc}\n` : ''}      </div>
    </main>
  </div>
  <dialog class="docs-drawer" id="docsNavDialog" aria-labelledby="docsDrawerTitle">
    <div class="docs-drawer__head">
      <span class="docs-drawer__title" id="docsDrawerTitle">문서 메뉴</span>
      <button class="docs-drawer__close" type="button" data-mobile-nav-close aria-label="메뉴 닫기">${CLOSE_ICON}</button>
    </div>
    <div class="docs-drawer__body">
      <nav class="docs-nav" data-docs-nav aria-label="디자인 시스템 문서 (모바일)">
        ${nav}
      </nav>
    </div>
  </dialog>
  <script src="${cssBase}docs.js" defer></script>
</body>
</html>
`;
}

// ---------------------------------------------------------------------------
// Tokens table inside a collapsed disclosure
// ---------------------------------------------------------------------------
function tokenValueDisplay(token) {
  const v = token.value;
  if (isPureRef(v)) {
    const ref = refTarget(v);
    return `var(${toVarName(ref)}) <span class="doc-token-value">← {${esc(ref)}}</span>`;
  }
  if (typeof v === 'string') return `<code>${esc(v)}</code>`;
  try {
    return `<code>${esc(formatCssValue(token))}</code>`;
  } catch {
    return `<code>${esc(JSON.stringify(v))}</code>`;
  }
}

function componentTokenRows(map) {
  return [...map.entries()]
    .map(
      ([key, token]) =>
        `<tr><td><code>${esc(toVarName(key))}</code></td><td><code>${esc(token.type ?? '')}</code></td><td>${tokenValueDisplay(token)}</td></tr>`,
    )
    .join('\n              ');
}

const INLINE_TOKEN_TABLES_MARKER = /<!--\s*component-token-tables:\s*([a-z0-9,\s-]+)\s*-->/i;

async function inlineComponentTokenTables(raw) {
  const match = raw.match(INLINE_TOKEN_TABLES_MARKER);
  if (!match) return raw;
  const blocks = [];
  for (const rawSlug of match[1].split(',')) {
    const slug = rawSlug.trim();
    if (!slug) continue;
    const map = await componentTokens(slug);
    blocks.push(`<details class="doc-tokens">
  <summary class="doc-tokens__summary">
    <span class="doc-tokens__title">${esc(slug)}</span>
    <span class="doc-tokens__meta">${map.size}개 · 별칭 표</span>
    <span class="doc-tokens__chev" aria-hidden="true"></span>
  </summary>
  <div class="doc-tokens__body">
    <p class="doc-tokens__desc"><code>@carrot/tokens</code>의 <code>src/components/${esc(slug)}.tokens.json</code>에서 생성한 공개 토큰 ${map.size}개입니다. 컴포넌트 CSS는 semantic과 component 토큰을 사용하며, 별칭이나 색상 조합으로 값을 지정합니다.</p>
    <div class="table-wrap">
      <table class="doc-table doc-table--tokens">
        <thead><tr><th>Token</th><th>Type</th><th>Value / alias</th></tr></thead>
        <tbody>
              ${componentTokenRows(map)}
        </tbody>
      </table>
    </div>
  </div>
</details>`);
  }
  if (!blocks.length) return raw;
  const section = `<section class="doc-section doc-section--tokens">
  <h2>컴포넌트 토큰</h2>
  <p>아래 표는 <code>@carrot/tokens</code>의 컴포넌트별 원본에서 생성합니다. 별칭을 따라가면 테마별 값이 정해지는 과정을 확인할 수 있습니다.</p>
  <div class="doc-token-groups">
${blocks.join('\n')}
  </div>
</section>`;
  return raw.replace(INLINE_TOKEN_TABLES_MARKER, section);
}

async function componentTokensSection(slug) {
  const map = await componentTokens(slug);
  const rows = componentTokenRows(map);
  return `
<div class="doc-section doc-section--tokens" id="doc-tokens">
  <details class="doc-tokens">
    <summary class="doc-tokens__summary">
      <span class="doc-tokens__title">컴포넌트 토큰</span>
      <span class="doc-tokens__meta">${map.size}개 · 별칭 표</span>
      <span class="doc-tokens__chev" aria-hidden="true"></span>
    </summary>
    <div class="doc-tokens__body">
      <p class="doc-tokens__desc"><code>@carrot/tokens</code>의 <code>src/components/${esc(slug)}.tokens.json</code>에서 생성한 공개 토큰 ${map.size}개입니다. 컴포넌트 CSS는 semantic과 component 토큰을 사용하며, 별칭이나 색상 조합으로 값을 지정합니다.</p>
      <div class="table-wrap">
        <table class="doc-table doc-table--tokens">
          <thead><tr><th>Token</th><th>Type</th><th>Value / alias</th></tr></thead>
          <tbody>
              ${rows}
          </tbody>
        </table>
      </div>
    </div>
  </details>
</div>`;
}

// ---------------------------------------------------------------------------
// Pages
// ---------------------------------------------------------------------------
function pagerHtml(category, slug) {
  const items = manifest[category] ?? [];
  const idx = items.findIndex((item) => item.slug === slug);
  if (idx === -1) return '';
  const prev = idx > 0 ? items[idx - 1] : null;
  const next = idx < items.length - 1 ? items[idx + 1] : null;
  if (!prev && !next) return '';
  const link = (item, dir) =>
    `<a class="doc-pager__link${dir === 'next' ? ' doc-pager__link--next' : ''}" href="${item.slug}.html"><span class="doc-pager__label">${dir === 'prev' ? '이전' : '다음'}</span><span class="doc-pager__title">${esc(item.title)}</span></a>`;
  return `<nav class="doc-pager" aria-label="이전 및 다음 문서">${prev ? link(prev, 'prev') : ''}${next ? link(next, 'next') : ''}</nav>`;
}

async function buildCategory(category, categoryLabel) {
  const items = manifest[category];
  for (const item of items) {
    const partialPath = path.join(contentDir, category, `${item.slug}.html`);
    let raw = await inlineComponentTokenTables(applyDocStats((await readFile(partialPath, 'utf8')).trimEnd()));
    if (category === 'foundations' && item.slug === 'tokens') {
      if (!raw.includes('<!-- token-directory -->')) throw new Error('Missing token directory marker');
      const directory = renderTokenDirectory({ ...galleryTokens, tokenMaps, esc, searchIcon: SEARCH_ICON });
      raw = raw.replace('<!-- token-directory -->', () => directory);
    }
    const meta = category === 'components' ? live.get(item.slug)
      : category === 'foundations' ? live.get(foundationExamples.get(item.slug)) : undefined;
    if (category === 'components') {
      raw = raw.replace('<p class="doc-kicker">Component</p>',
        `<p class="doc-kicker">${esc(implementationLabel(item.slug))}</p>`);
    }
    if (meta) {
      if (!raw.includes('</header>')) throw new Error('Missing example insertion point for ' + meta.name);
      raw = raw.replace('</header>', '</header>\n' + liveSection(meta));
    }
    const tokensHtml = category === 'components' ? await componentTokensSection(tokenGroup(item)) : '';
    raw += tokensHtml ? `\n${tokensHtml}` : '';
    const { body, tocItems } = prepareToc(raw, { tokens: Boolean(tokensHtml) });
    const html = layout({
      title: item.title,
      summary: item.summary,
      categoryLabel,
      category,
      slug: item.slug,
      body,
      tocItems,
      pager: pagerHtml(category, item.slug),
      base: '../',
      activePath: `${category}/${item.slug}.html`,
    });
    const outDir = path.join(root, category);
    await mkdir(outDir, { recursive: true });
    await writeFile(path.join(outDir, `${item.slug}.html`), html, 'utf8');
    console.log(`docs: ${category}/${item.slug}.html`);
  }
}

function indexItem(href, title, summary, meta) {
  return `<a class="doc-index__item" href="${href}">
            <span class="doc-index__title">${esc(title)}${meta ? `<span class="doc-index__meta">${esc(meta)}</span>` : ''}</span>
            <span class="doc-index__summary">${esc(summary)}</span>
          </a>`;
}

async function buildOverviews() {
  const tokenTags = `primitive ${tokenCounts.primitive}, semantic ${tokenCounts.semantic}×2 (+고대비 오버레이 ${highContrastCount}), component ${tokenCounts.component} (${tokenCounts.componentFiles} 파일)`;
  const contrastTag = `대비 ${pairCount}쌍 × 4 변형 = ${pairCount * 4}`;

  const fRaw = `<header class="doc-head">
  <p class="doc-kicker">Foundations</p>
  <h1>Foundations</h1>
  <p class="doc-lead">토큰과 시각 규칙의 기초 문서입니다. 색, 타이포, 간격, 레이아웃, 모션, 상태, 아이콘, 형태, 테마, 접근성, 언어, 문구 순으로 읽으면서 시스템 전체를 이해할 수 있습니다.</p>
  <div class="doc-tags"><span class="doc-tag">${manifest.foundations.length}개 문서</span><span class="doc-tag">${esc(tokenTags)}</span><span class="doc-tag">${esc(contrastTag)}</span></div>
</header>
<section class="doc-section">
  <h2>기초 가이드</h2>
  <p>${manifest.foundations.length}개 문서를 주제별로 정리했습니다. 카드를 선택하면 해당 문서로 이동합니다.</p>
  <div class="doc-index">
          ${manifest.foundations.map((item) => indexItem(`${item.slug}.html`, item.title, item.summary)).join('\n          ')}
  </div>
</section>`;
  const fPrep = prepareToc(fRaw);
  await writeFile(
    path.join(root, 'foundations', 'index.html'),
    layout({
      title: 'Foundations',
      summary: 'Carrot Web Foundations 전체 목록',
      categoryLabel: 'Foundations',
      category: 'foundations',
      slug: '',
      body: fPrep.body,
      tocItems: fPrep.tocItems,
      overview: 'foundations',
      crumbLast: 'Foundations',
      base: '../',
      activePath: 'foundations/index.html',
    }),
    'utf8',
  );
  console.log('docs: foundations/index.html');

  const groups = groupedComponents();
  const groupSections = [];
  for (const group of groups) {
    const cards = [];
    for (const item of group.items) {
      const count = (await componentTokens(tokenGroup(item))).size;
      cards.push(indexItem(`${item.slug}.html`, item.title, item.summary, `${live.has(item.slug) ? '@carrot/ui · ' + live.get(item.slug).status : '설계 패턴'} · 토큰 ${count}개`));
    }
    groupSections.push(`<section class="doc-section" aria-labelledby="compGroup${groupSections.length}">
  <h2 id="compGroup${groupSections.length}">${esc(group.title)}</h2>
  <div class="doc-index">
          ${cards.join('\n          ')}
  </div>
</section>`);
  }
  const cRaw = `<header class="doc-head">
  <p class="doc-kicker">Components</p>
  <h1>Components</h1>
  <p class="doc-lead">컴포넌트와 설계 패턴을 함께 정리했습니다. <a href="../catalog.html#solid">공용 Solid 컴포넌트 ${live.size}종</a>을 직접 조작할 수 있습니다. <a href="../foundations/motion.html#live-sliding-indicator">SlidingIndicator</a>는 모션 문서에서 다룹니다.</p>
  <div class="doc-tags"><span class="doc-tag">${manifest.components.length}개 컴포넌트</span><span class="doc-tag">${tokenCounts.componentFiles}개 토큰 파일</span><span class="doc-tag">ARIA, 키보드, 토큰 표</span></div>
</header>
${groupSections.join('\n')}`;
  const cPrep = prepareToc(cRaw);
  await writeFile(
    path.join(root, 'components', 'index.html'),
    layout({
      title: 'Components',
      summary: 'Carrot Web Components 전체 목록',
      categoryLabel: 'Components',
      category: 'components',
      slug: '',
      body: cPrep.body,
      tocItems: cPrep.tocItems,
      overview: 'components',
      crumbLast: 'Components',
      base: '../',
      activePath: 'components/index.html',
    }),
    'utf8',
  );
  console.log('docs: components/index.html');
}

function renderFoundationsTable() {
  return `<div class="table-wrap">
  <table class="doc-table hub-resource-table">
    <thead><tr><th>리소스</th><th>무엇을 찾을 수 있나요?</th></tr></thead>
    <tbody>
      ${manifest.foundations
        .map((f) => `<tr><td><a href="foundations/${f.slug}.html">${esc(f.title)}</a></td><td>${esc(f.summary)}</td></tr>`)
        .join('\n      ')}
    </tbody>
  </table>
</div>`;
}

function renderComponentsDirectory() {
  return `<div class="hub-directory">
    ${groupedComponents()
      .map(
        (group, i) => `<section class="hub-directory__group" aria-labelledby="hub-group-${i}">
      <h3 id="hub-group-${i}">${esc(group.title)}<span class="hub-directory__count">${group.items.length}</span></h3>
      <ul class="hub-directory__list">${group.items.map((item) => `<li><a href="components/${item.slug}.html">${esc(item.title)}</a></li>`).join('')}</ul>
    </section>`,
      )
      .join('\n    ')}
  </div>`;
}

async function buildGettingStarted() {
  for (const item of GETTING_STARTED) {
    const partialPath = path.join(contentDir, 'getting-started', `${item.slug}.html`);
    let raw = applyDocStats((await readFile(partialPath, 'utf8')).trimEnd());
    if (item.slug === 'index') {
      raw = raw
        .replace('<!-- hub:foundations-table -->', renderFoundationsTable())
        .replace('<!-- hub:components-directory -->', renderComponentsDirectory())
        .replaceAll('<!-- hub:live-count -->', String(live.size))
        .replaceAll('<!-- hub:device-count -->', String(devices.devices.length))
        .replaceAll('<!-- hub:component-count -->', String(manifest.components.length))
        .replaceAll('<!-- hub:foundation-count -->', String(manifest.foundations.length))
        .replaceAll('<!-- hub:template-count -->', String(manifest.templates.length));
    }
    const { body, tocItems } = prepareToc(raw);
    const outName = item.slug === 'index' ? 'index.html' : `${item.slug}.html`;
    const html = layout({
      title: item.title,
      summary: item.summary,
      categoryLabel: 'Getting started',
      category: 'getting-started',
      slug: item.slug,
      body,
      tocItems,
      base: '',
      activePath: outName,
      isHome: item.slug === 'index',
      overview: item.slug !== 'index' ? 'getting-started' : null,
      crumbLast: item.slug === 'index' ? null : item.title,
    });
    await writeFile(path.join(root, outName), html, 'utf8');
    console.log(`docs: ${outName}`);
  }
}

async function syncCatalog() {
  const catalogPath = path.join(root, 'catalog.html');
  let html = syncCatalogLabels(await readFile(catalogPath, 'utf8'), galleryTokens.value, esc);
  const board = `<section class="tool-panel" role="tabpanel" aria-labelledby="tab-solid" id="solid" hidden>
      <div class="tool-panel__head">
        <div class="tool-panel__head-main">
          <h2>Solid 컴포넌트 ${live.size}종</h2>
          <p>제품과 같은 패키지를 사용합니다. 이름을 누르면 사용법과 토큰을 볼 수 있습니다. 기본·확장 탭은 정적 설계 예시입니다.</p>
        </div>
      </div>
      ${[...live.values()].map((meta) => liveSection(meta, true)).join('\n      ')}
    </section>`;
  for (const [name, content] of [['assets', liveAssets('')], ['examples', board]]) {
    const start = '<!-- live-' + name + ':start -->';
    const end = '<!-- live-' + name + ':end -->';
    const a = html.indexOf(start), b = html.indexOf(end);
    if (a < 0 || b < a) throw new Error('Missing catalog marker ' + name);
    html = html.slice(0, a + start.length) + '\n    ' + content + '\n    ' + html.slice(b);
  }
  const foundLis = manifest.foundations
    .map((f) => `<li><a href="foundations/${f.slug}.html">${esc(f.title)}</a></li>`)
    .join('');
  const compGroupsHtml = groupedComponents()
    .map(
      (g) =>
        `<div class="directory-subgroup"><p class="directory-sub">${esc(g.title)}</p><ul class="directory-list">${g.items
          .map((item) => `<li><a href="components/${item.slug}.html">${esc(item.title)}</a></li>`)
          .join('')}</ul></div>`,
    )
    .join('');
  const tplLis = manifest.templates
    .map((t) => `<li><a href="templates/${t.slug}.html">${esc(t.slug === 'index' ? '템플릿 개요' : t.title)}</a></li>`)
    .join('');
  const dirBlock = `<!-- docs-directory:start -->
          <div class="directory-grid">
            <section class="directory-card" aria-labelledby="dir-foundations">
              <h3 id="dir-foundations">Foundations <span class="directory-count">${manifest.foundations.length}</span></h3>
              <ul class="directory-list">${foundLis}</ul>
            </section>
            <section class="directory-card directory-card--wide" aria-labelledby="dir-components">
              <h3 id="dir-components">Components <span class="directory-count">${manifest.components.length}</span></h3>
              <div class="directory-groups">${compGroupsHtml}</div>
            </section>
            <section class="directory-card" aria-labelledby="dir-templates">
              <h3 id="dir-templates">Templates <span class="directory-count">${manifest.templates.length}</span></h3>
              <ul class="directory-list">${tplLis}</ul>
              <h3 class="directory-card__subhead">도구 · 적용 템플릿</h3>
              <ul class="directory-list"><li><a href="responsive/">Responsive Lab</a></li><li><a href="../intro/dist/">인트로 템플릿 (intro)</a></li><li><a href="../web/dist/">Carrot Web 슬라이스 (Solid 2 · Drive·Logs·Settings·System)</a></li><li><a href="../web-static/index.html">6999 Recovery 정적 참조 (web-static)</a></li><li><a href="../../packages/brand/preview/index.html">브랜드 보드</a></li></ul>
            </section>
          </div>
          <!-- docs-directory:end -->`;

  html = html.replace(/<!-- docs-directory:start -->[\s\S]*?<!-- docs-directory:end -->/, dirBlock);
  html = html.replace(/<!-- catalog-stats:start -->.*?<!-- catalog-stats:end -->/,
    `<!-- catalog-stats:start -->컴포넌트 문서 ${manifest.components.length}개 · Solid 실습 ${live.size}종<!-- catalog-stats:end -->`);
  html = html.replace(/(컴포넌트 )\d+(개 문서 보기)/, `$1${manifest.components.length}$2`);
  html = html.replace(/(Foundations )\d+(개, Components )\d+(개, Templates )\d+(개)/, `$1${manifest.foundations.length}$2${manifest.components.length}$3${manifest.templates.length}$4`);
  html = html.replace(/(Foundations )\d+개, (Components )\d+개, (Templates )\d+개와 .*? 색인입니다\./, `$1${manifest.foundations.length}개, $2${manifest.components.length}개, $3${manifest.templates.length}개와 적용 템플릿·도구로 바로 이동하는 색인입니다.`);
  await writeFile(catalogPath, html, 'utf8');
  console.log(`docs: catalog.html synced (${manifest.foundations.length} foundations, ${manifest.components.length} components)`);
}

console.log('gallery: validated ' + live.size + ' Solid demos and ' + docSlugs.size + ' component documents');
await buildGettingStarted();
await buildCategory('foundations', 'Foundations');
await buildCategory('components', 'Components');
await buildOverviews();
await syncCatalog();

for (const item of manifest.templates ?? [{ slug: 'index', title: 'Templates', summary: '토큰과 컴포넌트를 실제 화면 흐름에 조립한 적용 템플릿' }]) {
  const raw = await inlineComponentTokenTables(
    applyDocStats((await readFile(path.join(contentDir, 'templates', `${item.slug}.html`), 'utf8')).trimEnd()),
  );
  const { body, tocItems } = prepareToc(raw);
  const html = layout({
    title: item.title,
    summary: item.summary,
    categoryLabel: 'Templates',
    category: 'templates',
    slug: item.slug,
    body,
    tocItems,
    overview: item.slug === 'index' ? 'templates' : null,
    crumbLast: item.slug === 'index' ? 'Templates' : null,
    pager: pagerHtml('templates', item.slug),
    base: '../',
    activePath: `templates/${item.slug}.html`,
  });
  await mkdir(path.join(root, 'templates'), { recursive: true });
  await writeFile(path.join(root, 'templates', `${item.slug}.html`), html, 'utf8');
  console.log(`docs: templates/${item.slug}.html`);
}
