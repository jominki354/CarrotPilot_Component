    (() => {
      const root = document.documentElement;
      const toggles = document.querySelectorAll('[data-theme-toggle]');
      const saved = (() => { try { return localStorage.getItem('cw-tokens-theme'); } catch { return null; } })();
      const requested = new URLSearchParams(location.search).get('theme');
      if (requested === 'light' || requested === 'dark') root.dataset.theme = requested;
      else if (saved === 'light' || saved === 'dark') root.dataset.theme = saved;
      const sync = () => {
        const dark = root.dataset.theme !== 'light';
        toggles.forEach((btn) => {
          btn.textContent = dark ? '라이트로 보기' : '다크로 보기';
        });
      };
      sync();
      toggles.forEach((btn) => btn.addEventListener('click', () => {
        root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
        try { localStorage.setItem('cw-tokens-theme', root.dataset.theme); } catch {}
        sync();
      }));

      document.querySelectorAll('.switch').forEach((el) => {
        el.addEventListener('click', () => {
          if (el.disabled) return;
          el.setAttribute('aria-checked', el.getAttribute('aria-checked') === 'true' ? 'false' : 'true');
        });
      });

      document.querySelectorAll('.segmented').forEach((group) => {
        group.addEventListener('click', (ev) => {
          const btn = ev.target.closest('.segmented__item');
          if (!btn) return;
          group.querySelectorAll('.segmented__item').forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
        });
      });

      document.querySelectorAll('.field__clear-wrap').forEach((wrap) => {
        const input = wrap.querySelector('input');
        const clear = wrap.querySelector('.field__clear');
        if (!input || !clear) return;
        const sync = () => { clear.hidden = input.value.length === 0; };
        input.addEventListener('input', sync);
        clear.addEventListener('click', () => { input.value = ''; input.focus(); sync(); });
        sync();
      });

      document.querySelectorAll('.toast__action').forEach((btn) => {
        btn.addEventListener('click', () => {
          const toast = btn.closest('.toast');
          if (toast) toast.remove();
        });
      });

      // Extended components: indeterminate checkbox, sliders, tabs
      const indeterminate = document.getElementById('cbIndeterminate');
      if (indeterminate) indeterminate.indeterminate = true;

      document.querySelectorAll('.slider__input').forEach((input) => {
        const out = document.getElementById(input.getAttribute('data-slider-output'));
        const unit = input.getAttribute('data-unit') || '';
        const syncSlider = () => {
          const min = Number(input.min);
          const max = Number(input.max);
          const value = Number(input.value);
          const pct = max === min ? 0 : ((value - min) / (max - min)) * 100;
          input.style.setProperty('--slider-value', `${pct}%`);
          if (out) out.textContent = `${value.toFixed(1)} ${unit}`.trim();
        };
        input.addEventListener('input', syncSlider);
        syncSlider();
      });

      document.querySelectorAll('[data-tabs]').forEach((tabs) => {
        const tabButtons = [...tabs.querySelectorAll('[role="tab"]')];
        const panels = tabButtons.map((tab) => document.getElementById(tab.getAttribute('aria-controls'))).filter(Boolean);
        const selectTab = (index, focus = false) => {
          tabButtons.forEach((tab, i) => {
            const selected = i === index;
            tab.setAttribute('aria-selected', String(selected));
            tab.tabIndex = selected ? 0 : -1;
            if (panels[i]) panels[i].hidden = !selected;
          });
          if (focus) tabButtons[index]?.focus();
        };
        tabButtons.forEach((tab, i) => {
          tab.addEventListener('click', () => selectTab(i));
          tab.addEventListener('keydown', (ev) => {
            if (ev.defaultPrevented || ev.isComposing || ev.altKey || ev.metaKey || ev.ctrlKey || ev.shiftKey) return;
            if (ev.key !== 'ArrowRight' && ev.key !== 'ArrowLeft' && ev.key !== 'Home' && ev.key !== 'End') return;
            ev.preventDefault();
            let next = i;
            if (ev.key === 'ArrowRight') next = (i + 1) % tabButtons.length;
            if (ev.key === 'ArrowLeft') next = (i - 1 + tabButtons.length) % tabButtons.length;
            if (ev.key === 'Home') next = 0;
            if (ev.key === 'End') next = tabButtons.length - 1;
            selectTab(next, true);
          });
        });
      });
      // CSS container units keep the endpoint in sync with the track as it resizes.
      const motionDemo = document.querySelector('[data-motion-demo]');
      document.querySelector('[data-motion-play]')?.addEventListener('click', () => {
        if (!motionDemo) return;
        motionDemo.classList.add('is-playing');
        for (const animation of motionDemo.getAnimations({ subtree: true })) {
          if (animation.animationName === 'gallery-move') animation.currentTime = 0;
        }
      });

      // Dropdown menu
      document.querySelectorAll('[data-dropdown]').forEach((dd) => {
        const trigger = dd.querySelector('.dropdown__trigger');
        const menu = dd.querySelector('[role="menu"]');
        if (!trigger || !menu) return;
        const output = document.getElementById('ddOutput');
        const items = () => [...menu.querySelectorAll('[role^="menuitem"]')].filter((el) => !el.disabled);
        const setOpen = (open, focusFirst = false) => {
          menu.hidden = !open;
          trigger.setAttribute('aria-expanded', String(open));
          if (open && focusFirst) items()[0]?.focus();
        };
        const closeToTrigger = () => { setOpen(false); trigger.focus(); };
        trigger.addEventListener('click', () => {
          const open = menu.hidden;
          setOpen(open, open);
        });
        trigger.addEventListener('keydown', (ev) => {
          if (ev.defaultPrevented || ev.isComposing || ev.altKey || ev.metaKey || ev.ctrlKey) return;
          if (ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp') return;
          ev.preventDefault();
          if (menu.hidden) {
            setOpen(true, true);
            if (ev.key === 'ArrowUp') items().at(-1)?.focus();
          }
        });
        menu.addEventListener('keydown', (ev) => {
          if (ev.defaultPrevented || ev.isComposing || ev.altKey || ev.metaKey || ev.ctrlKey) return;
          const list = items();
          const idx = list.indexOf(document.activeElement);
          if (ev.key === 'Escape') { ev.preventDefault(); closeToTrigger(); return; }
          if (ev.key === 'Tab') { closeToTrigger(); return; }
          if (ev.key === 'ArrowDown') { ev.preventDefault(); list[(idx + 1) % list.length]?.focus(); }
          if (ev.key === 'ArrowUp') { ev.preventDefault(); list[(idx - 1 + list.length) % list.length]?.focus(); }
          if (ev.key === 'Home') { ev.preventDefault(); list[0]?.focus(); }
          if (ev.key === 'End') { ev.preventDefault(); list.at(-1)?.focus(); }
        });
        menu.addEventListener('click', (ev) => {
          const item = ev.target instanceof Element ? ev.target.closest('[role^="menuitem"]') : null;
          if (!item || item.disabled) return;
          if (item.getAttribute('role') === 'menuitemcheckbox') {
            const next = item.getAttribute('aria-checked') !== 'true';
            item.setAttribute('aria-checked', String(next));
            if (output) output.textContent = `자동 저장: ${next ? '켜짐' : '꺼짐'}`;
            return;
          }
          const label = item.textContent.trim();
          if (output) output.textContent = `${label} 선택됨`;
          closeToTrigger();
        });
        document.addEventListener('click', (ev) => {
          if (!menu.hidden && ev.target instanceof Node && !dd.contains(ev.target)) setOpen(false);
        });
      });

      // NumberField stepper
      document.querySelectorAll('[data-numfield]').forEach((nf) => {
        const min = Number(nf.dataset.min ?? 0);
        const max = Number(nf.dataset.max ?? 100);
        const step = Number(nf.dataset.step ?? 1);
        const decimals = Number(nf.dataset.decimals ?? 0);
        let value = Number(nf.dataset.value ?? 0);
        const out = nf.querySelector('[data-numfield-value]');
        const dec = nf.querySelector('[data-numfield-dec]');
        const inc = nf.querySelector('[data-numfield-inc]');
        const render = () => {
          value = Math.min(max, Math.max(min, Number(value.toFixed(decimals))));
          if (out) out.textContent = decimals ? value.toFixed(decimals) : String(value);
          if (dec) dec.disabled = value <= min;
          if (inc) inc.disabled = value >= max;
        };
        dec?.addEventListener('click', () => { value -= step; render(); });
        inc?.addEventListener('click', () => { value += step; render(); });
        render();
      });

      // CommandPalette live filter + full keyboard navigation (ArrowDown/Up, Enter, Esc)
      document.querySelectorAll('[data-cmdp]').forEach((cp) => {
        const input = cp.querySelector('[data-cmdp-input]');
        const list = cp.querySelector('.cmdp__list');
        const footer = cp.querySelector('.cmdp__foot');
        const items = [...cp.querySelectorAll('[data-cmdp-item]')];
        const status = cp.querySelector('[data-cmdp-status]');
        const visibleItems = () => items.filter((it) => !it.hidden);
        const apply = () => {
          const q = (input?.value || '').trim().toLowerCase();
          items.forEach((it) => {
            it.hidden = !q || !it.textContent.toLowerCase().includes(q);
          });
          const vis = visibleItems();
          list.hidden = !vis.length;
          footer.hidden = !q;
          if (status) status.textContent = !q ? '' : vis.length ? `${vis.length}개 항목` : '일치하는 항목 없음';
        };
        apply();
        input?.addEventListener('input', apply);
        cp.addEventListener('keydown', (ev) => {
          if (ev.isComposing || ev.defaultPrevented || ev.altKey || ev.metaKey || ev.ctrlKey || ev.shiftKey) return;
          const vis = visibleItems();
          if (ev.key === 'Escape') {
            ev.preventDefault();
            input.value = '';
            input.focus();
            apply();
            return;
          }
          if (!vis.length) return;
          if (ev.key === 'Enter' && ev.target === input) {
            ev.preventDefault();
            vis[0].click();
          } else if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
            ev.preventDefault();
            const index = vis.indexOf(ev.target);
            const next = ev.key === 'ArrowDown' ? index + 1 : index === -1 ? vis.length - 1 : index - 1;
            (vis[next] ?? input).focus();
          }
        });
        items.forEach((it) => it.addEventListener('click', () => {
          if (status) status.textContent = `${it.dataset.cmdpItem} 선택됨`;
        }));
      });

      // CodeBlock copy button (HTTP-safe fallback)
      document.querySelectorAll('[data-code-copy]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const pre = btn.closest('.codeblock')?.querySelector('pre');
          const text = pre?.textContent || '';
          let ok = false;
          try {
            if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); ok = true; }
          } catch {}
          if (!ok) {
            const ta = document.createElement('textarea');
            ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
            document.body.appendChild(ta); ta.select();
            try { ok = document.execCommand('copy'); } catch {}
            ta.remove();
          }
          const orig = btn.textContent;
          btn.textContent = ok ? '복사됨' : '직접 선택';
          setTimeout(() => { btn.textContent = orig; }, 1400);
        });
      });

      // ToggleGroup multi-toggle
      document.querySelectorAll('[data-togglegroup]').forEach((tg) => {
        tg.querySelectorAll('button[aria-pressed]').forEach((btn) => {
          btn.addEventListener('click', () => {
            btn.setAttribute('aria-pressed', String(btn.getAttribute('aria-pressed') !== 'true'));
          });
        });
      });

      // SearchField clear button
      document.querySelectorAll('[data-searchfield]').forEach((sf) => {
        const input = sf.querySelector('input');
        const clear = sf.querySelector('[data-searchfield-clear]');
        const sync = () => { if (clear) clear.hidden = !(input && input.value.length > 0); };
        input?.addEventListener('input', sync);
        clear?.addEventListener('click', () => { if (input) { input.value = ''; input.focus(); sync(); } });
        sync();
      });

      // Pagination demo
      document.querySelectorAll('[data-pagination]').forEach((pg) => {
        const btns = [...pg.querySelectorAll('[data-page]')];
        const prev = pg.querySelector('[data-page-prev]');
        const next = pg.querySelector('[data-page-next]');
        let cur = 1;
        const max = btns.length;
        const render = () => {
          btns.forEach((b) => {
            const p = Number(b.dataset.page);
            if (p === cur) b.setAttribute('aria-current', 'page');
            else b.removeAttribute('aria-current');
          });
          if (prev) prev.disabled = cur <= 1;
          if (next) next.disabled = cur >= max;
        };
        btns.forEach((b) => b.addEventListener('click', () => { cur = Number(b.dataset.page); render(); }));
        prev?.addEventListener('click', () => { if (cur > 1) { cur--; render(); } });
        next?.addEventListener('click', () => { if (cur < max) { cur++; render(); } });
        render();
      });

      // Drawer (backdrop-close allowed) & AlertDialog (no backdrop-close, initial focus on safe Cancel)
      document.querySelectorAll('[data-open-dialog]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const dlg = document.getElementById(btn.dataset.openDialog);
          if (!dlg || typeof dlg.showModal !== 'function') return;
          dlg.showModal();
          if (dlg.getAttribute('role') === 'alertdialog') {
            dlg.querySelector('[data-close-dialog]')?.focus();
          }
        });
      });
      document.querySelectorAll('dialog.drawer-dialog').forEach((dlg) => {
        dlg.addEventListener('click', (ev) => {
          if (ev.target === dlg) dlg.close();
        });
      });
      document.querySelectorAll('[data-close-dialog]').forEach((btn) => {
        btn.addEventListener('click', () => btn.closest('dialog')?.close());
      });
    })();
