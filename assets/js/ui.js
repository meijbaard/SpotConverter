// ui.js
import { treinBeelden } from './beelden.js';
import { WEEKDAGEN, besteDagen, bordKernzin, verwachtVandaag, werkOpBord } from './bord.js';
import { icoon } from './iconen.js';
import { getState, getStationByCode } from './state.js';
import { werkzaamhedenOpRoute } from './routing.js';
import { kaartSegmentHtml } from './kaart.js';
import { doorkomstLijst, liveStaten } from './reizigers.js';
import { haalLive, isNabij, isVers } from './live.js';
import { renderStationInfo } from './stationinfo.js';
import { buildGroupMessage, foutUitleg, gemeldeCode, grensmargeTekst, vindDoel } from './message.js';
import {
    bronregelHtml, margeInDoelkaart,
    aftelTekst, antwoordZin, doelKaartHtml, doorkomstLijstHtml, escHtml, gatTekst, isLiveReis, meld, overTekst, padBadgeHtml, stationNaam, tijdlijnBadgeHtml
} from './weergave.js';
import { huidigDoel, kiesDoel } from './doelkiezer.js';
import { inGat, isGezien, onthoudGat, radarHerkomstHtml, zetLiveBron } from './radar.js';
import { foutDetails, herkendHtml, richtingKeuzes } from './herkenning.js';
import { buildDienstregeling, dienstregelingTekst, stopTijden } from './dienstregeling.js';
import { downloadDienstregelingPdf } from './pdfstaat.js';
import { tel } from './meting.js';

const CARRIER_SLUGS = {
    'RFO':  'RFO',
    'DBC':  'DBC',
    'HSL':  'HSL',
    'RTBC': 'RTBC',
    'RTB':  'RTBC',
    'LNS':  'SRTLNS',
    'TCS':  'TCS',
    'PKP':  'PKPC',
    'MTR':  'MTR',
    'FLP':  'FLP',
    'RRF':  'RRF',
    'RXP':  'Railexperts',
    'SBB':  'SBBC',
    'CDC':  'CDC',
    'LTE':  'LTE',
    'SR':   'Shunter',
    'VR':   'VFR',
};

export { padBadgeHtml, tijdlijnBadgeHtml };

/** "t/m ma 31 aug 05:00" — compacte weergave van een werkzaamheden-einde. */
export function werkzaamhedenTot(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d)) return '';
    const dag = d.toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short' });
    const tijd = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    return `t/m ${dag} ${tijd}`;
}

/** Legenda onder de tijdlijn; noemt alleen de soorten die in deze reis voorkomen. */
export function legendaHtml(journey) {
    const metProfiel = journey.some(s => s.pad?.opSlot);
    const zwak = journey.some(s => s.pad?.opSlot && (s.pad.bron === 'afgeleid' || s.pad.verouderd));
    // Het spotstation (index 0) toont alleen "gespot", plus het pad als hij
    // erop reed; de overige stations tonen ✓ of ±
    const oud = journey.some((s, i) => i > 0 && !s.pad && s.viaPad);
    const schatting = journey.some((s, i) => i > 0 && !s.pad?.opSlot && !(!s.pad && s.viaPad));
    const delen = [];
    if (metProfiel) delen.push('<span class="badge badge-pad">✓ pad .08 +2</span> = op het vaste goederenpad: dat komt op dit station om .08 langs, de trein rijdt er 2 min achter');
    if (zwak) delen.push('<span class="badge badge-pad badge-pad-zwak">✓ pad</span> = pad afgeleid uit spots of mogelijk verouderd');
    if (oud) delen.push('<span class="badge badge-pad">✓ pad</span> = uitgelijnd op vaste goederenpaden');
    if (schatting) delen.push('<span class="badge badge-schatting">±</span> = schatting, geen bekende vaste tijd');
    if (!delen.length) return '';
    return `<p class="reliability-legend">${delen.join(' · ')}</p>`;
}

/** Uitleg bij een route zonder resultaat, gericht op de `reden` uit de analyse. */
export function geenRouteHtml(analysis) {
    const { titel, tekst } = foutUitleg(analysis?.reden, analysis?.parsedMessage, foutDetails(analysis));
    const knoppen = richtingKeuzes(analysis).map(({ naam, bericht }) =>
        `<button type="button" class="btn btn-ghost richting-knop" data-bericht="${escHtml(bericht)}">ri ${escHtml(naam)}</button>`);
    return `
      <div class="segment segment-wit geen-route">
        <h2 class="segment-titel">${escHtml(titel)}</h2>
        <p>${escHtml(tekst)}</p>
        ${knoppen.length ? `<div class="richting-keuze" role="group" aria-label="Vul de richting aan">${knoppen.join('')}</div>` : ''}
      </div>`;
}

/**
 * Kanttekeningen bij de route: doorgetrokken eindpunt, vervallen via-punt en
 * (`metMarge`) de tijdmarge aan de grens, als de doelkaart die niet al noemt.
 */
export function routeNotitiesHtml(analysis, { metMarge = true } = {}) {
    const notities = [];
    if (analysis.richtingSchatting) {
        const { richting, goed } = analysis.richtingSchatting;
        notities.push(`<strong>Richting geschat: ${richting === 'oost' ? 'oostwaarts' : 'westwaarts'}</strong>. Die staat niet in het bericht; zo'n schatting klopt in ongeveer ${Math.round(goed * 100)}% van de gevallen. Weet je de richting? Zet er „ri” en een station bij`);
    }
    const land = analysis.parsedMessage?.richtingLand;
    if (land && !analysis.doorgetrokkenNaar && analysis.parsedMessage.routeCodes.length === 1) {
        notities.push(`gemeld is alleen <strong>ri ${escHtml(land.naam)}</strong>, zonder eindpunt; de tijden lopen tot ${escHtml(analysis.journey.at(-1).name)}`);
    }
    if (analysis.doorgetrokkenNaar) {
        notities.push(`doorgetrokken naar <strong>${escHtml(stationNaam(analysis.doorgetrokkenNaar))}</strong> (aanname)`);
    }
    if (analysis.gemeldVia) {
        notities.push(`gemeld is ri ${escHtml(stationNaam(analysis.parsedMessage.routeCodes.at(-1)))}; een trein die daarna zo verder rijdt komt daar niet, maar gaat via <strong>${escHtml(stationNaam(analysis.gemeldVia))}</strong>`);
    }
    if ((analysis.opmerkingen || []).includes('via-punt-vervallen')) {
        notities.push('een via-station uit je bericht is weggelaten, omdat de route er anders twee keer langs komt');
    }
    if (metMarge && analysis.grensmarge) {
        notities.push(escHtml(grensmargeTekst(analysis.grensmarge, stationNaam(analysis.grensmarge.code))));
    }
    if (!notities.length) return '';
    return `<p class="route-notitie">${notities.map(n => n.charAt(0).toUpperCase() + n.slice(1)).join('<br>')}</p>`;
}

