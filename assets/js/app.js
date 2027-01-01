// app.js
import { initializeData, gegevensUitOpslag, laadKaartdata, laadReizigers } from './api.js';
import { analyseerSpot } from './richting.js';
import { isGroepschat, leesSpot, radarAnalyse, radarTrein, renderRadar, toonRadarTrein } from './radar.js';
import { buildGroupMessage } from './message.js';
import { huidigDoel, initDoelkiezer, kiesDoel } from './doelkiezer.js';
import { toonGroepenkaart } from './groepenkaart.js';
import { zoekStations } from './zoeker.js';
import { meld } from './weergave.js';
import { meldHerladen, telNaRust, telPagina } from './meting.js';
import * as UI from './ui.js';

const TITEL = document.title;
const EXAMPLE_MESSAGE = '13:07 Bh ri Asd RFO 193 150 met keteltrein';

let spotWacht = null;
let radarWacht = null;
let searchDebounceTimeout = null;
let uitRadar = null; // { trein, tekst } als de analyse uit de radar komt en het bericht niet is aangepast
let leegTekst = 'Plak een spotbericht. Hier komt te staan wanneer de trein langskomt.';
let laatsteAnalyse = null; // voor de stations op de route in het zoekveld

const MAX_ZOEKRESULTATEN = 60;

// Elk tabblad heeft een eigen adres; docker/nginx.conf geeft op die adressen de app
const TABPADEN = { spot: '/', radar: '/radar', zoeker: '/stations', patronen: '/patronen', kaart: '/kaart' };
const tabUitAdres = () => Object.keys(TABPADEN).find(tab => TABPADEN[tab] === window.location.pathname) || 'spot';

// De pagina is meteen te gebruiken; rekenen kan zodra de gegevens er zijn
let klaar = false;
let bezigMetLaden = false;
let naarResultaat = false; // geplakt of gedeeld tijdens het laden: straks naar het antwoord schuiven
let meldKlaar;
const gegevensKlaar = new Promise(los => { meldKlaar = los; });
let mislukt = false;
const wachtTekst = () => (mislukt ? 'Nog geen gegevens: zie de melding bovenaan.' : 'Gegevens laden…');
const wachtHtml = () => `<p class="muted">${wachtTekst()}</p>`;

function initApp() {
    setupEventListeners();
    if (tabUitAdres() !== 'spot') openTabUitAdres();
    document.querySelector('#laad-melding button')?.addEventListener('click', laadGegevens);
    window.addEventListener('online', () => klaar ? laadReizigers().then(UI.werkDoorkomstBij) : laadGegevens());

    // Een bericht in het adres: #q= (deelmenu op Android, iOS-opdracht) of het oudere ?q=.
    // Let op: URLSearchParams decodeert al, dus NIET nogmaals decoderen.
    if (!volgHekje()) ontvang(new URLSearchParams(window.location.search).get('q'));
    window.addEventListener('hashchange', volgHekje);
    laadGegevens();
}

/**
 * Een bericht achter het hekje (#q=) of uit het deelmenu (#gedeeld, de service worker
 * bewaart de tekst). True als het adres een bericht had.
 */
function volgHekje() {
    const hekje = window.location.hash;
    const gedeeld = hekje === '#gedeeld';
    if (!gedeeld && !hekje.startsWith('#q=')) return false;
    // Uit het adres halen: anders komt het bericht bij verversen terug
    history.replaceState(null, '', window.location.pathname);
    if (gedeeld) {
        haalGedeeldeTekst().then(tekst => {
            if (ontvang(tekst)) return;
            leegTekst = 'Het gedeelde bericht kwam niet door. Deel het nog een keer, of plak het hierboven.';
            tabKnop('spot')?.click();
            verwerkSpot();
            meld('spot-status', leegTekst);
        });
        return true;
    }
    let tekst = hekje.slice(3).replace(/%(?![0-9a-f]{2})/gi, '%25'); // "50% vol" zonder codering
    try { tekst = decodeURIComponent(tekst); } catch { /* dan zoals het er staat */ }
    return ontvang(tekst);
}

