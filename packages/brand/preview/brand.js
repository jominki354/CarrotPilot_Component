import { fitBadgeLabels, setBadgeLabel } from '../badge.mjs';

/* ---------- theme toggle (same key as the design-system docs) ---------- */
(() => {
  const root = document.documentElement;
  const btn = document.querySelector('[data-theme-toggle]');
  if (!btn) return;
  const key = 'cw-tokens-theme';
  const apply = (theme, persist) => {
    const dark = theme !== 'light';
    root.dataset.theme = dark ? 'dark' : 'light';
    btn.textContent = dark ? '라이트로 보기' : '다크로 보기';
    if (persist) {
      try {
        localStorage.setItem(key, root.dataset.theme);
      } catch {}
    }
  };
  apply(root.dataset.theme === 'light' ? 'light' : 'dark', false);
  btn.addEventListener('click', () => {
    apply(root.dataset.theme === 'light' ? 'dark' : 'light', true);
  });
})();

/* ---------- live badge editor ---------- */
(() => {
  const live = document.getElementById('badge-live');
  const topInput = document.getElementById('label-top');
  const bottomInput = document.getElementById('label-bottom');
  const downloadBtn = document.getElementById('download-badge');
  const resetBtn = document.getElementById('reset-badge');
  const status = document.getElementById('editor-status');
  const presetRow = document.getElementById('preset-row');
  if (!live || !topInput || !bottomInput || !downloadBtn || !resetBtn || !status || !presetRow) return;

  let badgeSvg = null;
  let config = null;
  let presets = [];
  const fallbackText = live.querySelector('#badge-fallback span');

  function fillConfigCopy() {
    const values = {
      top: config.defaults.top,
      bottom: config.defaults.bottom,
      pair: `${config.defaults.top} / ${config.defaults.bottom}`,
    };
    for (const node of document.querySelectorAll('[data-brand-default]')) {
      const value = values[node.dataset.brandDefault];
      if (value) node.textContent = value;
    }
  }

  function buildPresets() {
    presets = config.presets.map((preset) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'preset';
      btn.dataset.top = String(preset.top).toUpperCase();
      btn.dataset.bottom = String(preset.bottom).toUpperCase();
      btn.setAttribute('aria-pressed', 'false');
      btn.textContent = `${preset.top} / ${preset.bottom}`;
      btn.addEventListener('click', () => {
        clearStatus();
        topInput.value = preset.top;
        bottomInput.value = preset.bottom;
        applyLabels(preset.top, preset.bottom);
      });
      return btn;
    });
    presetRow.replaceChildren(...presets);
  }

  function syncPresets(labels) {
    for (const preset of presets) {
      const active =
        preset.dataset.top.toUpperCase() === labels.top && preset.dataset.bottom.toUpperCase() === labels.bottom;
      preset.setAttribute('aria-pressed', String(active));
    }
  }

  function applyLabels(rawTop, rawBottom, { syncInputs = false } = {}) {
    if (!badgeSvg) return null;
    const labels = setBadgeLabel(badgeSvg, { top: rawTop, bottom: rawBottom });
    if (!labels) return null;
    syncPresets(labels);
    if (syncInputs) {
      topInput.value = labels.top;
      bottomInput.value = labels.bottom;
    }
    return labels;
  }

  function clearStatus() {
    if (status.textContent) status.textContent = '';
  }

  function syncInputsToLabels() {
    if (!badgeSvg) return null;
    const labels = applyLabels(topInput.value, bottomInput.value);
    if (!labels) return null;
    topInput.value = labels.top;
    bottomInput.value = labels.bottom;
    return labels;
  }

  function slug(text) {
    const s = String(text)
      .normalize('NFKD')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    return s || 'label';
  }

  function downloadCurrent() {
    if (!badgeSvg) return;
    const labels = applyLabels(topInput.value, bottomInput.value, { syncInputs: true });
    if (!labels) return;
    fitBadgeLabels(badgeSvg);
    const clone = badgeSvg.cloneNode(true);
    const size = String(config.viewBox?.size ?? 1024);
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('width', size);
    clone.setAttribute('height', size);
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(clone)}`;
    const blob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const filename = `${slug(labels.top)}-${slug(labels.bottom)}-badge.svg`;
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.hidden = true;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    status.textContent = `${filename} 저장 완료.`;
  }

  topInput.addEventListener('input', () => {
    clearStatus();
    applyLabels(topInput.value, bottomInput.value);
  });
  bottomInput.addEventListener('input', () => {
    clearStatus();
    applyLabels(topInput.value, bottomInput.value);
  });
  for (const input of [topInput, bottomInput]) {
    input.addEventListener('blur', syncInputsToLabels);
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        const labels = syncInputsToLabels();
        if (labels) status.textContent = `${labels.top} / ${labels.bottom} 적용됨.`;
      }
    });
  }

  downloadBtn.addEventListener('click', downloadCurrent);
  resetBtn.addEventListener('click', () => {
    topInput.value = config.defaults.top;
    bottomInput.value = config.defaults.bottom;
    applyLabels(config.defaults.top, config.defaults.bottom);
    status.textContent = `라벨을 기본값 ${config.defaults.top} / ${config.defaults.bottom}으로 되돌렸다.`;
  });

  async function init() {
    const params = new URLSearchParams(location.search);
    try {
      const [configRes, templateRes] = await Promise.all([
        fetch('../brand.config.json', { cache: 'no-store' }),
        fetch('../assets/badge/carrot-badge-template.svg', { cache: 'no-store' }),
      ]);
      if (!configRes.ok) throw new Error(`config HTTP ${configRes.status}`);
      if (!templateRes.ok) throw new Error(`template HTTP ${templateRes.status}`);
      config = await configRes.json();
      fillConfigCopy();
      buildPresets();
      const markup = (await templateRes.text()).replace(/^<\?xml[^>]*\?>\s*/, '');
      live.innerHTML = markup;
      badgeSvg = live.querySelector('svg[data-carrot-badge]');
      if (!badgeSvg) throw new Error('badge template missing');
      badgeSvg.removeAttribute('width');
      badgeSvg.removeAttribute('height');
      const wanted = {
        top: params.get('top') || config.defaults.top,
        bottom: params.get('bottom') || config.defaults.bottom,
      };
      const labels = applyLabels(wanted.top, wanted.bottom, { syncInputs: true });
      if (!labels) throw new Error('labels missing');
      await document.fonts?.ready;
      fitBadgeLabels(badgeSvg);
      window.__carrotBrandReady = true;
    } catch (error) {
      badgeSvg = null;
      if (fallbackText) fallbackText.textContent = '편집기를 불러오지 못했다. 아래 정적 SVG 파일을 쓴다.';
      for (const el of [topInput, bottomInput, downloadBtn, resetBtn, ...presets]) el.disabled = true;
      console.error('[carrot-brand] editor init failed', error);
    }
  }

  init();
})();