/** Waarschuwingsblokje voor werkzaamheden die een route of dag raken. */
export function werkzaamhedenHtml(lijst, { context = 'route' } = {}) {
    if (!lijst.length) return '';
    const items = lijst.map(w => {
        const tot = werkzaamhedenTot(w.tot);
        const gevolg = w.gevolg ? ` — ${escHtml(w.gevolg)}` : '';
        const treinen = w.treinen ? ` · onder meer op de route van ${escHtml(w.treinen.join(', '))}` : '';
        return `<li><strong>${escHtml(w.titel)}</strong>${tot ? ` (${tot})` : ''}${gevolg}${treinen}</li>`;
    }).join('');
    const uitleg = context === 'route'
        ? 'Grote kans dat de trein wordt omgeleid of niet rijdt; de tijden hieronder gelden alleen zonder omleiding.'
        : 'Deze treinen rijden vandaag mogelijk om, of niet.';
    return `
      <div class="segment werkzaamheden-block">
        <div class="werkzaamheden-kop">${icoon('letop')}Werkzaamheden op ${context === 'route' ? 'deze route' : 'de route van een vaste trein'}</div>
        <ul class="werkzaamheden-lijst">${items}</ul>
        <p class="werkzaamheden-uitleg">${uitleg} <span class="werkzaamheden-bron">Bron: NS-opendata.</span></p>
      </div>`;
}

/** Resultaten in de Stations-tab; `totaal` is het aantal vóór de afkapping. */
export function renderSearchResults(results, hasQuery, totaal = results.length) {
    const container = document.getElementById("stationSearchResults");
    if (!container) return;
    meld('station-status', !hasQuery ? '' : !totaal ? 'Geen stations gevonden.' : `${totaal} ${totaal === 1 ? 'station' : 'stations'} gevonden.`);
    if (!hasQuery) {
        container.innerHTML = '<p class="muted">Typ een afkorting of naam om te zoeken.</p>';
        return;
    }
    if (results.length === 0) {
        container.innerHTML = '<p class="muted">Geen stations gevonden.</p>';
        return;
    }
    container.innerHTML = results.map(e => `
        <div class="station-card">
            <h2>${escHtml(e.name_long || "Onbekend")}</h2>
            <span class="station-code">${escHtml(e.code || "N/A")}</span>
        </div>`).join("")
        + (totaal > results.length ? `<p class="muted zoek-rest">De eerste ${results.length} van ${totaal}. Typ verder om te verfijnen.</p>` : '');
}

let bordGetoond = '';
let doorkomstVan = null; // [journey, index, gezien, berekende journey] van het blok rond de doorkomst
let live = null;         // actuele tijden van de NS (live.js) voor `liveVan`
let liveVan = '';
let liveBezig = null;
let getoond = null;      // { basis, doelCode, minuten, paden } van het antwoord in beeld (herzieGat)
let plek = null;         // [breedte, lengte] van de gebruiker, zolang 'Haal ik hem nog?' open staat
let kaartVan = null; // route en doelstation van de kaart in beeld

/** Verwachtingsbord: welke bekende systemen rijden vandaag doorgaans? */
export function renderVerwachtingsbord(nu = new Date()) {
    const container = document.getElementById("verwachtingsbord-output");
    const { trainPatterns, werkzaamheden } = getState();
    if (!container || !Object.keys(trainPatterns).length) return;

    const verwacht = verwachtVandaag(trainPatterns, nu);
    const rijen = verwacht.map(p => {
        const vensters = p.vensters.map(v =>
            `${v.van}–${v.tot}${v.richting ? ` ${v.richting}waarts` : ''}`).join('<br>');
        return `<li class="bord-rij">
            <span class="bord-venster">${vensters || 'tijden wisselen'}</span>
            <span class="bord-naam"><strong>${escHtml(p.name)}</strong>${p.carrier ? ` · ${escHtml(p.carrier)}` : ''}${p.nu ? ' <span class="badge badge-gespot">nu</span>' : ''}
                <small class="bord-kans">gezien op ${p.kansVandaag}% van de ${WEEKDAGEN[(nu.getDay() + 6) % 7]}en</small></span>
        </li>`;
    }).join('');

    const html = `<p class="kernzin">${escHtml(bordKernzin(verwacht))}</p>`
        + werkzaamhedenHtml(werkOpBord(werkzaamheden, verwacht, nu), { context: 'dag' })
        + (rijen ? `<ul class="bord-lijst">${rijen}</ul>
        <p class="somda-bron">Op basis van een halfjaar groepsspots. Kansen, geen dienstregeling.</p>` : '');
    if (html === bordGetoond) return;
    bordGetoond = html;
    container.innerHTML = html;
}

// 'Nu' op het bord loopt mee zolang het in beeld staat
const werkBordBij = () => { if (!document.hidden && document.getElementById('verwachtingsbord-output')?.offsetParent) renderVerwachtingsbord(); };
globalThis.document?.addEventListener('visibilitychange', werkBordBij);
if (globalThis.document) setInterval(werkBordBij, 60000);

// Een dichtgeklapte dienstregeling hoort wel op papier
let openVoorAfdruk = null;
globalThis.addEventListener?.('beforeprint', () => {
    openVoorAfdruk = document.querySelector('details.staat-block:not([open])');
    if (openVoorAfdruk) openVoorAfdruk.open = true;
});
globalThis.addEventListener?.('afterprint', () => {
    if (openVoorAfdruk) openVoorAfdruk.open = false;
    openVoorAfdruk = null;
});

