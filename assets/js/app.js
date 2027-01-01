// app.js
import { initializeData, gegevensUitOpslag } from './api.js';
import { analyseerSpot } from './richting.js';
import { leesSpot, renderRadar } from './radar.js';
import { huidigDoel, initDoelkiezer, kiesDoel } from './doelkiezer.js';
import { toonGroepenkaart } from './groepenkaart.js';
import { zoekStations } from './zoeker.js';
import * as UI from './ui.js';

const EXAMPLE_MESSAGE = '13:07 Bh ri Asd RFO 193 150 met keteltrein';

let debounceTimeout = null;
let searchDebounceTimeout = null;
let laatsteAnalyse = null; // voor de stations op de route in het zoekveld

const MAX_ZOEKRESULTATEN = 60;

async function initApp() {
    UI.toggleLoader(true);
    try {
        await initializeData();

        // UI initialiseren na succesvol laden
        initDoelkiezer({ getAnalyse: () => laatsteAnalyse, onKies: () => { processMessage(); toonRadar(); } });
        toonRadar();
        UI.renderPatronen();

        setupEventListeners();
        UI.toonOfflineMelding(gegevensUitOpslag());

        // Lees ?q= URL-parameter in (voor iOS Shortcut-integratie).
        // Let op: URLSearchParams decodeert al, dus NIET nogmaals decoderen.
        const urlParams = new URLSearchParams(window.location.search);
        const sharedText = urlParams.get('q');
        if (sharedText) {
            const messageInput = document.getElementById('whatsappMessage');
            if (messageInput) messageInput.value = sharedText;
        }

        processMessage();
        searchStations();
        if (sharedText) requestAnimationFrame(UI.scrollNaarResultaat);
    } catch (error) {
        UI.showError(`Kon de data niet laden: ${error.message}.`);
    } finally {
        UI.toggleLoader(false);
        // Ook na een mislukte start: dan staat de app er de volgende keer wel
        registerServiceWorker();
    }
}

function registerServiceWorker() {
    if ('serviceWorker' in navigator) {
        navigator.serviceWorker.register('sw.js').catch(err => {
            console.warn('Service worker registratie mislukt:', err);
        });

        // Na een release serveert de oude service worker nog één keer de oude
        // app-shell. Zodra de nieuwe SW het overneemt, laden we de pagina één
        // keer opnieuw zodat iedereen direct op de nieuwste versie zit.
        // Bij een allereerste bezoek (nog geen controller) herladen we niet.
        let hadController = !!navigator.serviceWorker.controller;
        navigator.serviceWorker.addEventListener('controllerchange', () => {
            if (!hadController) { hadController = true; return; }
            window.location.reload();
        });
    }
}