/** Vraagt de service worker om de tekst uit het deelmenu; leeg als die er niet (meer) is. */
function haalGedeeldeTekst() {
    return new Promise(klaarMee => {
        const worker = navigator.serviceWorker?.controller;
        if (!worker) { klaarMee(''); return; }
        const { port1, port2 } = new MessageChannel();
        port1.onmessage = e => klaarMee(e.data);
        setTimeout(() => klaarMee(''), 3000);
        worker.postMessage('gedeelde-tekst', [port2]);
    });
}

/**
 * Een bericht dat van buiten de app komt. Het komt in het spotveld; blijken het na het
 * laden meer waarnemingen te zijn, dan verhuist het naar de radar.
 */
function ontvang(tekst) {
    const veld = document.getElementById('whatsappMessage');
    if (!tekst?.trim() || !veld) return false;
    veld.value = tekst.replace(/\r\n?/g, '\n'); // een formulier maakt van elke nieuwe regel \r\n
    const ontvangen = veld.value;
    tabKnop('spot')?.click();
    if (!klaar) verwerkSpot();
    gegevensKlaar.then(() => {
        if (veld.value !== ontvangen) return; // intussen aangepast
        const radar = document.getElementById('radarInput');
        if (radar && isGroepschat(ontvangen)) {
            veld.value = '';
            radar.value = ontvangen;
            tabKnop('radar')?.click();
            verwerkRadar();
        }
        verwerkSpot();
        schuifNaarResultaat();
    });
    return true;
}

const tabKnop = naam => [...document.querySelectorAll('.tab-btn')].find(knop => knop.dataset.tab === naam);

/** Zet in elk vak dat op gegevens wacht waar het op wacht. */
function toonWachten() {
    verwerkSpot();
    verwerkRadar();
    searchStations();
    const kaartInfo = document.getElementById('gk-info');
    if (kaartInfo) kaartInfo.innerHTML = wachtHtml();
}

async function laadGegevens() {
    if (klaar || bezigMetLaden) return;
    bezigMetLaden = true;
    // De melding blijft bij een nieuwe poging staan, anders raakt het toetsenbord zijn plek kwijt
    if (mislukt) UI.toonLaadfout('Gegevens laden…', true);
    mislukt = false;
    toonWachten();
    try {
        await initializeData();
    } catch (error) {
        UI.toonLaadfout(`De gegevens konden niet geladen worden (${error.message}). Controleer je verbinding.`);
        mislukt = true;
        toonWachten();
        registerServiceWorker(); // dan staat de app er de volgende keer wel
        return;
    } finally {
        bezigMetLaden = false;
    }
    klaar = true;
    UI.toonLaadfout(null);
    meldKlaar();

    // Wat er al in het zoekveld getypt is, blijft staan
    const doelveld = document.getElementById('doelstation');
    const getypt = document.activeElement === doelveld ? doelveld.value : '';
    initDoelkiezer({ getAnalyse: () => laatsteAnalyse, tijdOp: UI.tijdOp, onKies: () => { verwerkSpot(); verwerkRadar(); } });
    if (getypt) {
        doelveld.value = getypt;
        doelveld.dispatchEvent(new Event('input', { bubbles: true }));
    }

    verwerkSpot();
    verwerkRadar();
    searchStations();
    UI.renderPatronen();
    UI.toonOfflineMelding(gegevensUitOpslag());
    // Niet wegschuiven van een ander veld waarin intussen getypt wordt
    const elders = document.activeElement?.matches('input, textarea:not(#whatsappMessage)');
    if (naarResultaat && !elders) requestAnimationFrame(schuifNaarResultaat);

    // Pas na het antwoord: de kaartachtergrond is groter dan alle andere gegevens samen.
    // De service worker daarna, anders haalt die hetzelfde bestand tegelijk nog eens op
    const teLang = new Promise(los => setTimeout(los, 20000));
    const later = [laadReizigers().then(UI.werkDoorkomstBij), laadKaartdata().then(UI.werkKaartBij)]
        .map(taak => taak.catch(fout => console.warn('Bijwerken mislukte.', fout)));
    await Promise.race([Promise.all(later), teLang]);
    registerServiceWorker();
}

let aangemeld = false;

