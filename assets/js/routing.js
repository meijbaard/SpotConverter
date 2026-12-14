// routing.js
import { getState, getStationByCode } from './state.js';
import { padSegmenten, dichtstbijzijndPad, wachtTotVolgendPad, isVerouderd } from './paden.js';

// --- Spoorweggraaf -----------------------------------------------------------
// De trajecten in trajecten.json worden bij het eerste gebruik omgezet naar een
// netwerk: knopen = stations, kanten = opeenvolgende stations met hun afstand.
// Elk gedeeld station is daardoor automatisch een knooppunt en routes over
// willekeurig veel trajecten worden met een kortste-padzoektocht gevonden.

const graphCaches = { met: null, zonder: null };
let graphSource = null;
let graphAvoidSource = null;

const FALLBACK_EDGE_KM = 4; // aanname als de afstand van een baanvak ontbreekt

// Terugvalsnelheid en kopmaaktijd; de werkelijke rekensnelheid komt per
// traject uit snelheden.json (gekalibreerd op 14 maanden groepsspots)
export const REKEN_SNELHEID_KMU = 75;
export const KOPMAAK_MINUTEN = 5;

/** Rekensnelheid (km/u) voor een baanvak, op basis van het traject waar het bij hoort. */
function snelheidVoorTraject(trajectNaam) {
    const profiel = getState().speedProfile;
    if (!profiel) return REKEN_SNELHEID_KMU;
    return (trajectNaam && profiel.trajecten?.[trajectNaam]) || profiel.standaard || REKEN_SNELHEID_KMU;
}

// Trajecten in de mijden-lijst (overgangen.json) tellen zwaarder mee, zodat
// doorgaand goederenverkeer diesel-/regionaallijnen links laat liggen. Spots
// op zo'n lijn zelf blijven werken (enkel-trajectmatch gaat vóór de graaf),
// en museumritten (herkend materieel) mogen wél de kortste route nemen.
const MIJDEN_FACTOR = 3;

function buildGraph(mijdenActief = true) {
    const { trajectories, distanceMatrix, avoidTrajecten } = getState();
    if (graphSource !== trajectories || graphAvoidSource !== avoidTrajecten) {
        graphCaches.met = null;
        graphCaches.zonder = null;
    }
    const cacheKey = mijdenActief ? 'met' : 'zonder';
    if (graphCaches[cacheKey]) return graphCaches[cacheKey];

    const mijden = new Set(mijdenActief ? (avoidTrajecten || []) : []);
    const adj = new Map();        // code -> Map(buurcode -> gewogen km)
    const edgeTraject = new Map(); // "A|B" -> trajectnaam (voor weergave)

    for (const name in trajectories) {
        const route = trajectories[name];
        const factor = mijden.has(name) ? MIJDEN_FACTOR : 1;
        for (let i = 0; i < route.length - 1; i++) {
            const a = route[i], b = route[i + 1];
            if (a === b) continue;
            const km = distanceMatrix[a]?.[b] || distanceMatrix[b]?.[a] || 0;
            const gewicht = (km > 0 ? km : FALLBACK_EDGE_KM) * factor;
            if (!adj.has(a)) adj.set(a, new Map());
            if (!adj.has(b)) adj.set(b, new Map());
            // gedeelde randen krijgen het gunstigste gewicht (niet-gemeden traject wint)
            if (gewicht < (adj.get(a).get(b) ?? Infinity)) {
                adj.get(a).set(b, gewicht);
                adj.get(b).set(a, gewicht);
                edgeTraject.set(`${a}|${b}`, name);
                edgeTraject.set(`${b}|${a}`, name);
            }
        }
    }

    graphCaches[cacheKey] = { adj, edgeTraject };
    graphSource = trajectories;
    graphAvoidSource = avoidTrajecten;
    return graphCaches[cacheKey];
}

/**
 * Verboden doorrijverbindingen uit overgangen.json (bijv. de vervallen
 * verbindingsboog bij Blauwkapel): de drie stations mogen niet in deze
 * volgorde — of omgekeerd — na elkaar gepasseerd worden.
 */
