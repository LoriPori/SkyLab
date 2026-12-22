/* Skylab · i18n.js — PT/EN dictionaries, DOM translator, language switch · load order 05/28 (classic script, shared global scope) */
/* ============ idioma PT / EN ============ */
for(const m of['toLocaleString','toLocaleDateString','toLocaleTimeString']){
 const o=Date.prototype[m];
 Date.prototype[m]=function(l,...r){return o.call(this,l==='en'?LOC():l,...r)};   // datas no idioma ativo
}
const PT={
 /* topbar, landing, globo */
 'Search a city':'Pesquisar uma cidade','Install app':'Instalar app','Locate':'Localizar','Surprise':'Surpresa',
 'Jump to a place with interesting weather':'Saltar para um sítio com tempo interessante','Sound':'Som',
 'Ambient weather sound':'Som ambiente do tempo','Units':'Unidades',
 'Weather by Open-Meteo · Places by BigDataCloud · Pollen by Atmospore':'Meteorologia por Open-Meteo · Locais por BigDataCloud · Pólen por Atmospore',
 'Pressure & isobars by':'Pressão e isóbaras por',
 'The sky, explained.':'O céu, explicado.',
 'Live weather for anywhere on Earth, with the science behind what you’re looking at.':'Tempo em direto para qualquer ponto da Terra, com a ciência por trás do que estás a ver.',
 'Use my location':'Usar a minha localização','Surprise me':'Surpreende-me','Skylab — Weather & Science':'Skylab — Tempo e Ciência',
 'Interactive globe. Drag to rotate.':'Globo interativo. Arrasta para rodar.','You’re here':'Estás aqui','Near you':'Perto de ti',
 'Approximate, from your time zone. Use “Use my location” for the exact spot.':'Aproximado, a partir do teu fuso horário. Usa “Usar a minha localização” para o ponto exato.',
 'Tokyo':'Tóquio','New York':'Nova Iorque','Sydney':'Sidney','Reykjavík':'Reiquiavique','Cape Town':'Cidade do Cabo',
 /* IPMA */
 'IPMA warnings':'Avisos do IPMA','No active warnings for this area. ☀️':'Sem avisos ativos para esta zona. ☀️','Source: IPMA ↗':'Fonte: IPMA ↗',
 'No warnings':'Sem avisos','yellow':'amarelo','orange':'laranja','red':'vermelho',
 /* erros, localização, pesquisa, toasts */
 'Could not load the forecast':'Não foi possível carregar a previsão','You appear to be offline.':'Pareces estar sem ligação.',
 'Weather service unavailable':'Serviço meteorológico indisponível','Location isn’t supported':'A localização não é suportada',
 'This browser can’t share your location. Search for a city instead.':'Este navegador não consegue partilhar a tua localização. Pesquisa antes uma cidade.',
 'Finding you…':'A localizar-te…','Allow location access when your browser asks.':'Permite o acesso à localização quando o navegador perguntar.',
 'Location access is blocked':'O acesso à localização está bloqueado','Couldn’t get your location':'Não foi possível obter a tua localização',
 'Allow location for this page in your browser settings, or search for a city above.':'Permite a localização para esta página nas definições do navegador, ou pesquisa uma cidade acima.',
 'Try again, or search for a city above.':'Tenta de novo, ou pesquisa uma cidade acima.','Try my location again':'Tentar de novo a minha localização',
 'Your location':'A tua localização','No matches. Check the spelling.':'Sem resultados. Verifica a ortografia.',
 'Search is unavailable right now.':'A pesquisa não está disponível neste momento.',
 'Ambient sound off':'Som ambiente desligado','Ambient sound matches the weather':'O som ambiente acompanha o tempo','Refreshing…':'A atualizar…',
 'Loading…':'A carregar…','Loading map…':'A carregar o mapa…',
 /* tempo atmosférico */
 'Clear sky':'Céu limpo','Mostly clear':'Quase limpo','Partly cloudy':'Parcialmente nublado','Overcast':'Encoberto','Fog':'Nevoeiro',
 'Freezing fog':'Nevoeiro gelado','Light drizzle':'Chuvisco fraco','Drizzle':'Chuvisco','Heavy drizzle':'Chuvisco forte',
 'Freezing drizzle':'Chuvisco gelado','Light rain':'Chuva fraca','Rain':'Chuva','Heavy rain':'Chuva forte','Freezing rain':'Chuva gelada',
 'Light snow':'Neve fraca','Snow':'Neve','Heavy snow':'Neve forte','Snow grains':'Grãos de neve','Rain showers':'Aguaceiros',
 'Violent showers':'Aguaceiros violentos','Snow showers':'Aguaceiros de neve','Thunderstorm':'Trovoada','Thunderstorm with hail':'Trovoada com granizo',
 /* herói, separadores, hoje, semana */
 'Open in Science':'Abrir em Ciência','Save place':'Guardar local','Save this place':'Guardar este local','Remove from saved places':'Remover dos locais guardados',
 'Travel through the next 24 hours':'Viaja pelas próximas 24 horas','Drag to travel through the next 24 hours':'Arrasta para viajar pelas próximas 24 horas',
 'Now':'Agora','Today':'Hoje','Week':'Semana','Radar':'Radar','Air & pollen':'Ar e pólen','Science':'Ciência',
 'Dry for the next 2 hours':'Seco nas próximas 2 horas','Raining now':'A chover agora',
 'Comfort score':'Índice de conforto','Excellent':'Excelente','Comfortable':'Confortável','So-so':'Assim-assim','Rough':'Difícil',
 'Wind':'Vento','Humidity':'Humidade','Pressure':'Pressão','Sun and moon':'Sol e Lua','Best time outside:':'Melhor hora lá fora:',
 'Daylight has passed for today.':'O dia de sol já terminou por hoje.','Cooler':'Mais frio','Warmer':'Mais quente','▮ rain chance':'▮ prob. de chuva',
 'Temperature over the next 24 hours':'Temperatura nas próximas 24 horas','Sun position':'Posição do Sol','Next 24 hours':'Próximas 24 horas',
 'New moon':'Lua nova','Waxing crescent':'Lua crescente','First quarter':'Quarto crescente','Waxing gibbous':'Crescente gibosa','Full moon':'Lua cheia',
 'Waning gibbous':'Minguante gibosa','Last quarter':'Quarto minguante','Waning crescent':'Lua minguante',
 'Shorts and a light tee':'Calções e t-shirt leve','T-shirt weather':'Tempo de t-shirt','Long sleeves':'Mangas compridas','Warm jacket':'Casaco quente',
 'Heavy coat, hat, gloves':'Casaco grosso, gorro e luvas','Waterproof jacket':'Casaco impermeável','Take an umbrella':'Leva um guarda-chuva',
 'Sunscreen and sunglasses':'Protetor solar e óculos de sol','Sunglasses':'Óculos de sol','Windproof layer':'Camada corta-vento',
 'Drink plenty of water':'Bebe muita água','Ice risk outside':'Risco de gelo lá fora','Good for a walk':'Bom para passear',
 /* ar e pólen */
 'Air quality':'Qualidade do ar','Pollen & allergies':'Pólen e alergias','Good':'Bom','Fair':'Razoável','Moderate':'Moderado','Poor':'Mau',
 'Very poor':'Muito mau','Extremely poor':'Extremamente mau','Air is clean. Enjoy the outdoors.':'O ar está limpo. Aproveita o exterior.',
 'Fine for most people.':'Bom para a maioria das pessoas.','Sensitive people may notice effects.':'Pessoas sensíveis podem notar efeitos.',
 'Consider shorter time outside.':'Pondera passar menos tempo lá fora.','Limit strenuous outdoor activity.':'Limita a atividade física intensa ao ar livre.',
  'Stay indoors if you can.':'Fica em casa, se puderes.','Not available for this place right now.':'Indisponível para este local neste momento.',
  '24h trend':'Tendência a 24 h','Pollutants':'Poluentes','WHO limit':'Limite OMS','European AQI':'Qualidade do ar europeia',
  'is the main pollutant':'é o poluente principal','the WHO limit':'o limite da OMS','within':'dentro de',
 'None':'Nenhum','Low':'Baixo','High':'Alto','Very high':'Muito alto','Extreme':'Extremo',
 'Alder':'Amieiro','Birch':'Bétula','Grass':'Gramíneas','Mugwort':'Artemísia','Olive':'Oliveira','Ragweed':'Ambrósia',
 'Pollen is low across the board. A good day for allergy sufferers to be outside.':'O pólen está baixo em geral. Bom dia para alérgicos estarem ao ar livre.',
 'Rain is likely soon. It often rinses pollen out of the air, so levels can drop afterwards.':'É provável chuva em breve. Costuma lavar o pólen do ar, por isso os níveis podem descer depois.',
 'Dry and windy: pollen travels far today, and levels can peak around midday.':'Seco e ventoso: o pólen viaja longe hoje e os níveis podem atingir o pico por volta do meio-dia.',
 'Humid air makes pollen grains heavier, so they tend to settle closer to the ground.':'O ar húmido torna os grãos de pólen mais pesados, por isso tendem a assentar mais perto do chão.',
 'Calm, dry weather: pollen usually peaks from late morning to the afternoon. Mornings are gentler.':'Tempo calmo e seco: o pólen costuma atingir o pico do fim da manhã à tarde. As manhãs são mais suaves.',
 'Open-Meteo fallback · Europe only':'Alternativa Open-Meteo · só Europa',
 'Atmospore didn’t return usable data for this request. Check the browser console for details.':'A Atmospore não devolveu dados utilizáveis para este pedido. Vê a consola do navegador para mais detalhes.',
 'No pollen data is available for this location.':'Não há dados de pólen para este local.','Pollen data couldn’t be loaded right now.':'Não foi possível carregar os dados de pólen agora.',
  /* misc/radar/search/offline */
  'Back':'Voltar','No exact match for':'Nenhum resultado exato para','Here are the closest cities we could find.':'Aqui estão as cidades mais próximas que encontrámos.',
  'Tools & Preferences':'Ferramentas e preferências','Locate Me':'Localizar-me','Surprise Location':'Local surpresa','Hurricane tracker':'Monitor de furacões','Terminal View':'Vista de Terminal','Clear':'Limpar','Install App':'Instalar app',
  'Could not load the forecast':'Não foi possível carregar a previsão','You’re offline':'Estás offline','This forecast hasn’t been saved on this device yet.':'Esta previsão ainda não foi guardada neste dispositivo.','Check your connection and try again.':'Verifica a ligação e tenta outra vez.',
  'World conditions are unavailable right now. Search for a city above.':'As condições mundiais estão indisponíveis neste momento. Procura uma cidade acima.',
  'Installing Skylab…':'A instalar o Skylab…','No problem, maybe later':'Sem problema, talvez mais tarde','Skylab installed':'Skylab instalado',
  'Wind particles unavailable right now.':'Partículas de vento indisponíveis neste momento.','The map library couldn’t load. Check your connection.':'Não foi possível carregar a biblioteca do mapa. Verifica a ligação.',
  'Layer unavailable right now.':'Camada indisponível neste momento.','Loading RainViewer…':'A carregar RainViewer…','RainViewer unavailable right now.':'RainViewer indisponível neste momento.',
  'RainViewer · 10 min · past 2 h':'RainViewer · 10 min · últimas 2 h','Cloud layer needs OWM_KEY, showing satellite instead.':'A camada de nuvens precisa de OWM_KEY, a mostrar satélite.',
  'Clouds · OpenWeatherMap':'Nuvens · OpenWeatherMap',
  /* ciência */
 'Did you know':'Sabias que','Myth or fact':'Mito ou facto','Myth':'Mito','Fact':'Facto','Previous':'Anterior','Another':'Outro',
 'Next question':'Próxima pergunta','Correct.':'Certo.','Not quite.':'Quase.','The physics right now':'A física neste momento',
 'Dew point':'Ponto de orvalho','Dry and comfortable':'Seco e confortável','Pleasant':'Agradável','Slightly humid':'Ligeiramente húmido','Humid':'Húmido','Oppressive':'Abafado',
 'Cloud base':'Base das nuvens','Fog level':'Ao nível do nevoeiro','125 m per °C of spread':'125 m por °C de diferença','Wind chill':'Sensação de frio com vento',
 'Wind strips heat from skin':'O vento leva o calor da pele','Heat index':'Índice de calor','Humidity slows sweat':'A humidade atrasa o suor','Body heat':'Calor corporal',
 'Neutral':'Neutro','No chill or heat stress':'Sem stress de frio ou calor','Speed of sound':'Velocidade do som','Faster in warm air':'Mais rápido em ar quente',
 'Daylight':'Luz do dia','Low, unsettled':'Baixa, instável','High, settled':'Alta, estável','Near average':'Perto da média',
 'Optics':'Ótica','Astronomy':'Astronomia','Atmosphere':'Atmosfera','Fluid dynamics':'Dinâmica de fluidos','Chemistry':'Química','Meteorology':'Meteorologia',
 'Physics':'Física','Physiology':'Fisiologia','Thermodynamics':'Termodinâmica','Radiation':'Radiação',
 /* radar */
 'Weather radar map':'Mapa do radar meteorológico','Radar time':'Hora do radar','Pause':'Pausar','Play':'Reproduzir','Clouds':'Nuvens','Satellite':'Satélite',
 'Light':'Fraca','Heavy':'Forte','Rain rate':'Intensidade da chuva','light':'fraca','heavy':'forte','Current':'Atual','daily':'diário','Calm':'Calmo','Storm':'Tempestade',
 'Loading IPMA radar…':'A carregar o radar IPMA…','IPMA radar unavailable right now.':'Radar IPMA indisponível neste momento.','IPMA radar · 5 min resolution · Portugal':'Radar IPMA · resolução de 5 min · Portugal',
 'Loading wind layer…':'A carregar a camada de vento…','Wind layer needs OWM_KEY in the worker.':'A camada de vento precisa da OWM_KEY no worker.',
 'Wind speed · OpenWeatherMap · updated regularly':'Velocidade do vento · OpenWeatherMap · atualizado regularmente',
 'Loading cloud layer…':'A carregar a camada de nuvens…','Global cloud cover · OpenWeatherMap · updated regularly':'Cobertura global de nuvens · OpenWeatherMap · atualizado regularmente',
 'Loading satellite frames…':'A carregar imagens de satélite…','Satellite imagery unavailable right now.':'Imagens de satélite indisponíveis neste momento.',
 'Temperature':'Temperatura','Loading temperature…':'A carregar a temperatura…','Temperature unavailable right now.':'Temperatura indisponível neste momento.',
 'Air temperature · Open-Meteo · hover for exact values':'Temperatura do ar · Open-Meteo · passa o rato para ver valores exatos',
 'Temperature data rate-limited — try again in a few minutes.':'Limite de pedidos atingido — tenta novamente dentro de alguns minutos.',
 'True-colour satellite · NASA VIIRS · global daily composite':'Satélite em cor real · NASA VIIRS · composição diária global',
 'Satellite rain estimate · worldwide · last ~6 h':'Estimativa de chuva por satélite · mundial · últimas ~6 h',
 /* nowcast de radar (fluxo ótico) */
 'Nowcast':'Nowcast','Rain nowcast (optical flow)':'Nowcast de chuva (fluxo ótico)',
 'Extrapolate the radar 60 minutes with optical flow':'Extrapola o radar 60 minutos com fluxo ótico',
 'Loading radar frames':'A carregar imagens de radar','Tracking rain cells…':'A seguir as células de chuva…',
 'No rain around here to extrapolate.':'Sem chuva aqui para extrapolar.','Not enough texture to track the rain.':'Textura insuficiente para seguir a chuva.',
 'Nowcast unavailable right now.':'Nowcast indisponível neste momento.','Nowcast engine not loaded.':'Motor do nowcast não carregado.',
 'no verification':'sem verificação','radar nowcast':'nowcast de radar','Rain for the next hour':'Chuva na próxima hora',
 'motion not stable — field held':'movimento instável — campo parado',
 'Loading the nowcast engine…':'A carregar o motor do nowcast…',
 'Nowcast engine unavailable (js/nowcast.js).':'Motor do nowcast indisponível (js/nowcast.js).',
 'Rain nowcast: Lucas–Kanade optical flow, 60 min ahead':'Nowcast de chuva: fluxo ótico Lucas–Kanade, 60 min à frente',
 'Precipitation forecast for the next 60 minutes, extrapolated from the radar with optical flow':'Previsão de precipitação para os próximos 60 min, extrapolada do radar com fluxo ótico',
 /* alertas (notificações do navegador) */
 'High wind':'Vento forte','Extreme heat':'Calor extremo','Extreme cold':'Frio extremo','Very high UV':'UV muito alto','Rain approaching':'Chuva a aproximar-se',
 'Poor air quality':'Fraca qualidade do ar','High pollen':'Pólen elevado','Rain in the next hour':'Chuva na próxima hora',
 /* cartão de chuva */
 'Dismiss':'Fechar','Next 60 min':'Próximos 60 min',
 'Golden hour':'Hora dourada',
 'Stargazing index':'Índice de observação',
 'Optimal Seeing':'Visibilidade excelente',
 'Fair Seeing':'Visibilidade razoável',
 'Obscured / Hazy':'Encoberto / Turbulento',
 'Air density':'Densidade do ar',
 'Thin, low lift':'Rarefeito, menor sustentação',
 'Dense, high lift':'Denso, maior sustentação',
 'Standard atmosphere':'Atmosfera padrão',
 'Sign Up':'Criar Conta',
 'Barometric trend':'Tendência barométrica',
 'Falling rapidly (Front approaching)':'Queda rápida (Frente a aproximar-se)',
 'Falling (Unsettled)':'A descer (Instabilidade)',
 'Rising rapidly (High pressure)':'Subida rápida (Crista anticiclónica)',
 'Rising (Clearing)':'A subir (Céu a desanuviar)',
 'Steady (Stable mass)':'Estável (Massa de ar calma)',

 'Data by':'Dados por','Places by':'Locais por',
 'Source':'Fonte','Live':'Em direto','Stale data':'Dados desatualizados',

 'Sky Explained':'Céu Explicado','Next 6 hours':'Próximas 6 horas','This week in context':'Esta semana em contexto',
  
 'Forecast by':'Previsão do','based on':'baseada em',
 'GEFS spread':'Dispersão GEFS','500 hPa geopotential':'Geopotencial a 500 hPa','31 GEFS members':'31 membros GEFS','ensemble mean':'média do conjunto',
 'Contour level':'Nível de contorno','Forecast lead time (NOAA GEFS, hours)':'Prazo de previsão (NOAA GEFS, horas)',
 'Loading 500 hPa ensemble…':'A carregar conjunto de 500 hPa…','500 hPa ensemble unavailable right now.':'Conjunto de 500 hPa indisponível de momento.',
 '500 hPa ensemble unavailable for this hour.':'Conjunto de 500 hPa indisponível para esta hora.',
 'GEFS spread: band = 10th–90th percentile of the 31 runs · chance of rain = runs with at least 1 mm. Raw, uncalibrated frequencies.':'Dispersão GEFS: banda = percentil 10–90 dos 31 membros · probabilidade de chuva = membros com pelo menos 1 mm. Frequências brutas, não calibradas.',

 'Portugal':'Portugal','World':'Mundo','Scope':'Âmbito',

 'Wind, temperature, pressure & isobars by':'Vento, temperatura, pressão e isóbaras por',
 'Air temperature · NOAA GFS 0.25° · hover for exact values':'Temperatura do ar · NOAA GFS 0,25° · passa o rato para ver valores exatos',
};
const FACTS_PT=[
 ['Porque é que o céu é azul','As moléculas do ar dispersam muito mais os comprimentos de onda curtos da luz solar do que os longos (dispersão de Rayleigh). O violeta dispersa-se ainda mais, mas o Sol emite menos dele e os nossos olhos respondem-lhe pouco, por isso vemos azul.'],
 ['Os pores do sol são vermelhos por uma razão','Ao pôr do sol, a luz atravessa muito mais atmosfera. A maior parte do azul é dispersada para fora do feixe pelo caminho, deixando os vermelhos e laranjas chegarem aos teus olhos.'],
 ['A luz do Sol tem 8 minutos','A luz do Sol demora cerca de 8 minutos e 20 segundos a chegar à Terra, por isso vês sempre o Sol como ele era há pouco tempo.'],
 ['A luz das estrelas é notícia velha','A luz da Lua demora cerca de 1,3 segundos a chegar até ti. A da estrela mais próxima, além do Sol, demora mais de quatro anos, por isso estás a ver o passado.'],
 ['Porque é que as estrelas cintilam','O ar turbulento desvia a luz das estrelas na descida, fazendo o ponto de luz tremeluzir. Os planetas cintilam menos porque são pequenos discos, não pontos.'],
 ['A Lua está a afastar-se','Afasta-se cerca de 3,8 cm da Terra por ano, mais ou menos à velocidade a que crescem as unhas.'],
 ['Uma nuvem é pesada','Um cúmulo típico de bom tempo contém cerca de 500 toneladas de água, sustentadas por ar ascendente e por gotículas tão pequenas que caem muito lentamente.'],
 ['Porque é que as nuvens parecem brancas','As gotículas de água dispersam todos os comprimentos de onda visíveis de forma quase igual, por isso a luz solar continua branca. As nuvens espessas parecem cinzentas porque pouca luz atravessa a base.'],
 ['As gotas de chuva não têm forma de lágrima','As gotas pequenas são quase esféricas. As maiores achatam-se numa forma de pão de hambúrguer à medida que o ar as empurra por baixo.'],
 ['O cheiro da chuva','O petricor vem dos óleos libertados pelas plantas e da geosmina, um composto produzido por bactérias do solo. As gotas, ao bater no chão seco, lançam-no para o ar.'],
 ['As gotas de chuva caem depressa','Uma gota grande atinge cerca de 9 m/s, aproximadamente 30 km/h. O chuvisco desce a menos de 1 m/s.'],
 ['A neve é branca, o gelo é azul','Os cristais de gelo dispersam todas as cores por igual, por isso a neve parece branca. O gelo espesso e transparente absorve um pouco de luz vermelha e mostra um azul ténue.'],
 ['Não há dois flocos de neve iguais','Cada cristal segue um caminho ligeiramente diferente de temperatura e humidade na queda, o que lhe dá uma forma única.'],
 ['O relâmpago é mais quente do que o Sol','Um canal de relâmpago atinge brevemente cerca de 30 000 °C, aproximadamente cinco vezes mais quente do que a superfície do Sol. O ar explode para fora: isso é o trovão.'],
 ['Conta até ao trovão','O som percorre cerca de 1 km em 3 segundos. Conta os segundos entre o clarão e o estrondo, divide por três e tens a distância em quilómetros.'],
 ['O nevoeiro é uma nuvem ao nível do chão','Forma-se como qualquer nuvem: o ar arrefece até ao ponto de orvalho e o vapor de água condensa-se em partículas minúsculas.'],
 ['O calor húmido custa mais do que o calor seco','À mesma temperatura, a humidade elevada atrasa a evaporação do suor, e o corpo não consegue libertar calor com tanta eficiência.'],
 ['Porque é que o ar frio parece seco','O ar frio comporta muito menos vapor de água. Se o aqueceres dentro de casa sem lhe juntar humidade, a humidade relativa desce bastante.'],
 ['As nuvens não bloqueiam todos os UV','Até 80% dos raios UV atravessam uma cobertura de nuvens ligeira, por isso dias nublados também podem queimar a pele.']
];

