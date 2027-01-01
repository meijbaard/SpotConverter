// dienstregeling.js — bouwt uit de analyse een doorkomststaat in de stijl van
// klassieke dienstregelingen: per station de afkorting, de voluit geschreven
// naam en V (vertrek) / D (doorkomst) / A (aankomst) met tijd. Bij wachttijd
// en kopmaken krijgt het station een A- én een V-regel.

import { KOPMAAK_MINUTEN, REKEN_SNELHEID_KMU } from './routing.js';
import { shortCode } from './message.js';
import { padLabel } from './paden.js';

const HHMM = d => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

function datumTekst(datum) {
    const weekdag = datum.toLocaleDateString('nl-NL', { weekday: 'long' });
    const maand = datum.toLocaleDateString('nl-NL', { month: 'short' }).replace('.', '');
    return `${weekdag} ${String(datum.getDate()).padStart(2, '0')} ${maand} ${datum.getFullYear()}`.toUpperCase();
}

/**
 * Aankomst en vertrek ("HH:MM") op een station waar de trein wacht of kopmaakt,
 * anders null. finalTime ligt ná het wachten en vóór het kopmaken.
 */
export function stopTijden({ finalTime, waitTime = 0, kopmaken = false, kopMinuten = 0 }) {
    if (!(waitTime > 0) && !kopmaken) return null;
    const kop = kopmaken ? (kopMinuten || KOPMAAK_MINUTEN) : 0;
    return {
        aankomst: HHMM(new Date(finalTime.getTime() - Math.max(0, waitTime) * 60000)),
        vertrek: HHMM(new Date(finalTime.getTime() + kop * 60000))
    };
}

/** Materieel als tekst, volgens dezelfde regels als het groepsbericht. */
export function materieelTekst(p) {
    const parts = [];
    if (p.carrier) parts.push(p.carrier);
    parts.push(p.locomotive || p.stock || 'tractie onbekend');
    if (p.llt) {
        parts.push('llt (losse loc)');
    } else if (p.cargoRaw) {
        let lading = `met ${p.cargoRaw}`;
        if (p.belading && p.cargo === 'container') lading += ` (${p.belading})`;
        parts.push(lading);
    }
    return parts.join(' ');
}

/**
 * Het pad waar de staat naar verwijst: dat van het doelstation als dat in een
 * padprofiel ligt, anders het eerste profielpad op de reis (bij voorkeur een
 * waar de trein binnen het venster rijdt). Null als de reis geen profiel raakt.
 */
export function padVanReis(journey, targetCode = null) {
    if (!journey) return null;
    const doel = targetCode ? journey.find((s, i) => i > 0 && s.code === targetCode) : null;
    if (doel?.pad) return doel.pad;
    const metPad = journey.filter(s => s.pad);
    return (metPad.find(s => s.pad.opSlot) || metPad[0])?.pad || null;
}

/**
 * Kopregel met het pad: "Venlo → Eindhoven, pad .08 +2". Komt of staat de trein pas
 * onderweg op het pad, dan het station waar dat is: "vanaf Amsterdam ArenA, pad .46".
 */
export function padTekst(pad, journey = []) {
    if (!pad) return '';
    const eerste = journey.find(s => s.pad?.id === pad.id);
    const onderweg = eerste && eerste.pad.minuut !== eerste.pad.start;
    let tekst = onderweg
        ? `vanaf ${eerste.name}, ${padLabel({ ...pad, minuut: eerste.pad.minuut })}`
        : `${pad.naam}, ${padLabel({ ...pad, minuut: undefined })}`;
    if (pad.verouderd) tekst += ' (mogelijk verouderd)';
    else if (pad.bron === 'afgeleid') tekst += ' (afgeleid)';
    return tekst;
}

/**
 * Bouwt de doorkomststaat: kopregels plus rijen { code, naam, type, tijd }.
 * Geeft null terug als er geen berekende reis is. Met `targetCode` noemt de
 * padregel bij voorkeur het pad van dat station.
 */
export function buildDienstregeling(analysis, datum = new Date(), { targetCode = null } = {}) {
    const journey = analysis.journey;
    if (!journey || journey.length < 2) return null;

    const laatste = journey.length - 1;
    const rijen = [];

    // Toelichtingen tussen haakjes horen niet in een klassieke staat en
    // maken de naamkolom onnodig breed ("Oosterdoksluis (brug tussen ...)")
    const kortNaam = naam => {
        const kaal = naam.replace(/\s*\(.*\)\s*$/, '');
        return kaal.length > 30 ? kaal.slice(0, 29) + '…' : kaal;
    };

    journey.forEach((station, i) => {
        const basis = { code: shortCode(station.code), naam: kortNaam(station.name) };
        if (i === 0) {
            rijen.push({ ...basis, type: 'V', tijd: station.staatTot || HHMM(station.finalTime) });
        } else if (i === laatste) {
            rijen.push({ ...basis, type: 'A', tijd: HHMM(station.finalTime) });
        } else if (stopTijden(station)) {
            const { aankomst, vertrek } = stopTijden(station);
            rijen.push({ ...basis, type: 'A', tijd: aankomst });
            rijen.push({ ...basis, type: 'V', tijd: vertrek });
        } else {
            rijen.push({ ...basis, type: 'D', tijd: HHMM(station.finalTime) });
        }
    });

    const eerste = rijen[0];
    const eind = rijen[rijen.length - 1];
    const pad = padVanReis(journey, targetCode);

    return {
        datumRegel: `DATUM: ${datumTekst(datum)}`,
        overzichtRegel: `(${eerste.code} V ${eerste.tijd} - ${eind.code} A ${eind.tijd})`,
        materieelRegel: `MATERIEEL   : ${materieelTekst(analysis.parsedMessage)}`,
        snelheidRegel: `RIJSNELHEID : ±${analysis.avgSpeedKmu || REKEN_SNELHEID_KMU} km/u (verwacht)`,
        padRegel: pad ? `PAD         : ${padTekst(pad, journey)}` : null,
        legendaRegel: 'V = vertrek · D = doorkomst · A = aankomst',
        bronRegel: 'Berekend door SpotConverter · spotconverter.tijmenopstoom.nl',
        rijen,
        bestandsnaam: `dienstregeling-${eerste.code.toLowerCase()}-${eind.code.toLowerCase()}.pdf`
    };
}

/** De stationsrijen als uitgelijnde monospace-regels (voor voorbeeld en PDF). */
export function dienstregelingRijRegels(staat) {
    const codeBreedte = Math.max(4, ...staat.rijen.map(r => r.code.length));
    const naamBreedte = Math.max(...staat.rijen.map(r => r.naam.length));
    return staat.rijen.map(r =>
        `${r.code.padEnd(codeBreedte + 2)}${r.naam.padEnd(naamBreedte + 2)}${r.type} ${r.tijd}`
    );
}

/** Volledige staat als platte tekst (het voorbeeld op de pagina). */
export function dienstregelingTekst(staat) {
    return [
        staat.datumRegel,
        '',
        staat.overzichtRegel,
        staat.materieelRegel,
        staat.snelheidRegel,
        ...(staat.padRegel ? [staat.padRegel] : []),
        '',
        ...dienstregelingRijRegels(staat),
        '',
        staat.legendaRegel
    ].join('\n');
}