function verbodenSet() {
    const set = new Set();
    for (const [a, b, c] of getState().bannedTurns || []) {
        set.add(`${a}|${b}|${c}`);
        set.add(`${c}|${b}|${a}`);
    }
    return set;
}

function heeftVerbodenOvergang(stations, verboden) {
    for (let i = 0; i < stations.length - 2; i++) {
        if (verboden.has(`${stations[i]}|${stations[i + 1]}|${stations[i + 2]}`)) return true;
    }
    return false;
}

/** Dijkstra: kortste pad (in km) tussen twee stationscodes, of null. */
function shortestPath(adj, from, to) {
    if (from === to) return [from];
    const verboden = verbodenSet();
    const dist = new Map([[from, 0]]);
    const prev = new Map();
    const todo = new Set([from]);
    const done = new Set();

    while (todo.size) {
        let current = null, best = Infinity;
        for (const node of todo) {
            const d = dist.get(node);
            if (d < best) { best = d; current = node; }
        }
        todo.delete(current);
        if (current === to) break;
        done.add(current);

        for (const [buur, w] of adj.get(current) || []) {
            if (done.has(buur)) continue;
            const vorige = prev.get(current);
            if (vorige && verboden.has(`${vorige}|${current}|${buur}`)) continue;
            const d = dist.get(current) + w;
            if (d < (dist.get(buur) ?? Infinity)) {
                dist.set(buur, d);
                prev.set(buur, current);
                todo.add(buur);
            }
        }
    }

    if (!prev.has(to)) return null;
    const pad = [to];
    while (pad[0] !== from) pad.unshift(prev.get(pad[0]));
    return pad;
}

/**
 * Segment langs één benoemd traject (eerste traject dat beide codes bevat).
 * Benoemde corridors zijn de domeinwaarheid — daar horen de goederenpaden
 * bij — dus die winnen van het kortste pad zolang ze het segment dekken.
 */
function trajectSlice(a, b) {
    const trajectories = getState().trajectories;
    const verboden = verbodenSet();
    for (const name in trajectories) {
        const route = trajectories[name];
        const ia = route.indexOf(a);
        const ib = route.indexOf(b);
        if (ia !== -1 && ib !== -1 && ia !== ib) {
            const stations = ia < ib
                ? route.slice(ia, ib + 1)
                : route.slice(ib, ia + 1).reverse();
            if (heeftVerbodenOvergang(stations, verboden)) continue;
            return { stations, name };
        }
    }
    return null;
}

function padKm(stations) {
    const { distanceMatrix } = getState();
    let km = 0;
    for (let i = 0; i < stations.length - 1; i++) {
        km += distanceMatrix[stations[i]]?.[stations[i + 1]]
            || distanceMatrix[stations[i + 1]]?.[stations[i]]
            || FALLBACK_EDGE_KM;
    }
    return km;
}

function sliceBinnen(route, a, b) {
    const ia = route.indexOf(a);
    const ib = route.indexOf(b);
    return ia < ib ? route.slice(ia, ib + 1) : route.slice(ib, ia + 1).reverse();
}

/**
 * Route over precies twee benoemde trajecten met een gedeeld overstapstation,
 * voor trajectparen die samen een corridor vormen (overgangen.json). Alle
 * kandidaat-knooppunten worden op totale kilometers gescoord, zodat bijv.
 * Bad Bentheim -> Amsterdam netjes de Bentheimroute + Gooilijn volgt. Alle
 * andere reizen nemen het kortste pad door het netwerk.
 */