export function renderPatronen() {
    const container = document.getElementById("patronen-output");
    const trainPatterns = getState().trainPatterns;
    if (!container) return;
    if (!Object.keys(trainPatterns).length) {
        const bord = document.getElementById('verwachtingsbord-output');
        if (bord) bord.innerHTML = '<p class="muted">De patronen konden niet geladen worden. Open de app opnieuw als je weer bereik hebt.</p>';
        return;
    }

    container.innerHTML = Object.values(trainPatterns).filter(p => p.name).map(p => {
        const dagen = besteDagen(p).map(([dag, kans]) => `${dag} ${kans}%`).join(', ');
        return `
        <div class="pattern-block">
            <div class="pattern-name">${escHtml(p.name)}</div>
            <div class="pattern-desc">${escHtml(p.description || '')}</div>
            <div class="pattern-route">Route: ${escHtml((p.commonRouteCodes || []).map(c => getStationByCode(c)?.name_long || c).join(" → "))}</div>
            ${dagen ? `<div class="pattern-route">Vooral op: ${dagen}</div>` : ''}
        </div>`;
    }).join("");

    renderVerwachtingsbord();
}

/** Vult het groepsbericht in de doelkaart en koppelt Kopieer en Deel. */
function setupWhatsAppBlock(analysis, targetCode) {
    const checkbox = document.getElementById('wa-include-eta');
    const msgEl = document.getElementById('wa-msg');
    const copyBtn = document.getElementById('wa-copy-btn');
    const shareBtn = document.getElementById('wa-share-btn');
    if (!msgEl) return;

    const regenerate = () => {
        msgEl.textContent = buildGroupMessage(analysis, {
            includeEta: checkbox ? checkbox.checked : true,
            targetCode
        });
    };
    regenerate();

    if (checkbox) checkbox.addEventListener('change', regenerate);

    if (copyBtn) {
        copyBtn.addEventListener('click', async () => {
            try {
                await navigator.clipboard.writeText(msgEl.textContent);
                tel('bericht gekopieerd');
                copyBtn.textContent = 'Gekopieerd!';
                meld('spot-status', 'Bericht gekopieerd.');
            } catch (e) {
                // Geen toegang tot het klembord: toon de tekst, alvast geselecteerd
                const details = document.getElementById('wa-details');
                if (details) details.open = true;
                window.getSelection()?.selectAllChildren(msgEl);
                copyBtn.textContent = 'Kopieer zelf hieronder';
                meld('spot-status', 'Kopiëren lukte niet. Het bericht staat hieronder geselecteerd.');
            }
            setTimeout(() => { copyBtn.textContent = 'Kopieer bericht'; }, 2500);
        });
    }

    if (shareBtn) {
        shareBtn.addEventListener('click', async () => {
            const text = msgEl.textContent;
            if (navigator.share) {
                try { await navigator.share({ text }); tel('bericht gedeeld'); return; } catch (e) { /* geannuleerd */ }
            } else {
                tel('bericht gedeeld');
                window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
            }
        });
    }
}

let aftelTimer = null;
globalThis.document?.addEventListener('visibilitychange', () => {
    if (!document.hidden) werkAftellingenBij();
});

/** Werkt alle aftellingen bij, zodat een open scherm langs de baan blijft kloppen. */
function werkAftellingenBij() {
    const nu = new Date();
    document.querySelectorAll('#journey-output [data-aftel]').forEach(el => {
        const tijd = new Date(Number(el.dataset.aftel));
        el.textContent = el.classList.contains('countdown')
            ? (tijd > nu ? overTekst((tijd - nu) / 60000) : '')
            : aftelTekst(tijd, nu, 'vroegst' in el.dataset);
    });
}

/** Eén timer tegelijk; stopt zodra er geen aftelling meer in beeld staat. */
function startAftellen() {
    clearInterval(aftelTimer);
    aftelTimer = document.querySelector('#journey-output [data-aftel]')
        ? setInterval(werkAftellingenBij, 30000) : null;
}

/** Na een tik op een station in de doelkaart: alleen deze spot opnieuw tonen. */
function setupDoelkeuze(analysis) {
    document.querySelectorAll('.doelkaart [data-doel]').forEach(knop => {
        knop.addEventListener('click', () => {
            displayResults(analysis, { doelCode: knop.dataset.doel || null });
            document.querySelector('.doelkaart-station-naam')?.focus({ preventScroll: true });
        });
    });
    const onthoud = document.querySelector('.doelkaart [data-onthoud]');
    onthoud?.addEventListener('click', () => {
        kiesDoel(onthoud.dataset.onthoud);
        document.querySelector('.doelkaart-station-naam')?.focus({ preventScroll: true });
    });
}

/** Brengt het antwoord in beeld na Plak, Voorbeeld of een gedeelde link. */
export function scrollNaarResultaat() {
    const antwoord = document.querySelector('#journey-output .doelkaart, #journey-output .geen-route');
    if (!antwoord) return;
    // Boven een trein uit de radar staat waar die vandaan komt: dat hoort mee in beeld
    const blok = document.querySelector('#journey-output .radar-herkomst') || antwoord;
    const { top } = blok.getBoundingClientRect(), { bottom } = antwoord.getBoundingClientRect();
    if (top >= 0 && bottom <= window.innerHeight) return;
    schuifInBeeld(blok);
}

export function schuifInBeeld(blok) {
    const rustig = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    blok?.scrollIntoView({ behavior: rustig ? 'auto' : 'smooth', block: 'start' });
}

/**
 * Toont de analyse. `doelCode` is een station dat alleen voor deze spot in de
 * doelkaart is gekozen; het bewaarde doelstation blijft staan.
 */
