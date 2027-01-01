// doelkiezer.js — zoekveld voor het doelstation (combobox met keuzelijst).
// De zoeklogica staat in zoeker.js; hier alleen de DOM en het onthouden.

import { getStationByCode } from './state.js';
import { escHtml, stationNaam } from './weergave.js';
import { leesRecent, suggesties, voegRecentToe, zoekStations } from './zoeker.js';

const DOEL_SLEUTEL = 'sc-target-station';
const RECENT_SLEUTEL = 'sc-recente-stations';
const MAX_RESULTATEN = 12;

let doel = '';
let recent = [];
let toonDoel = () => {};
let bijKeuze = () => {};

const lees = sleutel => {
    try { return localStorage.getItem(sleutel); } catch (e) { return null; /* privémodus */ }
};
const bewaar = (sleutel, waarde) => {
    try { localStorage.setItem(sleutel, waarde); } catch (e) { /* privémodus */ }
};

/** Code van het gekozen doelstation, of null. */
export const huidigDoel = () => doel || null;

/** Kiest een doelstation ('' = geen), onthoudt het en laat de app opnieuw rekenen. */
export function kiesDoel(code) {
    doel = getStationByCode(code)?.code || '';
    recent = voegRecentToe(recent, doel);
    bewaar(DOEL_SLEUTEL, doel);
    bewaar(RECENT_SLEUTEL, JSON.stringify(recent));
    toonDoel();
    bijKeuze(doel);
}

/**
 * Koppelt het zoekveld. `getAnalyse` geeft de huidige analyse, voor de
 * stations op de route; `onKies` draait na elke keuze.
 */
