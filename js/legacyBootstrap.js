import coreUrl from './core.js?url';
import crdtUrl from './crdt.js?url';
import themeUrl from './theme.js?url';
import factsUrl from './facts.js?url';
import i18nUrl from './i18n.js?url';
import dataUrl from './data.js?url';
import helpersUrl from './helpers.js?url';
import explainedUrl from './sky-explained.js?url';
import ipmaUrl from './ipma.js?url';
import heroUrl from './hero.js?url';
import tabsUrl from './tabs.js?url';
import privacyUrl from './privacy.js?url';
import renderUrl from './render.js?url';
import gsapUrl from './vendor/gsap.min.js?url';
import scrollTriggerUrl from './vendor/ScrollTrigger.min.js?url';
import lenisUrl from './vendor/lenis.min.js?url';
import landingUrl from './landing.js?url';
import searchUrl from './search.js?url';
import globeUrl from './globe.js?url';
import skyFxUrl from './sky-fx.js?url';
import interactionsUrl from './interactions.js?url';
import alertsUrl from './alerts.js?url';
import warningsUrl from './warnings.js?url';
import accountUrl from './account.js?url';
import miscUrl from './misc.js?url';
import mobileUrl from './mobile.js?url';
import orbUrl from './orb.js?url';
import startUrl from './start.js?url';

const coreScripts = [
  coreUrl,
  crdtUrl,
  themeUrl,
  factsUrl,
  i18nUrl,
  dataUrl,
  helpersUrl,
  explainedUrl,
  ipmaUrl
];

const remainingScripts = [
  heroUrl,
  tabsUrl,
  privacyUrl,
  renderUrl,
  gsapUrl,
  scrollTriggerUrl,
  lenisUrl,
  landingUrl,
  searchUrl,
  globeUrl,
  skyFxUrl,
  interactionsUrl,
  alertsUrl,
  warningsUrl,
  accountUrl,
  miscUrl,
  mobileUrl,
  orbUrl,
  startUrl
];

function loadScriptsInOrder(urls) {
  return Promise.all(urls.map(url => new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = url;
    script.async = false;
    script.onload = () => resolve();
    script.onerror = () => {
      script.remove();
      reject(new Error(`Failed to load app script: ${url}`));
    };
    document.body.appendChild(script);
  })));
}

export async function loadLegacyApplication() {
  await loadScriptsInOrder(coreScripts);
  await loadScriptsInOrder(remainingScripts);
}