function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    // Opnieuw aanmelden kan geen kwaad en is nodig als de vorige installatie mislukte
    navigator.serviceWorker.register('sw.js').catch(err => {
        console.warn('Service worker registratie mislukt:', err);
    });

    if (aangemeld) return;
    aangemeld = true;
    // Na een release serveert de oude service worker nog één keer de oude
    // app-shell. Zodra de nieuwe SW het overneemt, laden we de pagina één
    // keer opnieuw zodat iedereen direct op de nieuwste versie zit.
    // Bij een allereerste bezoek (nog geen controller) herladen we niet, en ook
    // niet als er al iets ingevuld is: dan komt de nieuwe versie de volgende keer.
    let hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!hadController) { hadController = true; return; }
        const ingevuld = document.activeElement?.id === 'doelstation' || ['whatsappMessage', 'radarInput', 'stationSearchInput'].some(id => document.getElementById(id)?.value.trim());
        if (!ingevuld) { meldHerladen(); window.location.reload(); }
    });
}

function openTabUitAdres() {
    document.querySelector(`.tab-btn[data-tab="${tabUitAdres()}"]`)?.click();
}

// Koppelt alle acties in de HTML aan de JavaScript-logica
function setupEventListeners() {
    // Terug en vooruit in de browser wisselen van tabblad
    window.addEventListener('popstate', openTabUitAdres);
    const tabContainer = document.getElementById('tab-container');
    if (tabContainer) {
        tabContainer.addEventListener('click', function (e) {
            const btn = e.target.closest('.tab-btn');
            if (!btn) return;
            const tabId = btn.getAttribute('data-tab');
            if (tabUitAdres() !== tabId) window.history.pushState(null, '', TABPADEN[tabId]);
            telPagina(TABPADEN[tabId]);
            document.title = tabId === 'spot' ? TITEL : `${btn.textContent.trim()} – SpotConverter`;
            document.querySelectorAll('.tab-btn').forEach(b => {
                b.classList.toggle('active', b === btn);
                b.setAttribute('aria-selected', b === btn ? 'true' : 'false');
                b.tabIndex = b === btn ? 0 : -1; // Tab gaat naar het open tabblad, de pijltjes naar de andere
            });
            document.querySelectorAll('.tab-panel').forEach(panel => {
                panel.classList.toggle('hidden', !panel.id.endsWith(tabId));
            });
            if (tabId === 'patronen') UI.renderVerwachtingsbord(); // 'nu' klopt dan weer
            // Mislukten de reizigerstreinen eerder, dan nu opnieuw; anders kost dit niets
            if (klaar) laadReizigers().then(UI.werkDoorkomstBij);
            // De kaart is breder dan de rest van de app
            document.getElementById('inhoud')?.classList.toggle('inhoud-breed', tabId === 'kaart');
            if (tabId === 'kaart') gegevensKlaar.then(() => {
                toonGroepenkaart({ kiesDoelstation: kiesDoelEnToonSpot });
                // Was de achtergrond eerder mislukt, dan krijgt de kaart bij de spot hem nu ook
                laadKaartdata().then(UI.werkKaartBij);
            });
        });
    }

    tabContainer?.addEventListener('keydown', e => {
        const knoppen = [...tabContainer.querySelectorAll('.tab-btn')];
        const nu = knoppen.indexOf(document.activeElement);
        const naar = { ArrowRight: nu + 1, ArrowLeft: nu - 1, Home: 0, End: knoppen.length - 1 }[e.key];
        if (nu < 0 || naar === undefined || e.ctrlKey || e.metaKey || e.altKey) return;
        e.preventDefault();
        const knop = knoppen[(naar + knoppen.length) % knoppen.length];
        knop.click();
        knop.focus({ preventScroll: true });
    });

    const messageInput = document.getElementById('whatsappMessage');
    if (messageInput) {
        messageInput.addEventListener('input', () => {
            clearTimeout(spotWacht);
            spotWacht = setTimeout(verwerkSpot, 350);
        });
    }

    // Ontbrekende richting aanvullen: de knop zet hem in het bericht
    document.getElementById('journey-output')?.addEventListener('click', e => {
        const knop = e.target.closest('[data-bericht]');
        if (!knop || !messageInput) return;
        clearTimeout(spotWacht);
        messageInput.value = knop.dataset.bericht;
        verwerkSpot();
        schuifNaarResultaat();
        document.querySelector('.doelkaart-station-naam')?.focus({ preventScroll: true });
    });

    // Van de radar naar de volledige analyse van één trein, en terug
    document.getElementById('radar-output')?.addEventListener('click', e => {
        const knop = e.target.closest('[data-trein]');
        if (knop) openUitRadar(knop.dataset.trein);
    });
    document.getElementById('journey-output')?.addEventListener('click', e => {
        if (!e.target.closest('[data-terug-radar]')) return;
        const trein = uitRadar?.trein;
        const tab = document.querySelector('.tab-btn[data-tab="radar"]');
        tab?.click();
        if (!toonRadarTrein(trein)) tab?.focus(); // de radar toont intussen andere berichten
    });

    // Plak-knop: één tik om het klembord in te lezen (grote tijdwinst op mobiel)
    const pasteBtn = document.getElementById('paste-btn');
    if (pasteBtn && messageInput) {
        pasteBtn.addEventListener('click', async () => {
            try {
                const text = await navigator.clipboard.readText();
                if (text) {
                    messageInput.value = text;
                    verwerkSpot();
                    schuifNaarResultaat();
                }
            } catch (e) {
                // Geen toegang tot klembord (browserrestrictie): focus als fallback
                messageInput.focus();
                pasteBtn.querySelector('span').textContent = 'Plak handmatig';
                setTimeout(() => { pasteBtn.querySelector('span').textContent = 'Plak'; }, 2500);
            }
        });
    }

    // Voorbeeld-knop: laat nieuwe gebruikers direct zien wat de tool doet
    const exampleBtn = document.getElementById('example-btn');
    if (exampleBtn && messageInput) {
        exampleBtn.addEventListener('click', () => {
            messageInput.value = EXAMPLE_MESSAGE;
            verwerkSpot();
            schuifNaarResultaat();
        });
    }

    const stationSearchInput = document.getElementById('stationSearchInput');
    if (stationSearchInput) {
        stationSearchInput.addEventListener('input', () => {
            clearTimeout(searchDebounceTimeout);
            searchDebounceTimeout = setTimeout(searchStations, 300);
        });
    }

    // Footerlinks naar tabbladen: activeer de bijbehorende tab-knop
    document.querySelectorAll('[data-tab-link]').forEach(link => {
        link.addEventListener('click', e => {
            if (e.ctrlKey || e.metaKey || e.shiftKey) return; // in een nieuw tabblad openen
            e.preventDefault();
            const knop = tabKnop(link.getAttribute('data-tab-link'));
            knop?.click();
            knop?.focus({ preventScroll: true }); // anders blijft het toetsenbord onderaan de pagina
            window.scrollTo({ top: 0, behavior: 'smooth' });
        });
    });

    // Groepsradar: meerdere berichten plakken en als geheel analyseren
    const radarInput = document.getElementById('radarInput');
    const radarBtn = document.getElementById('radar-btn');
    const radarPasteBtn = document.getElementById('radar-paste-btn');
    if (radarBtn) radarBtn.addEventListener('click', verwerkRadar);
    if (radarInput) {
        radarInput.addEventListener('input', () => {
            clearTimeout(radarWacht);
            radarWacht = setTimeout(verwerkRadar, 500);
        });
    }
    if (radarPasteBtn && radarInput) {
        radarPasteBtn.addEventListener('click', async () => {
            try {
                const text = await navigator.clipboard.readText();
                if (text) {
                    radarInput.value = text;
                    verwerkRadar();
                }
            } catch (e) {
                radarInput.focus();
            }
        });
    }
}

