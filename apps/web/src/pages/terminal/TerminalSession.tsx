import { For, Show, createMemo, createSignal, onCleanup, onSettled } from 'solid-js';
import { Button, Dialog } from '@carrot/ui';
import { localizedLabel, recordSystemActivity, type SystemCatalog } from '@/entities/system';
import { sampleCommands } from '@/entities/terminal';
import { locale, t } from '@/shared/i18n';
import { ScrollStrip } from '@/shared/ui/scroll-strip';
import { DiagnosticReport } from '@/features/diagnostic-report';
import { SupportPreview } from './SupportPreview';

const RECOVERY_REFERENCE_URL = '../../web-static/index.html#/recovery';

export function TerminalSession(props: {
  catalog: SystemCatalog;
  onNotice: (message: string) => void;
}) {
  const [supportOpen, setSupportOpen] = createSignal(false);
  const [addressOpen, setAddressOpen] = createSignal(false);
  const [output, setOutput] = createSignal<string | null>(null);
  const terminalKeys = () => [
    { id: 'esc', label: 'Esc' },
    { id: 'ctrl', label: 'Ctrl' },
    { id: 'ctrl_c', label: 'Ctrl+C' },
    { id: 'ctrl_d', label: 'Ctrl+D' },
    { id: 'clear', label: t('systemTerminalKeyClear') },
    { id: 'detach', label: t('systemTerminalKeyDetach') },
    { id: 'tab', label: 'Tab' },
    { id: 'home', label: 'Home' },
    { id: 'end', label: 'End' },
    { id: 'page_up', label: 'PgUp' },
    { id: 'page_down', label: 'PgDn' },
    { id: 'up', label: '↑', aria: t('systemTerminalKeyUp') },
    { id: 'down', label: '↓', aria: t('systemTerminalKeyDown') },
    { id: 'left', label: '←', aria: t('systemTerminalKeyLeft') },
    { id: 'right', label: '→', aria: t('systemTerminalKeyRight') },
  ];
  const currentOutput = () => output() ?? props.catalog.terminal.content;

  const [connected, setConnected] = createSignal(true);
  const [ctrl, setCtrl] = createSignal(false);
  const terminal = () => props.catalog.terminal;
  const commands = createMemo(() => sampleCommands(terminal().path, terminal().content));
  const history: string[] = [];
  let log!: HTMLDivElement;
  let input!: HTMLInputElement;
  let reconnectButton!: HTMLButtonElement;
  let scrollFrame: number | undefined;
  onSettled(() => {
    if (matchMedia('(pointer: fine)').matches) input.focus({ preventScroll: true });
    const followPrompt = () => {
      if (document.activeElement === input) scrollToEnd();
    };
    window.visualViewport?.addEventListener('resize', followPrompt);
    onCleanup(() => window.visualViewport?.removeEventListener('resize', followPrompt));
  });
  onCleanup(() => {
    if (scrollFrame !== undefined) cancelAnimationFrame(scrollFrame);
  });
  let index = 0;
  let draft = '';

  function resetInput() {
    input.value = '';
    index = history.length;
    draft = '';
    setCtrl(false);
  }
  function update(text: string) {
    setOutput(text.split('\n').slice(-300).join('\n'));
    scrollToEnd();
  }
  function scrollToEnd() {
    if (scrollFrame !== undefined) return;
    scrollFrame = requestAnimationFrame(() => {
      scrollFrame = undefined;
      log.scrollTop = log.scrollHeight;
    });
  }
  function reconnect() {
    setConnected(true);
    queueMicrotask(() => {
      if (input.isConnected && connected() && !supportOpen()) input.focus();
    });
    resetInput();
    update(terminal().content);
    props.onNotice(t('systemTerminalReconnectToast'));
  }
  function run(command: string) {
    if (!connected()) return;
    if (command === 'clear') {
      update(terminal().prompt);
      props.onNotice(t('systemTerminalClearedToast'));
      return;
    }
    if (command === 'exit') {
      setConnected(false);
      if (!supportOpen()) reconnectButton.focus();
      resetInput();
      update(currentOutput().trimEnd() + ' exit\n' + t('termOffline'));
      return;
    }
    const result = command ? commands().get(command) ?? t('termUnknown') : '';
    update(currentOutput().trimEnd() + ' ' + command + '\n' + (result ? result + '\n' : '') + terminal().prompt);
  }
  function submit() {
    const command = input.value.trim();
    if (command) {
      history.push(command);
      if (history.length > 50) history.shift();
    }
    resetInput();
    run(command);
  }
  function handleKey(id: string) {
    input.focus({ preventScroll: true });
    if (id === 'ctrl') return setCtrl(!ctrl());
    setCtrl(false);
    const start = input.selectionStart ?? 0;
    const end = input.selectionEnd ?? start;
    switch (id) {
      case 'ctrl_c':
        update(currentOutput().trimEnd() + ' ' + input.value + '^C\n' + terminal().prompt);
        props.onNotice(t('systemTerminalKeyToast', { key: 'Ctrl+C' }));
        resetInput();
        break;
      case 'ctrl_d':
        if (input.value) input.setRangeText('', start, Math.min(input.value.length, Math.max(end, start + 1)), 'start');
        else run('exit');
        break;
      case 'detach': run('exit'); break;
      case 'esc': resetInput(); break;
      case 'clear': run('clear'); break;
      case 'up':
      case 'down':
        if (index === history.length) draft = input.value;
        index = Math.max(0, Math.min(history.length, index + (id === 'up' ? -1 : 1)));
        input.value = history[index] ?? draft;
        break;
      case 'page_up': log.scrollTop -= log.clientHeight; break;
      case 'page_down': log.scrollTop += log.clientHeight; break;
      case 'home': input.setSelectionRange(0, 0); break;
      case 'end': input.setSelectionRange(input.value.length, input.value.length); break;
      case 'left':
      case 'right': {
        const point = id === 'left' ? Math.max(0, start - Number(start === end)) : end + Number(start === end);
        input.setSelectionRange(point, point);
        break;
      }
      case 'tab': {
        const matches = [...commands().keys(), 'clear', 'exit'].filter(key => key.startsWith(input.value));
        if (matches.length === 1) input.value = matches[0] ?? '';
        else if (matches.length) update(currentOutput() + '\n' + matches.join('  ') + '\n' + terminal().prompt);
        break;
      }
    }
  }
  function keyboard(event: KeyboardEvent) {
    if (event.isComposing || event.altKey || event.metaKey || event.shiftKey) return;
    const shortcuts: Record<string, string> = { c: 'ctrl_c', d: 'ctrl_d', l: 'clear', a: 'home', e: 'end' };
    const navigation: Record<string, string> = {
      ArrowUp: 'up', ArrowDown: 'down', PageUp: 'page_up', PageDown: 'page_down', Escape: 'esc',
    };
    if (event.ctrlKey && (event.key === 'a' || (event.key === 'c' && input.selectionStart !== input.selectionEnd))) return;
    const id = (ctrl() || event.ctrlKey) && event.key.length === 1
      ? shortcuts[event.key.toLowerCase()] : navigation[event.key];
    if (id) {
      event.preventDefault();
      event.stopPropagation();
      handleKey(id);
    } else if (event.key.length === 1) setCtrl(false);
  }

  const transcript = () => {
    const text = currentOutput().trimEnd();
    const prompt = terminal().prompt.trimEnd();
    return connected() && text.endsWith(prompt) ? text.slice(0, -prompt.length) : text;
  };
  const support = () => terminal().actions.find(action => action.id === 'remote-support');
  const recovery = () => terminal().actions.find(action => action.id === 'copy-recovery-address');
  function closeSupport() {
    setAddressOpen(false);
    setSupportOpen(false);
    props.onNotice(t('systemSupportEnded'));
  }

  return (
    <>
      <div class="system-terminal-shell">
        <div class="system-terminal__bar">
          <div class="system-terminal__meta">
            <span class="system-terminal__status" role="status" title={t('termHint')}>
              <Show when={connected()}><span class="system-terminal__dot" aria-hidden="true" /></Show>
              {connected() ? t('termDemo') : t('termOffline')}
              <Show when={connected()}><span class="cw-visually-hidden">{t('systemTerminalStatus')}</span></Show>
            </span>
            <code class="system-terminal__path" title={t('systemTerminalPathLabel')}>{terminal().path}</code>
          </div>
          <Show when={support()}>
            {action => (
              <button type="button" class="system-terminal__reconnect" aria-haspopup="dialog"
                aria-label={localizedLabel(action().label, locale())}
                onClick={() => {
                  recordSystemActivity(action().message, { action: action().id, status: 'done' });
                  setSupportOpen(true);
                }}>
                {t('termSupport')}
              </button>
            )}
          </Show>
          <button ref={reconnectButton} type="button" class="system-terminal__reconnect" onClick={reconnect}>
            {t('systemTerminalReconnect')}
          </button>
        </div>
        <div ref={log} class="terminal-screen" tabindex="0" role="region" aria-label={t('navTerminal')}>
          <pre class="system-terminal" role="log" aria-live="polite"
            aria-label={localizedLabel(terminal().label, locale())}><code>{transcript()}</code></pre>
          <form class="terminal-command" hidden={!connected()} onSubmit={event => {
            event.preventDefault();
            submit();
            if (connected()) input.focus({ preventScroll: true });
          }}>
            <label for="terminal-input">{terminal().prompt}</label>
            <input id="terminal-input" ref={input} aria-label={t('termInput')} aria-describedby="terminal-hint"
              disabled={!connected()} placeholder={t('termInput')} autocomplete="off" autocapitalize="off" spellcheck={false}
              enterkeyhint="send" maxlength={160} onKeyDown={keyboard} onInput={scrollToEnd} />
            <button class="terminal-enter" type="submit" aria-label="Enter" disabled={!connected()} onMouseDown={event => event.preventDefault()}>↵</button>
          </form>
          <label class="terminal-canvas" for="terminal-input" aria-hidden="true" />
          <span class="cw-visually-hidden" id="terminal-hint">{t('termHint')}</span>
        </div>
        <ScrollStrip class="system-terminal__keys" label={t('systemTerminalKeysLabel')}>
          <For each={terminalKeys()}>
            {key => (
              <button type="button" class="system-terminal__key" aria-label={key.aria} disabled={!connected()}
                aria-pressed={key.id === 'ctrl' ? (ctrl() ? 'true' : 'false') : undefined}
                onMouseDown={event => event.preventDefault()} onClick={() => handleKey(key.id)}>
                {key.label}
              </button>
            )}
          </For>
        </ScrollStrip>
      </div>
      <Dialog open={supportOpen()} title={t('termSupport')} closeLabel={t('close')} onClose={closeSupport}
        footer={<Button variant="primary" onClick={closeSupport}>{t('systemSupportEnd')}</Button>}>
        <Show when={supportOpen()}>
          <div class="terminal-support">
            <p class="cw-supporting-text">{t('systemSupportPreview')}</p>
            <SupportPreview connected={connected()} commands={[...commands().keys()]} run={run} output={transcript()} />
            <div class="support-actions">
              <Button variant="secondary" onClick={() => connected() ? run('exit') : reconnect()}>
                {connected() ? t('systemTerminalKeyDetach') : t('systemTerminalReconnect')}
              </Button>
              <Show when={recovery()}>
                {action => (
                  <Button variant="secondary" aria-expanded={addressOpen()}
                    aria-controls={addressOpen() ? action().id : undefined}
                    onClick={() => {
                      setAddressOpen(!addressOpen());
                      if (addressOpen()) recordSystemActivity(action().message, { action: action().id, status: 'done' });
                    }}>
                    {localizedLabel(action().label, locale())}
                  </Button>
                )}
              </Show>
              <a class="cw-btn cw-btn--secondary" href={RECOVERY_REFERENCE_URL} rel="external" data-recovery-link="true">
                {localizedLabel(terminal().recoveryLink.label, locale())}
              </a>
            </div>
            <Show when={addressOpen()}>
              <label class="system-device-info__manual" id="copy-recovery-address">
                {t('systemSampleAddress')}
                <textarea readonly rows={2} value={terminal().sampleRecoveryAddress}
                  onFocus={event => event.currentTarget.select()} />
              </label>
            </Show>
            <DiagnosticReport catalog={props.catalog} />
          </div>
        </Show>
      </Dialog>
    </>
  );
}
