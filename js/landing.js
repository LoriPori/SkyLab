/* Skylab · landing.js — "Horizon" landing.
   A field almanac on warm paper: two photographs of the same field in two seasons, a live
   forecast that moves sideways under a pinned viewport, printed telemetry, the real CLI,
   and a winter-only Santa card. GSAP + ScrollTrigger + Lenis; every value comes from Open-Meteo.
   Globals kept for the rest of the app: landing(), lxLocate(), lxChristmas(). */

/* City pool shared with search.js, mobile.js and Surprise Location */
const CITIES = [['Tokyo', 'Japan', 35.68, 139.69], ['New York', 'United States', 40.71, -74.01], ['Sydney', 'Australia', -33.87, 151.21], ['Reykjavík', 'Iceland', 64.15, -21.94], ['Dubai', 'United Arab Emirates', 25.2, 55.27], ['Lisbon', 'Portugal', 38.72, -9.14]];
const EXTREMES = [['Oymyakon', 'Sakha, Russia', 63.46, 142.79], ['Cherrapunji', 'Meghalaya, India', 25.27, 91.72], ['Ushuaia', 'Tierra del Fuego, Argentina', -54.8, -68.3], ['Singapore', 'Singapore', 1.35, 103.82], ['Reykjavík', 'Iceland', 64.15, -21.94], ['Dubai', 'United Arab Emirates', 25.2, 55.27], ['Quito', 'Ecuador', -.18, -78.47], ['Cairo', 'Egypt', 30.04, 31.24], ['Vancouver', 'Canada', 49.28, -123.12], ['Nairobi', 'Kenya', -1.29, 36.82]];
function surprise() {
  const c = EXTREMES[Math.floor(Math.random() * EXTREMES.length)];
  show(c[2], c[3], c[0], c[1]);
}

/* ── Sources & field notes ───────────────────────────────────────────────── */
const SKL_SOURCES = [
  ['Open-Meteo', 'https://open-meteo.com/', ['Forecasts, marine data and climate history', 'Previsões, dados marítimos e histórico climático']],
  ['NOAA / NCEP GFS', 'https://www.ncei.noaa.gov/products/weather-climate-models/global-forecast', ['Global forecast model and atmospheric fields', 'Modelo global de previsão e campos atmosféricos']],
  ['NASA GIBS', 'https://earthdata.nasa.gov/gibs', ['Satellite imagery and precipitation products', 'Imagens de satélite e produtos de precipitação']],
  ['RainViewer', 'https://www.rainviewer.com/', ['Rain radar tiles and nowcasting', 'Camadas de radar de chuva e previsão imediata']],
  ['IPMA', 'https://www.ipma.pt/', ['Official Portuguese forecasts and warnings', 'Previsões e avisos oficiais de Portugal']],
  ['Copernicus C3S', 'https://climate.copernicus.eu/climate-reanalysis', ['ERA5 climate reanalysis', 'Reanálise climática ERA5']],
  ['Atmospore', 'https://atmospore.com/', ['Pollen information', 'Informação sobre pólen']],
  ['BigDataCloud', 'https://www.bigdatacloud.com/', ['Place names and reverse geocoding', 'Nomes de lugares e geocodificação inversa']]
];
const SKL_PHOTOS = [
  ['imgs/factos/formatos%20variados/lenticular-clouds.webp', 'Lenticular clouds', 'OPTICAL · LEE WAVE',
    ['Standing waves in stable air: the cloud holds still while 50 km/h of wind passes through it.', 'Ondas estacionárias em ar estável: a nuvem fica parada enquanto 50 km/h de vento a atravessam.']],
  ['imgs/factos/formatos%20variados/light-pillars.webp', 'Light pillars', 'OPTICAL · ICE CRYSTALS',
    ['Ice crystals near the ground mirror streetlights into vertical columns of light.', 'Cristais de gelo junto ao solo refletem a iluminação pública em colunas verticais de luz.']],
  ['imgs/factos/formatos%20variados/squall-line.webp', 'Squall line', 'DYNAMIC · GUST FRONT',
    ['A cold pool pushes out ahead of a storm, lifting a wall of cloud along a sharp gust front.', 'Uma bolsa de ar frio empurra à frente da trovoada e ergue uma parede de nuvens na frente de rajada.']],
  ['imgs/factos/formatos%20variados/crepuscular-rays.webp', 'Crepuscular rays', 'OPTICAL · SCATTERING',
    ['Sunlight through gaps in cloud, made visible by the dust and haze it crosses.', 'Luz do Sol por entre aberturas nas nuvens, visível graças ao pó e à bruma que atravessa.']]
];
/* time zones whose city name is not the last path segment */
const SKL_TZ = {
  'Atlantic/Azores': 'Ponta Delgada', 'Atlantic/Madeira': 'Funchal', 'Europe/Lisbon': 'Lisbon',
  'America/Argentina/Buenos_Aires': 'Buenos Aires', 'America/Indiana/Indianapolis': 'Indianapolis',
  'Asia/Calcutta': 'Kolkata', 'Asia/Katmandu': 'Kathmandu', 'Asia/Saigon': 'Ho Chi Minh City',
  'Europe/Kiev': 'Kyiv', 'America/Godthab': 'Nuuk', 'Pacific/Ponape': 'Palikir'
};

const SKL_ARROW = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h13M13 6l6 6-6 6"/></svg>';
const SKL_PIN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s6.5-5.9 6.5-11a6.5 6.5 0 0 0-13 0c0 5.1 6.5 11 6.5 11Z"/><circle cx="12" cy="10" r="2.4"/></svg>';
const SKL_TARGET = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="7"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/></svg>';
const SKL_DOWN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v15M6 13l6 6 6-6"/></svg>';
const SKL_DRAG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12h16M8 8l-4 4 4 4M16 8l4 4-4 4"/></svg>';

let skl = { root: null, place: null, wx: null, token: 0, mm: null, lenis: null, raf: null, intro: null, term: null, onScroll: null, onResize: null, tick: 0, sections: [], active: null };

/* ── Season & assets ─────────────────────────────────────────────────────── */
function sklSeason() {
  const q = new URLSearchParams(location.search);
  const raw = q.has('season') ? q.get('season') : q.has('xmas') ? q.get('xmas') : null;
  if (raw !== null) {
    if (raw === '' || /^(1|true|on|yes|winter|xmas)$/i.test(raw)) return 'winter';
    if (/^(0|false|off|no|summer|regular)$/i.test(raw)) return 'summer';
  }
  const d = new Date();
  return d.getMonth() === 11 || (d.getMonth() === 0 && d.getDate() === 1) ? 'winter' : 'summer';
}
function lxChristmas() { return sklSeason() === 'winter'; }
function sklAssets() {
  const winter = sklSeason() === 'winter';
  document.documentElement.classList.toggle('xmas', winter);
  if (!winter) return;
  if (!document.querySelector('[data-skl-xmas-css]')) {
    const link = document.createElement('link');
    link.rel = 'stylesheet'; link.href = 'xmas.css'; link.dataset.sklXmasCss = '';
    document.head.appendChild(link);
  }
  if (!window.SkyXmas && !document.querySelector('script[src$="xmas.js"]')) {
    /* deployed flat at the root (early.js loads it there); the nested local mirror keeps
       a copy under js/, so fall back to that path when the root script is missing. */
    const s = document.createElement('script');
    s.src = 'xmas.js'; s.dataset.sklXmasJs = ''; s.defer = true;
    s.onerror = () => {
      if (window.SkyXmas || document.querySelector('script[src$="js/xmas.js"]')) return;
      const t = document.createElement('script');
      t.src = 'js/xmas.js'; t.dataset.sklXmasJs = ''; document.body.appendChild(t);
    };
    document.body.appendChild(s);
  }
}

