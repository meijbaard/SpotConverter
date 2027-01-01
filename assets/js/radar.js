// radar.js — groepsradar: plak meerdere spotberichten (of een stuk groepschat)
// en zie welke treinen er nu onderweg zijn. De radar herkent dat meerdere
// meldingen bij dezelfde trein horen (locnummer, of vervoerder + lading als de
// melding op de verwachte rit past), neemt de laatste waarneming als anker en projecteert de
// verwachte doorkomsten vanaf dat punt.

import { icoon } from './iconen.js';
import { parseMessage } from './parser.js';
import { analyzeTrajectory, netwerkAfstand, spotMoment, werkzaamhedenOpRoute } from './routing.js';
import { getState, getStationByCode } from './state.js';
import { shortCode, grensmargeTekst, vindDoel } from './message.js';
import { naarGat, werkPadenBij } from './gat.js';
import { padLabel } from './paden.js';
import { analyseerSpot } from './richting.js';
import { duurTekst, escHtml as esc, meld, overTekst, stationNaam } from './weergave.js';

// WhatsApp-kop, in de vormen die de telefoons en WhatsApp Web bij kopiëren geven:
// [29-08-2026, 11:55:35] Naam:   [29-8, 11:55] Naam:   [11:55, 29-8-2026] Naam:
const DATUM = n => `(?<dag${n}>\\d{1,2})[-/.](?<maand${n}>\\d{1,2})(?:[-/.](?<jaar${n}>\\d{4}|\\d{2}))?`;
const TIJD = n => `(?<uur${n}>\\d{1,2}):(?<min${n}>\\d{2})(?::\\d{2})?`;
const HEADER_RE = new RegExp(`\\[(?:${DATUM(1)},?\\s+${TIJD(1)}|${TIJD(2)},?\\s+${DATUM(2)})\\]\\s*[^:\\n]*:\\s*`, 'g');

/** Het verzendmoment uit een kop; zonder jaartal de laatste keer dat het die dag was. */
function kopMoment(groepen, nu = new Date()) {
    const [dag, maand, jaar, uur, min] = ['dag', 'maand', 'jaar', 'uur', 'min'].map(deel => groepen[`${deel}1`] ?? groepen[`${deel}2`]);
    const vol = jaar ? (Number(jaar) < 100 ? 2000 : 0) + Number(jaar) : nu.getFullYear();
    const moment = new Date(vol, Number(maand) - 1, Number(dag), Number(uur), Number(min));
    if (!jaar && moment - nu > 86400000) moment.setFullYear(vol - 1);
    return { verzonden: moment, verzendTijd: `${uur.padStart(2, '0')}:${min}` };
}

// Voegwoorden aan het begin van een regel zijn nooit een stationscode ("En lte ...")
const REGEL_PREFIX = /^(en|ook|daarna|verder|nu|net)\s+/i;

/**
 * Knipt geplakte tekst in losse groepsberichten. Met WhatsApp-koppen wordt de
 * verzendmoment meegenomen (datum, en terugvaltijd); zonder koppen telt elke niet-lege
 * regelgroep als één bericht.
 */
export function splitChat(raw, nu = new Date()) {
    const messages = [];
    HEADER_RE.lastIndex = 0;
    const headers = [...raw.matchAll(HEADER_RE)];
    if (headers.length) {
        headers.forEach((h, i) => {
            const start = h.index + h[0].length;
            const end = i + 1 < headers.length ? headers[i + 1].index : raw.length;
            messages.push({
                ...kopMoment(h.groups, nu),
                tekst: raw.slice(start, end).trim()
            });
        });
        // Tekst vóór de eerste kop (bijv. een los doorgestuurd bericht)
        const vooraf = raw.slice(0, headers[0].index).trim();
        if (vooraf) messages.unshift({ verzonden: null, verzendTijd: null, tekst: vooraf });
    } else {
        for (const blok of raw.split(/\n{2,}/)) {
            if (blok.trim()) messages.push({ verzonden: null, verzendTijd: null, tekst: blok.trim() });
        }
    }
    return messages;
}

/** Staan hier meer waarnemingen in? Dan hoort de tekst in de radar, anders bij de analyse van één spot. */
export const isGroepschat = raw => extractObservations(raw).filter(obs => obs.status !== 'verwacht').length > 1;

/**
 * Het moment van een spot. Met een verzendmoment telt die datum, behalve rond
 * middernacht: 23:58 verstuurd om 00:03 was gisteren, en een verwachte 00:05
 * verstuurd om 23:55 is morgen. Zonder kop: de laatste keer dat het zo laat was.
 */
export function momentVan(tijd, verzonden, nu = new Date()) {
    if (!verzonden) return spotMoment(tijd, nu);
    const moment = spotMoment(tijd, nu, verzonden);
    const uren = (moment - verzonden) / 3600000;
    if (uren > 12) moment.setDate(moment.getDate() - 1);
    else if (uren < -23) moment.setDate(moment.getDate() + 1);
    return moment;
}

/**
 * Leest wat er in het spotveld geplakt is. WhatsApp-koppen gaan eraf, anders telt
 * de verzendtijd als spottijd en de naam van de afzender als station; de datum uit
 * de kop blijft bewaard. Resultaat: { parsed, spotDatum } met spotDatum null zonder kop.
 */
export function leesSpot(raw, nu = new Date()) {
    const berichten = splitChat(raw, nu);
    const kop = berichten.find(b => b.verzonden);
    if (!kop) return { parsed: parseMessage(raw), spotDatum: null };
    const tekst = berichten.map(b => b.tekst).filter(Boolean).join('\n');
    let parsed = parseMessage(tekst);
    // Geen tijd in het bericht: dan de verzendtijd, ook in de tekst zelf, zodat hij
    // blijft staan als de app het bericht aanvult
    if (!parsed.timestamp) parsed = parseMessage(`${kop.verzendTijd} ${tekst}`);
    return { parsed, spotDatum: momentVan(parsed.timestamp, kop.verzonden, nu) };
}

/**
 * Wat een melding over de trein zegt: 'staat' (stil), 'vertrokken', 'verwacht'
 * (een voorspelling, geen waarneming) of null voor gewoon gezien.
 */