export function displayResults(basis, { doelCode = null } = {}) {
    clearInterval(aftelTimer);
    getoond = basis.journey?.length ? { basis, doelCode } : null;
    const analysis = getoond ? inGat(basis, doelCode || huidigDoel()) : basis;
    if (getoond) {
        Object.assign(getoond, { minuten: analysis.gat?.minuten || 0, paden: vinkjes(analysis) });
        onthoudGat(basis, doelCode || huidigDoel(), getoond.minuten);
    }
    document.getElementById('journey-output')?.classList.remove('ververst');
    const rawDataBlock = document.getElementById('parsed-data-output');
    if (rawDataBlock) rawDataBlock.textContent = JSON.stringify(analysis, null, 2);

    const journeyOutput = document.getElementById('journey-output');
    if (!analysis.journey || analysis.journey.length === 0) {
        journeyOutput.innerHTML = herkendHtml(analysis) + geenRouteHtml(analysis);
        meld('spot-status', journeyOutput.querySelector('.geen-route .segment-titel')?.textContent);
        return;
    }

    const images = treinBeelden(analysis.parsedMessage);
    const imagesHtml = images.map(img => `<img src="assets/images/${img}" alt="" onerror="this.style.display='none'" />`).join('');

    const cargoNamen = { 'uc': 'unit cargo-trein', 'militair': 'militaire trein' };
    let cargoText = "goederentrein";
    if (analysis.parsedMessage.stock) {
        cargoText = analysis.parsedMessage.stock === 'Stopmachine' ? 'werktrein' : 'treinstel';
    } else if (analysis.parsedMessage.llt) {
        cargoText = "losse lok (llt)";
    } else if (analysis.parsedMessage.cargo) {
        cargoText = cargoNamen[analysis.parsedMessage.cargo]
            || analysis.parsedMessage.cargo.charAt(0).toUpperCase() + analysis.parsedMessage.cargo.slice(1) + 'trein';
    }

    const carrier = analysis.parsedMessage.carrier;
    const locomotive = analysis.parsedMessage.locomotive;

    const carrierSlug = carrier ? CARRIER_SLUGS[carrier] : null;
    const carrierLinkHtml = carrierSlug
        ? `<a href="https://treinposities.nl/materieel/${carrierSlug}" target="_blank" rel="noopener">Over de vervoerder</a>`
        : '';

    const firstLoco = locomotive ? locomotive.split(/\s*\+\s*/)[0].replace(/\s/g, '') : null;
    const locoLinkHtml = firstLoco
        ? `<a href="https://treinposities.nl/?q=${encodeURIComponent(firstLoco)}" target="_blank" rel="noopener">Zoek locnummer</a>`
        : '';

    // Deep-link naar de tekeningenpagina op Arthur's treinenpagina
    // (afbeeldingen hotlinken mag niet volgens de gebruiksregels; linken naar de pagina wel)
    const arthur = getState().materieelDatabase.arthur;
    let arthurPath = null;
    if (arthur) {
        if (analysis.parsedMessage.stock) {
            arthurPath = arthur.materieel?.[analysis.parsedMessage.stock.toLowerCase()];
        } else if (firstLoco) {
            const serieKeys = Object.keys(arthur.series || {}).sort((a, b) => b.length - a.length);
            const serie = serieKeys.find(s => firstLoco.startsWith(s));
            if (serie) arthurPath = arthur.series[serie];
        }
    }
    const arthurLinkHtml = arthurPath
        ? `<a href="${arthur.base}${arthurPath}" target="_blank" rel="noopener">Tekening (Arthur's treinenpagina)</a>`
        : '';

    const externalLinksHtml = (carrierLinkHtml || locoLinkHtml || arthurLinkHtml)
        ? `<p class="external-links">${carrierLinkHtml}${locoLinkHtml}${arthurLinkHtml}</p>`
        : '';

    // Bij een doorgetrokken route is de gemelde richting de feitelijke; het
    // verlengde eindpunt is een aanname en wordt ook zo genoemd
    const gemeld = gemeldeCode(analysis);
    const richtingNaam = (analysis.doorgetrokkenNaar && analysis.journey.find((s, i) => i > 0 && s.code === gemeld)?.name)
        || analysis.journey[analysis.journey.length - 1].name;
    const doorgetrokkenKop = analysis.doorgetrokkenNaar
        ? ` · <span class="aanname">doorgetrokken naar ${escHtml(stationNaam(analysis.doorgetrokkenNaar))} (aanname)</span>`
        : analysis.radar?.doorgetrokken ? ' <span class="aanname">(aanname)</span>' : '';

    const headerHtml = `
      <div class="segment segment-wit journey-header">
        <div class="train-info-container">
            <div class="train-visualization" role="img" aria-label="Tekening van de trein" tabindex="0">${imagesHtml}</div>
            <div class="train-details">
                <p><strong>${carrier ? `${carrier} ${cargoText}` : (analysis.parsedMessage.stock ? 'Treinstel' : `Onbekende ${cargoText}`)}</strong></p>
                <p>${analysis.parsedMessage.stock ? 'Materieel' : 'Locomotief'}: <strong>${escHtml(locomotive || analysis.parsedMessage.stock || "Onbekend")}</strong> · richting ${escHtml(richtingNaam)}${doorgetrokkenKop}</p>
                ${externalLinksHtml}
            </div>
        </div>
      </div>
    `;

    // Kernmomenten blijven altijd zichtbaar; overige tussenstations klappen in
    const bewaardDoel = huidigDoel();
    const targetCode = doelCode || bewaardDoel;
    const doel = vindDoel(analysis, targetCode);
    const laatste = analysis.journey.length - 1;
    const isKern = (station, index) =>
        index === 0 || index === laatste || index === doel.index
        || station.waitTime > 0 || station.kopmaken
        || (analysis.doorgetrokkenNaar && index > 0 && station.code === gemeld);
    const aantalTussen = analysis.journey.filter((s, i) => !isKern(s, i)).length;
    const inklappen = aantalTussen >= 4;

    const nu = new Date();
    const stil = !!analysis.naVertrek; // staat stil: rijtijden na vertrek, geen kloktijden
    const isLive = !stil && isLiveReis(analysis.journey, nu);

    let timelineHtml = `<div class="journey-timeline${inklappen ? ' ingeklapt' : ''}" id="journey-timeline">`;
    analysis.journey.forEach((station, index) => {
        const markerClass = (index === 0 || index === laatste) ? 'start-end' : 'intermediate';
        const waitLabel = station.grens
            ? `grensoponthoud ±${station.waitTime} min`
            : `verwachte wachttijd ${station.waitTime} min`;
        const waitTimeHtml = station.waitTime > 0
            ? `<div class="timeline-wait">${waitLabel}</div>`
            : station.staatTot && !stil ? `<div class="timeline-wait">staat hier meestal tot ±${station.staatTot}</div>` : '';
        const kopmakenHtml = station.kopmaken
            ? '<div class="timeline-wait">maakt hier kop</div>' : '';
        const stop = (!stil && index > 0 && index < laatste) ? stopTijden(station) : null;
        const stopHtml = stop
            ? `<div class="timeline-stop">aankomst ${stop.aankomst} · vertrek ${stop.vertrek}</div>` : '';
        const isSpot = index === 0;
        const badge = tijdlijnBadgeHtml(station, isSpot, analysis.radar?.verwacht);
        const countdownHtml = (isLive && index > 0 && station.finalTime > nu)
            ? `<span class="countdown" aria-live="off" data-aftel="${station.finalTime.getTime()}">${overTekst((station.finalTime - nu) / 60000)}</span>` : '';
        const doelClass = (index === doel.index && doel.status === 'op-route') ? ' timeline-doel' : '';
        const tussenClass = (inklappen && !isKern(station, index)) ? ' timeline-tussen' : '';

        timelineHtml += `
            <div class="timeline-station${tussenClass}${doelClass}">
                <div class="timeline-time-col">${station.time || '--:--'}</div>
                <div class="timeline-marker-col">
                    <div class="timeline-marker ${markerClass}"></div>
                </div>
                <div class="timeline-station-name-col">
                    <span>${escHtml(station.name)}</span>${badge}${countdownHtml}
                    ${waitTimeHtml}${kopmakenHtml}${stopHtml}
                </div>
            </div>`;
    });
    timelineHtml += '</div>';
    if (inklappen) {
        timelineHtml += `<div class="timeline-toggle"><button id="timeline-toggle-btn" type="button" aria-expanded="false" aria-controls="journey-timeline">▾ toon ${aantalTussen} tussenstations</button></div>`;
    }
    const timelineSegment = `
      <div class="segment segment-wit timeline-block">
        <h2 class="segment-titel">${stil ? 'Rijtijd na vertrek' : 'Verwachte doorkomst'}</h2>
        ${stil ? '<p class="route-notitie">De trein staat stil. Achter elk station staat hoe lang het na vertrek nog rijden is, in uren en minuten.</p>' : ''}
        ${routeNotitiesHtml(analysis, { metMarge: !margeInDoelkaart(analysis, doel.index) })}
        ${timelineHtml}
        ${legendaHtml(analysis.journey)}
      </div>
    `;

    // Onderschepping: alleen bij een trein die nu onderweg is
    const onderscheppingHtml = isLive ? `
      <div class="segment segment-waas onderschepping-block">
        <h2 class="segment-titel">Haal ik hem nog?</h2>
        <p class="somda-bron">Op basis van je locatie en de verwachte doorkomsten.</p>
        <button id="onderschepping-btn" class="btn" type="button">${icoon('plaats')}<span>Kijk vanaf mijn locatie</span></button>
        <div id="onderschepping-output" role="status"></div>
      </div>` : '';

    // Een verschoven tijd ligt altijd in een gat: daarover zegt een oordeel niets
    doorkomstVan = stil ? null : [analysis.journey, doel.index, isGezien(analysis, nu) && !analysis.gat, basis.journey];
    const doorkomstHtml = `<div id="doorkomst-blok">${stil ? '' : buildDoorkomstBlok(...doorkomstVan)}</div>`;

    // Dienstregeling in doorkomststaat-stijl (Courier, kader, logo erboven)
    const staatOpen = journeyOutput.querySelector('.staat-block')?.open;
    const staat = stil ? null : buildDienstregeling(analysis, new Date(), { targetCode });
    const staatHtml = staat ? `
      <details class="segment segment-wit staat-block uitklap"${staatOpen ? ' open' : ''}>
        <summary><h2 class="segment-titel">Dienstregeling</h2></summary>
        <div class="staat-kader-wrap">
          <div class="staat-vel">
            <div class="staat-merk">
              <img class="brand-logo" src="assets/images/logo.webp" width="111" height="140" alt="" />
              <span class="staat-merknaam">SpotConverter</span>
            </div>
            <div class="staat-titel">DIENSTREGELING</div>
            <pre id="staat-pre" class="staat-kader"></pre>
          </div>
        </div>
        <div class="staat-acties">
          <button id="staat-pdf-btn" class="btn" type="button">Download als PDF</button>
        </div>
      </details>
    ` : '';

    const werkzaamheden = werkzaamhedenOpRoute(analysis.journey);
    const werkzaamhedenBlok = werkzaamhedenHtml(werkzaamheden, { context: 'route' });
    const doelkaart = doelKaartHtml(analysis, targetCode, {
        tijdOp: tijdOp(basis),
        nu,
        werkzaamheden: werkzaamhedenOpRoute(analysis.journey.slice(0, doel.index + 1)),
        tijdelijk: !!doelCode && bewaardDoel !== doelCode,
        tijdelijkVoor: doelCode && bewaardDoel !== doelCode ? bewaardDoel : null
    });
    kaartVan = [analysis.journey, targetCode, { rijdt: !stil, verwacht: !!analysis.radar?.verwacht }];
    const kaartBlok = kaartSegmentHtml(...kaartVan);
    const stationInfoBlok = '<div id="stationinfo-block"></div>';

    // Bovenaan het antwoord: de doelkaart, over de volle breedte. Daaronder
    // op brede schermen twee kolommen: links het grote werk (tijdlijn, kaart),
    // rechts het compacte. De volgorde hier is die op mobiel, en ook die waarin
    // een schermlezer en het toetsenbord er langs gaan.
    journeyOutput.innerHTML = `
      ${analysis.radar ? radarHerkomstHtml(analysis.radar) : herkendHtml(analysis)}
      ${doelkaart}
      <div class="resultaat-grid">
        <div class="res-kop">${headerHtml}${werkzaamhedenBlok}</div>
        <div class="res-breed">${timelineSegment}${onderscheppingHtml}${kaartBlok}</div>
        <div class="res-smal">${stationInfoBlok}${doorkomstHtml}</div>
        <div class="res-onder">${staatHtml}</div>
      </div>
      ${bronregelHtml(getState().werkzaamhedenOpgehaald, nu)}`;
    meld('spot-status', antwoordZin(analysis, targetCode, { nu, werkzaamheden }));
    setupWhatsAppBlock(analysis, targetCode);
    plek = null; // een eerdere locatie hoort bij het vorige antwoord
    setupDoelkeuze(basis);
    startAftellen();
    setupDienstregelingBlock(staat);
    setupTimelineToggle(aantalTussen);
    if (isLive) setupOnderschepping(analysis);
    setupSomdaZoom();
    werkLiveBij();
    renderStationInfo(targetCode);
}