/** Toont een trein uit de radar als volledige analyse; het bericht komt in het veld te staan. */
function openUitRadar(id) {
    const trein = radarTrein(id);
    const analyse = trein && radarAnalyse(trein);
    const veld = document.getElementById('whatsappMessage');
    if (!analyse || !veld) return;
    veld.value = buildGroupMessage(analyse, { includeEta: false });
    uitRadar = { trein, tekst: veld.value };
    document.querySelector('.tab-btn[data-tab="spot"]')?.click();
    verwerkSpot();
    schuifNaarResultaat();
    document.querySelector('.doelkaart-station-naam')?.focus({ preventScroll: true });
}

/** Vanaf de kaart: het doelstation instellen en laten zien waar dat staat. */
function kiesDoelEnToonSpot(code) {
    kiesDoel(code);
    document.querySelector('.tab-btn[data-tab="spot"]')?.click();
    window.scrollTo({ top: 0 });
    // Niet het zoekveld zelf: dat klapt zijn lijst open en roept op een telefoon het toetsenbord op
    document.querySelector('.tab-btn[data-tab="spot"]')?.focus({ preventScroll: true });
}

/** Naar het antwoord; tijdens het laden gebeurt dat zodra het er is. */
function schuifNaarResultaat() {
    if (!klaar) naarResultaat = true;
    else if (tabKnop('radar')?.classList.contains('active')) UI.schuifInBeeld(document.getElementById('radar-output'));
    else UI.scrollNaarResultaat();
}

