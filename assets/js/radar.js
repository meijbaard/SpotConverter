// radar.js — groepsradar: plak meerdere spotberichten (of een stuk groepschat)
// en zie welke treinen er nu onderweg zijn. De radar herkent dat meerdere
// meldingen bij dezelfde trein horen (locnummer, of vervoerder + lading binnen
// een tijdvenster), neemt de laatste waarneming als anker en projecteert de
// verwachte doorkomsten vanaf dat punt.

import { icoon } from './iconen.js';
import { parseMessage } from './parser.js';
import { analyzeTrajectory, spotMoment, werkzaamhedenOpRoute } from './routing.js';
import { getStationByCode } from './state.js';
import { shortCode, grensmargeTekst } from './message.js';
import { padLabel } from './paden.js';
import { analyseerSpot } from './richting.js';
import { escHtml as esc, overTekst, stationNaam } from './weergave.js';

// WhatsApp-exportkop: [29-08-2026, 11:55:35] Naam: bericht  (seconden optioneel)
const HEADER_RE = /\[(\d{1,2})-(\d{1,2})-(\d{2,4}),?\s+(\d{1,2}):(\d{2})(?::\d{2})?\]\s*[^:\n]*:\s*/g;

// Voegwoorden aan het begin van een regel zijn nooit een stationscode ("En lte ...")
const REGEL_PREFIX = /^(en|ook|daarna|verder|nu|net)\s+/i;

/**
 * Knipt geplakte tekst in losse groepsberichten. Met WhatsApp-koppen wordt de
 * verzendmoment meegenomen (datum, en terugvaltijd); zonder koppen telt elke niet-lege
 * regelgroep als één bericht.
 */