/** Op welke stations een ✓ van een vast goederenpad staat. */
const vinkjes = analysis => analysis.journey.map(s => (s.viaPad ? 1 : 0)).join('');

/** Het station met de tijd die het krijgt als je het als doelstation kiest. */
export const tijdOp = basis => station => vindDoel(inGat(basis, station.code), station.code).station;

/** Iets om een element in de nieuwe inhoud terug te vinden: het hoeveelste van zijn soort. */
function vindplek(uit, el) {
    const blok = el.tagName === 'SUMMARY' && [...el.parentElement.classList].map(c => `.${CSS.escape(c)}`).join('');
    const keuze = ['data-doel', 'data-onthoud'].find(a => el.hasAttribute(a));
    const soort = el.id ? `#${CSS.escape(el.id)}` : blok ? `${blok} > summary`
        : keuze ? `[${keuze}="${CSS.escape(el.getAttribute(keuze))}"]` : el.tagName + [...el.classList].map(c => `.${CSS.escape(c)}`).join('');
    const nummer = [...uit.querySelectorAll(soort)].indexOf(el);
    return () => uit.querySelectorAll(soort)[nummer];
}

/**
 * Toont het antwoord opnieuw als de reizigerstreinen (net geladen of vertraagd) een andere
 * doorkomst waarschijnlijk maken. Pas vanaf 2 minuten, anders gaat de tijd heen en weer.
 * Wat open stond blijft open, en de focus en de plek op het scherm blijven gelijk.
 */
