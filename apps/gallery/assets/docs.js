(() => {
  const root = document.documentElement;
  const toggles = document.querySelectorAll('[data-theme-toggle]');
  const key = 'cw-tokens-theme';

  const syncTheme = () => {
    const dark = root.dataset.theme !== 'light';
    toggles.forEach((btn) => {
      btn.textContent = dark ? '라이트로 보기' : '다크로 보기';
    });
  };
  const applyTheme = (theme) => {
    root.dataset.theme = theme;
    try { localStorage.setItem(key, theme); } catch {}
    syncTheme();
  };
  syncTheme();
  toggles.forEach((btn) => btn.addEventListener('click', () => applyTheme(root.dataset.theme === 'light' ? 'dark' : 'light')));

  // ---------- mobile navigation drawer ----------
  const drawer = document.getElementById('docsNavDialog');
  const centerCurrent = (container) => {
    const current = container?.querySelector('a[aria-current="page"]');
    if (!current) return;
    const sr = container.getBoundingClientRect();
    const cr = current.getBoundingClientRect();
    if (cr.top < sr.top || cr.bottom > sr.bottom) container.scrollTop += cr.top - sr.top - sr.height / 2 + cr.height / 2;
  };
  document.querySelectorAll('[data-mobile-nav-open]').forEach((btn) =>
    btn.addEventListener('click', () => {
      if (!drawer || drawer.open) return;
      btn.focus({ preventScroll: true });
      drawer.showModal();
      const body = drawer.querySelector('.docs-drawer__body');
      requestAnimationFrame(() => centerCurrent(body));
    }),
  );
  document.querySelectorAll('[data-mobile-nav-close]').forEach((btn) => btn.addEventListener('click', () => drawer?.close()));
  drawer?.addEventListener('click', (event) => {
    if (event.target === drawer) drawer.close();
  });

  // ---------- sidebar filter (desktop sidebar + mobile drawer) ----------
  document.querySelectorAll('[data-docs-nav]').forEach((nav) => {
    const input = nav.querySelector('[data-doc-filter]');
    const empty = nav.querySelector('[data-doc-empty]');
    const liveStatus = nav.querySelector('[data-doc-status]');
    if (!input) return;
    const links = [...nav.querySelectorAll('a[data-doc-link]')];
    const groups = [...nav.querySelectorAll('[data-doc-group]')];
    const detailsGroups = [...nav.querySelectorAll('details.docs-nav__group')];
    const apply = () => {
      const q = input.value.trim().toLowerCase();
      let visibleCount = 0;
      links.forEach((a) => {
        const hay = (a.dataset.docLink || a.textContent || '').toLowerCase();
        const hide = Boolean(q) && !hay.includes(q);
        a.hidden = hide;
        if (!hide) visibleCount++;
      });
      groups.forEach((group) => {
        const hasVisible = [...group.querySelectorAll('a[data-doc-link]')].some((a) => !a.hidden);
        group.hidden = Boolean(q) && !hasVisible;
      });
      detailsGroups.forEach((d) => {
        const hasVisible = [...d.querySelectorAll('a[data-doc-link]')].some((a) => !a.hidden);
        if (q) {
          d.hidden = !hasVisible;
          if (hasVisible) d.open = true;
        } else {
          d.hidden = false;
          d.open = d.dataset.defaultOpen === 'true';
        }
      });
      if (empty) empty.hidden = !(q && visibleCount === 0);
      if (liveStatus) liveStatus.textContent = q ? (visibleCount ? `${visibleCount}개 문서 일치` : '검색 결과가 없습니다.') : '';
    };
    input.addEventListener('input', apply);
    input.addEventListener('search', apply);
    input.addEventListener('keydown', (event) => {
      if (event.isComposing || event.defaultPrevented) return;
      if (event.key === 'Escape') {
        if (!input.value) return;
        event.preventDefault();
        input.value = '';
        apply();
      }
    });
  });

  // Focus desktop sidebar filter on '/' shortcut when not typing in a field
  document.addEventListener('keydown', (event) => {
    if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey || event.isComposing ||
        event.defaultPrevented || document.querySelector('dialog[open]')) return;
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || document.activeElement?.isContentEditable) return;
    const desktopInput = document.querySelector('.docs-side [data-doc-filter]');
    if (desktopInput && desktopInput.offsetParent !== null) {
      event.preventDefault();
      desktopInput.focus();
      desktopInput.select();
    }
  });

  const directory = document.querySelector('[data-token-directory]');
  if (directory) {
    const input = directory.querySelector('input');
    const status = directory.querySelector('[role="status"]');
    const normalize = (text) => text.toLowerCase().replaceAll('.', '-');
    const groups = [...directory.querySelectorAll('details')].map((element) => ({
      element,
      name: normalize(element.querySelector('.doc-tokens__title').textContent),
      count: element.querySelector('.doc-tokens__meta'),
      rows: [...element.querySelectorAll('dl > div')].map((row) => [row, normalize(row.textContent)]),
      wasOpen: false,
    }));
    let searching = false;
    const update = () => {
      const query = normalize(input.value.trim());
      let total = 0;
      for (const group of groups) {
        if (!searching) group.wasOpen = group.element.open;
        const all = group.name.includes(query);
        let count = 0;
        for (const [row, text] of group.rows) {
          const visible = all || text.includes(query);
          if (row.hidden === visible) row.hidden = !visible;
          if (visible) count++;
        }
        group.element.hidden = count === 0;
        group.element.open = query ? count > 0 : group.wasOpen;
        group.count.textContent = String(count);
        total += count;
      }
      searching = Boolean(query);
      status.textContent = total ? (searching ? '검색 결과 ' : '전체 ') + total + '개' : '일치하는 토큰이 없습니다.';
    };
    input.addEventListener('input', update);
    update();
  }

  // ---------- component tokens disclosure ----------
  const tokensDetails = document.querySelector('#doc-tokens details.doc-tokens');
  const openTokens = () => {
    if (tokensDetails && !tokensDetails.open) tokensDetails.open = true;
  };
  document.addEventListener('click', (event) => {
    const link = event.target.closest('a[href="#doc-tokens"]');
    if (link) openTokens();
  });
  if (location.hash === '#doc-tokens') openTokens();
  window.addEventListener('hashchange', () => {
    if (location.hash === '#doc-tokens') openTokens();
  });

  // ---------- wide regions keyboard reachable ----------
  const regions = new ResizeObserver((entries) => {
    for (const { target } of entries) {
      if (target.scrollWidth > target.clientWidth + 1) target.tabIndex = 0;
      else target.removeAttribute('tabindex');
    }
  });
  document.querySelectorAll('.doc-article pre:not([tabindex]), .table-wrap:not([tabindex])')
    .forEach((el) => regions.observe(el));

  // Moving a pane offscreen must also remove its controls from keyboard navigation.
  const drill = document.getElementById('motionDemoDrill');
  drill?.addEventListener('click', (event) => {
    const button = event.target.closest('[data-drill-open]');
    if (!button) return;
    drill.dataset.open = button.dataset.drillOpen;
    for (const pane of drill.querySelectorAll('.motion-drill-pane')) {
      pane.inert = pane.contains(button);
    }
    drill.querySelector('.motion-drill-pane:not([inert]) button')?.focus({ preventScroll: true });
  });

  // ---------- on this page scroll spy ----------
  const tocLinks = [...document.querySelectorAll('.doc-toc a[href^="#"]')];
  if (tocLinks.length) {
    const targets = tocLinks
      .map((link) => ({ link, el: document.getElementById(decodeURIComponent(link.getAttribute('href').slice(1))) }))
      .filter((item) => item.el);
    let active;
    let ticking = false;
    const update = () => {
      ticking = false;
      let current = targets[0]?.el;
      for (const item of targets) {
        if (item.el.getBoundingClientRect().top <= 132) current = item.el;
        else break;
      }
      if (!current || active === current) return;
      active = current;
      tocLinks.forEach((link) => {
        if (link.getAttribute('href') === `#${current.id}`) link.setAttribute('aria-current', 'true');
        else link.removeAttribute('aria-current');
      });
    };
    window.addEventListener(
      'scroll',
      () => {
        if (!ticking) {
          ticking = true;
          requestAnimationFrame(update);
        }
      },
      { passive: true },
    );
    window.addEventListener('resize', update);
    update();
  }

  // Keep the current page visible in the desktop sidebar
  centerCurrent(document.querySelector('.docs-side'));
})();