export function initDoelkiezer({ getAnalyse = () => null, tijdOp, onKies = () => {} } = {}) {
    bijKeuze = onKies;
    doel = getStationByCode(lees(DOEL_SLEUTEL))?.code || '';
    // Een doelstation van vóór de lijst met eerdere keuzes hoort er ook in
    recent = voegRecentToe(leesRecent(lees(RECENT_SLEUTEL)), doel);

    const kiezer = document.getElementById('doelkiezer');
    const veld = document.getElementById('doelstation');
    const lijst = document.getElementById('doelstation-lijst');
    const wis = document.getElementById('doelstation-wis');
    const status = document.getElementById('doelstation-status');
    if (!kiezer || !veld || !lijst) return;

    let actief = -1;
    let getypt = false; // staat er zoektekst, of nog de naam van het doelstation?
    const opties = () => [...lijst.querySelectorAll('[role="option"]')];
    const isOpen = () => !lijst.hidden;

    toonDoel = () => {
        getypt = false;
        veld.value = doel ? stationNaam(doel) : '';
        if (wis) wis.hidden = !doel;
        // Wie na een keuze of Escape verder typt, begint een nieuwe zoekvraag
        if (document.activeElement === veld) veld.select();
    };

    const markeer = i => {
        const alle = opties();
        actief = alle.length ? (i + alle.length) % alle.length : -1;
        alle.forEach((el, n) => el.setAttribute('aria-selected', n === actief ? 'true' : 'false'));
        if (actief < 0) { veld.removeAttribute('aria-activedescendant'); return; }
        veld.setAttribute('aria-activedescendant', alle[actief].id);
        // Alleen binnen de lijst schuiven; scrollIntoView schuift ook de pagina
        const { offsetTop: top, offsetHeight: hoogte } = alle[actief];
        if (top < lijst.scrollTop) lijst.scrollTop = top;
        else if (top + hoogte > lijst.scrollTop + lijst.clientHeight) lijst.scrollTop = top + hoogte - lijst.clientHeight;
    };

    const sluit = () => {
        lijst.hidden = true;
        lijst.innerHTML = '';
        actief = -1;
        veld.setAttribute('aria-expanded', 'false');
        veld.removeAttribute('aria-activedescendant');
        if (status) status.textContent = '';
    };

    let volgnummer = 0;
    const optieHtml = ({ code, naam, tijd }) => `
        <li role="option" id="doelstation-optie-${volgnummer++}" data-code="${escHtml(code)}" aria-selected="false">
          <span class="doel-naam">${escHtml(naam)}</span>
          <span class="doel-extra">${escHtml(tijd || code)}</span>
        </li>`;

    /**
     * Op een telefoon dekken het toetsenbord en de tabbalk de lijst af: schuif
     * het veld omhoog en maak de lijst zo nodig lager. Niet bij inzoomen, dan
     * zou de pagina onder je vingers verspringen.
     */
    const houdInBeeld = () => {
        const beeld = window.visualViewport;
        if (!isOpen() || beeld?.scale > 1.01) return;
        const balk = document.getElementById('tab-container');
        const grens = Math.min(
            beeld ? beeld.offsetTop + beeld.height : window.innerHeight,
            balk && getComputedStyle(balk).position === 'fixed' ? balk.getBoundingClientRect().top : Infinity
        );
        lijst.style.maxHeight = '';
        if (lijst.getBoundingClientRect().bottom <= grens) return;
        kiezer.scrollIntoView({ block: 'start' });
        const { top, bottom } = lijst.getBoundingClientRect();
        if (bottom > grens) lijst.style.maxHeight = `${Math.max(grens - top - 8, 96)}px`;
        if (actief >= 0) markeer(actief);
    };

    const vul = () => {
        volgnummer = 0;
        const tekst = getypt ? veld.value.trim() : '';
        let html = '';
        let melding = '';
        if (tekst) {
            const route = getAnalyse()?.journey?.map(s => s.code) || [];
            const { resultaten, totaal } = zoekStations(tekst, { alleenNetwerk: true, max: MAX_RESULTATEN, voorrang: route });
            html = resultaten.map(s => optieHtml({ code: s.code, naam: s.name_long })).join('');
            melding = totaal ? `${totaal} ${totaal === 1 ? 'station' : 'stations'} gevonden` : 'Geen station gevonden';
            if (!totaal) html = '<li class="doel-leeg" role="presentation">Geen station gevonden. Zoek op naam of afkorting, bijvoorbeeld Amf.</li>';
            else if (totaal > resultaten.length) html += `<li class="doel-leeg" role="presentation">Nog ${totaal - resultaten.length} — typ verder om te kiezen</li>`;
        } else {
            html = suggesties({ analysis: getAnalyse(), recent, tijdOp: tijdOp?.(getAnalyse()) }).map((groep, g) => `
              <li role="presentation"><ul role="group" aria-labelledby="doelstation-groep-${g}">
                <li class="doel-groep" role="presentation" id="doelstation-groep-${g}">${escHtml(groep.titel)}</li>
                ${groep.items.map(optieHtml).join('')}
              </ul></li>`).join('');
        }
        if (!html) { sluit(); return; }
        lijst.innerHTML = html;
        lijst.hidden = false;
        lijst.scrollTop = 0;
        veld.setAttribute('aria-expanded', 'true');
        if (status) status.textContent = melding;
        // Bij een zoekvraag kiest Enter de beste treffer; bij suggesties pas na een pijltje
        actief = -1;
        veld.removeAttribute('aria-activedescendant');
        if (tekst) markeer(0);
        houdInBeeld();
    };

    const kies = code => {
        sluit();
        kiesDoel(code);
    };

    // Terug uit een ander venster krijgt het veld vanzelf weer focus; dan gaat
    // de lijst niet open, want daar vroeg niemand om
    let vensterWeg = false;
    veld.addEventListener('focus', () => {
        veld.select();
        if (!vensterWeg) vul();
        vensterWeg = false;
    });
    // Klik in het veld dat al focus heeft: weer alles selecteren, anders komt
    // nieuwe tekst midden in de oude naam. De browser heft een bestaande
    // selectie pas ná de klik op, dus die gaat er bij het indrukken al af.
    veld.addEventListener('mousedown', () => {
        if (document.activeElement === veld && !isOpen() && !getypt) veld.setSelectionRange(0, 0);
    });
    veld.addEventListener('click', () => {
        if (isOpen()) return;
        if (!getypt) veld.select();
        vul();
    });
    veld.addEventListener('input', () => { getypt = true; vul(); });
    veld.addEventListener('blur', () => {
        vensterWeg = document.activeElement === veld;
        sluit();
        toonDoel();
    });
    veld.addEventListener('keydown', e => {
        if (e.isComposing) return;
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            if (!isOpen()) vul();
            if (isOpen()) markeer(e.key === 'ArrowDown' ? actief + 1 : (actief < 0 ? -1 : actief - 1));
        } else if (e.key === 'Enter') {
            e.preventDefault();
            const optie = isOpen() ? opties()[actief] : null;
            if (optie) kies(optie.dataset.code);
            else if (getypt && !veld.value.trim()) kies('');
        } else if (e.key === 'Escape') {
            if (isOpen()) { e.preventDefault(); sluit(); }
            toonDoel();
        }
    });

    // mousedown: anders sluit het verlies van focus de lijst vóór de klik
    lijst.addEventListener('mousedown', e => e.preventDefault());
    lijst.addEventListener('click', e => {
        const optie = e.target.closest('[role="option"]');
        if (!optie) return;
        kies(optie.dataset.code);
        veld.blur(); // toetsenbord weg, zodat het antwoord in beeld komt
    });
    wis?.addEventListener('click', () => { kies(''); veld.focus(); });
    window.visualViewport?.addEventListener('resize', houdInBeeld);

    toonDoel();
}