/* ── Weather glyphs (one stroke weight, drawn to the 24px grid) ──────────── */
function sklIcon(code, isDay) {
  const S = 'fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"';
  const cloud = `<path d="M7.6 17.6h8.9a3.2 3.2 0 0 0 .2-6.4 4.7 4.7 0 0 0-9-1.1 3.3 3.3 0 0 0-.1 7.5Z" ${S}/>`;
  let body;
  if (code === 0 || code === 1) {
    body = isDay
      ? `<circle cx="12" cy="12" r="4.1" ${S}/><path d="M12 2.6v2.1M12 19.3v2.1M2.6 12h2.1M19.3 12h2.1M5.4 5.4l1.5 1.5M17.1 17.1l1.5 1.5M18.6 5.4l-1.5 1.5M6.9 17.1l-1.5 1.5" ${S}/>`
      : `<path d="M20.2 14.6A8.2 8.2 0 0 1 9.4 3.8a8.4 8.4 0 1 0 10.8 10.8Z" ${S}/>`;
  } else if (code === 2) {
    body = `<circle cx="8.2" cy="7.8" r="2.7" ${S}/><path d="M8.2 2.6v1.2M3.4 7.8h1.2M4.8 4.4l.9.9" ${S}/><path d="M9.4 19.2h8.2a2.9 2.9 0 0 0 .2-5.8 4.2 4.2 0 0 0-8.1-1 3 3 0 0 0-.3 6.8Z" ${S}/>`;
  } else if (code === 3) {
    body = cloud;
  } else if (code === 45 || code === 48) {
    body = `<path d="M4 9h16M3 13h18M5 17h14" ${S}/>`;
  } else if (code >= 71 && code <= 77 || code === 85 || code === 86) {
    body = `<path d="M8 15.6h8.2a3 3 0 0 0 .2-6 4.4 4.4 0 0 0-8.4-1A3.1 3.1 0 0 0 8 15.6Z" ${S}/><path d="M9.2 18.4v2.4M8.1 19.6h2.2M13.2 18.4v2.4M12.1 19.6h2.2M17 18.4v2.4M15.9 19.6h2.2" ${S}/>`;
  } else if (code >= 95) {
    body = `<path d="M8 15.4h8.2a3 3 0 0 0 .2-6 4.4 4.4 0 0 0-8.4-1A3.1 3.1 0 0 0 8 15.4Z" ${S}/><path d="m12.8 16.8-1.9 3.2h2.4l-1.3 2.6" ${S}/>`;
  } else if (code >= 51) {
    body = `<path d="M8 15.4h8.2a3 3 0 0 0 .2-6 4.4 4.4 0 0 0-8.4-1A3.1 3.1 0 0 0 8 15.4Z" ${S}/><path d="M9.4 18.2 8.6 21M13 18.2 12.2 21M16.6 18.2 15.8 21" ${S}/>`;
  } else {
    body = `<path d="M8 15.4h8.2a3 3 0 0 0 .2-6 4.4 4.4 0 0 0-8.4-1A3.1 3.1 0 0 0 8 15.4Z" ${S}/>`;
  }
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
}
function sklDir(d) {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const pt = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
  const i = Math.round((((+d % 360) + 360) % 360) / 45) % 8;
  return LANG === 'pt' ? pt[i] : dirs[i];
}

/* ── Markup ──────────────────────────────────────────────────────────────── */
function sklTzName() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch (e) { return 'UTC'; }
}
function sklHourPlaceholders() {
  const out = [];
  const now = new Date();
  for (let i = 0; i < 12; i++) {
    const d = new Date(now.getTime() + i * 3600e3);
    out.push(`<div class="skl-hour"><span>${i === 0 ? T2('Now', 'Agora') : d.toLocaleTimeString(LOC(), { hour: '2-digit', minute: '2-digit' })}</span><i data-hour-icon="${i}">${sklIcon(-1, true)}</i><b data-hour-temp="${i}">—</b><em data-hour-rain="${i}" data-p="0">—</em></div>`);
  }
  return out.join('');
}
function sklDayPlaceholders() {
  const out = [];
  for (let i = 0; i < 3; i++) {
    const d = new Date(); d.setDate(d.getDate() + i);
    out.push(`<div class="skl-day"><span class="skl-day-name"><i data-day-icon="${i}">${sklIcon(-1, true)}</i><span><b>${i === 0 ? T2('Today', 'Hoje') : d.toLocaleDateString(LOC(), { weekday: 'long' })}</b><small data-day-date="${i}">${d.toLocaleDateString(LOC(), { day: 'numeric', month: 'short' })}</small></span></span><span class="skl-day-range"><b data-day-max="${i}">—</b><i>/</i><span data-day-min="${i}">—</span></span></div>`);
  }
  return out.join('');
}
function sklTelemetryRows() {
  const rows = [
    ['temp', T2('Air temperature', 'Temperatura do ar'), T2('2 m above ground', '2 m acima do solo'), deg()],
    ['feels', T2('Feels like', 'Sensação térmica'), T2('apparent temperature', 'temperatura aparente'), deg()],
    ['dew', T2('Dew point', 'Ponto de orvalho'), T2('condensation point', 'ponto de condensação'), deg()],
    ['hum', T2('Relative humidity', 'Humidade relativa'), T2('water vapour in the air', 'vapor de água no ar'), '%'],
    ['press', T2('Sea-level pressure', 'Pressão ao nível do mar'), T2('3 h tendency', 'tendência de 3 h'), ''],
    ['wind', T2('Wind', 'Vento'), T2('10 m · direction', '10 m · direção'), ''],
    ['gust', T2('Gusts', 'Rajadas'), T2('peak, 10 m', 'pico, 10 m'), ''],
    ['cloud', T2('Cloud cover', 'Cobertura de nuvens'), T2('fraction of sky', 'fração do céu'), '%'],
    ['rain', T2('Precipitation', 'Precipitação'), T2('last hour', 'última hora'), ''],
    ['uv', T2('UV index', 'Índice UV'), T2('current', 'atual'), '']
  ];
  return rows.map(([id, label, note, unit]) => `<div class="skl-trow"><span class="skl-tlabel">${label}</span><span class="skl-tvalue"><b id="sklT_${id}">—</b><i id="sklU_${id}">${unit}</i></span><span class="skl-tnote" id="sklN_${id}">${note}</span></div>`).join('');
}
function sklSantaArt() {
  return `<svg viewBox="0 0 420 290" role="img" aria-label="${T2('A dotted route from the North Pole to a rooftop', 'Uma rota pontilhada do Polo Norte até um telhado')}">
    <g class="skl-santa-star">
      <circle cx="44" cy="70" r="1.5"/><circle cx="96" cy="38" r="1.1"/><circle cx="150" cy="86" r="1.6"/>
      <circle cx="212" cy="34" r="1.2"/><circle cx="286" cy="72" r="1.4"/><circle cx="340" cy="40" r="1.1"/>
      <circle cx="382" cy="96" r="1.5"/><circle cx="64" cy="150" r="1.1"/><circle cx="256" cy="120" r="1.2"/>
    </g>
    <path class="skl-santa-route" d="M18 246C120 60 300 30 402 148"/>
    <text class="skl-santa-label" x="14" y="268">NORTH POLE · 90°N</text>
    <text class="skl-santa-label" x="300" y="176" id="sklSantaRoof">YOUR ROOF</text>
    <g id="sklSleigh" transform="translate(232 62)">
      <g opacity=".5">
        <circle cx="-34" cy="7" r="1.4" class="skl-santa-sleigh"/>
        <circle cx="-46" cy="10" r="1.1" class="skl-santa-sleigh"/>
        <circle cx="-56" cy="14" r=".9" class="skl-santa-sleigh"/>
      </g>
      <path class="skl-santa-sleigh" d="M3.6 11.6V4.4l3.4 1.7 2.4 3.4h8.2l2.8 2.1z"/>
      <path d="M1 13.6h18.2c2.5 0 3.5-1.6 3-3.6" fill="none" stroke="#fdf6ea" stroke-width="1.4" stroke-linecap="round"/>
      <circle cx="22.4" cy="13.6" r="1.4" class="skl-santa-sleigh"/>
    </g>
  </svg>`;
}

