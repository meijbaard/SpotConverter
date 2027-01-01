// sw.js — Service worker voor SpotConverter
// Strategie:
// - App shell (HTML/CSS/JS/afbeeldingen): cache-first met achtergrond-update (stale-while-revalidate)
// - Databestanden (CSV/JSON): network-first, zodat data online altijd vers is. Komt er
//   geen antwoord (of niet binnen NETWERK_WACHT ms), dan de bewaarde kopie; die krijgt
//   de kop X-Uit-Opslag mee, zodat de app kan melden van wanneer de gegevens zijn.
// - Alles wat nodig is om een spot te analyseren gaat al bij de installatie in de
//   cache: de app werkt na het eerste bezoek meteen offline.
// Verhoog VERSION bij elke release om oude caches op te ruimen.

const VERSION = 'v5.29.0';
const STATIC_CACHE = `spotconverter-static-${VERSION}`;
const DATA_CACHE = `spotconverter-data-${VERSION}`;

const PRECACHE_URLS = [
  './',
  'index.html',
  'disclaimer.html',
  'bronnen.html',
  'beperkingen.html',
  'assets/css/spotconverter.css',
  'assets/fonts/bricolage-latin.woff2',
  'assets/fonts/figtree-latin.woff2',
  'assets/fonts/caveat-merk.woff2',
  'assets/js/thema.js',
  'assets/js/iconen.js',
  'assets/js/beelden.js',
  'assets/js/bord.js',
  'assets/js/app.js',
  'assets/js/state.js',
  'assets/js/api.js',
  'assets/js/parser.js',
  'assets/js/routing.js',
  'assets/js/reizigers.js',
  'assets/js/gat.js',
  'assets/js/live.js',
  'assets/js/richting.js',
  'assets/js/paden.js',
  'assets/js/message.js',
  'assets/js/radar.js',
  'assets/js/kaart.js',
  'assets/js/stationinfo.js',
  'assets/js/dienstregeling.js',
  'assets/js/pdfstaat.js',
  'assets/js/weergave.js',
  'assets/js/zoeker.js',
  'assets/js/herkenning.js',
  'assets/js/doelkiezer.js',
  'assets/js/groepenkaart.js',
  'assets/js/kaartposter.js',
  'assets/js/meting.js',
  'assets/js/ui.js',
  'manifest.json',
  'assets/images/logo.webp',
  'assets/images/icoon-96.png',
  'assets/images/icoon-apple.png',
  'assets/images/loc_neutraal.svg'
];

// Zonder deze bestanden start de app niet of rekent hij anders dan online. Lukt er één
// niet, dan mislukt de installatie en probeert de browser het bij een volgend bezoek
// opnieuw; een vorige versie blijft intussen gewoon werken.
const DATA_URLS = [
  'stations.csv',
  'aliassen.json',
  'afstanden.csv',
  'goederenpaden.csv',
  'paden.json',
  'treinpatronen.json',
  'trajecten.json',
  'overgangen.json',
  'materieel.json',
  'afstanden_check/out_osm/osm_stations_coords.json',
  'extrapolatie.json',
  'snelheden.json',
  'richtingkennis.json'
];

// Fijn om te hebben, maar de app kan zonder: kaart, werkzaamheden en tekeningen
const EXTRA_DATA_URLS = ['reizigerspatroon.json', 'baanvakken.json', 'gaten.json', 'werkzaamheden.json', 'spoorkaart.json', 'spoorlijnen.json', 'nl_omtrek.json', 'spotgroepen.json'];
const EXTRA_STATIC_URLS = [
  '10100_.png', '186_.png', '189_.png', '18_.png', '18_rfo.png', '193_.png', '2454.png', '64_.png',
  'kameel.png', 'ice.png', 'mat24.png', 'mat46.png', 'mat54.png', 'motorpost.png', 'planv.png',
  'planv_karel.png', 'planv_rrreis.png', 'stopmachine.png', 'v100_rrf.png', 'v100_volkerrail.png',
  'vectron_dbc.svg', 'vectron_ell.svg', 'vectron_railpool.svg', 'vectron_rfo.svg', 'vectron_rood.svg',
  'vectron_wit.svg', 'wagon_auto.svg', 'wagon_container.svg', 'wagon_container2.svg', 'wagon_dicht.svg',
  'wagon_gas.svg', 'wagon_graan.svg', 'wagon_kalk.svg', 'wagon_ketel.svg', 'wagon_ketel2.svg',
  'wagon_kolen.svg', 'wagon_staal.svg', 'wagon_trailer.svg', 'wagon_trailer2.svg'
].map(naam => `assets/images/${naam}`);

const DATA_EXTENSIONS = /\.(csv|json)$/;
const NETWERK_WACHT = 3000; // ms; daarna de bewaarde kopie, als die er is
const KORTE_WACHT = 300;    // zolang het netwerk net nog te traag bleek
const MAX_GEDEELD = 100000; // tekens; van een lange chat telt het einde
const TRAAG_GEHEUGEN = 20000;
const OPGEVEN = 20000;      // een hangend verzoek houdt anders een verbinding bezet