export function splitChat(raw) {
    const messages = [];
    HEADER_RE.lastIndex = 0;
    const headers = [...raw.matchAll(HEADER_RE)];
    if (headers.length) {
        headers.forEach((h, i) => {
            const start = h.index + h[0].length;
            const end = i + 1 < headers.length ? headers[i + 1].index : raw.length;
            const jaar = Number(h[3]) < 100 ? 2000 + Number(h[3]) : Number(h[3]);
            messages.push({
                verzonden: new Date(jaar, Number(h[2]) - 1, Number(h[1]), Number(h[4]), Number(h[5])),
                verzendTijd: `${h[4].padStart(2, '0')}:${h[5]}`,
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
    const berichten = splitChat(raw);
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
 * Haalt treinwaarnemingen uit de berichten. Eén bericht kan meerdere treinen
 * bevatten ("Dvge 11:22 / RTB 193 515 ri Zp / RTB 193xxx met pcc ri Spa"):
 * een kopregel met station+tijd geldt dan als context voor de vervolgregels.
 */
export function extractObservations(raw, nu = new Date()) {
    const observaties = [];
    for (const msg of splitChat(raw)) {
        const waarneming = p => ({ parsed: p, tijd: p.timestamp, moment: momentVan(p.timestamp, msg.verzonden, nu), station: p.routeCodes[0] });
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

function locSleutel(locomotive) {
    if (!locomotive) return null;
    const eerste = locomotive.split('+')[0].replace(/[^0-9x]/gi, '').toLowerCase();
    return eerste.includes('x') || eerste.length < 5 ? null : eerste;
}

const vervoerderNorm = c => (c === 'RTBC' ? 'RTB' : c);

function isShuttleNaam(cargoRaw) {
    return cargoRaw ? /shuttle$|^uc /i.test(cargoRaw) : false;
}

/**
 * Groepeert waarnemingen tot treinen. Zelfde locnummer = zelfde trein (tot 6
 * uur ertussen); zonder bruikbaar locnummer ("193 xxx") telt dezelfde
 * vervoerder met dezelfde lading binnen 90 minuten als dezelfde trein. Twee
 * verschillende shuttlenamen worden nooit samengevoegd.
 */
export function groupTrains(observaties) {
    const treinen = [];
    for (const obs of observaties) {
        const p = obs.parsed;
        const sleutel = locSleutel(p.locomotive);
        const vervoerder = vervoerderNorm(p.carrier);

        const kandidaat = treinen.find(trein => {
            const verschil = minutenTussen(trein.laatste.moment, obs.moment);
            if (verschil < 0 || verschil > 360) return false;
            if (sleutel && trein.locSleutel) return sleutel === trein.locSleutel;
            if (verschil > 90) return false;
            if (!vervoerder || !trein.vervoerder || vervoerder !== trein.vervoerder) return false;
            if (!p.cargo || !trein.cargo || p.cargo !== trein.cargo) return false;
            // Twee expliciet verschillende shuttlenamen: andere trein
            if (isShuttleNaam(p.cargoRaw) && isShuttleNaam(trein.cargoRaw)
                && p.cargoRaw.toLowerCase() !== trein.cargoRaw.toLowerCase()) return false;
            return true;
        });

        if (kandidaat) {
            kandidaat.observaties.push(obs);
            kandidaat.laatste = obs;
            if (sleutel && !kandidaat.locSleutel) {
                kandidaat.locSleutel = sleutel;
                kandidaat.locomotive = p.locomotive;
            }
            if (isShuttleNaam(p.cargoRaw) || (!kandidaat.cargoRaw && p.cargoRaw)) {
                kandidaat.cargoRaw = p.cargoRaw;
            }
            if (!kandidaat.vervoerder && vervoerder) kandidaat.vervoerder = vervoerder;
        } else {
            treinen.push({
                observaties: [obs],
                laatste: obs,
                locSleutel: sleutel,
                locomotive: p.locomotive,
                vervoerder,
                cargo: p.cargo,
                cargoRaw: p.cargoRaw,
                stock: p.stock
            });
        }
    }
    return treinen;
}

/**
 * Projecteert een trein vanaf de laatste waarneming: route + verwachte
 * doorkomsten, plus (bij meerdere meldingen) de afwijking van het model.
 * `pad` is het padprofiel-pad van de laatste melding (null buiten een profiel).
 */
export function projectTrain(trein, nu = new Date()) {
    // 'ri NL' noemt geen station, maar daar hoort wel een route bij
    const { parsed, moment } = trein.laatste;
    const analysis = (parsed.richtingLand ? analyseerSpot : analyzeTrajectory)(parsed, { nu, spotDatum: moment });
    const journey = analysis.journey;

    // Afwijking t.o.v. het model: waar had de vórige waarneming de trein nu voorspeld?
    let driftMinuten = null;
    if (trein.observaties.length >= 2 && journey) {
        const vorige = trein.observaties[trein.observaties.length - 2];
        const modelVanVorige = analyzeTrajectory(vorige.parsed, { nu, spotDatum: vorige.moment }).journey;
        const voorspeld = modelVanVorige?.find(s => s.code === trein.laatste.station);
        if (voorspeld) {
            driftMinuten = minutenTussen(voorspeld.finalTime, trein.laatste.moment);
        }
    }

    const komend = (journey || [])
        .slice(1)
        .filter(s => s.finalTime > nu)
        .slice(0, 5)
        .map(s => ({
            code: s.code,
            name: s.name,
            time: s.time,
            overMinuten: Math.round((s.finalTime - nu) / 60000),
            viaPad: s.viaPad,
            pad: s.pad || null
        }));

    const pad = journey?.[0]?.pad || null;
    return { journey, komend, driftMinuten, pad, grensmarge: analysis.grensmarge || null, doorgetrokkenNaar: analysis.doorgetrokkenNaar || null, gemeldVia: analysis.gemeldVia || null };
}

// Zo lang na de verwachte tijd kan een trein nog komen: treinen zijn vaker later
// dan berekend dan eerder (chatmining/backtest.mjs)
const RESPIJT_MIN = 15;

/**
 * De doorkomst op het doelstation, als de trein daar nog langs kan komen:
 * { time, overMinuten, aanname } of null. overMinuten is negatief als hij er al had
 * moeten zijn. aanname: het doel ligt voorbij de gemelde richting, op het stuk
 * dat de app zelf heeft doorgetrokken.
 */
export function doorkomstOpDoel(trein, doelCode, nu = new Date()) {
    const { journey, grensmarge } = trein;
    const i = doelCode && journey ? journey.findIndex((s, n) => n > 0 && s.code === doelCode) : -1;
    if (i < 1) return null;
    const overMinuten = Math.round((journey[i].finalTime - nu) / 60000);
    if (overMinuten < -Math.max(RESPIJT_MIN, grensmarge?.kwart || grensmarge?.later || 0)) return null;
    const gemeld = journey.findIndex((s, n) => n > 0 && s.code === (trein.gemeldVia || trein.laatste.parsed.routeCodes.at(-1)));
    return { time: journey[i].time, overMinuten, aanname: !!trein.doorgetrokkenNaar && i > gemeld };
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
    return treinen.map(trein => ({ ...trein, ...projectTrain(trein, nu) }));
}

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

/** Het antwoord in één zin (platte tekst), uit de verdeling van verdeelTreinen. */
export function radarKernzin({ langs, onderweg, rest = [] }, doelNaam = '') {
    const treinen = n => `${n} ${n === 1 ? 'trein' : 'treinen'}`;
    const vanaf = t => (t.grensmarge?.gespot ? 'op zijn vroegst om' : 'om');
    if (langs.length) {
        const { time, overMinuten, aanname } = langs[0].doorkomst;
        const een = langs.length === 1;
        const begin = `${treinen(langs.length)} ${een ? 'komt' : 'komen'} nog langs ${doelNaam}`;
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
    const { time, name } = eerste.komend[0];
    return `${treinen(onderweg.length)} onderweg, ${onderweg.length === 1 ? '' : 'de eerste '}${vanaf(eerste)} ${time} in ${name}.`;
}

/** De regel met de tijd op het doelstation, bovenaan de kaart. */
function doorkomstHtml({ time, overMinuten, aanname }, naam) {
    const wanneer = overTekst(overMinuten) + (overMinuten < 0 ? ' verwacht, kan later zijn' : '');
    return `<p class="radar-doel"><strong>${esc(time)}</strong> ${esc(naam)} <span class="countdown">${wanneer}</span>${
        aanname ? '<br><span class="aanname">als hij doorrijdt; gemeld is een richting vóór dit station</span>' : ''}</p>`;
}

let getoond = null; // { raw, doelCode, geplakt, html } van de radar die nu in beeld staat
let ververser = null;
globalThis.document?.addEventListener('visibilitychange', () => {
    if (!document.hidden) ververs();
});

/** Nieuwe inhoud, waarbij een opengeklapt blok open blijft. */
function zetHtml(container, html) {
    const open = container.querySelector('.radar-rest')?.open;
    container.innerHTML = html;
    const rest = container.querySelector('.radar-rest');
    if (open && rest) rest.open = true;
}

/** Rekent de radar opnieuw uit voor het huidige moment, en past het scherm alleen aan als er iets verandert. */
function ververs() {
    const container = document.getElementById('radar-output');
    if (!container || !getoond || document.hidden) return;
    const html = radarHtml(getoond.raw, getoond.doelCode, new Date(), getoond.geplakt);
    if (html === getoond.html) return;
    getoond.html = html;
    // Stil bijwerken: niet voorlezen en niet opnieuw laten infaden
    container.setAttribute('aria-live', 'off');
    container.classList.add('ververst');
    zetHtml(container, html);
}

export function renderRadar(raw, doelCode = null) {
    const container = document.getElementById('radar-output');
    if (!container) return;
    clearInterval(ververser);
    const doelTekst = document.getElementById('radar-doelstation');
    if (doelTekst) doelTekst.textContent = doelCode ? stationNaam(doelCode) : 'nog niet gekozen';
    container.setAttribute('aria-live', 'polite');
    container.classList.remove('ververst');
    if (!raw || !raw.trim()) {
        container.innerHTML = '<p class="muted">Plak een stuk groepschat (meerdere berichten mag) en tik Analyseer.</p>';
        getoond = null;
        return;
    }

    const nu = new Date();
    const geplakt = getoond?.raw === raw ? getoond.geplakt : nu;
    const html = radarHtml(raw, doelCode, nu, geplakt);
    getoond = { raw, doelCode, geplakt, html };
    zetHtml(container, html);
    ververser = setInterval(ververs, 30000);
}

/** De hele radar als HTML, voor het moment `nu`. */
export function radarHtml(raw, doelCode, nu, geplakt = nu) {
    const doelNaam = doelCode ? stationNaam(doelCode) : '';
    const treinen = analyseRadar(raw, nu, geplakt);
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
        const drift = (trein.driftMinuten !== null && Math.abs(trein.driftMinuten) >= 3)
            ? ` · loopt ${trein.driftMinuten > 0 ? '+' : ''}${trein.driftMinuten} min op het model` : '';

        const padTekst = radarPadTekst(trein.pad);
        const padHtml = padTekst
            ? ` · <span class="radar-pad${radarPadZwak(trein.pad) ? ' radar-pad-zwak' : ''}" title="${esc(trein.pad.naam)}">${esc(padTekst)}</span>`
            : '';
        // Een ouder stuk chat: zeg van welke dag, want de tijden hebben geen datum
        const oud = nu - trein.laatste.moment > 12 * 3600000
            ? ` · ${trein.laatste.moment.toLocaleDateString('nl-NL', { day: 'numeric', month: 'long' })}` : '';

        const spoor = trein.observaties
            .map(o => `${o.tijd} ${shortCode(o.station)}`)
            .join(' → ');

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
                <li><span class="radar-tijd">${s.time}</span> ${esc(s.name)}
                    <span class="countdown">${overTekst(s.overMinuten)}</span></li>`).join('')}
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
            <div class="radar-meta">${meldingen}${oud}${drift ? esc(drift) : ''}${padHtml}</div>
            <div class="radar-spoor">${esc(spoor)}</div>
            ${werkHtml}
            ${komendHtml}
          </div>`;
    };

    const verdeling = verdeelTreinen(treinen, doelCode, nu);
    const { langs, onderweg, rest } = verdeling;
    const groep = (titel, lijst) => (lijst.length
        ? `<h3 class="radar-groep">${esc(titel)}</h3>${lijst.map(kaart).join('')}` : '');
    return `<p class="kernzin">${esc(radarKernzin(verdeling, doelNaam))}</p>`
        + groep(`Komt nog langs ${doelNaam}`, langs)
        + groep(doelCode ? 'Andere treinen onderweg' : 'Onderweg', onderweg)
        + (rest.length ? `<details class="radar-rest uitklap">
            <summary><h3 class="radar-groep">Al voorbij of zonder route (${rest.length})</h3></summary>
            ${rest.map(kaart).join('')}</details>` : '');
}
