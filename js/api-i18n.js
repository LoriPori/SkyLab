/* SkyLab API docs · multilingual layer
   EN/PT hand-authored dictionary + Chrome built-in Translator API for the other curated languages.
   No CDN, no model download from this site: Chrome manages on-device language packs itself.
   Text nodes inside <code>/<pre>/<svg> are never translated. */
(function () {
  'use strict';

  const LANGS = [
    { code: 'en', tag: 'EN', name: 'English', tint: '#3b82f6' },
    { code: 'pt', tag: 'PT', name: 'Português', tint: '#16a34a' },
    { code: 'ru', tag: 'RU', name: 'Русский', tint: '#8b5cf6' },
    { code: 'es', tag: 'ES', name: 'Español', tint: '#ea580c' },
    { code: 'fr', tag: 'FR', name: 'Français', tint: '#2563eb' },
    { code: 'de', tag: 'DE', name: 'Deutsch', tint: '#b45309' },
    { code: 'it', tag: 'IT', name: 'Italiano', tint: '#0d9488' },
    { code: 'nl', tag: 'NL', name: 'Nederlands', tint: '#db2777' },
    { code: 'pl', tag: 'PL', name: 'Polski', tint: '#d97706' },
    { code: 'tr', tag: 'TR', name: 'Türkçe', tint: '#be123c' },
    { code: 'ja', tag: 'JA', name: '日本語', tint: '#dc2626' },
    { code: 'zh', tag: 'ZH', name: '中文', tint: '#65a30d' }
  ];
  const BY_CODE = Object.fromEntries(LANGS.map(l => [l.code, l]));
  const CACHE_KEY = 'skylab_api_i18n_v9';
  const PREF_KEY = 'skylab_api_lang';
  const SKIP_TAGS = /^(CODE|PRE|SVG|SCRIPT|STYLE|NOSCRIPT|TEXTAREA)$/;
  const ATTRS = ['placeholder', 'title', 'aria-label'];

  /* Hand-authored European Portuguese dictionary, keyed by the exact English source text. */
  const PT = {
    '← Back to SkyLab': '← Voltar ao SkyLab',
    'SkyLab API · v1 documentation': 'SkyLab API · documentação v1',
    'The sky, as JSON.': 'O céu, em JSON.',
    'Atmospheric calculations, SkyCAST station forecasts, GFS profiles and GEFS ensemble data. Free with a SkyLab account.': 'Cálculos atmosféricos, previsões SkyCAST por estação, perfis GFS e dados de conjunto GEFS. Gratuito com uma conta SkyLab.',
    'Documentation': 'Documentação',
    'Introduction': 'Introdução',
    'Authentication & keys': 'Autenticação e chaves',
    'Calculations': 'Cálculos',
    'SkyCAST forecasts': 'Previsões SkyCAST',
    'GFS profiles & ensemble': 'Perfis GFS e ensemble',
    'Verification scores': 'Pontuações de verificação',
    'Errors, limits & caching': 'Erros, limites e cache',
    'Endpoint explorer': 'Explorador de endpoints',
    'Getting started': 'Primeiros passos',
    'Guides': 'Guias',
    'Reference': 'Referência',
    'Language': 'Idioma',
    'Documentation language': 'Idioma da documentação',
    'The SkyLab API exposes the same atmospheric calculations, SkyCAST station forecasts and GFS/GEFS model data that power the app, as read-only JSON over HTTPS. Every endpoint is a single request authenticated with your API key.': 'A API do SkyLab disponibiliza os mesmos cálculos atmosféricos, previsões SkyCAST por estação e dados dos modelos GFS/GEFS que alimentam a aplicação, como JSON só de leitura sobre HTTPS. Cada endpoint é um único pedido autenticado com a tua chave de API.',
    'Atmospheric physics, on demand': 'Física atmosférica, a pedido',
    'Eight thermodynamic calculations — dew point, wet bulb, LCL, air density, potential temperature and more — with documented formulas.': 'Oito cálculos termodinâmicos — ponto de orvalho, temperatura de bulbo húmido, LCL, densidade do ar, temperatura potencial e mais — com fórmulas documentadas.',
    'Forecasts': 'Previsões',
    'SkyCAST station forecasts': 'Previsões SkyCAST por estação',
    'Hourly 2 m temperature at 19 Portuguese stations, 24 h and 48 h ahead, corrected against 30 days of local model error.': 'Temperatura horária a 2 m em 19 estações portuguesas, a 24 h e 48 h de antecedência, corrigida com 30 dias de erro local do modelo.',
    'Model data': 'Dados do modelo',
    'Vertical GFS soundings at any point, plus 31-member GEFS rain probability, temperature bands and 500 hPa spaghetti heights.': 'Sondagens verticais GFS em qualquer ponto, mais probabilidade de chuva, bandas de temperatura e alturas de 500 hPa do GEFS com 31 membros.',
    'Verification': 'Verificação',
    'Open verification scores': 'Pontuações abertas de verificação',
    'Rolling 30-day error of SkyCAST against raw GFS, scored against station observations once they are final.': 'Erro móvel de 30 dias do SkyCAST face ao GFS bruto, avaliado com observações das estações assim que são definitivas.',
    'Base URL': 'URL base',
    'All public endpoints live under one versioned prefix:': 'Todos os endpoints públicos estão sob um único prefixo versionado:',
    'Quick start': 'Início rápido',
    'Create a key.': 'Cria uma chave.',
    'Sign in on SkyLab, open , and create a key. It is shown once.': 'Inicia sessão no SkyLab, abre  e cria uma chave. Esta é mostrada uma única vez.',
    'Send the key': 'Envia a chave',
    'in the header on every request.': 'no cabeçalho de cada pedido.',
    'Read the JSON.': 'Lê o JSON.',
    'Calculations return a metric, value, unit and echoed inputs.': 'Os cálculos devolvem uma métrica, um valor, uma unidade e os entradas enviadas.',
    'Conventions': 'Convenções',
    'Format.': 'Formato.',
    'Every response is UTF-8 JSON. Requests are only; other methods return .': 'Todas as respostas são JSON em UTF-8. Os pedidos usam apenas ; outros métodos devolvem .',
    'Units.': 'Unidades.',
    'Temperatures are °C, pressure is hPa, density is kg/m³, lengths are metres, wind is m/s, precipitation is mm and geopotential height is gpm.': 'As temperaturas são em °C, a pressão em hPa, a densidade em kg/m³, os comprimentos em metros, o vento em m/s, a precipitação em mm e a altura geopotencial em gpm.',
    'Time.': 'Hora.',
    'Forecast timestamps are UTC in ISO 8601, for example .': 'Os instantes das previsões estão em UTC no formato ISO 8601, por exemplo .',
    'Errors.': 'Erros.',
    'Failures use one envelope: — see .': 'As falhas usam um único envelope: — ver .',
    'Rate limit.': 'Limite de pedidos.',
    '60 requests per minute per key and per IP.': '60 pedidos por minuto por chave e por IP.',
    'Forecasts are experimental.': 'As previsões são experimentais.',
    'SkyCAST is a research product under live evaluation. Do not use it for safety, aviation, marine or emergency decisions — always check official warnings.': 'O SkyCAST é um produto de investigação em avaliação contínua. Não o utilizes para decisões de segurança, aviação, navegação ou emergência — consulta sempre os avisos oficiais.',
    'Attribution.': 'Atribuição.',
    'SkyCAST uses GFS data served by Open-Meteo (CC BY 4.0). GFS profiles and GEFS ensemble endpoints decode NOAA/NCEP GFS 0.25° and GEFS 0.5° model tiles. Credit SkyLab and the relevant data providers in anything you publish.': 'O SkyCAST utiliza dados GFS servidos pelo Open-Meteo (CC BY 4.0). Os endpoints de perfis GFS e ensemble GEFS decodificam tiles dos modelos NOAA/NCEP GFS 0.25° e GEFS 0.5°. Credit o SkyLab e os respetivos fornecedores de dados em tudo o que publicares.',
    'Next': 'Seguinte',
    'Jump to': 'Ir a',
    'The API is free, but it is tied to a SkyLab account so usage can be limited fairly. You authenticate every request with an API key in the header.': 'A API é gratuita, mas está associada a uma conta SkyLab para que a utilização possa ser limitada de forma justa. Autenticas cada pedido com uma chave de API no cabeçalho .',
    'Your API keys': 'As tuas chaves de API',
    'Checking your sign-in…': 'A verificar a tua sessão…',
    'Key name': 'Nome da chave',
    'Create key': 'Criar chave',
    'Copy your new key now — it will not be shown again.': 'Copia a tua nova chave agora — não voltará a ser mostrada.',
    'Copy': 'Copiar',
    'Copied': 'Copiado',
    'Copy failed': 'Falha ao copiar',
    'Sending the key': 'Como enviar a chave',
    'Pass the key as a request header. Keys start with and are 52 characters long.': 'Passa a chave como cabeçalho do pedido. As chaves começam por  e têm 52 caracteres.',
    'How keys work': 'Como funcionam as chaves',
    'Property': 'Propriedade',
    'Behaviour': 'Comportamento',
    'Limit': 'Limite',
    'Up to 3 active keys per account. Revoke one before creating another.': 'Até 3 chaves ativas por conta. Revoga uma antes de criar outra.',
    'Shown once': 'Mostrada uma vez',
    'The full key is returned only at creation. Afterwards the API shows its name and last 4 characters.': 'A chave completa só é devolvida na criação. Depois, a API mostra apenas o nome e os últimos 4 caracteres.',
    'Storage': 'Armazenamento',
    'Only a SHA-256 hash of the key is stored server-side.': 'Só o hash SHA-256 da chave é guardado no servidor.',
    'Revocation': 'Revogação',
    'Revoking takes effect immediately; requests with that key return .': 'A revogação tem efeito imediato; os pedidos com essa chave devolvem .',
    'Rate limit': 'Limite de pedidos',
    '60 requests per minute per key, on top of the per-IP limit.': '60 pedidos por minuto por chave, além do limite por IP.',
    'Keep keys out of public code.': 'Não coloques chaves em código público.',
    'A key embedded in a website or mobile app can be copied by anyone. Call the API from your own server, or keep personal experiments in environment variables — never commit a key to a repository.': 'Uma chave incorporada num site ou aplicação móvel pode ser copiada por qualquer pessoa. Chama a API a partir do teu próprio servidor, ou guarda experiências pessoais em variáveis de ambiente — nunca faças commit de uma chave num repositório.',
    'Try it': 'Experimentar',
    'Pure atmospheric functions evaluated on the inputs you supply. Results are deterministic, rounded to four decimals and cached for a day.': 'Funções atmosféricas puras avaliadas com os valores que forneces. Os resultados são determinísticos, arredondados a quatro casas decimais e guardados em cache durante um dia.',
    'Parameters': 'Parâmetros',
    'Name': 'Nome',
    'Meaning': 'Significado',
    'Range': 'Intervalo',
    'Example': 'Exemplo',
    'Air temperature, °C': 'Temperatura do ar, °C',
    'Relative humidity, %': 'Humidade relativa, %',
    'Pressure, hPa': 'Pressão, hPa',
    'Values outside these ranges return with a message naming the offending parameter.': 'Valores fora destes intervalos devolvem  com uma mensagem que indica o parâmetro inválido.',
    'Response shape': 'Formato da resposta',
    'Available calculations': 'Cálculos disponíveis',
    'All examples below use , , and assume the header is set. Prefix every path with the base URL.': 'Todos os exemplos abaixo usam , ,  e pressupõem o cabeçalho . Antecede cada caminho com a URL base.',
    'Dew point': 'Ponto de orvalho',
    'Temperature to which air must be cooled at constant pressure to become saturated. Uses the Magnus formula.': 'Temperatura à qual o ar tem de ser arrefecido a pressão constante para ficar saturado. Utiliza a fórmula de Magnus.',
    'Formula': 'Fórmula',
    'Inputs': 'Entradas',
    'Unit': 'Unidade',
    'Cloud base height (LCL)': 'Altura da base das nuvens (LCL)',
    "Lifting condensation level estimated with Espy's rule: the height above ground where a lifted parcel first saturates.": 'Nível de condensação por elevação estimado pela regra de Espy: a altura acima do solo onde uma parcela ascendente satura pela primeira vez.',
    'Wet-bulb temperature': 'Temperatura de bulbo húmido',
    'Lowest temperature reachable by evaporative cooling. Uses the Stull (2011) approximation, valid for RH 5–99 % and −20 to 50 °C.': 'Temperatura mais baixa atingível por arrefecimento evaporativo. Usa a aproximação de Stull (2011), válida para HR 5–99 % e −20 a 50 °C.',
    'Source': 'Fonte',
    'Vapour pressure': 'Pressão de vapor',
    'Partial pressure of water vapour in the air: saturation vapour pressure at scaled by relative humidity.': 'Pressão parcial do vapor de água no ar: pressão de vapor de saturação à temperatura  escalada pela humidade relativa.',
    'Air density': 'Densidade do ar',
    'Density of moist air, combining the dry-air and water-vapour partial pressures with their specific gas constants.': 'Densidade do ar húmido, combinando as pressões parciais do ar seco e do vapor de água com as respetivas constantes específicas dos gases.',
    'Mixing ratio': 'Razão de mistura',
    'Mass of water vapour per kilogram of dry air at pressure .': 'Massa de vapor de água por quilograma de ar seco à pressão .',
    'Potential temperature': 'Temperatura potencial',
    'Temperature a dry air parcel would have if brought adiabatically to 1000 hPa.': 'Temperatura que uma parcela de ar seco teria se fosse levada adiabaticamente a 1000 hPa.',
    'Equivalent potential temperature': 'Temperatura potencial equivalente',
    'Moist-static energy proxy: potential temperature plus the latent heat released when all water vapour condenses. Uses the Bolton (1980) formulation.': 'Indicador de energia estática húmida: temperatura potencial mais o calor latente libertado quando todo o vapor de água condensa. Utiliza a formulação de Bolton (1980).',
    'The same calculations are available interactively in the , which builds the request for you.': 'Os mesmos cálculos estão disponíveis de forma interativa no , que constrói o pedido por ti.',
    'SkyCAST v1 is a point forecast of hourly 2 m air temperature at 19 Portuguese stations, 24 h and 48 h ahead. It is a location estimator, not a neural network: it corrects the raw GFS forecast with the mean error GFS has made at that station and UTC hour over the last 30 verified days.': 'O SkyCAST v1 é uma previsão pontual da temperatura horária do ar a 2 m em 19 estações portuguesas, a 24 h e 48 h. É um estimador por localização, não uma rede neuronal: corrige a previsão bruta do GFS com o erro médio que o GFS cometeu nessa estação e hora UTC nos últimos 30 dias verificados.',
    'Two requests': 'Dois pedidos',
    'List the stations': 'Listar as estações',
    'to get valid ids:': 'para obter ids válidos:',
    'Fetch a station forecast.': 'Obter a previsão de uma estação.',
    'is tomorrow (24 hourly rows), is the day after (24 rows). Omit to get both days (48 rows).': 'é amanhã (24 linhas horárias),  é o dia seguinte (24 linhas). Omite  para obter os dois dias (48 linhas).',
    'Station list': 'Lista de estações',
    'returns the current issue date and every station:': 'devolve a data de emissão atual e todas as estações:',
    'Station forecast': 'Previsão por estação',
    'Field': 'Campo',
    'Type': 'Tipo',
    'UTC date the forecast was issued (daily, around 23:30 UTC).': 'Data UTC em que a previsão foi emitida (diariamente, por volta das 23:30 UTC).',
    'UTC timestamp the forecast file was produced.': 'Instante UTC em que o ficheiro de previsão foi produzido.',
    'of the station.': 'da estação.',
    'UTC hour the value applies to, ISO 8601 with .': 'Hora UTC a que o valor se aplica, ISO 8601 com .',
    '= tomorrow (24 h), = day after (48 h).': '= amanhã (24 h),  = dia seguinte (48 h).',
    'SkyCAST corrected temperature, °C.': 'Temperatura corrigida pelo SkyCAST, °C.',
    'Raw GFS temperature before correction, °C.': 'Temperatura bruta do GFS antes da correção, °C.',
    'Correction applied (), °C; when the row falls back to raw GFS.': 'Correção aplicada (), °C;  quando a linha recorre ao GFS bruto.',
    'Stations covered (19)': 'Estações cobertas (19)',
    'ID': 'ID',
    'Lat': 'Lat',
    'Lon': 'Lon',
    'Things to know': 'Notas importantes',
    'Forecasts are issued once a day and saved before their hours arrive; responses are cached for 5 minutes.': 'As previsões são emitidas uma vez por dia e guardadas antes de as respetivas horas chegarem; as respostas ficam em cache durante 5 minutos.',
    'Daily issue.': 'Emissão diária.',
    'Where a station-hour cell has fewer than 10 samples in the 30-day window, equals and is .': 'Quando uma célula estação-hora tem menos de 10 amostras na janela de 30 dias,  é igual a  e  é .',
    'Fallbacks.': 'Alternativas.',
    'Verification uses NOAA GHCNh hourly observations, which arrive about three days late — see .': 'A verificação utiliza observações horárias NOAA GHCNh, que chegam cerca de três dias atrasadas — ver .',
    'Observations.': 'Observações.',
    'Stations only. The interactive map in the SkyLab app remains GFS-only while the correction is tested.': 'Apenas estações. O mapa interativo da aplicação SkyLab mantém-se apenas com GFS enquanto a correção é testada.',
    'Scope.': 'Âmbito.',
    'Experimental.': 'Experimental.',
    'SkyCAST forecasts are provided for research and general information. Do not rely on them as the only source for safety, travel or operational decisions.': 'As previsões SkyCAST são fornecidas para investigação e informação geral. Não as utilizes como única fonte para decisões de segurança, deslocação ou operação.',
    'Point queries against the same binary GFS and GEFS tiles that the SkyLab app decodes in the browser. No tile format knowledge is needed: the worker fetches the current cycle\'s compressed tiles, bilinearly samples your coordinate and returns plain JSON.': 'Consultas pontuais aos mesmos tiles binários GFS e GEFS que a aplicação SkyLab decodifica no navegador. Não é necessário conhecer o formato dos tiles: o worker obtém os tiles comprimidos do ciclo atual, amostra bilinearmente a tua coordenada e devolve JSON simples.',
    'Shared coordinate parameters': 'Parâmetros de coordenadas comuns',
    'Latitude, degrees north': 'Latitude, graus a norte',
    'Longitude, degrees east (negative west)': 'Longitude, graus a leste (negativo a oeste)',
    'Both are required on all three endpoints. Values outside these ranges, or a point outside the available tile grid, return or .': 'Ambos são obrigatórios nos três endpoints. Valores fora destes intervalos, ou um ponto fora da grelha de tiles disponível, devolvem  ou .',
    'Vertical GFS profile': 'Perfil vertical GFS',
    'returns a surface analysis plus the pressure levels above it from the latest GFS 0.25° cycle, up to 72 h ahead.': 'devolve uma análise de superfície mais os níveis de pressão acima dela do último ciclo GFS 0.25°, até 72 h de antecedência.',
    'Parameter': 'Parâmetro',
    'Required': 'Obrigatório',
    'yes': 'sim',
    'no': 'não',
    'Point to sample.': 'Ponto a amostrar.',
    'Forecast hour from the cycle, 0–72 (default ). Non-integer hours are linearly interpolated between the 6-hourly tile steps; out-of-range hours are clamped to 0 or 72.': 'Hora de previsão a partir do ciclo, 0–72 (por omissão ). Horas não inteiras são interpoladas linearmente entre os passos de 6 h dos tiles; horas fora do intervalo são limitadas a 0 ou 72.',
    'Surface pressure; used to filter underground levels.': 'Pressão à superfície; utilizada para filtrar níveis subterrâneos.',
    'Surface geopotential height derived from the lowest above-ground level.': 'Altura geopotencial da superfície derivada do nível mais baixo acima do solo.',
    '2 m air temperature and dew point.': 'Temperatura do ar a 2 m e ponto de orvalho.',
    'Relative humidity computed from specific humidity.': 'Humidade relativa calculada a partir da humidade específica.',
    'Water vapour per kg of dry air.': 'Vapor de água por kg de ar seco.',
    '10 m wind components.': 'Componentes do vento a 10 m.',
    'Convective available potential energy.': 'Energia potencial disponível convectiva.',
    'Precipitable water.': 'Água precipitável.',
    '925, 850, 700, 500, 400, 300 and 200 hPa (levels below the surface are omitted), sorted high to low altitude.': '925, 850, 700, 500, 400, 300 e 200 hPa (os níveis abaixo da superfície são omitidos), ordenados da maior para a menor altitude.',
    'Geopotential height of the pressure surface.': 'Altura geopotencial da superfície de pressão.',
    'Temperature and dew point at that level.': 'Temperatura e ponto de orvalho nesse nível.',
    'Moisture at that level.': 'Humidade nesse nível.',
    'Horizontal wind components.': 'Componentes horizontais do vento.',
    'Vertical velocity (negative is upward motion).': 'Velocidade vertical (negativo indica movimento ascendente).',
    'GEFS daily ensemble summary': 'Resumo diário do ensemble GEFS',
    'summarises the 31 GEFS 0.5° members as daily rain probability and temperature percentiles, up to 192 h ahead. 6-hourly forecast windows are grouped by the local date of the window centre (≈ ±3 h), so controls where day boundaries fall; the default is .': 'resume os 31 membros do GEFS 0.5° em probabilidade diária de chuva e percentis de temperatura, até 192 h de antecedência. As janelas de previsão de 6 h são agrupadas pela data local do centro da janela (≈ ±3 h), pelo que  determina os limites do dia; por omissão é .',
    'IANA time zone used to group 6-hourly windows into days ( when omitted). An invalid zone returns .': 'Fuso horário IANA usado para agrupar janelas de 6 h em dias ( quando omitido). Um fuso inválido devolve .',
    'Number of ensemble members ().': 'Número de membros do ensemble ().',
    'Daily accumulated precipitation threshold used for the rain chance ( mm).': 'Limiar de precipitação acumulada diária usado para a probabilidade de chuva ( mm).',
    'Local date () of the grouped windows.': 'Data local () das janelas agrupadas.',
    'Forecast hours contributing to that day.': 'Horas de previsão que contribuem para esse dia.',
    '/ members with ≥ 1 mm daily total, as a percentage, and a 5 %-step ( or at the extremes).': '/ membros com total diário ≥ 1 mm, em percentagem, e uma etiqueta em passos de 5 % ( ou  nos extremos).',
    '10th, 50th and 90th percentiles across all members, °C.': 'Percentis 10, 50 e 90 entre todos os membros, °C.',
    'GEFS 500 hPa spaghetti heights': 'Alturas spaghetti GEFS a 500 hPa',
    'returns the 500 hPa geopotential height of all 31 members at one forecast hour, the same field used to draw the ensemble spaghetti map in the app.': 'devolve a altura geopotencial a 500 hPa dos 31 membros numa hora de previsão, o mesmo campo usado para desenhar o mapa spaghetti do ensemble na aplicação.',
    'Forecast hour available in the current cycle\'s spaghetti tiles (default ; typically 6–192 in steps of 6). An unsupported hour returns listing the available hours.': 'Hora de previsão disponível nos tiles spaghetti do ciclo atual (por omissão ; normalmente 6–192 em passos de 6). Uma hora não suportada devolve  com a lista das horas disponíveis.',
    'is ordered by ensemble member index and summarises the same values (mean, min, max, p10, p50, p90, standard deviation) in geopotential metres.': 'está ordenada pelo índice do membro do ensemble e  resume os mesmos valores (média, mínimo, máximo, p10, p50, p90, desvio padrão) em metros geopotenciais.',
    'Data cadence & caching.': 'Cadência dos dados e cache.',
    'Profiles and ensemble tiles follow their latest model cycle and are refreshed as new cycles are published. Responses are cached for 5 minutes (), and decoded tiles are cached in worker memory so repeated nearby requests are cheap.': 'Os perfis e tiles do ensemble acompanham o último ciclo do modelo e são atualizados à medida que novos ciclos são publicados. As respostas ficam em cache durante 5 minutos (), e os tiles decodificados são guardados na memória do worker para que pedidos repetidos nas proximidades sejam rápidos.',
    'Experimental model data.': 'Dados experimentais do modelo.',
    'GEFS rain probability and temperature bands are raw ensemble guidance, not calibrated probabilities or an official forecast. Do not use them for safety, aviation, marine or emergency decisions.': 'A probabilidade de chuva e as bandas de temperatura do GEFS são orientação bruta do ensemble, não probabilidades calibradas nem uma previsão oficial. Não as utilizes para decisões de segurança, aviação, navegação ou emergência.',
    'returns the rolling 30-day verification of SkyCAST against raw GFS. Scores are recomputed from stored forecasts and final station observations, and cached for 5 minutes.': 'devolve a verificação móvel de 30 dias do SkyCAST face ao GFS bruto. As pontuações são recalculadas a partir das previsões guardadas e das observações definitivas das estações, e ficam em cache durante 5 minutos.',
    'How scoring works': 'Como é calculada a pontuação',
    'Each issued forecast is saved before its valid hour arrives, then scored against the observed GHCNh temperature once the observation is final (about 3 days later).': 'Cada previsão emitida é guardada antes de chegar a hora válida e depois comparada com a temperatura observada GHCNh assim que a observação é definitiva (cerca de 3 dias depois).',
    'The window is the 30 days ending at (). is the latest local day with scored rows.': 'A janela corresponde aos 30 dias que terminam em ().  é o último dia local com linhas avaliadas.',
    'Until the first observations are old enough, is empty, and are empty arrays, and is .': 'Até que as primeiras observações tenham idade suficiente,  está vazio,  e  são arrays vazios e  é .',
    'Top-level fields': 'Campos de nível superior',
    'Schema version (currently ).': 'Versão do esquema (atualmente ).',
    'UTC timestamp of the verification run.': 'Instante UTC da execução da verificação.',
    'Length of the rolling window ().': 'Duração da janela móvel ().',
    'Last valid date in the window (UTC date).': 'Última data válida na janela (data UTC).',
    'Latest local day with scored rows, or .': 'Último dia local com linhas avaliadas, ou .',
    'Pooled metrics keyed by and ; empty object before scoring starts.': 'Métricas agregadas indexadas por  e ; objeto vazio antes de iniciar a avaliação.',
    'One entry per local day and lead: , plus the metric fields below.': 'Uma entrada por dia local e prazo: , mais os campos de métrica abaixo.',
    'One entry per station and lead: , , plus the metric fields below.': 'Uma entrada por estação e prazo: , , , mais os campos de métrica abaixo.',
    'Number of stored issue days contributing.': 'Número de dias de emissão guardados que contribuem.',
    'object (optional)': 'objeto (opcional)',
    'Rolling 30-day conformal interval stats per lead (, , , , , plus 90 % counterparts , , ). Present once intervals are scored.': 'Estatísticas móveis de 30 dias dos intervalos conformais por prazo (, , , , , mais os equivalentes a 90 % , , ). Presentes quando os intervalos são avaliados.',
    'Metric fields': 'Campos das métricas',
    'Number of hourly forecast-observation pairs.': 'Número de pares horários previsão-observação.',
    'Mean absolute error of raw GFS, °C.': 'Erro absoluto médio do GFS bruto, °C.',
    'Mean absolute error of SkyCAST, °C.': 'Erro absoluto médio do SkyCAST, °C.',
    'Mean signed error (forecast − observed) of GFS, °C.': 'Erro médio com sinal (previsão − observado) do GFS, °C.',
    'Mean signed error of SkyCAST, °C.': 'Erro médio com sinal do SkyCAST, °C.',
    '. Positive means SkyCAST beats raw GFS; is 21 % lower error.': '. Positivo significa que o SkyCAST supera o GFS bruto;  corresponde a 21 % menos erro.',
    'Overall entries only: number of scored days.': 'Apenas entradas globais: número de dias avaliados.',
    'Overall entries only: days where SkyCAST MAE was worse than GFS MAE.': 'Apenas entradas globais: dias em que o MAE do SkyCAST foi pior que o MAE do GFS.',
    'Example response': 'Exemplo de resposta',
    'Before the first observations are scored:': 'Antes de as primeiras observações serem avaliadas:',
    'Once scored, entries look like this (values illustrative):': 'Depois da avaliação, as entradas têm este aspeto (valores ilustrativos):',
    'Reading the scores.': 'Como ler as pontuações.',
    'Lower MAE is better. is the headline number: 0.20 means SkyCAST cut mean absolute error by a fifth compared with raw GFS over the same hours. Check before drawing conclusions — a fresh deployment starts with very few scored rows.': 'MAE mais baixo é melhor.  é o número principal: 0,20 significa que o SkyCAST reduziu o erro absoluto médio em um quinto face ao GFS bruto nas mesmas horas. Verifica  antes de tirar conclusões — uma instalação recente começa com poucas linhas avaliadas.',
    'Predictable failure modes make clients simpler. Every error uses the same JSON envelope and HTTP status code.': 'Modos de falha previsíveis simplificam os clientes. Todos os erros usam o mesmo envelope JSON e código de estado HTTP.',
    'Error envelope': 'Envelope de erro',
    'Status codes': 'Códigos de estado',
    'Status': 'Estado',
    'When it happens': 'Quando acontece',
    'What to do': 'O que fazer',
    'A required parameter is missing, non-numeric or out of range; invalid , or .': 'Falta um parâmetro obrigatório, não é numérico ou está fora do intervalo; ,  ou  inválidos.',
    'Read — it names the parameter and its valid range (or lists available spaghetti hours).': 'Lê  — indica o parâmetro e o intervalo válido (ou lista as horas spaghetti disponíveis).',
    'header missing, malformed, unknown or revoked.': 'cabeçalho em falta, mal formado, desconhecido ou revogado.',
    'Create a key on the Authentication page and send it as .': 'Cria uma chave na página de Autenticação e envia-a como .',
    'Unknown route, unknown calculation name, station id with no forecast, or coordinate outside the GFS/GEFS tile grid.': 'Rota desconhecida, nome de cálculo inválido, id de estação sem previsão ou coordenada fora da grelha de tiles GFS/GEFS.',
    'Check the path against the Endpoint explorer or ; for model data, verify and .': 'Confere o caminho no Explorador de endpoints ou em ; para dados do modelo, verifica  e .',
    'Anything other than (or preflight).': 'Qualquer método que não seja  (ou  de pré-voo).',
    'The API is read-only: use .': 'A API é só de leitura: usa .',
    'Rate limit exceeded for this key or IP.': 'Limite de pedidos excedido para esta chave ou IP.',
    'Wait for seconds (60) before retrying.': 'Espera  segundos (60) antes de tentar novamente.',
    'Upstream forecast, score or model tile data is temporarily unavailable.': 'Os dados de previsão, pontuações ou tiles do modelo estão temporariamente indisponíveis.',
    'Retry later with backoff; the error is not caused by your request.': 'Tenta mais tarde com espera progressiva; o erro não é causado pelo teu pedido.',
    'SkyLab is in lockdown / maintenance.': 'O SkyLab está em bloqueio / manutenção.',
    'Try again once the service is back.': 'Tenta novamente quando o serviço estiver disponível.',
    'Rate limits': 'Limites de pedidos',
    'per API key and per connecting IP.': 'por chave de API e por IP de ligação.',
    '60 requests per minute': '60 pedidos por minuto',
    'Exceeding either limit returns with a header (seconds).': 'Ultrapassar qualquer um dos limites devolve  com um cabeçalho  (segundos).',
    'The description is exempt from the key requirement so clients can discover the API.': 'A descrição  está isenta de chave para que os clientes possam descobrir a API.',
    'For batch work, space requests evenly and honour rather than retrying immediately.': 'Para trabalhos em lote, espaça os pedidos uniformemente e respeita  em vez de repetir de imediato.',
    'Caching': 'Cache',
    'Resource': 'Recurso',
    'Cache-Control': 'Cache-Control',
    'Notes': 'Notas',
    'Deterministic for given inputs; safe to cache for a day.': 'Determinístico para determinadas entradas; seguro guardar em cache durante um dia.',
    'Forecasts, scores, GFS profiles & ensemble': 'Previsões, pontuações, perfis GFS e ensemble',
    'Forecasts change once a day; scores update with verification runs; model data follows the latest GFS/GEFS cycle.': 'As previsões mudam uma vez por dia; as pontuações atualizam-se com as execuções de verificação; os dados do modelo acompanham o último ciclo GFS/GEFS.',
    'OpenAPI description': 'Descrição OpenAPI',
    'Endpoint list, no key required.': 'Lista de endpoints, sem chave.',
    'Errors': 'Erros',
    'Never cache failures.': 'Nunca guardar falhas em cache.',
    'CORS and preflight': 'CORS e pré-voo',
    'Responses include , so browser clients can call the API from any origin. preflight requests return and allow the header. Remember that a key shipped to a browser is public — see .': 'As respostas incluem , pelo que clientes no navegador podem chamar a API a partir de qualquer origem. Os pedidos  de pré-voo devolvem  e permitem o cabeçalho . Lembra-te de que uma chave entregue a um navegador é pública — ver .',
    'Back to': 'Voltar a',
    'The live endpoint list is generated from the OpenAPI description at . Fill in the parameters to build a request, then send it with your key to see the real response.': 'A lista viva de endpoints é gerada a partir da descrição OpenAPI em . Preenche os parâmetros para construir um pedido e envia-o com a tua chave para ver a resposta real.',
    'Key used by “Send request” below': 'Chave usada por “Enviar pedido” abaixo',
    'Kept in memory only — cleared when you reload or close this page. Format: followed by 48 lowercase hex characters — checked in the browser; the API verifies the key on each request. Create or copy a key on the page.': 'Guardada apenas em memória — apagada ao recarregar ou fechar esta página. Formato:  seguido de 48 caracteres hexadecimais minúsculos — verificado no navegador; a API valida a chave em cada pedido. Cria ou copia uma chave na página .',
    'Loading the endpoint list…': 'A carregar a lista de endpoints…',
    "The endpoint list didn’t load (": 'A lista de endpoints não carregou (',
    'Try again': 'Tentar novamente',
    'Send request': 'Enviar pedido',
    'Loading': 'A carregar',
    'Need a key?': 'Precisas de uma chave?',
    'SkyLab API v1 · Documentation': 'SkyLab API v1 · Documentação',
    'SkyLab': 'SkyLab',
    'Endpoints': 'Endpoints',
    'GitHub': 'GitHub',
    'Calculations': 'Cálculos',
    'Thermodynamic helpers evaluated from your inputs': 'Auxiliares termodinâmicos avaliados com os teus valores',
    'SkyCAST forecasts': 'Previsões SkyCAST',
    'Station list and hourly corrected temperatures': 'Lista de estações e temperaturas horárias corrigidas',
    'GFS & ensemble': 'GFS e ensemble',
    'Vertical GFS profiles and 31-member GEFS guidance at any point': 'Perfis verticais GFS e orientação GEFS de 31 membros em qualquer ponto',
    'Verification': 'Verificação',
    'Rolling 30-day scores against raw GFS': 'Pontuações móveis de 30 dias face ao GFS bruto',
    '(optional)': '(opcional)',
    'both': 'ambos',
    'Key format is invalid: expected sky_ followed by 48 lowercase hexadecimal characters.\nThe API still verifies whether the key exists when you send a request.': 'Formato de chave inválido: esperado sky_ seguido de 48 caracteres hexadecimais minúsculos.\nA API continua a verificar se a chave existe quando envias um pedido.',
    'HTTP 401 — the API rejected this key (unknown or revoked).': 'HTTP 401 — a API rejeitou esta chave (desconhecida ou revogada).',
    'Request failed. Check your connection and try again.': 'O pedido falhou. Verifica a ligação e tenta novamente.',
    'Key created. Copy it now — it is shown only once.': 'Chave criada. Copia-a agora — só é mostrada uma vez.',
    'Key revoked.': 'Chave revogada.',
    'Creating…': 'A criar…',
    'Revoking…': 'A revogar…',
    'Revoke': 'Revogar',
    'Confirm revoke': 'Confirmar revogação',
    'Could not reach the key service. Check your connection and try again.': 'Não foi possível contactar o serviço de chaves. Verifica a ligação e tenta novamente.',
    'Couldn’t load your keys: ': 'Não foi possível carregar as tuas chaves: ',
    'To create a key, ': 'Para criar uma chave, ',
    'sign in on SkyLab': 'inicia sessão no SkyLab',
    ', then come back to this page.': ', e regressa a esta página.',
    'Signed in. No keys yet — create your first key below.': 'Sessão iniciada. Ainda sem chaves — cria a tua primeira chave abaixo.',
    'ends in ': 'termina em ',
    ' · created ': ' · criada em ',
    'Signed in. ': 'Sessão iniciada. ',
    ' of 3 keys in use — revoke one to free a slot.': ' de 3 chaves em uso — revoga uma para libertar um lugar.',
    'Your session has ended. Sign in on SkyLab again.': 'A tua sessão terminou. Inicia sessão no SkyLab novamente.',
    '← Previous': '← Anterior',
    'Next →': 'Seguinte →',
    'Translation needs Chrome built-in AI — showing English.': 'A tradução requer a IA integrada do Chrome — a mostrar inglês.',
    'Translation unavailable — showing English.': 'Tradução indisponível — a mostrar inglês.',
    'Translating…': 'A traduzir…',
    'Downloading language pack… ': 'A transferir pacote de idioma… '
  };

  /* Whole-sentence Portuguese entries with ⟦N⟧ placeholders for inline <code> elements. */
  const PT_TPL = {
    'The SkyLab API exposes the same atmospheric calculations, SkyCAST station forecasts and GFS/GEFS model data that power the app, as read-only JSON over HTTPS. Every endpoint is a single ⟦0⟧ request authenticated with your API key.': 'A API do SkyLab disponibiliza os mesmos cálculos atmosféricos, previsões SkyCAST por estação e dados dos modelos GFS/GEFS que alimentam a aplicação, como JSON só de leitura sobre HTTPS. Cada endpoint é um único pedido ⟦0⟧ autenticado com a tua chave de API.',
    'Send the key in the ⟦0⟧ header on every request.': 'Envia a chave no cabeçalho ⟦0⟧ de cada pedido.',
    'Format. Every response is UTF-8 JSON. Requests are ⟦0⟧ only; other methods return ⟦1⟧.': 'Formato. Todas as respostas são JSON em UTF-8. Os pedidos usam apenas ⟦0⟧; outros métodos devolvem ⟦1⟧.',
    'Time. Forecast timestamps are UTC in ISO 8601, for example ⟦0⟧.': 'Hora. Os instantes das previsões estão em UTC no formato ISO 8601, por exemplo ⟦0⟧.',
    'Errors. Failures use one envelope: ⟦0⟧ — see Errors, limits & caching.': 'Erros. As falhas usam um único envelope: ⟦0⟧ — ver Erros, limites e cache.',
    'The API is free, but it is tied to a SkyLab account so usage can be limited fairly. You authenticate every request with an API key in the ⟦0⟧ header.': 'A API é gratuita, mas está associada a uma conta SkyLab para que a utilização possa ser limitada de forma justa. Autenticas cada pedido com uma chave de API no cabeçalho ⟦0⟧.',
    'Pass the key as a request header. Keys start with ⟦0⟧ and are 52 characters long.': 'Passa a chave como cabeçalho do pedido. As chaves começam por ⟦0⟧ e têm 52 caracteres.',
    'Revoking takes effect immediately; requests with that key return ⟦0⟧.': 'A revogação tem efeito imediato; os pedidos com essa chave devolvem ⟦0⟧.',
    'Values outside these ranges return ⟦0⟧ with a message naming the offending parameter.': 'Valores fora destes intervalos devolvem ⟦0⟧ com uma mensagem que indica o parâmetro inválido.',
    'All examples below use ⟦0⟧, ⟦1⟧, ⟦2⟧ and assume the ⟦3⟧ header is set. Prefix every path with the base URL.': 'Todos os exemplos abaixo usam ⟦0⟧, ⟦1⟧, ⟦2⟧ e pressupõem o cabeçalho ⟦3⟧. Antecede cada caminho com a URL base.',
    'Formula⟦0⟧': 'Fórmula⟦0⟧',
    'Source⟦0⟧': 'Fonte⟦0⟧',
    'Partial pressure of water vapour in the air: saturation vapour pressure at ⟦0⟧ scaled by relative humidity.': 'Pressão parcial do vapor de água no ar: pressão de vapor de saturação à temperatura ⟦0⟧ escalada pela humidade relativa.',
    'Mass of water vapour per kilogram of dry air at pressure ⟦0⟧.': 'Massa de vapor de água por quilograma de ar seco à pressão ⟦0⟧.',
    '⟦0⟧ returns the current issue date and every station:': '⟦0⟧ devolve a data de emissão atual e todas as estações:',
    '⟦0⟧, ⟦1⟧, ⟦2⟧, ⟦3⟧ of the station.': '⟦0⟧, ⟦1⟧, ⟦2⟧, ⟦3⟧ da estação.',
    'UTC hour the value applies to, ISO 8601 with ⟦0⟧.': 'Hora UTC a que o valor se aplica, ISO 8601 com ⟦0⟧.',
    '⟦0⟧ = tomorrow (24 h), ⟦1⟧ = day after (48 h).': '⟦0⟧ = amanhã (24 h), ⟦1⟧ = dia seguinte (48 h).',
    'Correction applied (⟦0⟧), °C; ⟦1⟧ when the row falls back to raw GFS.': 'Correção aplicada (⟦0⟧), °C; ⟦1⟧ quando a linha recorre ao GFS bruto.',
    'Fallbacks. Where a station-hour cell has fewer than 10 samples in the 30-day window, ⟦0⟧ equals ⟦1⟧ and ⟦2⟧ is ⟦3⟧.': 'Alternativas. Quando uma célula estação-hora tem menos de 10 amostras na janela de 30 dias, ⟦0⟧ é igual a ⟦1⟧ e ⟦2⟧ é ⟦3⟧.',
    "Point queries against the same binary GFS and GEFS tiles that the SkyLab app decodes in the browser. No tile format knowledge is needed: the worker fetches the current cycle's compressed ⟦0⟧ tiles, bilinearly samples your coordinate and returns plain JSON.": 'Consultas pontuais aos mesmos tiles binários GFS e GEFS que a aplicação SkyLab decodifica no navegador. Não é necessário conhecer o formato dos tiles: o worker obtém os tiles comprimidos ⟦0⟧ do ciclo atual, amostra bilinearmente a tua coordenada e devolve JSON simples.',
    'Both are required on all three endpoints. Values outside these ranges, or a point outside the available tile grid, return ⟦0⟧ or ⟦1⟧.': 'Ambos são obrigatórios nos três endpoints. Valores fora destes intervalos, ou um ponto fora da grelha de tiles disponível, devolvem ⟦0⟧ ou ⟦1⟧.',
    '⟦0⟧ returns a surface analysis plus the pressure levels above it from the latest GFS 0.25° cycle, up to 72 h ahead.': '⟦0⟧ devolve uma análise de superfície mais os níveis de pressão acima dela do último ciclo GFS 0.25°, até 72 h de antecedência.',
    'Forecast hour from the cycle, 0–72 (default ⟦0⟧). Non-integer hours are linearly interpolated between the 6-hourly tile steps; out-of-range hours are clamped to 0 or 72.': 'Hora de previsão a partir do ciclo, 0–72 (por omissão ⟦0⟧). Horas não inteiras são interpoladas linearmente entre os passos de 6 h dos tiles; horas fora do intervalo são limitadas a 0 ou 72.',
    '⟦0⟧ summarises the 31 GEFS 0.5° members as daily rain probability and temperature percentiles, up to 192 h ahead. 6-hourly forecast windows are grouped by the local date of the window centre (≈ ±3 h), so ⟦1⟧ controls where day boundaries fall; the default is ⟦2⟧.': '⟦0⟧ resume os 31 membros do GEFS 0.5° em probabilidade diária de chuva e percentis de temperatura, até 192 h de antecedência. As janelas de previsão de 6 h são agrupadas pela data local do centro da janela (≈ ±3 h), pelo que ⟦1⟧ determina os limites do dia; por omissão é ⟦2⟧.',
    'IANA time zone used to group 6-hourly windows into days (⟦0⟧ when omitted). An invalid zone returns ⟦1⟧.': 'Fuso horário IANA usado para agrupar janelas de 6 h em dias (⟦0⟧ quando omitido). Um fuso inválido devolve ⟦1⟧.',
    'Number of ensemble members (⟦0⟧).': 'Número de membros do ensemble (⟦0⟧).',
    'Daily accumulated precipitation threshold used for the rain chance (⟦0⟧ mm).': 'Limiar de precipitação acumulada diária usado para a probabilidade de chuva (⟦0⟧ mm).',
    'Local date (⟦0⟧) of the grouped windows.': 'Data local (⟦0⟧) das janelas agrupadas.',
    '⟦0⟧ / ⟦1⟧ members with ≥ 1 mm daily total, ⟦2⟧ as a percentage, and a 5 %-step ⟦3⟧ (⟦4⟧ or ⟦5⟧ at the extremes).': '⟦0⟧ / ⟦1⟧ membros com total diário ≥ 1 mm, ⟦2⟧ em percentagem, e uma etiqueta em passos de 5 % ⟦3⟧ (⟦4⟧ ou ⟦5⟧ nos extremos).',
    '⟦0⟧ returns the 500 hPa geopotential height of all 31 members at one forecast hour, the same field used to draw the ensemble spaghetti map in the app.': '⟦0⟧ devolve a altura geopotencial a 500 hPa dos 31 membros numa hora de previsão, o mesmo campo usado para desenhar o mapa spaghetti do ensemble na aplicação.',
    "Forecast hour available in the current cycle's spaghetti tiles (default ⟦0⟧; typically 6–192 in steps of 6). An unsupported hour returns ⟦1⟧ listing the available hours.": 'Hora de previsão disponível nos tiles spaghetti do ciclo atual (por omissão ⟦0⟧; normalmente 6–192 em passos de 6). Uma hora não suportada devolve ⟦1⟧ com a lista das horas disponíveis.',
    '⟦0⟧ is ordered by ensemble member index and ⟦1⟧ summarises the same values (mean, min, max, p10, p50, p90, standard deviation) in geopotential metres.': '⟦0⟧ está ordenada pelo índice do membro do ensemble e ⟦1⟧ resume os mesmos valores (média, mínimo, máximo, p10, p50, p90, desvio padrão) em metros geopotenciais.',
    'Profiles and ensemble tiles follow their latest model cycle and are refreshed as new cycles are published. Responses are cached for 5 minutes (⟦0⟧), and decoded tiles are cached in worker memory so repeated nearby requests are cheap.': 'Os perfis e tiles do ensemble acompanham o último ciclo do modelo e são atualizados à medida que novos ciclos são publicados. As respostas ficam em cache durante 5 minutos (⟦0⟧), e os tiles decodificados são guardados na memória do worker para que pedidos repetidos nas proximidades sejam rápidos.',
    '⟦0⟧ returns the rolling 30-day verification of SkyCAST against raw GFS. Scores are recomputed from stored forecasts and final station observations, and cached for 5 minutes.': '⟦0⟧ devolve a verificação móvel de 30 dias do SkyCAST face ao GFS bruto. As pontuações são recalculadas a partir das previsões guardadas e das observações definitivas das estações, e ficam em cache durante 5 minutos.',
    'The window is the 30 days ending at ⟦0⟧ (⟦1⟧). ⟦2⟧ is the latest local day with scored rows.': 'A janela corresponde aos 30 dias que terminam em ⟦0⟧ (⟦1⟧). ⟦2⟧ é o último dia local com linhas avaliadas.',
    'Until the first observations are old enough, ⟦0⟧ is empty, ⟦1⟧ and ⟦2⟧ are empty arrays, and ⟦3⟧ is ⟦4⟧.': 'Até que as primeiras observações tenham idade suficiente, ⟦0⟧ está vazio, ⟦1⟧ e ⟦2⟧ são arrays vazios e ⟦3⟧ é ⟦4⟧.',
    'Schema version (currently ⟦0⟧).': 'Versão do esquema (atualmente ⟦0⟧).',
    'Length of the rolling window (⟦0⟧).': 'Duração da janela móvel (⟦0⟧).',
    'Latest local day with scored rows, or ⟦0⟧.': 'Último dia local com linhas avaliadas, ou ⟦0⟧.',
    'Pooled metrics keyed by ⟦0⟧ and ⟦1⟧; empty object before scoring starts.': 'Métricas agregadas indexadas por ⟦0⟧ e ⟦1⟧; objeto vazio antes de iniciar a avaliação.',
    'One entry per local day and lead: ⟦0⟧, ⟦1⟧ plus the metric fields below.': 'Uma entrada por dia local e prazo: ⟦0⟧, ⟦1⟧, mais os campos de métrica abaixo.',
    'One entry per station and lead: ⟦0⟧, ⟦1⟧, ⟦2⟧ plus the metric fields below.': 'Uma entrada por estação e prazo: ⟦0⟧, ⟦1⟧, ⟦2⟧, mais os campos de métrica abaixo.',
    'Rolling 30-day conformal interval stats per lead (⟦0⟧, ⟦1⟧, ⟦2⟧, ⟦3⟧, ⟦4⟧, plus 90 % counterparts ⟦5⟧, ⟦6⟧, ⟦7⟧). Present once intervals are scored.': 'Estatísticas móveis de 30 dias dos intervalos conformais por prazo (⟦0⟧, ⟦1⟧, ⟦2⟧, ⟦3⟧, ⟦4⟧, mais os equivalentes a 90 % ⟦5⟧, ⟦6⟧, ⟦7⟧). Presentes quando os intervalos são avaliados.',
    '⟦0⟧. Positive means SkyCAST beats raw GFS; ⟦1⟧ is 21 % lower error.': '⟦0⟧. Positivo significa que o SkyCAST supera o GFS bruto; ⟦1⟧ corresponde a 21 % menos erro.',
    'Lower MAE is better. ⟦0⟧ is the headline number: 0.20 means SkyCAST cut mean absolute error by a fifth compared with raw GFS over the same hours. Check ⟦1⟧ before drawing conclusions — a fresh deployment starts with very few scored rows.': 'MAE mais baixo é melhor. ⟦0⟧ é o número principal: 0,20 significa que o SkyCAST reduziu o erro absoluto médio em um quinto face ao GFS bruto nas mesmas horas. Verifica ⟦1⟧ antes de tirar conclusões — uma instalação recente começa com poucas linhas avaliadas.',
    'A required parameter is missing, non-numeric or out of range; invalid ⟦0⟧, ⟦1⟧ or ⟦2⟧.': 'Falta um parâmetro obrigatório, não é numérico ou está fora do intervalo; ⟦0⟧, ⟦1⟧ ou ⟦2⟧ inválidos.',
    'Read ⟦0⟧ — it names the parameter and its valid range (or lists available spaghetti hours).': 'Lê ⟦0⟧ — indica o parâmetro e o intervalo válido (ou lista as horas spaghetti disponíveis).',
    '⟦0⟧ header missing, malformed, unknown or revoked.': 'cabeçalho ⟦0⟧ em falta, mal formado, desconhecido ou revogado.',
    'Create a key on the Authentication page and send it as ⟦0⟧.': 'Cria uma chave na página de Autenticação e envia-a como ⟦0⟧.',
    'Check the path against the Endpoint explorer or ⟦0⟧; for model data, verify ⟦1⟧ and ⟦2⟧.': 'Confere o caminho no Explorador de endpoints ou em ⟦0⟧; para dados do modelo, verifica ⟦1⟧ e ⟦2⟧.',
    'Anything other than ⟦0⟧ (or ⟦1⟧ preflight).': 'Qualquer método que não seja ⟦0⟧ (ou ⟦1⟧ de pré-voo).',
    'The API is read-only: use ⟦0⟧.': 'A API é só de leitura: usa ⟦0⟧.',
    'Wait for ⟦0⟧ seconds (60) before retrying.': 'Espera ⟦0⟧ segundos (60) antes de tentar novamente.',
    'Exceeding either limit returns ⟦0⟧ with a ⟦1⟧ header (seconds).': 'Ultrapassar qualquer um dos limites devolve ⟦0⟧ com um cabeçalho ⟦1⟧ (segundos).',
    'The ⟦0⟧ description is exempt from the key requirement so clients can discover the API.': 'A descrição ⟦0⟧ está isenta de chave para que os clientes possam descobrir a API.',
    'For batch work, space requests evenly and honour ⟦0⟧ rather than retrying immediately.': 'Para trabalhos em lote, espaça os pedidos uniformemente e respeita ⟦0⟧ em vez de repetir de imediato.',
    'Responses include ⟦0⟧, so browser clients can call the API from any origin. ⟦1⟧ preflight requests return ⟦2⟧ and allow the ⟦3⟧ header. Remember that a key shipped to a browser is public — see Authentication & keys.': 'As respostas incluem ⟦0⟧, pelo que clientes no navegador podem chamar a API a partir de qualquer origem. Os pedidos ⟦1⟧ de pré-voo devolvem ⟦2⟧ e permitem o cabeçalho ⟦3⟧. Lembra-te de que uma chave entregue a um navegador é pública — ver Autenticação e chaves.',
    'The live endpoint list is generated from the OpenAPI description at ⟦0⟧. Fill in the parameters to build a request, then send it with your key to see the real response.': 'A lista viva de endpoints é gerada a partir da descrição OpenAPI em ⟦0⟧. Preenche os parâmetros para construir um pedido e envia-o com a tua chave para ver a resposta real.',
    'Kept in memory only — cleared when you reload or close this page. Format: ⟦0⟧ followed by 48 lowercase hex characters — checked in the browser; the API verifies the key on each request. Create or copy a key on the Authentication & keys page.': 'Guardada apenas em memória — apagada ao recarregar ou fechar esta página. Formato: ⟦0⟧ seguido de 48 caracteres hexadecimais minúsculos — verificado no navegador; a API valida a chave em cada pedido. Cria ou copia uma chave na página Autenticação e chaves.'
  };

  const DICT = { pt: { ...PT, ...PT_TPL } };

  /* ---- storage & state ---- */
  function readJSON(key) { try { const v = JSON.parse(localStorage.getItem(key)); return v; } catch { return null; } }
  function loadCache() { const c = readJSON(CACHE_KEY); return c && typeof c === 'object' ? c : {}; }
  function saveCache() {
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(cache)); }
    catch { cache = {}; }   // storage full or blocked: stay in memory only
  }
  let cache = loadCache();
  let current = 'en';
  let translator = null, translatorLang = null, translatorBusy = null;
  const orig = new WeakMap();      // text node -> original English text
  const origAttr = new WeakMap();  // element -> { attr: original English text }
  const SKIP_RE = /^(?:[\d\s.,:;+\-−/%=()°*·|<>~^]+|[a-z]+(?:_[A-Za-z0-9]+)+|https?:\/\/\S+|[-+]?\d+(?:\.\d+)?)$/;
  const NO_TRANSLATE = new Set(['string', 'integer', 'number', 'object', 'array', 'boolean', 'null', 'GET', 'OK', 'UTC', 'IANA', 'CORS', 'OpenAPI', 'SHA-256', 'Cache-Control', 'X-API-Key', 'curl', 'JSON', 'GitHub', 'SkyLab', 'SkyCAST', 'GFS', 'GEFS', 'NOAA', 'NCEP', 'IPMA', 'GHCNh', 'Open-Meteo', 'Magnus', 'Espy', 'Stull', 'Bolton', 'UTC date', 'id', 'n', 'mae_gfs', 'mae_skylab']);
  const HAS_WORD = /[A-Za-zÀ-ÿ]{2,}/;

  function norm(s) { return String(s).replace(/\s+/g, ' ').trim(); }
  function shouldTranslate(s) {
    const t = norm(s);
    if (!t || !HAS_WORD.test(t)) return false;
    if (SKIP_RE.test(t) || NO_TRANSLATE.has(t)) return false;
    return true;
  }

  function status(text) {
    const el = document.getElementById('langStatus');
    if (el) el.textContent = text || '';
  }

  /* ---- Chrome built-in Translator API (on-device language packs) ---- */
  async function getTranslator(lang) {
    if (translator && translatorLang === lang) return translator;
    if (translatorBusy) return translatorBusy;
    translatorBusy = (async () => {
      if (!('Translator' in self) || lang === 'en') return null;
      const opts = { sourceLanguage: 'en', targetLanguage: lang };
      let avail;
      try { avail = await Translator.availability(opts); } catch { return null; }
      if (avail === 'unavailable') return null;
      try {
        const made = await Promise.race([
          Translator.create({
            ...opts,
            monitor(m) {
              m.addEventListener('downloadprogress', e => {
                status('Downloading language pack… ' + Math.round((e.loaded || 0) * 100) + '%');
              });
            }
          }),
          new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 30000))
        ]);
        translator = made;
        translatorLang = lang;
        return made;
      } catch { return null; }
    })().finally(() => { translatorBusy = null; });
    return translatorBusy;
  }

  async function translateText(text, lang, tr) {
    const key = norm(text);
    if (!shouldTranslate(key)) return text;
    if (lang === 'en') return orig.get(text) ?? text;
    const bucket = cache[lang] || (cache[lang] = {});
    if (Object.hasOwn(bucket, key)) return bucket[key];
    if (DICT[lang] && Object.hasOwn(DICT[lang], key)) { bucket[key] = DICT[lang][key]; return bucket[key]; }
    if (tr === undefined) tr = await getTranslator(lang);   // PT dictionary misses only
    if (!tr) return null;
    try {
      const out = norm(await tr.translate(key));
      if (out && out !== key) { bucket[key] = out; saveCache(); return out; }
      return null;
    } catch { return null; }
  }

  /* ---- Element-template walker: whole sentences, inline <code> protected by ⟦N⟧ ---- */
  const BLOCK_SEL = 'h1,h2,h3,h4,p,li,td,th,dt,dd,summary,option,label,button,span,b,strong,small';
  const CONTAINER_SEL = 'h1,h2,h3,h4,p,li,td,th,dt,dd,summary,option,label';
  const origHTML = new WeakMap();
  const origTpl = new WeakMap();
  const appliedTpl = new WeakMap();
  const decoder = document.createElement('textarea');
  const decodeEntities = s => { decoder.innerHTML = s; return decoder.value; };

  function templateOf(html) {
    const codes = [];
    const plain = html
      .replace(/<(code|pre)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_, t, inner) => '⟦' + (codes.push(inner) - 1) + '⟧')
      .replace(/<[^>]+>/g, '');
    return { tpl: norm(decodeEntities(plain)), codes };
  }

  function restoreTemplate(el, tpl, codes) {
    const frag = document.createDocumentFragment();
    const re = /⟦(\d+)⟧/g;
    let last = 0, m;
    while ((m = re.exec(tpl))) {
      if (m.index > last) frag.append(document.createTextNode(tpl.slice(last, m.index)));
      const i = +m[1];
      if (i < codes.length) {
        const c = document.createElement('code');
        c.innerHTML = codes[i];
        frag.append(c);
      }
      last = re.lastIndex;
    }
    if (last < tpl.length) frag.append(document.createTextNode(tpl.slice(last)));
    el.replaceChildren(frag);
    appliedTpl.set(el, templateOf(el.innerHTML).tpl);
  }

  function translatableEls(root) {
    const out = [];
    for (const el of root.querySelectorAll(BLOCK_SEL)) {
      if (el.closest('.lang-chips, #langStatus, code, pre, svg, noscript')) continue;
      if (el.querySelector(CONTAINER_SEL + ', pre, svg')) continue;
      if (out.some(p => p.contains(el))) continue;
      out.push(el);
    }
    return out;
  }

  async function translateRoot(root, lang) {
    const els = translatableEls(root);
    const attrEls = [...root.querySelectorAll('[' + ATTRS.join('],[') + ']')];
    const dict = DICT[lang];
    const bucket = cache[lang] || (cache[lang] = {});
    const items = [], pending = [], pendingAttr = [];
    if (lang !== 'en') status(dict ? 'A traduzir…' : 'Translating…');

    /* Pass 1 — dictionary + cache: instant, offline, never blocks on a model. */
    for (const el of els) {
      const html = el.innerHTML;
      const { tpl, codes } = templateOf(html);
      if (!origHTML.has(el) || (tpl !== appliedTpl.get(el) && !codes.length)) {
        origHTML.set(el, html);
        origTpl.set(el, tpl);
      }
      const base = origTpl.get(el);
      const baseCodes = templateOf(origHTML.get(el)).codes;
      const hit = lang === 'en' ? base
        : Object.hasOwn(bucket, base) ? bucket[base]
        : dict && Object.hasOwn(dict, base) ? dict[base] : null;
      if (hit != null) {
        restoreTemplate(el, hit, baseCodes);
        if (lang !== 'en') { bucket[base] = hit; appliedTpl.set(el, hit); }
      } else if (!shouldTranslate(base)) {
        if (lang === 'en') restoreTemplate(el, base, baseCodes);
      } else {
        items.push([el, base, baseCodes]);
      }
    }
    for (const el of attrEls) {
      let map = origAttr.get(el);
      if (!map) { map = {}; origAttr.set(el, map); }
      for (const a of ATTRS) {
        if (!el.hasAttribute(a)) continue;
        if (!Object.hasOwn(map, a)) map[a] = el.getAttribute(a);
        const key = norm(map[a]);
        const hit = lang === 'en' ? key
          : Object.hasOwn(bucket, key) ? bucket[key]
          : dict && Object.hasOwn(dict, key) ? dict[key] : null;
        if (hit != null) el.setAttribute(a, hit);
        else if (shouldTranslate(key)) pendingAttr.push([el, a, key]);
        else el.setAttribute(a, map[a]);
      }
    }

    /* Pass 2 — Chrome's on-device Translator for anything the dictionary doesn't cover. */
    let tr = null;
    if (lang !== 'en' && (items.length || pendingAttr.length)) tr = await getTranslator(lang);
    if (tr) {
      const one = async key => {
        try {
          const out = norm(await tr.translate(key));
          if (out && out !== key) { bucket[key] = out; return out; }
        } catch { /* keep English */ }
        return null;
      };
      for (const [el, key, codes] of items) {
        const out = await one(key);
        if (!out) continue;
        const tokens = key.match(/⟦\d+⟧/g) || [];
        const kept = tokens.filter(t => out.includes(t));
        if (kept.length !== tokens.length) continue;   // model mangled placeholders: keep English
        restoreTemplate(el, out, codes);
      }
      for (const [el, a, key] of pendingAttr) { const out = await one(key); if (out) el.setAttribute(a, out); }
      saveCache();
    }
    const fallbackMsg = dict
      ? 'A tradução requer a IA integrada do Chrome — a mostrar inglês.'
      : 'Translation needs Chrome built-in AI — showing English.';
    status(lang !== 'en' && !dict && !tr ? fallbackMsg : '');
    return !!dict || !!tr;
  }

  async function applyLang(code, announce = true) {
    if (!BY_CODE[code]) return;
    current = code;
    document.documentElement.lang = code;
    try { localStorage.setItem(PREF_KEY, JSON.stringify(code)); } catch { /* private mode */ }
    document.querySelectorAll('.lang-chip').forEach(b => {
      const on = b.dataset.lang === code;
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      b.title = BY_CODE[b.dataset.lang].name + (on ? ' · active' : '');
    });
    if (announce && code !== 'en') status('Translating…');
    const ok = await translateRoot(document.body, code);
    if (announce && code !== 'en' && ok) status('');
    if (typeof window.apiAfterTranslate === 'function') window.apiAfterTranslate(code);
  }

  /* ---- chips ---- */
  function renderChips() {
    const box = document.getElementById('langChips');
    if (!box) return;
    box.replaceChildren(...LANGS.map(l => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'lang-chip';
      b.dataset.lang = l.code;
      b.style.setProperty('--tint', l.tint);
      b.textContent = l.tag;
      b.title = l.name;
      b.setAttribute('aria-label', l.name);
      b.setAttribute('aria-pressed', 'false');
      b.addEventListener('click', () => applyLang(l.code));
      return b;
    }));
  }

  function detect() {
    const saved = readJSON(PREF_KEY);
    if (typeof saved === 'string' && BY_CODE[saved]) return saved;
    const nav = (navigator.language || '').toLowerCase().split('-')[0];
    if (BY_CODE[nav]) return nav;
    return 'en';
  }

  /* Public hooks used by api-docs.js after dynamic renders. */
  window.apiTranslate = function (root) {
    if (current === 'en' || !root) return;
    translateRoot(root, current);
  };
  window.apiTranslateText = function (s) { return translateText(s, current, undefined); };
  window.apiLang = () => current;
  window.apiI18nReady = (async () => {
    renderChips();
    current = detect();
    if (current !== 'en') await applyLang(current, false);
  })();
})();