export function leesStatus(tekst) {
    const t = tekst.toLowerCase();
    if (/\b(nog niet|niet|klaar voor|wacht op) (vertrek|ver?trokken)\b/.test(t)) return 'staat';
    if (/\b(ver?trokken|vertrok|vertrekt|rijdt weer|weer (rijdend|onderweg|gaan rijden))\b/.test(t)) return 'vertrokken';
    // "later dan verwacht" is wel een waarneming
    if (/(?<!\b(?:dan|als) )\b(verwacht|verwachting)\b/.test(t)) return 'verwacht';
    if (/\b(staat|stond|stil|stilstaand|wacht|geparkeerd)\b(?! (gepland|op de planning|in de planning))/.test(t)) return 'staat';
    return null;
}

/**
 * Haalt treinwaarnemingen uit de berichten. Eén bericht kan meerdere treinen
 * bevatten ("Dvge 11:22 / RTB 193 515 ri Zp / RTB 193xxx met pcc ri Spa"):
 * een kopregel met station+tijd geldt dan als context voor de vervolgregels.
 */
export function extractObservations(raw, nu = new Date()) {
    const observaties = [];
    for (const msg of splitChat(raw, nu)) {
        const waarneming = p => ({ parsed: p, tijd: p.timestamp, moment: momentVan(p.timestamp, msg.verzonden, nu), station: p.routeCodes[0], status: leesStatus(p.originalMessage) });
        const regels = msg.tekst.split('\n')
            .map(r => r.trim().replace(REGEL_PREFIX, ''))
            .filter(r => r.length >= 3);
        if (!regels.length) continue;

        // Eén trein in het bericht: alles in één keer parsen, zodat de
        // vrije-veldlocatie "(Hon - Dvc)" en een tijd op een eigen regel
        // gewoon meedoen. Meerdere locregels = meerdere treinen: dan regel
        // voor regel, met de kopregel (station + tijd) als context.
        const treinRegels = regels.filter(r => parseMessage(r).locomotive);
        if (treinRegels.length <= 1) {
            const p = parseMessage(regels.join(' '));
            // "193 515 vertrokken (ri Zp)": de plek staat in een eerdere melding
            const voorRi = p.originalMessage.split(/\bri(?:chting)?\b/i)[0];
            if (p.locomotive && leesStatus(p.originalMessage) === 'vertrokken' && !parseMessage(voorRi).routeCodes.length) {
                if (!p.timestamp) p.timestamp = msg.verzendTijd;
                if (p.timestamp) observaties.push({ ...waarneming(p), station: null });
                continue;
            }
            const isTrein = p.locomotive || p.stock
                || (p.hasDirectionMarker && p.routeCodes.length >= 2 && (p.carrier || p.cargo || p.llt));
            if (isTrein && p.routeCodes.length) {
                if (!p.timestamp) p.timestamp = msg.verzendTijd;
                if (p.timestamp) observaties.push(waarneming(p));
            }
            continue;
        }

        let context = { code: null, tijd: msg.verzendTijd };
        for (const regel of regels) {
            const p = parseMessage(regel);

            const isTrein = p.locomotive || p.stock
                || (p.hasDirectionMarker && p.routeCodes.length >= 1 && (p.carrier || p.cargo));
            if (!isTrein) {
                // Kopregel als "Dvge 11:22": context voor de regels eronder
                if (p.spotLocation && p.routeCodes.length === 1) {
                    context = { code: p.routeCodes[0], tijd: p.timestamp || context.tijd };
                }
                continue;
            }

            // Ontbrekende spotlocatie of tijd uit de context (of verzendtijd) aanvullen
            if (!p.routeCodes.length && context.code) {
                p.routeCodes = [context.code];
                p.spotLocation = getStationByCode(context.code) || { code: context.code };
            } else if (context.code && p.routeCodes.length === 1 && p.hasDirectionMarker) {
                // Alleen een ri-doel herkend: context is de spotlocatie
                if (p.routeCodes[0] !== context.code) {
                    p.routeCodes = [context.code, ...p.routeCodes];
                    p.spotLocation = getStationByCode(context.code) || { code: context.code };
                }
            }
            if (!p.timestamp) p.timestamp = context.tijd;
            if (!p.timestamp || !p.routeCodes.length) continue;

            observaties.push(waarneming(p));
            if (p.routeCodes.length && p.timestamp) {
                context = { code: p.routeCodes[0], tijd: p.timestamp };
            }
        }
    }
    return observaties.sort((a, b) => a.moment - b.moment);
}

const minutenTussen = (van, tot) => Math.round((tot - van) / 60000);

/**
 * De locs uit een melding: nummers (193 150, 1616) die één trein aanwijzen, en
 * series (193 xxx) die alleen iets uitsluiten.
 */
function leesLocs(locomotive) {
    const nummers = [], series = [];
    for (const deel of (locomotive || '').split('+')) {
        const code = deel.replace(/[^0-9x]/gi, '').toLowerCase();
        if (/^\d{5,}$/.test(code) || (/^\d{4}$/.test(code) && !code.endsWith('00'))) nummers.push(code);
        else if (/^\d{3}/.test(code)) series.push(code.slice(0, 3));
    }
    return { nummers, series };
}

const vervoerderNorm = c => (c === 'RTBC' ? 'RTB' : c);

function isShuttleNaam(cargoRaw) {
    return cargoRaw ? /shuttle$|^uc /i.test(cargoRaw) : false;
}

// Zelfde loc: tot zes uur later nog dezelfde trein, mits hij er kan zijn. Gemelde
// tijden zijn slordig, vandaar de speling bovenop de topsnelheid.
const LOC_VENSTER_MIN = 360;
const TOPSNELHEID_KMU = 120;
const TIJDSPELING_MIN = 15;
// Zonder locnummer moet de melding op de verwachte rit passen: zo veel eerder of
// later dan berekend mag het zijn. Stond hij stil, dan kan het veel later worden
const MOGELIJK_VENSTER_MIN = 240;
const TE_VROEG_MIN = 12;
const TE_LAAT_MIN = 40;

const ritten = new WeakMap(); // melding -> berekende rit, want die is bij het koppelen vaker nodig
function analyseVan(obs) {
    if (!ritten.has(obs)) {
        // 'ri NL' noemt geen station, maar daar hoort wel een route bij
        const analyseer = obs.parsed.richtingLand ? analyseerSpot : analyzeTrajectory;
        ritten.set(obs, analyseer(obs.parsed, { nu: obs.moment, spotDatum: obs.moment }));
    }
    return ritten.get(obs);
}

