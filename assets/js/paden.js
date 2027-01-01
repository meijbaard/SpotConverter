// paden.js — goederenpaden als profiel (paden.json)
//
// Een profiel is een geordende rij punten met het aantal minuten na het eerste
// punt, plus de minuten waarop het pad daar elk uur begint. Binnen een profiel
// rekent de app met die rijtijden in plaats van met afstand en snelheid, en
// weet hij op welk pad (slot) een trein rijdt en hoeveel hij daarvan afwijkt.
//
// Alles hier is puur: geen state, geen DOM. routing.js levert de reis aan.

/**
 * Zet de ruwe inhoud van paden.json om naar profielen waarmee gerekend kan
 * worden: punten als { code, aankomst, vertrek } en de startminuten uitgeklapt
 * over het hele uur (bij interval 30 wordt [8] -> [8, 38]).
 */
export function normaliseerProfielen(padenData) {
    if (!padenData || !Array.isArray(padenData.profielen)) return [];
    const standaard = padenData.standaardVenster || {};
    const profielen = [];

    for (const ruw of padenData.profielen) {
        if (!ruw || !Array.isArray(ruw.punten) || ruw.punten.length < 2) continue;
        const punten = ruw.punten.map(p => ({
            code: String(p[0]).toUpperCase(),
            aankomst: Number(p[1]),
            vertrek: Number(p.length > 2 ? p[2] : p[1])
        }));
        if (punten.some(p => !Number.isFinite(p.aankomst) || !Number.isFinite(p.vertrek))) continue;

        const interval = Number(ruw.interval) > 0 ? Number(ruw.interval) : 60;
        const slots = new Set();
        for (const m of ruw.startminuten || []) {
            for (let basis = 0; basis < 60; basis += interval) {
                slots.add(((Number(m) + basis) % 60 + 60) % 60);
            }
        }
        if (!slots.size) continue;

        profielen.push({
            id: ruw.id,
            naam: ruw.naam || ruw.id,
            bron: ruw.bron || 'opgegeven',
            geldig: ruw.geldig || {},
            punten,
            index: new Map(punten.map((p, i) => [p.code, i])),
            slots: [...slots].sort((a, b) => a - b),
            variantVan: ruw.variantVan || null,
            dagen: ruw.dagen || [], vanaf: ruw.vanaf || '', tot: ruw.tot || '',
            voorbij: String(ruw.voorbij || punten[0].code).toUpperCase(),
            nietVia: (ruw.nietVia || []).map(c => String(c).toUpperCase()),
            regelpunten: new Set((ruw.regelpunten || []).map(c => String(c).toUpperCase())),
            venster: {
                vroeg: Number(ruw.venster?.vroeg ?? standaard.vroeg ?? 2),
                laat: Number(ruw.venster?.laat ?? standaard.laat ?? 5)
            }
        });
    }
    return profielen;
}

/**
 * Ligt de datum buiten de geldigheid van het profiel? Het profiel blijft dan
 * werken, maar wordt als 'mogelijk verouderd' getoond.
 */
export function isVerouderd(profiel, datum) {
    if (!datum || !profiel?.geldig) return false;
    const dag = `${datum.getFullYear()}-${String(datum.getMonth() + 1).padStart(2, '0')}-${String(datum.getDate()).padStart(2, '0')}`;
    const { van, tot } = profiel.geldig;
    return Boolean((van && dag < van) || (tot && dag > tot));
}

/** Woorden waarmee een melding zegt dat de trein net vertrokken is. */
export const VERTROKKEN = /(?<!\bniet )\b(ver?trokken|vertrok|vertrekt|rijdt weer|weer (rijdend|onderweg|gaan rijden))\b/i;

/** Hoeveel minuten staat een trein op minuut `minuut` nog stil op deze vaste stop? 0 als hij vertrekt. */
export function staatNog(profiel, stop, minuut) {
    const duur = stop ? stop.vertrek - stop.aankomst : 0;
    if (!duur) return 0;
    const wacht = wachtTotVolgendPad(profiel, minuut - stop.vertrek);
    return wacht <= duur + profiel.venster.vroeg ? wacht : 0;
}

/**
 * Hoe lang wacht een trein die op `minuut` op dit regelpunt aankomt? Rijdt hij op een
 * pad of er net achteraan, dan gaat hij door; anders vertrekt hij op de volgende
 * padminuut. Waar het pad zelf stilstaat (Asdar overdag) vertrekt hij altijd op een
 * padminuut: hoe later hij aankomt, hoe korter hij staat. Onderweg vertrekt hij nooit
 * vóór de padminuut; aan het begin van het pad telt de gewone speling.
 */
