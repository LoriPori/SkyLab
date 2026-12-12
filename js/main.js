import { loadFeature, isFeatureLoaded } from './features.js';
import { loadLegacyApplication } from './legacyBootstrap.js';

window.loadSkyFeature = loadFeature;
const pendingFeatures = new Set();

document.addEventListener('click', event => {
  if (!(event.target instanceof Element)) return;
  const target = event.target.closest(
    '#termBtn,[data-lx-terminal],[data-lx-command],[data-act="term"],' +
    '[data-sk],[data-sj],[data-act="skj"],[data-lx-santa]'
  );
  if (!target) return;

  const feature = target.matches(
    '#termBtn,[data-lx-terminal],[data-lx-command],[data-act="term"]'
  ) ? 'terminal' : target.matches('[data-lx-santa]') ? 'christmas' : 'skyscore';
  if (isFeatureLoaded(feature)) return;

  event.preventDefault();
  event.stopImmediatePropagation();
  if (pendingFeatures.has(feature)) return;
  pendingFeatures.add(feature);
  loadFeature(feature).then(() => {
    if (target.isConnected) target.click();
  }).catch(error => {
    console.error(`[Skylab] Could not load the ${feature} feature.`, error);
    const main = document.querySelector('#main');
    if (main) {
      const status = document.createElement('p');
      status.setAttribute('role', 'status');
      status.textContent = 'This feature could not be loaded. Please try again.';
      main.prepend(status);
    }
  }).finally(() => {
    pendingFeatures.delete(feature);
  });
}, true);

document.addEventListener('focusin', event => {
  if (!(event.target instanceof HTMLInputElement) || !event.target.matches('#lxTermInput')) return;
  if (isFeatureLoaded('terminal') || pendingFeatures.has('terminal')) return;

  pendingFeatures.add('terminal');
  loadFeature('terminal').catch(error => {
    console.error('[Skylab] Could not load the terminal feature.', error);
    const main = document.querySelector('#main');
    if (main) {
      const status = document.createElement('p');
      status.setAttribute('role', 'status');
      status.textContent = 'The Terminal could not be loaded. Please try again.';
      main.prepend(status);
    }
  }).finally(() => {
    pendingFeatures.delete('terminal');
  });
}, true);

try {
  await loadLegacyApplication();
  if (document.documentElement.classList.contains('xmas')) {
    await loadFeature('christmas');
  }
  if (location.hash === '#diario') {
    await loadFeature('skyscore');
  }
} catch (error) {
  console.error('[Skylab] Application startup failed.', error);
  const main = document.querySelector('#main');
  if (main) {
    main.textContent = 'Skylab could not start. Refresh the page to try again.';
  }
  throw error;
}