function sklMarkup() {
  const winter = sklSeason() === 'winter';
  const img = winter ? 'winter-landing-image.png' : 'landing-image.jpg';
  const webp = winter ? 'hero-winter.webp' : 'hero-summer.webp';
  const alt = winter
    ? T2('A snow-covered field under a low, grey winter sky', 'Um campo coberto de neve sob um céu de inverno baixo e cinzento')
    : T2('A green field at sunset under a deep blue sky', 'Um campo verde ao pôr do sol sob um céu azul profundo');
  const now = new Date();
  const dateLine = now.toLocaleDateString(LOC(), { weekday: 'long', day: 'numeric', month: 'long' });
  const timeLine = now.toLocaleTimeString(LOC(), { hour: '2-digit', minute: '2-digit' });

  return `<div class="skl" id="lnx">
  <section class="skl-hero" id="sklHero" data-tone="dark" data-rail="0">
    <div class="skl-hero-media" id="sklHeroMedia">
      <picture>
        <source type="image/webp" srcset="imgs/landing/${webp}">
        <img class="skl-hero-img" src="imgs/landing/${img}" alt="${escH(alt)}" width="1096" height="616" fetchpriority="high" decoding="async">
      </picture>
    </div>
    <div class="skl-hero-scrim"></div>
    <div class="skl-hero-body">
      <div>
        <h1 id="sklTitle"><span class="skl-h1-line"><span>${T2('The sky,', 'O céu,')}</span></span><span class="skl-h1-line"><span>${T2('explained', 'explicado')}<span class="skl-dot">.</span></span></span></h1>
        <p class="skl-hero-lead">${T2('Live weather for anywhere on Earth, with the physics behind what you are looking at.', 'Tempo em direto em qualquer ponto da Terra, com a física por trás daquilo que estás a ver.')}</p>
        <div class="skl-hero-actions">
          <button class="skl-btn skl-btn--solid" type="button" data-skl-locate>${SKL_PIN}<span>${T2('Use my location', 'Usar a minha localização')}</span></button>
          <button class="skl-btn skl-btn--ghost" type="button" data-skl-search><span>${T2('Search a city', 'Pesquisar uma cidade')}</span>${SKL_ARROW}</button>
        </div>
      </div>
      <div class="skl-hero-side">
        <span class="skl-hero-season"><i></i>${winter ? T2('Winter skies', 'Céus de inverno') : T2('Summer skies', 'Céus de verão')}</span>
        <div class="skl-hero-meta"><b>${escH(dateLine)}</b><span>${escH(timeLine)} · ${escH(sklTzName())}</span></div>
      </div>
    </div>
    <div class="skl-cue" aria-hidden="true"><span class="skl-cue-line"></span>${T2('Scroll', 'Desce')}</div>
  </section>

  <section class="skl-sec skl-purpose" id="sklPurpose" data-tone="light" data-rail="1">
    <div class="skl-in skl-purpose-grid">
      <div>
        <h2 id="sklPurposeTitle">${T2('A forecast tells you what.', 'A previsão diz-te o que acontece.')} <em>${T2('We show you why.', 'Nós mostramos porquê.')}</em></h2>
        <div class="skl-purpose-copy">
          <p>${T2('Skylab reads the same open models that national weather services use — sea-level pressure, fronts, wind at ten metres — and explains what they mean for the sky above you.', 'O Skylab lê os mesmos modelos abertos que os serviços meteorológicos nacionais usam — pressão ao nível do mar, frentes, vento a dez metros — e explica o que significam para o céu por cima de ti.')}</p>
          <p>${T2('No account, no tracking, no invented numbers. Live data, plain language, and the physics that connects them.', 'Sem conta, sem rastreio, sem números inventados. Dados em direto, linguagem simples e a física que os liga.')}</p>
          <a class="skl-link" href="#sklForecast" data-skl-go="sklForecast">${T2('Start with a place', 'Começa por um lugar')}${SKL_ARROW}</a>
        </div>
      </div>
      <figure class="skl-figure" id="sklFigure">
        <div class="skl-figure-frame"><img src="imgs/landing/desert.webp" alt="${T2('The Milky Way rising over a saguaro cactus in the desert', 'A Via Láctea a nascer sobre um cato saguaro no deserto')}" loading="lazy" decoding="async" width="1080" height="603"></div>
        <figcaption><span>${T2('FIELD NOTE · DARK-SKY OBSERVATION', 'NOTA DE CAMPO · OBSERVAÇÃO DO CÉU ESCURO')}</span><b>${T2('The atmosphere is only the beginning.', 'A atmosfera é só o começo.')}</b><span>${T2('A clear night lets us look far beyond the weather.', 'Uma noite limpa deixa-nos olhar para lá do tempo.')}</span></figcaption>
      </figure>
    </div>
    <div class="skl-in">
      <dl class="skl-caps" id="sklCaps">
        <div class="skl-cap"><dt class="skl-cap-name">${T2('Live forecast', 'Previsão em direto')}</dt><dd class="skl-cap-desc">${T2('Current conditions and the next twelve hours for any city, refreshed from the model every few minutes.', 'Condições atuais e as próximas doze horas para qualquer cidade, atualizadas a partir do modelo.')}</dd></div>
        <div class="skl-cap"><dt class="skl-cap-name">${T2('Sky Explained', 'Céu explicado')}</dt><dd class="skl-cap-desc">${T2('Why the pressure is falling, where the air arriving over you began, and what a front will do next.', 'Porque está a pressão a descer, de onde vem o ar que chega até ti e o que fará a próxima frente.')}</dd></div>
        <div class="skl-cap"><dt class="skl-cap-name">${T2('Radar & nowcast', 'Radar e previsão imediata')}</dt><dd class="skl-cap-desc">${T2('Rain as it moves now, with a sixty-minute estimate built from optical flow.', 'A chuva em movimento, com uma estimativa de sessenta minutos por fluxo ótico.')}</dd></div>
        <div class="skl-cap"><dt class="skl-cap-name">${T2('Terminal', 'Terminal')}</dt><dd class="skl-cap-desc">${T2('The whole dataset as a command line, for people who like to ask precisely.', 'Todo o conjunto de dados em linha de comandos, para quem gosta de perguntar com precisão.')}</dd></div>
      </dl>
    </div>
  </section>

  <section class="skl-sec skl-fc" id="sklForecast" data-tone="light" data-rail="2">
    <div class="skl-in skl-fc-head">
      <h2>${T2('Where you are,', 'Onde estás,')}<br>${T2('right now.', 'agora.')}</h2>
      <div class="skl-fc-status">
        <p>${T2('Your time zone gives us a nearby city; with your permission, the exact coordinates. Nothing is requested until you allow it.', 'O teu fuso horário dá-nos uma cidade próxima; com a tua permissão, as coordenadas exatas. Nada é pedido até autorizares.')}</p>
        <div class="skl-loc-row">
          <span class="skl-loc-chip" id="sklLocChip">${SKL_PIN}<span id="sklLocText">${T2('Reading your time zone…', 'A ler o teu fuso horário…')}</span></span>
          <button class="skl-mini" type="button" data-skl-precise>${SKL_TARGET}<span>${T2('Use precise location', 'Usar localização exata')}</span></button>
          <button class="skl-mini" type="button" id="sklRetry" data-skl-retry hidden>${T2('Try again', 'Tentar de novo')}</button>
        </div>
      </div>
    </div>
    <div class="skl-pin" id="sklPin">
      <div class="skl-track" id="sklTrack">
        <article class="skl-plate skl-plate--now">
          <div class="skl-plate-top"><span class="skl-plate-kicker">${T2('Right now', 'Agora')}</span><span class="skl-live" id="sklLive" data-state="loading"><i></i><span>${T2('Reading…', 'A ler…')}</span></span></div>
          <div class="skl-place-name"><b id="sklPlace">—</b><span id="sklSub"></span></div>
          <div class="skl-now-main">
            <span class="skl-temp" id="sklTemp">—<sup>°</sup></span>
            <span class="skl-now-cond"><b id="sklCond">${T2('Connecting to the model', 'A ligar ao modelo')}</b><span id="sklFeels">—</span></span>
          </div>
          <dl class="skl-now-meta">
            <div><dt>${T2('Wind', 'Vento')}</dt><dd id="sklWind">—</dd></div>
            <div><dt>${T2('Humidity', 'Humidade')}</dt><dd id="sklHum">—</dd></div>
            <div><dt>${T2('Pressure', 'Pressão')}</dt><dd id="sklPress">—</dd></div>
          </dl>
          <dl class="skl-now-sun">
            <div><dt>${T2('Sunrise', 'Nascer do Sol')}</dt><dd id="sklSunrise">—</dd></div>
            <div><dt>${T2('Sunset', 'Pôr do Sol')}</dt><dd id="sklSunset">—</dd></div>
          </dl>
          <p class="skl-plate-note" id="sklNowNote">${T2('Live reading from Open-Meteo, printed as it arrives.', 'Leitura em direto do Open-Meteo, impressa à chegada.')}</p>
        </article>
        <article class="skl-plate skl-plate--hours">
          <div class="skl-plate-top"><span class="skl-plate-kicker">${T2('Next 12 hours', 'Próximas 12 horas')}</span><span class="skl-plate-aside" id="sklHoursNote">${T2('local time', 'hora local')}</span></div>
          <div class="skl-hours" id="sklHours">${sklHourPlaceholders()}</div>
          <p class="skl-plate-note" id="sklHoursFoot">${T2('Temperature · chance of rain, from the hourly model.', 'Temperatura · probabilidade de chuva, do modelo horário.')}</p>
        </article>
        <article class="skl-plate skl-plate--days">
          <div class="skl-plate-top"><span class="skl-plate-kicker">${T2('Next 3 days', 'Próximos 3 dias')}</span><span class="skl-plate-aside">${T2('high / low', 'máx. / mín.')}</span></div>
          <div class="skl-days" id="sklDays">${sklDayPlaceholders()}</div>
          <p class="skl-plate-note" id="sklDaysFoot">${T2('Daily maxima and minima at this station.', 'Máximas e mínimas diárias nesta estação.')}</p>
        </article>
      </div>
      <div class="skl-fc-progress" id="sklProgress">
        <div class="skl-fc-progress-rail"><i id="sklProg"></i></div>
        <span class="on" data-plate="0">${T2('Now', 'Agora')}</span>
        <span data-plate="1">${T2('12 hours', '12 horas')}</span>
        <span data-plate="2">${T2('3 days', '3 dias')}</span>
      </div>
    </div>
  </section>

  <section class="skl-sec skl-tel" id="sklTelemetry" data-tone="light" data-rail="3">
    <div class="skl-in skl-tel-head">
      <h2>${T2('Numbers, without the dials.', 'Números, sem mostradores.')}</h2>
      <p>${T2('The same reading, printed plainly. Every value comes straight from the model; two are derived and marked as such.', 'A mesma leitura, impressa com clareza. Todos os valores vêm do modelo; dois são derivados e estão assinalados.')}</p>
    </div>
    <div class="skl-in">
      <div class="skl-tgrid" id="sklTGrid">${sklTelemetryRows()}</div>
      <div class="skl-tfoot"><span id="sklStation">${T2('Station — · reading —', 'Estação — · leitura —')}</span><span>Open-Meteo · best-match model · ${T2('not a safety alert', 'não é um aviso de segurança')}</span></div>
    </div>
  </section>

  <section class="skl-sec skl-term skl-night" id="sklTerminal" data-tone="dark" data-rail="4">
    <div class="skl-in skl-term-head">
      <h2>${T2('The sky has a command line.', 'O céu tem uma linha de comandos.')}</h2>
      <div class="skl-term-copy">
        <p>${T2('The engine the app itself uses, in a prompt. Ask for a place, inspect a sounding, calculate a dew point. It answers with live data, not examples.', 'O motor que a própria app usa, num prompt. Pede um lugar, inspeciona um sounding, calcula um ponto de orvalho. Responde com dados reais, não com exemplos.')}</p>
        <div class="skl-term-actions">
          <button class="skl-btn skl-btn--ghost" type="button" data-skl-fullterm><span>${T2('Open the full terminal', 'Abrir o terminal completo')}</span>${SKL_ARROW}</button>
          <span class="skl-term-note">${T2('Full lab · sign-in required', 'Laboratório completo · requer sessão')}</span>
        </div>
      </div>
    </div>
    <div class="skl-in">
      <div class="skl-win" id="sklWin">
        <div class="skl-win-top"><span class="skl-win-dots" aria-hidden="true"><i></i><i></i><i></i></span><b>SKYLAB — TERMINAL</b><small id="sklTermState">CONNECTING</small></div>
        <div class="skl-term-shell">
          <div class="term-body cli skl-term-body" id="sklTermBody" data-lenis-prevent>
            <div class="cli-out" id="sklTermOut" aria-live="polite" translate="no"><div class="cli-ln c-dim">${T2('Skylab Terminal · type help for the command list.', 'Terminal Skylab · escreve help para ver os comandos.')}</div></div>
            <div class="cli-prompt">
              <label class="cli-ps1" id="sklTermPs1" for="sklTermIn">skylab@void:~$</label>
              <div class="cli-inw"><div class="cli-hl" aria-hidden="true"><span></span></div><input id="sklTermIn" class="skl-term-input" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="${T2('Type a Skylab Terminal command', 'Escreve um comando do Terminal Skylab')}"></div>
            </div>
          </div>
        </div>
        <div class="skl-term-quick" translate="no" role="group" aria-label="${T2('Example commands', 'Exemplos de comandos')}"><span>${T2('TRY', 'EXPERIMENTA')}</span><button type="button" data-skl-cmd="now">now</button><button type="button" data-skl-cmd="daily">daily</button><button type="button" data-skl-cmd="calc dew_point">calc dew_point</button><button type="button" data-skl-cmd="help">help</button></div>
        <div class="skl-term-foot"><span>${T2('↑ ↓ history · Tab completes · clear to reset', '↑ ↓ histórico · Tab completa · clear para limpar')}</span><span id="sklTermFoot">LIVE · OPEN-METEO</span></div>
      </div>
    </div>
  </section>

  <section class="skl-sec skl-phen skl-night" id="sklPhenomena" data-tone="dark" data-rail="5">
    <div class="skl-in skl-phen-head">
      <h2>${T2('Some skies are worth a second look.', 'Há céus que merecem um segundo olhar.')}</h2>
      <p>${T2('Four phenomena you can catch from the ground, each explained in a sentence.', 'Quatro fenómenos que podes apanhar do chão, cada um explicado numa frase.')}</p>
    </div>
    <div class="skl-in skl-strip" id="sklStrip">
      ${SKL_PHOTOS.map(p => `<figure class="skl-shot"><div class="skl-shot-img"><img src="${p[0]}" alt="${escH(p[1])}" loading="lazy" decoding="async"></div><figcaption><span class="skl-shot-n">${escH(p[2])}</span><b>${escH(p[1])}</b><span>${T2(p[3][0], p[3][1])}</span></figcaption></figure>`).join('')}
    </div>
  </section>

  <section class="skl-sec skl-src" id="sklSources" data-tone="light" data-rail="6">
    <div class="skl-in skl-src-head">
      <h2>${T2('Built on other people’s science.', 'Construído com a ciência dos outros.')}</h2>
      <p>${T2('Skylab exists because these organisations publish their measurements and models openly. Thank you.', 'O Skylab existe porque estas organizações publicam abertamente as suas medições e modelos. Obrigado.')}</p>
    </div>
    <div class="skl-in">
      <div class="skl-src-list" id="sklSrcList">
        ${SKL_SOURCES.map(s => `<a class="skl-src-row" href="${s[1]}" target="_blank" rel="noopener noreferrer"><span><b>${escH(s[0])}</b><small>${T2(s[2][0], s[2][1])}</small></span>${SKL_ARROW}</a>`).join('')}
      </div>
      <div class="skl-outro">
        <h2>${T2('Find the forecast where you are.', 'Encontra a previsão onde estás.')}</h2>
        <div class="skl-outro-actions">
          <button class="skl-btn skl-btn--ink" type="button" data-skl-locate>${SKL_PIN}<span>${T2('Use my location', 'Usar a minha localização')}</span></button>
          <button class="skl-btn skl-btn--line" type="button" data-skl-search><span>${T2('Search a city', 'Pesquisar uma cidade')}</span>${SKL_ARROW}</button>
        </div>
      </div>
    </div>
  </section>

  ${winter ? `<aside class="skl-santa" id="sklSanta" data-tone="dark">
    <div class="skl-santa-in">
      <div>
        <h2>${T2('A little wonder for the winter sky.', 'Um pouco de magia para o céu de inverno.')}</h2>
        <p>${T2('The route is a simulation, the wish is not. Warm rooms, clear nights, and a Christmas that finds you well.', 'A rota é uma simulação, o desejo não. Salas quentes, noites limpas e um Natal que te encontre bem.')}</p>
        <div class="skl-santa-actions">
          <button class="skl-santa-btn" type="button" data-skl-santa><span>${T2('Open Santa’s route', 'Abrir a rota do Pai Natal')}</span>${SKL_ARROW}</button>
          <span class="skl-santa-meta">${T2('SIMULATED · 24–25 DEC', 'SIMULAÇÃO · 24–25 DEZ')}</span>
        </div>
      </div>
      <div class="skl-santa-art">${sklSantaArt()}</div>
    </div>
  </aside>` : ''}

  <div class="skl-colophon">
    <div class="skl-colophon-in">
      <span>SKYLAB — WEATHER &amp; SCIENCE</span>
      <nav aria-label="${T2('Footer', 'Rodapé')}">
        <a href="https://github.com/LoriPori/SkyLab" target="_blank" rel="noopener noreferrer">GitHub</a>
        <a href="mailto:skylab.support@gmail.com">${T2('Contact', 'Contacto')}</a>
        <button type="button" data-priv>${T2('Privacy', 'Privacidade')}</button>
      </nav>
      <span>${T2('Explore · Understand · Look up', 'Explora · Compreende · Olha para o céu')}</span>
    </div>
  </div>
</div>`;
}

