// Reizigerstreinen naast een goederentrein: met een klein, vast patroon.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { laadTestData } from './helpers/data.mjs';
import { analyzeTrajectory } from '../assets/js/routing.js';
import { parseMessage } from '../assets/js/parser.js';
import { leesPatroon, reizigersRond, doorkomstLijst, beoordeelDoorkomst, heeftDag } from '../assets/js/reizigers.js';
import { doorkomstLijstHtml } from '../assets/js/weergave.js';
import { readFileSync } from 'node:fs';

laadTestData();
const lees = naam => JSON.parse(readFileSync(new URL(`../${naam}`, import.meta.url), 'utf8'));
const baanvakken = lees('baanvakken.json');
// Ma 4 en di 5 januari 2027: een intercity die in Venlo, Deurne en Eindhoven stopt en doorrijdt in Helmond
const patroon = (ritten, extra = []) => leesPatroon({
    dagen: ['2027-01-04', '2027-01-05'], stations: ['VL', 'DN', 'HM', 'EHV', 'NEUSS2'], plaatsen: { NEUSS2: 'Neuss Süd' },
    namen: [['Intercity', 'NS']], routes: [[0, 1, -3, 3], [3, 2, 1, 0, 4]],
    treinen: [[0, 0, [18, 1, 15, 0], ritten], ...extra]
});
const op = (dag, uur, min) => new Date(2027, 0, dag, uur, min);
const reis = (bericht, dag = 4) => analyzeTrajectory(parseMessage(bericht), { nu: op(dag, 13, 50) }).journey;

test('een trein telt alleen op de dagen dat hij rijdt', () => {
    const p = patroon([600, 1]);
    assert.equal(reizigersRond(p, 'VL', op(4, 9, 50), op(4, 10, 10)).length, 1);
    assert.equal(reizigersRond(p, 'VL', op(5, 9, 50), op(5, 10, 10)).length, 0);
    assert.ok(heeftDag(p, op(5, 1, 0)) && !heeftDag(p, op(6, 1, 0)));
});

test('waar een trein doorrijdt staat een berekende tijd', () => {
    const [r] = reizigersRond(patroon([600, 1]), 'HM', op(4, 10, 0), op(4, 11, 0));
    assert.equal(r.stopt, false);
    assert.ok(r.vertrek > op(4, 10, 19) && r.vertrek < op(4, 10, 34));
    // Ook op een aansluiting die niet in de dienstregeling staat
    assert.equal(reizigersRond(patroon([600, 1]), 'GKGF', op(4, 10, 0), op(4, 11, 0)).length, 1);
});

test('een trein over de hogesnelheidslijn of over de grens rijdt niet langs onze stations', () => {
    const p = leesPatroon(lees('reizigerspatroon.json'));
    const langs = (code, van, naar) => (p.perStation.get(code) || []).some(([t, i]) => {
        const codes = t.pad.filter(x => x.stopt).map(x => x.code);
        return !t.pad[i].stopt && codes.includes(van) && codes.includes(naar) && codes.indexOf(naar) - codes.indexOf(van) === 1;
    });
    assert.ok(!langs('LEDN', 'SHL', 'RTD'));
    assert.ok(!langs('HGL', 'BH', 'CO'));
    assert.ok(langs('STO', 'APD', 'AMF'));
    assert.ok(langs('BRN', 'AMF', 'HVS'));
});

test('ritten rond middernacht horen bij de goede dag', () => {
    const laat = patroon([1470, 1]); // 24:30 op maandag
    assert.equal(reizigersRond(laat, 'VL', op(5, 0, 20), op(5, 0, 40)).length, 1);
    assert.equal(reizigersRond(laat, 'VL', op(4, 0, 20), op(4, 0, 40)).length, 0);
    // Een venster over middernacht heen ziet ook de eerste trein van de nieuwe dag
    assert.equal(reizigersRond(patroon([5, 2]), 'VL', op(4, 23, 50), op(5, 0, 10)).length, 1);
});

test('oordeel: ruim, krap, te krap en inhalen', () => {
    const j = reis('13:08 Vl ri Ehv RTB 193 151');
    const oordeel = (min, dag = 1) => beoordeelDoorkomst(patroon([13 * 60 + min, dag]), baanvakken, j, 1)?.oordeel;
    assert.equal(oordeel(0), 'ruim');
    assert.equal(oordeel(5), 'krap');
    assert.equal(oordeel(8), 'te-krap');
    assert.equal(oordeel(8, 2), 'ruim'); // rijdt alleen op dinsdag
});

test('geen oordeel zonder zekere tijd, zonder dag of buiten het dubbelspoor', () => {
    const p = patroon([600, 1]);
    const j = reis('13:08 Vl ri Ehv RTB 193 151');
    assert.equal(beoordeelDoorkomst(p, { dubbelspoor: [] }, j, 1), null);
    assert.equal(beoordeelDoorkomst(p, null, j, 1), null);
    assert.equal(beoordeelDoorkomst(p, baanvakken, reis('13:08 Vl ri Ehv RTB 193 151', 6), 1), null);
    const b = reis('13:27 Hgl ri Amf RFO 193 150');
    assert.ok(beoordeelDoorkomst(p, baanvakken, b, 1));
    assert.equal(beoordeelDoorkomst(p, baanvakken, b, b.findIndex(s => s.code === 'APD')), null);
});

test('de lijst heeft de goederentrein ertussen en noemt bestemming, richting en doorrijden', () => {
    const j = reis('13:08 Vl ri Ehv RTB 193 151');
    const i = j.findIndex(s => s.code === 'HM');
    const p = patroon([13 * 60, 1], [[0, 1, [13, 1, 10, 1, 18, 1, 30, 0], [13 * 60 + 20, 1]]]);
    const lijst = doorkomstLijst(p, baanvakken, j, i);
    assert.equal(lijst.treinen.filter(t => t.goederen).length, 1);
    const html = doorkomstLijstHtml(lijst, j[i]);
    assert.match(html, /±13:2\d<\/span><span>Intercity naar Eindhoven[^<]* <span class="doorkomst-extra">rijdt door · zelfde kant op/);
    assert.match(html, /13:34<\/span><span>Intercity naar Neuss Süd<\/span>/);
    assert.match(html, /Past/);
    assert.equal(doorkomstLijst(p, baanvakken, reis('13:08 Vl ri Ehv RTB 193 151', 6), i), null);
});

test('reizigerspatroon.json is leesbaar en dekt het net', () => {
    assert.ok(leesPatroon(lees('reizigerspatroon.json')).perStation.size > 350);
});

test('de generator slaagt voor zijn zelftest', () => {
    assert.match(execFileSync('python3', ['-B', 'reizigers/haal_reizigerspatroon.py', '--zelftest'], { encoding: 'utf8' }), /geslaagd/);
});