const firstS=s=>s.split('. ')[0].replace(/\.$/,'')+'.';          // o ticker mostra só a 1.ª frase do facto
FACTS.forEach((f,i)=>{const p=f[5]||FACTS_PT[i];if(p){PT[f[1]]=p[0];PT[f[2]]=p[1];PT[firstS(f[2])]=firstS(p[1])}});
QZ.forEach((z,i)=>{const p=z[3];if(p){PT[z[0]]=p[0];PT[z[2]]=p[1]}});
DAILY.forEach(f=>{PT[f[1]]=f[3][0];PT[f[2]]=f[3][1]});
Object.assign(PT,{ 'Fact of the day':'Facto do dia','See result':'Ver resultado','Play again':'Jogar outra vez',
 'Flawless. You could be on the forecasting desk.':'Impecável. Já podias estar na redação do tempo.',
 'Brilliant. Hardly any myth got past you.':'Brilhante. Quase nenhum mito te enganou.',
 'Solid. A few myths slipped through, and now you know.':'Bom resultado. Alguns mitos escaparam, e agora já sabes.',
 'Not bad. Weather myths are sneaky.':'Nada mau. Os mitos do tempo são traiçoeiros.',
  'The weather is full of surprises. Give it another go!':'O tempo está cheio de surpresas. Tenta outra vez!','Biology':'Biologia','Climate':'Clima','Planetary science':'Ciência planetária','Oceanography':'Oceanografia','Atmosphere':'Atmosfera','Meteorology':'Meteorologia','Physics':'Física','Thermodynamics':'Termodinâmica','Optics':'Ótica','Chemistry':'Química','Radiation':'Radiação','Astronomy':'Astronomia',
 'Precipitation forecast for the next 2 hours':'Previsão de precipitação para as próximas 2 horas',
 'Rain for the next 2 hours':'Chuva nas próximas 2 horas','Light rain expected':'Chuva fraca prevista',
 'Moderate rain expected':'Chuva moderada prevista','Heavy rain expected':'Chuva forte prevista',
 'Wind speed (colours) and direction (moving particles) · OpenWeatherMap + Open-Meteo':'Velocidade do vento (cores) e direção (partículas em movimento) · OpenWeatherMap + Open-Meteo',});