function tweeTrajectRoute(a, b, mijdenActief = true) {
    const { trajectories, avoidTrajecten, corridors } = getState();
    const verboden = verbodenSet();
    const mijden = new Set(mijdenActief ? (avoidTrajecten || []) : []);
    // Alleen trajectparen die in overgangen.json als corridor staan krijgen
    // voorrang op het kortste pad (bijv. Bentheimroute + Gooilijn). Zonder die
    // lijst telt elk paar mee, zoals vroeger.
    const isCorridor = (n1, n2) => !Array.isArray(corridors)
        || corridors.some(groep => groep.includes(n1) && groep.includes(n2));
    let beste = null;

    for (const n1 in trajectories) {
        const r1 = trajectories[n1];
        if (!r1.includes(a)) continue;
        const factor1 = mijden.has(n1) ? MIJDEN_FACTOR : 1;
        for (const n2 in trajectories) {
            if (n2 === n1 || !isCorridor(n1, n2)) continue;
            const r2 = trajectories[n2];
            if (!r2.includes(b)) continue;
            const factor2 = mijden.has(n2) ? MIJDEN_FACTOR : 1;
            for (const hub of r1) {
                if (hub === a || hub === b || !r2.includes(hub)) continue;
                const been1 = sliceBinnen(r1, a, hub);
                const been2 = sliceBinnen(r2, hub, b);
                const stations = [...been1, ...been2.slice(1)];
                if (heeftVerbodenOvergang(stations, verboden)) continue;
                // Geen station twee keer aandoen: dat zou een keer-/kopmaakroute zijn
                if (new Set(stations).size !== stations.length) continue;
                const km = padKm(been1) * factor1 + padKm(been2) * factor2;
                if (!beste || km < beste.km) beste = { stations, km, namen: [n1, n2] };
            }
        }
    }
    return beste;
}

/**
 * Zoekt de route op basis van de herkende stationscodes.
 * Alle herkende codes doen mee als via-punt (in berichtvolgorde); codes die
 * niet in het netwerk liggen worden overgeslagen. Per segment geldt: eerst
 * een benoemd traject proberen, anders het kortste pad door het netwerk.
 * Het resultaat behoudt de vorm { name, direction, stations }.
 */
export function findFullTrajectory(routeCodes, { negeerMijden = false } = {}) {
    if (routeCodes.length < 2) return null;

    const mijdenActief = !negeerMijden;
    const { adj, edgeTraject } = buildGraph(mijdenActief);
    const punten = routeCodes.filter(code => adj.has(code));
    if (punten.length < 2) return null;

    let stations = [punten[0]];
    const namen = [];
    for (let i = 0; i < punten.length - 1; i++) {
        // Voorkeursvolgorde: één benoemd traject, dan twee trajecten met
        // gedeeld overstapstation (km-gescoord), dan kortste pad door de graaf
        const slice = trajectSlice(punten[i], punten[i + 1]);
        let segment, segmentNamen;
        if (slice) {
            segment = slice.stations;
            segmentNamen = [slice.name];
        } else {
            const twee = tweeTrajectRoute(punten[i], punten[i + 1], mijdenActief);
            segment = twee ? twee.stations : shortestPath(adj, punten[i], punten[i + 1]);
            segmentNamen = twee ? twee.namen : [];
        }
        if (!segment) return null;
        for (const naam of segmentNamen) {
            if (namen[namen.length - 1] !== naam) namen.push(naam);
        }
        stations = stations.concat(segment.slice(1));
    }

    // Trajectnamen van kortste-padsegmenten aanvullen voor de weergave
    if (!namen.length) {
        for (let i = 0; i < stations.length - 1; i++) {
            const naam = edgeTraject.get(`${stations[i]}|${stations[i + 1]}`);
            if (naam && namen[namen.length - 1] !== naam) namen.push(naam);
        }
    }

    return { name: namen.join(' -> ') || 'route', direction: 'forward', stations };
}

/**
 * Werkzaamheden (uit werkzaamheden.json, ververst via NS-opendata) die deze
 * reis raken: minstens één routestation ligt in het werkgebied én het
 * tijdvenster overlapt met de reis. Het standaardtraject is dan onzeker —
 * grote kans op omleiding of uitval.
 */
