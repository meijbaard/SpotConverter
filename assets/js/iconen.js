// iconen.js — lijniconen in dezelfde stijl als de tabbalk. Geen emoji: die
// tekent elk toestel anders en ze volgen de tekstkleur niet. Een icoon is
// versiering; de betekenis staat altijd ook in woorden ernaast.

const PADEN = {
    plak: '<rect x="5" y="4" width="14" height="17" rx="2.5"/><path d="M9 4a3 3 0 0 1 6 0v2H9zM9 11h6M9 15h4"/>',
    plaats: '<path d="M12 21s7-6.2 7-11.5a7 7 0 0 0-14 0C5 14.8 12 21 12 21Z"/><circle cx="12" cy="9.5" r="2.5"/>',
    letop: '<path d="M12 4 2.8 20h18.4zM12 10v4.5M12 17.4v.1"/>',
    fiets: '<circle cx="6" cy="16" r="4"/><circle cx="18" cy="16" r="4"/><path d="m6 16 4-7h5l3 7M10 9l3.5 7H6M8.5 6.5H11M15 9l-1-3h2.5"/>',
    koffie: '<path d="M4 9h13v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM17 10.5h1.5a2.5 2.5 0 0 1 0 5H17M8 3v2.5M12.5 3v2.5"/>',
    winkel: '<path d="M5 8h14l-1 12H6zM9 10V7a3 3 0 0 1 6 0v3"/>',
    zoek: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
    klok: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
    kaart: '<path d="m3 6 6-2.5 6 2.5 6-2.5v14.5L15 20.5 9 18l-6 2.5zM9 3.5V18M15 6v14.5"/>',
    radar: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4.5"/><path d="M12 12 18 6"/>',
    lijst: '<path d="M9 6h12M9 12h12M9 18h12M4 6h.1M4 12h.1M4 18h.1"/>',
    trein: '<rect x="4" y="3" width="16" height="14" rx="3"/><path d="M4 11h16M8 21l2-4m6 4-2-4"/>',
    bericht: '<path d="M21 11.5a8 8 0 0 1-8 8H4l2-3.2A8 8 0 1 1 21 11.5Z"/>'
};

/** Inline SVG voor een icoon; een onbekende naam is een fout in de code. */
export function icoon(naam) {
    if (!PADEN[naam]) throw new Error(`Onbekend icoon: ${naam}`);
    return `<svg class="icoon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PADEN[naam]}</svg>`;
}
