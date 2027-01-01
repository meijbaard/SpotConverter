// parser.js
import { getState } from './state.js';

// Alle afkortingen, plaatsnamen, vervoerders, locseries en ladingwoorden staan in
// aliassen.json; wat elke lijst betekent staat in dat bestand.
let woordenCache = null;
let woordenBron = null;

/** De lijsten uit aliassen.json, klaar om mee te zoeken; eenmalig opgebouwd per bestand. */
function getWoorden() {
    const a = getState().aliassen || {};
    if (woordenCache && woordenBron === a) return woordenCache;
    const heel = woorden => new RegExp(`\\b(${woorden.join('|') || '(?!)'})\\b`, 'gi');
    const los = woord => new RegExp(`\\b${woord}\\b`, 'i');
    const kaal = lijst => Object.assign(Object.create(null), lijst); // 'constructor' is geen afkorting
    const voorbehoud = a.voorbehoud || {}, loc = a.locseries || {};
    woordenBron = a;
    woordenCache = {
        afkortingen: kaal(a.afkortingen), plaatsen: kaal(a.plaatsen), codes: a.codes || {},
        vervoerders: kaal(a.vervoerders), vervoerderRe: heel(Object.keys(a.vervoerders || {}).map(naam => naam.replaceAll(' ', '\\s+'))),
        // Typenummers uit losse patronen: langste eerst, anders kaapt 18 de series 186/189
        // (E186 942 en BR193 150 mogen aan elkaar)
        locRe: new RegExp(`(?<![A-Za-zÀ-ÿ\\d])(?:BR|E)?(?:(${(loc.patronen || ['(?!)']).join('|')})(?:[\\s\\-.]?(\\d{3}|\\d\\dx|\\dxx|xxx))?(?:er)?`
            + `|(${(loc.metNummer || ['(?!)']).join('|')})[\\s\\-.]?(\\d{3}|\\d\\dx|\\dxx|xxx))\\b`, 'gi'),
        nvr: loc.nvr || {}, series: new Set(loc.naVervoerder || []),
        materieel: (a.materieel || []).map(([patroon, naam]) => [new RegExp(patroon, 'i'), naam]),
        ladingen: Object.entries(a.ladingen || {}).map(([woord, soort]) => [los(woord), woord, soort]),
        stammen: Object.entries(a.ladingstammen || {}).map(([stam, soort]) => [new RegExp(`(?<![A-Za-zÀ-ÿ])${stam}[a-zà-ÿ]*`, 'i'), soort]),
        // een naam, of [patroon, naam] als de groep er een andere naam voor gebruikt
        shuttles: (a.shuttles || []).map(s => (Array.isArray(s) ? [los(s[0]), s[1]] : [los(s), s])),
        unitcargo: Object.entries(a.unitcargo || {}).map(([woord, naam]) => [los(woord), naam]),
        twijfelcodes: new Set(voorbehoud.twijfelcodes), zinswoorden: new Set(voorbehoud.zinswoorden),
        gewoneWoorden: new Set(voorbehoud.gewoneWoorden), hoofdletters: new Set(voorbehoud.hoofdletters),
        veldplaatsen: new Set(voorbehoud.veldplaatsen)
    };
    return woordenCache;
}


// Opzoektabel code -> station, éénmalig opgebouwd per stations-lijst.
// Vervangt het per-bericht compileren van ~1700 regexes; dezelfde
// voorrangsregel als getStationByCode (eerste match in de gesorteerde lijst).
let lookupCache = null;
let lookupSource = null;

function getStationLookup(stations) {
    if (lookupCache && lookupSource === stations) return lookupCache;
    const map = new Map();
    for (const station of stations) {
        if (!station.code) continue;
        const key = station.code.toLowerCase();
        if (!map.has(key)) map.set(key, station);
    }
    lookupCache = map;
    lookupSource = stations;
    return map;
}

// "ri NL" en "ri Duitsland" noemen geen station maar wel een rijrichting. Osnabrück
// ligt voorbij het netwerk: vanaf de Bentheimroute is dat gewoon oostwaarts
const LANDEN = {
    'nl': ['NL', 'west'], 'nederland': ['NL', 'west'],
    'duitsland': ['Duitsland', 'oost'], 'osnabrück': ['Osnabrück', 'oost'], 'osnabruck': ['Osnabrück', 'oost']
};
const LAND_RE = /(?:^|[\s,])(?:ri|ric|richting|>)\.?\s+(nl|nederland|duitsland|osnabr(?:ü|u)ck)(?![\p{L}\d])/iu;