export function werkzaamhedenOpRoute(journey) {
    const lijst = getState().werkzaamheden || [];
    if (!journey || journey.length < 2 || !lijst.length) return [];
    const codes = new Set(journey.map(s => s.code));
    const reisStart = journey[0].finalTime;
    const reisEind = journey[journey.length - 1].finalTime;
    if (!reisStart || !reisEind) return [];

    return lijst.filter(w => {
        // Minstens twee routestations in het werkgebied: een route die alleen
        // een randstation van het werkgebied aandoet (bijv. Amersfoort bij een
        // Gooilijn-stremming) wordt zelf niet geraakt
        const raak = (w.stations || []).filter(code => codes.has(code)).length;
        if (raak < 2) return false;
        const van = w.van ? new Date(w.van) : null;
        const tot = w.tot ? new Date(w.tot) : null;
        if (van && isNaN(van) || tot && isNaN(tot)) return false;
        return (!van || van <= reisEind) && (!tot || tot >= reisStart);
    });
}

/**
 * Evalueert één extrapolatieregel uit extrapolatie.json tegen het bericht.
 * Een regel matcht als één van de aanwezige condities waar is:
 * - anyOf: minstens één term komt voor in het bericht
 * - allOf: uit élke groep komt minstens één term voor
 * - cargoAnyOf: de herkende ladingcategorie zit in de lijst
 * Het resultaat zegt waarop de regel matchte: 'term' (een naam in het bericht,
 * sterk) of 'lading' (alleen de ladingsoort, zwak), of false.
 */
function matchesRule(rule, msg, cargo) {
    if (rule.anyOf && rule.anyOf.some(term => bevatTerm(msg, term))) return 'term';
    if (rule.allOf && rule.allOf.every(group => group.some(term => bevatTerm(msg, term)))) return 'term';
    if (rule.cargoAnyOf && cargo && rule.cargoAnyOf.includes(cargo)) return 'lading';
    return false;
}

/**
 * Komt de term voor in het bericht? Korte termen (t/m vier tekens: pon, auto,
 * erts, pcc) moeten aan het begin van een woord staan, anders matcht 'erts'
 * op Bertschi en 'pon' midden in een ander woord. Langere termen mogen ook
 * binnen een samenstelling voorkomen (staaltrein, kolentrein).
 */
export function bevatTerm(msg, term) {
    if (term.length > 4) return msg.includes(term);
    let van = 0;
    for (;;) {
        const pos = msg.indexOf(term, van);
        if (pos === -1) return false;
        if (pos === 0 || !/[\p{L}\p{N}]/u.test(msg[pos - 1])) return true;
        van = pos + 1;
    }
}

const heeftDubbel = stations => new Set(stations).size !== stations.length;

/** Ligt het baanvak a-b (twee buurstations) op een van de genoemde trajecten? */
function baanvakOpTrajecten(a, b, namen) {
    const { trajectories } = getState();
    return namen.some(naam => {
        const route = trajectories[naam];
        if (!route) return false;
        const ia = route.indexOf(a);
        return ia !== -1 && (route[ia + 1] === b || route[ia - 1] === b);
    });
}

/** Kilometers over het kortste pad in het netwerk, of Infinity zonder verbinding. */
function netwerkKm(adj, a, b) {
    const pad = shortestPath(adj, a, b);
    return pad ? padKm(pad) : Infinity;
}

/**
 * Bepaalt welke codes de regels uit extrapolatie.json achter de route plakken.
 * De rijrichting volgt uit het netwerk (komt de trein dichter bij het punt
 * voorbij het oostelijke eindpunt of niet), niet uit de lengtegraad.
 * De oostregel en westregels die alleen op de ladingsoort matchen gelden
 * alleen als het laatste baanvak op een traject uit 'alleenOp' ligt, of als
 * het bericht er zelf om vraagt (e.v.). Een westregel die op een naam in het
 * bericht matcht (Kąty, Rzepin, Pon) geldt overal.
 * Resultaat: lijst kandidaten, elk een rij extra codes; de eerste die een
 * route zonder lus oplevert wordt gebruikt.
 */
