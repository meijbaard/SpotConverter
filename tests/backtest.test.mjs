// Tests voor chatmining/backtest.mjs: inlezen van een groepsexport,
// ketenvorming en foutberekening. Alle berichten zijn verzonnen; de
// afzenders hebben verzonnen, unieke namen, zodat een gelekte afzender onder
// welke sleutel dan ook in de JSON te vinden is.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    leesExport, plaatsSpottijd, volledigeLocs, reisMinuten, kengetallen,
    bouwKetens, meetNauwkeurigheid, meetDekking, verwerkBerichten,
    waarnemingenUit, backtest, datumVanDagnummer, meetGrens, samenvatting, laadData
} from '../chatmining/backtest.mjs';

// Verzonnen afzendernamen; geen enkel deel ervan mag in een resultaat staan
const AFZENDERS = ['Zendertje Qwx', 'Afzender Vlmzq'];
const NAAMDELEN = AFZENDERS.flatMap(naam => naam.split(' '));
function zonderAfzender(waarde, context = '') {
    const json = JSON.stringify(waarde);
    for (const deel of NAAMDELEN) assert.ok(!json.includes(deel), `${context}geen afzender(deel) "${deel}" bewaard`);
}

// Minimale indeling zonder as: alles valt onder 'overig'
const LEGE_INDELING = { positie: new Map(), groep: new Map(), lon: () => null, netwerk: new Set() };

// --- Inlezen -----------------------------------------------------------------

test('leesExport: iOS-kop, afzender weg, vervolgregels en \\r', () => {
    const tekst = [
        '[03-03-2026, 10:32:15] Zendertje Qwx: 10:30 Hgl ri Amf',
        'tweede regel\r',
        '[03-03-2026, 10:40:00] Afzender Vlmzq: 10:38 Amf\r',
        ''
    ].join('\n');
    const berichten = leesExport(tekst);
    assert.equal(berichten.length, 2);
    assert.equal(berichten[0].datum, '2026-03-03');
    assert.equal(berichten[0].verzendMin, 10 * 60 + 32);
    assert.equal(berichten[0].tekst, '10:30 Hgl ri Amf\ntweede regel');
    assert.equal(berichten[1].tekst, '10:38 Amf');
    for (const b of berichten) {
        assert.equal(b.systeem, false);
        zonderAfzender(b);
        assert.ok(!('afzender' in b));
    }
});

test('leesExport: U+200E vooraan, U+202F in de kop en systeemregels', () => {
    const tekst = [
        '‎[04-03-2026, 09:00:00] Zendertje Qwx: ‎afbeelding weggelaten',
        '[04-03-2026, 09:05:00] Afzender Vlmzq: 09:01 Hgl ri Amf',
        '[04-03-26, 09:10] Zendertje Qwx: Dit bericht is verwijderd',
        '[04-03-2026, 09:12:00] Een groepsnaam zonder dubbele punt heeft iemand toegevoegd',
        'losse vervolgregel'
    ].join('\r\n');
    const berichten = leesExport(tekst);
    assert.equal(berichten.length, 4);
    assert.equal(berichten[0].systeem, true, 'U+200E na de dubbele punt = systeem');
    assert.equal(berichten[1].systeem, false);
    assert.equal(berichten[1].verzendMin, 9 * 60 + 5, 'U+202F in de kop wordt gelezen');
    assert.equal(berichten[1].tekst, '09:01 Hgl ri Amf', 'harde spatie in de tekst wordt een spatie');
    assert.equal(berichten[2].datum, '2026-03-04', 'tweecijferig jaar, geen seconden');
    assert.equal(berichten[2].systeem, true);
    // Onleesbare kop: eigen leeg systeembericht, niets van de regel bewaard,
    // en de vervolgregel wordt niet aan het vorige bericht geplakt
    assert.equal(berichten[3].systeem, true);
    assert.equal(berichten[3].tekst, '');
    assert.equal(berichten[3].datum, '2026-03-04');
    assert.ok(!berichten[2].tekst.includes('groepsnaam'));
    assert.ok(!berichten.some(b => b.tekst.includes('losse vervolgregel')));
});

// --- Tijd en dag -------------------------------------------------------------

