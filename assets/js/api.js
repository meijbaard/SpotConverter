// api.js
import { updateState } from './state.js';
import { normaliseerProfielen } from './paden.js';
import { leesPatroon } from './reizigers.js';

// We gebruiken een relatief pad ('.') zodat hij altijd lokaal zoekt 
// tijdens het ontwikkelen, en later ook correct werkt op GitHub Pages.
const BASE_URL = '.';

/** Alles wat nodig is om te rekenen. De kaartachtergrond is groot en komt later: laadKaartdata. */
export async function initializeData() {
    try {
        await Promise.all([
            loadStations(),
            loadAliassen(),
            loadAfstanden(),
            loadGoederenpaden(),
            loadPaden(),
            loadPatterns(),
            loadTrajectories(),
            loadOvergangen(),
            loadMaterieel(),
            loadCoords(),
            loadExtrapolationRules(),
            loadSnelheden(),
            loadRichtingkennis(),
            loadWerkzaamheden()
        ]);
        return true;
    } catch (error) {
        console.error("Fout tijdens het laden van de initiële data:", error);
        throw error;
    }
}

let kaartdata = null;

/**
 * Achtergrond voor de kaarten (spoornet en landsgrens), één keer opgehaald. Mislukt
 * het, dan blijft de kaart schematisch en probeert een volgende aanroep het opnieuw.
 */
export function laadKaartdata() {
    kaartdata ??= Promise.all([loadSpoorkaart(), loadNlOmtrek(), loadSpoorlijnen()]).then(gelukt => {
        if (gelukt.includes(false)) kaartdata = null;
    });
    return kaartdata;
}

let reizigers = null;

/** De reizigerstreinen, pas na het eerste antwoord. Zonder dit bestand blijft de lijst weg. */
export function laadReizigers() {
    reizigers ??= Promise.all([
        fetchJSON(`${BASE_URL}/reizigerspatroon.json`),
        fetchJSON(`${BASE_URL}/baanvakken.json`).catch(() => null), // dan alleen de lijst, zonder oordeel
        fetchJSON(`${BASE_URL}/gaten.json`).catch(() => null) // dan blijft de berekende tijd staan
    ]).then(([patroon, baanvakken, gaten]) => {
        updateState('gaten', gaten);
        updateState('baanvakken', baanvakken);
        updateState('reizigers', leesPatroon(patroon));
    }).catch(error => {
        console.warn('Kon reizigerspatroon.json niet laden; de lijst met reizigerstreinen blijft weg.', error);
        reizigers = null;
    });
    return reizigers;
}

// Oudste moment van de gegevens die uit de opslag van de service worker komen
let oudsteUitOpslag = null;

/** Date van de oudste bewaarde kopie waar de app nu op draait, of null als alles vers is. */
export const gegevensUitOpslag = () => oudsteUitOpslag;

function onthoudHerkomst(response) {
    if (!response.headers.get('X-Uit-Opslag')) return;
    const moment = new Date(response.headers.get('Date') || NaN);
    // Zonder leesbare datum telt hij wel mee, met 'onbekend' (Invalid Date)
    if (!oudsteUitOpslag || moment < oudsteUitOpslag) oudsteUitOpslag = moment;
}

async function fetchJSON(url) {
    const response = await fetch(url);
    onthoudHerkomst(response);
    if (!response.ok) throw new Error(`Netwerkfout: ${response.status} - ${response.statusText}`);
    return await response.json();
}

async function fetchText(url) {
    const response = await fetch(url);
    onthoudHerkomst(response);
    if (!response.ok) throw new Error(`Netwerkfout: ${response.status} - ${response.statusText}`);
    return await response.text();
}

