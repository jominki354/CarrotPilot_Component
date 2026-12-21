import { readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  SRC_FILES, flattenTokens, resolvePrimitive, resolveSemantic, formatCssValue, formatComponentCss, toVarName,
} from '../../packages/tokens/tokens-core.mjs';

// Build once from the same source maps as the CSS. Browsing works offline and without JS.
export async function loadGalleryTokens(tokensRoot) {
  const read = async (file) => JSON.parse(await readFile(path.join(tokensRoot, 'src', file), 'utf8'));
  const [raw, dark, light, high] = await Promise.all(
    [SRC_FILES.primitive, SRC_FILES.dark, SRC_FILES.light, SRC_FILES.high].map(read),
  );
  const prim = flattenTokens(raw);
  const themes = [
    ['다크', flattenTokens(dark)], ['라이트', flattenTokens(light)],
    ['고대비 다크', flattenTokens(high.dark)], ['고대비 라이트', flattenTokens(high.light)],
  ];
  const semantic = themes[0][1];
  const value = (key) => {
    if (!semantic.has(key)) throw new Error('Unknown gallery token: ' + key);
    return String(formatCssValue(resolveSemantic(prim, semantic, key)));
  };
  return { prim, themes, semantic, value };
}

// Catalog demos keep their HTML fallback. Refresh only explicitly marked text, never attributes or nested markup.
export function syncCatalogLabels(html, value, esc) {
  return html.replace(/(<(?:span|div)\b[^>]* data-token-label="([^"]+)"[^>]*>)[^<]*/g, (_, start, label) =>
    start + esc(label.replace(/\{([\w.-]+)\}/g, (_, key) => value(key))));
}

export function renderTokenDirectory({ prim, themes, semantic, tokenMaps, esc, searchIcon }) {
  const values = (key) => {
    const pairs = themes.filter(([, map]) => map.has(key)).map(([label, map]) =>
      [label, formatCssValue(resolveSemantic(prim, map, key))]);
    if (pairs.every(([, value]) => value === pairs[0][1])) return pairs[0][1];
    return pairs.map(([label, value]) => label + ' ' + value).join('\n');
  };
  const group = (name, file, tokens, value) => {
    const rows = [...tokens].map(([key, token]) => {
      const display = tokens === prim ? key : toVarName(key);
      return `<div><dt><code>${esc(display)}</code> <small>${esc(token.type)}</small></dt><dd>${esc(value(key))}</dd></div>`;
    }).join('');
    return `<details class="doc-tokens">
      <summary class="doc-tokens__summary"><span class="doc-tokens__title">${esc(name)}</span>
        <span class="doc-tokens__meta">${tokens.size}</span><span class="doc-tokens__chev" aria-hidden="true"></span></summary>
      <div class="doc-tokens__body"><code>${esc(file)}</code><dl>${rows}</dl></div>
    </details>`;
  };
  return `<section class="doc-section token-directory" data-token-directory>
    <h2 id="token-directory">토큰 목록</h2>
    <p>이름이나 CSS 변수, 값으로 찾을 수 있습니다. 원시값은 토큰 원본에서만 쓰고, 화면에는 의미와 컴포넌트 변수를 사용합니다.</p>
    <div class="docs-nav__filter"><span class="docs-nav__filter-icon">${searchIcon}</span>
      <input type="search" aria-label="토큰 검색" placeholder="예시  media, fg.muted, 44px" autocomplete="off" spellcheck="false" />
    </div>
    <p role="status" class="doc-tokens__desc"></p>
    <div class="doc-token-groups">
      ${group('Semantic · 의미', [SRC_FILES.dark, SRC_FILES.light, SRC_FILES.high].join(' · '), semantic, values)}
      ${group('Primitive · 원시값', SRC_FILES.primitive, prim, (key) => formatCssValue(resolvePrimitive(prim, key)))}
      ${[...tokenMaps].map(([slug, map]) => group(slug, 'components/' + slug + '.tokens.json', map, (key) => formatComponentCss(map, key))).join('\n')}
    </div>
  </section>`;
}