test('plaatsSpottijd: kort ervoor, rond middernacht en onplausibel', () => {
    assert.deepEqual(plaatsSpottijd(630, 632), { plausibel: true, dagDelta: 0 });
    assert.deepEqual(plaatsSpottijd(23 * 60 + 58, 3), { plausibel: true, dagDelta: -1 }, 'spot 23:58, verstuurd 00:03 = gisteren');
    assert.deepEqual(plaatsSpottijd(2, 23 * 60 + 55), { plausibel: true, dagDelta: 1 }, 'verwachting 00:02 om 23:55 = morgen');
    assert.deepEqual(plaatsSpottijd(640, 632), { plausibel: true, dagDelta: 0 }, '8 min vooruit mag');
    assert.equal(plaatsSpottijd(660, 632).plausibel, false, '28 min vooruit niet');
    assert.equal(plaatsSpottijd(300, 632).plausibel, false, 'meer dan 3 uur terug niet');
});

test('verwerkBerichten: spot van voor middernacht krijgt de dag ervoor', () => {
    const [record] = verwerkBerichten(leesExport('[04-03-2026, 00:03:00] Zendertje Qwx: 23:58 Hgl ri Amf 193 150'));
    assert.equal(record.datum, '2026-03-03');
    assert.equal(datumVanDagnummer(record.dagNr), '2026-03-03');
    assert.equal(record.plausibel, true);
    assert.ok(record.reis, 'motor geeft een reis');
    assert.equal(record.reis[0].verstreken, 0);
    assert.ok(!('tekst' in record), 'record bewaart geen berichttekst');
    zonderAfzender(record, 'record: ');
});

test('volledigeLocs: alleen serie + volgnummer, opzending eraf', () => {
    assert.deepEqual(volledigeLocs('193 150 + 189 xxx (opz)'), ['193 150']);
    assert.deepEqual(volledigeLocs('193 150 + 193 150'), ['193 150']);
    assert.deepEqual(volledigeLocs('193'), []);
    assert.deepEqual(volledigeLocs(null), []);
});

test('reisMinuten: kloktijden worden minuten na de spot, ook over middernacht', () => {
    const reis = reisMinuten([
        { code: 'X', time: '23:50' },
        { code: 'Y', time: '23:58' },
        { code: 'Z', time: '00:12' }
    ], 23 * 60 + 50);
    assert.deepEqual(reis, [
        { code: 'X', verstreken: 0 },
        { code: 'Y', verstreken: 8 },
        { code: 'Z', verstreken: 22 }
    ]);
    assert.equal(reisMinuten([{ code: 'X' }], 0), null, 'zonder tijd geen reis');
});

// --- Ketens ------------------------------------------------------------------

let volgId = 0;
function waarneming(station, tijdMin, { dagNr = 100, locs = ['193 150'], reis = null } = {}) {
    return { id: volgId++, station, tijdMin, dagNr, locs, reis, meerdereTreinen: false, plausibel: true };
}

test('bouwKetens: zelfde volledige loc, zelfde dag, ander station', () => {
    const anker = waarneming('HGL', 600);
    const zelfdeStation = waarneming('HGL', 605);
    const later = waarneming('AMF', 650);
    const andereLoc = waarneming('AMF', 640, { locs: ['193 151'] });
    const andereDag = waarneming('AMF', 650, { dagNr: 101 });
    const ketens = bouwKetens([later, anker, zelfdeStation, andereLoc, andereDag]);
    assert.equal(ketens.length, 1);
    assert.equal(ketens[0].eerste, anker, 'vroegste melding is het anker');
    assert.deepEqual(ketens[0].latere, [later]);
});

test('bouwKetens: dubbele tractie geeft één keten, lijstjes tellen niet', () => {
    const locs = ['193 150', '193 151'];
    const ketens = bouwKetens([waarneming('HGL', 600, { locs }), waarneming('AMF', 650, { locs })]);
    assert.equal(ketens.length, 1);

    const lijst = { ...waarneming('AMF', 650), meerdereTreinen: true };
    assert.equal(bouwKetens([waarneming('HGL', 600), lijst]).length, 0);
});