export function wachtOpRegelpunt(profiel, punt, minuut) {
    const start = minuut - punt.vertrek;
    const { opSlot, afwijking } = dichtstbijzijndPad(profiel, start);
    return staatNog(profiel, punt, minuut) || (opSlot && !(punt.vertrek > 0 && afwijking < 0) ? 0 : wachtTotVolgendPad(profiel, start));
}

/**
 * De variant die geldt voor een trein die op `tijdstip` bij punt `code` is, of undefined.
 * De dag en tijd waarop hij aan het pad begon tellen, teruggerekend vanaf dit punt.
 * Kan hij op beide paden zitten (rond de grens van het venster), dan wint het pad
 * waar hij het dichtst bij ligt. Met `aankomst` is `tijdstip` de aankomst op een
 * regelpunt: dan telt het pad waarop hij vandaar verder gaat, waar hij ook vandaan komt.
 * `vanaf` is het punt waar hij op het pad kwam; `tijdstip` is gerekend met `profiel`.
 */
export function geldendeVariant(profiel, profielen, code, tijdstip, aankomst = false, vanaf = code) {
    const punt = (p, c) => p.punten[p.index.get(c)];
    const rijtijd = p => (vanaf === code ? 0 : punt(p, code).aankomst - punt(p, vanaf).vertrek);
    const begin = p => {
        const hier = punt(p, code);
        // De ene variant is iets eerder bij dit punt dan de andere
        const moment = new Date(+tijdstip + (rijtijd(p) - rijtijd(profiel)) * 60000);
        const minuut = moment.getMinutes() + moment.getSeconds() / 60;
        const wacht = !aankomst ? staatNog(p, hier, minuut)
            : p.regelpunten.has(code) ? wachtOpRegelpunt(p, hier, minuut) : 0;
        const na = hier.vertrek - wacht;
        return { start: new Date(moment - na * 60000), naast: Math.abs(dichtstbijzijndPad(p, minuut - na).afwijking) };
    };
    return profielen.find(p => {
        if (p.variantVan !== profiel.id || !p.index.has(code) || !p.index.has(vanaf)) return false;
        const geldt = ({ start }) => {
            const klok = start.toTimeString().slice(0, 5);
            return p.dagen.includes(start.getDay()) && klok >= p.vanaf && klok < p.tot;
        };
        const hier = begin(p), anders = begin(profiel);
        return geldt(hier) && (aankomst || geldt(anders) || hier.naast <= anders.naast);
    });
}

/**
 * Zoekt in een reis (rij stationscodes) de stukken die een profiel volgen:
 * minstens twee opeenvolgende profielpunten in de goede volgorde. Knopen die
 * niet in het profiel staan (aansluitingen, emplacementen) mogen ertussen
 * liggen en krijgen een tijd door interpolatie op kilometers; een overgeslagen
 * profielpunt breekt het stuk.
 *
 * kmTussen(a, b) geeft de afstand tussen twee buurknopen.
 * Resultaat: [{ profiel, van, tot, minuten: Map(index -> { aankomst, vertrek }),
 *               profielPunt: Set(index) }], zonder overlap (langste stuk wint;
 *               een gedeeld begin-/eindstation mag).
 */
export function padSegmenten(codes, profielen, kmTussen = () => 1) {
    const kandidaten = [];

    for (const profiel of profielen || []) {
        if (profiel.nietVia?.some(c => codes.includes(c))) continue;
        const minstens = profiel.index.get(profiel.voorbij) ?? 0;
        let i = 0;
        while (i < codes.length) {
            const k = profiel.index.get(codes[i]);
            if (k === undefined) { i++; continue; }

            const punten = [{ i, k }];
            let laatste = { i, k };
            for (let j = i + 1; j < codes.length; j++) {
                const kj = profiel.index.get(codes[j]);
                if (kj === undefined) continue;          // tussenknoop, voorlopig
                if (kj !== laatste.k + 1) break;         // overgeslagen of terug
                laatste = { i: j, k: kj };
                punten.push(laatste);
            }

            if (punten.length >= 2) {
                if (laatste.k >= minstens) kandidaten.push(bouwSegment(profiel, punten, codes, kmTussen));
                i = laatste.i;                           // eindpunt mag een nieuw stuk beginnen
                if (profiel.index.get(codes[i]) === profiel.punten.length - 1) i++;
            } else {
                i++;
            }
        }
    }

    // Langste stukken eerst; overlappende kortere stukken vervallen
    kandidaten.sort((a, b) => (b.profielPunt.size - a.profielPunt.size) || (a.van - b.van));
    const gekozen = [];
    for (const seg of kandidaten) {
        const botst = gekozen.some(g => seg.van < g.tot && g.van < seg.tot);
        if (!botst) gekozen.push(seg);
    }
    return gekozen.sort((a, b) => a.van - b.van);
}