function extrapolatieKandidaten(parsedData, basis, adj) {
    const regels = getState().extrapolationRules;
    const stations = basis.stations;
    if (!regels || stations.length < 2) return [];

    const laatste = stations[stations.length - 1];
    const voorlaatste = stations[stations.length - 2];
    const oostDoel = regels.east?.append;

    const opCorridor = namen => !Array.isArray(namen) || parsedData.extrapolate
        || baanvakOpTrajecten(voorlaatste, laatste, namen);

    // Richtpunt ligt voorbij het oostelijke eindpunt, zodat ook een trein die
    // van de andere kant op dat eindpunt af rijdt (Sbg ri Bh) westwaarts telt
    const richtpunt = adj.has(regels.east?.voorbij) ? regels.east.voorbij : oostDoel;
    const oostwaarts = oostDoel && adj.has(richtpunt)
        && netwerkKm(adj, laatste, richtpunt) < netwerkKm(adj, voorlaatste, richtpunt);

    if (oostwaarts) {
        if (stations.includes(oostDoel) || !opCorridor(regels.east.alleenOp ?? regels.alleenOp)) return [];
        return [[oostDoel]];
    }

    const msg = parsedData.originalMessage.toLowerCase();
    let soort = false;
    const regel = (regels.west || []).find(r => (soort = matchesRule(r, msg, parsedData.cargo)));
    if (!regel || !regel.dest || stations.includes(regel.dest)) return [];
    if (soort === 'lading' && !opCorridor(regel.alleenOp ?? regels.alleenOp)) return [];

    // Via-punten waar de trein al langs is tellen niet meer mee
    const via = (regel.via || []).filter(code => !stations.includes(code));
    const kandidaten = [];
    if (via.length) kandidaten.push([...via, regel.dest]);
    kandidaten.push([regel.dest]);
    return kandidaten;
}

/**
 * Het moment van de spot. Met een datum (uit de WhatsApp-kop) is het exact;
 * zonder datum is het vandaag, of gisteren als de tijd anders meer dan twaalf
 * uur in de toekomst zou liggen (een spot van 23:50, bekeken om 00:10).
 */
export function spotMoment(timestamp, nu = new Date(), spotDatum = null) {
    const [uren, minuten] = String(timestamp).split(':').map(Number);
    const moment = new Date(spotDatum || nu);
    moment.setHours(uren, minuten, 0, 0);
    if (!spotDatum && moment.getTime() - nu.getTime() > 12 * 3600000) {
        moment.setDate(moment.getDate() - 1);
    }
    return moment;
}

/**
 * Rijrichting voor de padminuten uit goederenpaden.csv: WEST of OOST langs de
 * Bentheimroute of de Gooilijn, afgeleid uit de volgorde van het traject. Ligt
 * het station niet op die corridor, dan is er geen padminuut van toepassing.
 */
function csvRichting(journeyStations, i) {
    const { trajectories } = getState();
    const code = journeyStations[i];
    const buren = [[journeyStations[i + 1], 1], [journeyStations[i - 1], -1]];
    for (const [buur, stap] of buren) {
        if (!buur) continue;
        for (const naam in trajectories) {
            if (naam !== 'Bentheimroute' && !naam.startsWith('Gooilijn')) continue;
            const route = trajectories[naam];
            const ic = route.indexOf(code);
            if (ic === -1) continue;
            const ib = route.indexOf(buur);
            if (ib === -1 || Math.abs(ib - ic) !== 1) continue;
            // Beide trajecten zijn van oost naar west opgeschreven
            return ((ib - ic) * stap > 0) ? 'WEST' : 'OOST';
        }
    }
    return null;
}

