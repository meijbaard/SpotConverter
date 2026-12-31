// richting.js — schat de rijrichting van een spot met maar één station
// ("11:20 Dv RTB 193 515 met pcc") uit station, tijd, dag, vervoerder en
// lading. De kennis staat in richtingkennis.json: alleen aantallen, gemaakt
// door chatmining/eenstation.mjs. Een te onzekere schatting wordt niet getoond.

import { getState } from './state.js';
import { analyzeTrajectory, spotMoment } from './routing.js';

/** Onder deze zekerheid blijft het bij "maar één station herkend". */
export const MIN_ZEKERHEID = 0.8;

const AS = 'Bentheimroute';
const GOOI = 'Gooilijn-';

/** Kenmerken waaruit de richting geschat wordt; weekdag 0 = maandag. */
export function kenmerken({ station, tijdMin, weekdag, parsed }) {
    const blok = Math.floor(tijdMin / 180);
    const lading = (parsed.cargoRaw || parsed.cargo || '').toLowerCase();
    const uit = [`station:${station}`, `pad:${station}|${Math.floor((tijdMin % 60) / 5)}`,
        `uur:${blok}`, `weekend:${weekdag >= 5}`];
    if (parsed.carrier) uit.push(`vervoerder:${parsed.carrier}`);
    if (parsed.llt) uit.push('llt');
    if (parsed.belading) uit.push(`belading:${parsed.belading}`);
    if (lading) uit.push(`lading:${lading}`, `lading-uur:${lading}|${blok}`, `lading-dag:${lading}|${weekdag}`);
    return uit;
}

/**
 * Naive Bayes: de klasse met de hoogste kans volgens de getelde kenmerken.
 * totaal = { klasse: aantal }, telling = { kenmerk: { klasse: aantal } }.
 */
export function schat({ totaal, telling }, lijst) {
    const klassen = Object.keys(totaal);
    const score = klassen.map(k => Math.log(totaal[k] + 1));
    for (const naam of lijst) {
        const t = telling[naam];
        if (!t) continue;
        klassen.forEach((k, i) => { score[i] += Math.log(((t[k] || 0) + 1) / (totaal[k] + 2)); });
    }
    const hoogste = Math.max(...score);
    const som = score.reduce((s, x) => s + Math.exp(x - hoogste), 0);
    return { klasse: klassen[score.indexOf(hoogste)], kans: 1 / som };
}

/** Mogelijke vervolgcodes in de geschatte richting; de eerste die een route geeft wint. */
function vervolgen(station, richting) {
    const { trajectories } = getState();
    const as = trajectories[AS] || [];
    const i = as.indexOf(station);
    if (richting === 'oost') {
        const grens = as.indexOf('BH');
        const doel = i !== -1 && i <= grens ? as[0] : 'BH';
        return doel === station ? [] : [{ code: doel }];
    }
    // Westwaarts: eerst de bestemming uit extrapolatie.json; anders niet verder
    // dan Amersfoort, waar de routes uit elkaar lopen
    if (i !== -1 && i < as.length - 1) {
        return [{ code: as[i + 1], metBestemming: true }, { code: as[as.length - 1] }];
    }
    return Object.keys(trajectories).filter(naam => naam.startsWith(GOOI)).map(naam => {
        const route = trajectories[naam];
        const j = route.indexOf(station);
        return j === -1 || j === route.length - 1 ? null : { code: route[j + 1], metBestemming: true };
    }).filter(Boolean);
}

/** De route vanaf het ene station in de gegeven richting, of null. */
function routeInRichting(parsed, richting, opties) {
    const station = parsed.routeCodes[0];
    for (const { code, metBestemming } of vervolgen(station, richting)) {
        const poging = analyzeTrajectory(
            { ...parsed, routeCodes: [station, code], extrapolate: !!metBestemming }, opties);
        if (!poging.journey || (metBestemming && !poging.doorgetrokkenNaar)) continue;
        // Het bericht zelf blijft zoals het was: dit station staat er niet in
        return { ...poging, parsedMessage: parsed };
    }
    return null;
}

/**
 * Als analyzeTrajectory, maar een treinspot met één station op de
 * Bentheimroute of Gooilijn krijgt een geschatte richting als die zeker genoeg
 * is. Het resultaat heeft dan richtingSchatting { richting, goed }, met goed =
 * het gemeten aandeel juiste schattingen bij deze zekerheid. Bij "ri NL" of
 * "ri Duitsland" staat de richting er wel, en volgt de route daaruit.
 */
export function analyseerSpot(parsed, opties = {}) {
    const analyse = analyzeTrajectory(parsed, opties);
    if (analyse.reden === 'een-station' && parsed.richtingLand && parsed.routeCodes.length === 1
        && !parsed.plekken?.alleenDoel) { // "13:07 ri NL": NL is de richting, niet de spotplek
        // De richting staat in het bericht, alleen zonder station: niets te schatten
        return routeInRichting(parsed, parsed.richtingLand.richting, opties) || analyse;
    }
    const model = getState().richtingkennis;
    const codes = [...new Set(parsed.routeCodes)];
    if (analyse.reden !== 'een-station' || !model || codes.length !== 1 || parsed.stock) return analyse;
    // Staat er wel "ri", dan is het ene station misschien juist het doel, of is
    // de gemelde richting niet herkend: dan niet over het bericht heen gokken
    if (parsed.hasDirectionMarker || parsed.plekken?.alleenDoel || parsed.plekken?.onbekend?.naSpotplek) return analyse;
    if (!(parsed.locomotive || parsed.carrier || parsed.cargo || parsed.llt)) return analyse;

    const { nu = new Date(), spotDatum = null } = opties || {};
    const moment = spotMoment(parsed.timestamp, nu, spotDatum);
    const { klasse, kans } = schat(model, kenmerken({
        station: codes[0], parsed, weekdag: (moment.getDay() + 6) % 7,
        tijdMin: moment.getHours() * 60 + moment.getMinutes()
    }));
    if (kans < MIN_ZEKERHEID) return analyse;
    const band = [...(model.gemeten || [])].reverse().find(b => kans >= b.vanaf);
    if (!band) return analyse;

    const { trajectories } = getState();
    const opAs = Object.keys(trajectories).some(n => (n === AS || n.startsWith(GOOI)) && trajectories[n].includes(codes[0]));
    if (!opAs) return analyse;

    const route = routeInRichting(parsed, klasse, opties);
    return route ? { ...route, richtingSchatting: { richting: klasse, goed: band.goed } } : analyse;
}