function bouwSegment(profiel, punten, codes, kmTussen) {
    const minuten = new Map();
    const profielPunt = new Set();

    punten.forEach(({ i, k }) => {
        const p = profiel.punten[k];
        minuten.set(i, { aankomst: p.aankomst, vertrek: p.vertrek });
        profielPunt.add(i);
    });

    // Tussenknopen: naar rato van de kilometers tussen de twee profielpunten
    for (let n = 0; n < punten.length - 1; n++) {
        const a = punten[n], b = punten[n + 1];
        if (b.i - a.i < 2) continue;
        const start = profiel.punten[a.k].vertrek;
        const eind = profiel.punten[b.k].aankomst;
        const stappen = [];
        let totaal = 0;
        for (let j = a.i; j < b.i; j++) {
            const km = Math.max(Number(kmTussen(codes[j], codes[j + 1])) || 0, 0.001);
            totaal += km;
            stappen.push(totaal);
        }
        for (let j = a.i + 1; j < b.i; j++) {
            const t = start + (eind - start) * (stappen[j - a.i - 1] / totaal);
            minuten.set(j, { aankomst: t, vertrek: t });
        }
    }

    return { profiel, van: punten[0].i, tot: punten[punten.length - 1].i, minuten, profielPunt };
}

/**
 * Het dichtstbijzijnde pad voor een trein die op `startMinuut` (minuut van het
 * uur, eventueel met decimalen) bij het eerste profielpunt zou zijn vertrokken.
 * afwijking > 0 = de trein rijdt achter het pad aan. Bij gelijke afstand wint
 * het vroegere pad (de trein loopt dan achter, niet voor).
 */
export function dichtstbijzijndPad(profiel, startMinuut) {
    const m = ((startMinuut % 60) + 60) % 60;
    let beste = null;
    for (const slot of profiel.slots) {
        let afwijking = m - slot;
        if (afwijking > 30) afwijking -= 60;
        if (afwijking <= -30) afwijking += 60;
        if (!beste
            || Math.abs(afwijking) < Math.abs(beste.afwijking) - 1e-9
            || (Math.abs(Math.abs(afwijking) - Math.abs(beste.afwijking)) <= 1e-9 && afwijking > beste.afwijking)) {
            beste = { start: slot, afwijking };
        }
    }
    const afgerond = Math.round(beste.afwijking);
    return {
        start: beste.start,
        afwijking: afgerond,
        opSlot: afgerond >= -profiel.venster.vroeg && afgerond <= profiel.venster.laat
    };
}

/** Minuten wachten tot het eerstvolgende pad (0 als de trein precies op een pad zit). */
export function wachtTotVolgendPad(profiel, startMinuut) {
    const m = ((startMinuut % 60) + 60) % 60;
    let kortste = Infinity;
    for (const slot of profiel.slots) {
        const wacht = ((slot - m) % 60 + 60) % 60;
        if (wacht < kortste) kortste = wacht;
    }
    return Math.round(kortste);
}

/** De minuut waarop het pad op dit station langskomt (of vertrekt), uit de tijd en de afwijking van de trein. */
export const padMinuutHier = (station, afwijking) =>
    ((station.finalTime.getMinutes() + (station.staatNog || 0) - afwijking) % 60 + 60) % 60;

/**
 * Korte tekst voor badge en bericht: "pad .08" of "pad .08 +2". De minuut is die van het
 * station zelf als die bekend is (`minuut`), anders die van het begin van het pad.
 */
export function padLabel(pad) {
    if (!pad) return '';
    const minuut = `.${String(pad.minuut ?? pad.start).padStart(2, '0')}`;
    if (!pad.opSlot) return `buiten pad (${minuut} ${pad.afwijking > 0 ? '+' : ''}${pad.afwijking})`;
    if (!pad.afwijking) return `pad ${minuut}`;
    return `pad ${minuut} ${pad.afwijking > 0 ? '+' : ''}${pad.afwijking}`;
}