/* landing v4 (céu WebGL + tour lateral) */
Object.assign(PT,{
 'Weather & atmospheric science':'Meteorologia e ciência da atmosfera',
 'Live weather for anywhere on Earth — with the science behind what you’re looking at.':'Meteorologia em direto para qualquer ponto da Terra — com a ciência por detrás do que estás a ver.',
 'Location is only requested when you press the button.':'A tua localização só é pedida quando carregas no botão.',
 'Live right now':'Em direto agora','open forecast':'abrir previsão','Scroll to ascend':'Desce para subir',
 'Inside Skylab':'Dentro do Skylab','One sky. Every layer.':'Um céu. Todas as camadas.',
 'Previous feature':'Funcionalidade anterior','Next feature':'Próxima funcionalidade','Skylab features':'Funcionalidades do Skylab',
 'Example':'Exemplo','Mean sea-level pressure':'Pressão ao nível do mar','Low pressure':'Baixa pressão','High pressure':'Alta pressão',
 'Forecasts & maps':'Previsões e mapas','Live, everywhere.':'Em direto, em todo o lado.',
 'Hourly and 7-day forecasts, global rain radar, wind streamlines and 0.25° pressure isobars — from your street to the whole planet.':'Previsões por hora e a 7 dias, radar de chuva global, linhas de vento e isóbaras de pressão a 0,25° — da tua rua ao planeta inteiro.',
 'Rain radar':'Radar de chuva','Hourly & 7-day':'Por hora e 7 dias',
 'Sky Explained':'Céu Explicado','Explained, not just shown.':'Explicado, não só mostrado.',
 'Pressure, fronts, jet streams and sea breezes translated into plain language — why it’s warm, why it will rain, and what comes next.':'Pressão, frentes, correntes de jato e brisas marítimas traduzidas em palavras simples — porque está calor, porque vai chover e o que aí vem.',
 'Synoptic patterns':'Padrões sinóticos','Plain language':'Linguagem simples','Why it feels like this':'Porque se sente assim',
 'Mild Atlantic air arrives ahead of a warm front, while falling pressure brings cloud in from the west by late afternoon.':'Ar ameno do Atlântico chega à frente de uma frente quente, enquanto a descida da pressão traz nuvens de oeste ao fim da tarde.',
 'Pressure':'Pressão','3 h trend':'Tendência 3 h','Front':'Frente','Warm · W':'Quente · O',
 'Your day':'O teu dia','Made for your day.':'Feito para o teu dia.',
 'Air quality and pollen, UV, sea and surf, official warnings — and a SkyScore for the best hours to run, shoot photos or stargaze.':'Qualidade do ar e pólen, UV, mar e surf, avisos oficiais — e um SkyScore com as melhores horas para correr, fotografar ou observar as estrelas.',
 'UV & surf':'UV e surf','Warnings':'Avisos','Best window':'Melhor janela','Running':'Corrida','Photography':'Fotografia','Stargazing':'Observação de estrelas',
 'Terminal & lab':'Terminal e laboratório','For the curious.':'Para os curiosos.',
 'Compare Earth’s extremes, simulate atmospheric physics, or query raw telemetry in the built-in Skylab Terminal.':'Compara os extremos da Terra, simula física da atmosfera ou consulta dados brutos no Terminal Skylab integrado.',
 'CLI terminal':'Terminal CLI','Physics lab':'Laboratório de física','CSV export':'Exportação CSV','Jump somewhere unexpected':'Salta para um sítio inesperado',
 'Science, daily':'Ciência, todos os dias','A new one every midnight.':'Um novo todas as meias-noites.',
 'Kármán line':'Linha de Kármán','Now, look up at your own sky.':'Agora, olha para o teu céu.',
 'Free, privacy-first, and built on open data. Choose a place to begin.':'Gratuito, focado na privacidade e feito com dados abertos. Escolhe um sítio para começar.',
 'Built on open science':'Feito com ciência aberta',
 'Forecasts, sea and climate history':'Previsões, mar e histórico climático','Wind, temperature and pressure maps':'Mapas de vento, temperatura e pressão',
 'Global rain radar':'Radar de chuva global','Rain radar tiles':'Radar de chuva','Weather warnings for Portugal':'Avisos meteorológicos de Portugal','Pollen data':'Dados de pólen',
 'Privacy':'Privacidade','Contact':'Contacto',
 'Troposphere':'Troposfera','Stratosphere':'Estratosfera','Mesosphere':'Mesosfera','Thermosphere':'Termosfera',
 'Location access is blocked. Search for a city instead.':'Acesso à localização bloqueado. Pesquisa antes uma cidade.',
 'Couldn’t get your location. Try again or search a city.':'Não foi possível obter a tua localização. Tenta outra vez ou pesquisa uma cidade.',
 'Fronts':'Frentes','Best today':'Melhor hoje','Warm front':'Frente quente','Atlantic air':'Ar do Atlântico','PM cloud':'Nuvens à tarde',
 'Show another fact':'Mostrar outro facto','Another fact':'Outro facto',
 'Daily atmospheric science':'Ciência da atmosfera, todos os dias',
 'Sample':'Exemplo','outdoor windows':'janelas exteriores','Warm Front':'Frente Quente',
 'Telemetry sample':'Amostra de telemetria',
 'Tools & Preferences':'Ferramentas e preferências','Tools':'Ferramentas','Language':'Idioma',
 'Locate Me':'Localizar-me','Surprise Location':'Local surpresa','Install App':'Instalar app',
 'Hurricane tracker':'Monitor de furacões','Terminal View':'Vista de Terminal','Clear':'Limpar','Sign In':'Iniciar sessão'
});
/* footer, páginas estáticas, fotografia do dia e polimento M6 — EN → PT */
Object.assign(PT,{
 /* rodapé e cabeçalho estáticos */
 'Weather · atmosphere · science':'Tempo · atmosfera · ciência','Explore':'Explorar','Weather':'Tempo',
 'Sky Science':'Ciência do céu','Photo archive':'Arquivo de fotos','Sources':'Fontes','Project':'Projeto',
 'About':'Sobre','Terms':'Termos','Security':'Segurança','GitHub repository':'Repositório GitHub',
 'GitHub repository, opens in a new tab':'Repositório GitHub, abre num novo separador','MIT License':'Licença MIT',
 'Weather, with context · Portugal':'Tempo, com contexto · Portugal','Account / Sign In':'Conta / Iniciar sessão',
 'Skylab home':'Página inicial do Skylab','Footer':'Rodapé','Close':'Fechar','Report':'Denunciar','rain':'chuva','wind/clouds':'vento/nuvens','sat':'satélite','temp':'temperatura',
 'Photo of the Day':'Foto do Dia','Photo archive unavailable.':'Arquivo de fotos indisponível.',
 /* foto do dia — envio, denúncia e legenda */
 'Submit a photo':'Enviar uma foto',
 'One upload per 24 h · account ≥ 1 day old · email verified or Google. Moderated on-device, then server-side, then by Gemini at selection time.':'Um envio por 24 h · conta com ≥ 1 dia · email verificado ou Google. Moderada no dispositivo, depois no servidor e depois pelo Gemini na seleção.',
 'Click or drag an image here':'Clica ou arrasta uma imagem para aqui','Cancel':'Cancelar','Upload':'Enviar',
 'Not an image.':'Não é uma imagem.','Preparing image…':'A preparar a imagem…',
 'Could not read this image. Try another file.':'Não foi possível ler esta imagem. Tenta outro ficheiro.',
 'Checking…':'A verificar…','Uploading…':'A enviar…','Submitted for review. Thank you!':'Enviada para revisão. Obrigado!',
 'Rejected:':'Rejeitada:','Upload failed.':'Falha no envio.',
 'Your account must be at least 1 day old to upload.':'A tua conta tem de ter pelo menos 1 dia para enviar.',
 'Please verify your email (or sign in with Google) before uploading.':'Confirma o teu email (ou inicia sessão com o Google) antes de enviar.',
 'This account is banned from uploading.':'Esta conta está impedida de enviar.',
 'You can only upload 1 photo per 24 hours.':'Só podes enviar 1 foto a cada 24 horas.',
 'This photo was rejected by content moderation.':'Esta foto foi rejeitada pela moderação de conteúdo.',
 'No file chosen.':'Nenhum ficheiro escolhido.','Image is too large (max 20 MB).':'A imagem é demasiado grande (máx. 20 MB).',
 'This image looks inappropriate and was blocked on your device.':'Esta imagem parece inapropriada e foi bloqueada no teu dispositivo.',
 'Sign in to upload.':'Inicia sessão para enviar.',
 'Server rejected the session token. Please sign out and sign in again.':'O servidor rejeitou a sessão. Termina sessão e inicia-a de novo.',
 'Database error. Please try again.':'Erro na base de dados. Tenta novamente.',
 'Storage error. Please try again.':'Erro no armazenamento. Tenta novamente.',
 'Server error. Please try again.':'Erro no servidor. Tenta novamente.',
 'Report photo':'Denunciar foto',"What's wrong with this photo?":'O que está mal nesta foto?',
 'Not safe for work':'Conteúdo impróprio','Not a weather / sky photo':'Não é uma foto de tempo/céu',
 'Spam':'Spam','Copyright issue':'Problema de direitos de autor','Something else':'Outra coisa',
 'Sign in to report':'Inicia sessão para denunciar','Could not submit':'Não foi possível enviar',
 'Report submitted. Thank you.':'Denúncia enviada. Obrigado.','Network error':'Erro de rede',
 'Anonymous':'Anónimo','via Wikimedia Commons':'via Wikimedia Commons',
 /* arquivo de fotos (página própria) */
 'Back to Skylab':'Voltar ao Skylab','The Archive':'O Arquivo',
 'A collection of skies from the SkyLab community and Wikimedia Commons. One frame for every day.':'Uma coleção de céus da comunidade SkyLab e da Wikimedia Commons. Um registo para cada dia.',
 'No archived photos yet':'Ainda não há fotos arquivadas',
 'The first Photo of the Day is live on the homepage. Check back tomorrow to see it here.':'A primeira Foto do Dia está na página inicial. Volta amanhã para a ver aqui.',
 'Go to Homepage':'Ir para a página inicial','Archive unavailable.':'Arquivo indisponível.',
 'You appear to be offline':'Pareces estar sem ligação','The photo archive needs a connection the first time you open it.':'O arquivo de fotos precisa de ligação na primeira vez que o abres.',
 /* radar / vento / tempo */
 'Wind speed (colours) and direction (moving particles) · NOAA GFS':'Velocidade do vento (cores) e direção (partículas em movimento) · NOAA GFS',
 'forecast':'previsão','now':'agora','Weather data by Open-Meteo.com':'Dados meteorológicos por Open-Meteo.com',
 'Weather data by Open-Meteo.com (CC BY 4.0)':'Dados meteorológicos por Open-Meteo.com (CC BY 4.0)',
 'wind, temp & isobars':'vento, temperatura e isóbaras',
 'RainViewer · nowcast Lucas–Kanade +60 min':'RainViewer · nowcast Lucas–Kanade +60 min',
 'Extrapolate the radar 60 minutes with optical flow (Lucas–Kanade)':'Extrapola o radar 60 minutos com fluxo ótico (Lucas–Kanade)',
 /* atmosfera / ciência */
 'US AQI':'IQA dos EUA','GFS CAPE':'CAPE GFS','Sunrise or sunset unavailable':'Nascer ou pôr do sol indisponível',
 'Air quality index over the next 24 hours':'Índice de qualidade do ar nas próximas 24 horas',
 'Show / hide password':'Ver / ocultar senha',
 /* landing — países, cidades extremas e notas */
 'Japan':'Japão','United States':'Estados Unidos','Australia':'Austrália','Iceland':'Islândia',
 'United Arab Emirates':'Emirados Árabes Unidos','Lisbon':'Lisboa','Russia':'Rússia','India':'Índia',
 'Singapore':'Singapura','Ecuador':'Equador','Egypt':'Egito','Canada':'Canadá','Kenya':'Quénia',
 'Sakha, Russia':'Iacútia, Rússia','Meghalaya, India':'Meghalaya, Índia','Tierra del Fuego, Argentina':'Terra do Fogo, Argentina',
 'Cairo':'Cairo','Nairobi':'Nairóbi','Oymyakon':'Oymyakon','Cherrapunji':'Cherrapunji','Ushuaia':'Ushuaia',
 'Quito':'Quito','Vancouver':'Vancouver','FIELD NOTE · DARK-SKY OBSERVATION':'NOTA DE CAMPO · OBSERVAÇÃO DO CÉU NOTURNO',
 'SkyLab — Weather & Science':'SkyLab — Tempo e Ciência','LIVE · OPEN-METEO':'EM DIRETO · OPEN-METEO',
 '· preview limit · sign in to continue in the full Terminal':'· limite de teste · inicia sessão para continuar no Terminal completo',
 'The preview limit was reached. Sign in to keep using the Terminal.':'Limite de teste atingido. Inicia sessão para continuares a usar o Terminal.',
 /* conta */
 'Account':'Conta','Error signing in with Google.':'Erro ao iniciar sessão com o Google.',
 'Could not start Google Sign-In. Please try again.':'Não foi possível iniciar o início de sessão Google. Tenta novamente.',
 /* terminal — moldura visível */
 'Skylab Atmospheric Physics Terminal':'Terminal de Física da Atmosfera do Skylab',
 'SKYLAB // ATMOSPHERIC PHYSICS TERMINAL':'SKYLAB // TERMINAL DE FÍSICA DA ATMOSFERA',
 'OPERATOR: LEVEL-2 TELEMETRY LINK':'OPERADOR: LIGAÇÃO DE TELEMETRIA NÍVEL 2',
 'STREAM: ACTIVE':'FLUXO: ATIVO','Quick commands':'Comandos rápidos',
 'Copy the previous output':'Copiar a saída anterior','Copy last':'Copiar último',
 'Cycle modern / retro / amber':'Alternar moderno / retro / âmbar','Theme: modern':'Tema: moderno',
 'Toggle Fullscreen':'Alternar ecrã inteiro','Close Terminal (Esc)':'Fechar terminal (Esc)',
 'Close Terminal':'Fechar terminal','Terminal command':'Comando do terminal'
});

