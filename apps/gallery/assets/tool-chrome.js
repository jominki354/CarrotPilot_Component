// Shared controller for playground tool workbenches (Responsive Lab, Live Catalog, Brand Board):
// WAI-ARIA tablist switching (ArrowLeft/ArrowRight/Home/End), URL hash deep-linking,
// state preservation via [hidden], and keyboard-accessible scroll regions.
(() => {
  const tablist = document.querySelector('[data-tool-tabs]');
  if (tablist) {
    const tabs = [...tablist.querySelectorAll('[role="tab"]')];
    const panels = tabs
      .map((tab) => document.getElementById(tab.getAttribute('aria-controls')))
      .filter(Boolean);

    const activate = (tab, { focus = false, updateHash = true } = {}) => {
      if (!tab) return;
      const targetId = tab.getAttribute('aria-controls');
      tabs.forEach((t) => {
        const selected = t === tab;
        t.setAttribute('aria-selected', String(selected));
        t.tabIndex = selected ? 0 : -1;
      });
      panels.forEach((panel) => {
        panel.hidden = panel.id !== targetId;
      });
      if (focus) tab.focus();
      if (updateHash && tab.dataset.tab) {
        const nextHash = `#${tab.dataset.tab}`;
        if (location.hash !== nextHash) {
          history.replaceState(null, '', nextHash);
        }
      }
      window.dispatchEvent(new CustomEvent('cw:tool-tab-change', { detail: { id: tab.dataset.tab, panelId: targetId } }));
      // Trigger resize so responsive stages (e.g., Responsive Lab fit scale) recalculate immediately
      requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
    };

    const findTabForHash = (rawHash) => {
      let id;
      try { id = decodeURIComponent(String(rawHash || '').replace(/^#/, '')); }
      catch { return null; }
      if (!id) return null;
      const direct = tabs.find((t) => t.dataset.tab === id || t.getAttribute('aria-controls') === id);
      if (direct) return direct;
      const el = document.getElementById(id);
      if (!el) return null;
      const hostPanel = el.closest('[role="tabpanel"]');
      if (!hostPanel) return null;
      return tabs.find((t) => t.getAttribute('aria-controls') === hostPanel.id) || null;
    };

    tabs.forEach((tab, idx) => {
      tab.addEventListener('click', () => {
        activate(tab, { focus: false, updateHash: true });
        window.scrollTo({ top: 0, behavior: 'auto' });
      });
      tab.addEventListener('keydown', (event) => {
        let next = null;
        if (event.key === 'ArrowRight') next = tabs[(idx + 1) % tabs.length];
        else if (event.key === 'ArrowLeft') next = tabs[(idx - 1 + tabs.length) % tabs.length];
        else if (event.key === 'Home') next = tabs[0];
        else if (event.key === 'End') next = tabs[tabs.length - 1];
        if (next) {
          event.preventDefault();
          activate(next, { focus: true, updateHash: true });
        }
      });
    });

    // Support in-page anchor links targeting another tab (e.g. "라벨 바꿔 보기" -> #labels)
    document.addEventListener('click', (event) => {
      const link = event.target.closest('a[href^="#"]');
      if (!link || event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      const tab = findTabForHash(link.getAttribute('href'));
      if (tab) {
        event.preventDefault();
        activate(tab, { focus: true, updateHash: true });
        window.scrollTo({ top: 0, behavior: 'auto' });
      }
    });

    // Expose programmatic switch helper (e.g. Responsive Lab device table row -> preview tab)
    window.cwSwitchToolTab = (tabKey) => {
      const tab = findTabForHash(tabKey);
      if (tab) {
        activate(tab, { focus: true, updateHash: true });
        window.scrollTo({ top: 0, behavior: 'auto' });
      }
    };

    window.addEventListener('hashchange', () => {
      const tab = findTabForHash(location.hash);
      if (tab) activate(tab, { focus: false, updateHash: false });
    });

    const initial = findTabForHash(location.hash) || tabs.find((t) => t.getAttribute('aria-selected') === 'true') || tabs[0];
    activate(initial, { focus: false, updateHash: false });
  }

  // Global high-contrast toggle ([data-contrast="high"]) synced via localStorage
  const contrastKey = 'cw-tokens-contrast';
  const contrastBtns = [...document.querySelectorAll('[data-contrast-toggle]')];
  const syncContrast = () => {
    const isHigh = document.documentElement.dataset.contrast === 'high';
    contrastBtns.forEach((btn) => {
      btn.setAttribute('aria-pressed', String(isHigh));
      btn.textContent = isHigh ? '고대비 켜짐' : '고대비';
    });
  };
  try {
    if (localStorage.getItem(contrastKey) === 'high') document.documentElement.dataset.contrast = 'high';
  } catch {}
  syncContrast();
  contrastBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = document.documentElement.dataset.contrast !== 'high';
      if (next) document.documentElement.dataset.contrast = 'high';
      else delete document.documentElement.dataset.contrast;
      try { localStorage.setItem(contrastKey, next ? 'high' : 'normal'); } catch {}
      syncContrast();
    });
  });

  const tables = new ResizeObserver((entries) => {
    for (const { target } of entries) {
      if (target.scrollWidth > target.clientWidth + 1) target.tabIndex = 0;
      else target.removeAttribute('tabindex');
    }
  });
  document.querySelectorAll('.table-wrap:not([tabindex])').forEach((el) => tables.observe(el));
})();