/** Kan een trein in die tijd van het ene station naar het andere gereden zijn? */
function haalbaar(van, naar, minuten) {
    const km = netwerkAfstand(van, naar);
    return !Number.isFinite(km) || km / TOPSNELHEID_KMU * 60 <= minuten + TIJDSPELING_MIN;
}

const heeftRichting = p => p.routeCodes.length > 1 || !!p.richtingLand;

/**
 * Rijdt deze melding de andere kant op dan de vorige rit? Dan ligt het eerste
 * station na de spotplek op de vorige rit juist vóór die plek.
 */
function keertOm(vorige, obs, journey) {
    if (!vorige || !journey) return false;
    const rit = vorige.map(s => s.code);
    const i = rit.indexOf(obs.station);
    const volgende = journey.slice(1).find(s => rit.includes(s.code));
    if (volgende) return rit.indexOf(volgende.code) < i;
    // Gespot op het beginpunt van de vorige rit en daar vandaan de andere kant op
    return i === 0 && rit.length > 1;
}

/**
 * De verwachte rit tot en met een station: de rit zelf, of doorgetrokken als het
 * station in het verlengde ligt (gemeld ri Spa, daarna gezien in Rsn). Anders null.
 */
function ritLangs(trein, station) {
    const rit = trein.rit.journey;
    if (!rit || rit.some(s => s.code === station)) return rit || null;
    const [begin, eind] = [rit[0].code, rit.at(-1).code];
    const verder = netwerkAfstand(begin, eind) + netwerkAfstand(eind, station);
    if (!(verder <= netwerkAfstand(begin, station) * 1.05)) return null;
    const { laatste } = trein;
    return analyseVan({ ...laatste, parsed: { ...laatste.parsed, routeCodes: [...laatste.parsed.routeCodes, station] } }).journey || null;
}

/** Hoe ver de melding (in minuten) van de verwachte rit ligt, of null als hij er niet op past. */
function verschilMetRit(trein, obs) {
    const punt = ritLangs(trein, obs.station)?.find(s => s.code === obs.station);
    if (!punt) return null;
    const verschil = minutenTussen(punt.finalTime, obs.moment);
    // Gezien tussen aankomst en vertrek op een vaste stop: precies op tijd
    return punt.stop && verschil < 0 ? Math.min(0, verschil + punt.waitTime) : verschil;
}

/** Rijtijd na vertrek; de rest van een vaste stop op de spotplek telt niet mee. */
const rijtijdNaVertrek = (journey, s) => minutenTussen(journey[0].finalTime, s.finalTime) - (journey[0].staatNog || 0);

/** Past een melding zonder gemeenschappelijk locnummer bij deze trein? Geeft de afwijking, of null. */
function mogelijkeVervolg(trein, obs, locs) {
    const p = obs.parsed, verstreken = minutenTussen(trein.laatste.moment, obs.moment);
    if (verstreken > MOGELIJK_VENSTER_MIN) return null;
    if (locs.nummers.length && trein.locs.nummers.length) return null;
    // 186 xxx is niet de 193 150 van de vorige melding; 193 en 194 zijn allebei Vectrons
    const serie = l => [...l.series, ...l.nummers.filter(n => n.length > 4)].map(n => n.slice(0, 3).replace('194', '193'));
    const a = serie(locs), b = serie(trein.locs);
    if (a.length && b.length && !a.some(x => b.includes(x))) return null;

    const vervoerder = vervoerderNorm(p.carrier);
    if (!vervoerder || vervoerder !== trein.vervoerder) return null;
    if (!p.cargo || p.cargo !== trein.cargo) return null;
    // Twee verschillende shuttlenamen: andere trein
    if (isShuttleNaam(p.cargoRaw) && isShuttleNaam(trein.cargoRaw)
        && p.cargoRaw.toLowerCase() !== trein.cargoRaw.toLowerCase()) return null;

    const verschil = verschilMetRit(trein, obs);
    const laat = trein.status === 'staat' ? MOGELIJK_VENSTER_MIN : Math.max(TE_LAAT_MIN, trein.rit.grensmarge?.later || 0);
    if (verschil === null || verschil < -TE_VROEG_MIN || verschil > laat) return null;
    if (heeftRichting(p) && keertOm(ritLangs(trein, obs.station), obs, analyseVan(obs).journey)) return null;
    return Math.abs(verschil);
}

/**
 * Vult een vervolgmelding aan met wat de vorige melding al vertelde: de lading, en
 * de richting als die ontbreekt ("14:10 Rsn RFO 193 150"). Zonder dat zou de trein
 * bij de tweede melding uit beeld raken. `richtingVan` is dan de tijd van de melding
 * waar de richting uit komt; `aanname` zegt dat die alleen uit een doorgetrokken route volgt.
 */
function vulAan(trein, obs) {
    const p = obs.parsed, { rit, laatste } = trein;
    const tekst = `${p.originalMessage}\n${laatste.parsed.originalMessage}`;
    const metLading = { ...p, cargo: p.cargo || trein.cargo, cargoRaw: p.cargoRaw || trein.cargoRaw, originalMessage: tekst };
    if (!p.cargo) Object.assign(metLading, { llt: p.llt || laatste.parsed.llt, belading: p.belading || laatste.parsed.belading });
    if (heeftRichting(p)) {
        // "ri Dv" terwijl eerder "ri Amf" gemeld is: hij gaat nog steeds naar Amf
        const codes = (rit.journey || []).map(s => s.code);
        const verder = laatste.parsed.routeCodes.slice(1).at(-1);
        const nu = codes.indexOf(p.routeCodes.at(-1));
        if (nu === -1 || codes.indexOf(verder) <= nu || codes.indexOf(obs.station) === -1) return { ...obs, parsed: metLading };
        return {
            ...obs, aanname: laatste.aanname, richtingVan: laatste.richtingVan || laatste.tijd,
            parsed: { ...metLading, routeCodes: [...p.routeCodes, verder] }
        };
    }
    if (!rit.journey) return obs;

    const codes = rit.journey.map(s => s.code);
    const hier = codes.indexOf(obs.station);
    const gemeld = laatste.parsed.routeCodes.slice(1);
    const eind = codes.at(-1);
    let rest;
    if (hier !== -1) {
        // Wat er van de gemelde route nog komt; ri Asd kan Diemen Zuid zijn
        rest = gemeld.filter(code => codes.indexOf(code === gemeld.at(-1) && rit.gemeldVia ? rit.gemeldVia : code) > hier);
    } else {
        // Niet op de verwachte route: alleen als hij er wel naartoe onderweg kan zijn
        const omweg = netwerkAfstand(codes[0], obs.station) + netwerkAfstand(obs.station, eind);
        if (!(omweg <= netwerkAfstand(codes[0], eind) * 1.3)) return obs;
        rest = gemeld.slice(-1).filter(code => netwerkAfstand(obs.station, code) < netwerkAfstand(codes[0], code));
    }
    const aanname = laatste.aanname || !rest.length;
    if (!rest.length) rest = [eind];
    if (rest.at(-1) === obs.station) return obs;
    return {
        ...obs, aanname, richtingVan: laatste.richtingVan || laatste.tijd,
        parsed: { ...metLading, routeCodes: [obs.station, ...rest], hasDirectionMarker: true }
    };
}