/**
 * De rijrichting uit "ri <land>", als { naam, richting }. Alleen op de
 * Bentheimroute: elders zegt een land niets over oost of west. Voorbij de grens
 * blijft "ri NL" gewoon "ri Bh", dan is dat een echt tweede station.
 */
function landRichting(message, codes) {
    const land = LAND_RE.exec(message)?.[1].toLowerCase();
    if (!land) return null;
    const as = getState().trajectories?.Bentheimroute || [];
    const plek = as.indexOf(codes[0]), grens = as.indexOf('BH');
    const [naam, richting] = LANDEN[land];
    if (plek === -1 || (richting === 'west' && plek < grens)) return null;
    const overige = codes.filter((c, i) => i > 0 && !(richting === 'west' && c === 'BH'));
    return overige.length ? null : { naam, richting };
}

const isRiWoord = tekst => /^(ri|ric|richting|naar)$/i.test(tekst || '');

/**
 * Haalt codes weg die waarschijnlijk geen station zijn. Zo'n code telt alleen
 * mee als doel (na 'ri' of '>'), na 'via' of 'uit', met een streepje aan een
 * ander station vast ("ri Dvge-Ah-Br"), of als er vóór het doel geen andere
 * spotplek staat ("13:08 Br ri Ehv"). Direct vóór een locnummer is het nooit
 * een station ("DB 193 150"), behalve Blerick, geschreven als 'Br'.
 */
function weegTwijfel(matches, message, tokens, { twijfelcodes, zinswoorden }) {
    const plek = new Map(tokens.map((t, i) => [t.index, i]));
    const ri = message.search(/\b(?:ri|ric|richting|naar)\b|>/i);
    const voorRi = m => ri === -1 || m.index < ri;
    const tussen = (a, b) => message.slice(a.index + a.text.length, b.index);

    const oordeel = matches.map(m => {
        const i = plek.get(m.index), token = tokens[i], vorige = tokens[i - 1], volgende = tokens[i + 1];
        const klein = token.text.toLowerCase();
        const zinswoord = zinswoorden.has(klein);
        if (!zinswoord && !twijfelcodes.has(klein)) return 'zeker';
        const naRi = !!vorige && (isRiWoord(vorige.text) || tussen(vorige, token).includes('>'));
        const naastRi = !!volgende && (isRiWoord(volgende.text) || tussen(token, volgende).includes('>'));
        if (naRi) return 'zeker';
        if (zinswoord) return naastRi ? 'misschien' : 'nee';
        const locErna = volgende && /^\s*$/.test(tussen(token, volgende)) && /^(\d{3,}.*|64|cargo)$/i.test(volgende.text);
        if (locErna && token.text !== 'Br') return 'nee';
        if (vorige && /^(via|uit)$/i.test(vorige.text)) return 'zeker';
        const vast = (a, b) => /^\s*[-–/]\s*$/.test(tussen(a, b)) && matches.some(x => x.index === (a === token ? b : a).index);
        if (!locErna && ((vorige && vast(vorige, token)) || (volgende && vast(token, volgende)))) return 'zeker';
        return 'misschien';
    });

    const heeftSpotplek = matches.some((m, i) => oordeel[i] === 'zeker' && voorRi(m));
    let gekozen = -1;
    if (!heeftSpotplek) {
        // De code het dichtst vóór 'ri'; zonder 'ri' de eerste in het bericht
        const kandidaten = matches.map((m, i) => i).filter(i => oordeel[i] === 'misschien' && voorRi(matches[i]));
        gekozen = (ri === -1 ? kandidaten[0] : kandidaten.at(-1)) ?? -1;
    }
    return matches.filter((m, i) => oordeel[i] === 'zeker' || i === gekozen);
}

