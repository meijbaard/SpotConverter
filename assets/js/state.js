// state.js
const state = {
    stations: [],
    distanceMatrix: {},
    trajectories: {},
    pathData: {},
    pathProfiles: [],   // padprofielen uit paden.json, genormaliseerd (paden.js)
    trainPatterns: {},
    aliassen: null,     // afkortingen, vervoerders, locseries en ladingen (parser.js)
    stationCoords: {},
    bannedTurns: [],
    reversalTurns: [],
    kerenBijKnoop: [],  // [station, aansluiting, buur]: keren op het station, zie overgangen.json
    avoidTrajecten: [],
    lokaleTrajecten: [],
    corridors: null,    // trajectparen met voorrang op het kortste pad (overgangen.json)
    extrapolationRules: null,
    speedProfile: null,
    richtingkennis: null, // model voor spots met één station (richting.js)
    werkzaamheden: [],
    werkzaamhedenOpgehaald: null, // peildatum uit het bestand zelf
    spoorkaart: null,
    spoorlijnen: null, // het spoor tussen buurstations (spoorlijnen.json), voor de route op de kaart
    nlOmtrek: null,
    reizigers: null,    // geplande reizigerstreinen (reizigers.js)
    gaten: null,        // in welke gaten goederentreinen rijden (gat.js)
    baanvakken: null,   // waar een oordeel over de ruimte ertussen kan
    materieelDatabase: {
        exact: {},
        types: {},
        wagons: {},
        default: "loc_neutraal.svg"
    },
    
    // Bewaart de actuele status van de analyse
    currentAnalysis: {
        parsedMessage: null,
        targetStationCode: null,
        journey: null
    }
};

// Functies om de state veilig uit te lezen of aan te passen
export function getState() {
    return state;
}

export function updateState(key, data) {
    if (state.hasOwnProperty(key)) {
        state[key] = data;
    } else {
        console.warn(`Sleutel '${key}' bestaat niet in de state.`);
    }
}

export function getStationByCode(code) {
    if (!code) return null;
    return state.stations.find(station => station.code === code.toUpperCase()) || null;
}