/**
 * Groepeert waarnemingen tot treinen. Een gemeenschappelijk locnummer = zelfde
 * trein, tot zes uur later en zolang hij er geweest kan zijn. Zonder dat nummer
 * ("193 xxx") is het mogelijk dezelfde trein als vervoerder en lading gelijk zijn
 * én de melding past op de verwachte rit; `mogelijk` staat dan aan. Passen er
 * meer, dan wint de trein die er het dichtst bij zit.
 *
 * `status` is wat de laatste melding zegt ('staat' of 'vertrokken'), `staatSinds` de
 * tijd waarop hij voor het eerst stilstaand gemeld is. Een verwachte tijd is geen
 * waarneming: die komt als `verwacht` bij de trein te staan en verschuift niets.
 */
export function groupTrains(observaties) {
    const treinen = [];
    const metLoc = (locs, test) => treinen.filter(t => locs.nummers.some(n => t.locs.nummers.includes(n)) && test(t))
        .sort((a, b) => b.laatste.moment - a.laatste.moment)[0];
    for (let obs of [...observaties.filter(o => o.status !== 'verwacht'), ...observaties.filter(o => o.status === 'verwacht')]) {
        if (!obs.station) {
            const vorige = metLoc(leesLocs(obs.parsed.locomotive), t => {
                const verschil = minutenTussen(t.laatste.moment, obs.moment);
                return verschil >= 0 && verschil <= LOC_VENSTER_MIN;
            });
            if (!vorige) continue;
            const { station } = vorige.laatste;
            obs = { ...obs, station, parsed: { ...obs.parsed, routeCodes: [station, ...obs.parsed.routeCodes.filter(c => c !== station)] } };
        }
        const p = obs.parsed;
        const locs = leesLocs(p.locomotive);
        const vervoerder = vervoerderNorm(p.carrier);

        const open = treinen.filter(t => {
            const verschil = minutenTussen(t.laatste.moment, obs.moment);
            return verschil >= 0 && verschil <= LOC_VENSTER_MIN;
        });
        if (obs.status === 'verwacht') {
            const gezien = metLoc(locs, t => t.status !== 'verwacht' && Math.abs(minutenTussen(t.laatste.moment, obs.moment)) <= LOC_VENSTER_MIN)
                || open.find(t => t.status !== 'verwacht' && mogelijkeVervolg(t, obs, locs) !== null);
            if (gezien) {
                gezien.verwacht = obs;
                continue;
            }
        }
        // De laatst gemelde trein met deze loc telt: een loc kan 's middags terugrijden
        let trein = metLoc(locs, t => open.includes(t)
            && haalbaar(t.laatste.station, obs.station, minutenTussen(t.laatste.moment, obs.moment)));
        let mogelijk = false;
        if (!trein) {
            trein = open.map(t => [mogelijkeVervolg(t, obs, locs), t]).filter(([v]) => v !== null)
                .sort((a, b) => a[0] - b[0])[0]?.[1];
            mogelijk = !!trein;
        }

        if (trein) {
            const gekeerd = heeftRichting(p) && keertOm(ritLangs(trein, obs.station), obs, analyseVan(obs).journey);
            const verschil = gekeerd ? null : verschilMetRit(trein, obs);
            const aangevuld = { ...(gekeerd ? obs : vulAan(trein, obs)), verschil, eigen: p };
            // De richting komt uit een melding die misschien bij een andere trein hoort
            aangevuld.onzeker = !!aangevuld.richtingVan && (mogelijk || !!trein.laatste.onzeker);
            // Nog eens op dezelfde plek gezien, zonder dat iemand vertrek meldt: hij staat er nog
            const bleefStaan = trein.status === 'staat' && trein.laatste.station === obs.station;
            const stondStil = trein.status === 'staat';
            trein.status = obs.status || (bleefStaan ? 'staat' : null);
            if (trein.status !== 'staat') trein.staatSinds = null;
            else if (!bleefStaan) trein.staatSinds = obs.tijd;
            trein.observaties.push(aangevuld);
            trein.laatste = aangevuld;
            // Na stilstand zegt het verschil hoe lang hij stond, niet hoe hij rijdt
            trein.driftMinuten = stondStil ? null : verschil;
            trein.mogelijk ||= mogelijk;
            if (locs.nummers.length && !trein.locs.nummers.length) trein.locomotive = p.locomotive;
            trein.locs = {
                nummers: [...new Set([...trein.locs.nummers, ...locs.nummers])],
                series: [...new Set([...trein.locs.series, ...locs.series])]
            };
            // Teruggekeerd: de lading van de heenweg geldt niet meer
            if (gekeerd) Object.assign(trein, { cargo: p.cargo, cargoRaw: p.cargoRaw });
            else if (isShuttleNaam(p.cargoRaw) || !trein.cargoRaw) trein.cargoRaw = p.cargoRaw || trein.cargoRaw;
            trein.cargo ||= p.cargo;
            trein.vervoerder ||= vervoerder;
            trein.rit = analyseVan(aangevuld);
        } else {
            treinen.push({
                observaties: [obs],
                laatste: obs,
                locs,
                locomotive: p.locomotive,
                vervoerder,
                cargo: p.cargo,
                cargoRaw: p.cargoRaw,
                stock: p.stock,
                mogelijk: false,
                driftMinuten: null,
                status: obs.status,
                staatSinds: obs.status === 'staat' ? obs.tijd : null,
                rit: analyseVan(obs)
            });
        }
    }
    return treinen;
}