/**
 * Waar in het bericht de spotplek en de richting staan:
 * - station: { index, eind } van de spotplek (eind na de laatste vermelding als
 *   er maar één station in het bericht staat)
 * - ri: { index, eind } van 'ri', 'naar' of '>'; null als dat vóór de spotplek
 *   staat zonder erbij te horen ("Trein naar huis, 13:07 Bh")
 * - alleenDoel: het eerste station hoort bij 'ri', een spotplek ervoor ontbreekt
 * - onbekend: { index, eind, tekst } van een naam na 'ri' die geen station is;
 *   metVia: er volgt 'via', naSpotplek: 'ri' staat direct achter de spotplek.
 *   Een vervoerder, lading of treinstel na 'ri' is geen verkeerd geschreven naam.
 */
function zoekPlekken(message, tokens, matches, isGeenPlaats) {
    const eerste = matches[0];
    const enig = matches.every(m => m.station === eerste.station);
    const station = eerste ? { index: eerste.index, eind: (enig ? matches.at(-1) : eerste).eind } : null;
    // "Utrecht Centraal", "Hengelo Oost": het tweede woord hoort bij de naam
    if (station) station.eind += message.slice(station.eind).match(/^\s+(?:centraal|cs|oost|west|noord|zuid)(?![\p{L}\p{N}])/iu)?.[0].length || 0;
    const uit = { station, ri: null, alleenDoel: false, onbekend: null };

    const woord = tokens.find(t => /^(ri|ric|richting)$/i.test(t.text)) || tokens.find(t => isRiWoord(t.text));
    let ri = woord ? { index: woord.index, eind: woord.index + woord.text.length } : null;
    if (!ri) {
        // Een pijl met een naam erachter, maar niet het eind van "<Dit bericht is bewerkt>"
        const pijl = [...message.matchAll(/>[ \t]*(?=\p{L})/gu)]
            .find(m => !/<[^<>]*$/.test(message.slice(0, m.index)));
        if (!pijl) return uit;
        ri = { index: pijl.index, eind: pijl.index + 1 };
    }

    // De naam na 'ri', ook met een lidwoord ("het westen", "Den Haag") of een
    // tussenwoord ("Bergen op Zoom", "Hoek van Holland")
    const naam = message.slice(ri.eind).match(/^([\s.:]*)((?:(?:het|de|den|bad|station)\s+)?['’]?\p{L}[\p{L}\p{M}\p{N}'’-]*)/iu);
    let onbekend = null, bijStation = null;
    if (naam) {
        const index = ri.eind + naam[1].length;
        let eind = index + naam[2].length;
        // Hoofdlettergevoelig: "Duitsland op spoor 3" en "Duitsland van RFO" horen niet bij elkaar
        const vervolg = message.slice(eind).match(/^(\s+(?:op|aan|van|am|bij)\s+(?:(?:de|den|het)\s+)?)\p{Lu}[\p{L}\p{M}'’-]*/u);
        if (vervolg && !isGeenPlaats(message.slice(eind + vervolg[1].length))) eind += vervolg[0].length;
        bijStation = matches.find(m => m.index >= index
            && (m.index < eind || !message.slice(eind, m.index).trim())) || null;
        if (!bijStation && !isGeenPlaats(message.slice(index))) {
            onbekend = {
                index, eind, tekst: message.slice(index, eind),
                metVia: /^[\s,(]*via\b/i.test(message.slice(eind)),
                naSpotplek: !!station && !message.slice(station.eind, ri.index).trim()
            };
        }
    }
    if (eerste && ri.index < eerste.index && bijStation !== eerste) return uit;
    return { ...uit, ri, onbekend, alleenDoel: !!eerste && ri.index < eerste.index };
}

/**
 * Andere schrijfwijzen van 'ri' gelijktrekken: r.i., ri:, rtg en een pijl. Even lang
 * als het origineel, zodat de plaatsen in de tekst blijven kloppen.
 */
const gelijkeRichting = tekst => tekst
    .replace(/[→➔➜➝]/g, '>')
    .replace(/\br\.i\.(?=\s)/gi, 'ri  ')
    .replace(/\bri:/gi, 'ri ')
    .replace(/\brtg\b\.?(?=\s+\p{L})/gu, t => 'ri'.padEnd(t.length));

/**
 * De spottijd als 'uu:mm', of null. Uren en minuten zijn gecontroleerd, zodat een
 * locnummer (193.150) nooit een tijd is. Zonder teken ertussen (1307 Hgl) alleen
 * vooraan en niet van 16 tot 19 uur: 1604 en 1829 zijn locs. Met een u erachter altijd.
 */
function leesTijd(message) {
    const m = message.match(/\b([01]?\d|2[0-3])[:.;hu]([0-5]\d)(?=u(?:ur)?\b|\b)/i)
        || message.match(/(?<![\d:.,-])([01]\d|2[0-3])([0-5]\d)(?=\s?u(?:ur)?\b)/i)
        || message.match(/^\s*(0\d|1[0-59]|2[0-3])([0-5]\d)(?=\s+\p{L})/u);
    return m ? `${m[1].padStart(2, '0')}:${m[2]}` : null;
}

const VOOR_RI = /(?:(?<!\p{L})(?:ri|ric|richting|naar)[\s.:]*|>\s*)(?:de\s+|het\s+|bad\s+)?$/iu;
const VOOR_VIA = /(?<!\p{L})via[\s.:]+(?:de\s+|het\s+)?$/iu;
const VOOR_HERKOMST = /(?<!\p{L})(?:uit|vanuit|van)\s+(?:de\s+|het\s+|bad\s+)?$/iu;
const VOOR_PLEK = /(?<!\p{L})(?:in|te|bij|door|langs|nabij|vanaf)\s+(?:bad\s+)?$/iu;
const AANEEN = /^[\s)]*(?:[-–/+&,>]|en|of|(?:en\s+)?(?:dan|daarna|verder))?[\s(]*$/iu;
const TIJD_ERNA = /^[\s,(]*(?:om\s+)?\d{1,2}[:.;hu]\d\d/i;
const TIJD_ERVOOR = /\d{1,2}[:.;hu]\d\d(?:\s*u(?:ur)?)?[\s,:)]*$/i;

/**
 * Geeft elk station zijn rol: spotplek, via, richting, herkomst ("uit Bh") of een
 * terloops genoemd station ("ri Amf, ingehaald in Dv"). Zonder rollen zou alles wat
 * na de spotplek komt een via-punt zijn. Terug komen de stations van de route, in
 * rijvolgorde, en de herkomst. Staat er geen richting bij, dan blijft alles staan.
 */
function verdeelRollen(matches, message) {
    const rollen = [];
    let richtingGezien = false;
    matches.forEach((m, i) => {
        const ervoor = message.slice(0, m.index), vorige = matches[i - 1];
        let rol;
        if (VOOR_RI.test(ervoor)) rol = 'richting';
        else if (VOOR_VIA.test(ervoor)) rol = 'via';
        else if (VOOR_HERKOMST.test(ervoor)) rol = 'herkomst';
        else if (vorige && (m.index < vorige.eind || (rollen[i - 1] !== 'plek' && AANEEN.test(message.slice(vorige.eind, m.index))
            && !TIJD_ERNA.test(message.slice(m.eind))))) rol = rollen[i - 1];
        else rol = richtingGezien ? 'terloops' : 'plek';
        if (rol === 'richting') richtingGezien = true;
        rollen.push(rol);
    });
    const met = rol => matches.filter((m, i) => rollen[i] === rol);
    const richting = met('richting');
    let plek = met('plek'), herkomst = met('herkomst');
    if (!plek.length && richting.length) {
        // "Ri Bh 13:07 Hgl": de spotplek staat achteraan
        plek = met('terloops').filter(m => TIJD_ERVOOR.test(message.slice(0, m.index)) || TIJD_ERNA.test(message.slice(m.eind))
            || VOOR_PLEK.test(message.slice(0, m.index))).slice(0, 1);
    }
    if (!plek.length && herkomst.length) {
        // "Vertrokken uit Bh ri Asd": dan is dat de spotplek
        plek = herkomst.slice(0, 1);
        herkomst = [];
    }
    if (!plek.length && richting.length) return { route: matches, herkomst: [] };
    if (!richting.length) return { route: matches.filter(m => !herkomst.includes(m)), herkomst };
    return { route: [...plek, ...met('via'), ...richting], herkomst, metRichting: true };
}

export function parseMessage(bericht) {
    const message = gelijkeRichting(bericht);
    const parsed = {
        originalMessage: bericht,
        timestamp: null,
        routeCodes: [],
        herkomst: null,            // 'uit Bh': waar de trein vandaan komt, geen deel van de route
        spotLocation: null,
        carrier: null,
        locomotive: null,
        cargo: null,
        cargoRaw: null,            // het letterlijk herkende ladingwoord (voor berichtgeneratie)
        llt: false,                // losse lok
        stock: null,               // herkend treinstel/museummaterieel (Plan V, Mat '54, ...)
        belading: null,            // badl (beladen aan de loc) of ladl (leeg aan de loc), bij containertreinen
        hasDirectionMarker: false,
        richtingLand: null,        // 'ri NL' of 'ri Duitsland': { naam, richting }
        extrapolate: false,
        kopmaken: false,
        plekken: null // waar spotplek en richting in de tekst staan, zie zoekPlekken
    };

    parsed.timestamp = leesTijd(message);

    // Vervoerders zoals de groep ze schrijft; voluit geschreven namen worden
    // naar de gangbare afkorting herleid
    const woorden = getWoorden();
    const carrierMatch = message.match(woorden.vervoerderRe);
    if (carrierMatch) parsed.carrier = woorden.vervoerders[carrierMatch[0].toUpperCase().replace(/\s+/g, ' ')];
    // Los 'DB' is ook Driebergen-Zeist; met een loc of 'Cargo' erachter de vervoerder
    else if (/\bDB[\s-]+(?:cargo\b|\d{3})/i.test(message)) parsed.carrier = 'DBC';

    // Treinstel-/museummaterieel eerst herkennen en uit de tekst halen,
    // anders leest de loc-detectie "Mat '64" als serie 6400
    let messageVoorLoco = message;
    for (const [regex, naam] of woorden.materieel) {
        if (regex.test(message)) {
            parsed.stock = naam;
            messageVoorLoco = messageVoorLoco.replace(regex, '');
            break;
        }
    }

    // Locherkenning: langste typenummers eerst (anders kaapt 18 de series 186/189).
    // Ondersteunt ook NVR-prefixen (6193 190 -> 193 190), onbekende nummers
    // ('193 xxx', '193 3xx', '64xx') en de Duitse schrijfwijze '193er'.
    const locos = [];
    for (const m of messageVoorLoco.matchAll(woorden.locRe)) {
        const serie = woorden.nvr[m[1]] || (m[1] || m[3]).toUpperCase().replace(/\s/g, '').replace('XX', 'xx'); // 'v 100' -> V100, '64XX' -> 64xx
        const nummer = (m[2] || m[4])?.toLowerCase();
        locos.push(nummer ? `${serie} ${nummer}` : serie);
    }
    // Een ICE naast een loc is een andere trein ('wacht op de ICE')
    if (locos.length && parsed.stock === 'ICE') parsed.stock = null;
    if (locos.length) {
        parsed.locomotive = [...new Set(locos)].join(' + ');
        if (/\b(opz|opzending)\b/i.test(message)) {
            parsed.locomotive += ' (opz)';
        }
    }

    // Losse lok (llt) en beladingsstatus (badl/ladl)
    if (/\b(llt|losse\s*lok)\b/i.test(message)) parsed.llt = true;
    const beladingMatch = message.match(/\b(badl|ladl)\b/i);
    if (beladingMatch) parsed.belading = beladingMatch[0].toLowerCase();

    // Lading classificeren (inclusief specifieke shuttlenamen én veelvoorkomende typo's)
    const lading = woorden.ladingen.find(([re]) => re.test(message));
    if (lading) [, parsed.cargoRaw, parsed.cargo] = lading;
    else {
        const stam = woorden.stammen.find(([re]) => re.test(message));
        if (stam) Object.assign(parsed, { cargoRaw: message.match(stam[0])[0].toLowerCase(), cargo: stam[1] });
    }

    // Specifieke shuttlenaam heeft voorrang op generiek 'shuttle' in het gegenereerde bericht
    const shuttle = woorden.shuttles.find(([re]) => re.test(message))?.[1];
    if (shuttle) parsed.cargoRaw = `${shuttle.charAt(0).toUpperCase() + shuttle.slice(1)} shuttle`;
    // Unit-cargotreinen dragen de naam van hun herkomst/bestemming (UC Onnen)
    const uc = woorden.unitcargo.find(([re]) => re.test(message));
    if (uc) parsed.cargoRaw = uc[1];

    if (/(?:^|\s)(ri|ric|richting|-?>)(?:\s|$|\.)/i.test(message)) parsed.hasDirectionMarker = true;
    if (/(?:^|\s)(e\.v\.|ev|en verder)(?=[\s.,;:!?)]|$)/i.test(message)) parsed.extrapolate = true;
    if (/(kopmaken|maakt kop|draait)/i.test(message)) parsed.kopmaken = true;

    let foundMatches = [];
    const stations = getState().stations;
    const lookup = getStationLookup(stations);

    const probeer = (text, index, eind) => {
        const alias = woorden.afkortingen[text.toLowerCase()];
        if (alias && woorden.hoofdletters.has(text.toLowerCase())
            && text !== text.toUpperCase() && text !== text.charAt(0).toUpperCase() + text.slice(1).toLowerCase()) return;
        const station = lookup.get((alias || text).toLowerCase());
        if (!station) return;
        if (!alias && woorden.gewoneWoorden.has(station.code.toLowerCase())) {
            const cap = station.code.charAt(0).toUpperCase() + station.code.slice(1).toLowerCase();
            if (text !== station.code && text !== cap) return;
        }
        foundMatches.push({ station, index, eind });
    };

    // Bericht in tokens knippen; codes met een spatie erin (zoals 'BLP BNK')
    // worden als tokenpaar geprobeerd
    const tokenRegex = /[A-Za-z0-9À-ÿ]+/g;
    const tokens = [];
    let tokenMatch;
    while ((tokenMatch = tokenRegex.exec(message)) !== null) {
        tokens.push({ text: tokenMatch[0], index: tokenMatch.index });
    }
    const vervoerderNamen = [...message.matchAll(woorden.vervoerderRe)].filter(v => /\s/.test(v[0]));
    tokens.forEach((token, i) => {
        const next = tokens[i + 1];
        if ((token.text.toUpperCase() in woorden.vervoerders) && next
            && (woorden.series.has(next.text) || /^cargo$/i.test(next.text) || /^\d{3}/.test(next.text))) {
            return; // vervoerder, geen station
        }
        // 'UC' is bijna altijd unit cargo; alleen aan het begin van het bericht
        // kan het het raccordement Unitcentre (Waalhaven) zijn
        if (token.text.toUpperCase() === 'UC' && token.index > 0) return;
        const isRi = t => !!t && /^(ri|ric|richting)$/i.test(t.text);
        const vorige = tokens[i - 1];
        // 'pon' is bijna altijd de lading (Pon-autotrein); alleen vlak na of
        // vóór 'ri' is het de plaats. 'zand' en 'bulk' zijn altijd lading.
        if (/^pon$/i.test(token.text) && !isRi(vorige) && !isRi(next)) return;
        if (/^(zand|bulk)$/i.test(token.text)) return;
        // RXP en MTR zijn vervoerders; RTB is Rotterdam Blaak alleen als
        // spotplek (voorop of na de tijd) of als doel
        if (/^(rxp|mtr)$/i.test(token.text)) return;
        if (/^rtb$/i.test(token.text) && foundMatches.length && !isRi(vorige)) return;
        const vooraan = tokens.slice(0, i).every(t => /^\d+$/.test(t.text));
        // Een plaatsnaam in de naam van een vervoerder (Rotterdam Rail Feeding) telt niet
        if (vervoerderNamen.some(v => token.index >= v.index && token.index < v.index + v[0].length)) return;
        if (vooraan || isRi(vorige) || (vorige && /^(uit|vanuit|van|via)$/i.test(vorige.text))) {
            const enkel = woorden.plaatsen[token.text.toLowerCase()];
            const plaats = enkel || (next && woorden.plaatsen[`${token.text} ${next.text}`.toLowerCase()]);
            if (plaats && lookup.has(plaats.toLowerCase())) {
                const laatste = enkel ? token : next;
                foundMatches.push({ station: lookup.get(plaats.toLowerCase()), index: token.index, eind: laatste.index + laatste.text.length });
                return;
            }
        }
        probeer(token.text, token.index, token.index + token.text.length);
        if (next) probeer(`${token.text} ${next.text}`, token.index, next.index + next.text.length);
    });

    foundMatches.sort((a, b) => a.index - b.index);
    foundMatches = weegTwijfel(foundMatches, message, tokens, woorden);

    const { route, herkomst, metRichting } = verdeelRollen(foundMatches, message);
    foundMatches = route;
    if (metRichting) parsed.hasDirectionMarker = true; // ook 'naar' en een pijl
    parsed.herkomst = herkomst[0]?.station.code || null;

    const isGeenPlaats = rest => woorden.materieel.some(([regex]) => rest.search(regex) === 0)
        || [...woorden.ladingen.map(([, woord]) => woord), ...Object.keys(woorden.vervoerders), 'van', 'met', 'llt', 'losse', 'tractie', 'onbekend', 'badl', 'ladl']
            .some(woord => rest.toLowerCase().startsWith(woord.toLowerCase()) && !/^[\p{L}\p{N}]/u.test(rest.slice(woord.length)));
    parsed.plekken = zoekPlekken(message, tokens, foundMatches, isGeenPlaats);

    if (foundMatches.length > 0) {
        const codeAliases = { ...woorden.codes };
        // Een trein voor Pon rijdt eerst naar Amfge; het stuk Amfge - Amfpon is een
        // aparte rit, die pas telt als hij zelf gespot wordt
        const eerste = foundMatches[0].station.code;
        if (!['AMF', 'AMFGE', 'AMFPON'].includes(eerste)) codeAliases.AMFPON = 'AMFGE';
        const uniqueRouteCodes = [];
        // Overige stations in het bericht, zonder de veldplaatsen
        const anders = new Set(foundMatches.map(m => codeAliases[m.station.code] || m.station.code)
            .filter(code => !woorden.veldplaatsen.has(code)));
        let lastCode = null;
        foundMatches.forEach(m => {
            const code = codeAliases[m.station.code] || m.station.code;
            if (woorden.veldplaatsen.has(code) && uniqueRouteCodes.length && anders.size > 1) return;
            if (code !== lastCode) {
                uniqueRouteCodes.push(code);
                lastCode = code;
            }
        });
        parsed.spotLocation = foundMatches[0].station;
        parsed.eersteIndex = foundMatches[0].index; // plaats in het bericht
        parsed.routeCodes = uniqueRouteCodes;
        // "Hgl ri NL": NL staat voor Bh, maar daar rijdt deze trein juist vandaan
        parsed.richtingLand = landRichting(message, uniqueRouteCodes);
        if (parsed.richtingLand) {
            parsed.routeCodes = [uniqueRouteCodes[0]];
            parsed.plekken.onbekend = null; // een land is wél een richting
        }

        // Vrije-veldlocatie tussen twee stations ("Nieuwedijk (Hon - Dvc)",
        // "Bn/Hgl") vóór het richtingsdeel: houd van het paar het station aan
        // dat het dichtst bij het ri-doel ligt, zodat de tijdlijn begint bij
        // het eerstvolgende station dat de trein bereikt.
        const riIndex = message.search(/\b(ri|ric|richting)\b/i);
        const pairMatch = message.match(/\(?\b[A-Za-zÀ-ÿ]{2,10}\s*[-–/]\s*[A-Za-zÀ-ÿ]{2,10}\b\)?/);
        if (riIndex !== -1 && pairMatch && pairMatch.index < riIndex && parsed.routeCodes.length >= 3
            && foundMatches.length >= 2) {
            const inPaar = m => m.index >= pairMatch.index && m.index < pairMatch.index + pairMatch[0].length;
            const codeVan = m => codeAliases[m.station.code] || m.station.code;
            if (inPaar(foundMatches[0]) && inPaar(foundMatches[1])
                && codeVan(foundMatches[0]) === parsed.routeCodes[0]
                && codeVan(foundMatches[1]) === parsed.routeCodes[1]) {
                const coords = getState().stationCoords || {};
                const doel = coords[parsed.routeCodes[parsed.routeCodes.length - 1]];
                const ca = coords[parsed.routeCodes[0]];
                const cb = coords[parsed.routeCodes[1]];
                if (doel && ca && cb) {
                    const afstand2 = c => (Number(c.lat) - Number(doel.lat)) ** 2 + (Number(c.lon) - Number(doel.lon)) ** 2;
                    const houdTweede = afstand2(cb) < afstand2(ca);
                    parsed.routeCodes.splice(houdTweede ? 0 : 1, 1);
                    parsed.spotLocation = foundMatches[houdTweede ? 1 : 0].station;
                }
            }
        }
    }

    return parsed;
}