/* terminal — grupos, resumos de comandos e rótulos de saída (PT) */
Object.assign(PT,{
 'DATA & STATE':'DADOS E ESTADO','PARSING & FILTERING':'ANÁLISE E FILTRAGEM','ATMOSPHERIC MATH':'MATEMÁTICA ATMOSFÉRICA',
 'COMPARISON':'COMPARAÇÃO','VISUALIZATION':'VISUALIZAÇÃO','EXPORT':'EXPORTAÇÃO','SYSTEM':'SISTEMA',
 'METRICS':'MÉTRICAS','THERMODYNAMICS · KNOWN-ANSWER TESTS':'TERMODINÂMICA · TESTES DE RESPOSTA CONHECIDA',
 '7-day table: min/max, rain, wind, UV, sunrise/sunset, solar energy':'Tabela de 7 dias: mín/máx, chuva, vento, UV, nascer/pôr do sol, energia solar',
 'ASCII skew-T plus convective diagnostics from the GFS profile column':'Skew-T ASCII e diagnóstico convectivo da coluna de perfil GFS',
 'ASCII sparkline / block chart of an hourly series':'Sparkline / gráfico de blocos ASCII de uma série horária',
 'Actual & saturation vapour pressure, VPD':'Pressão de vapor real e de saturação, VPD',
 'Air density from surface pressure & temperature (--moist = humid air)':'Densidade do ar a partir da pressão à superfície e da temperatura (--moist = ar húmido)',
 'Back-trajectory table (time, lat, lon, p, T, RH) from GFS history analyses':'Tabela de trajetórias inversas (hora, lat, lon, p, T, HR) das análises históricas GFS',
 'Beaufort number & description':'Número e descrição da escala de Beaufort',
 'C++ struct + const instance for ESP32/Arduino (--hours N adds forecast arrays)':'Struct C++ + instância const para ESP32/Arduino (--hours N acrescenta previsões)',
 'Clear the terminal output':'Limpar a saída do terminal',
 'Compare now with the value N hours ahead (+) or behind (−)':'Comparar agora com o valor N horas à frente (+) ou atrás (−)',
 'Convective Available Potential Energy (model value, or real GFS column with -loc/--gfs)':'Energia potencial disponível convectiva (valor do modelo, ou coluna GFS real com -loc/--gfs)',
 'Convective Inhibition (model value, or real GFS column with -loc/--gfs)':'Inibição convectiva (valor do modelo, ou coluna GFS real com -loc/--gfs)',
 'Copy the output of the previous command to the clipboard':'Copiar a saída do comando anterior para a área de transferência',
 'Current UTC time and local time at the context location':'Hora UTC atual e hora local no local em contexto',
 'Current snapshot + derived metrics as JSON':'Estado atual + métricas derivadas em JSON',
 'Density altitude (aircraft / drone performance)':'Altitude-densidade (desempenho de aeronaves / drones)',
 'Dew point from temperature & relative humidity (Magnus formula)':'Ponto de orvalho a partir da temperatura e humidade relativa (fórmula de Magnus)',
 'Dump the current state as a collapsible JSON tree':'Mostrar o estado atual como árvore JSON recolhível',
 'Equivalent potential temperature (moist-static energy proxy)':'Temperatura potencial equivalente (indicador de energia húmida)',
 'Export the context as CSV, a C++ struct for ESP32/Arduino, or JSON':'Exportar o contexto em CSV, struct C++ para ESP32/Arduino ou JSON',
 'Fetch Open-Meteo data for a city and set it as the active context':'Obter dados do Open-Meteo para uma cidade e defini-la como contexto ativo',
 'Fetch two places and print a side-by-side Δ matrix':'Obter dois locais e mostrar uma matriz Δ lado a lado',
 'Full atmospheric snapshot: thermo, wind, radiation, convection, soil, upper air':'Fotografia atmosférica completa: termodinâmica, vento, radiação, convecção, solo, ar superior',
 'Heat index & apparent thermal deviation':'Índice de calor e desvio térmico aparente',
 'Hourly rows as CSV (--hours rows from now, default 24)':'Linhas horárias em CSV (--hours linhas a partir de agora, por omissão 24)',
 'Lifting Condensation Level (estimated cloud-base height)':'Nível de condensação por levantamento (altura estimada da base das nuvens)',
 'List commands, or show the manual of one':'Listar comandos ou mostrar o manual de um',
 'List every variable in the context with unit and current value':'Listar todas as variáveis do contexto com unidade e valor atual',
 'List the command history (-c to wipe it)':'Listar o histórico de comandos (-c para o apagar)',
 'Low-level vector wind shear, 10 m → 80 m':'Cisalhamento vetorial do vento à superfície, 10 m → 80 m',
 'Min / max / mean / median / σ / trend for a variable over a window':'Mín / máx / média / mediana / σ / tendência de uma variável numa janela',
 'Monthly outlook (ECMWF ensemble, up to 46 days): weekly temperature, rain and member spread':'Previsão mensal (conjunto ECMWF, até 46 dias): temperatura, chuva e dispersão semanal',
 'Potential temperature':'Temperatura potencial',
 'Pressure altitude':'Altitude-pressão',
 'Print text':'Imprimir texto',
 'Run an atmospheric calculation on the current state (calc to list metrics)':'Fazer um cálculo atmosférico no estado atual (calc lista as métricas)',
 'Run dynamic physics simulations (thermal inversion, Gaussian plume dispersion, parcel sounding)':'Correr simulações de física dinâmica (inversão térmica, pluma gaussiana, som de parcela)',
 'Show the active context (location, rows, variables, cache)':'Mostrar o contexto ativo (local, linhas, variáveis, cache)',
 'Show today’s Photo of the Day, or open archive/submit/report':'Mostrar a Foto do Dia de hoje, ou abrir arquivo/enviar/denunciar',
 "Show today's Photo of the Day, or open archive/submit/report":'Mostrar a Foto do Dia de hoje, ou abrir arquivo/enviar/denunciar',
 'Sound of speed':'Velocidade do som','Speed of sound':'Velocidade do som',
 'Sunrise, sunset, day length and next solar event':'Nascer do sol, pôr do sol, duração do dia e próximo evento solar',
 'Surface radiative budget (Direct, Diffuse, GHI, Clearness Index & Net Flux)':'Balanço radiativo à superfície (direta, difusa, GHI, índice de claridade e fluxo líquido)',
 'Switch look: modern (light), retro (green phosphor CRT), amber (amber CRT)':'Mudar o aspeto: moderno (claro), retro (CRT fósforo verde), âmbar (CRT âmbar)',
 'Synoptic analysis: significant PMSL highs/lows and indicative 850 hPa fronts':'Análise sinótica: altas/baixas significativas de PMSL e frentes indicativas a 850 hPa',
 'Table of selected variables: now + forecast steps':'Tabela de variáveis selecionadas: agora + passos de previsão',
 'UV index & category, with clear-sky comparison':'Índice UV e categoria, com comparação de céu limpo',
 'Upper-air levels (850/500 hPa), lapse rate and stability':'Níveis superiores (850/500 hPa), gradiente térmico e estabilidade',
 'Use offline synthetic data instead of the live API':'Usar dados sintéticos offline em vez da API em direto',
 'Vertical GFS profile: pressure levels, temperature, dew point, humidity, wind and height':'Perfil vertical GFS: níveis de pressão, temperatura, ponto de orvalho, humidade, vento e altura',
 'Water-vapour mixing ratio':'Razão de mistura de vapor de água',
 'Wet-bulb temperature':'Temperatura de bolbo húmido',
 'Wind chill factor & convective convective thermal loss':'Fator de sensação de frio e perda térmica convectiva',
 /* rótulos de saída do terminal (agora, calc, tabelas) */
 'temperature':'temperatura','apparent':'sensação','dew point':'ponto de orvalho','spread T−Td':'diferença T−Td',
 'humidity':'humidade','surface pressure':'pressão à superfície','MSL pressure':'pressão ao nível do mar','wet-bulb':'bolbo húmido',
 'air density':'densidade do ar','mixing ratio':'razão de mistura','wind 10 m':'vento 10 m','wind 80 m':'vento 80 m','gusts':'rajadas',
 'shear 10→80 m':'cisalhamento 10→80 m','boundary layer':'camada limite','speed of sound':'velocidade do som',
 'shortwave (GHI)':'onda curta (GHI)','direct normal (DNI)':'direta normal (DNI)','diffuse (DHI)':'difusa (DHI)',
 'UV index':'Índice UV','clouds total':'nuvens total','clouds L / M / H':'nuvens B / M / A','visibility':'visibilidade',
 'lifted index':'índice de levantamento','freezing level':'nível de congelamento','precipitation':'precipitação',
 'precip. prob.':'prob. precipitação','snowfall':'queda de neve','soil temp (0 cm)':'temp. solo (0 cm)',
 'soil moisture (0–1 cm)':'humidade do solo (0–1 cm)',
 'input T':'entrada T','input Td':'entrada Td','input RH':'entrada HR','input p':'entrada p','RESULT':'RESULTADO','source':'fonte','parcel':'parcela',
 'vapour pressure e':'pressão de vapor e','API dew_point_2m':'dew_point_2m da API',
 'LCL (ASL)':'LCL (nível do mar)','T at LCL':'T no LCL','p at LCL':'p no LCL',
 'oppressive':'abafado','humid':'húmido','comfortable':'confortável','dry':'seco','very dry':'muito seco',
 'fog / very low stratus likely':'nevoeiro / estratos muito baixos prováveis','low cloud base':'base de nuvens baixa',
 'typical cumulus base':'base típica de cúmulos','high base, dry boundary layer':'base alta, camada limite seca',
 'none / negligible':'nenhuma / desprezável','marginal instability':'instabilidade marginal','moderate instability':'instabilidade moderada',
 'strong instability':'instabilidade forte','extreme instability':'instabilidade extrema',
 'extremely unstable':'extremamente instável','very unstable':'muito instável','unstable':'instável','marginally stable':'marginalmente estável','stable':'estável',
 'low':'baixo','moderate':'moderado','high':'alto','very high':'muito alto','extreme':'extremo',
 '[01] THERMODYNAMICS & MOISTURE':'[01] TERMODINÂMICA E HUMIDADE','[02] KINEMATICS':'[02] CINEMÁTICA',
 '[03] RADIATION & CLOUDS':'[03] RADIAÇÃO E NUVENS','[04] CONVECTION & PRECIPITATION':'[04] CONVECÇÃO E PRECIPITAÇÃO',
 '[05] SURFACE & SOIL':'[05] SUPERFÍCIE E SOLO','[06] UPPER AIR':'[06] AR SUPERIOR',

 'humid air: partial pressures of dry air + vapour':'ar húmido: pressões parciais do ar seco + vapor',
 'dry-air approximation (add --moist for humid air)':'aproximação de ar seco (acrescenta --moist para ar húmido)',
 'extreme heat stress (limit of human survivability ≈ 35 °C)':'stress térmico extremo (limite de sobrevivência humana ≈ 35 °C)',
 'dangerous heat stress':'stress térmico perigoso','below heat-stress thresholds':'abaixo dos limiares de stress térmico',
 'very high — tropical-like air mass, strong convective potential':'muito alta — massa de ar tropical, forte potencial convectivo',
 'warm & moist':'quente e húmida','moderate / dry air mass':'massa de ar moderada / seca',
 'Heat index is equal to dry-bulb temperature below threshold':'O índice de calor é igual à temperatura de bolbo seco abaixo do limiar',
 'Wind chill is equal to ambient temperature under mild/calm conditions':'A sensação de frio é igual à temperatura ambiente em condições amenas/calmas',
 'strong low-level shear':'cisalhamento forte à superfície','moderate shear':'cisalhamento moderado','weak shear':'cisalhamento fraco',
 'strong cap — convection needs a strong trigger':'tampa forte — a convecção precisa de um gatilho forte','weak cap':'tampa fraca','little or no inhibition':'pouca ou nenhuma inibição',
 'Surface energy surplus (driving upward sensible & latent heat flux)':'Excedente de energia à superfície (fluxo ascendente de calor sensível e latente)',
 'Surface radiative cooling deficit (nighttime/inversion regime)':'Défice radiativo de arrefecimento à superfície (noite/inversão)',
 'DATE':'DATA','TMIN':'TMIN','TMAX':'TMAX','RAIN':'CHUVA','WIND':'VENTO','GUST':'RAJADA','RISE':'NASCER','SET':'PÔR',
 'METRIC':'MÉTRICA','VALUE':'VALOR','UNIT':'UNIDADE','NOTE':'NOTA','CHECK':'TESTE','GOT':'OBTIDO','EXPECTED':'ESPERADO'
});

