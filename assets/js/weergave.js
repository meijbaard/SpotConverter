// weergave.js — HTML-bouwstenen zonder DOM, los te testen: de doelkaart
// bovenaan het resultaat, de aftelling en de betrouwbaarheidsbadges.

import { getStationByCode } from './state.js';
import { padLabel } from './paden.js';
import { gemeldeCode, grensmargeTekst, vindDoel } from './message.js';

export const escHtml = s => String(s).replace(/[&<>"']/g, c => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));

/** Naam van een station voor de weergave (lange naam, anders de code). */
export const stationNaam = code => getStationByCode(code)?.name_long || code;

/**
 * Betrouwbaarheidsbadge voor een station in de tijdlijn (niet het spotstation):
 * - op een padprofiel binnen het venster: "✓ pad .08 +2"; een afgeleid of
 *   mogelijk verouderd profiel krijgt een zwakkere variant
 * - oude uitlijning op goederenpaden.csv (alleen viaPad): "✓ pad"
 * - anders "±" (berekend op afstand en snelheid)
 */
export function padBadgeHtml(station) {
    const pad = station.pad;
    if (pad && pad.opSlot) {
        const zwak = pad.bron === 'afgeleid' || pad.verouderd;
        const titel = pad.verouderd
            ? `mogelijk verouderd · ${pad.naam}`
            : (pad.bron === 'afgeleid' ? `afgeleid pad · ${pad.naam}` : pad.naam);
        return `<span class="badge badge-pad${zwak ? ' badge-pad-zwak' : ''}" title="${escHtml(titel)}">✓ ${escHtml(padLabel(pad))}</span>`;
    }
    if (!pad && station.viaPad) return '<span class="badge badge-pad">✓ pad</span>';
    const titel = pad ? ` title="${escHtml(`${padLabel(pad)} · ${pad.naam}`)}"` : '';
    return `<span class="badge badge-schatting"${titel}>±</span>`;
}

/**
 * Badge van een station in de tijdlijn. Op het spotstation staat "gespot" en
 * daarnaast het pad waarop hij reed; buiten het venster geen ±, want de spot
 * zelf is een waarneming en geen berekening.
 */
export function tijdlijnBadgeHtml(station, isSpot, verwacht = false) {
    if (isSpot && verwacht) return '<span class="badge badge-schatting">verwacht</span>';
    if (!isSpot) return padBadgeHtml(station);
    return '<span class="badge badge-gespot">gespot</span>' + (station.pad?.opSlot ? padBadgeHtml(station) : '');
}

/**
 * Live: de spot is van korter dan zes uur geleden en de trein is nog onderweg.
 * Alleen dan tellen we af en heeft "Haal ik hem nog?" zin.
 */
export function isLiveReis(journey, nu = new Date()) {
    const eerste = journey?.[0]?.finalTime;
    const laatste = journey?.[journey.length - 1]?.finalTime;
    return !!eerste && !!laatste
        && (nu - eerste) < 6 * 3600000 && (nu - eerste) > -15 * 60000
        && (laatste - nu) > -30 * 60000;
}

/** "nu", "over 12 min", "over 2 u 32 min", "8 min geleden". */
export function overTekst(minuten) {
    const n = Math.round(minuten);
    if (n === 0) return 'nu';
    const abs = Math.abs(n);
    const uren = Math.floor(abs / 60);
    const rest = abs % 60;
    const duur = [uren && `${uren} u`, rest && `${rest} min`].filter(Boolean).join(' ');
    return n > 0 ? `over ${duur}` : `${duur} geleden`;
}

/** Een rijtijd in woorden: '9 min' of '1 u 23 min'. */
export const duurTekst = minuten => overTekst(minuten).replace(/^over /, '');

/**
 * Aftelling bij de tijd op de doelkaart. `vroegst`: de trein kan aan de grens
 * staan, dus een verstreken tijd betekent niet dat hij al langs is.
 */
export function aftelTekst(finalTime, nu, vroegst = false) {
    const minuten = (finalTime - nu) / 60000;
    const tekst = overTekst(minuten);
    if (Math.round(minuten) >= 0) return vroegst ? `op zijn vroegst ${tekst}` : tekst;
    return vroegst
        ? `vroegste tijd was ${tekst}, hij kan nog komen`
        : `waarschijnlijk ${tekst} langsgekomen`;
}

const meldKlok = {};
/**
 * Laat een schermlezer een korte melding voorlezen. Die verdwijnt daarna weer: dan
 * staat er geen verouderde tijd naast het antwoord, en klinkt dezelfde tekst een
 * volgende keer opnieuw.
 */
export function meld(id, tekst) {
    const vak = document.getElementById(id);
    if (!vak) return;
    clearTimeout(meldKlok[id]);
    if (vak.textContent !== (tekst || '')) vak.textContent = tekst || '';
    if (tekst) meldKlok[id] = setTimeout(() => { vak.textContent = ''; }, 5000);
}

/** Het antwoord in één zin, voor wie het scherm niet ziet. */
export function antwoordZin(analysis, targetCode, { nu = new Date(), werkzaamheden = [] } = {}) {
    const { station, status } = vindDoel(analysis, targetCode);
    const vroegst = !!analysis.grensmarge?.gespot;
    const zinnen = [];
    if (status === 'niet-op-route') zinnen.push(`${stationNaam(targetCode)} ligt niet op deze route.`);
    if (analysis.naVertrek) zinnen.push(`${station.name}: ${duurTekst(Math.max(1, station.naVertrek))} na vertrek.`);
    else {
        const aftel = isLiveReis(analysis.journey, nu) ? `, ${aftelTekst(station.finalTime, nu, vroegst)}` : '';
        zinnen.push(`${station.name}: ${vroegst ? 'vanaf ' : ''}${station.time || 'tijd onbekend'}${aftel}.`);
    }
    if (werkzaamheden.length) zinnen.push('Let op: werkzaamheden op de route.');
    return zinnen.join(' ');
}

/**
 * Stations op de route om uit te kiezen als het doelstation er niet op ligt:
 * het eindpunt, de gemelde richting en de grotere stations, in rijvolgorde.
 * Rijdt de trein nu, dan alleen stations waar hij nog langs komt.
 */
export function keuzeStations(analysis, { nu = new Date(), max = 6, zonder = null } = {}) {
    const { journey } = analysis;
    const gemeld = gemeldeCode(analysis);
    const live = !analysis.naVertrek && isLiveReis(journey, nu); // stilstaand: hij komt overal nog
    const score = (s, i) => {
        if (i === journey.length - 1 || s.code === gemeld) return 3;
        const type = getStationByCode(s.code)?.type || '';
        return /intercity/i.test(type) ? 2 : (type ? 1 : 0);
    };
    return journey
        .map((s, i) => ({ s, i, score: score(s, i) }))
        .filter(({ s, i }) => i > 0 && s.code !== zonder && (!live || s.finalTime > nu))
        .sort((a, b) => b.score - a.score || a.i - b.i)
        .slice(0, max)
        .sort((a, b) => a.i - b.i)
        .map(({ s }) => s);
}

/**
 * De tijd bij elk station waaruit je kunt kiezen: dezelfde als na het kiezen. Elke keuze
 * krijgt zijn eigen gat, dus een tijd kan vóór die van het vorige station vallen; die
 * blijft dan weg.
 */
export function keuzeTijden(stations, tijdOp = s => s) {
    let vorige = -Infinity;
    return stations.map(s => {
        const { time, finalTime } = tijdOp(s);
        if (+finalTime < vorige) return '';
        vorige = +finalTime;
        return time;
    });
}

/** Wat er vóór of op het doelstation gebeurt en de tijd onzeker maakt. */
function doelNotities(analysis, index, werkzaamheden) {
    const regels = [];
    for (const s of analysis.journey.slice(1, index + 1)) {
        if (s.waitTime > 0) {
            regels.push(`${s.grens ? 'grensoponthoud' : 'wacht'} ±${s.waitTime} min in ${s.name}`);
        }
        if (s.kopmaken) regels.push(`maakt kop in ${s.name}`);
    }
    if (analysis.richtingSchatting) regels.push('richting geschat, die staat niet in het bericht');
    if (analysis.radar?.doorgetrokken) regels.push('als hij doorrijdt; gemeld is een richting vóór dit station');
    if (werkzaamheden.length) regels.push('werkzaamheden onderweg: kans op omleiding of uitval');
    return regels;
}

/**
 * Noemt de doelkaart de tijdmarge aan de grens? Alleen als de grens vóór het
 * getoonde station ligt. Zo niet, dan hoort de waarschuwing bij de tijdlijn.
 */
export function margeInDoelkaart(analysis, index) {
    const marge = analysis.grensmarge;
    return !!marge && analysis.journey.findIndex(s => s.code === marge.code) < index;
}

const OUD_NA_DAGEN = 3; // het bestand wordt dagelijks ververst

/** Bronregel onder een resultaat, met de peildatum van de werkzaamheden. */
export function bronregelHtml(opgehaald, nu = new Date()) {
    const d = opgehaald ? new Date(opgehaald) : null;
    let werk = 'Werkzaamheden zijn nu niet beschikbaar.';
    if (d && !isNaN(d)) {
        const dag = d.toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', ...(d.getFullYear() !== nu.getFullYear() && { year: 'numeric' }) });
        const oud = nu - d > OUD_NA_DAGEN * 86400000 ? ' (mogelijk verouderd)' : '';
        werk = `Werkzaamheden: NS-opendata, bijgewerkt op ${dag}${oud}.`;
    }
    return `<p class="bronregel">Tijden zijn berekend, geen dienstregeling van de vervoerder. ${werk} <a href="beperkingen.html">Hoe zeker is dit?</a> · <a href="bronnen.html">Alle bronnen</a></p>`;
}

/**
 * De doelkaart: wanneer komt deze trein bij jouw station, en het bericht voor
 * de groep. `werkzaamheden` zijn die tussen de spotplek en het doelstation;
 * `tijdelijkVoor` is het bewaarde doelstation als er voor deze spot een ander
 * station is aangetikt, `tijdelijk` zegt dát er een is aangetikt.
 */
export function doelKaartHtml(analysis, targetCode, { nu = new Date(), werkzaamheden = [], tijdelijk = false, tijdelijkVoor = null, tijdOp } = {}) {
    const { station, index, status } = vindDoel(analysis, targetCode);
    const spot = analysis.journey[0];
    const marge = analysis.grensmarge;
    const vroegst = !!marge?.gespot;
    const margeTelt = margeInDoelkaart(analysis, index);

    let kop = '';
    if (status === 'niet-op-route') {
        kop = `<p class="doelkaart-melding"><strong>${escHtml(stationNaam(targetCode))}</strong> ligt niet op deze route. Dit is de tijd voor de richting:</p>`;
    } else if (status === 'spotplek') {
        kop = `<p class="doelkaart-melding">${analysis.radar?.verwacht ? 'Hier verwacht' : 'Hier gespot'} om <strong>${escHtml(spot.time)}</strong>, in ${escHtml(spot.name)}.</p>`;
    }

    const stil = !!analysis.naVertrek;
    const aftelling = !stil && isLiveReis(analysis.journey, nu)
        ? `<p class="doelkaart-aftel" aria-live="off" data-aftel="${station.finalTime.getTime()}"${vroegst ? ' data-vroegst' : ''}>${aftelTekst(station.finalTime, nu, vroegst)}</p>`
        : '';

    const regels = doelNotities(analysis, index, werkzaamheden).map(r => `<li>${escHtml(r.charAt(0).toUpperCase() + r.slice(1))}</li>`);
    if (analysis.gat) regels.unshift(`<li id="gat-uitleg">${escHtml(gatTekst(analysis.gat))}</li>`);
    if (margeTelt) regels.push(`<li>${escHtml(grensmargeTekst(marge, stationNaam(marge.code)))}</li>`);

    let keuze = '';
    if (tijdelijk || tijdelijkVoor) {
        const terug = tijdelijkVoor ? `Terug naar ${escHtml(stationNaam(tijdelijkVoor))}` : 'Ander station';
        keuze = `<div class="doelkaart-keuze">
          <button type="button" class="doelkaart-station" data-doel="">${terug}</button>
          <button type="button" class="doelkaart-station" data-onthoud="${escHtml(station.code)}">Onthoud als doelstation</button>
        </div>`;
    } else if (status !== 'op-route') {
        const keuzes = keuzeStations(analysis, { nu, zonder: station.code }), tijden = keuzeTijden(keuzes, tijdOp);
        const knoppen = keuzes
            .map((s, i) => `<button type="button" class="doelkaart-station" data-doel="${escHtml(s.code)}">${escHtml(s.name)}${tijden[i] ? ` <span>${escHtml(tijden[i])}</span>` : ''}</button>`);
        if (knoppen.length) {
            keuze = `<div class="doelkaart-keuze" role="group" aria-label="Kies een ander station voor deze spot">${knoppen.join('')}</div>`;
        }
    }

    return `
      <section class="segment doelkaart" aria-label="Verwachte doorkomst op je station">
        ${kop}
        <h2 class="doelkaart-station-naam" tabindex="-1">${escHtml(station.name)}</h2>
        <p class="doelkaart-tijd">${vroegst ? '<span class="doelkaart-vanaf">vanaf</span> ' : ''}<strong>${escHtml(stil ? duurTekst(Math.max(1, station.naVertrek)) : station.time || '--:--')}</strong>${stil ? ' <span class="doelkaart-vanaf">na vertrek</span>' : ''}${padBadgeHtml(station)}</p>
        ${aftelling}
        ${regels.length ? `<ul class="doelkaart-regels">${regels.join('')}</ul>` : ''}
        ${keuze}
        <div class="wa-actions">
          <button id="wa-copy-btn" class="btn" type="button">Kopieer bericht</button>
          <button id="wa-share-btn" class="btn btn-wa" type="button">Deel</button>
        </div>
        <details class="doelkaart-bericht" id="wa-details">
          <summary>Bekijk bericht voor de groep</summary>
          <label class="wa-option">
            <input type="checkbox" id="wa-include-eta" checked />
            Verwachte doorkomst meenemen (berekend via SpotConverter)
          </label>
          <pre id="wa-msg" class="wa-msg"></pre>
        </details>
      </section>`;
}

const klok = d => d.toTimeString().slice(0, 5);

/** Waarom de tijd is verschoven (zie gat.js), met de eerder berekende tijd erbij. */
export function gatTekst({ berekend, voor, na }) {
    const waar = voor && na ? `tussen de reizigerstreinen van ${klok(voor)} en ${klok(na)}`
        : voor ? `na de reizigerstrein van ${klok(voor)}` : `vóór de reizigerstrein van ${klok(na)}`;
    return `Waarschijnlijk ${waar}. Zonder die treinen berekend: ${klok(berekend)}.`;
}

/** "de Intercity naar Enschede", met twee bestemmingen als de trein verderop splitst. */
const treinNaam = t => `${t.soort} naar ${t.eindpunten.map((code, i) => t.namen[i] || stationNaam(code)).join(' en ')}`;

/** Eén zin: past de goederentrein tussen de reizigerstreinen? */
export function oordeelTekst({ oordeel, marge, trein, ervoor, van, naar }) {
    if (!trein) return ['Past ruim.', 'In dezelfde richting rijdt er binnen een halfuur geen reizigerstrein.'];
    const waar = `Tussen ${van} en ${naar}`;
    if (oordeel === 'te-krap') return ['Te krap.', `${waar} komt de goederentrein bijna gelijk met de ${treinNaam(trein)}. Een van de twee moet waarschijnlijk wachten.`];
    const minuten = `${marge} ${marge === 1 ? 'minuut' : 'minuten'}`;
    return [oordeel === 'krap' ? 'Past, maar krap.' : 'Past ruim.', `${waar} rijdt de goederentrein ${minuten} ${ervoor ? 'achter' : 'vóór'} de ${treinNaam(trein)}.`];
}

/** De reizigerstreinen rond de doorkomst, met de goederentrein er zelf tussen. */
export function doorkomstLijstHtml({ treinen, meer, oordeel, live }, station) {
    const rijen = treinen.map(t => {
        if (t.goederen) return `<li class="doorkomst-rij doorkomst-goederen"><span class="doorkomst-tijd">±${klok(t.tijd)}</span>${live ? '<span></span>' : ''}<span><strong>Jouw goederentrein</strong></span></li>`;
        const eindigt = t.eindpunten.includes(station.code);
        // Het oordeel rekent met de aankomst; zonder die tijd lijkt het niet te kloppen
        const binnen = !t.vervalt && !t.stoptHier && t.zelfdeKant && t.stopt && t.vorige && klok(t.aankomst) !== klok(t.tijd);
        const laat = live && !t.vervalt && t.later > 0;
        const onbekend = live && t.later === null;
        const extra = [t.vervalt && '<strong>rijdt niet</strong>', t.stoptHier && '<strong>rijdt niet verder</strong>', laat && `verwacht om ${klok(t.tijd)}`, onbekend && 'geen actuele tijd', !t.stopt && !t.vervalt && 'rijdt door', t.zelfdeKant && !t.vervalt && 'zelfde kant op', binnen && `komt aan om ${klok(t.aankomst)}`].filter(Boolean).join(' · ');
        const tijd = `${t.stopt ? '' : '±'}${klok(live ? t.gepland : t.tijd)}`;
        const verschil = live ? `<span class="doorkomst-later">${laat ? `<span aria-hidden="true">+${t.later}</span><span class="alleen-voorlezen">${t.later} ${t.later === 1 ? 'minuut' : 'minuten'} te laat</span>` : ''}</span>` : '';
        return `<li class="doorkomst-rij${t.vervalt ? ' doorkomst-vervalt' : ''}"><span class="doorkomst-tijd">${tijd}</span>${verschil}<span>${escHtml(eindigt ? `${t.soort}, eindigt hier` : treinNaam(t))}${extra ? ` <span class="doorkomst-extra">${extra}</span>` : ''}</span></li>`;
    });
    const [kop, zin] = oordeel ? oordeelTekst(oordeel) : [];
    return `
        ${oordeel ? `<p class="doorkomst-oordeel${oordeel.oordeel === 'te-krap' ? ' doorkomst-let-op' : ''}"><strong>${kop}</strong> ${escHtml(zin)}</p>` : ''}
        <ul class="doorkomst-lijst${live ? ' doorkomst-live' : ''}">${rijen.join('')}</ul>
        ${treinen.length === 1 ? '<p class="somda-bron">Geen reizigerstreinen van 15 minuten ervoor tot 20 minuten erna.</p>' : ''}
        ${meer > 0 ? `<p class="somda-bron">Alleen de ${treinen.length - 1} dichtstbijzijnde; er rijden er hier nog ${meer} in dit tijdvak.</p>` : ''}
        <p class="somda-bron">${live ? `Actuele tijden van NS, ${klok(live)}.${rijen.some(r => r.includes('aria-hidden')) ? ' Achter de tijd staat hoeveel minuten te laat.' : ''}` : 'Volgens de geplande dienstregeling.'} Geen spoor- of seingegevens. ± is berekend. Bron: NDOV Loket${live ? ' en NS' : ''}.</p>`;
}