function verwerkRadar() {
    clearTimeout(radarWacht);
    const tekst = document.getElementById('radarInput')?.value || '';
    const uitvoer = document.getElementById('radar-output');
    if (!klaar) {
        if (uitvoer && tekst.trim()) {
            uitvoer.innerHTML = wachtHtml();
            meld('radar-status', wachtTekst());
        }
        return;
    }
    try {
        renderRadar(tekst, huidigDoel());
        telNaRust('radar', tekst.trim() ? 'radar gebruikt' : null, tekst);
    } catch (fout) {
        console.error('De radar liep vast op deze berichten.', fout);
        if (uitvoer) uitvoer.innerHTML = '<p class="error">Deze berichten kan de radar niet verwerken. Probeer een kleiner stuk.</p>';
        meld('radar-status', uitvoer?.textContent);
    }
}

function verwerkSpot() {
    clearTimeout(spotWacht);
    try {
        processMessage();
    } catch (fout) {
        console.error('De analyse liep vast op dit bericht.', fout);
        laatsteAnalyse = null;
        telNaRust('spot', 'analyse mislukt', document.getElementById('whatsappMessage')?.value);
        UI.showError('Dit bericht kan de app niet verwerken. Controleer de tekst of probeer een ander bericht.');
    }
}

function processMessage() {
    const messageInput = document.getElementById('whatsappMessage')?.value;
    if (uitRadar?.tekst !== messageInput) uitRadar = null;
    // De uitlegsectie is de landingservaring: zichtbaar zolang er nog geen
    // spot geplakt is, daarna maakt hij plaats voor de analyse
    const uitleg = document.getElementById('uitleg');
    if (uitleg) uitleg.style.display = (!messageInput || !messageInput.trim()) ? '' : 'none';

    if (!messageInput || !messageInput.trim()) {
        telNaRust('spot', null);
        laatsteAnalyse = null;
        meld('spot-status', '');
        const journeyOutput = document.getElementById('journey-output');
        if (journeyOutput) journeyOutput.innerHTML = `<p class="muted">${leegTekst}</p>`;
        const parsedOutput = document.getElementById('parsed-data-output');
        if (parsedOutput) parsedOutput.textContent = '';
        return;
    }

    if (!klaar) {
        const uitvoer = document.getElementById('journey-output');
        if (uitvoer) uitvoer.innerHTML = wachtHtml();
        meld('spot-status', wachtTekst());
        return;
    }

    // Zolang het bericht uit de radar niet is aangepast, telt wat de radar van de trein weet
    if (uitRadar) {
        laatsteAnalyse = radarAnalyse(uitRadar.trein);
    } else {
        const { parsed, spotDatum } = leesSpot(messageInput);
        laatsteAnalyse = analyseerSpot(parsed, { spotDatum });
    }
    UI.displayResults(laatsteAnalyse);
    const gelukt = laatsteAnalyse.journey?.length > 0;
    telNaRust('spot', messageInput === EXAMPLE_MESSAGE ? null : `analyse ${gelukt ? 'gelukt' : 'mislukt'}`, messageInput);
}

function searchStations() {
    if (!klaar) { // na het laden zoekt hij vanzelf
        const vak = document.getElementById('stationSearchResults');
        if (vak && document.getElementById('stationSearchInput')?.value.trim()) vak.innerHTML = wachtHtml();
        return;
    }
    const query = document.getElementById('stationSearchInput')?.value.trim();
    const { resultaten, totaal } = zoekStations(query, { max: MAX_ZOEKRESULTATEN });
    UI.renderSearchResults(resultaten, !!query, totaal);
}

// Initieer de applicatie zodra de pagina is geladen
document.addEventListener('DOMContentLoaded', () => {
    initApp();
});