let traagTot = 0;           // tot dit moment geldt KORTE_WACHT

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const [vast, data] = await Promise.all([caches.open(STATIC_CACHE), caches.open(DATA_CACHE)]);
    // 'reload' omzeilt de HTTP-cache van de browser, anders kan de precache gevuld
    // worden met verouderde bestanden van vóór de release. Data gaat met 'no-cache':
    // de pagina heeft die net opgehaald, dus de server hoeft alleen te bevestigen
    const vers = url => new Request(url, { cache: 'reload' });
    const nagevraagd = url => new Request(url, { cache: 'no-cache' });
    await Promise.all([
      vast.addAll(PRECACHE_URLS.map(vers)),
      data.addAll(DATA_URLS.map(nagevraagd))
    ]);
    await Promise.allSettled([
      ...EXTRA_DATA_URLS.map(url => data.add(nagevraagd(url))),
      ...EXTRA_STATIC_URLS.map(url => vast.add(vers(url)))
    ]);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(
        keys.filter(key => key !== STATIC_CACHE && key !== DATA_CACHE)
            .map(key => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

/**
 * Netwerk eerst, met de bewaarde kopie als vangnet: bij geen verbinding, bij een
 * serverfout (5xx) en als het antwoord langer dan NETWERK_WACHT uitblijft. Een
 * traag antwoord wordt nog wel afgemaakt en bewaard voor de volgende keer.
 */
async function netwerkEerst(event, zoekKopie, { opties, bewaar } = {}) {
  const stop = new AbortController();
  const opgeven = setTimeout(() => stop.abort(), OPGEVEN);
  const net = fetch(event.request, { ...opties, signal: stop.signal }).then(response => {
    clearTimeout(opgeven);
    // Alleen goede antwoorden bewaren: een 404 of 500 zou anders de werkende
    // offline-kopie overschrijven. Een volle opslag mag het antwoord niet tegenhouden
    if (bewaar && response.ok) {
      const kopie = response.clone();
      event.waitUntil(caches.open(bewaar).then(cache => cache.put(event.request, kopie)).catch(() => {}));
    }
    return response;
  });
  event.waitUntil(net.catch(() => clearTimeout(opgeven)));

  // Na één trage reactie wachten de volgende verzoeken kort: anders wacht de
  // gebruiker eerst op de pagina en daarna nog eens zo lang op de data
  const wacht = Date.now() < traagTot ? KORTE_WACHT : NETWERK_WACHT;
  let klok;
  const teLaat = new Promise(klaar => {
    klok = setTimeout(() => { traagTot = Date.now() + TRAAG_GEHEUGEN; klaar(); }, wacht);
  });
  const eerste = await Promise.race([net.catch(() => null), teLaat]);
  clearTimeout(klok);
  if (eerste) traagTot = 0;
  if (eerste && eerste.status < 500) return eerste;
  return (await zoekKopie()) || net;
}

/** De bewaarde kopie, gemerkt als zodanig (de Date-kop zegt van wanneer hij is). */
async function uitOpslag(request) {
  const kopie = await caches.match(request, { ignoreSearch: true });
  if (!kopie) return undefined;
  const headers = new Headers(kopie.headers);
  headers.set('X-Uit-Opslag', '1');
  return new Response(kopie.body, { status: kopie.status, statusText: kopie.statusText, headers });
}

/** De bewaarde pagina zelf (ook zonder .html, zoals de server hem geeft), anders de app. */
async function paginaUitOpslag(url) {
  const opties = { ignoreSearch: true };
  return (await caches.match(url.href, opties))
    || (await caches.match(`${url.origin}${url.pathname}.html`, opties))
    || caches.match('index.html');
}

/**
 * Tekst die via het deelmenu van het toestel binnenkomt. Hij blijft in het geheugen
 * tot de app erom vraagt: zo komt het bericht niet op de server, niet in het adres
 * en dus ook niet in de browsergeschiedenis.
 */
let gedeeld = '';

async function neemGedeeldeTekst(request) {
  let tekst = '';
  try {
    const velden = await request.formData();
    tekst = ['text', 'title', 'url'].map(veld => String(velden.get(veld) || '').trim()).find(Boolean) || '';
  } catch { /* niets leesbaars gedeeld: dan gewoon de app */ }
  gedeeld = tekst.slice(-MAX_GEDEELD);
  return Response.redirect(new URL(tekst ? '/#gedeeld' : '/', self.location.origin), 303);
}

// De app haalt de tekst één keer op
self.addEventListener('message', event => {
  if (event.data !== 'gedeelde-tekst') return;
  event.ports[0]?.postMessage(gedeeld);
  gedeeld = '';
});

self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method === 'POST' && url.origin === self.location.origin && url.pathname === '/delen') {
    event.respondWith(neemGedeeldeTekst(request));
    return;
  }
  if (request.method !== 'GET') return;

  if (url.origin !== self.location.origin) return; // fonts e.d. aan de browser laten
  if (url.pathname.startsWith('/live/')) return;   // actuele treintijden nooit uit de opslag

  // Databestanden; no-cache: altijd bij de server valideren zodat data echt vers is
  if (DATA_EXTENSIONS.test(url.pathname) && url.pathname !== '/manifest.json') {
    event.respondWith(netwerkEerst(event, () => uitOpslag(request), { opties: { cache: 'no-cache' }, bewaar: DATA_CACHE }));
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(netwerkEerst(event, () => paginaUitOpslag(url)));
    return;
  }

  // Overige statische assets: stale-while-revalidate
  event.respondWith(
    caches.match(request).then(cached => {
      const networkFetch = fetch(request)
        .then(response => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(STATIC_CACHE).then(cache => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => cached);
      return cached || networkFetch;
    })
  );
});