test('bouwKetens: placebo koppelt aan dezelfde loc op een andere dag', () => {
    const anker = waarneming('HGL', 600, { dagNr: 100 });
    const volgendeWeek = waarneming('AMF', 650, { dagNr: 107 });
    assert.equal(bouwKetens([anker, volgendeWeek]).length, 0);
    const placebo = bouwKetens([anker, volgendeWeek], { dagVerschuiving: 7 });
    assert.equal(placebo.length, 1);
    assert.equal(placebo[0].eerste, anker);
    assert.deepEqual(placebo[0].latere, [volgendeWeek]);
});

// --- Fouten ------------------------------------------------------------------

test('kengetallen: teken, mediaan en laat/vroeg', () => {
    const k = kengetallen([-20, -4, 0, 2, 15]);
    assert.equal(k.n, 5);
    assert.equal(k.mediaanFout, 0);
    assert.equal(k.mediaanAbs, 4);
    assert.equal(k.binnen3, 2 / 5);
    assert.equal(k.binnen5, 3 / 5);
    assert.equal(k.teLaat10, 1 / 5, '+15: te laat voorspeld');
    assert.equal(k.teVroeg10, 1 / 5, '−20: te vroeg voorspeld');
    assert.equal(kengetallen([1, 3, 5, 9]).mediaanFout, 4, 'even aantal: gemiddelde van de middelste twee');
    assert.equal(kengetallen([]).mediaanAbs, null);
});

test('meetNauwkeurigheid: fout = voorspeld − werkelijk, één paar per station', () => {
    const reis = [{ code: 'HGL', verstreken: 0 }, { code: 'BN', verstreken: 4 }, { code: 'AMF', verstreken: 60 }];
    const anker = waarneming('HGL', 600, { reis });
    const ketens = bouwKetens([
        anker,
        waarneming('AMF', 645),          // 45 min later, voorspeld 60: +15
        waarneming('AMF', 655),          // tweede melding op AMF: dubbel
        waarneming('BN', 610),           // 10 min later, voorspeld 4: −6
        waarneming('ZL', 620),           // niet op de reis
        waarneming('DV', 600 + 400)      // buiten het venster
    ]);
    const m = meetNauwkeurigheid(ketens, { indeling: LEGE_INDELING });
    const fouten = Object.fromEntries(m.paren.map(p => [p.naar, p.fout]));
    assert.deepEqual(fouten, { BN: -6, AMF: 15 });
    assert.equal(m.teLaat10, 1 / 2, 'AMF: trein was er al');
    assert.equal(m.teVroeg10, 0);
    assert.deepEqual(m.uitgesloten, { geenReis: 0, nietOpReis: 1, voorEerste: 0, teLangNa: 1, dubbel: 1 });
});

test('meetNauwkeurigheid: anker zonder reis telt als uitgesloten', () => {
    const ketens = bouwKetens([waarneming('HGL', 600), waarneming('AMF', 650)]);
    const m = meetNauwkeurigheid(ketens, { indeling: LEGE_INDELING });
    assert.equal(m.n, 0);
    assert.equal(m.uitgesloten.geenReis, 1);
});

test('meetDekking: aandelen hebben teller en noemer uit dezelfde groep', () => {
    const d = meetDekking([
        { spotAchtig: true, heeftTijd: true, aantalStations: 2, reis: [{}] },
        { spotAchtig: true, heeftTijd: false, aantalStations: 2, reis: [{}] },
        { spotAchtig: true, heeftTijd: true, aantalStations: 1, reis: null, reden: 'een-station' },
        { spotAchtig: false, heeftTijd: false, aantalStations: 0, reis: null }
    ]);
    assert.equal(d.reizen, 2);
    assert.equal(d.aandeelReisVanMetTijd, 1 / 2);
    assert.equal(d.aandeelReisVanTijdEnStation, 1 / 2);
    assert.deepEqual(d.redenenZonderReis, { 'een-station': 1 });
});

test('leesExport: dubbele punt in de afzendernaam laat geen naamfragment achter', () => {
    const berichten = leesExport('[03-03-2026, 10:32:15] Zend:ertje Qwx: 10:30 Hgl ri Amf');
    assert.equal(berichten.length, 1);
    assert.equal(berichten[0].tekst, '10:30 Hgl ri Amf');
    assert.equal(berichten[0].systeem, false);
    assert.ok(!JSON.stringify(berichten).includes('ertje'), 'geen naamfragment in de tekst');
});

