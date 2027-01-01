// Actuele treintijden naast de dienstregeling, met een nagebootst antwoord van de NS.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { laadTestData } from './helpers/data.mjs';
import { analyzeTrajectory } from '../assets/js/routing.js';
import { parseMessage } from '../assets/js/parser.js';
import { leesPatroon, reizigersRond, doorkomstLijst, beoordeelDoorkomst, liveStaten } from '../assets/js/reizigers.js';
import { doorkomstLijstHtml } from '../assets/js/weergave.js';
import { leesStaat, maakLive, haalLive, isNabij, isVers, vergeetStoring } from '../assets/js/live.js';

laadTestData();
beforeEach(vergeetStoring);
const baanvakken = JSON.parse(readFileSync(new URL('../baanvakken.json', import.meta.url), 'utf8'));
const op = (uur, min, dag = 4) => new Date(2027, 0, dag, uur, min);

// Intercity 1900: Venlo 13:00, Deurne 13:18/13:19, langs Helmond, Eindhoven 13:34
const patroon = (ritten = [780, 1], nummers = [1900]) => leesPatroon({
    dagen: ['2027-01-04', '2027-01-05'], stations: ['VL', 'DN', 'HM', 'EHV'], plaatsen: {},
    namen: [['Intercity', 'NS']], routes: [[0, 1, -3, 3]],
    treinen: [[0, 0, [18, 1, 15, 0], ritten, nummers]]
});
/** Tijd zoals de NS hem schrijft, met de zone van deze computer en zonder dubbele punt. */
const nsTijd = d => {
    const z = -d.getTimezoneOffset(), p = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}${z < 0 ? '-' : '+'}${p(Math.floor(Math.abs(z) / 60))}${p(Math.abs(z) % 60)}`;
};
const ns = (soort, ...rijen) => ({ payload: { [soort === 'vertrek' ? 'departures' : 'arrivals']: rijen.map(([nummer, gepland, laat = 0, vervalt = false]) => ({
    plannedDateTime: nsTijd(gepland), actualDateTime: nsTijd(new Date(+gepland + laat * 60000)), cancelled: vervalt, product: { number: String(nummer) }
})) } });
const live = (...staten) => maakLive(staten.map(([soort, code, ...rijen]) => leesStaat(ns(soort, ...rijen), soort, code)), op(12, 50));
const reis = bericht => analyzeTrajectory(parseMessage(bericht), { nu: op(13, 10) }).journey;

test('de tijd van de NS wordt goed gelezen, ook in Safari', () => {
    const [r] = leesStaat({ payload: { departures: [{ plannedDateTime: '2027-01-01T12:49:00+0100', actualDateTime: '2027-01-01T12:53:30+0100', cancelled: false, product: { number: '5540' } }] } }, 'vertrek', 'BRN');
    assert.equal(r.gepland, Date.UTC(2027, 0, 1, 11, 49));
    assert.equal(r.echt - r.gepland, 270000);
    assert.equal(r.nummer, 5540);
    assert.equal(leesStaat({ iets: 'anders' }, 'vertrek', 'BRN'), null);
    assert.deepEqual(leesStaat({ payload: { departures: [{}] } }, 'vertrek', 'BRN'), []);
});

test('vertraging op het station schuift vertrek en volgende station mee', () => {
    const [r] = reizigersRond(patroon(), 'DN', op(13, 0), op(13, 40), live(['vertrek', 'DN', [1900, op(13, 19), 4]]));
    assert.equal(+r.vertrek, +op(13, 23));
    assert.equal(+r.gepland, +op(13, 19));
    assert.equal(r.later, 4);
});

test('een trein die doorrijdt krijgt de vertraging van zijn volgende halte', () => {
    const p = patroon();
    const [plan] = reizigersRond(p, 'HM', op(13, 0), op(13, 40));
    const [r] = reizigersRond(p, 'HM', op(13, 0), op(13, 50), live(['aankomst', 'EHV', [1900, op(13, 34), 7]]));
    assert.equal(r.vertrek - plan.vertrek, 7 * 60000);
    assert.equal(r.later, 7);
});

test('een trein die lang geleden had moeten komen staat toch in de lijst', () => {
    const laat = live(['vertrek', 'DN', [1900, op(13, 19), 41]]);
    assert.equal(reizigersRond(patroon(), 'DN', op(13, 50), op(14, 10)).length, 0);
    assert.equal(reizigersRond(patroon(), 'DN', op(13, 50), op(14, 10), laat).length, 1);
});

test('hetzelfde nummer op een andere dag of tijd telt niet', () => {
    const [r] = reizigersRond(patroon(), 'DN', op(13, 0), op(13, 40), live(['vertrek', 'DN', [1900, op(13, 19, 5), 9], [1901, op(13, 19), 9]]));
    assert.equal(r.later, null);
    assert.equal(+r.vertrek, +op(13, 19));
});

test('een trein die onderweg van nummer wisselt wordt op beide herkend', () => {
    const [r] = reizigersRond(patroon([780, 1], [[800, 1900]]), 'DN', op(13, 0), op(13, 40), live(['vertrek', 'DN', [1900, op(13, 19), 2]]));
    assert.equal(r.later, 2);
});

test('een patroon zonder treinnummers blijft werken', () => {
    const p = patroon([780, 1], null);
    assert.equal(reizigersRond(p, 'DN', op(13, 0), op(13, 40), live(['vertrek', 'DN', [1900, op(13, 19), 2]]))[0].later, null);
});

test('door vertraging slaat het oordeel om', () => {
    const j = reis('13:08 Vl ri Ehv RTB 193 151');
    const hm = j.findIndex(s => s.code === 'HM');
    const p = patroon();
    assert.equal(beoordeelDoorkomst(p, baanvakken, j, hm).oordeel, 'ruim');
    const laat = live(['aankomst', 'EHV', [1900, op(13, 34), 12]]);
    assert.equal(beoordeelDoorkomst(p, baanvakken, j, hm, true, laat).oordeel, 'te-krap');
});

test('een uitgevallen trein telt niet mee in het oordeel en staat er als zodanig in', () => {
    const j = reis('13:08 Vl ri Ehv RTB 193 151');
    const hm = j.findIndex(s => s.code === 'HM');
    const weg = live(['aankomst', 'EHV', [1900, op(13, 34), 0, true]]);
    assert.equal(beoordeelDoorkomst(patroon(), baanvakken, j, hm, true, weg).trein, null);
    const html = doorkomstLijstHtml(doorkomstLijst(patroon(), baanvakken, j, hm, true, weg), j[hm]);
    assert.match(html, /rijdt niet/);
    assert.match(html, /Actuele tijden van NS, 12:50/);
});

test('de lijst noemt de geplande tijd met de vertraging erachter', () => {
    const j = reis('13:08 Vl ri Ehv RTB 193 151');
    const dn = j.findIndex(s => s.code === 'DN');
    const html = doorkomstLijstHtml(doorkomstLijst(patroon(), baanvakken, j, dn, true, live(['vertrek', 'DN', [1900, op(13, 19), 4]])), j[dn]);
    assert.match(html, />13:19<\/span>.*\+4.*4 minuten te laat/);
    const plan = doorkomstLijstHtml(doorkomstLijst(patroon(), baanvakken, j, dn), j[dn]);
    assert.match(plan, /Volgens de geplande dienstregeling/);
    assert.doesNotMatch(plan, /doorkomst-live|te laat/);
});

const regels = (...staten) => staten.map(([soort, code, ...rijen]) => leesStaat(ns(soort, ...rijen), soort, code));

test('een vertraagde trein die vertrokken is houdt zijn laatste tijd', () => {
    const eerst = maakLive(regels(['vertrek', 'DN', [1900, op(13, 19), 12]]), op(13, 30));
    const daarna = maakLive(regels(['vertrek', 'DN', [1902, op(13, 49)]]), op(13, 32), eerst);
    assert.equal(reizigersRond(patroon(), 'DN', op(13, 0), op(13, 40), daarna)[0].later, 12);
    // Nieuwere gegevens winnen, en wat nog moest komen wordt niet eindeloos bewaard
    const nieuwer = maakLive(regels(['vertrek', 'DN', [1900, op(13, 19), 14]]), op(13, 31), eerst);
    assert.equal(reizigersRond(patroon(), 'DN', op(13, 0), op(13, 40), nieuwer)[0].later, 14);
    assert.equal(maakLive([], op(13, 20), eerst).perTrein.size, 0);
    assert.equal(maakLive([], op(15, 10), eerst).perTrein.size, 0);
});

test('een trein die hier strandt komt nog wel binnen', () => {
    const l = live(['aankomst', 'DN', [1900, op(13, 18), 3]], ['vertrek', 'DN', [1900, op(13, 19), 0, true]]);
    const [r] = reizigersRond(patroon(), 'DN', op(13, 0), op(13, 40), l);
    assert.ok(!r.vervalt && r.stoptHier && r.vervaltNa);
    assert.equal(+r.aankomst, +op(13, 21));
    const j = reis('13:08 Vl ri Ehv RTB 193 151');
    const dn = j.findIndex(s => s.code === 'DN');
    assert.match(doorkomstLijstHtml(doorkomstLijst(patroon(), baanvakken, j, dn, true, l), j[dn]), /rijdt niet verder/);
});

test('wat een halte verderop gebeurt telt niet voor het eerstvolgende baanvak', () => {
    const [r] = reizigersRond(patroon(), 'DN', op(13, 0), op(13, 40), live(['vertrek', 'DN', [1900, op(13, 19), 8]], ['aankomst', 'EHV', [1900, op(13, 34), 1, true]]));
    assert.ok(!r.vervaltNa && r.bijVolgende > r.vertrek);
    const [zonder] = reizigersRond(patroon(), 'DN', op(13, 0), op(13, 40));
    assert.equal(r.bijVolgende - zonder.bijVolgende, 8 * 60000);
});

test('een trein die al binnen is en staat te wachten kwam op tijd aan', () => {
    const l = live(['vertrek', 'DN', [1900, op(13, 19), 15]]);
    l.staten.add('aankomst/DN');
    l.moment = op(13, 20);
    const [r] = reizigersRond(patroon(), 'DN', op(13, 0), op(13, 40), l);
    assert.ok(r.aankomst <= op(13, 20));
    assert.equal(r.later, 15);
});

test('alleen de nodige staten: het station zelf en de halte na doorrijden', () => {
    const j = reis('13:08 Vl ri Ehv RTB 193 151');
    const staten = code => liveStaten(patroon(), j, j.findIndex(s => s.code === code)).map(s => `${s.soort}/${s.code}`);
    assert.deepEqual(staten('DN'), ['vertrek/DN', 'aankomst/DN']);
    assert.deepEqual(staten('HM'), ['aankomst/EHV']);
});

const antwoord = (status, data) => ({ status, ok: status === 200, json: async () => data });
const vraag = [{ soort: 'vertrek', code: 'DN' }, { soort: 'aankomst', code: 'DN' }];

test('ophalen: één mislukt station laat het andere staan', async () => {
    const adressen = [];
    const haal = async adres => { adressen.push(adres); return adres.includes('vertrek') ? antwoord(200, ns('vertrek', [1900, op(13, 19), 4])) : antwoord(502); };
    const uit = await haalLive(vraag, { haal });
    assert.deepEqual(adressen, ['live/vertrek/DN', 'live/aankomst/DN']);
    assert.ok(uit.perTrein.has(1900));
});

test('zonder doorgeefluik (404) nooit meer vragen, bij een storing pas na vijf minuten', async () => {
    let keer = 0, nu = 1e12;
    const met = status => ({ haal: async () => { keer++; return antwoord(status); }, nu: () => nu });
    assert.equal(await haalLive(vraag, met(503)), null);
    assert.equal(await haalLive(vraag, met(200)), null);
    assert.equal(keer, 2);
    nu += 6 * 60000;
    await haalLive(vraag, met(404));
    nu += 1e9;
    await haalLive(vraag, met(200));
    assert.equal(keer, 4);
});

test('geen bereik of onleesbaar antwoord geeft geen fout en geen pauze', async () => {
    assert.equal(await haalLive(vraag, { haal: async () => { throw new TypeError('geen net'); } }), null);
    assert.equal(await haalLive(vraag, { haal: async () => ({ status: 200, ok: true, json: async () => { throw new SyntaxError(); } }) }), null);
    assert.ok(await haalLive(vraag, { haal: async () => antwoord(200, ns('vertrek', [1, op(13, 0)])) }));
});

test('alleen ophalen als de trein binnenkort langskomt; oude tijden vervallen', () => {
    const nu = op(12, 0);
    assert.ok(isNabij(op(13, 20), nu) && isNabij(op(11, 45), nu));
    assert.ok(!isNabij(op(13, 40), nu) && !isNabij(op(11, 30), nu));
    assert.ok(isVers({ moment: nu }, +nu + 60000) && !isVers({ moment: nu }, +nu + 200000) && !isVers(null));
});