function herzieGat() {
    const uit = document.getElementById('journey-output');
    // Niet als het antwoord al gewist is, en niet onder een vergroting of een lopende locatievraag vandaan
    if (!getoond || !uit?.querySelector('.doelkaart') || document.querySelector('.lichtbak') || document.getElementById('onderschepping-btn')?.disabled) return false;
    const { basis, doelCode, minuten, paden } = getoond;
    const nieuw = inGat(basis, doelCode || huidigDoel());
    if ((nieuw.gat?.minuten || 0) === minuten && vinkjes(nieuw) === paden) {
        // Zelfde tijd; wel kunnen de treinen eromheen intussen later rijden
        const uitleg = document.getElementById('gat-uitleg'), tekst = nieuw.gat && gatTekst(nieuw.gat);
        if (uitleg && tekst && uitleg.textContent !== tekst) uitleg.textContent = tekst;
        return false;
    }
    const open = [...uit.querySelectorAll('details[open]')].map(d => d.className);
    const metTijd = document.getElementById('wa-include-eta')?.checked;
    const uitgeklapt = document.querySelector('#timeline-toggle-btn[aria-expanded="true"]');
    const station = document.getElementById('stationinfo-block');
    const hier = plek;
    const haalbaar = document.getElementById('onderschepping-output')?.innerHTML;
    const focus = uit.contains(document.activeElement) ? vindplek(uit, document.activeElement) : null;
    // Waar de focus op staat, of anders het bovenste onderdeel in beeld, blijft op zijn plek als er erboven een regel bij komt
    const inBeeld = el => el.offsetParent && el.getBoundingClientRect().top >= 0 && el.getBoundingClientRect().top < window.innerHeight;
    const anker = [...(focus ? [document.activeElement] : []), ...uit.querySelectorAll('.segment, summary, button, h2')].find(inBeeld);
    const vindAnker = anker && vindplek(uit, anker), hoogte = anker?.getBoundingClientRect().top, rol = window.scrollY;

    displayResults(basis, { doelCode });
    uit.classList.add('ververst'); // niet opnieuw laten invloeien
    uit.querySelectorAll('details').forEach(d => { if (open.includes(d.className)) d.open = true; });
    const vink = document.getElementById('wa-include-eta');
    if (vink && metTijd === false) { vink.checked = false; vink.dispatchEvent(new Event('change')); }
    if (uitgeklapt) document.getElementById('timeline-toggle-btn')?.click();
    // Was het stationsblok nog aan het laden, dan vult het nieuwe zich vanzelf
    if (station?.childElementCount) document.getElementById('stationinfo-block')?.replaceWith(station);
    const haalbaarNu = document.getElementById('onderschepping-output');
    if (haalbaar && haalbaarNu) haalbaarNu.innerHTML = hier ? haalbaarHtml(nieuw.journey, plek = hier) : haalbaar;
    if (focus) (focus() || uit.querySelector('.doelkaart-station-naam'))?.focus({ preventScroll: true });
    const nu = vindAnker?.();
    window.scrollTo({ top: rol, behavior: 'instant' });
    if (nu && rol > 0) window.scrollBy({ top: nu.getBoundingClientRect().top - hoogte, behavior: 'instant' });
    return true;
}

/** De somda-staat is in de smalle kolom klein; een tik opent hem schermvullend. */
function setupSomdaZoom() {
    const knop = document.querySelector('.somda-zoom-knop');
    const img = knop?.querySelector('img');
    if (!knop || !img) return;
    img.addEventListener('error', () => {
        const alleen = knop.closest('[data-alleen-somda]');
        if (alleen) { alleen.style.display = 'none'; return; }
        knop.nextElementSibling.textContent = 'De doorkomststaat van Somda is nu niet bereikbaar.';
        knop.remove();
    });
    knop.addEventListener('click', () => {
        const overlay = document.createElement('div');
        overlay.className = 'lichtbak';
        overlay.setAttribute('role', 'dialog');
        overlay.setAttribute('aria-modal', 'true');
        overlay.tabIndex = -1;
        overlay.setAttribute('aria-label', 'Vergrote doorkomststaat. Sluit met Escape of een tik.');
        const groot = document.createElement('img');
        groot.src = img.src;
        groot.alt = img.alt;
        overlay.appendChild(groot);
        const sluit = () => {
            overlay.remove();
            document.removeEventListener('keydown', opToets);
            knop.focus({ preventScroll: true });
        };
        const opToets = e => {
            if (['Escape', 'Enter', ' '].includes(e.key)) { e.preventDefault(); if (!e.repeat) sluit(); }
            if (e.key === 'Tab') e.preventDefault(); // er is hier niets anders om heen te gaan
        };
        overlay.addEventListener('click', sluit);
        document.addEventListener('keydown', opToets);
        document.body.appendChild(overlay);
        overlay.focus({ preventScroll: true });
    });
}

