// parser.js
import { getState } from './state.js';

// Voluit getypte namen (ri Hengelo, ri Almelo) en spottersafkortingen
// voor emplacementen en aansluitingen; 'nl' alleen exact als NL geschreven
// ("ri NL" vanuit Duitsland = de grens over richting Bad Bentheim)
export const TOKEN_ALIASES = {
    'oss': 'O',
    'hengelo': 'HGL', 'almelo': 'AML', 'deventer': 'DV', 'apeldoorn': 'APD',
    'amersfoort': 'AMF', 'zutphen': 'ZP', 'oldenzaal': 'ODZ', 'hilversum': 'HVS',
    'baarn': 'BRN', 'stroe': 'STO', 'wierden': 'WDN', 'rijssen': 'RSN',
    'borne': 'BN', 'holten': 'HON', 'bentheim': 'BH',
    'pon': 'AMFPON', 'odzg': 'ODZ',
    // Emplacementen en aansluitingen naar het punt in het netwerk waar ze bij horen
    'amfwwp': 'AMFGE', 'kfhz': 'KFH', 'kfhn': 'KFH',
    'wgmn': 'WGM', 'wgmz': 'WGM', 'wgmoo': 'WGM', 'wgmwas': 'WGM', 'wgmhsa': 'WGM',
    'gkgoa': 'GKGF', 'gkgwa': 'GKGF', 'mvtlwa': 'MVT', 'mvtlwr': 'MVT', 'rscwa': 'RWHV', 'whz': 'RWHV', 'whzaz': 'RWHV',
    'cov': 'COETA',
    'ehvwpl': 'EHV', 'zlo': 'ZL', 'zlrz': 'ZL',
    'almbp': 'AML', 'dvg': 'DVGE', 'nl': 'BH',
    'twello': 'TWL', 'olst': 'OST', 'weideweg': 'EEMPOLDER', 'hilhorstweg': 'EEMPOLDER', 'gildehaus': 'GI', 'zenderen': 'ZDR',
    'teuge': 'TUG', 'assel': 'ASL', 'bathmen': 'BTH', 'harselaar': 'BNVA', 'schüttorf': 'SCHUTTORF'
};
// Voluit geschreven plaatsen van alle spotgroepen. Ze komen ook voor in
// treinnamen ("Rotterdam shuttle"), dus ze tellen alleen vooraan in het
// bericht of direct na 'ri'
export const PLAATSNAMEN = {
    'hoogovens': 'BVHC', 'beverwijk': 'BV', 'haarlem': 'HLM', 'houtrak': 'HRP', 'petroleumhaven': 'AWH',
    'westhaven': 'AWH', 'sloterdijk': 'ASS', 'amsterdam': 'ASD', 'bijlmer': 'ASB', 'weesp': 'WP',
    'watergraafsmeer': 'WGM', 'eemshaven': 'EEM', 'delfzijl': 'DZ', 'groningen': 'GN', 'onnen': 'ON',
    'veendam': 'VDM', 'wijster': 'VAM', 'coevorden': 'CO', 'zwolle': 'ZL', 'utrecht': 'UT', 'gouda': 'GD',
    'rotterdam': 'RTD', 'maasvlakte': 'MVT', 'europoort': 'ERP', 'botlek': 'BOT', 'pernis': 'PS',
    'waalhaven': 'RWHV', 'kijfhoek': 'KFH', 'meteren': 'MBTWAN', 'geldermalsen': 'GDM', 'valburg': 'BRCUP',
    'arnhem': 'AH', 'zevenaar': 'ZV', 'emmerich': 'EM', 'nijmegen': 'NM', 'den bosch': 'HT',
    'dordrecht': 'DDR', 'lage zwaluwe': 'ZLW', 'moerdijk': 'MDK', 'oosterhout': 'OTW', 'breda': 'BD',
    'tilburg': 'TB', 'boxtel': 'BTL', 'eindhoven': 'EHV', 'blerick': 'BR', 'venlo': 'VL',
    'kaldenkirchen': 'KN', 'roosendaal': 'RSD', 'essen': 'ESN', 'sloehaven': 'SLOE', 'sloe': 'SLOE',
    'terneuzen': 'TNZ', 'sluiskil': 'SLUDOW', 'weert': 'WT', 'budel': 'BDL', 'roermond': 'RM', 'born': 'BON',
    'sittard': 'STD', 'chemelot': 'LUTDSM', 'beatrixhaven': 'MTTRIX', 'maastricht': 'MT', 'visé': 'FVS',
    'barneveld': 'BNC', 'heerlen': 'HRL', 'herzogenrath': 'HZ', 'aachen': 'AW'
};