/**
 * Projecteert een trein vanaf de laatste waarneming: route + verwachte
 * doorkomsten. `driftMinuten` (uit groupTrains) is hoeveel later die melding was
 * dan de vorige deed verwachten; `pad` is het padprofiel-pad van de laatste
 * melding (null buiten een profiel).
 */
export function projectTrain(trein, nu = new Date()) {
    const { driftMinuten, rit: analysis } = trein;
    const journey = analysis.journey;

    // Een trein die stilstaat rijdt pas na vertrek: dan telt de rijtijd, niet de klok
    const stil = staatStil(trein, nu);
    const komend = (journey || [])
        .slice(1)
        .filter(s => stil || s.finalTime > nu)
        .slice(0, 5)
        .map(s => ({
            code: s.code,
            name: s.name,
            time: s.time,
            overMinuten: Math.round((s.finalTime - nu) / 60000),
            viaPad: s.viaPad,
            pad: s.pad || null,
            naVertrek: stil ? rijtijdNaVertrek(journey, s) : null
        }));

    const pad = journey?.[0]?.pad || null;
    return { journey, komend, driftMinuten, pad, grensmarge: analysis.grensmarge || null, doorgetrokkenNaar: analysis.doorgetrokkenNaar || null, gemeldVia: analysis.gemeldVia || null };
}

// Zo lang geloven we een melding dat een trein stilstaat, zonder nieuws over vertrek
const STILSTAND_MIN = 240;
function staatStil(trein, nu) {
    return trein.status === 'staat' && minutenTussen(trein.laatste.moment, nu) <= STILSTAND_MIN;
}

// Zo lang na de verwachte tijd kan een trein nog komen: treinen zijn vaker later
// dan berekend dan eerder (chatmining/backtest.mjs)
const RESPIJT_MIN = 15;

/**
 * De doorkomst op het doelstation, als de trein daar nog langs kan komen:
 * { time, overMinuten, aanname } of null. overMinuten is negatief als hij er al had
 * moeten zijn. aanname: het doel ligt voorbij de gemelde richting, op het stuk
 * dat de app zelf heeft doorgetrokken. Staat de trein stil, dan is naVertrek de rijtijd
 * in minuten, en overMinuten de vroegst mogelijke: als hij nu zou vertrekken.
 */
export function doorkomstOpDoel(trein, doelCode, nu = new Date()) {
    const { journey, grensmarge } = trein;
    const i = doelCode && journey ? journey.findIndex((s, n) => n > 0 && s.code === doelCode) : -1;
    if (i < 1) return null;
    const naVertrek = staatStil(trein, nu) ? rijtijdNaVertrek(journey, journey[i]) : null;
    const overMinuten = Math.max(naVertrek ?? -Infinity, Math.round((journey[i].finalTime - nu) / 60000));
    if (overMinuten < -Math.max(RESPIJT_MIN, grensmarge?.kwart || grensmarge?.later || 0)) return null;
    const gemeld = journey.findIndex((s, n) => n > 0 && s.code === (trein.gemeldVia || trein.laatste.parsed.routeCodes.at(-1)));
    return { time: journey[i].time, overMinuten, naVertrek, aanname: !!trein.laatste.aanname || (!!trein.doorgetrokkenNaar && i > gemeld) };
}

/**
 * Verdeelt de treinen: 'langs' (komt nog langs het doelstation, de eerste
 * bovenaan), 'onderweg' (rijdt nog, maar niet langs het doel) en 'rest' (al
 * voorbij of zonder route). Binnen de laatste twee blijft de volgorde van melding.
 */
export function verdeelTreinen(treinen, doelCode, nu = new Date()) {
    const uit = { langs: [], onderweg: [], rest: [] };
    for (const trein of treinen) {
        const doorkomst = doorkomstOpDoel(trein, doelCode, nu);
        if (doorkomst) uit.langs.push({ ...trein, doorkomst });
        else uit[trein.komend.length ? 'onderweg' : 'rest'].push(trein);
    }
    uit.langs.sort((a, b) => a.doorkomst.overMinuten - b.doorkomst.overMinuten);
    return uit;
}

/**
 * Volledige radaranalyse: van geplakte tekst naar geprojecteerde treinen. `geplakt`
 * is het moment van plakken: dat bepaalt van welke dag een tijd zonder datum is, ook
 * als het scherm daarna uren open blijft staan.
 */
export function analyseRadar(raw, nu = new Date(), geplakt = nu) {
    const treinen = groupTrains(extractObservations(raw, geplakt));
    const gezien = new Map();
    return treinen.map(trein => {
        // Zonder volgnummer in de radar: dat verschuift als er een bericht bij komt
        const sleutel = meldingSleutel(trein.observaties[0]);
        const keer = gezien.get(sleutel) || 0;
        gezien.set(sleutel, keer + 1);
        return { ...trein, ...projectTrain(trein, nu), id: keer ? `${sleutel} (${keer + 1})` : sleutel, laatsteId: meldingSleutel(trein.laatste) };
    });
}

const meldingSleutel = obs => `${obs.moment.getTime()} ${obs.station} ${(obs.eigen || obs.parsed).originalMessage.replace(/\s+/g, ' ')}`;

/**
 * De volledige analyse van een trein uit de radar: dezelfde rit en tijden als op zijn
 * kaart, in de vorm van analyzeTrajectory. Null zonder route. Extra velden:
 * `radar` (waar de gegevens vandaan komen), `gemeld` (wat er echt gemeld is, voor het
 * groepsbericht) en `naVertrek`: de trein staat stil, dus tellen rijtijden en geen klok.
 */
