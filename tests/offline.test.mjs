// Test sw.js in een nagebootste service worker: installatie en netwerkEerst.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { offlineTekst } from '../assets/js/ui.js';

const code = readFileSync(new URL('../sw.js', import.meta.url), 'utf8').replace('NETWERK_WACHT = 3000', 'NETWERK_WACHT = 30').replace('KORTE_WACHT = 300', 'KORTE_WACHT = 3');
const BASIS = 'https://voorbeeld.nl/';
const sleutel = r => new URL(typeof r === 'string' ? r : r.url, BASIS).href.split('?')[0];

function maakWorker(fetchImpl) {
    const opslag = new Map(), luisteraars = {};
    const open = async naam => {
        if (!opslag.has(naam)) opslag.set(naam, new Map());
        const m = opslag.get(naam);
        const cache = {
            put: async (r, antwoord) => { m.set(sleutel(r), antwoord); },
            add: async r => { const a = await fetchImpl(sleutel(r)); if (!a.ok) throw new Error('mislukt'); m.set(sleutel(r), a); },
            addAll: async lijst => { await Promise.all(lijst.map(cache.add)); }
        };
        return cache;
    };
    const caches = {
        open, keys: async () => [...opslag.keys()], delete: async k => opslag.delete(k),
        match: async r => { for (const m of opslag.values()) { const a = m.get(sleutel(r)); if (a) return a.clone(); } }
    };
    class Verzoek { constructor(url) { this.url = sleutel(url); this.method = 'GET'; } }
    vm.runInNewContext(code, {
        self: { addEventListener: (n, f) => { luisteraars[n] = f; }, location: new URL(BASIS), skipWaiting: async () => {}, clients: { claim: async () => {} } },
        caches, fetch: r => fetchImpl(sleutel(r)), Request: Verzoek, Response, Headers, URL, setTimeout, clearTimeout, Promise, AbortController, Date
    });
    const zend = async (naam, extra = {}) => {
        const wachten = []; let antwoord;
        luisteraars[naam]({ waitUntil: p => wachten.push(p), respondWith: p => { antwoord = p; }, ...extra });
        const uit = await antwoord;
        const klaar = Promise.all(wachten);
        if (naam === 'install') await klaar;
        return { uit, klaar };
    };
    const haal = (pad, mode = 'cors') => zend('fetch', { request: { url: BASIS + pad, method: 'GET', mode } });
    return { zend, haal };
}

const goed = url => new Response(`net:${url}`, { headers: { Date: 'Thu, 31 Dec 2026 20:00:00 GMT' } });

test('na de installatie werkt alles zonder netwerk, met een merkteken op de data', async () => {
    let net = async url => goed(url);
    const w = maakWorker(url => net(url));
    await w.zend('install');
    net = async () => { throw new TypeError('geen netwerk'); };
    for (const pad of ['trajecten.json', 'stations.csv', 'afstanden_check/out_osm/osm_stations_coords.json', 'spoorkaart.json']) {
        const { uit } = await w.haal(pad);
        assert.equal(await uit.text(), `net:${BASIS}${pad}`);
        assert.equal(uit.headers.get('X-Uit-Opslag'), '1', pad);
        assert.equal(uit.headers.get('Date'), 'Thu, 31 Dec 2026 20:00:00 GMT');
    }
    const pagina = async pad => (await (await w.haal(pad, 'navigate')).uit.text());
    assert.equal(await pagina('?q=10:00'), `net:${BASIS}`);
    assert.equal(await pagina('disclaimer.html'), `net:${BASIS}disclaimer.html`);
    assert.equal(await pagina('bronnen'), `net:${BASIS}bronnen.html`);
    assert.equal(await pagina('onbekend'), `net:${BASIS}index.html`);
});

test('installatie: verplichte data moet lukken, de kaart mag missen', async () => {
    const zonder = naam => maakWorker(async url => (url.endsWith(naam) ? new Response('', { status: 404 }) : goed(url)));
    await assert.rejects(zonder('trajecten.json').zend('install'));
    await zonder('spoorkaart.json').zend('install');
});

test('vers netwerk wint; traag of 5xx geeft de kopie, een 404 blijft een 404', async () => {
    let net = async url => goed(url);
    const w = maakWorker(url => net(url));
    await w.zend('install');

    net = async () => new Response('nieuw');
    let r = await w.haal('trajecten.json');
    assert.equal(await r.uit.text(), 'nieuw');
    assert.equal(r.uit.headers.get('X-Uit-Opslag'), null);
    await r.klaar;

    net = async () => new Response('stuk', { status: 502 });
    assert.equal(await (await w.haal('trajecten.json')).uit.text(), 'nieuw', 'serverfout: kopie, en die is niet overschreven');

    net = async () => new Response('weg', { status: 404 });
    assert.equal((await w.haal('trajecten.json')).uit.status, 404);

    net = () => new Promise(klaar => { setTimeout(() => klaar(new Response('laat')), 80); });
    r = await w.haal('trajecten.json');
    assert.equal(await r.uit.text(), 'nieuw', 'te traag: kopie');
    await r.klaar;
    net = async () => { throw new TypeError('geen netwerk'); };
    assert.equal(await (await w.haal('trajecten.json')).uit.text(), 'laat', 'het trage antwoord is alsnog bewaard');

    // Zonder kopie wacht hij op het netwerk, en zonder netwerk is het een fout
    net = () => new Promise(klaar => { setTimeout(() => klaar(new Response('eindelijk')), 80); });
    assert.equal(await (await w.haal('nieuw.json')).uit.text(), 'eindelijk');
    net = async () => { throw new TypeError('geen netwerk'); };
    await assert.rejects(w.haal('nooit.json'));
});

test('na één trage reactie wachten de volgende verzoeken kort, tot het netwerk weer vlot is', async () => {
    let net = async url => goed(url);
    const w = maakWorker(url => net(url));
    await w.zend('install');
    const duur = async pad => { const t = performance.now(); const r = await w.haal(pad); await r.uit.text(); return performance.now() - t; };
    net = () => new Promise(klaar => { setTimeout(() => klaar(new Response('laat')), 400); });
    assert.ok(await duur('trajecten.json') >= 25);
    assert.ok(await duur('stations.csv') < 20, 'tweede verzoek wacht kort');
    net = async url => goed(url);
    assert.equal((await w.haal('paden.json')).uit.headers.get('X-Uit-Opslag'), null);
    net = () => new Promise(klaar => { setTimeout(() => klaar(new Response('laat')), 400); });
    assert.ok(await duur('overgangen.json') >= 25, 'weer de volle wachttijd');
});

test('offlineTekst: alleen bij opgeslagen gegevens, met datum als die bekend is', () => {
    assert.equal(offlineTekst(null), null);
    assert.match(offlineTekst(new Date(2026, 11, 31, 20, 0), false), /^Offline: .* van 31 december.*20:00/);
    assert.match(offlineTekst(new Date(NaN), true), /^Traag of geen bereik: .*opgeslagen gegevens\. /);
});