// Reissnelheden voor de haalbaarheidsschatting (incl. wegzetten/lopen)
const ONDERSCHEPPING_MODI = [
    { naam: 'fiets', kmU: 16, bufferMin: 2 },
    { naam: 'auto', kmU: 42, bufferMin: 4 }
];

function haversineKm(lat1, lon1, lat2, lon2) {
    const r = Math.PI / 180;
    const a = Math.sin((lat2 - lat1) * r / 2) ** 2
        + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin((lon2 - lon1) * r / 2) ** 2;
    return 2 * 6371 * Math.asin(Math.sqrt(a));
}

/** Welke komende stations je vanaf je eigen plek nog haalt. */
function haalbaarHtml(journey, [latitude, longitude]) {
    const coords = getState().stationCoords || {};
    const nu = new Date();

    const opties = journey
        .filter((s, i) => i > 0 && s.finalTime > nu && coords[s.code])
        .map(s => {
            const c = coords[s.code];
            const km = haversineKm(latitude, longitude, Number(c.lat), Number(c.lon)) * 1.3;
            const overMin = (s.finalTime - nu) / 60000;
            const modi = ONDERSCHEPPING_MODI
                .filter(m => (km / m.kmU) * 60 + m.bufferMin <= overMin)
                .map(m => m.naam);
            return { s, km, overMin, modi };
        })
        .sort((a, b) => a.km - b.km)
        .slice(0, 5);

    if (!opties.length) {
        return '<p class="muted">Geen komende stations met bekende locatie gevonden.</p>';
    }
    return `<ul class="onderschepping-lijst">${opties.map(o => {
        const oordeel = o.modi.length
            ? `<span class="badge badge-pad">haalbaar per ${o.modi.join(' of ')}</span>`
            : '<span class="badge badge-schatting">niet haalbaar</span>';
        return `<li><strong>${o.s.name}</strong> · ${o.km.toFixed(1)} km ·
            doorkomst ${o.s.time} (over ${Math.round(o.overMin)} min) ${oordeel}</li>`;
    }).join('')}</ul>
    <p class="somda-bron">Afstand hemelsbreed × 1,3; fiets ±16 km/u, auto ±42 km/u. Kom veilig en blijf van het spoor.</p>`;
}

/**
 * "Haal ik hem nog?" — vergelijkt per komend station de reistijd vanaf de
 * eigen locatie (fiets/auto, hemelsbreed × 1,3 wegfactor) met de tijd tot de
 * verwachte doorkomst. Volledig op het apparaat; de locatie verlaat de browser niet.
 */
function setupOnderschepping(analysis) {
    const btn = document.getElementById('onderschepping-btn');
    const output = document.getElementById('onderschepping-output');
    if (!btn || !output) return;
    const label = btn.querySelector('span');

    btn.addEventListener('click', () => {
        if (!navigator.geolocation) {
            output.innerHTML = '<p class="muted">Locatiebepaling is niet beschikbaar in deze browser.</p>';
            return;
        }
        plek = null; // een oude plek telt niet meer, ook niet als het nu mislukt
        btn.disabled = true;
        label.textContent = 'Locatie bepalen…';
        navigator.geolocation.getCurrentPosition(pos => {
            btn.disabled = false;
            label.textContent = 'Kijk vanaf mijn locatie';
            if (!btn.isConnected) return; // intussen staat er een ander antwoord
            plek = [pos.coords.latitude, pos.coords.longitude];
            output.innerHTML = haalbaarHtml(analysis.journey, plek);
        }, () => {
            btn.disabled = false;
            label.textContent = 'Kijk vanaf mijn locatie';
            output.innerHTML = '<p class="muted">Je locatie is niet beschikbaar. Geef de app toegang tot je locatie en probeer het opnieuw.</p>';
        }, { enableHighAccuracy: true, timeout: 8000 });
    });
}

/** Vult het dienstregeling-voorbeeld en koppelt de PDF-download. */
function setupDienstregelingBlock(staat) {
    if (!staat) return;
    const pre = document.getElementById('staat-pre');
    if (pre) pre.textContent = dienstregelingTekst(staat);
    const btn = document.getElementById('staat-pdf-btn');
    if (btn) btn.addEventListener('click', () => downloadDienstregelingPdf(staat));
}

/**
 * Wat er rond de verwachte doorkomst rijdt: de eigen lijst met reizigerstreinen, met
 * daaronder uitklapbaar de doorkomststaat van Somda. Zonder lijst staat die staat open.
 */
function buildDoorkomstBlok(journey, index, gezien, basis = journey) {
    const station = journey[index];
    if (!station?.finalTime) return '';
    const { reizigers, baanvakken } = getState();
    const lijst = reizigers && doorkomstLijst(reizigers, baanvakken, journey, index, gezien, liveVoor(basis, index));
    const titel = `<h2 class="segment-titel">Rond jouw doorkomst in ${escHtml(station.name)}</h2>`;
    if (!lijst) return `<div class="segment segment-waas somda-block" data-alleen-somda>${titel}${somdaHtml(station)}</div>`;
    return `
      <div class="segment segment-waas somda-block">
        ${titel}
        <div id="doorkomst-treinen">${doorkomstLijstHtml(lijst, station)}</div>
        <details class="uitklap-klein">
          <summary>Doorkomststaat van Somda</summary>
          ${somdaHtml(station)}
        </details>
      </div>`;
}

/** Officiële embedbare afbeeldingsfeed van somda.nl; dagnummer: 1 = maandag ... 7 = zondag. */
function somdaHtml(station) {
    const start = new Date(station.finalTime.getTime() - 10 * 60000);
    const dag = ((start.getDay() + 6) % 7) + 1;
    const tijd = `${String(start.getHours()).padStart(2, '0')}:${String(start.getMinutes()).padStart(2, '0')}`;
    const code = station.code.toLowerCase();
    const url = `https://somda.nl/feeds/image/${encodeURIComponent(code)}/${dag}/${tijd}/?limit=8&fg-color=22302a&bg-color=ffffff`;
    return `
        <button class="somda-img-wrap somda-zoom-knop" type="button" title="Tik om te vergroten" aria-label="Doorkomststaat vergroten">
          <img src="${url}" alt="Doorkomststaat ${escHtml(station.name)} rond ${station.time} (bron: somda.nl)"
               loading="lazy" />
        </button>
        <p class="somda-bron">Dienstregeling rond ±${station.time} · tik om te vergroten · bron: <a href="https://somda.nl/doorkomststaat/" target="_blank" rel="noopener">somda.nl</a></p>`;
}

