import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { laadTestData } from './helpers/data.mjs';
import { splitChat, extractObservations, groupTrains, analyseRadar, leesSpot, leesStatus, radarAnalyse, radarHtml, verdeelTreinen } from '../assets/js/radar.js';
import { buildGroupMessage } from '../assets/js/message.js';
import { doelKaartHtml } from '../assets/js/weergave.js';

before(() => laadTestData());

// Echte groepsberichten van 29-08-2026, incl. een meertrein-bericht (Dvge)
const CHAT = `[29-08-2026, 10:46:47] ~ Santiago: Nieuwedijk (hon-Dvc)
DBC 193xxx met uc Onnen Ri bh
10:46
[29-08-2026, 11:03:00] ~ Lucas: 11:02 bn/hgl
Rtbc 193er+ Pcc shuttle ri aml
[29-08-2026, 11:23:03] ~ Santiago: Dvge 11:22
RTB 193 515 vertrokken Ri zp
RTB 193xxx met pcc staat Ri spa
En lte 193 567 Ri zp de laatste twee v word afgewacht
[29-08-2026, 11:55:35] ~ Jochem: Om 11:52 RTB Cargo 194 174 met containers door RSN richting Bh`;

test('splitChat: WhatsApp-koppen worden herkend met verzendtijd', () => {
    const msgs = splitChat(CHAT);
    assert.equal(msgs.length, 4);
    assert.equal(msgs[0].verzendTijd, '10:46');
    assert.match(msgs[2].tekst, /193 515/);
});

test('splitChat: tekst zonder koppen valt terug op regelblokken', () => {
    const msgs = splitChat('13:07 Bh ri Asd RFO 193 150\n\n13:20 Hgl ri Dv 186 942');
    assert.equal(msgs.length, 2);
    assert.equal(msgs[0].verzendTijd, null);
});

test('observaties: meertrein-bericht wordt gesplitst met kopregel als context', () => {
    const obs = extractObservations(CHAT);
    assert.equal(obs.length, 6);
    const dvge = obs.filter(o => o.station === 'DVGE');
    assert.equal(dvge.length, 3, 'drie treinen vanaf de Dvge-kopregel');
    assert.ok(dvge.every(o => o.tijd === '11:22'), 'tijd geërfd van de kopregel');
});

test('observaties: vrije-veldlocatie (hon-Dvc) ri Bh start bij Holten', () => {
    const obs = extractObservations(CHAT);
    assert.equal(obs[0].station, 'HON');
    assert.equal(obs[0].tijd, '10:46');
    assert.equal(obs[0].parsed.cargoRaw, 'UC Onnen');
});

test('observaties: bn/hgl ri aml start bij Borne', () => {
    const obs = extractObservations(CHAT);
    assert.equal(obs[1].station, 'BN');
    assert.equal(obs[1].parsed.carrier, 'RTBC');
});

test('groepering: de pcc in Dvge en de latere 194 174 zijn mogelijk één trein, de pcc bij Borne niet', () => {
    const treinen = groupTrains(extractObservations(CHAT));
    assert.equal(treinen.length, 5, 'UC Onnen, PCC bij Borne, PCC in Dvge, 193 515 en LTE 193 567');
    // Van Borne (11:02) naar Dvge in 20 minuten kan niet
    assert.equal(treinen.find(t => t.laatste.station === 'BN').observaties.length, 1);

    const pcc = treinen.find(t => t.observaties.length > 1);
    assert.ok(pcc, 'PCC-trein met meerdere meldingen');
    assert.equal(pcc.observaties.length, 2);
    assert.equal(pcc.mogelijk, true);
    assert.equal(pcc.vervoerder, 'RTB');
    assert.equal(pcc.locomotive, '194 174', 'later herkend locnummer vult de trein aan');
    assert.equal(pcc.laatste.station, 'RSN');
});

test('groepering: verschillende locnummers blijven verschillende treinen', () => {
    const treinen = groupTrains(extractObservations(CHAT));
    const nummers = treinen.flatMap(t => t.locs.nummers).sort();
    assert.deepEqual(nummers, ['193515', '193567', '194174']);
});