const LOW={};Object.values(LABEL).forEach(en=>{if(PT[en])LOW[en.toLowerCase()]=PT[en].toLowerCase()});
const TW={Freezing:'Gelado',Cold:'Frio',Cool:'Fresco',Mild:'Ameno',Warm:'Quente',Hot:'Muito quente'};
const WW={'calm':'calmo','a light breeze':'com brisa ligeira','breezy':'com vento moderado','windy':'ventoso','gusty':'com rajadas'};
const RCP={'within the hour':'com chuva provável na próxima hora','later today':'com chuva provável mais tarde','this evening':'com chuva provável ao fim do dia'};
const UVL={Low:'Baixo',Moderate:'Moderado',High:'Alto','Very high':'Muito alto',Extreme:'Extremo'};
const onD=x=>x=='today'?'hoje':/^(sábado|domingo)/i.test(x)?'no '+x:'na '+x;
const dec=s=>String(s).replace('.',',');
const polN=n=>{const c=n[0].toUpperCase()+n.slice(1);return PT[c]||c};
const PT_RX=[
 [/^Question (\d+) of (\d+)$/,'Pergunta $1 de $2'],
 [/^(Freezing|Cold|Cool|Mild|Warm|Hot) and (calm|a light breeze|breezy|windy|gusty), (.+?)(, rain falling now|, with rain likely (within the hour|later today|this evening))?\.$/,
  (m,a,b,c,rc,w)=>`${TW[a]} e ${WW[b]}, ${LOW[c]||c}${rc?(w?', '+RCP[w]:', a chover agora'):''}.`],
 [/^Feels like (-?\d+)° · High (-?\d+)° · Low (-?\d+)°$/,'Sensação de $1° · Máx. $2° · Mín. $3°'],
 [/^(\d+)% chance of rain$/,'$1% de probabilidade de chuva'],
 [/^(\d+)% rain chance in the next 3 hours$/,'$1% de probabilidade de chuva nas próximas 3 horas'],
 [/^Rain in about (\d+) min$/,'Chuva dentro de cerca de $1 min'],
 [/^This week: (?:snow arrives (.+?)|rain arrives (.+?)|skies stay dry all week)\. Warmest (.+) at (-?\d+)°, coolest (.+) at (-?\d+)°\.$/,
  (m,sn,rn,w,a,c,b)=>`Esta semana: ${sn?'neve '+onD(sn):rn?'chuva '+onD(rn):'o céu mantém-se limpo toda a semana'}. Mais quente ${onD(w)}, ${a}°; mais frio ${onD(c)}, ${b}°.`],
 [/^(\d+)% illuminated$/,'$1% iluminada'],
 [/^UV · (Low|Moderate|High|Very high|Extreme)$/,(m,l)=>'UV · '+UVL[l]],
 [/^(.*?)\s*· (\d+)% rain$/,(m,a,b)=>`${a?a+' ':''}· ${b}% de chuva`],
 [/^Comfort score (\d+) out of 100$/,'Índice de conforto $1 em 100'],
 [/^Air quality index (\d+)$/,'Índice de qualidade do ar $1'],
 [/^Tomorrow (\+|−)(\d+)s$/,'Amanhã $1$2 s'],
 [/^Next (\d+) days$/,'Próximos $1 dias'],
 [/^(\d+) right of (\d+)$/,'$1 certas em $2'],
 [/^(.+) pollen is running high\. Keep windows closed, consider an antihistamine before symptoms start, and shower after time outdoors\.$/,
  (m,n)=>`Pólen elevado (${polN(n.toLowerCase()).toLowerCase()}). Mantém as janelas fechadas, pondera tomar um anti-histamínico antes de os sintomas começarem e toma banho depois de estares ao ar livre.`],
 [/^Pollen is moderate, led by (.+)\. Sensitive people may notice mild symptoms\.$/,
  (m,n)=>`Pólen moderado, sobretudo de ${polN(n).toLowerCase()}. Pessoas sensíveis podem notar sintomas ligeiros.`],
 [/^(.*) · now$/,'$1 · agora'],[/^(.*) · (\d+) min ago$/,'$1 · há $2 min'],[/^(.*) · ([\d.]+) h ago$/,'$1 · há $2 h'],
 [/^Loading frames (\d+)\/(\d+)…$/,'A carregar imagens $1/$2…'],
 [/^Units: (.*)$/,'Unidades: $1'],
 [/^(\d+) warnings?$/,(m,n)=>`${n} aviso${n=='1'?'':'s'}`],
 [/^Open the forecast for (.+)$/,'Abrir a previsão de $1'],
 [/^(.*) Check your connection and try again\.$/,(m,a)=>`${PT[a]||a} Verifica a ligação e tenta novamente.`],
 [/^(Light|Moderate|Heavy) rain · up to ([\d.]+) mm\/h$/,(m,l,v)=>`Chuva ${l=='Light'?'fraca':l=='Moderate'?'moderada':'forte'} · até ${dec(v)} mm/h`],
 /* corpo das notificações */
 [/^Thunderstorm activity at (.+)\. Stay away from open ground and tall objects\.$/,'Atividade de trovoada em $1. Afasta-te de terrenos abertos e de objetos altos.'],
 [/^Heavy rain at (.+)\. Watch for flooded roads\.$/,'Chuva forte em $1. Atenção a estradas inundadas.'],
 [/^Heavy snow at (.+)\. Allow extra travel time\.$/,'Neve forte em $1. Conta com mais tempo de viagem.'],
 [/^Wind near (.+) at (.+)\. Secure loose objects\.$/,'Vento perto de $1 em $2. Prende os objetos soltos.'],
 [/^(-?\d+)° at (.+)\. Drink water and avoid the midday sun\.$/,'$1° em $2. Bebe água e evita o sol do meio-dia.'],
 [/^(-?\d+)° at (.+)\. Limit time outside and cover exposed skin\.$/,'$1° em $2. Limita o tempo lá fora e cobre a pele exposta.'],
 [/^UV index (\d+) today in (.+)\. Use sunscreen and seek shade\.$/,'Índice UV $1 hoje em $2. Usa protetor solar e procura sombra.'],
 [/^Heavy rain is likely within a few hours in (.+)\.$/,'É provável chuva forte dentro de poucas horas em $1.'],
 [/^Air quality index is (\d+) in (.+)\. Limit outdoor exertion\.$/,'O índice de qualidade do ar é $1 em $2. Limita o esforço ao ar livre.'],
 [/^(Low|Moderate|High|Very high) pollen risk in (.+?)(?:, led by (.+?))?\. Keep windows closed if you are allergic\.$/,
  (m,l,p,t)=>`Risco de pólen ${(UVL[l]||l).toLowerCase()} em ${p}${t?', sobretudo de '+polN(t).toLowerCase():''}. Mantém as janelas fechadas se fores alérgico.`],
 [/^It is raining at (.+)\.$/,'Está a chover em $1.'],
 [/^Rain expected at (.+) in about (\d+) min\.$/,'Chuva prevista em $1 dentro de cerca de $2 min.'],
 [/^Rain stops in about (\d+) min$/,'A chuva pára dentro de cerca de $1 min'],
];

