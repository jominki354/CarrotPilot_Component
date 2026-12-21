(() => {
  'use strict';

  const CUSTOM_ID = '__custom__';
  const CUSTOM_DEVICE_DEFAULT = 'fold7-main';
  const QUALITY_LABEL = {
    measured: '실측 dp',
    catalog: '공개 프로필',
    estimate: '추정',
    guide: '검증 기준',
  };
  const TOUCH_GROUPS = new Set(['fold', 'flip', 'mobile', 'tablet']);

  const $ = (id) => document.getElementById(id);
  const el = {};

  let data = null;
  let devices = [];
  let devicesById = new Map();
  let targets = [];
  let targetsById = new Map();
  let groupsById = new Map();
  let sourcesById = new Map();
  let scanTimers = [];
  let lastScanKey = '';
  let frameLoaded = false;

  const state = {
    targetId: 'web',
    deviceId: CUSTOM_DEVICE_DEFAULT,
    isCustom: false,
    custom: null,
    rotated: false,
    ptheme: 'dark',
    zoomActual: false,
    tableGroup: 'all',
  };

  /* ---------- workbench shell theme ---------- */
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

  /* ---------- small helpers ---------- */
  const gcd = (a, b) => (b ? gcd(b, a % b) : a);

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function fmtDpr(dpr) {
    if (!dpr) return '—';
    return Number.isInteger(dpr) ? String(dpr) : String(dpr);
  }

  function formatRange(bp) {
    return bp.max == null ? `${bp.min}px+` : `${bp.min}–${bp.max}px`;
  }

  function breakpointFor(width) {
    for (const bp of data.meta.breakpoints) {
      if (width >= bp.min && (bp.max == null || width <= bp.max)) return bp;
    }
    return data.meta.breakpoints[data.meta.breakpoints.length - 1];
  }

  function currentTarget() {
    return targetsById.get(state.targetId) || targets[0];
  }

  function currentDevice() {
    if (state.isCustom && state.custom) return state.custom;
    return devicesById.get(state.deviceId) || devices[0];
  }

  function effectiveSize(device = currentDevice()) {
    const w = state.rotated ? device.height : device.width;
    const h = state.rotated ? device.width : device.height;
    return { w, h };
  }

  function ratioText(w, h) {
    const g = gcd(w, h) || 1;
    return `${w / g}:${h / g}`;
  }

  function ppiOf(device) {
    if (!device.inches || !device.panelWidth || !device.panelHeight) return null;
    return Math.round(Math.hypot(device.panelWidth, device.panelHeight) / device.inches);
  }

  function qualityText(device) {
    const quality = QUALITY_LABEL[device.quality] || device.quality || '—';
    const source = sourcesById.get(device.source);
    return source ? `${quality}, ${source.label}` : quality;
  }

  function makeCustomDevice(width, height) {
    return {
      id: CUSTOM_ID,
      group: 'boundary',
      model: '사용자 지정',
      state: `${width}×${height}`,
      width,
      height,
      dpr: null,
      quality: 'guide',
      source: null,
      note: `직접 입력한 CSS 뷰포트 ${width}×${height}다. 회전과 다른 크기 적용은 같은 iframe을 리사이즈하므로 페이지 상태가 유지된다.`,
    };
  }

  /* ---------- populate selects, tables, reference ---------- */
  function populateTargets() {
    el.targetSelect.replaceChildren(
      ...targets.map((target) => {
        const option = document.createElement('option');
        option.value = target.id;
        option.textContent = target.label;
        return option;
      }),
    );
  }

  function populateDevices() {
    const frag = document.createDocumentFragment();
    for (const group of data.meta.groups) {
      const list = devices.filter((device) => device.group === group.id);
      if (!list.length) continue;
      const og = document.createElement('optgroup');
      og.label = group.label;
      for (const device of list) {
        const option = document.createElement('option');
        option.value = device.id;
        const stateLabel = device.state ? ` · ${device.state}` : '';
        const webLabel = device.web === false ? ' · 웹 대상 아님' : '';
        option.textContent = `${device.model}${stateLabel} (${device.width}×${device.height})${webLabel}`;
        og.append(option);
      }
      frag.append(og);
    }
    const customGroup = document.createElement('optgroup');
    customGroup.label = '직접 크기';
    const customOption = document.createElement('option');
    customOption.value = CUSTOM_ID;
    customOption.textContent = '사용자 지정 (입력값)';
    customGroup.append(customOption);
    frag.append(customGroup);
    el.deviceSelect.replaceChildren(frag);
  }

  function populateTableFilters() {
    const counts = new Map();
    for (const device of devices) counts.set(device.group, (counts.get(device.group) || 0) + 1);
    const entries = [{ id: 'all', label: '전체', count: devices.length }];
    for (const group of data.meta.groups) entries.push({ id: group.id, label: group.label, count: counts.get(group.id) || 0 });
    el.tableFilters.replaceChildren(
      ...entries.map((entry) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'filter-btn';
        btn.dataset.group = entry.id;
        btn.setAttribute('aria-pressed', String(state.tableGroup === entry.id));
        btn.append(document.createTextNode(entry.label));
        const count = document.createElement('span');
        count.textContent = String(entry.count);
        btn.append(count);
        btn.addEventListener('click', () => {
          state.tableGroup = entry.id;
          updateTableFilters();
          updateTableBody();
        });
        return btn;
      }),
    );
  }

  function updateTableFilters() {
    for (const btn of el.tableFilters.querySelectorAll('.filter-btn')) {
      btn.setAttribute('aria-pressed', String(btn.dataset.group === state.tableGroup));
    }
  }

  function updateTableBody() {
    const list = state.tableGroup === 'all' ? devices : devices.filter((device) => device.group === state.tableGroup);
    const rows = list.map((device) => {
      const tr = document.createElement('tr');
      tr.dataset.deviceId = device.id;

      const nameTd = document.createElement('td');
      nameTd.className = 'cell-name';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'device-row-btn';
      btn.textContent = `${device.model}${device.state ? ` · ${device.state}` : ''}`;
      btn.addEventListener('click', () => {
        if (!state.isCustom && state.deviceId === device.id) {
          scrollToWorkbench();
          return;
        }
        selectDevice(device.id);
        scrollToWorkbench();
        if (el.stageName && typeof el.stageName.focus === 'function') {
          el.stageName.focus({ preventScroll: true });
        }
      });
      nameTd.append(btn);
      const year = document.createElement('span');
      year.className = 'year';
      year.textContent = `${device.year ?? '—'} · ${device.width}×${device.height}${device.web === false ? ' · 웹 대상 아님' : ''}`;
      nameTd.append(year);
      tr.append(nameTd);

      const groupTd = document.createElement('td');
      groupTd.textContent = groupsById.get(device.group)?.label || device.group;
      tr.append(groupTd);

      const cssTd = document.createElement('td');
      cssTd.textContent = `${device.width} × ${device.height}`;
      tr.append(cssTd);

      const dprTd = document.createElement('td');
      dprTd.textContent = device.dpr ? `${fmtDpr(device.dpr)}×` : '—';
      tr.append(dprTd);

      const panelTd = document.createElement('td');
      panelTd.textContent = device.panelWidth ? `${device.panelWidth} × ${device.panelHeight}` : '—';
      tr.append(panelTd);

      const inchTd = document.createElement('td');
      inchTd.textContent = device.inches ? `${device.inches}″` : '—';
      tr.append(inchTd);

      const ppiTd = document.createElement('td');
      const ppi = ppiOf(device);
      ppiTd.textContent = ppi ? String(ppi) : '—';
      tr.append(ppiTd);

      const qualityTd = document.createElement('td');
      qualityTd.textContent = QUALITY_LABEL[device.quality] || '—';
      tr.append(qualityTd);

      const noteTd = document.createElement('td');
      noteTd.className = 'cell-note';
      noteTd.textContent = device.note || '';
      tr.append(noteTd);

      return tr;
    });
    el.tableBody.replaceChildren(...rows);
    el.tableFoot.textContent = `${devices.length}개 프리셋 중 ${list.length}개 표시. CSS 뷰포트는 공개 실측·목록 값을 반올림한 것이고, 패널 px와 인치로 계산한 PPI는 근사치다. 같은 기기라도 One UI 화면 확대, 브라우저 UI, 회전 상태에 따라 실제 innerWidth·innerHeight는 달라질 수 있다.`;
  }

  function renderBreakpoints() {
    el.breakpointList.replaceChildren(
      ...data.meta.breakpoints.map((bp) => {
        const item = document.createElement('div');
        item.className = 'breakpoint';
        const name = document.createElement('strong');
        name.textContent = bp.label;
        const range = document.createElement('span');
        range.textContent = formatRange(bp);
        const note = document.createElement('small');
        note.textContent = bp.note;
        item.append(name, range, note);
        return item;
      }),
    );
  }

  function renderSources() {
    el.sourceList.replaceChildren(
      ...data.meta.sources.map((source) => {
        const li = document.createElement('li');
        const a = document.createElement('a');
        a.href = source.url;
        a.target = '_blank';
        a.rel = 'noopener';
        a.textContent = source.label;
        const host = document.createElement('span');
        host.textContent = source.url.replace(/^https?:\/\//, '').replace(/\/$/, '');
        li.append(a, host);
        return li;
      }),
    );
  }

  /* ---------- iframe preview ---------- */
  function applyPreviewChrome() {
    if (!frameLoaded) return;
    const device = currentDevice();
    let doc;
    try {
      doc = el.frame.contentDocument;
      if (!doc || !doc.documentElement) return;
    } catch {
      return;
    }
    if (doc.documentElement.dataset.theme !== state.ptheme) {
      doc.documentElement.dataset.theme = state.ptheme;
    }
    // Keep the built-in docs/brand toggle label in step with the lab's forced theme.
    const innerToggle = doc.querySelector('[data-theme-toggle]');
    if (innerToggle) {
      const dark = state.ptheme !== 'light';
      innerToggle.textContent = dark ? '라이트로 보기' : '다크로 보기';
    }
    // Touch presets model overlay scrollbars. Desktop/boundary presets keep the host scrollbar.
    const desired = TOUCH_GROUPS.has(device.group);
    let style = doc.getElementById('__cw_lab_scroll');
    if (desired) {
      if (!style) {
        style = doc.createElement('style');
        style.id = '__cw_lab_scroll';
        style.textContent =
          'html{scrollbar-width:none !important}html::-webkit-scrollbar{width:0 !important;height:0 !important}';
        (doc.head || doc.documentElement).append(style);
      }
    } else if (style) {
      style.remove();
    }
  }

  function resizeFrame() {
    const device = currentDevice();
    const { w, h } = effectiveSize(device);
    const box = el.frameBox;
    const stage = el.stage;
    let scale = 1;
    if (!state.zoomActual) {
      const cs = getComputedStyle(stage);
      const padX = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
      const padY = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
      const availW = Math.max(80, stage.clientWidth - padX);
      const availH = Math.max(80, stage.clientHeight - padY);
      scale = Math.min(1, availW / w, availH / h);
      if (!Number.isFinite(scale) || scale <= 0) scale = 1;
    }
    box.style.setProperty('--vp-w', `${w}px`);
    box.style.setProperty('--vp-h', `${h}px`);
    box.style.setProperty('--vp-scale', String(scale));
    box.style.width = `${Math.max(1, Math.round(w * scale))}px`;
    box.style.height = `${Math.max(1, Math.round(h * scale))}px`;
    stage.classList.toggle('is-actual', state.zoomActual);
    el.zoomReadout.textContent = state.zoomActual ? '100%' : `맞춤 ${Math.round(scale * 100)}%`;
    el.zoomBtn.setAttribute('aria-pressed', String(state.zoomActual));
    el.zoomBtn.textContent = state.zoomActual ? '화면에 맞추기' : '100%로 보기';
  }

  function updateStageHeader() {
    const device = currentDevice();
    const target = currentTarget();
    const { w, h } = effectiveSize(device);
    const bp = breakpointFor(w);
    const stateLabel = device.state ? ` · ${device.state}` : '';
    el.stageName.textContent = `${device.model}${stateLabel}`;
    const bits = [`${w}×${h} CSS px`];
    if (device.dpr) bits.push(`DPR ${fmtDpr(device.dpr)}`);
    bits.push(bp.label);
    if (state.rotated) bits.push('회전 90°');
    el.stageMeta.textContent = bits.join(' · ');
    el.frame.title = `${target.label} 미리보기 (${device.model}${stateLabel}, ${w}×${h})`;
    el.openTarget.href = target.path;
    el.targetNote.textContent = target.note ? `${target.label}: ${target.note}` : target.label;
    el.targetSelect.value = state.targetId;
  }

  function updateThemeButtons() {
    for (const btn of document.querySelectorAll('[data-preview-theme]')) {
      btn.setAttribute('aria-pressed', String(btn.dataset.previewTheme === state.ptheme));
    }
  }

  function renderInfo() {
    const device = currentDevice();
    const { w, h } = effectiveSize(device);
    const bp = breakpointFor(w);
    const ppi = ppiOf(device);
    const rows = [
      ['CSS 뷰포트', `${w} × ${h} px${state.rotated ? ' (회전)' : ''}`],
      ['폭 구간', `${bp.label} (${formatRange(bp)})`],
      ['비율', `${ratioText(w, h)} (${(w / h).toFixed(2)})`],
      ['DPR', device.dpr ? `${fmtDpr(device.dpr)}×` : '—'],
      ['물리 패널', device.panelWidth ? `${device.panelWidth} × ${device.panelHeight} px` : '—'],
      ['화면 크기', device.inches ? `${device.inches}″${ppi ? ` · 약 ${ppi} PPI` : ''}` : '—'],
      ['출시 연도', device.year ?? '—'],
      ['근거', qualityText(device)],
    ];
    if (device.web === false) rows.splice(2, 0, ['웹 대상', '아님 (위젯 전용 참고)']);
    el.infoList.replaceChildren(
      ...rows.map(([key, value]) => {
        const div = document.createElement('div');
        const dt = document.createElement('dt');
        dt.textContent = key;
        const dd = document.createElement('dd');
        dd.textContent = value;
        div.append(dt, dd);
        return div;
      }),
    );
    el.deviceNote.textContent = device.note || '';
  }

  function renderFoldBar() {
    const device = currentDevice();
    const siblings = !state.isCustom && device.family ? devices.filter((d) => d.family === device.family) : [];
    if (siblings.length < 2) {
      el.foldBar.hidden = true;
      el.foldButtons.replaceChildren();
      return;
    }
    el.foldBar.hidden = false;
    el.foldLabel.textContent = `${device.model} 화면 상태`;
    const hadFocus = el.foldButtons.contains(document.activeElement);
    el.foldButtons.replaceChildren(
      ...siblings.map((sibling) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'state-btn';
        btn.setAttribute('aria-pressed', String(sibling.id === state.deviceId));
        btn.append(document.createTextNode(sibling.state || '기본'));
        const small = document.createElement('small');
        small.textContent = `${sibling.width}×${sibling.height}`;
        btn.append(small);
        btn.addEventListener('click', () => selectDevice(sibling.id));
        return btn;
      }),
    );
    if (hadFocus) {
      el.foldButtons.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
    }
  }

  function updateUI() {
    el.targetSelect.value = state.targetId;
    el.deviceSelect.value = state.isCustom ? CUSTOM_ID : state.deviceId;
    el.rotateBtn.setAttribute('aria-pressed', String(state.rotated));
    el.rotateBtn.textContent = state.rotated ? '회전 해제' : '회전';
    updateThemeButtons();
    updateStageHeader();
    resizeFrame();
    renderInfo();
    renderFoldBar();
  }

  function clearScans() {
    for (const timer of scanTimers) clearTimeout(timer);
    scanTimers = [];
  }

  function setInspecting() {
    lastScanKey = '';
    el.inspectState.textContent = '검사 중';
    el.overflowResult.className = 'overflow-result is-idle';
    el.overflowResult.textContent = '화면 크기를 확인하고 있습니다.';
    el.offenderList.replaceChildren();
  }

  function scheduleScans(times) {
    clearScans();
    setInspecting();
    for (const ms of times) scanTimers.push(setTimeout(runScan, ms));
  }

  function loadIframe() {
    clearScans();
    const target = new URL(currentTarget().path, document.baseURI);
    // Hash navigation inside the same Solid app does not fire iframe.load.
    // Keep using the live document while the router changes the selected page.
    const current = el.frame.contentDocument;
    if (current?.readyState === 'complete' && current.URL.split('#')[0] === target.href.split('#')[0]) {
      frameLoaded = true;
      if (current.URL !== target.href) el.frame.contentWindow.location.replace(target.href);
      el.stage.classList.remove('is-loading');
      updateStageHeader();
      resizeFrame();
      applyPreviewChrome();
      scheduleScans([140, 520, 1100]);
      return;
    }
    frameLoaded = false;
    el.stage.classList.add('is-loading');
    setInspecting();
    updateStageHeader();
    resizeFrame();
    el.frame.src = target.href;
  }

  function reloadFrame() {
    if (!frameLoaded) {
      loadIframe();
      return;
    }
    clearScans();
    setInspecting();
    try {
      el.frame.contentWindow.location.reload();
    } catch {
      el.frame.src = currentTarget().path;
    }
  }

  function onFrameLoad() {
    if (!el.frame.getAttribute('src') || el.frame.getAttribute('src') === 'about:blank') return;
    frameLoaded = true;
    el.stage.classList.remove('is-loading');
    applyPreviewChrome();
    updateStageHeader();
    scheduleScans([280, 900, 1650]);
  }

  function applyPreviewTheme(theme) {
    state.ptheme = theme === 'light' ? 'light' : 'dark';
    updateThemeButtons();
    applyPreviewChrome();
    syncUrl();
  }

  function selectDevice(id) {
    const next = devicesById.get(id);
    if (!next) return;
    state.deviceId = id;
    state.isCustom = false;
    state.custom = null;
    state.rotated = false;
    updateUI();
    if (frameLoaded) {
      applyPreviewChrome();
      scheduleScans([140, 520]);
    } else {
      loadIframe();
    }
    syncUrl();
  }

  function applyCustomSize(width, height, { fromForm = true } = {}) {
    const w = clamp(Math.round(width), 120, 5120);
    const h = clamp(Math.round(height), 120, 2880);
    state.isCustom = true;
    state.custom = makeCustomDevice(w, h);
    state.rotated = false;
    if (fromForm) {
      el.customW.value = String(w);
      el.customH.value = String(h);
    }
    updateUI();
    if (frameLoaded) {
      applyPreviewChrome();
      scheduleScans([140, 520]);
    } else {
      loadIframe();
    }
    syncUrl();
  }

  function scrollToWorkbench() {
    if (window.cwSwitchToolTab) window.cwSwitchToolTab('preview');
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.labTop.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  }

  function syncUrl() {
    const params = new URLSearchParams();
    params.set('target', state.targetId);
    if (state.isCustom && state.custom) {
      params.set('w', String(state.custom.width));
      params.set('h', String(state.custom.height));
    } else {
      params.set('device', state.deviceId);
    }
    params.set('ptheme', state.ptheme);
    if (state.rotated) params.set('rot', '1');
    try {
      history.replaceState(null, '', `${location.pathname}?${params.toString()}${location.hash}`);
    } catch {}
  }

  /* ---------- overflow inspection ---------- */
  function describeNode(node) {
    const tag = node.tagName ? node.tagName.toLowerCase() : 'node';
    const id = node.id ? `#${node.id}` : '';
    const className = typeof node.className === 'string' ? node.className.trim() : '';
    const cls = className ? `.${className.split(/\s+/).slice(0, 2).join('.')}` : '';
    const label = `${tag}${id}${cls}`;
    return label.length > 68 ? `${label.slice(0, 65)}…` : label;
  }

  function clippedByAncestor(node, body, win) {
    let parent = node.parentElement;
    while (parent && parent !== body) {
      const overflowX = win.getComputedStyle(parent).overflowX;
      if (overflowX === 'auto' || overflowX === 'scroll' || overflowX === 'hidden' || overflowX === 'clip') return true;
      parent = parent.parentElement;
    }
    return false;
  }

  function setOverflow(kind, title, detail) {
    el.overflowResult.className = `overflow-result is-${kind}`;
    el.overflowResult.textContent = title;
    if (detail) {
      const span = document.createElement('span');
      span.className = 'overflow-detail';
      span.textContent = detail;
      el.overflowResult.append(span);
    }
  }

  function runScan() {
    if (!frameLoaded) return;
    let doc;
    let win;
    try {
      doc = el.frame.contentDocument;
      win = el.frame.contentWindow;
      if (!doc || !doc.documentElement || !win) throw new Error('unavailable');
    } catch {
      el.inspectState.textContent = '확인 불가';
      setOverflow('idle', '검사할 수 없음', '다른 출처 문서는 검사할 수 없다.');
      el.offenderList.replaceChildren();
      return;
    }
    const de = doc.documentElement;
    const body = doc.body;
    if (!body) return;

    const clientWidth = de.clientWidth || win.innerWidth;
    const scrollWidth = Math.max(de.scrollWidth, body.scrollWidth);
    const overflow = Math.max(0, Math.round(scrollWidth - clientWidth));
    const clientHeight = de.clientHeight || win.innerHeight;
    const scrollHeight = Math.max(de.scrollHeight, body.scrollHeight);
    const bp = breakpointFor(clientWidth);
    const vertical = scrollHeight > clientHeight + 1 ? '세로 스크롤 필요' : '한 화면에 들어감';
    // Scrolling content is expected. Only persistent navigation is required
    // to fit the viewport without a separate scroll gesture.
    const clippedNav = [...body.querySelectorAll('.app-rail__link, .app-bottomnav__link')]
      .filter((link) => {
        const rect = link.getBoundingClientRect();
        return rect.height > 0 && (rect.top < -1 || rect.bottom > clientHeight + 1);
      })
      .map((link) => link.textContent.trim());

    const offenders = [];
    if (overflow > 1) {
      const all = body.querySelectorAll('*');
      for (const node of all) {
        if (!(node instanceof win.Element)) continue;
        const tag = node.tagName.toLowerCase();
        if (['script', 'style', 'link', 'meta', 'template', 'noscript', 'br', 'source'].includes(tag)) continue;
        if (typeof node.closest === 'function' && (node.closest('[hidden]') || node.closest('.skip-link'))) continue;
        const cs = win.getComputedStyle(node);
        if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) continue;
        const rect = node.getBoundingClientRect();
        if (rect.width < 1 || rect.height < 1) continue;
        if (rect.right <= clientWidth + 1) continue;
        if (clippedByAncestor(node, body, win)) continue;
        offenders.push({ el: node, right: rect.right - clientWidth, key: describeNode(node) });
      }
      const leaf = offenders.filter((item) => !offenders.some((other) => other !== item && item.el.contains(other.el)));
      leaf.sort((a, b) => b.right - a.right);
      offenders.length = 0;
      const seen = new Set();
      for (const item of leaf) {
        if (seen.has(item.key)) continue;
        seen.add(item.key);
        offenders.push(item);
        if (offenders.length >= 6) break;
      }
    }

    const key = [clientWidth, clientHeight, scrollWidth, scrollHeight, overflow, bp.label, clippedNav.join('|'), offenders.map((o) => `${o.key}:${Math.round(o.right)}`).join('|')].join(';');
    if (key === lastScanKey) return;
    lastScanKey = key;

    el.inspectState.textContent = overflow > 1 || clippedNav.length ? '넘침' : '통과';
    const device = currentDevice();
    const webNote = device.web === false ? ' · 웹 대상 아님(위젯 전용 참고)' : '';
    const detail = `문서 폭 ${scrollWidth}px / 가용 폭 ${clientWidth}px · 문서 높이 ${scrollHeight}px / 뷰포트 ${clientHeight}px (${vertical}) · ${bp.label}${webNote}`;
    if (overflow > 1) {
      setOverflow('bad', `가로 넘침 ${overflow}px`, detail);
      el.offenderList.replaceChildren(
        ...offenders.map((item) => {
          const li = document.createElement('li');
          const code = document.createElement('code');
          code.textContent = item.key;
          li.append(code, ' ');
          const num = document.createElement('span');
          num.className = 'num';
          num.textContent = `+${Math.round(item.right)}px`;
          li.append(num);
          return li;
        }),
      );
    } else if (clippedNav.length) {
      setOverflow('bad', `화면 밖에 있는 메뉴 · ${clippedNav.join(', ')}`, detail);
      el.offenderList.replaceChildren();
    } else {
      setOverflow('ok', '가로 넘침 없음', detail);
      el.offenderList.replaceChildren();
    }
  }

  /* ---------- init & events ---------- */
  function wireEvents() {
    el.targetSelect.addEventListener('change', () => {
      state.targetId = el.targetSelect.value;
      updateStageHeader();
      loadIframe();
      syncUrl();
    });
    el.deviceSelect.addEventListener('change', () => {
      const value = el.deviceSelect.value;
      if (value === CUSTOM_ID) {
        const w = Number(el.customW.value);
        const h = Number(el.customH.value);
        const safeW = Number.isFinite(w) && w > 0 ? w : 480;
        const safeH = Number.isFinite(h) && h > 0 ? h : 800;
        applyCustomSize(safeW, safeH, { fromForm: false });
      } else {
        selectDevice(value);
      }
    });
    el.rotateBtn.addEventListener('click', () => {
      state.rotated = !state.rotated;
      updateUI();
      if (frameLoaded) scheduleScans([140, 520]);
      syncUrl();
    });
    for (const btn of document.querySelectorAll('[data-preview-theme]')) {
      btn.addEventListener('click', () => applyPreviewTheme(btn.dataset.previewTheme));
    }
    el.reloadBtn.addEventListener('click', reloadFrame);
    el.rescanBtn.addEventListener('click', () => {
      if (!frameLoaded) return;
      scheduleScans([0, 350, 950]);
    });
    el.zoomBtn.addEventListener('click', () => {
      state.zoomActual = !state.zoomActual;
      resizeFrame();
    });
    el.customForm.addEventListener('submit', (event) => {
      event.preventDefault();
      if (!el.customForm.reportValidity()) return;
      applyCustomSize(Number(el.customW.value), Number(el.customH.value));
    });
    el.frame.addEventListener('load', onFrameLoad);
    if ('ResizeObserver' in window) {
      const observer = new ResizeObserver(() => {
        if (!frameLoaded) return;
        if (!state.zoomActual) resizeFrame();
      });
      observer.observe(el.stage);
    }
  }

  function renderFatal(error) {
    el.stageName.textContent = '프리셋을 불러오지 못했다';
    setOverflow('idle', '데이터 파일을 읽을 수 없다', 'scripts/serve.mjs 같은 정적 서버로 열어야 devices.json을 불러온다.');
    el.deviceNote.textContent = String(error && error.message ? error.message : error);
  }

  async function init() {
    Object.assign(el, {
      targetSelect: $('target-select'),
      deviceSelect: $('device-select'),
      customForm: $('custom-form'),
      customW: $('custom-w'),
      customH: $('custom-h'),
      rotateBtn: $('rotate-btn'),
      reloadBtn: $('reload-btn'),
      zoomBtn: $('zoom-btn'),
      zoomReadout: $('zoom-readout'),
      rescanBtn: $('rescan-btn'),
      openTarget: $('open-target'),
      targetNote: $('target-note'),
      stageName: $('stage-name'),
      stageMeta: $('stage-meta'),
      stage: $('stage'),
      frameBox: $('frame-box'),
      frame: $('preview-frame'),
      foldBar: $('fold-bar'),
      foldLabel: $('fold-label'),
      foldButtons: $('fold-buttons'),
      infoList: $('info-list'),
      inspectState: $('inspect-state'),
      overflowResult: $('overflow-result'),
      offenderList: $('offender-list'),
      deviceNote: $('device-note'),
      tableFilters: $('table-filters'),
      tableBody: $('device-table-body'),
      tableFoot: $('table-foot'),
      breakpointList: $('breakpoint-list'),
      sourceList: $('source-list'),
      labTop: $('lab-top'),
      footerCounts: $('footer-counts'),
    });

    try {
      const response = await fetch('./devices.json', { cache: 'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      data = await response.json();
    } catch (error) {
      renderFatal(error);
      return;
    }

    devices = Array.isArray(data.devices) ? data.devices : [];
    // Resolve the shared test manifest relative to the gallery's installation path.
    const root = new URL('../../../', document.baseURI);
    targets = (Array.isArray(data.targets) ? data.targets : []).map((entry) => ({
      ...entry, path: new URL(entry.path.replace(/^\/+/, ''), root).href,
    }));
    devicesById = new Map(devices.map((device) => [device.id, device]));
    targetsById = new Map(targets.map((target) => [target.id, target]));
    groupsById = new Map(data.meta.groups.map((group) => [group.id, group]));
    sourcesById = new Map(data.meta.sources.map((source) => [source.id, source]));

    if (!devices.length || !targets.length) {
      renderFatal(new Error('프리셋 또는 대상 페이지가 비어 있다.'));
      return;
    }

    populateTargets();
    populateDevices();
    populateTableFilters();
    renderBreakpoints();
    renderSources();
    updateTableBody();
    $('device-count').textContent = String(devices.length);
    if (el.footerCounts) {
      el.footerCounts.textContent = `프리셋 ${devices.length}개, Material 3 폭 구간 ${data.meta.breakpoints.length}개, 대상 페이지 ${targets.length}개.`;
    }

    const params = new URLSearchParams(location.search);
    if (targetsById.has(params.get('target'))) state.targetId = params.get('target');
    else state.targetId = targets[0].id;
    state.ptheme = params.get('ptheme') === 'light' ? 'light' : 'dark';
    state.rotated = params.get('rot') === '1';

    const wParam = Number(params.get('w'));
    const hParam = Number(params.get('h'));
    const hasCustom = Number.isFinite(wParam) && Number.isFinite(hParam) && wParam >= 120 && hParam >= 120;
    if (hasCustom) {
      const w = clamp(Math.round(wParam), 120, 5120);
      const h = clamp(Math.round(hParam), 120, 2880);
      state.isCustom = true;
      state.custom = makeCustomDevice(w, h);
      state.deviceId = devices[0].id;
      el.customW.value = String(w);
      el.customH.value = String(h);
    } else {
      const requested = params.get('device');
      if (requested && devicesById.has(requested)) state.deviceId = requested;
      else if (devicesById.has(CUSTOM_DEVICE_DEFAULT)) state.deviceId = CUSTOM_DEVICE_DEFAULT;
      else state.deviceId = devices[0].id;
    }

    // Set custom inputs to selected preset dimensions as a sensible starting point.
    if (!state.isCustom) {
      const selected = devicesById.get(state.deviceId);
      if (selected) {
        el.customW.value = String(selected.width);
        el.customH.value = String(selected.height);
      }
    }

    wireEvents();
    updateUI();
    loadIframe();
    window.__responsiveLabReady = true;
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
