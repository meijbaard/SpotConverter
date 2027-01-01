// message.js — genereert een groepsregel-conform WhatsApp-bericht op basis van de analyse.
//
// Groepsregels waar dit bericht aan voldoet:
// - Gouden Formule: [Tijd] [Station] [Richting] [Vervoerder] [Tractie] [Lading]
// - Afkortingen van plaatsnamen hebben de voorkeur, geschreven zoals in de
//   groep: hoofdletter en de rest klein ("Bh ri Asd", "Hmh")
// - "tractie onbekend" als er geen loc herkend is
// - "llt" voor een losse lok, badl/ladl bij containertreinen indien gemeld
// - Geen emoji's, geen aannames in de kernmelding
// - Verwachte doorkomst is optioneel; "volgens goederenpad" alleen als de
//   doeltijd echt op een pad valt, anders "berekend"

const SITE = 'spotconverter.tijmenopstoom.nl';

// Interne pseudo-codes worden in het bericht als spottersafkorting getoond
const DISPLAY_ALIASES = { 'RHEINE': 'RH', 'SALZBERGEN': 'SBG', 'HSAL': 'SBG', 'HBTH': 'BH' };
export const shortCode = code => DISPLAY_ALIASES[code] || code;

/**
 * Afkorting zoals spotters hem in de groep typen: "BH" -> "Bh", "HMH" -> "Hmh".
 * Elk woord krijgt een hoofdletter: "BLP BNK" -> "Blp Bnk", "HRIJ (HRY)" -> "Hrij (Hry)".
 */
export function berichtCode(code) {
    const kort = shortCode(String(code || ''));
    return kort.replace(/\p{L}+/gu, woord => woord.charAt(0).toUpperCase() + woord.slice(1).toLowerCase());
}

/**
 * Valt de tijd op dit station op een goederenpad? Binnen een padprofiel telt
 * alleen een actueel pad waar de trein binnen het venster rijdt; daarbuiten
 * de oude uitlijning op goederenpaden.csv (viaPad).
 */
export function tijdVolgensPad(station) {
    if (!station) return false;
    if (station.pad) return !!station.pad.opSlot && !station.pad.verouderd;
    return !!station.viaPad;
}

/**
 * Korte, behulpzame uitleg waarom er geen route is, per `reden` uit
 * analyzeTrajectory. Geeft { titel, tekst } terug (platte tekst). `details`
 * (uit foutDetails) noemt het woord of de stations waar het om gaat.
 */
export function foutUitleg(reden, parsed = null, { onbekend = null, alleenRichting = false, stations = [], buiten = [] } = {}) {
    const voorbeeld = '„13:07 Bh ri Asd RFO 193 150”';
    switch (reden) {
        case 'geen-tijd':
            return {
                titel: 'Geen tijd gevonden',
                tekst: `Zet de spottijd in het bericht, bijvoorbeeld ${voorbeeld}. Zonder tijd kan er geen doorkomst berekend worden.`
            };
        case 'een-station':
            if (parsed && Array.isArray(parsed.routeCodes) && parsed.routeCodes.length === 0) {
                return {
                    titel: 'Geen station herkend',
                    tekst: `Gebruik de stationsafkorting waar je hem zag en de richting, bijvoorbeeld ${voorbeeld}. Twijfel je over een afkorting? Zoek hem op in het tabblad Stations.`
                };
            }
            if (alleenRichting || parsed?.plekken?.alleenDoel) {
                const doel = berichtCode(parsed.routeCodes[0]);
                return {
                    titel: `Waar is de trein richting ${doel} gezien?`,
                    tekst: `${doel} is herkend als richting, maar de plek waar je hem zag niet. Zet die vóór „ri”, bijvoorbeeld ${voorbeeld}. Klopt de afkorting? Controleer hem in het tabblad Stations.`
                };
            }
            if (buiten.length) {
                return {
                    titel: `${buiten[0]} ligt buiten het goederennetwerk`,
                    tekst: 'SpotConverter kan vanaf dit station geen route berekenen. Klopt de afkorting? Gebruik anders het dichtstbijzijnde station op de route.'
                };
            }
            if (onbekend) {
                return {
                    titel: `„${onbekend}” is niet herkend als station`,
                    tekst: `${stations[0] ? `Gespot in ${stations[0]}, maar de richting ontbreekt. ` : ''}Gebruik na „ri” een stationsafkorting. Twijfel je? Zoek hem op in het tabblad Stations.`
                };
            }
            if (stations.length === 1) {
                return {
                    titel: 'De richting ontbreekt',
                    tekst: `Gespot in ${stations[0]}. Zet er „ri” en een station bij, bijvoorbeeld ${voorbeeld}.`
                };
            }
            return {
                titel: 'Maar één station herkend',
                tekst: `Voor een route zijn twee stations nodig: waar je hem zag en de richting met „ri”, bijvoorbeeld ${voorbeeld}. Klopt de afkorting van het tweede station? Controleer hem in het tabblad Stations.`
            };
        case 'buiten-netwerk':
            return {
                titel: 'Station buiten het goederennetwerk',
                tekst: buiten.length
                    ? `${buiten.join(' en ')} ${buiten.length > 1 ? 'liggen' : 'ligt'} niet op het netwerk dat SpotConverter doorrekent. Klopt de afkorting? Gebruik anders het dichtstbijzijnde station op de route.`
                    : 'De herkende stations liggen niet op het netwerk dat SpotConverter doorrekent. Gebruik een station op de route zelf, bijvoorbeeld het dichtstbijzijnde knooppunt.'
            };
        case 'geen-verbinding':
            return {
                titel: 'Geen route tussen deze stations',
                tekst: (stations.length > 1 ? `Gelezen als: ${stations.join(' → ')}. ` : '')
                    + 'De stations liggen in het netwerk, maar er is geen goederenroute in deze volgorde. Zet eerst waar je hem zag, dan „ri” en de richting, en laat tussenstations weg die niet op de route liggen.'
            };
        default:
            return {
                titel: 'Geen route gevonden',
                tekst: `Controleer de tijd en de stationsvolgorde in je bericht, bijvoorbeeld ${voorbeeld}.`
            };
    }
}

