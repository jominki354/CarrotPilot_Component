import { For, Show, createMemo, createSignal, onCleanup } from 'solid-js';
import { Button } from '@carrot/ui';
import { localizedLabel, type SystemCatalog, type SystemLabel } from '@/entities/system';
import { sampleCommands } from '@/entities/terminal';
import { locale, t } from '@/shared/i18n';
import { DiagnosticReport } from './DiagnosticReport';
import { SupportPreview } from './SupportPreview';
import './terminal.css';

const RECOVERY_REFERENCE_URL = '../../web-static/index.html#/recovery';

export function TerminalBody(props: {
  catalog: SystemCatalog;
  onSimulate: (message: SystemLabel) => void;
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
  let log!: HTMLPreElement;
  let input!: HTMLInputElement;
  let reconnectButton!: HTMLButtonElement;
  let scrollFrame: number | undefined;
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
    if (scrollFrame !== undefined) return;
    scrollFrame = requestAnimationFrame(() => {
      scrollFrame = undefined;
      log.scrollTop = log.scrollHeight;
    });
  }
  function reconnect() {
    setConnected(true);
    queueMicrotask(() => {
      if (input.isConnected && connected()) input.focus();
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
      reconnectButton.focus();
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

  return (
    <>
      <p class="cw-supporting-text">{t('termHint')}</p>
      <div class="system-terminal-shell">
        <div class="system-terminal__bar">
          <div class="system-terminal__meta">
            <span class="system-terminal__status" role="status">
              <Show when={connected()}><span class="system-terminal__dot" aria-hidden="true" /></Show>
              {connected() ? t('systemTerminalStatus') : t('termOffline')}
            </span>
            <span class="system-terminal__path">
              <span class="system-terminal__path-label">{t('systemTerminalPathLabel')}</span>{' '}
              <code>{props.catalog.terminal.path}</code>
            </span>
          </div>
          <button ref={reconnectButton} type="button" class="system-terminal__reconnect" onClick={reconnect}>
            {t('systemTerminalReconnect')}
          </button>
        </div>
        <pre
          ref={(element: HTMLPreElement) => { log = element; }}
          class="system-terminal"
          role="log"
          aria-live="polite"
          aria-label={localizedLabel(props.catalog.terminal.label, locale())}
          tabindex="0"
        >
          <code>{currentOutput()}</code>
        </pre>
        <form class="terminal-command" onSubmit={(event) => { event.preventDefault(); submit(); }}>
          <input ref={(element: HTMLInputElement) => { input = element; }}
            aria-label={t('termInput')} placeholder={t('termInput')} disabled={!connected()}
            autocomplete="off" autocapitalize="off" spellcheck={false} maxlength={160}
            onKeyDown={keyboard} />
          <button class="system-terminal__reconnect" type="submit" disabled={!connected()}>Enter</button>
        </form>
        <div
          class="system-terminal__keys"
          role="group"
          aria-label={t('systemTerminalKeysLabel')}
        >
          <For each={terminalKeys()}>
            {(key) => (
              <button
                type="button"
                class="system-terminal__key"
                aria-label={key.aria}
                disabled={!connected()}
                aria-pressed={key.id === 'ctrl' ? (ctrl() ? 'true' : 'false') : undefined}
                onClick={() => handleKey(key.id)}
              >
                {key.label}
              </button>
            )}
          </For>
        </div>
      </div>
      <div class="system-actions system-actions--spaced">
        <For each={props.catalog.terminal.actions}>
          {(action) => {
            const support = action.id === 'remote-support';
            const open = () => support ? supportOpen() : addressOpen();
            return (
              <Button
                variant="secondary"
                aria-expanded={open()}
                aria-controls={open() ? action.id : undefined}
                onClick={() => {
                  const next = !open();
                  if (support) setSupportOpen(next);
                  else setAddressOpen(next);
                  if (next) props.onSimulate(action.message);
                  else if (support) props.onNotice(t('systemSupportEnded'));
                }}
              >
                {support && open() ? t('systemSupportEnd') : localizedLabel(action.label, locale())}
              </Button>
            );
          }}
        </For>
        <a
          class="cw-btn cw-btn--secondary"
          href={RECOVERY_REFERENCE_URL}
          rel="external"
          data-recovery-link="true"
        >
          {localizedLabel(props.catalog.terminal.recoveryLink.label, locale())}
        </a>
      </div>
      <Show when={addressOpen()}>
        <label class="system-device-info__manual" id="copy-recovery-address">
          {t('systemSampleAddress')}
          <textarea
            readonly
            rows={2}
            value={props.catalog.terminal.sampleRecoveryAddress}
            onFocus={(event) => event.currentTarget.select()}
          />
        </label>
      </Show>
      <Show when={supportOpen()}>
        <div class="system-diagnostic-result" id="remote-support">
          <p class="cw-section-label" role="status">{t('systemSupportPreview')}</p>
          <SupportPreview connected={connected()} commands={[...commands().keys()]} run={run} output={currentOutput()} />
          <DiagnosticReport catalog={props.catalog} />
        </div>
      </Show>
    </>
  );
}