/* nomes de pólen (Atmospore) → PT; comparação sem distinguir maiúsculas */
const PT_POLLEN={
 'Birch':'Bétula','Birch family':'Família da bétula','Hazel':'Aveleira','Alder':'Amieiro',
 'Pine':'Pinheiro','Spruce':'Abeto','Pine family':'Família do pinheiro',
 'Elm':'Ulmeiro','Willow':'Salgueiro','Oak':'Carvalho','Maple':'Bordo','Poplar':'Choupo',
 'Cypress':'Cipreste','Plane tree':'Plátano','Ash':'Freixo',
 'Timothy Grass':'Rabo-de-gato','Ryegrass':'Azevém',
 'Cock\'s-foot':'Panasco','Cock’s-foot':'Panasco',
 'False Oat-grass':'Aveia-Perene','Bluegrass':'Capim-Azul',
 'Nettle':'Urtiga','Mugwort':'Artemísia','Ragweed':'Ambrósia',
 'Very low':'Muito baixo',
 'Bermuda Grass':'Relva Bermuda'
};
const PTL=Object.fromEntries(Object.entries(PT_POLLEN).map(([k,v])=>[k.toLowerCase(),v]));

function trStr(s){
 if(LANG!='pt'||!/[A-Za-z]/.test(s))return s;
 const d=PT[s];if(d!==undefined)return d;
 const pl=PTL[s.toLowerCase()];if(pl!==undefined)return pl;
 for(const[rx,f]of PT_RX){const m=s.match(rx);if(m)return typeof f=='function'?f(...m):s.replace(rx,f)}
 return s;
}
const tr=trStr;