test('leesExport: geciteerde melding met een oudere kop blijft een vervolgregel', () => {
    const berichten = leesExport([
        '[03-03-2026, 10:32:15] Zendertje Qwx: lijst',
        '[03-03-2026, 10:20] Hgl 193 150',
        'nog'
    ].join('\n'));
    assert.equal(berichten.length, 1);
    assert.equal(berichten[0].tekst, 'lijst\n[03-03-2026, 10:20] Hgl 193 150\nnog');
    zonderAfzender(berichten);
});

// --- Van begin tot eind ------------------------------------------------------

test('backtest: synthetische keten door de echte motor, uitvoer zonder tekst of afzender', () => {
    const tekst = [
        '[03-03-2026, 10:32:00] Zendertje Qwx: 10:30 Hgl ri Amf 193 150',
        '[03-03-2026, 11:20:00] Afzender Vlmzq: 11:15 Amf 193 150 geheimwoord',
        '[03-03-2026, 11:30:00] Zendertje Qwx: ‎afbeelding weggelaten'
    ].join('\r\n');
    const r = backtest(tekst);
    assert.equal(r.berichten.totaal, 3);
    assert.equal(r.berichten.systeemOfMedia, 1);
    assert.equal(r.nauwkeurigheid.ketens, 1);
    assert.equal(r.nauwkeurigheid.n, 1);
    // De motor rekent Hgl -> Amf langer dan 45 min: positieve fout = te laat voorspeld
    assert.ok(r.nauwkeurigheid.mediaanFout > 0);
    assert.equal(r.nauwkeurigheid.mediaanFout, r.nauwkeurigheid.perRichting.west.mediaanFout);
    assert.ok(!('paren' in r.nauwkeurigheid), 'losse paren gaan niet mee in de uitvoer');
    const json = JSON.stringify(r);
    zonderAfzender(r, 'uitvoer: ');
    for (const verboden of ['geheimwoord', 'Hgl ri', 'afbeelding']) {
        assert.ok(!json.includes(verboden), `uitvoer bevat geen "${verboden}"`);
    }
});

/** Verzonnen ritten Sbg -> Hgl: gespot op dag i, met een opgelegd oponthoud in Bh. */
function grensExport(oponthoudVan) {
    const klok = min => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
    const regels = [];
    for (let i = 0; i < 20; i++) {
        const dag = String(i + 1).padStart(2, '0');
        const start = 600 + i * 7;
        // Rijtijd in de motor: Sbg-Bh 11 min, Bh-Hgl 22 min (afgerond)
        const later = start + 33 + oponthoudVan(start + 11);
        regels.push(`[${dag}-03-2026, ${klok(start + 1)}:00] Zendertje Qwx: ${klok(start)} Sbg ri Asd 193 150`);
        regels.push(`[${dag}-03-2026, ${klok(later + 1)}:00] Afzender Vlmzq: ${klok(later)} Hgl ri Asd 193 150`);
    }
    return regels.join('\n');
}

test('grens: vindt een vast oponthoud terug', () => {
    const r = backtest(grensExport(() => 25));
    assert.equal(r.grens.n, 20);
    assert.ok(Math.abs(r.grens.perVan.SBG.mediaan - 25) <= 1);
    assert.ok(Math.abs(r.grens.afgesteld.spotErvoor - 25) <= 1);
    const v = r.grens.vergelijking;
    assert.ok(v['vast, apart voor spot in Bh'].gemiddeldAbs < v['nu (0 bij spot in Bh, anders vast)'].gemiddeldAbs);
    const uitvoer = samenvatting(r);
    assert.match(uitvoer, /f\. Grenspassage/);
    zonderAfzender(uitvoer);
});

test('grens: herkent vertrek op een vast halfuurpad', () => {
    const r = backtest(grensExport(aankomst => 10 + (((28 - aankomst - 10) % 30) + 30) % 30));
    const v = r.grens.vergelijking;
    assert.ok(v['vertrek op vast halfuurpad'].gemiddeldAbs < v['vast, apart voor spot in Bh'].gemiddeldAbs);
    assert.ok(Math.abs(r.grens.afgesteld.halfuurpad[1] - 28) <= 1);
});