/** Het station dat op de route voor de gemelde richting staat (ri Asd kan Diemen Zuid zijn). */
export const gemeldeCode = analysis => analysis.gemeldVia || analysis.parsedMessage?.routeCodes?.at(-1);

/**
 * Over welk station gaat het antwoord? Het doelstation als de trein daar nog
 * langs komt, anders de gemelde richting. Een doorgetrokken eindpunt is een
 * aanname en telt niet als gemelde richting.
 * `status`: 'op-route', 'niet-op-route', 'spotplek' (daar is hij gespot) of
 * 'geen-keuze' (geen doelstation gekozen).
 */
export function vindDoel(analysis, targetCode = null) {
    const { journey } = analysis;
    let index = targetCode ? journey.findIndex((s, i) => i > 0 && s.code === targetCode) : -1;
    const status = index > 0 ? 'op-route'
        : !targetCode ? 'geen-keuze'
            : (journey[0].code === targetCode ? 'spotplek' : 'niet-op-route');
    if (index < 1 && analysis.doorgetrokkenNaar) {
        const gemeld = gemeldeCode(analysis);
        index = journey.findIndex((s, i) => i > 0 && s.code === gemeld);
    }
    if (index < 1) index = journey.length - 1;
    return { station: journey[index], index, status };
}

/** Uitleg over de tijdmarge door oponthoud aan de grens, of '' zonder marge. */
export function grensmargeTekst(marge, naam) {
    if (!marge) return '';
    return marge.gespot
        ? `Deze trein kan in ${naam} blijven staan. De tijden gelden als hij meteen doorrijdt; ongeveer de helft komt minstens ${marge.helft} minuten later, een kwart minstens ${marge.kwart} minuten.`
        : `Het oponthoud in ${naam} wisselt sterk. Ongeveer een kwart van de treinen komt daarna minstens ${marge.vroeger} minuten eerder dan berekend, een kwart minstens ${marge.later} minuten later.`;
}

/**
 * Bouwt het spotbericht. `includeEta` voegt een tweede regel toe met de
 * verwachte doorkomst op het doelstation (of het eindpunt van de reis).
 */
export function buildGroupMessage(analysis, { includeEta = true, targetCode = null } = {}) {
    const p = analysis.gemeld || analysis.parsedMessage; // uit de radar: alleen wat echt gemeld is
    if (!p || !p.timestamp || !p.spotLocation) return '';

    const parts = [];
    if (analysis.radar?.verwacht) parts.push('Verwacht:');
    if (p.timestamp) parts.push(p.timestamp);
    if (p.spotLocation?.code) parts.push(berichtCode(p.spotLocation.code));
    if (p.routeCodes.length > 1) parts.push(`ri ${berichtCode(p.routeCodes[1])}`);
    else if (p.richtingLand) parts.push(`ri ${p.richtingLand.naam}`);
    if (p.carrier) parts.push(p.carrier);
    parts.push(p.locomotive || p.stock || 'tractie onbekend');

    if (p.llt) {
        parts.push('llt');
    } else if (p.cargoRaw) {
        let lading = `met ${p.cargoRaw}`;
        if (p.belading && p.cargo === 'container') lading += ` (${p.belading})`;
        parts.push(lading);
    }

    let message = parts.join(' ');

    if (includeEta && analysis.journey?.length > 1) {
        const journey = analysis.journey;
        const { station: target, index: doelIndex } = vindDoel(analysis, targetCode);

        if (target && target.code !== journey[0].code) {
            // Gespot op de grens: de tijd is de vroegste, want de trein kan er staan
            const grens = analysis.grensmarge?.gespot ? analysis.grensmarge.code : null;
            let etaLine = grens
                ? `Verwacht ${berichtCode(target.code)} vanaf ${target.time}, later bij oponthoud ${berichtCode(grens)}`
                : `Verwacht ${berichtCode(target.code)} ±${target.time}`;
            if (analysis.naVertrek) etaLine = `Staat nog stil, ${berichtCode(target.code)} ±${target.naVertrek} min na vertrek`;
            // Alleen oponthoud vóór of op het doelstation telt voor deze tijd
            const onderweg = journey.slice(1, doelIndex + 1);
            for (const s of onderweg) {
                if (s.waitTime > 0) {
                    const soort = s.grens ? 'grensoponthoud' : 'wachttijd';
                    etaLine += `, na ±${s.waitTime} min ${soort} ${berichtCode(s.code)}`;
                }
                if (s.kopmaken) etaLine += `, kop maken ${berichtCode(s.code)}`;
            }
            if (analysis.richtingSchatting || (analysis.radar?.geschatNa ?? Infinity) < doelIndex) etaLine += ', richting geschat';
            etaLine += tijdVolgensPad(target)
                ? ` (volgens goederenpad, via ${SITE})`
                : ` (berekend via ${SITE})`;
            message += `\n${etaLine}`;
        }
    }

    return message;
}