test('projectie: de PCC-trein krijgt komende stations richting Bad Bentheim', () => {
    const nu = new Date(2026, 7, 29, 11, 55);
    const treinen = analyseRadar(CHAT, nu);
    const pcc = treinen.find(t => t.observaties.length === 2);
    assert.ok(pcc.journey, 'route gevonden vanaf RSN');
    assert.equal(pcc.journey.at(-1).code, 'BH');
    assert.ok(pcc.komend.length > 0, 'komende stations aanwezig');
    assert.ok(pcc.komend[0].overMinuten >= 0);
});

test('projectie: UC Onnen westwaarts zou naar Onnen extrapoleren, oostwaarts naar BH', () => {
    const nu = new Date(2026, 7, 29, 10, 50);
    const treinen = analyseRadar(CHAT, nu);
    const uc = treinen.find(t => t.cargoRaw === 'UC Onnen');
    assert.ok(uc, 'UC Onnen herkend');
    assert.equal(uc.journey.at(-1).code, 'BH', 'oostwaarts naar Bad Bentheim');
});

test('radar: laatste melding op een padprofiel toont het pad', async () => {
    const { radarPadTekst } = await import('../assets/js/radar.js');
    const nu = new Date(2027, 2, 10, 13, 15);
    const [trein] = analyseRadar('13:10 Vl ri Ehv RFO 193 150 met containers', nu);
    assert.equal(trein.pad?.id, 'vl-ehv');
    assert.equal(trein.pad.start, 8);
    assert.equal(radarPadTekst(trein.pad), 'loopt +2 op pad .08');
    assert.ok(trein.komend.every(s => s.pad?.id === 'vl-ehv'), 'komende stations dragen het pad');

    assert.equal(radarPadTekst({ start: 8, afwijking: 0, opSlot: true }), 'op pad .08');
    assert.equal(radarPadTekst({ start: 38, afwijking: -7, opSlot: false }), 'buiten pad (.38 -7)');
    assert.equal(radarPadTekst({ start: 8, afwijking: 3, opSlot: true, verouderd: true }), 'loopt +3 op pad .08 (mogelijk verouderd)');
    assert.equal(radarPadTekst(null), '');
    // Afgeleid pad: zelfde voorbehoud als de staat, en de zwakke stijl
    assert.equal(radarPadTekst({ start: 8, afwijking: 0, opSlot: true, bron: 'afgeleid' }), 'op pad .08 (afgeleid)');
    const { radarPadZwak } = await import('../assets/js/radar.js');
    assert.equal(radarPadZwak({ opSlot: true, bron: 'afgeleid' }), true);
    assert.equal(radarPadZwak({ opSlot: true, bron: 'opgegeven', verouderd: false }), false);
    assert.equal(radarPadZwak({ opSlot: false, bron: 'opgegeven' }), true);
});

test('radar: buiten een profiel geen pad', () => {
    const nu = new Date(2027, 2, 10, 13, 15);
    const [trein] = analyseRadar('13:07 Bh ri Asd RFO 193 150 met keteltrein', nu);
    assert.equal(trein.pad, null);
});

test('radar: rond middernacht staat 23:50 vóór 00:10 en is het dezelfde trein', () => {
    const nu = new Date(2026, 2, 4, 0, 15);
    const metKop = '[04-03-2026, 00:11:00] Zendertje: 00:10 Hgl ri Amf RFO 193 150\n[03-03-2026, 23:51:00] Zendertje: 23:50 Odz ri Amf RFO 193 150';
    for (const chat of [metKop, metKop.replace(/\[[^\]]*\] Zendertje: /g, '').replace('\n', '\n\n')]) {
        const treinen = analyseRadar(chat, nu);
        assert.equal(treinen.length, 1);
        assert.deepEqual(treinen[0].observaties.map(o => o.tijd), ['23:50', '00:10']);
        assert.equal(treinen[0].laatste.station, 'HGL');
        assert.ok(Math.abs(treinen[0].driftMinuten) < 30, `afwijking ${treinen[0].driftMinuten}`);
        assert.ok(treinen[0].komend.length > 0 && treinen[0].komend[0].overMinuten < 30);
    }
});

