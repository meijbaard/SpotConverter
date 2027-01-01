// bord.js — verwachtingsbord zonder DOM: welke vaste treinen rijden vandaag
// doorgaans, welke daarvan nu, en welk werk aan het spoor raakt hun route.
import { findFullTrajectory } from './routing.js';

/** Weekdagen in de volgorde van `kans` in treinpatronen.json. */
export const WEEKDAGEN = ['maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag', 'zondag'];

// Vanaf deze kans (% van die weekdagen gezien) staat een trein op het bord, en vanaf
// de tweede rijdt hij 'doorgaans'. Niet elke trein wordt gespot, dus 50% is al veel.
const KANS_BORD = 25;
const KANS_DOORGAANS = 50;

const minuten = hhmm => { const [u, m] = hhmm.split(':').map(Number); return u * 60 + m; };

/** Ligt het tijdstip (minuten na middernacht) in het venster? Mag over middernacht lopen. */
function inVenster({ van, tot }, nu) {
    const a = minuten(van), b = minuten(tot);
    return a <= b ? nu >= a && nu <= b : nu >= a || nu <= b;
}

/** De vaste treinen van vandaag, op begintijd; `nu` zegt of hun tijdvak loopt. */
export function verwachtVandaag(patronen, nu = new Date()) {
    const dag = (nu.getDay() + 6) % 7;
    const klok = nu.getHours() * 60 + nu.getMinutes();
    return Object.values(patronen || {})
        .filter(p => p?.name && p.kans?.[dag] >= KANS_BORD)
        .map(p => {
            const vensters = [...(p.vensters || [])].sort((a, b) => minuten(a.van) - minuten(b.van));
            return {
                ...p, vensters, kansVandaag: p.kans[dag],
                nu: vensters.some(v => inVenster(v, klok)),
                volgende: vensters.find(v => minuten(v.van) > klok)?.van || null
            };
        })
        .sort((a, b) => minuten(a.vensters[0]?.van || '23:59') - minuten(b.vensters[0]?.van || '23:59')
            || b.kansVandaag - a.kansVandaag);
}

/** De dagen waarop een trein geregeld rijdt, meest kansrijke eerst: [[dag, kans], …]. */
export const besteDagen = patroon => WEEKDAGEN.map((dag, i) => [dag, patroon.kans?.[i] || 0])
    .filter(([, kans]) => kans >= KANS_BORD).sort((a, b) => b[1] - a[1]);

const opsomming = namen => (namen.length < 2 ? namen.join('') : `${namen.slice(0, -1).join(', ')} en ${namen.at(-1)}`);

/** Het antwoord in één of twee zinnen (platte tekst). */
export function bordKernzin(verwacht) {
    if (!verwacht.length) return 'Voor vandaag zijn geen vaste treinen bekend.';
    const vast = verwacht.filter(p => p.kansVandaag >= KANS_DOORGAANS).length, rest = verwacht.length - vast;
    const treinen = n => `${n} vaste ${n === 1 ? 'trein' : 'treinen'}`;
    const begin = !vast ? `Vandaag ${rest === 1 ? 'rijdt' : 'rijden'} misschien ${treinen(rest)}.`
        : `Vandaag ${vast === 1 ? 'rijdt' : 'rijden'} doorgaans ${treinen(vast)}${rest ? `, en misschien nog ${rest}` : ''}.`;
    const lopend = verwacht.filter(p => p.nu).map(p => p.name);
    if (lopend.length) return `${begin} Nu mogelijk onderweg: ${opsomming(lopend)}.`;
    const straks = verwacht.filter(p => p.volgende).sort((a, b) => minuten(a.volgende) - minuten(b.volgende));
    if (straks.length) {
        const eerste = straks.filter(p => p.volgende === straks[0].volgende).map(p => p.name);
        return `${begin} Vanaf ${straks[0].volgende}: ${opsomming(eerste)}.`;
    }
    return verwacht.some(p => p.vensters.length) ? `${begin} Hun gebruikelijke tijden zijn voor vandaag voorbij.` : begin;
}

/**
 * Werkzaamheden van vandaag die de route van een verwachte trein raken, met
 * de namen van die treinen in `treinen`. Net als bij een spot tellen pas twee
 * stations: een randstation van het werkgebied zegt nog niets.
 */
export function werkOpBord(werkzaamheden, verwacht, nu = new Date()) {
    const begin = new Date(nu); begin.setHours(0, 0, 0, 0);
    const eind = new Date(nu); eind.setHours(23, 59, 59, 0);
    const vandaag = (werkzaamheden || []).filter(w =>
        (!w.van || new Date(w.van) <= eind) && (!w.tot || new Date(w.tot) >= begin));
    if (!vandaag.length) return [];
    const routes = verwacht.map(p => ({
        naam: p.name, codes: new Set(findFullTrajectory(p.commonRouteCodes || [])?.stations || p.commonRouteCodes)
    }));
    return vandaag.map(w => ({
        ...w, treinen: routes.filter(r => (w.stations || []).filter(c => r.codes.has(c)).length >= 2).map(r => r.naam)
    })).filter(w => w.treinen.length);
}