export function radarAnalyse(trein, nu = new Date()) {
    const { rit, laatste, observaties } = trein;
    if (!rit?.journey) return null;
    const station = { code: laatste.station, ...getStationByCode(laatste.station) };
    const parsedMessage = {
        ...laatste.parsed, spotLocation: station, carrier: trein.vervoerder, stock: trein.stock,
        // Noemt de laatste melding een nummer, dan telt die: er kan een tweede loc bij staan
        locomotive: (leesLocs(laatste.parsed.locomotive).nummers.length && laatste.parsed.locomotive) || trein.locomotive || laatste.parsed.locomotive,
        cargo: trein.cargo, cargoRaw: trein.cargoRaw
    };
    // Wat de app alleen vermoedt hoort niet als melding in het groepsbericht
    const eigen = laatste.eigen || laatste.parsed;
    const geschat = !!laatste.aanname || !!laatste.onzeker;
    const gemeld = {
        ...(trein.mogelijk ? eigen : parsedMessage), spotLocation: station, timestamp: laatste.tijd,
        routeCodes: heeftRichting(eigen) ? eigen.routeCodes : geschat ? [laatste.station] : laatste.parsed.routeCodes
    };
    // Vanaf welk station op de route de richting geschat is; null als alles gemeld is
    const geschatNa = !geschat ? null : heeftRichting(eigen) ? Math.max(0, rit.journey.findIndex(s => s.code === eigen.routeCodes.at(-1))) : 0;

    const stil = trein.status === 'staat';
    const journey = !stil ? rit.journey : rit.journey.map((s, i) => (i ? {
        ...s, naVertrek: rijtijdNaVertrek(rit.journey, s),
        time: naVertrekKort(rijtijdNaVertrek(rit.journey, s)), pad: null, viaPad: false
    } : s));
    return {
        ...rit, journey, parsedMessage, gemeld, naVertrek: stil,
        grensmarge: stil && rit.grensmarge?.gespot ? null : rit.grensmarge,
        radar: {
            id: trein.id, geschatNa, doorgetrokken: !!laatste.aanname, datum: datumTekst(trein, nu), verwacht: trein.status === 'verwacht', meldingen: observaties.length,
            spoor: spoorTekst(trein), status: statusRegels(trein), koppeling: koppelingTekst(trein), drift: driftTekst(trein),
            herkomst: observaties.map(o => (o.eigen || o.parsed).herkomst).filter(Boolean).at(-1) || null
        }
    };
}

/** Een rijtijd voor de tijdkolom: +0:45. */
const naVertrekKort = minuten => `+${Math.floor(minuten / 60)}:${String(minuten % 60).padStart(2, '0')}`;

// --- Weergave -----------------------------------------------------------------

/**
 * Hoe de laatste melding op het padprofiel ligt: "loopt +3 op pad .08",
 * "op pad .08" of "buiten pad (.08 +12)", met "(mogelijk verouderd)" of
 * "(afgeleid)" als voorbehoud. Leeg buiten een profiel.
 */
export function radarPadTekst(pad) {
    if (!pad) return '';
    let tekst;
    if (!pad.opSlot) tekst = padLabel(pad);
    else if (pad.afwijking) tekst = `loopt ${pad.afwijking > 0 ? '+' : ''}${pad.afwijking} op ${padLabel({ ...pad, afwijking: 0 })}`;
    else tekst = `op ${padLabel(pad)}`;
    // Zelfde voorbehoud als de staat en de tijdlijn (zwakke padbadge)
    if (pad.verouderd) tekst += ' (mogelijk verouderd)';
    else if (pad.bron === 'afgeleid') tekst += ' (afgeleid)';
    return tekst;
}

/** Is het pad onzeker (buiten het venster, verouderd of afgeleid)? Dan de zwakke stijl. */
export const radarPadZwak = pad => !pad.opSlot || !!pad.verouderd || pad.bron === 'afgeleid';

const spoorTekst = trein => trein.observaties.map(o => `${o.tijd} ${shortCode(o.station)}`).join(' → ');

const driftTekst = ({ driftMinuten }) => ((driftMinuten !== null && Math.abs(driftMinuten) >= 3)
    ? `${Math.abs(driftMinuten)} min ${driftMinuten > 0 ? 'later' : 'eerder'} dan verwacht, tijden bijgesteld` : '');

/** Een ouder stuk chat: van welke dag, want de tijden hebben geen datum. */
const datumTekst = (trein, nu) => (nu - trein.laatste.moment > 12 * 3600000
    ? trein.laatste.moment.toLocaleDateString('nl-NL', { day: 'numeric', month: 'long' }) : '');

/** Of de trein stilstaat, vertrokken is of alleen verwacht wordt, in gewone zinnen. */
function statusRegels(trein) {
    const plek = stationNaam(trein.laatste.station);
    return [
        trein.status === 'staat' && `Staat stil in ${plek}, gemeld om ${trein.staatSinds}`,
        trein.status === 'vertrokken' && `Vertrokken uit ${plek} om ${trein.laatste.tijd}`,
        trein.status === 'verwacht' && 'Verwacht, nog niet gezien',
        trein.verwacht && `Volgens de groep om ${trein.verwacht.tijd} verwacht in ${stationNaam(trein.verwacht.station)}`
    ].filter(Boolean);
}

/** Zeg het erbij als de radar zelf iets invult. */
const koppelingTekst = trein => [
    trein.mogelijk && 'Mogelijk dezelfde trein: geen locnummer om het zeker te weten',
    trein.laatste.richtingVan && `${trein.mogelijk ? 'richting' : 'Richting'} ${trein.laatste.aanname ? 'afgeleid ' : ''}uit de melding van ${trein.laatste.richtingVan}`
].filter(Boolean).join('; ');

/** Boven de volledige analyse: uit welke meldingen die komt, en de weg terug. */
export function radarHerkomstHtml(radar) {
    const regels = [radar.herkomst && `Komt uit ${stationNaam(radar.herkomst)}`, ...radar.status, radar.drift, radar.koppeling].filter(Boolean);
    return `
      <div class="segment segment-waas radar-herkomst">
        <p><strong>Uit de radar</strong> · ${esc(radar.spoor)}${radar.datum ? ` · ${esc(radar.datum)}` : ''}</p>
        ${regels.map(regel => `<p class="radar-status">${esc(regel.charAt(0).toUpperCase() + regel.slice(1))}</p>`).join('')}
        <button type="button" class="btn btn-ghost" data-terug-radar>Terug naar de radar</button>
      </div>`;
}