/* tradutor do DOM: guarda o inglês original de cada nó e reaplica ao mudar de idioma */
const ORIG=new WeakMap(),AORIG=new WeakMap(),TR_ATTRS=['placeholder','title','aria-label'];
function trText(n){
 if(!n.parentNode||/^(SCRIPT|STYLE)$/.test(n.parentNode.nodeName))return;
 const raw=n.nodeValue,rec=ORIG.get(n),en=rec&&raw===rec.pt?rec.en:raw;
 if(LANG!='pt'){if(en!==raw)n.nodeValue=en;ORIG.delete(n);return}
 const m=en.match(/^(\s*)([\s\S]*?)(\s*)$/);
 if(!m[2])return;
 const pt=trStr(m[2]);
 if(pt===m[2]){ORIG.delete(n);return}
 if(n.parentNode.closest&&n.parentNode.closest('[translate="no"]'))return;   // literais de código/CLI ficam como estão
 const out=m[1]+pt+m[3];ORIG.set(n,{en,pt:out});
 if(out!==raw)n.nodeValue=out;
}
function trAttr(el,a){
 const v=el.getAttribute(a);if(v==null)return;
 const o=AORIG.get(el)||{},rec=o[a],en=rec&&v===rec.pt?rec.en:v,pt=trStr(en);
 if(pt!==en)o[a]={en,pt};else delete o[a];
 AORIG.set(el,o);if(pt!==v)el.setAttribute(a,pt);
}
function trTree(root){
 if(root.nodeType==3)return trText(root);
 if(root.nodeType!=1)return;
 const w=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
 let n;while((n=w.nextNode()))trText(n);
 const els=root.querySelectorAll?[...root.querySelectorAll('[placeholder],[title],[aria-label]')]:[];
 if(root.matches&&root.matches('[placeholder],[title],[aria-label]'))els.push(root);
 els.forEach(el=>TR_ATTRS.forEach(a=>trAttr(el,a)));
}
let indRaf=0;
new MutationObserver(ms=>{
 for(const m of ms){
  if(m.type=='characterData')trText(m.target);
  else if(m.type=='attributes')trAttr(m.target,m.attributeName);
  else m.addedNodes.forEach(trTree);
 }
  if(!indRaf)indRaf=requestAnimationFrame(()=>{indRaf=0;if(typeof moveInd==='function')moveInd()});          // as abas mudam de largura
}).observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:TR_ATTRS});

