import { Show, onCleanup, onSettled } from 'solid-js';
import { useNavigate } from '@solidjs/router';
import { Button, Skeleton, Toast } from '@carrot/ui';
import { loadSystem, reloadSystem, systemCatalog, systemStatus } from '@/entities/system';
import { createToast } from '@/shared/lib/toast';
import { LoadingRegion } from '@/shared/ui/loading';
import { t } from '@/shared/i18n';
import { TerminalSession } from './TerminalSession';
import './terminal.css';

export function LegacyTerminalLink() {
  const navigate = useNavigate();
  onSettled(() => navigate('/terminal', { replace: true, scroll: false }));
  return null;
}

export function TerminalPage() {
  const toast = createToast();
  onSettled(() => {
    void loadSystem();
    const view = window.visualViewport;
    if (!view) return;
    const root = document.documentElement.style;
    const fit = () => {
      // Do not reflow the terminal when the user zooms in to read output.
      if (view.scale !== 1) return;
      root.setProperty('--_terminal-height', view.height + 'px');
      root.setProperty('--_terminal-top', view.offsetTop + 'px');
    };
    fit();
    view.addEventListener('resize', fit);
    view.addEventListener('scroll', fit);
    onCleanup(() => {
      view.removeEventListener('resize', fit);
      view.removeEventListener('scroll', fit);
      root.removeProperty('--_terminal-height');
      root.removeProperty('--_terminal-top');
    });
  });

  return (
    <>
      <h1 class="cw-visually-hidden">{t('navTerminal')}</h1>
      <Show when={systemStatus() !== 'error'} fallback={
        <div class="terminal-state" role="alert">
          <p>{t('systemLoadErrorTitle')}</p>
          <Button onClick={() => void reloadSystem()}>{t('retry')}</Button>
        </div>
      }>
        <Show when={systemCatalog()} fallback={
          <LoadingRegion label={t('systemLoading')}><Skeleton shape="block" /></LoadingRegion>
        }>
          {catalog => <TerminalSession catalog={catalog()} onNotice={toast.show} />}
        </Show>
      </Show>
      <Toast message={toast.message()} />
    </>
  );
}
