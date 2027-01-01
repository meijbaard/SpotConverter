// laden.test.mjs — eerst rekenen, dan de kaart: wat er wanneer geladen wordt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initializeData, laadKaartdata } from '../assets/js/api.js';
import { analyzeTrajectory } from '../assets/js/routing.js';
import { parseMessage } from '../assets/js/parser.js';
import { kaartSegmentHtml } from '../assets/js/kaart.js';
import { getState } from '../assets/js/state.js';

const gevraagd = [];
let stuk = new Set();
globalThis.fetch = async url => {
    const pad = String(url).replace(/^\.\//, '');
    gevraagd.push(pad);
    if (stuk.has(pad)) return new Response('weg', { status: 503 });
    return new Response(readFileSync(new URL(`../${pad}`, import.meta.url)));
};
const stil = async doe => {
    const warn = console.warn, error = console.error;
    console.warn = console.error = () => {};
    try { return await doe(); } finally { console.warn = warn; console.error = error; }
};

test('zonder trajecten geen start; zonder patronen wel', async () => {
    stuk = new Set(['trajecten.json', 'treinpatronen.json']);
    await assert.rejects(stil(initializeData));
    stuk = new Set(['treinpatronen.json']);
    await stil(initializeData);
    assert.ok(Object.keys(getState().trajectories).length > 50);
    assert.deepEqual(getState().trainPatterns, {});
});

test('rekenen kan zonder de kaartachtergrond; die wordt niet vooraf gevraagd', async () => {
    stuk = new Set();
    gevraagd.length = 0;
    await initializeData();
    assert.ok(!gevraagd.includes('spoorkaart.json') && !gevraagd.includes('nl_omtrek.json'));
    const { journey } = analyzeTrajectory(parseMessage('13:07 Bh ri Asd RFO 193 150'));
    assert.ok(journey.length > 10);
    assert.match(kaartSegmentHtml(journey, null), /schematische lijnen/);
});

test('kaartdata: na een fout opnieuw te proberen, daarna maar één keer opgehaald', async () => {
    const { journey } = analyzeTrajectory(parseMessage('13:07 Bh ri Asd RFO 193 150'));
    stuk = new Set(['spoorkaart.json']);
    await laadKaartdata();
    assert.equal(getState().spoorkaart, null);
    stuk = new Set();
    gevraagd.length = 0;
    await Promise.all([laadKaartdata(), laadKaartdata()]);
    await laadKaartdata();
    assert.equal(gevraagd.filter(u => u === 'spoorkaart.json').length, 1);
    assert.match(kaartSegmentHtml(journey, null), /NS Spoorkaart/);
});