/** Het antwoord in één zin (platte tekst), uit de verdeling van verdeelTreinen. */
export function radarKernzin({ langs, onderweg, rest = [] }, doelNaam = '') {
    const treinen = n => `${n} ${n === 1 ? 'trein' : 'treinen'}`;
    const vanaf = t => (t.grensmarge?.gespot ? 'op zijn vroegst om' : 'om');
    if (langs.length) {
        const { time, overMinuten, naVertrek, aanname } = langs[0].doorkomst;
        const een = langs.length === 1;
        const begin = `${treinen(langs.length)} ${een ? 'komt' : 'komen'} nog langs ${doelNaam}`;
        if (naVertrek != null) return `${begin}; ${een ? 'die' : 'de eerste'} staat nog in ${stationNaam(langs[0].laatste.station)} en is er ${duurTekst(naVertrek)} na vertrek${aanname ? ', als hij doorrijdt' : ''}.`;
        if (overMinuten < 0) return `${begin}; ${een ? 'die' : 'de eerste'} werd om ${time} verwacht en kan elk moment komen${aanname ? ', als hij doorrijdt' : ''}.`;
        return `${begin}, ${een ? '' : 'de eerste '}${vanaf(langs[0])} ${time}${aanname ? ', als hij doorrijdt' : ''}.`;
    }
    // Zonder richting is er geen route: dan weten we niet of hij nog komt
    const onbekend = rest.filter(t => !t.journey).length;
    const extra = onbekend ? ` Van ${treinen(onbekend)} is de richting onbekend.` : '';
    const wie = onbekend ? 'Geen trein met een bekende route' : 'Geen van deze treinen';
    if (!onderweg.length) return (doelNaam ? `${wie} komt nog langs ${doelNaam}.` : `${wie} is nog onderweg.`) + extra;
    if (doelNaam) return `${wie} komt nog langs ${doelNaam}. Wel onderweg: ${treinen(onderweg.length)}.${extra}`;
    const eerste = onderweg.reduce((a, b) => (b.komend[0].overMinuten < a.komend[0].overMinuten ? b : a));
    const { time, name, naVertrek } = eerste.komend[0];
    if (naVertrek != null) return `${treinen(onderweg.length)} onderweg, ${onderweg.length === 1 ? 'die' : 'de eerste'} staat nog in ${stationNaam(eerste.laatste.station)}.`;
    return `${treinen(onderweg.length)} onderweg, ${onderweg.length === 1 ? '' : 'de eerste '}${vanaf(eerste)} ${time} in ${name}.`;
}

/** De regel met de tijd op het doelstation, bovenaan de kaart. */
function doorkomstHtml({ time, overMinuten, naVertrek, aanname }, naam) {
    const stil = naVertrek != null;
    const wanneer = stil ? 'na vertrek' : overTekst(overMinuten) + (overMinuten < 0 ? ' verwacht, kan later zijn' : '');
    return `<p class="radar-doel"><strong>${esc(stil ? duurTekst(Math.max(1, naVertrek)) : time)}</strong> ${
        stil ? `<span class="countdown">${wanneer}</span> in ${esc(naam)}` : `${esc(naam)} <span class="countdown">${wanneer}</span>`}${
        aanname ? '<br><span class="aanname">als hij doorrijdt; gemeld is een richting vóór dit station</span>' : ''}</p>`;
}

let getoond = null; // { raw, doelCode, geplakt, html } van de radar die nu in beeld staat
let ververser = null;
globalThis.document?.addEventListener('visibilitychange', () => {
    if (!document.hidden) ververs();
});

const openKnop = (container, id) => [...container.querySelectorAll('[data-trein]')].find(knop => knop.dataset.trein === id);

/** De trein uit de radar die nu in beeld staat, met de stand van dit moment; anders undefined. */
export function radarTrein(id) {
    return getoond ? analyseRadar(getoond.raw, new Date(), getoond.geplakt).find(t => t.id === id) : undefined;
}

/** Terug bij de trein waarvan de analyse open stond: in beeld en met de focus erop. */
export function toonRadarTrein(trein) {
    if (!trein || !getoond) return false;
    // Kwam er een oudere melding bij, dan is de trein nog te vinden op zijn laatste
    const nu = analyseRadar(getoond.raw, new Date(), getoond.geplakt);
    const zelfde = nu.find(t => t.id === trein.id) || nu.find(t => t.laatsteId === trein.laatsteId);
    const knop = zelfde && openKnop(document.getElementById('radar-output'), zelfde.id);
    if (!knop) return false;
    const rest = knop.closest('details');
    if (rest) rest.open = true;
    knop.closest('.radar-kaart').scrollIntoView({ block: 'center' });
    knop.focus({ preventScroll: true });
    return true;
}

/** Nieuwe inhoud, waarbij een opengeklapt blok open blijft en de focus op zijn plek. */
function zetHtml(container, html) {
    const open = container.querySelector('.radar-rest')?.open;
    const gefocust = container.contains(document.activeElement) ? document.activeElement.dataset.trein : null;
    container.innerHTML = html;
    const rest = container.querySelector('.radar-rest');
    if (open && rest) rest.open = true;
    if (!gefocust) return;
    const knop = openKnop(container, gefocust), dicht = knop?.closest('details:not([open])');
    (dicht ? dicht.querySelector('summary') : knop)?.focus({ preventScroll: true });
}

/** Rekent de radar opnieuw uit voor het huidige moment, en past het scherm alleen aan als er iets verandert. */
function ververs() {
    const container = document.getElementById('radar-output');
    if (!container || !getoond || document.hidden) return;
    const html = radarHtml(getoond.raw, getoond.doelCode, new Date(), getoond.geplakt);
    if (html === getoond.html) return;
    getoond.html = html;
    // Stil bijwerken: niet voorlezen en niet opnieuw laten infaden
    container.classList.add('ververst');
    zetHtml(container, html);
}

export function renderRadar(raw, doelCode = null) {
    const container = document.getElementById('radar-output');
    if (!container) return;
    clearInterval(ververser);
    const doelTekst = document.getElementById('radar-doelstation');
    if (doelTekst) doelTekst.textContent = doelCode ? stationNaam(doelCode) : 'nog niet gekozen';
    container.classList.remove('ververst');
    if (!raw || !raw.trim()) {
        container.innerHTML = '<p class="muted">Plak een stuk groepschat en tik op Analyseer groep.</p>';
        getoond = null;
        meld('radar-status', '');
        return;
    }

    const nu = new Date();
    const geplakt = getoond?.raw === raw ? getoond.geplakt : nu;
    const html = radarHtml(raw, doelCode, nu, geplakt);
    getoond = { raw, doelCode, geplakt, html };
    zetHtml(container, html);
    meld('radar-status', container.querySelector('.kernzin, .muted')?.textContent);
    ververser = setInterval(ververs, 30000);
}

/** Dezelfde doorkomst als in de volledige analyse: in het waarschijnlijkste gat (gat.js). */
function metGat(trein, doelCode, nu) {
    if (!trein.journey || trein.status === 'staat') return trein;
    const basis = radarAnalyse(trein, nu), analyse = inGat(basis, doelCode, { nu });
    return analyse === basis ? trein : { ...trein, ...projectTrain({ ...trein, rit: { ...trein.rit, journey: analyse.journey } }, nu) };
}

