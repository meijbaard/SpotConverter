// thema.js — lichte of donkere weergave. Gewoon script in de <head> (geen
// module), zodat de kleuren staan vóór de eerste weergave. Standaard volgt de
// app het toestel; een eigen keuze wordt alleen op dit apparaat onthouden.
(function () {
    'use strict';
    var SLEUTEL = 'sc-thema';
    var systeem = window.matchMedia('(prefers-color-scheme: dark)');

    function bewaard() {
        try {
            var keuze = localStorage.getItem(SLEUTEL);
            return keuze === 'donker' || keuze === 'licht' ? keuze : null;
        } catch (e) { return null; /* privémodus */ }
    }
    function bewaar(keuze) {
        try {
            if (keuze) localStorage.setItem(SLEUTEL, keuze);
            else localStorage.removeItem(SLEUTEL);
        } catch (e) { /* privémodus: geldt dan tot het herladen */ }
    }

    var keuze = bewaard();

    function pasToe() {
        var donker = keuze ? keuze === 'donker' : systeem.matches;
        document.documentElement.dataset.thema = donker ? 'donker' : 'licht';
        var balk = document.querySelector('meta[name="theme-color"]');
        if (balk) balk.content = donker ? '#1a231e' : '#2b5c45';
        document.querySelectorAll('[data-thema-knop]').forEach(function (knop) {
            knop.hidden = false;
            knop.setAttribute('aria-pressed', String(donker));
        });
    }

    pasToe();
    if (systeem.addEventListener) systeem.addEventListener('change', pasToe);
    else systeem.addListener(pasToe); // Safari 13 en ouder
    window.addEventListener('storage', function (e) {
        if (e.key === SLEUTEL || e.key === null) { keuze = bewaard(); pasToe(); }
    });
    document.addEventListener('DOMContentLoaded', pasToe);
    document.addEventListener('click', function (e) {
        if (!e.target.closest('[data-thema-knop]')) return;
        var nieuw = document.documentElement.dataset.thema === 'donker' ? 'licht' : 'donker';
        // Gelijk aan het toestel: dan weer gewoon het toestel volgen
        keuze = nieuw === (systeem.matches ? 'donker' : 'licht') ? null : nieuw;
        bewaar(keuze);
        pasToe();
    });
})();