const META_L={en:{t:'Skylab — Weather & Science',d:'Skylab is an advanced, privacy-first weather forecasting and atmospheric science platform featuring live global radar, synoptic pattern analysis, and interactive telemetry.'},
 pt:{t:'Skylab — Tempo e Ciência',d:'O Skylab é uma plataforma avançada de previsão do tempo e ciência da atmosfera, focada na privacidade, com radar global em direto, análise de padrões sinóticos e telemetria interativa.'}};
function paintMeta(){
 const m=META_L[LANG==='pt'?'pt':'en'];
 const set=(sel,attr,val)=>{const el=document.querySelector(sel);if(el)el.setAttribute(attr,val)};
 set('meta[name="description"]','content',m.d);set('meta[property="og:title"]','content',m.t);
 set('meta[property="og:description"]','content',m.d);set('meta[name="twitter:title"]','content',m.t);
 set('meta[name="twitter:description"]','content',m.d);
}
function paintLang(swap){
 const i=$('#lngi'),t=$('#lngt'),b=$('#lng');if(!i)return;
 i.src=LANG=='pt'?'portugal-icon.png':'us-icon.png';
 t.textContent=LANG.toUpperCase();
 b.title=b.ariaLabel=LANG=='pt'?'Mudar para inglês':'Switch to Portuguese';
 if(swap&&!still){i.classList.remove('swap');void i.offsetWidth;i.classList.add('swap')}
 paintMeta();
}
function setLang(l){
 if(l==LANG)return;
 LANG=l;lsSet('lang',l);document.documentElement.lang=l;
  setUnit(l=='pt'?'c':'f',true,true);   // o idioma define as unidades (o botão °C/°F continua a poder mudá-las)
 trTree(document.body);paintLang(true);
 if(typeof updateAuthUI === 'function') updateAuthUI();
 if(typeof pvRender==='function'&&$('#privPage')&&!$('#privPage').hidden){const p=$('#privPage');p.dataset.lang=l;pvRender()}
 if(typeof prefsPageRefresh==='function')prefsPageRefresh();
 if(typeof authModalOpen!=='undefined'&&authModalOpen&&typeof authSetMode==='function')authSetMode(authMode);
 if(typeof hOpen!=='undefined'&&hOpen&&typeof hurrPaint==='function')hurrPaint();
 if(typeof favOpen!=='undefined'&&favOpen&&typeof favPaint==='function')favPaint(false);
 if(data)render();else if(!place&&main.classList.contains('lnd'))landing();   // relê T2()/tr() na landing WebGL ao mudar PT ↔ EN
}
$('#lng').onclick=()=>setLang(LANG=='pt'?'en':'pt');
paintLang();trTree(document.body);