/** Een aankondiging is geen waarneming, ook niet als het bericht gewoon een tijd in de toekomst noemt. */
export const isGezien = (analysis, nu) => !analysis.radar?.verwacht && leesStatus(analysis.parsedMessage?.originalMessage || '') !== 'verwacht'
    && analysis.journey[0].finalTime - nu <= 5 * 60000;

// Geeft de actuele tijden voor (reis, index) als de app ze heeft; zie zetLiveBron
let liveBron = () => null;
export const zetLiveBron = bron => { liveBron = bron; };

// De verschuiving die in beeld staat: overal anders in de app moet dezelfde minuut staan
let inBeeld = null;
const reisSleutel = (journey, index) => `${+journey[index].finalTime}|${journey.map(s => s.code).join()}`;
export const onthoudGat = (basis, doelCode, minuten) => {
    inBeeld = { sleutel: reisSleutel(basis.journey, vindDoel(basis, doelCode).index), minuten };
};

/** De analyse zoals hij op het scherm komt, ook op de radar: de doorkomst in het waarschijnlijkste gat. */
export function inGat(basis, doelCode, { nu = new Date() } = {}) {
    if (!getState().reizigers || basis.naVertrek) return basis;
    const { index } = vindDoel(basis, doelCode);
    const gezien = isGezien(basis, nu) && (basis.radar || leesStatus(basis.parsedMessage?.originalMessage || '') !== 'staat');
    const vast = inBeeld?.sleutel === reisSleutel(basis.journey, index) ? inBeeld.minuten : null;
    return werkPadenBij(naarGat(basis, index, { gezien, vast, live: liveBron(basis.journey, index) }));
}

/** De hele radar als HTML, voor het moment `nu`. */
export function radarHtml(raw, doelCode, nu, geplakt = nu) {
    const doelNaam = doelCode ? stationNaam(doelCode) : '';
    const treinen = analyseRadar(raw, nu, geplakt).map(trein => metGat(trein, doelCode, nu));
    if (!treinen.length) return '<p class="muted">Geen treinen herkend in de geplakte tekst.</p>';

    const kaart = trein => {
        const titelDelen = [
            trein.vervoerder,
            trein.locomotive || trein.stock || 'tractie onbekend',
            trein.cargoRaw || (trein.cargo ? `${trein.cargo}trein` : null)
        ].filter(Boolean);

        const doel = trein.laatste.parsed.routeCodes.length > 1
            ? ` ri ${shortCode(trein.laatste.parsed.routeCodes[trein.laatste.parsed.routeCodes.length - 1])}` : '';
        const meldingen = trein.observaties.length === 1
            ? '1 melding' : `${trein.observaties.length} meldingen`;
        const drift = driftTekst(trein);

        const padTekst = radarPadTekst(trein.pad);
        const padHtml = padTekst
            ? ` · <span class="radar-pad${radarPadZwak(trein.pad) ? ' radar-pad-zwak' : ''}" title="${esc(trein.pad.naam)}">${esc(padTekst)}</span>`
            : '';
        const datum = datumTekst(trein, nu);

        const koppeling = koppelingTekst(trein);

        const werk = trein.journey ? werkzaamhedenOpRoute(trein.journey) : [];
        const werkHtml = werk.length
            ? `<div class="radar-werkzaamheden">${icoon('letop')}${esc(werk[0].titel)} — omleiding of uitval waarschijnlijk</div>`
            : '';

        let komendHtml;
        if (!trein.journey) {
            komendHtml = '<p class="muted">Geen route te bepalen (richting onbekend).</p>';
        } else if (!trein.komend.length) {
            komendHtml = trein.doorkomst ? '' : '<p class="muted">Waarschijnlijk al aangekomen of gepasseerd.</p>';
        } else {
            komendHtml = `<ul class="radar-komend">${trein.komend.map(s => `
                <li>${s.naVertrek == null ? `<span class="radar-tijd">${s.time}</span> ` : ''}${esc(s.name)}
                    <span class="countdown">${s.naVertrek == null ? overTekst(s.overMinuten) : `${duurTekst(Math.max(1, s.naVertrek))} na vertrek`}</span></li>`).join('')}
            </ul>`;
            if (trein.grensmarge) {
                const naam = getStationByCode(trein.grensmarge.code)?.name_long || trein.grensmarge.code;
                komendHtml += `<p class="route-notitie">${esc(grensmargeTekst(trein.grensmarge, naam))}</p>`;
            }
        }

        return `
          <div class="segment segment-wit radar-kaart">
            <div class="radar-titel"><strong>${esc(titelDelen.join(' · '))}</strong>${esc(doel)}</div>
            ${trein.doorkomst ? doorkomstHtml(trein.doorkomst, doelNaam) : ''}
            ${statusRegels(trein).map(regel => `<div class="radar-status">${esc(regel)}</div>`).join('')}
            <div class="radar-meta">${meldingen}${datum ? ` · ${datum}` : ''}${drift ? ` · ${esc(drift)}` : ''}${padHtml}</div>
            <div class="radar-spoor">${esc(spoorTekst(trein))}</div>
            ${koppeling ? `<p class="route-notitie">${esc(koppeling)}</p>` : ''}
            ${werkHtml}
            ${komendHtml}
            ${trein.journey ? `<button type="button" class="btn btn-ghost radar-open" data-trein="${esc(trein.id)}">Volledige analyse<span class="alleen-voorlezen"> van ${esc(titelDelen.join(' '))}</span></button>` : ''}
          </div>`;
    };

    const verdeling = verdeelTreinen(treinen, doelCode, nu);
    const { langs, onderweg, rest } = verdeling;
    const groep = (titel, lijst) => (lijst.length
        ? `<h2 class="radar-groep">${esc(titel)}</h2>${lijst.map(kaart).join('')}` : '');
    return `<p class="kernzin">${esc(radarKernzin(verdeling, doelNaam))}</p>`
        + groep(`Komt nog langs ${doelNaam}`, langs)
        + groep(doelCode ? 'Andere treinen onderweg' : 'Onderweg', onderweg)
        + (rest.length ? `<details class="radar-rest uitklap">
            <summary><h2 class="radar-groep">Al voorbij of zonder route (${rest.length})</h2></summary>
            ${rest.map(kaart).join('')}</details>` : '');
}