function setupTimelineToggle(aantalTussen) {
    const btn = document.getElementById('timeline-toggle-btn');
    const timeline = document.getElementById('journey-timeline');
    if (!btn || !timeline) return;
    btn.addEventListener('click', () => {
        const ingeklapt = timeline.classList.toggle('ingeklapt');
        btn.setAttribute('aria-expanded', String(!ingeklapt));
        btn.textContent = ingeklapt ? `▾ toon ${aantalTussen} tussenstations` : '▴ verberg tussenstations';
    });
}

/** De reizigerstreinen zijn binnen: vul alleen het blok rond de doorkomst opnieuw. */
export function werkDoorkomstBij() {
    const blok = document.getElementById('doorkomst-blok');
    if (!blok || !doorkomstVan || !getState().reizigers || herzieGat()) return;
    if (blok.querySelector('.doorkomst-lijst')) return werkLiveBij();
    // Wie de staat van somda net vergroot of aanwijst, raakt die niet kwijt: dan pas daarna
    if (blok.contains(document.activeElement) || document.querySelector('.lichtbak')) {
        blok.addEventListener('focusout', () => setTimeout(werkDoorkomstBij), { once: true });
        return;
    }
    blok.classList.add('ververst'); // niet opnieuw laten invloeien
    blok.innerHTML = buildDoorkomstBlok(...doorkomstVan);
    setupSomdaZoom();
    werkLiveBij();
}

const statenSleutel = staten => staten.map(s => `${s.soort}/${s.code}`).join();

/** De actuele tijden, als ze bij deze doorkomst horen en nog vers zijn; anders null. */
const liveVoor = (journey, index) => isVers(live) && isNabij(journey[index].finalTime)
    && liveVan === statenSleutel(liveStaten(getState().reizigers, journey, index)) ? live : null;
zetLiveBron(liveVoor);

/**
 * Haalt de actuele tijden op en zet ze in de lijst, zolang die in beeld staat en de
 * trein binnenkort langskomt. Alleen de lijst zelf verandert: een geopende staat van
 * Somda en de plek op het scherm blijven zoals ze zijn.
 */
async function werkLiveBij() {
    const { reizigers, baanvakken } = getState();
    const vak = document.getElementById('doorkomst-treinen');
    if (!vak?.offsetParent || document.hidden || !reizigers || !doorkomstVan) return;
    const [journey, index, gezien, basis] = doorkomstVan; // de staten horen bij de berekende tijd, die niet verspringt
    const toon = () => {
        if (herzieGat()) return;
        const lijst = doorkomstLijst(reizigers, baanvakken, journey, index, gezien, liveVoor(basis, index));
        const html = lijst ? doorkomstLijstHtml(lijst, journey[index]) : '';
        const nuInBeeld = document.getElementById('doorkomst-treinen');
        if (html && nuInBeeld && nuInBeeld.dataset.html !== html) {
            nuInBeeld.innerHTML = html;
            nuInBeeld.dataset.html = html;
        }
    };
    if (!isNabij(journey[index].finalTime) || navigator.onLine === false) return toon();
    const staten = liveStaten(reizigers, basis, index);
    const sleutel = statenSleutel(staten);
    toon(); // verlopen tijden meteen weg
    if (!staten.length || sleutel === liveBezig) return;
    if (sleutel === liveVan && live && Date.now() - live.moment < 50000) return;
    liveBezig = sleutel;
    const nieuw = await haalLive(staten, { vorige: live });
    if (liveBezig !== sleutel) return; // intussen een andere trein of een ander station
    liveBezig = null;
    // Lukt het even niet, dan blijven de vorige tijden staan tot ze te oud zijn
    if (nieuw) { live = nieuw; liveVan = sleutel; }
    if (doorkomstVan?.[0] === journey && doorkomstVan[1] === index) toon();
    else werkLiveBij();
}
globalThis.document?.addEventListener('visibilitychange', werkLiveBij);
if (globalThis.document) setInterval(werkLiveBij, 60000);

/** Tekst bij gegevens uit de opslag; null als alles vers van de server komt. */
export function offlineTekst(moment, online = true) {
    if (!moment) return null;
    const van = isNaN(moment) ? '' : ` van ${moment.toLocaleString('nl-NL', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}`;
    return `${online ? 'Traag of geen bereik' : 'Offline'}: de app rekent met de opgeslagen gegevens${van}. Werkzaamheden kunnen intussen veranderd zijn.`;
}

export function toonOfflineMelding(moment) {
    const el = document.getElementById('offline-melding');
    if (!el) return;
    const tekst = offlineTekst(moment, navigator.onLine);
    el.textContent = tekst || '';
    el.hidden = !tekst;
}

/** Melding boven de tabbladen als de gegevens niet te laden zijn; null haalt hem weg. */
export function toonLaadfout(tekst, bezig = false) {
    const vak = document.getElementById('laad-melding');
    if (!vak) return;
    if (!tekst && vak.contains(document.activeElement)) document.getElementById('inhoud')?.focus({ preventScroll: true });
    vak.querySelector('p').textContent = tekst || '';
    vak.querySelector('button').setAttribute('aria-disabled', bezig);
    vak.hidden = !tekst;
}

/** De kaartachtergrond is binnen: teken alleen de kaart in het resultaat opnieuw. */
export function werkKaartBij() {
    const blok = document.querySelector('#journey-output .kaart-block');
    if (!blok || !kaartVan) return;
    const nieuw = document.createElement('div');
    nieuw.innerHTML = kaartSegmentHtml(...kaartVan);
    const inhoud = nieuw.querySelector('.kaart-block');
    if (inhoud) blok.replaceChildren(...inhoud.childNodes);
}

export function showError(message) {
    const journeyOutput = document.getElementById("journey-output");
    if (!journeyOutput) return;
    journeyOutput.innerHTML = "";
    const p = document.createElement("p");
    p.className = "error";
    p.textContent = message; // textContent: geen HTML-injectie via foutmeldingen
    journeyOutput.appendChild(p);
    meld('spot-status', message);
}