test('radar: spot van vlak voor middernacht, verstuurd erna, hoort bij gisteren', () => {
    const [o] = extractObservations('[04-03-2026, 00:03:00] Zendertje: 23:58 Hgl ri Amf RFO 193 150');
    assert.equal(o.moment.getTime(), new Date(2026, 2, 3, 23, 58).getTime());
    const [straks] = extractObservations('[03-03-2026, 23:55:00] Zendertje: 00:05 Hgl ri Amf RFO 193 150');
    assert.equal(straks.moment.getTime(), new Date(2026, 2, 4, 0, 5).getTime());
});

test('radar: dezelfde loc op twee dagen is niet dezelfde trein, en gisteren is voorbij', () => {
    const treinen = analyseRadar('[02-03-2026, 10:01:00] X: 10:00 Bh ri Amf RFO 193 150\n[03-03-2026, 11:01:00] X: 11:00 Hgl ri Amf RFO 193 150', new Date(2026, 2, 3, 11, 5));
    assert.equal(treinen.length, 2);
    assert.equal(treinen[0].komend.length, 0);
    assert.ok(treinen[1].komend.length > 0);
});

test('leesSpot: WhatsApp-kop eraf, datum bewaard, naam is geen station', () => {
    const { parsed, spotDatum } = leesSpot('[03-03-2026, 13:20:05] Ut Amf: 13:07 Bh ri Asd RFO 193 150');
    assert.equal(parsed.timestamp, '13:07');
    assert.deepEqual(parsed.routeCodes, ['BH', 'ASD']);
    assert.equal(spotDatum.getTime(), new Date(2026, 2, 3, 13, 7).getTime());

    const zonderTijd = leesSpot('[03-03-2026, 13:20:05] Zendertje: Bh ri Asd RFO 193 150').parsed;
    assert.equal(zonderTijd.timestamp, '13:20');
    assert.match(zonderTijd.originalMessage, /^13:20 Bh/);

    const los = leesSpot('13:07 Bh ri Asd RFO 193 150');
    assert.equal(los.spotDatum, null);
    assert.equal(los.parsed.originalMessage, '13:07 Bh ri Asd RFO 193 150');
});

test('radar: treinen langs het doelstation eerst, op tijd daar en niet op tijd van melding', () => {
    const nu = new Date(2026, 2, 4, 14, 0);
    const chat = ['13:20 Bh ri Amf RFO 193 150', '13:55 Apd ri Amf LTE 193 151', '13:50 Hgl ri Bh DBC 193 152',
        '08:00 Bh ri Amf RTB 193 153', '13:58 Dv RFO 193 154'].join('\n\n');
    const codes = lijst => lijst.map(t => t.locomotive);
    const metDoel = verdeelTreinen(analyseRadar(chat, nu), 'STO', nu);
    assert.deepEqual(codes(metDoel.langs), ['193 151', '193 150'], 'Apd is eerder in Stroe dan Bh');
    assert.deepEqual(codes(metDoel.onderweg), ['193 152']);
    assert.deepEqual(codes(metDoel.rest), ['193 153', '193 154']);
    assert.ok(metDoel.langs[0].doorkomst.overMinuten > 0);

    const zonder = verdeelTreinen(analyseRadar(chat, nu), null, nu);
    assert.deepEqual(codes(zonder.onderweg), ['193 150', '193 152', '193 151'], 'zonder doel: volgorde van melding');
});

test('radar: een trein die er net had moeten zijn blijft staan, een uur later niet meer', () => {
    const langs = nu => verdeelTreinen(analyseRadar('13:00 Hgl ri Amf RFO 193 150', nu), 'AML', nu).langs;
    const verwacht = langs(new Date(2026, 2, 4, 13, 1))[0].doorkomst.overMinuten + 1;
    const later = langs(new Date(2026, 2, 4, 13, verwacht + 8));
    assert.equal(later[0].doorkomst.overMinuten, -8);
    assert.equal(langs(new Date(2026, 2, 4, 14, verwacht)).length, 0);
});

