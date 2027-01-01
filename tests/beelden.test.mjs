import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { laadTestData } from './helpers/data.mjs';
import { parseMessage } from '../assets/js/parser.js';
import { treinBeelden } from '../assets/js/beelden.js';

const db = JSON.parse(readFileSync(new URL('../materieel.json', import.meta.url), 'utf8'));
const beelden = tekst => treinBeelden(parseMessage(`13:07 Hgl ri Amf ${tekst}`), db);
before(() => laadTestData());

test('tekening: Vectron in de kleur van eigenaar of vervoerder, anders wit of rood', () => {
    for (const [tekst, beeld] of [
        ['RFO 193 627', 'vectron_rfo.svg'], ['DBC 193 340', 'vectron_dbc.svg'], ['193 742 ELL', 'vectron_ell.svg'],
        ['RFO 193 949 Railpool', 'vectron_railpool.svg'], ['193 515', 'vectron_wit.svg'], ['193 340', 'vectron_rood.svg'],
        ['rode 193', 'vectron_rood.svg'], ['RFO witte 193 220', 'vectron_wit.svg'], ['LTE 193 515', 'vectron_wit.svg'],
        ['NS 193 766', '193_.png'], ['RFO 1829', '18_rfo.png'], ['RXP 1604', '18_.png'], ['RRF V100', 'v100_rrf.png'],
        ['VolkerRail 203 005', 'v100_volkerrail.png'], ['159 205', 'loc_neutraal.svg'], ['', 'loc_neutraal.svg']
    ]) assert.deepEqual(beelden(tekst), [beeld], tekst);
});

test('tekening: twee locs, wagons naar de lading, een losse loc zonder', () => {
    assert.deepEqual(beelden('RFO 193 627 + 189 064').slice(0, 2), ['vectron_rfo.svg', '189_.png']);
    assert.deepEqual(beelden('193 515 containers'), ['vectron_wit.svg', 'wagon_container.svg', 'wagon_container2.svg', 'wagon_container.svg', 'wagon_container2.svg']);
    assert.equal(beelden('193 515 staalrollen')[1], 'wagon_staal.svg');
    assert.equal(beelden('193 515 kolen')[1], 'wagon_kolen.svg');
    assert.equal(beelden('193 515 pon autotrein')[1], 'wagon_auto.svg');
    assert.deepEqual(beelden('193 515 llt containers'), ['vectron_wit.svg']);
});

test('tekening: treinstellen, en een ICE alleen als hij zelf de trein is', () => {
    for (const [tekst, beeld] of [['ICE 3neo', 'ice.png'], ["Mat '46", 'mat46.png'], ['Plan V De Karel', 'planv_karel.png'],
        ['Plan V RRReis', 'planv_rrreis.png'], ['Plan V', 'planv.png'], ['motorpost', 'motorpost.png'], ['De Kameel', 'kameel.png'], ['NSM20', 'kameel.png'], ['DE20', 'kameel.png'], ['Strukton stopmachine', 'stopmachine.png']]) assert.deepEqual(beelden(tekst), [beeld], tekst);
    for (const tekst of ['13:07 Bh ri Asd 1831', '1831 llt', '12:10 Dv ri Amf RFO 1831']) assert.equal(beelden(tekst)[0], '18_rfo.png', tekst);
    assert.equal(beelden('13:07 Bh ri Asd 1837')[0], '18_.png');
    assert.notDeepEqual(beelden('193 515 met de 20 wagens'), ['kameel.png']);
    assert.deepEqual(beelden('193 515 wacht op de ICE'), ['vectron_wit.svg']);
});

test('tekening: een onbekend nummer (64xx, 18xx, 193 3xx) geeft dezelfde loc als het hele nummer', () => {
    for (const [onbekend, bekend] of [['64xx', '6400'], ['DBC 64XX', 'DBC 6412'], ['64 xx', '6400'], ['RXP 16xx', 'RXP 1604'], ['17xx', '1700'], ['RFO 18xx', 'RFO 1829'], ['193 3xx', '193 340'], ['193 34x', '193 340'], ['189xxx', '189 064'], ['64xx + 64xx ketels', '6400 ketels']]) {
        assert.deepEqual(beelden(onbekend), beelden(bekend), onbekend);
        assert.notEqual(beelden(onbekend)[0], db.default, onbekend);
    }
    assert.equal(parseMessage('13:07 Hgl ri Amf DBC 64XX').locomotive, '64xx');
    assert.equal(parseMessage('13:07 Hgl ri Amf DBC 193 2x ketels').locomotive, '193');
    assert.equal(parseMessage('13:07 Hgl ri Amf DBC 193 3xx').locomotive, '193 3xx');
});
