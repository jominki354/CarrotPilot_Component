import { createSignal, onCleanup, onSettled } from 'solid-js';
import { PreferenceRow as Row } from '@/shared/ui/preference-row';
import { Button, SelectField, Switch } from '@carrot/ui';
import {
  catalogSignal, loadSettings, optionLabels, settingValue, setSettingValue,
} from '@/entities/settings-catalog';
import {
  REBOOT_MODES, normalizeUploadUrl, preferences, setPreference, uploadAvailable, uploadUrl,
} from '@/entities/web-settings';
import { locale, t, type MessageKey } from '@/shared/i18n';
import './preferences.css';

const reboot = { off: 'prefOff', park: 'prefPark', disengaged: 'prefDisengaged' } as const;

function options<T extends string>(values: readonly T[], labels: Record<T, MessageKey>) {
  return values.map(value => ({ value, label: t(labels[value]) }));
}

export function UpdatePreferences() {
  return <section class="system-action-group">
    <ul class="system-list preference-list">
      <Row label={t('prefAuto')} help={t('prefAutoHelp')}>
        <Switch label={t('prefAuto')} checked={preferences().autoUpdate}
          onChange={checked => setPreference('autoUpdate', checked)} />
      </Row>
      <Row label={t('prefReboot')}>
        <SelectField label={t('prefReboot')} value={preferences().reboot}
          options={options(REBOOT_MODES, reboot)} onChange={value => setPreference('reboot', value as keyof typeof reboot)} />
      </Row>
    </ul>
  </section>;
}

function MapChoice(props: { name: 'ClusterNaviMapType' | 'ClusterNaviMapTheme'; title: MessageKey }) {
  const item = () => catalogSignal()?.itemByName[props.name];
  // ClusterNaviMapType has a range but no labels in the device catalog.
  const labels = () => props.name === 'ClusterNaviMapType'
    ? [t('prefStandard'), t('prefSatellite')]
    : item() ? optionLabels(item()!, locale()) : [];
  return <Row label={t(props.title)} help={props.name === 'ClusterNaviMapType' ? t('prefMapHelp') : undefined}>
    <SelectField label={t(props.title)} disabled={!item()}
      options={labels().map((label, index) => ({ label, value: String(index) }))}
      value={String(settingValue(props.name) ?? item()?.default ?? '')}
      onChange={value => setSettingValue(props.name, Number(value))} />
  </Row>;
}

export function NavigationRows() {
  onSettled(() => { void loadSettings(); });
  return <>
    <MapChoice name="ClusterNaviMapType" title="prefMapType" />
    <MapChoice name="ClusterNaviMapTheme" title="prefMapTheme" />
  </>;
}

export function UploadPreferences() {
  const [draft, setDraft] = createSignal(uploadUrl());
  const [status, setStatus] = createSignal<MessageKey | null>(null);
  let timer: number | undefined;
  onCleanup(() => window.clearTimeout(timer));

  function save() {
    const url = normalizeUploadUrl(draft());
    if (!url) {
      setStatus('prefInvalid');
      return false;
    }
    setPreference('uploadUrl', url);
    setDraft(url);
    return true;
  }

  function testConnection() {
    if (!save()) return;
    setStatus('prefChecking');
    timer = window.setTimeout(() => setStatus(uploadAvailable() ? 'prefSuccess' : 'prefFailed'), 500);
  }

  return <form class="diag-depth upload-preferences" novalidate onSubmit={event => {
    event.preventDefault();
    testConnection();
  }}>
    <label class="system-row__copy">
      <strong class="cw-section-label">{t('prefServer')}</strong>
      <span id="pref-server-help" class="cw-supporting-text">{t('prefServerHelp')}</span>
      <input type="url" inputmode="url" autocomplete="off" spellcheck={false}
        aria-label={t('prefServer')} aria-invalid={status() === 'prefInvalid' ? 'true' : 'false'} aria-describedby="pref-server-help pref-result"
        value={draft()} onChange={save} onInput={event => {
          window.clearTimeout(timer);
          setDraft(event.currentTarget.value);
          setStatus(null);
        }} />
    </label>
    <div class="system-actions">
      <Button size="sm" variant="secondary" disabled={status() === 'prefChecking'} type="submit">
        {t('prefCheck')}
      </Button>
      <span id="pref-result" role="status">{status() ? t(status()!) : ''}</span>
    </div>
    <p class="cw-supporting-text">{t('prefHelp')}</p>
  </form>;
}
