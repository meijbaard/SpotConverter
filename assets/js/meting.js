// meting.js — telt bezoek met onze eigen Umami, zonder cookies.
//
// Automatisch meten staat uit, want dan ging het hele adres mee en daar kan een bericht in
// staan (?q=). In plaats daarvan gaat alleen iets uit PAGINAS en TELLERS de deur uit: nooit
// een bericht, station, locnummer, tijd of locatie. Werkt alleen op het live adres, en niet
// als de browser om niet volgen vraagt.

export const PAGINAS = {
    '/': 'Spot Analyse', '/radar': 'Radar', '/stations': 'Stations', '/patronen': 'Patronen', '/kaart': 'Kaart',
    '/beperkingen': 'Beperkingen', '/bronnen': 'Bronnen', '/disclaimer': 'Disclaimer', '/404': 'Niet gevonden'
};
export const TELLERS = ['analyse gelukt', 'analyse mislukt', 'radar gebruikt', 'bericht gekopieerd', 'bericht gedeeld', 'app geinstalleerd'];

const SCRIPT = 'https://stats.eijbaard.nl/bezoek.js';
const WEBSITE = 'f2ec5025-44a0-4cea-b4ae-ef510faa7c67';
const HOST = 'spotconverter.tijmenopstoom.nl';
const RUST = 4000; // pas tellen als er even niet meer getypt is

/** Het adres zoals we het tellen: een van de vaste paden, zonder zoekdeel of hekje. */
export function vastPad(pad) {
    const kaal = pad.replace(/\/index\.html$/, '/').replace(/\.html$/, '').replace(/(.)\/$/, '$1');
    return Object.hasOwn(PAGINAS, kaal) ? kaal : '/404';
}

/** Alleen van welke site iemand komt, niet de pagina daarop. Leeg voor onze eigen site. */
export function vasteVerwijzer(verwijzer) {
    try {
        const { origin, hostname, protocol } = new URL(verwijzer);
        return /^https?:$/.test(protocol) && hostname !== HOST ? `${origin}/` : '';
    } catch {
        return '';
    }
}

export const magMeten = ({ hostname, navigator: n }) =>
    hostname === HOST && n.doNotTrack !== '1' && !n.globalPrivacyControl && !n.webdriver;

/** Wat er naar Umami gaat. Alles wat Umami zelf zou meesturen maar hier niet staat, valt weg. */
export const inhoud = ({ pad, naam = null, verwijzer = '' }, eigen = {}) => ({
    website: WEBSITE, hostname: HOST, url: pad, title: PAGINAS[pad], referrer: verwijzer,
    language: eigen.language, screen: eigen.screen, ...(naam && { name: naam })
});

let aan = false;
let wacht = [];        // tot het script er is
let pad = null;
const open = new Map(); // tellers die nog even wachten: soort -> { naam, tekst, klok }
const geteld = new Map();

function stuur(melding) {
    if (!aan) return;
    const umami = window.umami;
    if (!umami) { if (wacht.length < 20) wacht.push(melding); return; }
    try {
        Promise.resolve(umami.track(eigen => inhoud(melding, eigen))).catch(() => {});
    } catch { /* meten mag de app nooit storen */ }
}

/** Een tabblad of pagina bekeken. */
export function telPagina(adres, verwijzer = '') {
    const nieuw = vastPad(adres);
    if (nieuw === pad) return;
    pad = nieuw;
    stuur({ pad, verwijzer });
}

/** Een van de vaste tellers. */
export function tel(naam) {
    if (TELLERS.includes(naam)) stuur({ pad: pad || '/', naam });
}

/**
 * Telt pas als de tekst even hetzelfde blijft, en dezelfde tekst maar één keer. De tekst
 * is alleen om te vergelijken en blijft hier; `naam` null trekt een wachtende teller in.
 */
export function telNaRust(soort, naam, tekst) {
    if (!aan) return;
    if (open.get(soort)?.tekst === tekst && open.get(soort)?.naam === naam) return;
    clearTimeout(open.get(soort)?.klok);
    open.delete(soort);
    if (!naam || geteld.get(soort) === tekst) return;
    open.set(soort, { naam, tekst, klok: setTimeout(() => rondAf(soort), RUST) });
}

function rondAf(soort) {
    const { naam, tekst, klok } = open.get(soort);
    clearTimeout(klok);
    open.delete(soort);
    geteld.set(soort, tekst);
    tel(naam);
}

const HERLADEN = 'spotconverter-herladen';

/** Vlak voordat de app zichzelf opnieuw laadt, als deze pagina al geteld is. */
export function meldHerladen() {
    try { if (aan) sessionStorage.setItem(HERLADEN, '1'); } catch { /* dan telt het dubbel */ }
}

function zelfHerladen() {
    try {
        const ja = sessionStorage.getItem(HERLADEN) === '1';
        sessionStorage.removeItem(HERLADEN);
        return ja;
    } catch {
        return false;
    }
}

function begin() {
    if (!magMeten({ hostname: location.hostname, navigator })) return;
    aan = true;
    // 404.html zegt zelf wat hij is: aan een adres als /bronnen/ is dat niet te zien
    const adres = document.documentElement.dataset.pagina || location.pathname;
    // Na een release laadt de app zichzelf opnieuw: dat is geen tweede bezoek
    if (zelfHerladen()) pad = vastPad(adres);
    else telPagina(adres, vasteVerwijzer(document.referrer));
    // Terug naar een pagina die de browser had klaargehouden
    window.addEventListener('pageshow', e => { if (e.persisted) stuur({ pad }); });
    window.addEventListener('appinstalled', () => tel('app geinstalleerd'));
    // Wie meteen na het antwoord weggaat telt ook mee. Een mislukte analyse niet: dan is het
    // bericht vaak nog niet af en kijkt iemand even terug in WhatsApp
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) for (const [soort, { naam }] of [...open]) if (naam === 'analyse mislukt') telNaRust(soort, null); else rondAf(soort);
    });

    const laad = () => {
        const script = document.createElement('script');
        script.src = SCRIPT;
        Object.assign(script.dataset, { websiteId: WEBSITE, autoTrack: 'false', doNotTrack: 'true', excludeSearch: 'true', excludeHash: 'true', domains: HOST });
        script.onload = () => { const rij = wacht; wacht = []; if (window.umami) rij.forEach(stuur); else aan = false; };
        script.onerror = () => { aan = false; wacht = []; }; // geblokkeerd of geen internet
        document.head.append(script);
    };
    // Als laatste, zodat de app er niet op wacht
    if (document.readyState === 'complete') laad(); else window.addEventListener('load', laad, { once: true });
}

if (typeof document !== 'undefined') begin();
