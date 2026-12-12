import terminalExtrasUrl from './xmas-terminal.js?url';

const featureLoaders = {
  nowcast: async () => {
    const nowcast = await import('./nowcast.js');
    window.NC = nowcast.NC;
  },
  radar: async () => {
    await loadFeature('nowcast');
    const radar = await import('./radar.js');
    window.radarPane = radar.radarPane;
    window.radarInit = radar.radarInit;
    window.radarStop = radar.radarStop;
  },
  terminal: async () => {
    const terminal = await import('./terminal.js');
    window.SkyTerm = terminal.SkyTerm;
    window.termOpen = terminal.termOpen;
    window.termClose = terminal.termClose;
    Object.defineProperties(window, {
      termIsOpen: {
        configurable: true,
        get: () => terminal.isOpen(),
        set: value => terminal.setOpen(value)
      },
      termInst: {
        configurable: true,
        get: () => terminal.instance(),
        set: value => terminal.setInstance(value)
      }
    });
    await loadClassicScript(terminalExtrasUrl);
    const landingRoot = document.querySelector('#lnx');
    if (landingRoot && typeof window.lxInitTerminal === 'function') {
      const input = landingRoot.querySelector('#lxTermInput');
      if (input) input.readOnly = false;
      window.lxInitTerminal(landingRoot);
    }
  },
  skyscore: async () => {
    const skyscore = await import('./skyscore.js');
    window.skjOpen = skyscore.skjOpen;
    window.skjClose = skyscore.skjClose;
  },
  christmas: async () => {
    await import('../xmas.js');
  }
};

const loadedScripts = new Map();
const featurePromises = new Map();
const loadedFeatures = new Set();

function loadClassicScript(url) {
  if (!loadedScripts.has(url)) {
    const promise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = url;
      script.async = false;
      script.onload = resolve;
      script.onerror = () => {
        script.remove();
        reject(new Error(`Failed to load feature script: ${url}`));
      };
      document.head.appendChild(script);
    });
    loadedScripts.set(url, promise);
    promise.catch(() => loadedScripts.delete(url));
  }
  return loadedScripts.get(url);
}

export function loadFeature(name) {
  const loader = featureLoaders[name];
  if (!loader) {
    return Promise.reject(new Error(`Unknown Skylab feature: ${name}`));
  }
  if (!featurePromises.has(name)) {
    const promise = loader().then(() => {
      loadedFeatures.add(name);
    }).catch(error => {
      featurePromises.delete(name);
      throw error;
    });
    featurePromises.set(name, promise);
  }
  return featurePromises.get(name);
}

export function isFeatureLoaded(name) {
  return loadedFeatures.has(name);
}
