/* SkyLab API docs · multilingual layer
   Hand-authored European Portuguese dictionary + static per-language dictionaries
   (i18n/api/<lang>.json) for the other curated languages, with the SkyLab worker
   translation endpoint as a fallback for dynamic strings.
   Whole sentences are translated as units with {{n}} placeholders for inline
   elements, so links, bold and inline <code> are preserved and never rewritten. */
(function () {
  'use strict';

  const LANGS = [
    { code: 'en', tag: 'EN', name: 'English', mix: 10 },
    { code: 'pt', tag: 'PT', name: 'Português', mix: 18 },
    { code: 'ru', tag: 'RU', name: 'Русский', mix: 24 },
    { code: 'es', tag: 'ES', name: 'Español', mix: 14 },
    { code: 'fr', tag: 'FR', name: 'Français', mix: 20 },
    { code: 'de', tag: 'DE', name: 'Deutsch', mix: 26 },
    { code: 'it', tag: 'IT', name: 'Italiano', mix: 12 },
    { code: 'nl', tag: 'NL', name: 'Nederlands', mix: 22 },
    { code: 'pl', tag: 'PL', name: 'Polski', mix: 16 },
    { code: 'tr', tag: 'TR', name: 'Türkçe', mix: 28 },
    { code: 'ja', tag: 'JA', name: '日本語', mix: 20 },
    { code: 'zh', tag: 'ZH', name: '中文', mix: 14 }
  ];
  const BY_CODE = Object.fromEntries(LANGS.map(l => [l.code, l]));
  const CACHE_KEY = 'skylab_api_i18n_v11';
  const PREF_KEY = 'skylab_api_lang';
  const TRANSLATE_URL = 'https://aged-mountain-a883.lourencoalvesfonseca2011.workers.dev/api/translate';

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

  /* Fragment-level European Portuguese for text nodes split by inline <code>/<a> tags. */
  const PT_FRAG = {
    'The SkyLab API exposes the same atmospheric calculations, SkyCAST station forecasts and GFS/GEFS model data that power the app, as read-only JSON over HTTPS. Every endpoint is a single': 'A API do SkyLab disponibiliza os mesmos cálculos atmosféricos, previsões SkyCAST por estação e dados dos modelos GFS/GEFS que alimentam a aplicação, como JSON só de leitura sobre HTTPS. Cada endpoint é um único',
    'request authenticated with your API key.': 'pedido autenticado com a tua chave de API.',
    'GFS profiles & GEFS ensemble': 'Perfis GFS e ensemble GEFS',
    'Sign in on SkyLab, open': 'Inicia sessão no SkyLab, abre',
    ', and create a key. It is shown once.': ' e cria uma chave. Esta é mostrada uma única vez.',
    'in the': 'no',
    'header on every request.': 'cabeçalho de cada pedido.',
    'Every response is UTF-8 JSON. Requests are': 'Todas as respostas são JSON em UTF-8. Os pedidos usam apenas',
    'only; other methods return': '; outros métodos devolvem',
    'Forecast timestamps are UTC in ISO 8601, for example': 'Os instantes das previsões estão em UTC no formato ISO 8601, por exemplo',
    'Failures use one envelope:': 'As falhas usam um único envelope:',
    '— see': '— ver',
    'The API is free, but it is tied to a SkyLab account so usage can be limited fairly. You authenticate every request with an API key in the': 'A API é gratuita, mas está associada a uma conta SkyLab para que a utilização possa ser limitada de forma justa. Autenticas cada pedido com uma chave de API no',
    'header.': 'cabeçalho.',
    'Pass the key as a request header. Keys start with': 'Passa a chave como cabeçalho do pedido. As chaves começam por',
    'and are 52 characters long.': 'e têm 52 caracteres.',
    'Revoking takes effect immediately; requests with that key return': 'A revogação tem efeito imediato; os pedidos com essa chave devolvem',
    '−80 to 60': '−80 a 60',
    '1 to 100': '1 a 100',
    '300 to 1100': '300 a 1100',
    'Values outside these ranges return': 'Valores fora destes intervalos devolvem',
    'with a message naming the offending parameter.': 'com uma mensagem que indica o parâmetro inválido.',
    'All examples below use': 'Todos os exemplos abaixo usam',
    'and assume the': 'e pressupõem o',
    'header is set. Prefix every path with the base URL.': 'cabeçalho está definido. Antecede cada caminho com a URL base.',
    'Partial pressure of water vapour in the air: saturation vapour pressure at': 'Pressão parcial do vapor de água no ar: pressão de vapor de saturação à temperatura',
    'scaled by relative humidity.': 'escalada pela humidade relativa.',
    'Mass of water vapour per kilogram of dry air at pressure': 'Massa de vapor de água por quilograma de ar seco à pressão',
    'The same calculations are available interactively in the': 'Os mesmos cálculos estão disponíveis de forma interativa no',
    ', which builds the request for you.': ', que constrói o pedido por ti.',
    'is tomorrow (24 hourly rows),': 'é amanhã (24 linhas horárias),',
    'is the day after (24 rows). Omit': 'é o dia seguinte (24 linhas). Omite',
    'to get both days (48 rows).': 'para obter os dois dias (48 linhas).',
    'UTC hour the value applies to, ISO 8601 with': 'Hora UTC a que o valor se aplica, ISO 8601 com',
    '= tomorrow (24 h),': '= amanhã (24 h),',
    '= day after (48 h).': '= dia seguinte (48 h).',
    'Correction applied (': 'Correção aplicada (',
    'when the row falls back to raw GFS.': 'quando a linha recorre ao GFS bruto.',
    'Where a station-hour cell has fewer than 10 samples in the 30-day window,': 'Quando uma célula estação-hora tem menos de 10 amostras na janela de 30 dias,',
    'equals': 'é igual a',
    'and': 'e',
    'is': 'é',
    'Verification uses NOAA GHCNh hourly observations, which arrive about three days late — see': 'A verificação utiliza observações horárias NOAA GHCNh, que chegam cerca de três dias atrasadas — ver',
    "Point queries against the same binary GFS and GEFS tiles that the SkyLab app decodes in the browser. No tile format knowledge is needed: the worker fetches the current cycle's compressed": 'Consultas pontuais aos mesmos tiles binários GFS e GEFS que a aplicação SkyLab decodifica no navegador. Não é necessário conhecer o formato dos tiles: o worker obtém os tiles comprimidos',
    'tiles, bilinearly samples your coordinate and returns plain JSON.': 'do ciclo atual, amostra bilinearmente a tua coordenada e devolve JSON simples.',
    '−90 to 90': '−90 a 90',
    '−180 to 180': '−180 a 180',
    'Both are required on all three endpoints. Values outside these ranges, or a point outside the available tile grid, return': 'Ambos são obrigatórios nos três endpoints. Valores fora destes intervalos, ou um ponto fora da grelha de tiles disponível, devolvem',
    'or': 'ou',
    'Forecast hour from the cycle, 0–72 (default': 'Hora de previsão a partir do ciclo, 0–72 (por omissão',
    '). Non-integer hours are linearly interpolated between the 6-hourly tile steps; out-of-range hours are clamped to 0 or 72.': '). Horas não inteiras são interpoladas linearmente entre os passos de 6 h dos tiles; horas fora do intervalo são limitadas a 0 ou 72.',
    '%, g/kg': '%, g/kg',
    'summarises the 31 GEFS 0.5° members as daily rain probability and temperature percentiles, up to 192 h ahead. 6-hourly forecast windows are grouped by the local date of the window centre (≈ ±3 h), so': 'resume os 31 membros do GEFS 0.5° em probabilidade diária de chuva e percentis de temperatura, até 192 h de antecedência. As janelas de previsão de 6 h são agrupadas pela data local do centro da janela (≈ ±3 h), pelo que',
    'controls where day boundaries fall; the default is': 'determina os limites do dia; por omissão é',
    'IANA time zone used to group 6-hourly windows into days (': 'Fuso horário IANA usado para agrupar janelas de 6 h em dias (',
    'when omitted). An invalid zone returns': 'quando omitido). Um fuso inválido devolve',
    'Number of ensemble members (': 'Número de membros do ensemble (',
    'Daily accumulated precipitation threshold used for the rain chance (': 'Limiar de precipitação acumulada diária usado para a probabilidade de chuva (',
    'mm).': 'mm).',
    'Local date (': 'Data local (',
    ') of the grouped windows.': ') das janelas agrupadas.',
    'members with ≥ 1 mm daily total,': 'membros com total diário ≥ 1 mm,',
    'as a percentage, and a 5 %-step': 'em percentagem, e uma etiqueta em passos de 5 %',
    'at the extremes).': 'nos extremos).',
    "Forecast hour available in the current cycle's spaghetti tiles (default": 'Hora de previsão disponível nos tiles spaghetti do ciclo atual (por omissão',
    '; typically 6–192 in steps of 6). An unsupported hour returns': '; normalmente 6–192 em passos de 6). Uma hora não suportada devolve',
    'listing the available hours.': 'com a lista das horas disponíveis.',
    'is ordered by ensemble member index and': 'está ordenada pelo índice do membro do ensemble e',
    'summarises the same values (mean, min, max, p10, p50, p90, standard deviation) in geopotential metres.': 'resume os mesmos valores (média, mínimo, máximo, p10, p50, p90, desvio padrão) em metros geopotenciais.',
    'Profiles and ensemble tiles follow their latest model cycle and are refreshed as new cycles are published. Responses are cached for 5 minutes (': 'Os perfis e tiles do ensemble acompanham o último ciclo do modelo e são atualizados à medida que novos ciclos são publicados. As respostas ficam em cache durante 5 minutos (',
    '), and decoded tiles are cached in worker memory so repeated nearby requests are cheap.': '), e os tiles decodificados são guardados na memória do worker para que pedidos repetidos nas proximidades sejam rápidos.',
    'The window is the 30 days ending at': 'A janela corresponde aos 30 dias que terminam em',
    'is the latest local day with scored rows.': 'é o último dia local com linhas avaliadas.',
    'Until the first observations are old enough,': 'Até que as primeiras observações tenham idade suficiente,',
    'is empty,': 'está vazio,',
    'are empty arrays, and': 'são arrays vazios e',
    'Schema version (currently': 'Versão do esquema (atualmente',
    'Length of the rolling window (': 'Duração da janela móvel (',
    'string | null': 'string | null',
    'Latest local day with scored rows, or': 'Último dia local com linhas avaliadas, ou',
    'Pooled metrics keyed by': 'Métricas agregadas indexadas por',
    '; empty object before scoring starts.': '; objeto vazio antes de iniciar a avaliação.',
    'One entry per local day and lead:': 'Uma entrada por dia local e prazo:',
    'plus the metric fields below.': 'mais os campos de métrica abaixo.',
    'One entry per station and lead:': 'Uma entrada por estação e prazo:',
    'Rolling 30-day conformal interval stats per lead (': 'Estatísticas móveis de 30 dias dos intervalos conformais por prazo (',
    ', plus 90 % counterparts': ', mais os equivalentes a 90 %',
    '). Present once intervals are scored.': '). Presentes quando os intervalos são avaliados.',
    '. Positive means SkyCAST beats raw GFS;': '. Positivo significa que o SkyCAST supera o GFS bruto;',
    'is 21 % lower error.': 'corresponde a 21 % menos erro.',
    'Lower MAE is better.': 'MAE mais baixo é melhor.',
    'is the headline number: 0.20 means SkyCAST cut mean absolute error by a fifth compared with raw GFS over the same hours. Check': 'é o número principal: 0,20 significa que o SkyCAST reduziu o erro absoluto médio em um quinto face ao GFS bruto nas mesmas horas. Verifica',
    'before drawing conclusions — a fresh deployment starts with very few scored rows.': 'antes de tirar conclusões — uma instalação recente começa com poucas linhas avaliadas.',
    'A required parameter is missing, non-numeric or out of range; invalid': 'Falta um parâmetro obrigatório, não é numérico ou está fora do intervalo;',
    'Read': 'Lê',
    '— it names the parameter and its valid range (or lists available spaghetti hours).': '— indica o parâmetro e o intervalo válido (ou lista as horas spaghetti disponíveis).',
    'Create a key on the Authentication page and send it as': 'Cria uma chave na página de Autenticação e envia-a como',
    'Check the path against the Endpoint explorer or': 'Confere o caminho no Explorador de endpoints ou em',
    '; for model data, verify': '; para dados do modelo, verifica',
    'Anything other than': 'Qualquer método que não seja',
    '(or': '(ou',
    'preflight).': 'de pré-voo).',
    'The API is read-only: use': 'A API é só de leitura: usa',
    'Wait for': 'Espera',
    'seconds (60) before retrying.': 'segundos (60) antes de tentar novamente.',
    'Exceeding either limit returns': 'Ultrapassar qualquer um dos limites devolve',
    'with a': 'com um',
    'header (seconds).': 'cabeçalho (segundos).',
    'The': 'A',
    'description is exempt from the key requirement so clients can discover the API.': 'descrição está isenta de chave para que os clientes possam descobrir a API.',
    'For batch work, space requests evenly and honour': 'Para trabalhos em lote, espaça os pedidos uniformemente e respeita',
    'rather than retrying immediately.': 'em vez de repetir de imediato.',
    'Responses include': 'As respostas incluem',
    ', so browser clients can call the API from any origin.': ', pelo que clientes no navegador podem chamar a API a partir de qualquer origem.',
    'preflight requests return': 'pedidos de pré-voo devolvem',
    'and allow the': 'e permitem o',
    'header. Remember that a key shipped to a browser is public — see': 'cabeçalho. Lembra-te de que uma chave entregue a um navegador é pública — ver',
    'The live endpoint list is generated from the OpenAPI description at': 'A lista viva de endpoints é gerada a partir da descrição OpenAPI em',
    '. Fill in the parameters to build a request, then send it with your key to see the real response.': '. Preenche os parâmetros para construir um pedido e envia-o com a tua chave para ver a resposta real.',
    'Kept in memory only — cleared when you reload or close this page. Format:': 'Guardada apenas em memória — apagada ao recarregar ou fechar esta página. Formato:',
    'followed by 48 lowercase hex characters — checked in the browser; the API verifies the key on each request. Create or copy a key on the': 'seguido de 48 caracteres hexadecimais minúsculos — verificado no navegador; a API valida a chave em cada pedido. Cria ou copia uma chave na página',
    'page.': 'página.',
    '1 = tomorrow, 2 = the day after': '1 = amanhã, 2 = dia seguinte',
    'Humid air density. Result in kg/m³.': 'Densidade do ar húmido. Resultado em kg/m³.',
    'Dew point (Magnus). Result in °C.': 'Ponto de orvalho (Magnus). Resultado em °C.',
    'Cloud base height (Espy), above ground. Result in m.': 'Altura da base das nuvens (Espy), acima do solo. Resultado em m.',
    'Wet-bulb temperature (Stull 2011; RH 5–99 %, −20 to 50 °C). Result in °C.': 'Temperatura de bulbo húmido (Stull 2011; HR 5–99 %, −20 a 50 °C). Resultado em °C.',
    'Vapour pressure. Result in hPa.': 'Pressão de vapor. Resultado em hPa.',
    'Mixing ratio. Result in g/kg.': 'Razão de mistura. Resultado em g/kg.',
    'Potential temperature. Result in K.': 'Temperatura potencial. Resultado em K.',
    'Equivalent potential temperature (Bolton 1980). Result in K.': 'Temperatura potencial equivalente (Bolton 1980). Resultado em K.',
    'Hourly SkyCAST temperature for one station (times in UTC).': 'Temperatura horária SkyCAST para uma estação (horas em UTC).',
    'SkyCAST stations with a current forecast.': 'Estações SkyCAST com previsão atual.',
    'SkyCAST and GFS verification over the last 30 days.': 'Verificação do SkyCAST e do GFS nos últimos 30 dias.',
    'Station id from /forecast/stations': 'ID da estação de /forecast/stations',
    'Latitude in degrees': 'Latitude em graus',
    'Longitude in degrees': 'Longitude em graus',
    'Forecast hour from the cycle, 0–72 (default 0; interpolated between 6-hour steps)': 'Hora de previsão a partir do ciclo, 0–72 (por omissão 0; interpolada entre passos de 6 h)',
    'Forecast hour from the cycle, 6–192 in steps of 6 (default 24)': 'Hora de previsão a partir do ciclo, 6–192 em passos de 6 (por omissão 24)',
    'IANA time zone for daily grouping (default UTC)': 'Fuso horário IANA para agrupamento diário (por omissão UTC)',
    'Vertical GFS profile at a point: surface plus 7 pressure levels (925–200 hPa), up to 72 h ahead.': 'Perfil vertical GFS num ponto: superfície mais 7 níveis de pressão (925–200 hPa), até 72 h de antecedência.',
    'GEFS 31-member daily summary at a point: chance of rain (≥ 1 mm daily total) and TMAX/TMIN percentiles, up to 192 h ahead.': 'Resumo diário do GEFS de 31 membros num ponto: probabilidade de chuva (≥ 1 mm total diário) e percentis TMAX/TMIN, até 192 h de antecedência.',
    'GEFS 31-member 500 hPa geopotential height at a point for one forecast hour.': 'Altura geopotencial a 500 hPa do GEFS de 31 membros num ponto para uma hora de previsão.',
    'Documentation pages': 'Páginas de documentação',
    'Page navigation': 'Navegação entre páginas',
    'Footer': 'Rodapé',
    'My weather station': 'O meu posto meteorológico',
    'Key service not found — the SkyLab worker with /api/keys has not been deployed yet.': 'Serviço de chaves não encontrado — o worker SkyLab com /api/keys ainda não foi implantado.',
    'This page must be opened from the SkyLab site (origin not allowed).': 'Esta página tem de ser aberta a partir do site SkyLab (origem não permitida).',
    'Too many key requests. Wait a minute and try again.': 'Demasiados pedidos de chaves. Espera um minuto e tenta novamente.',
    'Some text could not be translated — showing English.': 'Alguns textos não puderam ser traduzidos — a mostrar inglês.',
    'sky_ followed by 48 lowercase hexadecimal characters': 'sky_ seguido de 48 caracteres hexadecimais minúsculos',
    'ends in': 'termina em',
    '· created': '· criada em',
    'of 3 keys in use — revoke one to free a slot.': 'de 3 chaves em uso — revoga uma para libertar um lugar.',
    'Couldn’t load your keys:': 'Não foi possível carregar as tuas chaves:',
    'The endpoint list didn’t load (': 'A lista de endpoints não carregou (',
    ').': ').',
    '(optional)': '(opcional)'
  };

  const normKey = s => String(s).replace(/\s+/g, ' ').trim();
  const normalizeDict = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [normKey(k), v]));
  const DICT = { pt: normalizeDict({ ...PT, ...PT_FRAG }) };
  const DICT_BASE = 'i18n/api/';

  /* ---- storage & state ---- */
  function readJSON(key) { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } }
  function loadCache() { const c = readJSON(CACHE_KEY); return c && typeof c === 'object' ? c : {}; }
  let saveTimer = 0;
  function saveCache() {
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
      saveTimer = 0;
      try { localStorage.setItem(CACHE_KEY, JSON.stringify(cache)); } catch { /* storage full or blocked */ }
    }, 150);
  }
  let cache = loadCache();
  let current = 'en';
  let langSeq = 0;
  let queue = Promise.resolve();
  let langAbort = null;
  const records = [];          // translated runs, in document order
  const attrRecords = [];      // translated attributes
  const translatedNodes = new WeakSet();
  const translatedAttrs = new WeakMap();  // el -> Set(attr)
  const dictCache = {};        // lang -> { template: translation }
  const dictPromises = {};

  const SKIP_TAGS = /^(CODE|PRE|SVG|SCRIPT|STYLE|NOSCRIPT|TEXTAREA|KBD|SAMP|VAR)$/;
  const SKIP_BLOCK_TAGS = /^(PRE|SVG|SCRIPT|STYLE|NOSCRIPT|TEXTAREA)$/;
  const FORMAT_TAGS = new Set(['A', 'STRONG', 'B', 'EM', 'I', 'SPAN', 'SMALL', 'SUP', 'SUB', 'U', 'MARK', 'ABBR', 'TIME', 'S', 'Q', 'CITE', 'DEL', 'INS']);
  const BLOCK_TAGS = new Set(['ADDRESS', 'ARTICLE', 'ASIDE', 'BLOCKQUOTE', 'BUTTON', 'DD', 'DETAILS', 'DIALOG', 'DIV', 'DL', 'DT', 'FIELDSET', 'FIGCAPTION', 'FIGURE', 'FOOTER', 'FORM', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HEADER', 'HGROUP', 'HR', 'LABEL', 'LI', 'MAIN', 'NAV', 'OL', 'OPTION', 'P', 'PRE', 'SECTION', 'SELECT', 'SUMMARY', 'TABLE', 'TBODY', 'TD', 'TFOOT', 'TH', 'THEAD', 'TR', 'UL']);
  const BLOCKISH_SEL = '.card, .pager-link, .next-cards a, .key-meta, .card-tag, .pager-link > span, .pager-link > b, .next-cards a > span, .next-cards a > b, label > span, label > small, .key-meta > b, .key-meta > small';
  const BLOCK_DESC_SEL = 'div,p,ul,ol,li,pre,table,thead,tbody,tr,td,th,h1,h2,h3,h4,h5,h6,section,article,header,footer,nav,form,dl,details,figure,blockquote,label,button,select,.card,.steps,.callout,.next-cards,.pager-link,.cards,.metrics,.ticks,.table-wrap,.endpoint,.keys-panel';
  const ATTRS = ['placeholder', 'title', 'aria-label'];
  const NO_TRANSLATE = new Set([
    'string', 'integer', 'number', 'object', 'array', 'boolean', 'null', 'GET', 'OK', 'UTC', 'IANA', 'CORS',
    'OpenAPI', 'SHA-256', 'Cache-Control', 'X-API-Key', 'curl', 'JSON', 'GitHub', 'SkyLab', 'SkyCAST', 'GFS', 'GEFS',
    'NOAA', 'NCEP', 'GHCNh', 'Open-Meteo', 'Magnus', 'Espy', 'Stull', 'Bolton', 'id', 'n', 'mae_gfs', 'mae_skylab',
    'string | null', 'object (optional)', 'ID', 'Lat', 'Lon', 'lat', 'lon', 'hour', 'tz', 'station', 'lead', 't', 'rh', 'p',
    'hPa', 'kg/m³', 'g/kg', 'gpm', 'mm', 'm/s', 'J/kg', 'Pa/s', '°C', 'K', 'm', '%', 'number | null', 't, rh', 't, rh, p',
    'Beja', 'Braganca', 'Cascais', 'Castelo Branco', 'Coimbra Cernache', 'Faro', 'Lisboa Geofisico', 'Monte Real', 'Montijo',
    'Ovar', 'Penhas Douradas', 'Portalegre', 'Porto Serra do Pilar', 'Porto Pedras Rubras', 'Sagres', 'Sines Montes Chaos',
    'Viana do Castelo', 'Vila Real', 'Viseu'
  ]);
  const HAS_WORD = /[A-Za-zÀ-ÿ]{2,}/;
  const SKIP_RE = /^(?:[\d\s.,:;+\-−–/%=()°*·|<>~^]+|[a-z]+(?:_[A-Za-z0-9]+)+|https?:\/\/\S+|[-+]?\d+(?:\.\d+)?)$/;

  function norm(s) { return String(s).replace(/\s+/g, ' ').trim(); }
  function shouldTranslate(s) {
    const t = norm(s);
    if (!t || !HAS_WORD.test(t)) return false;
    if (SKIP_RE.test(t) || NO_TRANSLATE.has(t)) return false;
    if (/^sky_/.test(t)) return false;
    return true;
  }
  function status(en, pt) {
    const el = document.getElementById('langStatus');
    if (el) el.textContent = current === 'pt' ? pt : en;
  }
  const enqueue = fn => (queue = queue.then(fn, fn));

  /* ---- placeholders: {{0}}, {{1}}, ... in serialization order ---- */
  function splitTemplate(template) {
    const re = /\{\{(\d+)\}\}/g;
    const parts = []; let last = 0, m;
    while ((m = re.exec(template))) {
      if (m.index > last) parts.push({ text: template.slice(last, m.index) });
      parts.push({ marker: Number(m[1]) });
      last = re.lastIndex;
    }
    if (last < template.length) parts.push({ text: template.slice(last) });
    return parts;
  }
  function parseTranslation(translated, tokens) {
    const s = norm(translated);
    const parts = []; let last = 0, expected = 0, m;
    const re = /\{\{(\d+)\}\}/g;
    while ((m = re.exec(s))) {
      if (Number(m[1]) !== expected) return null;   // reordered, duplicated or missing marker
      expected++;
      if (m.index > last) parts.push({ text: s.slice(last, m.index) });
      parts.push({ marker: Number(m[1]) });
      last = re.lastIndex;
    }
    if (expected !== tokens.length) return null;
    if (last < s.length) parts.push({ text: s.slice(last) });
    return parts;
  }

  /* ---- translation sources: embedded PT dictionary / language JSON → worker AI ---- */
  function loadDict(lang) {
    if (lang === 'pt' || lang === 'en') return Promise.resolve(null);
    if (dictCache[lang]) return Promise.resolve(dictCache[lang]);
    if (!dictPromises[lang]) {
      dictPromises[lang] = fetch(DICT_BASE + lang + '.json')
        .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
        .then(o => {
          if (!o || typeof o !== 'object' || Array.isArray(o)) throw new Error('shape');
          dictCache[lang] = o;
          return o;
        })
        .catch(() => { dictPromises[lang] = null; return null; });
    }
    return dictPromises[lang];
  }

  function ptLookup(template) {
    const dict = DICT.pt;
    if (Object.hasOwn(dict, template)) return dict[template];
    const parts = splitTemplate(template);
    let out = '', ok = true;
    for (const p of parts) {
      if (p.marker != null) { out += '{{' + p.marker + '}}'; continue; }
      const key = norm(p.text);
      if (!key || !shouldTranslate(key)) { out += p.text; continue; }
      if (!Object.hasOwn(dict, key)) { ok = false; break; }
      out += (/^\s/.test(p.text) ? ' ' : '') + dict[key] + (/\s$/.test(p.text) ? ' ' : '');
    }
    return ok ? norm(out) : null;
  }

  function lookup(lang, template) {
    const bucket = cache[lang];
    if (bucket && Object.hasOwn(bucket, template)) return bucket[template];
    if (lang === 'pt') return ptLookup(template);
    const d = dictCache[lang];
    if (d && Object.hasOwn(d, template)) return d[template];
    return null;
  }

  function withTimeout(signal, ms) {
    const timeout = AbortSignal.timeout(ms);
    if (!signal) return timeout;
    if (typeof AbortSignal.any === 'function') return AbortSignal.any([signal, timeout]);
    return timeout;
  }

  async function fetchTranslations(lang, keys, opts = {}) {
    const out = {};
    const bucket = cache[lang] || (cache[lang] = {});
    const pending = keys.filter(k => !Object.hasOwn(bucket, k));
    if (!pending.length) return out;
    const chunks = [];
    let cur = [], curChars = 0;
    for (const k of pending) {
      if (cur.length >= 60 || (cur.length && curChars + k.length > 16000)) { chunks.push(cur); cur = []; curChars = 0; }
      cur.push(k); curChars += k.length;
    }
    if (cur.length) chunks.push(cur);

    const request = async (list, depth) => {
      try {
        const r = await fetch(TRANSLATE_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ lang, strings: list }),
          signal: withTimeout(opts.signal, 90000)
        });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const data = await r.json();
        const t = data && data.translations;
        if (t && typeof t === 'object') {
          for (const k of list) {
            if (typeof t[k] === 'string' && t[k]) { out[k] = t[k]; bucket[k] = t[k]; }
          }
        }
      } catch {
        if (opts.signal && opts.signal.aborted) return;
        if (list.length > 6 && depth < 2) {
          const mid = Math.ceil(list.length / 2);
          await request(list.slice(0, mid), depth + 1);
          await request(list.slice(mid), depth + 1);
        }
      }
    };
    let ci = 0;
    await Promise.all(Array.from({ length: Math.min(2, chunks.length) }, async () => {
      while (ci < chunks.length) await request(chunks[ci++], 0);
    }));
    if (Object.keys(out).length) saveCache();
    return out;
  }

  /* ---- DOM serialization: translate runs of inline content as whole sentences ---- */
  function isBlockish(el) {
    if (BLOCK_TAGS.has(el.tagName)) return true;
    if (el.matches(BLOCKISH_SEL)) return true;
    if (el.querySelector(BLOCK_DESC_SEL)) return true;
    return false;
  }
  function isSkipEl(el) {
    return SKIP_BLOCK_TAGS.test(el.tagName) || el.matches('.lang-chips, #langStatus');
  }
  function shouldTranslateTemplate(template) {
    const plain = template.replace(/\{\{\d+\}\}/g, ' ');
    if (!HAS_WORD.test(plain)) return false;
    const key = norm(plain);
    if (SKIP_RE.test(key) || NO_TRANSLATE.has(key)) return false;
    if (/^sky_/.test(key)) return false;
    return true;
  }

  function buildRun(parent, nodes) {
    const usable = nodes.filter(n => !translatedNodes.has(n) && n.parentNode === parent);
    if (!usable.length) return null;
    const tokens = [];
    let out = '';
    const walk = node => {
      if (node.nodeType === 3) { out += node.nodeValue; return; }
      if (node.nodeType !== 1) return;
      const el = node;
      if (el.hasAttribute('data-i18n-skip') || SKIP_TAGS.test(el.tagName) || !FORMAT_TAGS.has(el.tagName)) {
        const i = tokens.length; tokens.push({ type: 'opaque', node: el });
        out += '{{' + i + '}}';
        return;
      }
      const oi = tokens.length; tokens.push({ type: 'open', node: el });
      out += '{{' + oi + '}}';
      for (const c of el.childNodes) walk(c);
      const ci = tokens.length; tokens.push({ type: 'close', node: el });
      out += '{{' + ci + '}}';
    };
    for (const n of usable) walk(n);
    const template = norm(out);
    if (!shouldTranslateTemplate(template)) return null;
    return { parent, nodes: usable, template, tokens };
  }

  function collectRuns(root) {
    const runs = [];
    const visit = el => {
      if (el.nodeType !== 1) return;
      if (isSkipEl(el) || el.hasAttribute('data-i18n-skip')) return;
      let run = [], pendingWs = [], prevType = null;
      const flush = () => {
        if (run.length) {
          const r = buildRun(el, run);
          if (r) runs.push(r);
        }
        run = []; pendingWs = []; prevType = null;
      };
      for (const child of el.childNodes) {
        if (child.nodeType === 1) {
          if (isSkipEl(child)) { flush(); continue; }
          if (isBlockish(child)) { flush(); visit(child); continue; }
          if (prevType === 'element' && run.length) flush();
          else if (run.length && pendingWs.length) { run.push(...pendingWs); pendingWs = []; }
          run.push(child); prevType = 'element';
        } else if (child.nodeType === 3) {
          const v = child.nodeValue;
          if (!v || !v.trim()) { if (run.length) pendingWs.push(child); continue; }
          if (run.length) { run.push(...pendingWs); pendingWs = []; }
          run.push(child); prevType = 'text';
        }
      }
      flush();
    };
    visit(root);
    return runs;
  }

  function collectAttrs(roots) {
    const out = [];
    const sel = '[' + ATTRS.join('],[') + ']';
    for (const root of roots) {
      if (!root || root.nodeType !== 1) continue;
      const list = [];
      if (root.matches(sel)) list.push(root);
      list.push(...root.querySelectorAll(sel));
      for (const el of list) {
        if (isSkipEl(el) || el.closest('[data-i18n-skip], .lang-pick')) continue;
        let done = translatedAttrs.get(el);
        for (const attr of ATTRS) {
          if (!el.hasAttribute(attr)) continue;
          if (done && done.has(attr)) continue;
          const val = el.getAttribute(attr);
          if (!shouldTranslate(val)) continue;
          out.push({ el, attr, template: norm(val), original: val });
        }
      }
    }
    return out;
  }

  function buildNodes(parts, tokens) {
    const frag = document.createDocumentFragment();
    const stack = [frag];
    for (const part of parts) {
      if (part.text !== undefined) {
        if (part.text) stack[stack.length - 1].appendChild(document.createTextNode(part.text));
        continue;
      }
      const tok = tokens[part.marker];
      if (!tok) return null;
      if (tok.type === 'opaque') {
        stack[stack.length - 1].appendChild(tok.node.cloneNode(true));
      } else if (tok.type === 'open') {
        const clone = tok.node.cloneNode(false);
        stack[stack.length - 1].appendChild(clone);
        stack.push(clone);
      } else {
        if (stack.length <= 1) return null;
        stack.pop();
      }
    }
    if (stack.length !== 1) return null;
    return [...frag.childNodes];
  }

  function applyRun(run, translated) {
    const parts = parseTranslation(translated, run.tokens);
    if (!parts) return false;
    const built = buildNodes(parts, run.tokens);
    if (!built) return false;
    const { parent, nodes } = run;
    if (!nodes.every(n => n.parentNode === parent)) return false;
    const anchor = nodes[0];
    for (const n of built) parent.insertBefore(n, anchor);
    for (const n of nodes) if (n.parentNode === parent) parent.removeChild(n);
    records.push({ parent, original: nodes, added: built });
    for (const n of built) translatedNodes.add(n);
    return true;
  }

  function applyAttr(a, translated) {
    const t = norm(translated);
    if (!t) return;
    a.el.setAttribute(a.attr, t);
    let done = translatedAttrs.get(a.el);
    if (!done) { done = new Set(); translatedAttrs.set(a.el, done); }
    done.add(a.attr);
    attrRecords.push(a);
  }

  function restoreAttrs() {
    for (let i = attrRecords.length - 1; i >= 0; i--) {
      const a = attrRecords[i];
      a.el.setAttribute(a.attr, a.original);
      const done = translatedAttrs.get(a.el);
      if (done) done.delete(a.attr);
    }
    attrRecords.length = 0;
  }

  function restoreAll() {
    restoreAttrs();
    for (let i = records.length - 1; i >= 0; i--) {
      const rec = records[i];
      const first = rec.added[0];
      if (!first || first.parentNode !== rec.parent) continue;   // parent was re-rendered
      for (const n of rec.original) rec.parent.insertBefore(n, first);
      for (const n of rec.added) if (n.parentNode === rec.parent) rec.parent.removeChild(n);
    }
    records.length = 0;
  }

  async function translateRoot(rootOrRoots, lang, opts = {}) {
    const roots = (Array.isArray(rootOrRoots) ? rootOrRoots : [rootOrRoots]).filter(Boolean);
    if (!roots.length || lang === 'en') return { ok: true, failed: 0, total: 0 };
    await loadDict(lang);
    if (opts.seq != null && opts.seq !== langSeq) return { ok: true, failed: 0, total: 0 };
    if (opts.seq == null && lang !== current) return { ok: true, failed: 0, total: 0 };

    const runs = roots.flatMap(r => collectRuns(r));
    const attrs = collectAttrs(roots);
    const missing = new Set();
    for (const r of runs) {
      const hit = lookup(lang, r.template);
      if (hit != null) r.translation = hit; else missing.add(r.template);
    }
    for (const a of attrs) {
      const hit = lookup(lang, a.template);
      if (hit != null) a.translation = hit; else missing.add(a.template);
    }
    let got = {};
    if (missing.size) {
      if (opts.status !== false) status('Translating…', 'A traduzir…');
      got = await fetchTranslations(lang, [...missing], opts);
      if (opts.seq != null && opts.seq !== langSeq) return { ok: true, failed: 0, total: runs.length };
      if (lang !== current) return { ok: true, failed: 0, total: runs.length };
    }
    let failed = 0;
    for (const r of runs) {
      const t = r.translation ?? got[r.template];
      if (t == null || !applyRun(r, t)) failed++;
    }
    for (const a of attrs) {
      const t = a.translation ?? got[a.template];
      if (t != null) applyAttr(a, t);
    }
    return { ok: failed === 0, failed, total: runs.length };
  }

  async function translateText(text) {
    const key = norm(text);
    if (!key || current === 'en') return text;
    const lang = current;
    await loadDict(lang);
    if (lang !== current) return null;
    const hit = lookup(lang, key);
    if (hit != null) return hit;
    if (!shouldTranslate(key)) return null;
    const got = await fetchTranslations(lang, [key], { signal: langAbort ? langAbort.signal : undefined });
    return got[key] || null;
  }

  const PAGE_SCOPES = () => [
    document.querySelector('body > header'),
    document.querySelector('.side'),
    document.querySelector('.doc-page:not([hidden])'),
    document.getElementById('pager'),
    document.querySelector('.docs-foot')
  ].filter(Boolean);

  async function prefetchHidden(lang, seq, signal) {
    const pages = [...document.querySelectorAll('.doc-page[hidden]')];
    if (!pages.length) return;
    const templates = new Set();
    for (const page of pages) {
      for (const r of collectRuns(page)) templates.add(r.template);
      for (const a of collectAttrs([page])) templates.add(a.template);
    }
    const missing = [];
    for (const t of templates) if (lookup(lang, t) == null) missing.push(t);
    if (!missing.length) return;
    await fetchTranslations(lang, missing, { signal, background: true });
    if (seq === langSeq) { /* cache is warmed; next navigation applies instantly */ }
  }

  function applyLang(code, announce = true) {
    if (!BY_CODE[code]) return Promise.resolve();
    const seq = ++langSeq;
    current = code;
    document.documentElement.lang = code;
    try { localStorage.setItem(PREF_KEY, JSON.stringify(code)); } catch { /* private mode */ }
    document.querySelectorAll('.lang-chip').forEach(b => {
      const on = b.dataset.lang === code;
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      b.title = BY_CODE[b.dataset.lang].name;
    });
    if (langAbort) { try { langAbort.abort(); } catch { /* ignore */ } }
    langAbort = new AbortController();
    const signal = langAbort.signal;
    return enqueue(async () => {
      if (seq !== langSeq) return;
      restoreAll();
      if (code === 'en') {
        status('', '');
        if (typeof window.apiAfterTranslate === 'function') window.apiAfterTranslate('en');
        return;
      }
      if (announce && code !== 'pt') status('Translating…', 'A traduzir…');
      const res = await translateRoot(PAGE_SCOPES(), code, { seq, signal });
      if (seq !== langSeq) return;
      if (typeof window.apiAfterTranslate === 'function') window.apiAfterTranslate(code);
      if (code === 'pt') status('', '');
      else if (res.failed) status('Some text could not be translated — showing English.', 'Alguns textos não puderam ser traduzidos — a mostrar inglês.');
      else status('', '');
      prefetchHidden(code, seq, signal);
    });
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
      b.style.setProperty('--mix', l.mix + '%');
      b.textContent = l.tag;
      b.title = l.name;
      b.setAttribute('aria-label', l.name);
      b.setAttribute('aria-pressed', 'false');
      b.addEventListener('click', () => { applyLang(l.code); });
      return b;
    }));
  }

  function detect() {
    const saved = readJSON(PREF_KEY);
    if (typeof saved === 'string' && BY_CODE[saved]) return saved;
    const nav = (navigator.language || '').toLowerCase().split('-')[0];
    return BY_CODE[nav] ? nav : 'en';
  }

  /* Public hooks used by api-docs.js after dynamic renders. */
  window.apiTranslate = function (root) {
    if (current === 'en' || !root) return;
    const lang = current, seq = langSeq;
    const signal = langAbort ? langAbort.signal : undefined;
    enqueue(async () => {
      if (seq !== langSeq || current !== lang) return;
      await translateRoot(root, lang, { status: false, seq, signal });
    });
  };
  window.apiTranslateText = function (s) { return translateText(s); };
  window.apiLang = () => current;
  window.apiCollectTemplates = function (root = document.body) {
    const templates = new Set();
    for (const r of collectRuns(root)) templates.add(r.template);
    for (const a of collectAttrs([root])) templates.add(a.template);
    return [...templates];
  };
  window.apiI18nReady = (async () => {
    renderChips();
    const lang = detect();
    if (lang !== 'en') await applyLang(lang, false);
    else {
      current = 'en';
      document.documentElement.lang = 'en';
      document.querySelectorAll('.lang-chip').forEach(b => b.setAttribute('aria-pressed', b.dataset.lang === 'en' ? 'true' : 'false'));
    }
  })();
})();