test('grens: vindt het kenmerk dat het oponthoud voorspelt, en niet het toevallige', () => {
    const klok = min => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
    const regels = [];
    for (let i = 0; i < 56; i++) {
        const dag = String(i % 28 + 1).padStart(2, '0'), maand = i < 28 ? '03' : '04';
        const start = 600 + (i * 37) % 240;
        const vertrek = (i * 7919) % 101 < 50;
        const later = start + 22 + (vertrek ? 1 : 25 + i % 9);
        // De loc is eerder die dag al in Nederland gezien: telt toch mee
        regels.push(`[${dag}-${maand}-2026, 06:01:00] Zendertje Qwx: 06:00 Hgl ri Bh 193 150`);
        regels.push(`[${dag}-${maand}-2026, ${klok(start + 1)}:00] Zendertje Qwx: ${vertrek ? 'Vertrek ' : 'Aankomst '}${klok(start)} Bh ri Asd ${i * 31 % 53 < 26 ? 'RFO' : 'LTE'} 193 150`);
        regels.push(`[${dag}-${maand}-2026, ${klok(later + 1)}:00] Afzender Vlmzq: ${klok(later)} Hgl ri Asd 193 150`);
    }
    const r = backtest(regels.join('\n'));
    assert.equal(r.grens.n, 56);
    const { zonder, perKenmerk } = r.grens.kenmerken;
    assert.ok(perKenmerk.melding.toeval < 0.02 && perKenmerk.melding.gemiddeld < zonder.gemiddeld / 2);
    assert.ok(perKenmerk.melding.waarden.vertrek.mediaan < 5 && perKenmerk.melding.waarden.aankomst.mediaan > 20);
    assert.ok(perKenmerk.vervoerder.toeval > 0.05, `vervoerder: ${perKenmerk.vervoerder.toeval}`);
    const uitvoer = samenvatting(r);
    assert.match(uitvoer, /melding .*toeval/);
    zonderAfzender(uitvoer);
});

test('grens: passage over middernacht telt, een tussenrit naar het oosten niet', () => {
    const n = regels => backtest(regels.join('\n')).grens.n;
    assert.equal(n(['[03-03-2026, 23:46:00] Zendertje Qwx: 23:45 Bh ri Asd 193 150', '[04-03-2026, 00:21:00] Zendertje Qwx: 00:20 Hgl ri Asd 193 150']), 1);
    assert.equal(n(['[03-03-2026, 10:01:00] Zendertje Qwx: 10:00 Bh ri Asd 193 150', '[03-03-2026, 12:01:00] Zendertje Qwx: 12:00 Hgl ri Bh 193 150', '[03-03-2026, 14:01:00] Zendertje Qwx: 14:00 Hgl ri Asd 193 150']), 0);
});

test('grens: zonder ritten geen vergelijking en geen fout', () => {
    laadData();
    assert.equal(meetGrens([]).n, 0);
});

test('route per lading: via Zutphen/Arnhem of via Amersfoort, zonder tekst', () => {
    const r = backtest([
        '[03-03-2026, 09:02:00] Zendertje Qwx: 9:00 Hgl ri Dvge 193 150 pcc shuttle',
        '[03-03-2026, 10:32:00] Zendertje Qwx: 10:30 Zp ri Ah 193 150 pcc shuttle',
        '[03-03-2026, 10:52:00] Zendertje Qwx: 10:50 Ah ri Est 193 150 pcc shuttle',
        '[04-03-2026, 10:32:00] Afzender Vlmzq: 10:30 Apd ri Amf 193 151 pcc shuttle',
        '[05-03-2026, 10:32:00] Afzender Vlmzq: 10:30 Hgl ri Dvge 193 151 pcc shuttle'
    ].join('\n'));
    const pcc = r.routes['PCC shuttle naar Pernis'];
    assert.deepEqual(pcc.ijssel, { n: 2, dagen: 1 });
    assert.deepEqual(pcc.veluwe, { n: 1, dagen: 1 });
    assert.deepEqual(pcc.maanden, { '2026-03': { ijssel: 1, veluwe: 1 } });
    assert.deepEqual(r.doelen, { 'DVGE (PCC)': { ijssel: 1, veluwe: 0 } });
    const uitvoer = samenvatting(r);
    assert.match(uitvoer, /g\. Route per lading/);
    zonderAfzender(uitvoer);
});