async function loadStations() {
    const csv = await fetchText(`${BASE_URL}/stations.csv`);
    const [headerLine, ...lines] = csv.trim().split("\n");
    const headers = headerLine.split(",").map(h => h.trim().replace(/"/g, ""));
    
    const stations = lines.map(line => {
        const values = line.split(",");
        let stationObj = {};
        headers.forEach((header, index) => {
            stationObj[header] = (values[index] || "").trim().replace(/"/g, "");
        });
        return stationObj;
    });
    
    stations.sort((a, b) => (b.code?.length || 0) - (a.code?.length || 0));
    updateState('stations', stations);
}

/** Zonder deze woorden leest de parser niets; dan start de app niet, net als zonder stations. */
async function loadAliassen() {
    updateState('aliassen', await fetchJSON(`${BASE_URL}/aliassen.json`));
}

async function loadAfstanden() {
    const csv = await fetchText(`${BASE_URL}/afstanden.csv`);
    const lines = csv.trim().split("\n");
    const headers = lines[0].split(",").map(h => h.trim().toUpperCase());
    
    let distanceMatrix = {};
    lines.slice(1).forEach(line => {
        const values = line.split(",");
        const stationCode = values[0].trim().toUpperCase();
        distanceMatrix[stationCode] = {};
        
        headers.slice(1).forEach((header, index) => {
            distanceMatrix[stationCode][header.trim().toUpperCase()] = Number(values[index + 1] || 0);
        });
    });
    updateState('distanceMatrix', distanceMatrix);
}

async function loadGoederenpaden() {
    const csv = await fetchText(`${BASE_URL}/goederenpaden.csv`);
    const lines = csv.trim().split("\n");
    const headers = lines.shift().split(",").map(h => h.replace(/"/g, "").trim());
    
    const idxStation = headers.indexOf("stationscode");
    const idxRichting = headers.indexOf("rijrichting");
    const idxPaden = headers.indexOf("pad_minuten");
    
    let pathData = {};
    lines.forEach(line => {
        const values = line.split(",").map(v => v.replace(/"/g, "").trim());
        const station = values[idxStation];
        const richting = values[idxRichting];
        const paden = values[idxPaden].split(";").map(Number);
        
        if (!pathData[station]) pathData[station] = {};
        pathData[station][richting] = paden;
    });
    updateState('pathData', pathData);
}

async function loadPaden() {
    try {
        const data = await fetchJSON(`${BASE_URL}/paden.json`);
        updateState('pathProfiles', normaliseerProfielen(data));
    } catch (error) {
        console.warn("Kon paden.json niet laden; er wordt zonder padprofielen gerekend.", error);
    }
}

async function loadPatterns() {
    try {
        const data = await fetchJSON(`${BASE_URL}/treinpatronen.json`);
        updateState('trainPatterns', data);
    } catch (error) {
        console.warn("Kon treinpatronen.json niet laden; het verwachtingsbord blijft leeg.", error);
    }
}

async function loadTrajectories() {
    // Versheid wordt afgehandeld door de service worker (network-first voor data)
    const data = await fetchJSON(`${BASE_URL}/trajecten.json`);
    updateState('trajectories', data);
}

async function loadExtrapolationRules() {
    try {
        const data = await fetchJSON(`${BASE_URL}/extrapolatie.json`);
        updateState('extrapolationRules', data);
    } catch (error) {
        console.warn("Kon extrapolatie.json niet laden; route-extrapolatie staat uit.", error);
    }
}

/** Routes en eindpunten van de spotgroepen; pas opgehaald als iemand de kaart opent. */
export const laadSpotgroepen = () => fetchJSON(`${BASE_URL}/spotgroepen.json`);

async function loadNlOmtrek() {
    try {
        const data = await fetchJSON(`${BASE_URL}/nl_omtrek.json`);
        if (Array.isArray(data.lijnen)) updateState('nlOmtrek', data);
        return true;
    } catch (error) {
        return false; // zonder omtrek tekent de kaart alleen het spoornet
    }
}

async function loadSpoorlijnen() {
    try {
        const data = await fetchJSON(`${BASE_URL}/spoorlijnen.json`);
        if (data.lijnen) updateState('spoorlijnen', data);
        return true;
    } catch (error) {
        return false; // de route is dan een rechte lijn van station naar station
    }
}

async function loadSpoorkaart() {
    try {
        const data = await fetchJSON(`${BASE_URL}/spoorkaart.json`);
        if (Array.isArray(data.lijnen)) updateState('spoorkaart', data);
        return true;
    } catch (error) {
        return false; // de kaart tekent dan lijnen tussen de trajectstations
    }
}

async function loadWerkzaamheden() {
    try {
        const data = await fetchJSON(`${BASE_URL}/werkzaamheden.json`);
        if (Array.isArray(data.werkzaamheden)) {
            updateState('werkzaamheden', data.werkzaamheden);
            updateState('werkzaamhedenOpgehaald', data.opgehaald || null);
        }
    } catch (error) {
        console.warn("Kon werkzaamheden.json niet laden; werkzaamheden-waarschuwingen staan uit.", error);
    }
}

async function loadSnelheden() {
    try {
        const data = await fetchJSON(`${BASE_URL}/snelheden.json`);
        updateState('speedProfile', data);
    } catch (error) {
        console.warn("Kon snelheden.json niet laden; de standaardsnelheid wordt gebruikt.", error);
    }
}

async function loadRichtingkennis() {
    try {
        const data = await fetchJSON(`${BASE_URL}/richtingkennis.json`);
        if (data.model) updateState('richtingkennis', data.model);
    } catch (error) {
        // Zonder kennis blijft een spot met één station zonder route
    }
}

async function loadOvergangen() {
    try {
        const data = await fetchJSON(`${BASE_URL}/overgangen.json`);
        if (Array.isArray(data.verboden)) updateState('bannedTurns', data.verboden);
        if (Array.isArray(data.kopmaken)) updateState('reversalTurns', data.kopmaken);
        if (Array.isArray(data.kerenBijKnoop)) updateState('kerenBijKnoop', data.kerenBijKnoop);
        if (Array.isArray(data.mijden)) updateState('avoidTrajecten', data.mijden);
        if (Array.isArray(data.alleenLokaal)) updateState('lokaleTrajecten', data.alleenLokaal);
        if (Array.isArray(data.corridors)) updateState('corridors', data.corridors);
    } catch (error) {
        console.warn("Kon overgangen.json niet laden; alle overgangen worden toegestaan.", error);
    }
}

async function loadMaterieel() {
    try {
        const data = await fetchJSON(`${BASE_URL}/materieel.json`);
        updateState('materieelDatabase', data);
    } catch (error) {
        console.warn("Kon materieel.json niet laden. Er wordt teruggevallen op de lege database.", error);
    }
}

async function loadCoords() {
    try {
        const data = await fetchJSON(`${BASE_URL}/afstanden_check/out_osm/osm_stations_coords.json`);
        updateState('stationCoords', data);
    } catch (error) {
        console.warn("Kon geografische coördinaten niet laden, er wordt teruggevallen op de oude logica.", error);
        updateState('stationCoords', {});
    }
}