/* ── Entry point ─────────────────────────────────────────────────────────── */
function landing() {
  sklTeardown();
  lastKey = ''; data = null; place = null;
  clearInterval(tickT);
  ipmaUpdate(null);
  sklAssets();
  if (typeof landTheme === 'function') landTheme(16, new Date().getHours() < 6 || new Date().getHours() >= 20 ? 'night' : 'clear');
  document.title = tr('Skylab — Weather & Science');
  main.className = 'lnd';
  main.innerHTML = sklMarkup();
  skl.root = $('#lnx');
  document.body.classList.add('skl');
  window.SkyLanding = skl;
  const ft = document.querySelector('footer'); if (ft) ft.hidden = true;
  sklRail();
  /* leaving the landing (a city opens the forecast view) must release the scroll, the pin
     and every trigger, or the next view inherits a hijacked page. */
  skl.route = new MutationObserver(() => { if (!main.classList.contains('lnd')) sklTeardown(); });
  skl.route.observe(main, { attributes: true, attributeFilter: ['class'] });
  sklWire();
  sklIntro();
  sklMotion();
  sklBoot();
}

function sklTeardown() {
  skl.token++;
  if (skl.route) { skl.route.disconnect(); skl.route = null; }
  try { if (skl.intro) { skl.intro.kill(); skl.intro = null; } } catch (e) {}
  try { if (skl.mm) { skl.mm.revert(); skl.mm = null; } } catch (e) {}
  try { if (window.gsap && skl.raf) gsap.ticker.remove(skl.raf); } catch (e) {}
  skl.raf = null;
  try { if (skl.lenis) { skl.lenis.destroy(); skl.lenis = null; } } catch (e) {}
  if (skl.lockObs) { skl.lockObs.disconnect(); skl.lockObs = null; }
  if (skl.onScroll) { removeEventListener('scroll', skl.onScroll); skl.onScroll = null; }
  if (skl.onResize) { removeEventListener('resize', skl.onResize); skl.onResize = null; }
  if (skl.tick) { cancelAnimationFrame(skl.tick); skl.tick = 0; }
  document.body.classList.remove('skl');
  delete document.body.dataset.tone;
  document.documentElement.classList.remove('lenis', 'lenis-smooth', 'lenis-stopped', 'skl-motion');
  const rail = $('.skl-rail'); if (rail) rail.remove();
  const hd = $('#hd'); if (hd) hd.classList.remove('past');
  const ft = document.querySelector('footer'); if (ft) ft.hidden = false;
  skl.root = null; skl.place = null; skl.wx = null; skl.term = null; skl.sections = []; skl.active = null;
}