// Spottersafkortingen en pseudo-codes naar de interne code uit trajecten.json.
// 'RH' is officieel Rheden, maar wordt in de groep voor Rheine gebruikt;
// Rheden ligt op geen enkel traject, dus dit botst in de praktijk niet.
export const CODE_ALIASES = {
    'RH': 'RHEINE',
    'SALZBERGEN': 'SBG',
    'HSAL': 'SBG',
    'HBTH': 'BH'
};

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

export function parseMessage(message) {
    const parsed = {
        originalMessage: message,
        timestamp: null,
        routeCodes: [],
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

    // Tijdnotaties in het wild: 13:07, 19.33, 11;45, 11h23 — uren en minuten
    // gevalideerd zodat locnummers (193.150) nooit als tijd gelezen worden
    const timeMatch = message.match(/\b([01]?\d|2[0-3])[:.;hu]([0-5]\d)\b/);
    if (timeMatch) parsed.timestamp = `${timeMatch[1].padStart(2, '0')}:${timeMatch[2]}`;

    // Vervoerders zoals de groep ze schrijft; voluit geschreven namen worden
    // naar de gangbare afkorting herleid
    const carrierWords = {
        'RFO': 'RFO', 'DBC': 'DBC', 'HSL': 'HSL', 'RTB': 'RTB', 'RTBC': 'RTBC',
        'LNS': 'LNS', 'LINEAS': 'LNS', 'SR': 'SR', 'VR': 'VR', 'TCS': 'TCS',
        'PKP': 'PKP', 'MTR': 'MTR', 'METRANS': 'MTR', 'FLP': 'FLP', 'RRF': 'RRF',
        'RXP': 'RXP', 'SBB': 'SBB', 'CDC': 'CDC', 'LTE': 'LTE', 'ERS': 'ERS',
        'ELL': 'ELL', 'CAPTRAIN': 'CT', 'DPB': 'DPB', 'DUISPORT': 'DPB',
        'FREIGHTLINER': 'FL', 'BLS': 'BLS', 'TXL': 'TXL', 'ECCO': 'ECCO',
        'RAILADVENTURE': 'RADV'
    };
    const carrierRegex = new RegExp(`\\b(${Object.keys(carrierWords).join('|')})\\b`, 'gi');
    const carrierMatch = message.match(carrierRegex);
    if (carrierMatch) parsed.carrier = carrierWords[carrierMatch[0].toUpperCase()];
    // Los 'DB' is ook Driebergen-Zeist; met een loc of 'Cargo' erachter de vervoerder
    else if (/\bDB[\s-]+(?:cargo\b|\d{3})/i.test(message)) parsed.carrier = 'DBC';

    // Treinstel-/museummaterieel eerst herkennen en uit de tekst halen,
    // anders leest de loc-detectie "Mat '64" als serie 6400
    const stockPatterns = [
        [/\bplan\s*v\b/i, 'Plan V'],
        [/\bmat\s*['’]?\s*64\b/i, "Mat '64"],
        [/\bmat\s*['’]?\s*54\b/i, "Mat '54"],
        [/\bmat\s*['’]?\s*24\b/i, "Mat '24"],
        [/\bhondekop\b/i, 'Hondekop'],
        [/\bblokkendoos\b/i, "Mat '24"]
    ];
    let messageVoorLoco = message;
    for (const [regex, naam] of stockPatterns) {
        if (regex.test(message)) {
            parsed.stock = naam;
            messageVoorLoco = messageVoorLoco.replace(regex, '');
            break;
        }
    }

    // Locherkenning: langste typenummers eerst (anders kaapt 18 de series 186/189).
    // Ondersteunt ook NVR-prefixen (6193 190 -> 193 190), onbekende nummers
    // ('193 xxx') en de Duitse schrijfwijze '193er'.
    const locoRegex = /\b(10100|990[234]|6193|7193|618[69]|4402|2454|1[678]\d\d|64\d\d|38[36]|18[25679]|19[234]|248|159)(?:[\s\-.]?(\d{3}|xxx))?(er)?\b/gi;
    const nvrPrefix = { '6193': '193', '7193': '193', '6186': '186', '6189': '189' };
    const locos = [];
    for (const m of messageVoorLoco.matchAll(locoRegex)) {
        const serie = nvrPrefix[m[1]] || m[1];
        const nummer = m[2] ? m[2].toLowerCase() : null;
        locos.push(nummer ? `${serie} ${nummer}` : serie);
    }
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
    const cargoMap = {
        'keteltrein': 'ketel', 'ketels': 'ketel', 'ketel': 'ketel',
        'zonnebloemolie': 'ketel', 'biodiesel': 'ketel', 'styreen': 'ketel',
        'containertrein': 'container', 'containers': 'container', 'shuttle': 'container',
        'trailertrein': 'trailer', 'trailers': 'trailer',
        'dichtetrein': 'dicht', 'schuifwandwagon': 'dicht', 'dicht': 'dicht',
        'aluminium': 'dicht', 'aluminiumoxidetrein': 'dicht',
        'eanos': 'bulk', 'eanos\'en': 'bulk', 'ertstrein': 'bulk',
        'staaltrein': 'bulk', 'kolentrein': 'bulk', 'staal': 'bulk',
        'schroot': 'bulk', 'shimmens': 'bulk', 'auto': 'auto',
        'zandtrein': 'bulk', 'zand': 'bulk', 'grindtrein': 'bulk', 'grind': 'bulk',
        'houttrein': 'bulk', 'hout': 'bulk',
        'graantrein': 'graan', 'graanwagens': 'graan', 'graan': 'graan', 'eridon': 'graan',
        'gastrein': 'gas', 'gasketels': 'gas', 'gasketelwagens': 'gas', 'lpg': 'gas',
        'kalktrein': 'kalk', 'kalkwagens': 'kalk', 'kalk': 'kalk',
        'unit cargo': 'uc', 'uc': 'uc',
        'militaire': 'militair', 'militair': 'militair', 'defensie': 'militair',
        // Namen direct als trigger voor extrapolatie:
        'lovosice': 'container', 'magdeburg': 'container', 'poznań': 'container',
        'poznan': 'container', 'pcc': 'container', 'rzepin': 'container',
        'chengdu': 'container', 'nanjing': 'container', 'katy': 'container',
        'kąty': 'container', 'nosta': 'container', 'nostra': 'container',
        'brwinów': 'container', 'brwinow': 'container', 'brinow': 'container',
        'praag': 'container', 'praha': 'container', 'melnik': 'container',
        'volvo': 'container', 'pon': 'auto',
        'lotos': 'ketel'
    };

    for (const key in cargoMap) {
        if (new RegExp(`\\b${key}\\b`, 'i').test(message)) {
            parsed.cargo = cargoMap[key];
            parsed.cargoRaw = key;
            break;
        }
    }

    // Specifieke shuttlenaam heeft voorrang op generiek 'shuttle' in het gegenereerde bericht
    const shuttleNames = ['lovosice', 'magdeburg', 'poznań', 'poznan', 'pcc', 'rzepin', 'chengdu', 'nanjing', 'kąty', 'katy', 'nosta', 'brwinów', 'brwinow', 'praag', 'praha'];
    for (const name of shuttleNames) {
        if (new RegExp(`\\b${name}\\b`, 'i').test(message)) {
            parsed.cargoRaw = `${name.charAt(0).toUpperCase() + name.slice(1)} shuttle`;
            break;
        }
    }
    // Unit-cargotreinen dragen de naam van hun herkomst/bestemming (UC Onnen)
    if (/\bonnen\b/i.test(message)) parsed.cargoRaw = 'UC Onnen';
    else if (/\bbuna\b/i.test(message)) parsed.cargoRaw = 'UC Buna Werke';

    if (/(?:^|\s)(ri|ric|richting|>)(?:\s|$|\.)/i.test(message)) parsed.hasDirectionMarker = true;
    if (/(?:^|\s)(e\.v\.|ev|en verder)(?:\s|$)/i.test(message)) parsed.extrapolate = true;
    if (/(kopmaken|maakt kop|draait)/i.test(message)) parsed.kopmaken = true;

    let foundMatches = [];
    const stations = getState().stations;
    // Codes die ook een gewoon Nederlands woord zijn, matchen alleen als ze
    // exact als code geschreven staan (EN of En, niet 'en' in lopende tekst)
    const commonWords = ['en', 'in', 'op', 'te', 'de', 'het', 'een', 'met', 'van', 'tot', 'na', 'was', 'als', 'af', 'g', 'o',
        'za', 'ma', 'gr', 'ok', 'vet', 'bunde', 'had', 'ben', 'zij', 'ze', 'wij', 'wit', 'hal', 'lng'];
    // Woorden waar een zin mee kan beginnen: ook met een hoofdletter alleen
    // een station als ze naast 'ri' staan ("Na ri Emn", niet "Na de wissel")
    const zinswoorden = new Set(['en', 'in', 'op', 'te', 'de', 'het', 'een', 'met', 'van', 'tot', 'na', 'was', 'als',
        'af', 'za', 'ma', 'ok', 'vet', 'had', 'ben', 'zij', 'ze', 'wij', 'wit', 'hal', 'lng']);
    // Codes die in de groep meestal iets anders betekenen: DB (vervoerder), NS,
    // BR (Baureihe), DT (dubbele tractie), GV, ES (ES64), VS, ST, BF, PS. Zie weegTwijfel.
    const twijfelcodes = new Set(['db', 'ns', 'br', 'dt', 'gv', 'es', 'vs', 'st', 'bf', 'ps']);
    const lookup = getStationLookup(stations);

    // Plaatsen langs de Bentheimroute en Gooilijn waar vanuit het veld gespot wordt. Als
    // spotplek (of als enige doel) tellen ze mee; verderop in het bericht zijn
    // ze een toelichting ("Bh ri Hgl, 13:20 door De Lutte") en geen via-punt
    const veldplaatsen = new Set(['GI', 'ZDR', 'LUTTE', 'DEURNINGEN', 'SCHUTTORF', 'TUG', 'ASL', 'BTH', 'DIJKERHOEK',
        'KOPPELPOORT', 'EEMPOLDER']);
    const hoofdletterAliases = ['nl']; // alleen als NL/Nl geschreven, niet in lopende tekst

    // Vervoerdersafkortingen die óók een stationscode zijn (RTB = Rotterdam
    // Blaak): niet als station lezen wanneer er een locserie of 'Cargo' op volgt
    const carrierTokens = new Set(Object.keys(carrierWords));
    const locoSeries = new Set(['383', '386', '185', '186', '187', '189', '192', '193', '194',
        '248', '159', '182', '6193', '7193', '6186', '6189', '2454', '4402', '9902', '9903', '9904', '10100']);

    const probeer = (text, index, eind) => {
        const alias = TOKEN_ALIASES[text.toLowerCase()];
        if (alias && hoofdletterAliases.includes(text.toLowerCase())
            && text !== text.toUpperCase() && text !== text.charAt(0).toUpperCase() + text.slice(1).toLowerCase()) return;
        const station = lookup.get((alias || text).toLowerCase());
        if (!station) return;
        if (!alias && commonWords.includes(station.code.toLowerCase())) {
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
    tokens.forEach((token, i) => {
        const next = tokens[i + 1];
        if (carrierTokens.has(token.text.toUpperCase()) && next
            && (locoSeries.has(next.text) || /^cargo$/i.test(next.text) || /^\d{3}/.test(next.text))) {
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
        if (vooraan || isRi(vorige)) {
            const enkel = PLAATSNAMEN[token.text.toLowerCase()];
            const plaats = enkel || (next && PLAATSNAMEN[`${token.text} ${next.text}`.toLowerCase()]);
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
    foundMatches = weegTwijfel(foundMatches, message, tokens, { twijfelcodes, zinswoorden });

    const isGeenPlaats = rest => stockPatterns.some(([regex]) => rest.search(regex) === 0)
        || [...Object.keys(cargoMap), ...Object.keys(carrierWords), 'van', 'met', 'llt', 'losse', 'tractie', 'onbekend', 'badl', 'ladl']
            .some(woord => rest.toLowerCase().startsWith(woord.toLowerCase()) && !/^[\p{L}\p{N}]/u.test(rest.slice(woord.length)));
    parsed.plekken = zoekPlekken(message, tokens, foundMatches, isGeenPlaats);

    if (foundMatches.length > 0) {
        const codeAliases = { ...CODE_ALIASES };
        // Een trein voor Pon rijdt eerst naar Amfge; het stuk Amfge - Amfpon is een
        // aparte rit, die pas telt als hij zelf gespot wordt
        const eerste = foundMatches[0].station.code;
        if (!['AMF', 'AMFGE', 'AMFPON'].includes(eerste)) codeAliases.AMFPON = 'AMFGE';
        const uniqueRouteCodes = [];
        // Overige stations in het bericht, zonder de veldplaatsen
        const anders = new Set(foundMatches.map(m => codeAliases[m.station.code] || m.station.code)
            .filter(code => !veldplaatsen.has(code)));
        let lastCode = null;
        foundMatches.forEach(m => {
            const code = codeAliases[m.station.code] || m.station.code;
            if (veldplaatsen.has(code) && uniqueRouteCodes.length && anders.size > 1) return;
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
