import { Skeleton } from '@carrot/ui';
import { render } from '@solidjs/web';
import '@carrot/ui/styles.css';
import './assets/examples.css';
import { UI_COMPONENT_META, examples } from './examples';

for (const host of document.querySelectorAll<HTMLElement>('[data-live-demo]')) {
  const meta = UI_COMPONENT_META.find((item) => item.slug === host.dataset.liveDemo);
  if (!meta) throw new Error('No live example for ' + host.dataset.liveDemo);
  host.replaceChildren();
  render(examples[meta.name].render, host);
}

for (const host of document.querySelectorAll<HTMLElement>('[data-loading-sample]')) {
  render(() => Array.from({ length: 6 }, () => <Skeleton shape="text" />), host);
}