/* ── Interaction wiring ──────────────────────────────────────────────────── */
function sklWire() {
  const root = skl.root; if (!root) return;
  root.addEventListener('click', sklClick);
  sklTerminal();
  sklSyncScroll();
  skl.onResize = () => { sklMeasure(); sklSyncScroll(); };
  addEventListener('resize', skl.onResize, { passive: true });
}
function sklClick(e) {
  const b = e.target.closest('button,a'); if (!b) return;
  if (b.matches('[data-skl-locate]')) { e.preventDefault(); lxLocate(b); }
  else if (b.matches('[data-skl-search]')) { e.preventDefault(); sklFocusSearch(); }
  else if (b.matches('[data-skl-go]')) {
    e.preventDefault();
    const id = b.dataset.sklGo, el = document.getElementById(id);
    if (el) sklScrollTo(el);
  }
  else if (b.matches('[data-skl-precise]')) { e.preventDefault(); sklPrecise(b); }
  else if (b.matches('[data-skl-retry]')) { e.preventDefault(); sklBoot(); }
  else if (b.matches('[data-skl-cmd]')) { e.preventDefault(); sklRun(b.dataset.sklCmd); }
  else if (b.matches('[data-skl-fullterm]')) { e.preventDefault(); sklFullTerm(); }
  else if (b.matches('[data-skl-santa]')) { e.preventDefault(); sklSanta(); }
}
function sklScrollTo(el) {
  const hd = document.getElementById('hd');
  const clear = (hd ? hd.offsetHeight : 0) + 14;   // never land a heading under the fixed header
  const y = Math.max(0, el.getBoundingClientRect().top + scrollY - clear);
  if (skl.lenis) skl.lenis.scrollTo(y, { duration: 1.2 });
  else scrollTo({ top: y, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
}
function sklFocusSearch() {
  if (!q) return;
  const go = () => {
    q.focus({ preventScroll: true });
    const box = q.closest('.search');
    if (box) { box.classList.remove('lx-flash'); void box.offsetWidth; box.classList.add('lx-flash'); }
  };
  if (scrollY > 8) { sklScrollTo(document.body); setTimeout(go, 420); } else go();
}
function sklFullTerm() {
  if (typeof termOpen === 'function') termOpen();
  else { const b = $('#termBtn'); if (b) b.click(); }
}
function sklSanta() {
  const go = () => { if (window.SkyXmas && typeof SkyXmas.open === 'function') SkyXmas.open(); };
  if (window.SkyXmas) return go();
  sklAssets();
  let n = 0;
  const wait = setInterval(() => { if (window.SkyXmas || ++n > 20) { clearInterval(wait); go(); } }, 150);
}
function sklRun(cmd) {
  if (!cmd) return;
  if (!skl.term) { const i = $('#sklTermIn'); if (i) i.value = cmd; return; }
  skl.term.exec(cmd);
  const body = $('#sklTermBody'); if (body) body.scrollTop = body.scrollHeight;
}
/* Header / hero Locate Me → open the full forecast for the visitor's position */
function lxLocate(btn) {
  if (!navigator.geolocation) {
    toast(T2('This browser can’t share your location. Search for a city instead.', 'Este navegador não consegue partilhar a tua localização. Pesquisa antes uma cidade.'));
    sklFocusSearch(); return;
  }
  const old = btn ? btn.innerHTML : null;
  if (btn) { btn.disabled = true; btn.classList.add('busy'); btn.innerHTML = `<span>${T2('Finding you…', 'A localizar-te…')}</span>`; }
  const reset = () => { if (btn) { btn.disabled = false; btn.classList.remove('busy'); if (old !== null) btn.innerHTML = old; } };
  try {
    navigator.geolocation.getCurrentPosition(p => {
      reset();
      show(+p.coords.latitude.toFixed(3), +p.coords.longitude.toFixed(3));
    }, err => {
      reset();
      toast(err.code === 1
        ? T2('Location access is blocked. Search for a city instead.', 'O acesso à localização está bloqueado. Pesquisa uma cidade.')
        : T2('Couldn’t get your location. Try again or search for a city.', 'Não foi possível obter a localização. Tenta outra vez ou pesquisa uma cidade.'));
    }, { enableHighAccuracy: false, timeout: 12000, maximumAge: 600000 });
  } catch (e) { reset(); if (typeof locate === 'function') locate(); }
}
/* Refine the panel in place, without leaving the landing page */
function sklPrecise(btn) {
  if (!navigator.geolocation) { toast(T2('This browser can’t share your location.', 'Este navegador não consegue partilhar a tua localização.')); return; }
  if (btn.disabled) return;
  const old = btn.innerHTML;
  btn.disabled = true; btn.innerHTML = `<span>${T2('Locating…', 'A localizar…')}</span>`;
  navigator.geolocation.getCurrentPosition(async p => {
    btn.disabled = false; btn.innerHTML = old;
    const lat = +p.coords.latitude.toFixed(3), lon = +p.coords.longitude.toFixed(3);
    try {
      const rev = await reverse(lat, lon);
      skl.place = { lat, lon, name: rev.name, sub: rev.sub, mode: 'gps' };
      sklPaintPlace();
      const wx = await sklFetch(lat, lon);
      sklPaintWx(wx);
      if (window.ScrollTrigger) ScrollTrigger.refresh();
    } catch (e) { sklPaintError(); }
  }, err => {
    btn.disabled = false; btn.innerHTML = old;
    toast(err.code === 1
      ? T2('Location access is blocked. Search for a city instead.', 'O acesso à localização está bloqueado. Pesquisa uma cidade.')
      : T2('Couldn’t get your location.', 'Não foi possível obter a localização.'));
  }, { enableHighAccuracy: false, timeout: 12000, maximumAge: 300000 });
}

/* ── Location resolution ─────────────────────────────────────────────────── */
function sklTzCity(tz) {
  if (!tz || !tz.includes('/')) return null;
  if (SKL_TZ[tz]) return SKL_TZ[tz];
  if (/^(Etc|GMT|UTC|SystemV)\//i.test(tz) || /^[+-]?\d/.test(tz.split('/').pop())) return null;
  return tz.split('/').pop().replace(/_/g, ' ');
}
async function sklResolve() {
  const tz = sklTzName();
  try {
    if (navigator.permissions && navigator.geolocation) {
      const st = await navigator.permissions.query({ name: 'geolocation' });
      if (st.state === 'granted') {
        const p = await new Promise((res, rej) => navigator.geolocation.getCurrentPosition(res, rej, { timeout: 7000, maximumAge: 600000, enableHighAccuracy: false }));
        const lat = +p.coords.latitude.toFixed(3), lon = +p.coords.longitude.toFixed(3);
        const rev = await reverse(lat, lon);
        return { lat, lon, name: rev.name, sub: rev.sub, mode: 'gps', tz };
      }
    }
  } catch (e) { /* permission API unavailable or denied: fall through to the time zone */ }
  const city = sklTzCity(tz);
  if (city) {
    try {
      const r = await geo(city, 1);
      if (r && r[0]) return { lat: +r[0].lat.toFixed(3), lon: +r[0].lon.toFixed(3), name: r[0].name, sub: r[0].sub, mode: 'tz', tz };
    } catch (e) {}
  }
  return { lat: 38.7223, lon: -9.1393, name: tr('Lisbon'), sub: 'Portugal', mode: 'sample', tz };
}

/* ── Data ────────────────────────────────────────────────────────────────── */
async function sklFetch(lat, lon) {
  const cur = 'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m,dew_point_2m,uv_index,visibility';
  const hourly = 'temperature_2m,weather_code,precipitation_probability,pressure_msl,cloud_cover,is_day,uv_index';
  const daily = 'weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,precipitation_probability_max,uv_index_max';
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=${cur}&hourly=${hourly}&daily=${daily}&timezone=auto&forecast_days=4`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const r = await fetch(url, { signal: ctrl.signal });
    if (!r.ok) throw new Error('Open-Meteo ' + r.status);
    return await r.json();
  } finally { clearTimeout(timer); }
}
async function sklBoot() {
  const token = ++skl.token;
  const retry = $('#sklRetry'); if (retry) retry.hidden = true;
  const live = $('#sklLive');
  if (live) { live.dataset.state = 'loading'; const s = $('span', live); if (s) s.textContent = T2('Reading…', 'A ler…'); }
  if (!navigator.onLine) { sklPaintError(T2('You are offline.', 'Estás sem ligação.')); return; }
  try {
    const loc = await sklResolve();
    if (token !== skl.token || !skl.root) return;
    skl.place = loc;
    sklPaintPlace();
    const wx = await sklFetch(loc.lat, loc.lon);
    if (token !== skl.token || !skl.root) return;
    skl.wx = wx;
    sklPaintWx(wx);
    sklSeedTerminal();
  } catch (e) {
    if (token !== skl.token || !skl.root) return;
    sklPaintError();
  }
}

/* ── Painting ────────────────────────────────────────────────────────────── */
function sklSet(id, value, unit) {
  const el = document.getElementById(id); if (!el) return;
  el.textContent = value == null || value === '' ? '—' : String(value);
  if (unit !== undefined) { const u = document.getElementById(id.replace('sklT_', 'sklU_')); if (u) u.textContent = unit; }
}
function sklPaintPlace() {
  const p = skl.place; if (!p || !skl.root) return;
  const name = document.getElementById('sklPlace'), sub = document.getElementById('sklSub'), loc = document.getElementById('sklLocText');
  if (name) name.textContent = tr(p.name || '—');
  if (sub) sub.textContent = p.sub || '';
  if (loc) {
    loc.textContent = p.mode === 'gps'
      ? `${T2('GPS', 'GPS')} · ${p.lat.toFixed(2)}, ${p.lon.toFixed(2)}`
      : p.mode === 'tz'
        ? `${T2('Time zone', 'Fuso horário')} · ${p.tz}`
        : `${T2('Sample station', 'Estação de exemplo')} · ${tr('Lisbon')}`;
  }
}
function sklPaintError(msg) {
  const live = document.getElementById('sklLive');
  if (live) { live.dataset.state = 'error'; const s = $('span', live); if (s) s.textContent = T2('Unavailable', 'Indisponível'); }
  const note = document.getElementById('sklNowNote');
  if (note) {
    note.dataset.state = 'error';
    note.textContent = msg || T2('Live data could not be loaded. Check your connection and try again.', 'Não foi possível carregar os dados em direto. Verifica a ligação e tenta outra vez.');
  }
  const r = document.getElementById('sklRetry'); if (r) r.hidden = false;
  const cond = document.getElementById('sklCond'); if (cond) cond.textContent = T2('No reading yet', 'Ainda sem leitura');
  const foot = document.getElementById('sklHoursFoot'); if (foot) foot.textContent = T2('Waiting for the hourly model.', 'À espera do modelo horário.');
}
function sklPaintWx(wx) {
  if (!wx || !wx.current || !skl.root) return;
  const c = wx.current, isDay = !!c.is_day;
  const cond = typeof LABEL !== 'undefined' ? (LABEL[c.weather_code] || '') : '';
  const name = document.getElementById('sklPlace');
  if (name && !name.textContent.trim()) name.textContent = skl.place ? tr(skl.place.name) : '—';

  const temp = document.getElementById('sklTemp');
  if (temp) temp.innerHTML = `${T(c.temperature_2m)}<sup>°</sup>`;
  const condEl = document.getElementById('sklCond');
  if (condEl) condEl.textContent = tr(cond) || T2('Current conditions', 'Condições atuais');
  const feels = document.getElementById('sklFeels');
  if (feels) feels.textContent = `${T2('Feels like', 'Sensação de')} ${T(c.apparent_temperature)}°`;

  const wind = document.getElementById('sklWind');
  if (wind) wind.innerHTML = `${Math.round(unit == 'c' ? c.wind_speed_10m : c.wind_speed_10m * .539957)}<small> ${unit == 'c' ? 'km/h' : 'kt'}</small>`;
  const hum = document.getElementById('sklHum');
  if (hum) hum.innerHTML = `${Math.round(c.relative_humidity_2m)}<small>%</small>`;
  const press = document.getElementById('sklPress');
  if (press) press.innerHTML = `${pN(c.pressure_msl)}<small> ${pU()}</small>`;

  const when = c.time ? new Date(c.time) : new Date();
  const live = document.getElementById('sklLive');
  if (live) {
    live.dataset.state = 'ok';
    const s = $('span', live); if (s) s.textContent = `${T2('Live', 'Em direto')} · ${when.toLocaleTimeString(LOC(), { hour: '2-digit', minute: '2-digit' })}`;
  }
  const note = document.getElementById('sklNowNote');
  if (note) {
    note.dataset.state = 'ok';
    note.textContent = `${cond ? tr(cond) : ''}${cond ? ' · ' : ''}${T2('cloud cover', 'cobertura de nuvens')} ${Math.round(c.cloud_cover)}% · ${T2('rain', 'chuva')} ${c.precipitation.toFixed(1)} mm`;
  }

  /* next 12 hours */
  const hours = wx.hourly;
  let start = 0;
  if (hours && hours.time) {
    const key = c.time ? c.time.slice(0, 13) + ':00' : '';
    start = hours.time.findIndex(t => t >= key);
    if (start < 0) start = 0;
    for (let i = 0; i < 12; i++) {
      const k = start + i;
      const icon = document.querySelector(`[data-hour-icon="${i}"]`);
      const tEl = document.querySelector(`[data-hour-temp="${i}"]`);
      const rEl = document.querySelector(`[data-hour-rain="${i}"]`);
      const lbl = document.querySelectorAll('.skl-hour > span')[i];
      if (!hours.time[k]) continue;
      const dt = new Date(hours.time[k]);
      if (lbl) lbl.textContent = i === 0 ? T2('Now', 'Agora') : dt.toLocaleTimeString(LOC(), { hour: '2-digit' });
      if (icon) icon.innerHTML = sklIcon(hours.weather_code[k], hours.is_day ? hours.is_day[k] : true);
      if (tEl) tEl.textContent = `${T(hours.temperature_2m[k])}°`;
      const rain = hours.precipitation_probability ? hours.precipitation_probability[k] : 0;
      if (rEl) {
        rEl.textContent = rain >= 15 ? `${rain}%` : '';
        rEl.dataset.p = rain >= 15 ? '1' : '0';
      }
    }
    const hn = document.getElementById('sklHoursNote');
    if (hn) hn.textContent = T2('local time', 'hora local');
  }

  /* next 3 days */
  const d = wx.daily;
  if (d && d.time) {
    for (let i = 0; i < 3; i++) {
      if (!d.time[i]) continue;
      const dt = new Date(d.time[i] + 'T12:00:00');
      const nameEl = document.querySelectorAll('.skl-day-name b')[i];
      const dateEl = document.querySelector(`[data-day-date="${i}"]`);
      const icon = document.querySelector(`[data-day-icon="${i}"]`);
      const max = document.querySelector(`[data-day-max="${i}"]`);
      const min = document.querySelector(`[data-day-min="${i}"]`);
      if (nameEl) nameEl.textContent = i === 0 ? T2('Today', 'Hoje') : dt.toLocaleDateString(LOC(), { weekday: 'long' });
      if (dateEl) dateEl.textContent = dt.toLocaleDateString(LOC(), { day: 'numeric', month: 'short' });
      if (icon) icon.innerHTML = sklIcon(d.weather_code[i], true);
      if (max) max.textContent = `${T(d.temperature_2m_max[i])}°`;
      if (min) min.textContent = `${T(d.temperature_2m_min[i])}°`;
    }
    const df = document.getElementById('sklDaysFoot');
    if (df) df.textContent = `${T2('Daily maxima and minima', 'Máximas e mínimas diárias')} · ${T2('rain chance', 'prob. de chuva')} ${Math.round(d.precipitation_probability_max[0] || 0)}%`;
  }

  /* telemetry */
  const t = +c.temperature_2m;
  sklSet('sklT_temp', T(t), deg());
  sklSet('sklT_feels', T(c.apparent_temperature), deg());
  sklSet('sklT_dew', T(c.dew_point_2m), deg());
  sklSet('sklT_hum', Math.round(c.relative_humidity_2m), '%');
  sklSet('sklT_press', pN(c.pressure_msl), pU());

  /* pressure tendency over the last 3 hours, from the hourly series */
  const pEl = document.getElementById('sklT_press');
  const pNote = document.getElementById('sklN_press');
  let tendency = null;
  if (wx.hourly && wx.hourly.pressure_msl && c.time) {
    const idx = wx.hourly.time.findIndex(x => x >= c.time.slice(0, 13) + ':00');
    if (idx >= 3 && Number.isFinite(wx.hourly.pressure_msl[idx - 3])) tendency = c.pressure_msl - wx.hourly.pressure_msl[idx - 3];
  }
  if (pEl) {
    pEl.removeAttribute('data-trend');
    if (tendency !== null) pEl.dataset.trend = tendency < -0.6 ? 'falling' : tendency > 0.6 ? 'rising' : 'steady';
  }
  if (pNote) {
    if (tendency === null) pNote.textContent = T2('3 h tendency unavailable', 'tendência de 3 h indisponível');
    else {
      const sign = tendency > 0 ? '+' : '−';
      const mag = unit == 'c' ? Math.abs(tendency).toFixed(1) + ' hPa' : (Math.abs(tendency) * HPA_INHG).toFixed(2) + ' inHg';
      const word = tendency < -0.6 ? T2('falling', 'a descer') : tendency > 0.6 ? T2('rising', 'a subir') : T2('steady', 'estável');
      pNote.textContent = `${sign}${mag} / 3 h · ${word}`;
    }
  }

  const ws = Math.round(unit == 'c' ? c.wind_speed_10m : c.wind_speed_10m * .539957);
  sklSet('sklT_wind', ws, unit == 'c' ? 'km/h' : 'kt');
  const wn = document.getElementById('sklN_wind');
  if (wn) wn.textContent = `${sklDir(c.wind_direction_10m)} · ${Math.round(c.wind_direction_10m)}° · 10 m`;
  sklSet('sklT_gust', Math.round(unit == 'c' ? c.wind_gusts_10m : c.wind_gusts_10m * .539957), unit == 'c' ? 'km/h' : 'kt');
  const gn = document.getElementById('sklN_gust');
  if (gn) gn.textContent = `${T2('peak', 'pico')} · ${sklDir(c.wind_direction_10m)}`;
  sklSet('sklT_cloud', Math.round(c.cloud_cover), '%');
  const cn = document.getElementById('sklN_cloud');
  if (cn) cn.textContent = c.cloud_cover >= 85 ? T2('overcast', 'encoberto') : c.cloud_cover >= 50 ? T2('broken', 'muito nublado') : c.cloud_cover >= 25 ? T2('scattered', 'pouco nublado') : T2('mostly clear', 'quase limpo');
  const mm = c.precipitation || 0;
  sklSet('sklT_rain', unit == 'c' ? dcm(mm, 1) : dcm(mm / 25.4, 2), unit == 'c' ? 'mm' : 'in');
  const uvNow = wx.hourly && wx.hourly.uv_index ? wx.hourly.uv_index[start] : null;
  sklSet('sklT_uv', Number.isFinite(+uvNow) ? dcm(+uvNow, 1) : '—', '');
  const un = document.getElementById('sklN_uv');
  if (un) {
    const uv = +uvNow || 0;
    un.textContent = uv < 3 ? T2('low', 'baixo') : uv < 6 ? T2('moderate', 'moderado') : uv < 8 ? T2('high', 'alto') : T2('very high', 'muito alto');
  }

  const rise = wx.daily && wx.daily.sunrise && wx.daily.sunrise[0];
  const set = wx.daily && wx.daily.sunset && wx.daily.sunset[0];
  const sr = document.getElementById('sklSunrise'), ss = document.getElementById('sklSunset');
  if (sr) sr.textContent = rise ? new Date(rise).toLocaleTimeString(LOC(), { hour: '2-digit', minute: '2-digit' }) : '—';
  if (ss) ss.textContent = set ? new Date(set).toLocaleTimeString(LOC(), { hour: '2-digit', minute: '2-digit' }) : '—';

  const station = document.getElementById('sklStation');
  if (station) {
    const lat = Math.abs(skl.place.lat).toFixed(2) + '°' + (skl.place.lat >= 0 ? 'N' : 'S');
    const lon = Math.abs(skl.place.lon).toFixed(2) + '°' + (skl.place.lon >= 0 ? 'E' : 'W');
    station.textContent = `${T2('Station', 'Estação')} ${lat} ${lon} · ${when.toLocaleTimeString(LOC(), { hour: '2-digit', minute: '2-digit' })} ${T2('local', 'local')} · Open-Meteo`;
  }
  const roof = document.getElementById('sklSantaRoof');
  if (roof && skl.place) roof.textContent = `${T2('YOUR ROOF', 'O TEU TELHADO')} · ${Math.abs(skl.place.lat).toFixed(1)}°${skl.place.lat >= 0 ? 'N' : 'S'}`;
  const tf = document.getElementById('sklTermFoot');
  if (tf) tf.textContent = `${T2('LIVE', 'EM DIRETO')} · ${skl.place.lat.toFixed(2)}, ${skl.place.lon.toFixed(2)}`;
  if (window.ScrollTrigger) ScrollTrigger.refresh();
}

/* ── Terminal ────────────────────────────────────────────────────────────── */
function sklTerminal() {
  if (typeof SkyTerm === 'undefined' || !SkyTerm.Terminal) return;
  const out = document.getElementById('sklTermOut'), inp = document.getElementById('sklTermIn');
  if (!out || !inp) return;
  try {
    skl.term = new SkyTerm.Terminal({ outEl: out, inEl: inp, psEl: document.getElementById('sklTermPs1'), scrollEl: document.getElementById('sklTermBody') });
    skl.term.paintPrompt();
    /* the CLI focuses its input after every command; on a landing page that must never
       move the reader's scroll position, so keep the focus and drop the jump. */
    inp.focus = function () { HTMLInputElement.prototype.focus.call(inp, { preventScroll: true }); };
  } catch (e) { skl.term = null; }
}
function sklSeedTerminal() {
  if (!skl.term || !skl.place) return;
  const st = document.getElementById('sklTermState');
  if (st) st.textContent = T2('FETCHING STATION…', 'A OBTER ESTAÇÃO…');
  const p = skl.term.exec(`fetch -loc ${skl.place.lat},${skl.place.lon}`);
  if (p && p.then) p.then(() => {
    if (!skl.root) return;
    if (st) st.textContent = skl.term.ctx ? T2('STATION READY', 'ESTAÇÃO PRONTA') : T2('FETCH FAILED · TRY AGAIN', 'FALHA NA CONSULTA · TENTA DE NOVO');
    const body = document.getElementById('sklTermBody'); if (body) body.scrollTop = body.scrollHeight;
  }).catch(() => { if (st) st.textContent = T2('FETCH FAILED', 'FALHA NA CONSULTA'); });
}

/* ── Motion ──────────────────────────────────────────────────────────────── */
function sklIntro() {
  const gsap = window.gsap;
  if (!gsap || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const tl = gsap.timeline({ defaults: { ease: 'expo.out' } });
  skl.intro = tl;
  tl.from('#sklHeroMedia', { scale: 1.08, duration: 1.9, ease: 'power2.out' }, 0)
    .from('.skl-hero-scrim', { opacity: 0, duration: 1.1 }, 0)
    .from('.skl-h1-line > span', { yPercent: 112, duration: 1.25, stagger: 0.1 }, 0.15)
    .from('.skl-hero-lead', { y: 18, opacity: 0, duration: 0.9 }, 0.55)
    .from('.skl-hero-actions .skl-btn', { y: 14, opacity: 0, duration: 0.8, stagger: 0.08 }, 0.66)
    .from('.skl-hero-side > *', { y: 12, opacity: 0, duration: 0.8, stagger: 0.1 }, 0.8)
    .from('.skl-cue', { opacity: 0, duration: 0.9 }, 1);
  gsap.fromTo('.skl-cue-line', { scaleY: 0 }, { scaleY: 1, duration: 1.2, delay: 1.1, ease: 'power2.out' });
}
function sklMotion() {
  const gsap = window.gsap, root = skl.root;
  if (!gsap || !root) return;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const hasST = !!window.ScrollTrigger;
  if (hasST) gsap.registerPlugin(ScrollTrigger);

  /* Lenis: desktop only, and never for reduced motion */
  if (window.Lenis && !reduce && !IS_MOBILE) {
    try {
      skl.lenis = new Lenis({ duration: 1.05, smoothWheel: true, wheelMultiplier: 1, touchMultiplier: 1.5 });
      skl.lenis.on('scroll', () => { if (hasST) ScrollTrigger.update(); });
      skl.raf = t => skl.lenis && skl.lenis.raf(t * 1000);
      gsap.ticker.add(skl.raf);
      gsap.ticker.lagSmoothing(0);
      /* dialogs (privacy, Santa, account) scroll internally: hand the wheel back to them */
      skl.lockObs = new MutationObserver(() => {
        if (!skl.lenis) return;
        const locked = /(^| )(hlock|m-lock|pv-open)( |$)/.test(document.documentElement.className);
        if (locked && !skl.lenis.isStopped) skl.lenis.stop();
        else if (!locked && skl.lenis.isStopped) skl.lenis.start();
      });
      skl.lockObs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    } catch (e) { skl.lenis = null; }
  }

  /* header + rail follow the page with or without ScrollTrigger */
  sklMeasure();
  skl.onScroll = () => {
    if (skl.tick) return;
    skl.tick = requestAnimationFrame(() => { skl.tick = 0; sklSyncScroll(); });
  };
  addEventListener('scroll', skl.onScroll, { passive: true });
  sklSyncScroll();

  if (!hasST || reduce) return;

  document.documentElement.classList.add('skl-motion');   // enables the lateral track in CSS
  skl.mm = gsap.matchMedia();

  /* ── hero → purpose: vertical depth ── */
  skl.mm.add('(prefers-reduced-motion: no-preference)', () => {
    gsap.to('#sklHeroMedia', {
      yPercent: 8, ease: 'none',
      scrollTrigger: { trigger: '#sklHero', start: 'top top', end: 'bottom top', scrub: true }
    });
    gsap.to('.skl-hero-body', {
      y: -64, opacity: 0.12, ease: 'none',
      scrollTrigger: { trigger: '#sklHero', start: 'top top', end: 'bottom top', scrub: true }
    });

    /* purpose: a printed column that unmasks, and a photograph that arrives from the right */
    gsap.from('#sklPurposeTitle', {
      clipPath: 'inset(0 0 100% 0)', y: 26, duration: 1.05, ease: 'expo.out',
      scrollTrigger: { trigger: '#sklPurposeTitle', start: 'top 84%', once: true }
    });
    gsap.from('.skl-purpose-copy > *', {
      y: 16, opacity: 0, duration: 0.8, stagger: 0.08, ease: 'power2.out',
      scrollTrigger: { trigger: '.skl-purpose-copy', start: 'top 86%', once: true }
    });
    gsap.fromTo('#sklFigure .skl-figure-frame',
      { clipPath: 'inset(0 0 0 100%)' },
      { clipPath: 'inset(0 0 0 0%)', duration: 1.25, ease: 'expo.out', scrollTrigger: { trigger: '#sklFigure', start: 'top 82%', once: true } });
    gsap.fromTo('#sklFigure img',
      { yPercent: -4 },
      { yPercent: 4, ease: 'none', scrollTrigger: { trigger: '#sklFigure', start: 'top bottom', end: 'bottom top', scrub: true } });
    gsap.from('.skl-cap', {
      clipPath: 'inset(0 100% 0 0)', opacity: 0.2, duration: 0.85, stagger: 0.07, ease: 'expo.out',
      scrollTrigger: { trigger: '#sklCaps', start: 'top 88%', once: true }
    });

    /* forecast: plates arrive, then the lateral pass is added below for wide screens */
    gsap.from('.skl-plate', {
      y: 26, opacity: 0, duration: 0.9, stagger: 0.08, ease: 'power2.out',
      scrollTrigger: { trigger: '#sklPin', start: 'top 70%', once: true }
    });

    /* telemetry: rows unseal, numbers rise out of the rule */
    gsap.from('.skl-trow', {
      y: 14, opacity: 0, duration: 0.7, stagger: 0.05, ease: 'power2.out',
      scrollTrigger: { trigger: '#sklTGrid', start: 'top 82%', once: true }
    });
    gsap.from('.skl-tvalue b', {
      clipPath: 'inset(0 0 100% 0)', y: 10, duration: 0.9, stagger: 0.05, ease: 'expo.out',
      scrollTrigger: { trigger: '#sklTGrid', start: 'top 82%', once: true }
    });

    /* terminal */
    gsap.from('#sklWin', {
      y: 56, opacity: 0, duration: 1.05, ease: 'expo.out',
      scrollTrigger: { trigger: '#sklWin', start: 'top 88%', once: true }
    });

    /* phenomena: cards drift laterally in alternating directions */
    gsap.from('.skl-shot', {
      y: 46, opacity: 0, duration: 0.9, stagger: 0.08, ease: 'power2.out',
      scrollTrigger: { trigger: '#sklStrip', start: 'top 84%', once: true }
    });
    gsap.fromTo('#sklStrip', { x: 30 }, {
      x: -30, ease: 'none',
      scrollTrigger: { trigger: '#sklPhenomena', start: 'top bottom', end: 'bottom top', scrub: 0.8 }
    });
    gsap.utils.toArray('.skl-shot-img img').forEach(img => {
      gsap.fromTo(img, { yPercent: -3 }, {
        yPercent: 3, ease: 'none',
        scrollTrigger: { trigger: '#sklStrip', start: 'top bottom', end: 'bottom top', scrub: 0.9 }
      });
    });

    /* sources */
    gsap.from('.skl-src-row', {
      y: 12, opacity: 0, duration: 0.6, stagger: 0.045, ease: 'power2.out',
      scrollTrigger: { trigger: '#sklSrcList', start: 'top 86%', once: true }
    });

    /* santa: the sleigh travels the route as the card crosses the viewport */
    const santa = document.getElementById('sklSanta'), sleigh = document.getElementById('sklSleigh');
    if (santa && sleigh) {
      const P = [[18, 246], [120, 60], [300, 30], [402, 148]];
      const at = t => {
        const u = 1 - t;
        const x = u * u * u * P[0][0] + 3 * u * u * t * P[1][0] + 3 * u * t * t * P[2][0] + t * t * t * P[3][0];
        const y = u * u * u * P[0][1] + 3 * u * u * t * P[1][1] + 3 * u * t * t * P[2][1] + t * t * t * P[3][1];
        const dx = 3 * u * u * (P[1][0] - P[0][0]) + 6 * u * t * (P[2][0] - P[1][0]) + 3 * t * t * (P[3][0] - P[2][0]);
        const dy = 3 * u * u * (P[1][1] - P[0][1]) + 6 * u * t * (P[2][1] - P[1][1]) + 3 * t * t * (P[3][1] - P[2][1]);
        return { x, y, a: Math.atan2(dy, dx) * 180 / Math.PI };
      };
      const place = t => { const p = at(t); sleigh.setAttribute('transform', `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) rotate(${p.a.toFixed(1)}) scale(1.9)`); };
      place(0.18);
      ScrollTrigger.create({
        trigger: santa, start: 'top bottom', end: 'bottom top', scrub: 0.8,
        onUpdate: self => place(0.08 + self.progress * 0.86)
      });
      gsap.from('.skl-santa-in > *', {
        y: 30, opacity: 0, duration: 0.9, stagger: 0.1, ease: 'power2.out',
        scrollTrigger: { trigger: santa, start: 'top 80%', once: true }
      });
    }
  });

  /* ── the pinned lateral pass: wide screens only ── */
  skl.mm.add('(min-width: 901px) and (prefers-reduced-motion: no-preference)', () => {
    const track = document.getElementById('sklTrack');
    const pin = document.getElementById('sklPin');
    if (!track || !pin) return;
    const dist = () => {
      if (!track.lastElementChild) return 0;
      const last = track.lastElementChild;
      const pad = parseFloat(getComputedStyle(track).paddingRight) || 0;
      return Math.max(0, last.offsetLeft + last.offsetWidth + pad - innerWidth);
    };
    if (dist() < 40) return;
    gsap.to(track, {
      x: () => -dist(), ease: 'none',
      scrollTrigger: {
        trigger: pin, start: 'top top', end: () => '+=' + Math.max(320, dist()),
        pin: true, scrub: 0.6, anticipatePin: 1, invalidateOnRefresh: true,
        onUpdate: self => sklProgress(self.progress)
      }
    });
  });
}

/* rail + header state */
function sklMeasure() {
  skl.sections = $$('[data-tone]', skl.root).map(el => ({ el, tone: el.dataset.tone, top: 0, h: 0, rail: el.dataset.rail }));
  sklSyncScroll(true);
}
function sklSyncScroll(measure) {
  const y = scrollY, vh = innerHeight;
  const hd = $('#hd'); if (hd) hd.classList.toggle('past', y > vh * 0.72);
  if (measure) {
    skl.sections.forEach(s => {
      const r = s.el.getBoundingClientRect();
      s.top = r.top + y; s.h = r.height;
    });
  }
  const mid = y + vh * 0.5;
  let cur = null;
  for (const s of skl.sections) if (mid >= s.top && mid < s.top + s.h) { cur = s; break; }
  if (!cur || cur === skl.active) return;
  skl.active = cur;
  document.body.dataset.tone = cur.tone;
  $$('.skl-rail button').forEach(b => b.setAttribute('aria-current', b.dataset.rail === cur.rail ? 'true' : 'false'));
}
function sklProgress(p) {
  const bar = document.getElementById('sklProg');
  if (bar) bar.style.transform = `scaleX(${Math.max(0, Math.min(1, p))})`;
  const labels = $$('.skl-fc-progress span');
  const idx = p < 0.34 ? 0 : p < 0.68 ? 1 : 2;
  labels.forEach((l, i) => l.classList.toggle('on', i === idx));
}

/* rail is injected after the markup so it never blocks the reading flow */
function sklRail() {
  const items = [['sklPurpose', T2('What', 'O que é')], ['sklForecast', T2('Now', 'Agora')], ['sklTelemetry', T2('Numbers', 'Números')], ['sklTerminal', T2('Terminal', 'Terminal')], ['sklPhenomena', T2('Skies', 'Céus')], ['sklSources', T2('Sources', 'Fontes')]];
  const nav = document.createElement('nav');
  nav.className = 'skl-rail';
  nav.setAttribute('aria-label', T2('Sections', 'Secções'));
  nav.innerHTML = items.map(([id, label], i) => `<button type="button" data-rail="${i + 1}" data-target="${id}" aria-current="false" aria-label="${escH(label)}"><span>${escH(label)}</span><i></i></button>`).join('');
  nav.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const el = document.getElementById(b.dataset.target); if (el) sklScrollTo(el);
  });
  document.body.appendChild(nav);
}