test('radar: doel voorbij de gemelde richting is een aanname; ri NL geeft een route', () => {
    const nu = new Date(2026, 2, 4, 13, 10);
    const langs = (m, doel) => verdeelTreinen(analyseRadar(m, nu), doel, nu).langs;
    const pcc = '13:07 Bh ri Hgl RTB 193 150 met pcc';
    assert.equal(langs(pcc, 'AMF')[0].doorkomst.aanname, true);
    assert.equal(langs(pcc, 'ODZ')[0].doorkomst.aanname, false);
    assert.equal(langs('13:07 Bh ri NL RFO 193 150', 'HGL').length, 1);
});

test('radar: dezelfde tekst later bekeken telt af en schuift door', () => {
    const geplakt = new Date(2026, 2, 4, 13, 1);
    const html = (uur, min) => radarHtml('13:00 Hgl ri Amf RFO 193 150', 'STO', new Date(2026, 2, 4, uur, min), geplakt);
    const over = h => h.match(/radar-doel.*?countdown">([^<]*)</)?.[1];
    assert.match(over(html(13, 1)), /^over 1 u/);
    assert.match(over(html(13, 50)), /^over \d+ min$/);
    assert.match(html(13, 50), /Komt nog langs Stroe/);
    assert.match(html(16, 0), /Geen van deze treinen komt nog langs Stroe[\s\S]*Al voorbij/);
});

test('radar: een tijd zonder datum hoort bij de dag van plakken', () => {
    const geplakt = new Date(2026, 2, 3, 23, 55);
    const [trein] = analyseRadar('23:50 Hgl ri Amf RFO 193 150', new Date(2026, 2, 4, 13, 0), geplakt);
    assert.equal(trein.laatste.moment.getDate(), 3);
    assert.equal(trein.komend.length, 0);
});

test('radar: bij ri Asd via Diemen Zuid is pas het stuk daarna een aanname', () => {
    const nu = new Date(2026, 2, 4, 13, 10);
    const langs = doel => verdeelTreinen(analyseRadar('13:07 Bh ri Asd RTB 193 150 katy shuttle', nu), doel, nu).langs[0]?.doorkomst.aanname;
    assert.deepEqual(['BRN', 'DMNZ', 'GD', 'ASD'].map(langs), [false, false, true, undefined]);
});

const VERVOLG_NU = new Date(2026, 2, 4, 14, 20);
const radar = (...meldingen) => analyseRadar(meldingen.join('\n\n'), VERVOLG_NU);

test('vervolgmelding zonder richting of lading houdt die van de eerdere melding', () => {
    const [trein, ...meer] = radar('13:07 Bh ri Asd RTB 193 150 katy shuttle', '14:10 Rsn 193 150');
    assert.equal(meer.length, 0);
    assert.equal(trein.laatste.station, 'RSN');
    assert.equal(trein.journey[0].code, 'RSN');
    assert.equal(trein.journey.at(-1).code, 'MDK', 'de lading bepaalt nog steeds het eindpunt');
    assert.equal(trein.laatste.richtingVan, '13:07');
    assert.equal(trein.mogelijk, false);
    const html = radarHtml('13:07 Bh ri Asd RTB 193 150 katy shuttle\n\n14:10 Rsn 193 150', 'AMF', VERVOLG_NU);
    assert.match(html, /Richting uit de melding van 13:07/);
    assert.match(html, /later dan verwacht, tijden bijgesteld/);
    assert.match(html, /Komt nog langs Amersfoort/);
});

test('vervolgmelding: "ri Dv" na "ri Amf" blijft een trein naar Amf', () => {
    const [trein] = radar('13:07 Bh ri Amf RFO 193 150', '13:50 Aml ri Dv RFO 193 150');
    assert.equal(trein.journey.at(-1).code, 'AMF');
});

test('zonder locnummer: mogelijk dezelfde trein als hij op de verwachte rit past', () => {
    const [trein, ...meer] = radar('13:07 Bh ri Amf RTB 193xxx pcc shuttle', '13:50 Rsn RTB 193xxx pcc shuttle');
    assert.equal(meer.length, 0);
    assert.equal(trein.mogelijk, true);
    assert.ok(Math.abs(trein.driftMinuten) <= 12);
    for (const tweede of [
        '13:50 Rsn ri Bh RTB 193xxx pcc shuttle',   // andere kant op
        '13:20 Dv RTB 193xxx pcc shuttle',          // kan er nog niet zijn
        '13:50 Rsn RTB 186xxx pcc shuttle',         // andere loc-serie
        '13:50 Rsn LTE 193xxx pcc shuttle'          // andere vervoerder
    ]) assert.equal(radar('13:07 Bh ri Amf RTB 193xxx pcc shuttle', tweede).length, 2, tweede);
});

test('locnummers: viercijferig telt mee, tweede loc ook, en een onmogelijke tijd niet', () => {
    assert.equal(radar('13:07 Bh ri Amf DBC 1616 staal', '13:50 Aml ri Dv DBC 1611 staal').length, 2);
    assert.equal(radar('13:07 Bh ri Amf DBC 1616', '13:50 Aml ri Dv DBC 1616').length, 1);
    assert.equal(radar('13:07 Bh ri Amf RFO 193 150 + 193 151', '13:50 Aml ri Dv RFO 193 151').length, 1);
    assert.equal(radar('13:07 Bh ri Amf RFO 193 150', '13:20 Amf ri Ut RFO 193 150').length, 2);
});

test('zelfde loc later terug: nieuwe richting telt, zonder de lading van de heenweg', () => {
    const [trein] = radar('11:00 Bh ri Hgl RTB 193 150 katy shuttle', '13:50 Aml ri Bh RTB 193 150');
    assert.equal(trein.journey.at(-1).code, 'BH');
    assert.equal(trein.cargoRaw, null);
    assert.equal(trein.driftMinuten, null);
});

test('leesStatus: staat, vertrokken en verwacht, en niet waar het iets anders betekent', () => {
    for (const [tekst, status] of [['RTB 193 515 staat ri Spa', 'staat'], ['193 515 nog niet vertrokken', 'staat'], ['vetrokken bh 13:07 ri asd', 'vertrokken'],
        ['stond lang, nu vertrokken', 'vertrokken'], ['14:30 verwacht in Amf', 'verwacht'], ['later dan verwacht door Hgl', null], ['staat gepland', null], ['13:07 Bh ri Asd', null]]) {
        assert.equal(leesStatus(tekst), status, tekst);
    }
});

test('trein die stilstaat: rijtijd na vertrek in plaats van een aftelling', () => {
    const chat = '11:22 Dvge ri Amf RTB 193 515 staat';
    const nu = new Date(2026, 2, 4, 13, 0);
    const { langs } = verdeelTreinen(analyseRadar(chat, nu), 'APD', nu);
    assert.equal(langs.length, 1, 'ook ruim na de berekende tijd nog niet voorbij');
    assert.ok(langs[0].doorkomst.naVertrek > 5 && langs[0].doorkomst.naVertrek < 30);
    assert.equal(langs[0].doorkomst.overMinuten, langs[0].doorkomst.naVertrek);
    const html = radarHtml(chat, 'APD', nu);
    assert.match(html, /Staat stil in Deventer[^<]*, gemeld om 11:22/);
    assert.match(html, /na vertrek/);
    assert.doesNotMatch(html, /over \d+ min/);
    const avond = new Date(2026, 2, 4, 18, 0);
    assert.equal(verdeelTreinen(analyseRadar(chat, avond), 'APD', avond).langs.length, 0);
});

test('"193 515 vertrokken" zonder station start de klok op de plek waar hij stond', () => {
    const nu = new Date(2026, 2, 4, 13, 0);
    const [trein, ...meer] = analyseRadar('11:22 Dvge ri Amf RTB 193 515 staat\n\n12:55 193 515 vertrokken', nu);
    assert.equal(meer.length, 0);
    assert.equal(trein.status, 'vertrokken');
    assert.equal(trein.laatste.station, 'DVGE');
    assert.equal(trein.journey[0].time, '12:55');
    assert.equal(trein.journey.at(-1).code, 'AMF');
    assert.equal(trein.driftMinuten, null);
    assert.ok(trein.komend[0].overMinuten >= 0 && trein.komend[0].naVertrek === null);
    assert.equal(analyseRadar('12:55 193 515 vertrokken', nu).length, 0, 'zonder eerdere melding geen plek');
});

test('een verwachte tijd verschuift een echte waarneming niet', () => {
    const nu = new Date(2026, 2, 4, 13, 30);
    const kop = '[04-03-2026, 13:10:00] x: ';
    const [trein, ...meer] = analyseRadar(`${kop}13:07 Bh ri Amf RFO 193 150\n${kop}15:20 Amf verwacht RFO 193 150`, nu);
    assert.equal(meer.length, 0);
    assert.equal(trein.laatste.station, 'BH');
    assert.equal(trein.verwacht.tijd, '15:20');
    const [los] = analyseRadar(`${kop}15:20 Amf ri Ut verwacht RFO 193 150`, nu);
    assert.equal(los.status, 'verwacht');
});

test('volledige analyse: dezelfde rit en tijden als de kaart, aangevuld uit eerdere meldingen', () => {
    const nu = new Date(2027, 2, 10, 14, 20);
    const [trein] = analyseRadar('13:07 Bh ri Asd RFO 193 150 met keteltrein\n\n14:10 Rsn 193 150', nu);
    const analyse = radarAnalyse(trein, nu);
    for (const s of trein.komend) assert.equal(analyse.journey.find(j => j.code === s.code).time, s.time);
    assert.equal(analyse.parsedMessage.carrier, 'RFO');
    assert.equal(analyse.radar.spoor, '13:07 BH → 14:10 RSN');
    assert.match(analyse.radar.koppeling, /Richting uit de melding van 13:07/);
    assert.equal(buildGroupMessage(analyse, { includeEta: false }), '14:10 Rsn ri Asd RFO 193 150 met keteltrein');
    assert.match(radarHtml('13:07 Bh ri Asd RFO 193 150', null, nu), /data-trein="[^"]+">Volledige analyse/);
});

test('volledige analyse: zonder route geen knop', () => {
    const nu = new Date(2027, 2, 10, 14, 20);
    const [trein] = analyseRadar('14:10 Rsn RFO 193 150', nu);
    assert.equal(radarAnalyse(trein, nu), null);
    assert.ok(!radarHtml('14:10 Rsn RFO 193 150', null, nu).includes('data-trein'));
});

test('volledige analyse van een stilstaande trein: rijtijd na vertrek, geen kloktijd', () => {
    const nu = new Date(2027, 2, 10, 12, 0);
    const [trein] = analyseRadar('11:22 Dvge ri Hgl RTB 193 515 staat stil', nu);
    const analyse = radarAnalyse(trein, nu);
    const hgl = analyse.journey.find(s => s.code === 'HGL');
    assert.equal(hgl.naVertrek, trein.komend.find(s => s.code === 'HGL')?.naVertrek ?? hgl.naVertrek);
    assert.match(hgl.time, /^\+0:\d\d$/);
    assert.match(buildGroupMessage(analyse), new RegExp(`\nStaat nog stil, Hgl ±${hgl.naVertrek} min na vertrek`));
    const html = doelKaartHtml(analyse, 'HGL', { nu });
    assert.match(html, /na vertrek/);
    assert.ok(!html.includes('data-aftel'));
});

test('volledige analyse: wat de app vermoedt staat niet als melding in het bericht', () => {
    const nu = new Date(2027, 2, 10, 12, 0);
    const treinen = analyseRadar('11:22 Dvge ri Spa RTB 193xxx met pcc\n\n11:52 Rsn RTB 194 174 containers', nu);
    const trein = treinen.find(t => t.mogelijk);
    assert.ok(trein);
    const bericht = buildGroupMessage(radarAnalyse(trein, nu));
    assert.match(bericht, /^11:52 Rsn RTB 194 174 met containers\n/);
    assert.match(bericht, /richting geschat/);
});

test('volledige analyse: aangenomen eindpunt krijgt overal een voorbehoud', () => {
    const nu = new Date(2027, 2, 10, 13, 40);
    const [trein] = analyseRadar('13:07 Bh ri Hgl RTB 193 150 met pcc\n\n13:35 Hgl RTB 193 150', nu);
    const analyse = radarAnalyse(trein, nu);
    assert.match(analyse.radar.koppeling, /Richting afgeleid uit/);
    assert.match(doelKaartHtml(analyse, 'AMF', { nu }), /Als hij doorrijdt; gemeld is een richting vóór dit station/);
    assert.match(buildGroupMessage(analyse), /^13:35 Hgl RTB.*\n.*richting geschat/);
});

test('volledige analyse: een echt gemelde richting blijft staan, ook bij een mogelijke koppeling', () => {
    const nu = new Date(2027, 2, 10, 14, 15);
    const een = analyseRadar('13:07 Bh ri Amf RTB 193 150 pcc shuttle\n\n13:50 Aml ri Dv RTB 193xxx pcc shuttle', nu).find(t => t.mogelijk);
    assert.match(buildGroupMessage(radarAnalyse(een, nu), { targetCode: 'AMF' }), /^13:50 Aml ri Dv .*\n.*richting geschat/);
    assert.ok(!buildGroupMessage(radarAnalyse(een, nu), { targetCode: 'DV' }).includes('geschat'));
    const twee = analyseRadar('13:07 Bh ri Amf RTB 193xxx pcc shuttle\n\n13:50 Rsn ri Amf RTB 193 150 pcc shuttle\n\n14:08 Dv 193 150', nu)[0];
    const bericht = buildGroupMessage(radarAnalyse(twee, nu));
    assert.match(bericht, /^14:08 Dv ri Amf/);
    assert.ok(!bericht.includes('geschat'));
});

test('volledige analyse: lang stil blijft stil, losse lok en tweede loc blijven staan, oude chat heeft een datum', () => {
    const nu = new Date(2027, 2, 10, 14, 0);
    const van = tekst => radarAnalyse(analyseRadar(tekst, nu)[0], nu);
    assert.equal(van('08:00 Dvge ri Amf RTB 193 515 staat').naVertrek, true);
    assert.match(buildGroupMessage(van('13:07 Bh ri Amf RFO 193 150 llt\n\n13:50 Aml RFO 193 150')), /^13:50 Aml ri Amf RFO 193 150 llt/);
    assert.match(buildGroupMessage(van('13:07 Bh ri Amf RFO 193 150\n\n13:50 Aml ri Amf RFO 193 150 + 186 123')), /193 150 \+ 186 123/);
    assert.equal(van('[08-03-2027, 13:10:00] X: 13:07 Dv ri Amf RFO 193 150').radar.datum, '8 maart');
});

test('radar: de sleutel van een trein verschuift niet door een bericht ervoor', () => {
    const nu = new Date(2027, 2, 10, 14, 20);
    const laatste = '14:10 Dvge ri Bh RTB 193 515';
    const id = raw => analyseRadar(raw, nu).find(t => /515/.test(t.locomotive)).id;
    assert.equal(id(laatste), id(`13:07 Bh ri Asd RFO 193 150\n\n${laatste}`));
});

test('vaste stop bij Asdar: op tijd als hij er staat, en na vertrek telt de stop niet mee', () => {
    const nu = new Date(2027, 0, 4, 13, 24);
    for (const [tijd, drift] of [['13:20', -2], ['13:23', 0], ['13:45', 0], ['13:49', 3]]) {
        const [trein] = analyseRadar(`12:44 Amf ri Rtd RTB 193 515 containers\n\n${tijd} Asdar ri Rtd RTB 193 515 containers`, new Date(2027, 0, 4, 13, 50));
        assert.equal(trein.driftMinuten, drift, tijd);
    }
    assert.equal(analyseRadar('12:44 Amf ri Rtd RTB 193xxx containers\n\n13:23 Asdar ri Rtd RTB containers', nu).length, 1);
    const [stil] = analyseRadar('13:23 Asdar ri Rtd RTB 193 515 staat', nu);
    const a = radarAnalyse(stil, nu);
    assert.equal(a.journey.find(s => s.code === 'ASB').naVertrek, 1);
    assert.match(buildGroupMessage(a, { targetCode: 'WD' }), /Wd ±30 min na vertrek/);
});