/**
 * Analyseert de route en voorspelt de doorkomsttijden.
 *
 * opties.nu        het huidige moment (standaard: nu); maakt de berekening testbaar
 * opties.spotDatum de datum van de spot, als die uit de WhatsApp-kop bekend is
 *
 * De tweede parameter was vroeger de code van het doelstation; een tekst of
 * null wordt genegeerd, want de berekening hangt niet van het doelstation af.
 *
 * Zonder route bevat het resultaat een `reden`: geen-tijd, een-station,
 * buiten-netwerk of geen-verbinding.
 */
export function analyzeTrajectory(parsedData, opties = {}) {
    const { nu = new Date(), spotDatum = null } =
        (opties && typeof opties === 'object') ? opties : {};
    const geenRoute = reden => ({ journey: null, parsedMessage: parsedData, reden });

    if (!parsedData.timestamp) return geenRoute('geen-tijd');
    if (parsedData.routeCodes.length < 2) return geenRoute('een-station');

    const { distanceMatrix, pathData, pathProfiles } = getState();

    // Museumritten (herkend materieel) mogen de kortste route nemen;
    // de mijden-lijst geldt alleen voor doorgaand goederenverkeer
    const routeOpties = { negeerMijden: !!parsedData.stock };
    const { adj, edgeTraject } = buildGraph(!routeOpties.negeerMijden);

    // Elke code telt één keer (eerste vermelding) en alleen als hij in het
    // netwerk ligt: "Sto ri Bh ... geen stop te Sto" is gewoon Sto -> Bh
    const uniek = [...new Set(parsedData.routeCodes)];
    if (uniek.length < 2) return geenRoute('een-station');
    let routeCodes = uniek.filter(code => adj.has(code));
    if (routeCodes.length < 2) return geenRoute('buiten-netwerk');

    const opmerkingen = [];
    let trajectoryInfo = findFullTrajectory(routeCodes, routeOpties);

    // Via-punten die de route een station twee keer laten aandoen (een lus)
    // vallen weg: eerst één via-punt proberen, anders blijven alleen het
    // spotstation en het doel over
    if (trajectoryInfo && heeftDubbel(trajectoryInfo.stations) && routeCodes.length > 2) {
        const pogingen = [];
        for (let k = 1; k < routeCodes.length - 1; k++) {
            pogingen.push(routeCodes.filter((_, i) => i !== k));
        }
        pogingen.push([routeCodes[0], routeCodes[routeCodes.length - 1]]);
        for (const codes of pogingen) {
            const poging = findFullTrajectory(codes, routeOpties);
            if (poging && !heeftDubbel(poging.stations)) {
                routeCodes = codes;
                trajectoryInfo = poging;
                opmerkingen.push('via-punt-vervallen');
                break;
            }
        }
    }
    if (!trajectoryInfo) return geenRoute('geen-verbinding');

    // --- Route doortrekken op basis van de regels in extrapolatie.json ---
    // De verlengde route telt alleen als hij geen station twee keer aandoet
    let doorgetrokkenNaar = null;
    if ((parsedData.extrapolate || parsedData.cargo !== null) && !heeftDubbel(trajectoryInfo.stations)) {
        for (const extra of extrapolatieKandidaten(parsedData, trajectoryInfo, adj)) {
            const verlengd = findFullTrajectory([...routeCodes, ...extra], routeOpties);
            if (verlengd && !heeftDubbel(verlengd.stations)) {
                trajectoryInfo = verlengd;
                doorgetrokkenNaar = extra[extra.length - 1];
                break;
            }
        }
    }

    const { stations: journeyStations } = trajectoryInfo;
    const startDate = spotMoment(parsedData.timestamp, nu, spotDatum);

    // Kopmaak-stations op deze route (uit overgangen.json): daar keert de
    // trein van rijrichting, wat extra tijd kost en in de tijdlijn zichtbaar is
    const reversals = new Set();
    for (const [a, b, c] of getState().reversalTurns || []) {
        reversals.add(`${a}|${b}|${c}`);
        reversals.add(`${c}|${b}|${a}`);
    }

    const grensoponthoud = getState().speedProfile?.grensoponthoud || {};
    const kmTussen = (a, b) => distanceMatrix[a]?.[b] || distanceMatrix[b]?.[a] || 0;

    // Stukken van de reis die een padprofiel volgen (paden.json): daar komt
    // de rijtijd uit het profiel in plaats van uit afstand en snelheid
    const segmenten = padSegmenten(journeyStations, pathProfiles || [], kmTussen);
    const segmentVanBaanvak = i => segmenten.find(seg => seg.van < i && i <= seg.tot);
    const segmentVanStation = i => segmenten.find(seg => seg.van <= i && i <= seg.tot);

    // Tijden worden exact doorgerekend en pas bij het tonen op hele minuten
    // afgerond; afronden per baanvak telt over een lange reis op tot minuten
    const MINUUT = 60000;
    const opMinuut = ms => new Date(Math.round(ms / MINUUT) * MINUUT);

    let journey = [];
    let vertrekMs = startDate.getTime();
    let totaalKm = 0;

    for (let i = 0; i < journeyStations.length; i++) {
        const stationCode = journeyStations[i];
        let aankomstMs = vertrekMs;
        let wachtMinuten = 0;
        const segment = i > 0 ? segmentVanBaanvak(i) : null;

        if (i > 0) {
            const vorige = journeyStations[i - 1];
            const distance = kmTussen(vorige, stationCode);
            if (segment) {
                const hier = segment.minuten.get(i);
                aankomstMs += (hier.aankomst - segment.minuten.get(i - 1).vertrek) * MINUUT;
                // Geplande stop in het profiel ([code, aankomst, vertrek])
                if (i < journeyStations.length - 1) wachtMinuten += hier.vertrek - hier.aankomst;
            } else {
                const snelheid = snelheidVoorTraject(edgeTraject.get(`${vorige}|${stationCode}`));
                aankomstMs += (distance ? (distance / snelheid) * 60 : 5) * MINUUT;
            }
            totaalKm += distance;
        }

        const doorgaand = i > 0 && i < journeyStations.length - 1;
        const maaktKop = doorgaand
            && reversals.has(`${journeyStations[i - 1]}|${stationCode}|${journeyStations[i + 1]}`);

        // Grensoponthoud (bijv. Bad Bentheim): vaste wachttijd bij doorgaande
        // passage; de getoonde tijd is het vertrek, de aankomst ligt ervoor
        const grensMinuten = doorgaand ? (grensoponthoud[stationCode] || 0) : 0;
        wachtMinuten += grensMinuten;

        const tijd = opMinuut(aankomstMs + wachtMinuten * MINUUT);
        journey.push({
            code: stationCode,
            name: getStationByCode(stationCode)?.name_long || stationCode,
            idealTime: tijd,
            finalTime: tijd,
            waitTime: wachtMinuten,
            grens: grensMinuten > 0,
            kopmaken: maaktKop,
            viaPad: false, // true als de tijd op een goederenpad valt
            pad: null      // { id, naam, start, afwijking, opSlot, bron, verouderd } binnen een profiel
        });

        vertrekMs = aankomstMs + wachtMinuten * MINUUT + (maaktKop ? KOPMAAK_MINUTEN * MINUUT : 0);
    }

    const schuifOp = (vanaf, minuten) => {
        journey[vanaf].waitTime += minuten;
        for (let i = vanaf; i < journey.length; i++) {
            journey[i].finalTime = new Date(journey[i].finalTime.getTime() + minuten * MINUUT);
        }
    };

    // --- Padprofielen: op welk pad rijdt de trein, en hoeveel wijkt hij af ---
    // De startminuut van het pad is de tijd op dit station min de profieltijd.
    // Op een regelpunt wacht een trein die buiten het venster rijdt op het
    // volgende pad; elders rijdt hij met dezelfde afwijking door.
    for (const segment of segmenten) {
        const { profiel } = segment;
        const startMinuut = i => {
            const t = journey[i].finalTime;
            const profielTijd = i < segment.tot ? segment.minuten.get(i).vertrek : segment.minuten.get(i).aankomst;
            return t.getHours() * 60 + t.getMinutes() - profielTijd;
        };
        for (let i = segment.van; i < segment.tot; i++) {
            if (i === 0 || !profiel.regelpunten.has(journey[i].code)) continue;
            if (dichtstbijzijndPad(profiel, startMinuut(i)).opSlot) continue;
            const wacht = wachtTotVolgendPad(profiel, startMinuut(i));
            if (wacht > 0) schuifOp(i, wacht);
        }
        const verouderd = isVerouderd(profiel, startDate);
        for (let i = segment.van; i <= segment.tot; i++) {
            const pad = dichtstbijzijndPad(profiel, startMinuut(i));
            journey[i].pad = {
                id: profiel.id, naam: profiel.naam, bron: profiel.bron,
                start: pad.start, afwijking: pad.afwijking, opSlot: pad.opSlot,
                verouderd, tussenpunt: !segment.profielPunt.has(i)
            };
            journey[i].viaPad = pad.opSlot;
        }
    }

    // --- Padminuten uit goederenpaden.csv (Bentheimroute en Gooilijn) ---
    // Voor stations buiten een profiel. Het pad wordt gepakt op de
    // regelstations — Amersfoort westwaarts als de trein daarna de Gooilijn op
    // gaat, Stroe oostwaarts. Valt de berekende tijd daar buiten de marge, dan
    // wacht de trein er tot de volgende padminuut. De uitlijning is bewust
    // onafhankelijk van het gekozen doelstation.
    const PAD_MARGE = 7; // minuten "achterop" die nog als hetzelfde pad tellen
    const REGELSTATIONS = { AMF: 'WEST', STO: 'OOST' };
    const richtingen = journeyStations.map((_, i) => csvRichting(journeyStations, i));

    for (let idx = 1; idx < journey.length - 1; idx++) {
        const code = journey[idx].code;
        const richting = REGELSTATIONS[code];
        if (!richting || segmentVanStation(idx)) continue;
        // De trein moet de corridor ná het regelstation ook echt volgen
        if (csvRichting(journeyStations.slice(idx), 0) !== richting) continue;
        const pathInfo = pathData[code]?.[richting];
        if (!pathInfo?.length) continue;
        const minuut = journey[idx].finalTime.getMinutes();
        const naarVoren = Math.min(...pathInfo.map(m => (m - minuut + 60) % 60));
        const naarAchteren = Math.min(...pathInfo.map(m => (minuut - m + 60) % 60));
        if (naarAchteren <= PAD_MARGE || naarVoren === 0) continue;
        schuifOp(idx, naarVoren);
    }

    // ✓ pad voor elk station waarvan de (verschoven) tijd op een padminuut
    // valt, binnen dezelfde marge
    journey.forEach((station, i) => {
        if (segmentVanStation(i) || !richtingen[i]) return;
        const pathInfo = pathData[station.code]?.[richtingen[i]];
        if (!pathInfo?.length) return;
        const minuut = station.finalTime.getMinutes();
        const afwijking = Math.min(...pathInfo.map(m =>
            Math.min((m - minuut + 60) % 60, (minuut - m + 60) % 60)));
        if (afwijking <= PAD_MARGE) station.viaPad = true;
    });

    const finalJourney = journey.map(s => ({
        ...s,
        time: s.finalTime.toTimeString().substring(0, 5)
    }));

    // Gemiddelde rijsnelheid over de hele reis (voor de dienstregeling-kop)
    const totaalMinuten = (journey[journey.length - 1].idealTime - journey[0].idealTime) / 60000;
    const avgSpeedKmu = (totaalKm > 0 && totaalMinuten > 0)
        ? Math.round((totaalKm / totaalMinuten) * 60) : REKEN_SNELHEID_KMU;

    return {
        journey: finalJourney,
        parsedMessage: parsedData,
        avgSpeedKmu,
        routeNaam: trajectoryInfo.name,
        doorgetrokkenNaar,
        opmerkingen
    };
}