// Koppelt alle acties in de HTML aan de JavaScript-logica
function setupEventListeners() {
    const tabContainer = document.getElementById('tab-container');
    if (tabContainer) {
        tabContainer.addEventListener('click', function (e) {
            const btn = e.target.closest('.tab-btn');
            if (!btn) return;
            const tabId = btn.getAttribute('data-tab');
            document.querySelectorAll('.tab-btn').forEach(b => {
                b.classList.toggle('active', b === btn);
                b.setAttribute('aria-selected', b === btn ? 'true' : 'false');
            });
            document.querySelectorAll('.tab-panel').forEach(panel => {
                panel.classList.toggle('hidden', !panel.id.endsWith(tabId));
            });
            if (tabId === 'patronen') UI.renderVerwachtingsbord(); // 'nu' klopt dan weer
            if (tabId === 'kaart') toonGroepenkaart({ kiesDoelstation: kiesDoelEnToonSpot });
        });
    }

    const messageInput = document.getElementById('whatsappMessage');
    if (messageInput) {
        messageInput.addEventListener('input', () => {
            clearTimeout(debounceTimeout);
            debounceTimeout = setTimeout(processMessage, 350);
        });
    }

    // Ontbrekende richting aanvullen: de knop zet hem in het bericht
    document.getElementById('journey-output')?.addEventListener('click', e => {
        const knop = e.target.closest('[data-bericht]');
        if (!knop || !messageInput) return;
        clearTimeout(debounceTimeout);
        messageInput.value = knop.dataset.bericht;
        processMessage();
        UI.scrollNaarResultaat();
        document.querySelector('.doelkaart-station-naam')?.focus({ preventScroll: true });
    });

    // Plak-knop: één tik om het klembord in te lezen (grote tijdwinst op mobiel)
    const pasteBtn = document.getElementById('paste-btn');
    if (pasteBtn && messageInput) {
        pasteBtn.addEventListener('click', async () => {
            try {
                const text = await navigator.clipboard.readText();
                if (text) {
                    messageInput.value = text;
                    processMessage();
                    UI.scrollNaarResultaat();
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
            processMessage();
            UI.scrollNaarResultaat();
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
            e.preventDefault();
            const doel = link.getAttribute('data-tab-link');
            document.querySelector(`.tab-btn[data-tab="${doel}"]`)?.click();
            window.scrollTo({ top: 0, behavior: 'smooth' });
        });
    });

    // Groepsradar: meerdere berichten plakken en als geheel analyseren
    const radarInput = document.getElementById('radarInput');
    const radarBtn = document.getElementById('radar-btn');
    const radarPasteBtn = document.getElementById('radar-paste-btn');
    const runRadar = toonRadar;
    if (radarBtn) radarBtn.addEventListener('click', runRadar);
    if (radarInput) {
        radarInput.addEventListener('input', () => {
            clearTimeout(debounceTimeout);
            debounceTimeout = setTimeout(runRadar, 500);
        });
    }
    if (radarPasteBtn && radarInput) {
        radarPasteBtn.addEventListener('click', async () => {
            try {
                const text = await navigator.clipboard.readText();
                if (text) {
                    radarInput.value = text;
                    runRadar();
                }
            } catch (e) {
                radarInput.focus();
            }
        });
    }
}

/** Vanaf de kaart: het doelstation instellen en laten zien waar dat staat. */
function kiesDoelEnToonSpot(code) {
    kiesDoel(code);
    document.querySelector('.tab-btn[data-tab="spot"]')?.click();
    window.scrollTo({ top: 0 });
    // Niet het zoekveld zelf: dat klapt zijn lijst open en roept op een telefoon het toetsenbord op
    document.querySelector('.tab-btn[data-tab="spot"]')?.focus({ preventScroll: true });
}

function toonRadar() {
    renderRadar(document.getElementById('radarInput')?.value || '', huidigDoel());
}

function processMessage() {
    const messageInput = document.getElementById('whatsappMessage')?.value;
    // De uitlegsectie is de landingservaring: zichtbaar zolang er nog geen
    // spot geplakt is, daarna maakt hij plaats voor de analyse
    const uitleg = document.getElementById('uitleg');
    if (uitleg) uitleg.style.display = (!messageInput || !messageInput.trim()) ? '' : 'none';

    if (!messageInput || !messageInput.trim()) {
        laatsteAnalyse = null;
        const journeyOutput = document.getElementById('journey-output');
        if (journeyOutput) journeyOutput.innerHTML = '<p class="muted">Plak een spotbericht om het reisoverzicht te genereren.</p>';
        const parsedOutput = document.getElementById('parsed-data-output');
        if (parsedOutput) parsedOutput.textContent = '';
        return;
    }

    const { parsed, spotDatum } = leesSpot(messageInput);

    laatsteAnalyse = analyseerSpot(parsed, { spotDatum });
    UI.displayResults(laatsteAnalyse);
}

function searchStations() {
    const query = document.getElementById('stationSearchInput')?.value.trim();
    const { resultaten, totaal } = zoekStations(query, { max: MAX_ZOEKRESULTATEN });
    UI.renderSearchResults(resultaten, !!query, totaal);
}

// Initieer de applicatie zodra de pagina is geladen
document.addEventListener('DOMContentLoaded', () => {
    initApp();
});
