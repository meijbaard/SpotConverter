// Doelstation-info: OV-fiets en voorzieningen los van elkaar ophalen, met
// time-out en een zichtbare melding als de NS-dienst niet antwoordt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CACHE_MS, haalStationInfo, infoHtml, renderStationInfo, vatStationInfoSamen } from '../assets/js/stationinfo.js';
import { laadTestData } from './helpers/data.mjs';

laadTestData();

const OVFIETS = { payload: [{ locations: [{ open: 'Yes', extra: { rentalBikes: '42' } }] }] };
const VOORZIENINGEN = { payload: [{ name: 'Kiosk', stationFacilityType: 'FOOD_AND_DRINK' }] };

const antwoord = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

/** Nagebootste fetch: per endpoint een antwoord, een HTTP-fout, of 'hangt'. */
function nepFetch({ ovfiets, voorzieningen }) {
    return (url, opties = {}) => {
        const gedrag = url.includes('/ovfiets') ? ovfiets : voorzieningen;
        if (gedrag === 'hangt') {
            return new Promise((_, weiger) => {
                opties.signal?.addEventListener('abort', () => weiger(new Error('afgebroken')));
            });
        }
        if (typeof gedrag === 'number') return Promise.resolve(antwoord({}, gedrag));
        if (gedrag instanceof Error) return Promise.reject(gedrag);
        return Promise.resolve(antwoord(gedrag));
    };
}

test('stationinfo: beide bronnen werken → fietsen en voorzieningen, cachebaar', async () => {
    const r = await haalStationInfo('AMF', { fetchFn: nepFetch({ ovfiets: OVFIETS, voorzieningen: VOORZIENINGEN }) });
    assert.equal(r.gelukt, true);
    assert.match(r.html, /42 OV-fietsen/);
    assert.match(r.html, /Kiosk/);
    assert.doesNotMatch(r.html, /niet op te halen/);
});

test('stationinfo: OV-fiets faalt → voorzieningen blijven staan, met melding', async () => {
    const r = await haalStationInfo('AMF', { fetchFn: nepFetch({ ovfiets: 403, voorzieningen: VOORZIENINGEN }) });
    assert.equal(r.gelukt, false, 'een gedeeltelijk antwoord mag niet in de cache');
    assert.match(r.html, /Kiosk/);
    assert.match(r.html, /OV-fietsen nu niet op te halen/);
});

test('stationinfo: voorzieningen falen → fietsen blijven staan', async () => {
    const r = await haalStationInfo('AMF', { fetchFn: nepFetch({ ovfiets: OVFIETS, voorzieningen: new TypeError('Failed to fetch') }) });
    assert.match(r.html, /42 OV-fietsen/);
    assert.match(r.html, /voorzieningen nu niet op te halen/);
});

test('stationinfo: alles faalt → zichtbare melding in plaats van een leeg blok', async () => {
    const r = await haalStationInfo('AMF', { fetchFn: nepFetch({ ovfiets: 500, voorzieningen: new TypeError('Failed to fetch') }) });
    assert.equal(r.gelukt, false);
    assert.match(r.html, /OV-fiets en voorzieningen zijn nu niet op te halen/);
    assert.match(r.html, /Op Amersfoort Centraal/);
});

test('stationinfo: een hangende dienst wordt na de time-out afgebroken', async () => {
    const start = Date.now();
    const r = await haalStationInfo('AMF', { fetchFn: nepFetch({ ovfiets: 'hangt', voorzieningen: VOORZIENINGEN }), timeoutMs: 50 });
    assert.ok(Date.now() - start < 2000, 'mag niet blijven hangen');
    assert.match(r.html, /Kiosk/);
    assert.match(r.html, /OV-fietsen nu niet op te halen/);
});

test('stationinfo: tekst uit de bron wordt ge-escaped', () => {
    const info = vatStationInfoSamen([], [{ name: '<img src=x onerror=alert(1)>', stationFacilityType: 'FOOD_AND_DRINK' }]);
    const html = infoHtml('AMF', info);
    assert.doesNotMatch(html, /<img/);
    assert.match(html, /&lt;img/);
});

test('stationinfo: geslaagd maar leeg (station zonder voorzieningen) → geen blok', async () => {
    const r = await haalStationInfo('XYZ', { fetchFn: nepFetch({ ovfiets: { payload: [] }, voorzieningen: { payload: [] } }) });
    assert.equal(r.gelukt, true);
    assert.equal(r.html, '');
});

const LEEG = { payload: [] };

test('stationinfo: lege lijsten op een reizigersstation → storing, niet in de cache', async () => {
    const r = await haalStationInfo('AMF', { fetchFn: nepFetch({ ovfiets: LEEG, voorzieningen: LEEG }) });
    assert.equal(r.gelukt, false);
    assert.match(r.html, /OV-fiets en voorzieningen zijn nu niet op te halen/);
});

test('stationinfo: station zonder OV-fiets is geen storing', async () => {
    const r = await haalStationInfo('AMF', { fetchFn: nepFetch({ ovfiets: LEEG, voorzieningen: VOORZIENINGEN }) });
    assert.equal(r.gelukt, true);
    assert.match(r.html, /Kiosk/);
    assert.doesNotMatch(r.html, /niet op te halen/);
});

test('stationinfo: alleen de voorzieningen leeg → fietsen met een melding', async () => {
    const r = await haalStationInfo('AMF', { fetchFn: nepFetch({ ovfiets: OVFIETS, voorzieningen: LEEG }) });
    assert.equal(r.gelukt, false);
    assert.match(r.html, /42 OV-fietsen/);
    assert.match(r.html, /voorzieningen nu niet op te halen/);
});

test('stationinfo: na de bewaartijd wordt de stand opnieuw opgehaald', async t => {
    t.mock.timers.enable({ apis: ['Date'] });
    const blok = { innerHTML: '' };
    let aanvragen = 0;
    const oud = { document: globalThis.document, fetch: globalThis.fetch };
    globalThis.document = { getElementById: () => blok };
    globalThis.fetch = (...a) => { aanvragen++; return nepFetch({ ovfiets: OVFIETS, voorzieningen: VOORZIENINGEN })(...a); };
    try {
        await renderStationInfo('BRN');
        await renderStationInfo('BRN');
        assert.equal(aanvragen, 2, 'binnen de bewaartijd geen nieuwe aanvraag');
        t.mock.timers.tick(CACHE_MS + 1);
        await renderStationInfo('BRN');
        assert.equal(aanvragen, 4);
        assert.match(blok.innerHTML, /42 OV-fietsen/);
    } finally {
        Object.assign(globalThis, oud);
    }
});
