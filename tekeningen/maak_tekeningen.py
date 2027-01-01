#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Maakt de eigen zijaanzichten van de Vectron, de neutrale loc en de wagons als SVG.

Zelf getekend, in de trant van de tekeningen van Arthur's treinenpagina: met
schaduw en vuil, op dezelfde schaal (ongeveer 21 eenheden per meter, wielen op 118). Een nieuwe kleurstelling
is een regel in TEKENINGEN plus een regel bij "193" in materieel.json.

Gebruik: python3 tekeningen/maak_tekeningen.py
"""
import os

DOEL = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "assets", "images")
BREED, HOOG = 398, 120
# Kast: schuine voorruit, rechte neus, aan beide kanten gelijk
KAST = "M8 94 L6 72 L12 58 L27 35 Q29 32 34 32 H364 Q369 32 371 35 L386 58 L392 72 L390 94 Z"


# Zelfde belichting op alles: glans bovenaan, schaduw en remstof onderaan
LICHT = ('<linearGradient id="licht" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".28"/>'
         '<stop offset=".3" stop-color="#fff" stop-opacity="0"/><stop offset=".65" stop-color="#000" stop-opacity=".04"/>'
         '<stop offset="1" stop-color="#3a2c1e" stop-opacity=".42"/></linearGradient>')


def draaistel(x):
    wielen = "".join(
        f'<circle cx="{x + d}" cy="106" r="12.5" fill="#57504a"/><circle cx="{x + d}" cy="106" r="8.5" fill="#7b726a"/>'
        f'<circle cx="{x + d}" cy="106" r="3" fill="#3d3833"/>' for d in (-27, 27))
    return (f'{wielen}<path d="M{x - 44} 97 H{x + 44} L{x + 38} 106 H{x + 15} L{x + 10} 112 H{x - 10} L{x - 15} 106 H{x - 38} Z" fill="#4a443e"/>'
            f'<rect x="{x - 9}" y="98" width="18" height="7" fill="#6b635b"/>')


def dak():
    isolator = "".join(f'<rect x="{x}" y="24" width="4" height="8" fill="#a3493f"/>' for x in (92, 128, 176, 222, 270, 306))
    return (f'<path d="M62 28 H336" stroke="#8d8d8d" stroke-width="2"/>{isolator}'
            '<rect x="146" y="25" width="26" height="7" fill="#9a9a9a"/><rect x="196" y="26" width="20" height="6" fill="#b4b4b4"/>'
            # neergelaten stroomafnemer links, opgestoken rechts
            '<path d="M58 26 H118 M70 23 H112" stroke="#777" stroke-width="2"/>'
            '<path d="M284 27 L250 14 L292 3 M284 3 H300" stroke="#777" stroke-width="2" fill="none"/><rect x="262" y="26" width="44" height="3" fill="#777"/>')


def cabine(links):
    """Zijraam, deur, koplamp en bufferbalk; rechts is het spiegelbeeld."""
    s = ('<path d="M14 58 L28.5 36 H34 L23 60 Z" fill="#20262b"/>'
         '<path d="M40 42 H54 V58 H34 Z" fill="#2c343b"/><path d="M40 42 H45 L39 58 H34 Z" fill="#55616b"/>'
         '<rect x="62" y="40" width="15" height="50" fill="none" stroke="#000" stroke-opacity=".35"/>'
         '<rect x="65" y="44" width="9" height="13" fill="#2c343b"/>'
         '<path d="M60 62 V88 M79 62 V88" stroke="#c9c9c9" stroke-width="1.5"/>'
         '<rect x="8" y="70" width="5" height="6" fill="#fff6c8" stroke="#444" stroke-width=".8"/>'
         '<rect x="0" y="92" width="9" height="4" fill="#555"/><rect x="0" y="88" width="2.5" height="12" fill="#444"/>'
         '<path d="M8 96 H34 L30 110 H14 Z" fill="#4c4c4c"/>')
    return s if links else f'<g transform="translate({BREED} 0) scale(-1 1)">{s}</g>'


def loc(kast, frame, onder="", tekst=""):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {BREED} {HOOG}" width="{BREED}" height="{HOOG}">'
            f'<defs>{LICHT}<clipPath id="k"><path d="{KAST}"/></clipPath></defs>{dak()}{draaistel(86)}{draaistel(312)}'
            '<rect x="150" y="96" width="98" height="15" fill="#5b544d"/><rect x="156" y="99" width="38" height="9" fill="#756c63"/>'
            f'<g clip-path="url(#k)"><rect width="{BREED}" height="{HOOG}" fill="{kast}"/>{onder}'
            f'<rect y="32" width="{BREED}" height="5" fill="#8f9498"/><rect y="88" width="{BREED}" height="6" fill="{frame}"/>'
            '<path d="M90 42 H308" stroke="#000" stroke-opacity=".18"/><path d="M199 37 V88" stroke="#000" stroke-opacity=".12"/>'
            f'<rect y="32" width="{BREED}" height="62" fill="url(#licht)"/></g>'
            f'<path d="{KAST}" fill="none" stroke="#000" stroke-opacity=".45"/>{cabine(True)}{cabine(False)}{tekst}</svg>\n')


def naam(t, x, kleur, maat=24, **kw):
    extra = "".join(f' {k.replace("_", "-")}="{v}"' for k, v in kw.items())
    return (f'<text x="{x}" y="72" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="{maat}" '
            f'text-anchor="middle" fill="{kleur}"{extra}>{t}</text>')


def cabs(kleur):
    """Gekleurde koppen met een schuine rand."""
    return f'<path d="M0 32 H98 L72 94 H0 Z M398 32 H300 L326 94 H398 Z" fill="{kleur}"/>'



# --- Wagons ---

def streep(xs, y1, y2, kleur="#000", dek=.28, dik=1.2):
    return f'<path d="{" ".join(f"M{x:.1f} {y1} V{y2}" for x in xs)}" stroke="{kleur}" stroke-opacity="{dek}" stroke-width="{dik}"/>'


def reeks(a, b, stap):
    return [a + i * stap for i in range(int((b - a) / stap + 1e-6) + 1)]


def wagenstel(x):
    """Y25-draaistel: twee wielen onder een gietstalen raam."""
    wielen = "".join(f'<circle cx="{x + d}" cy="108" r="10" fill="#3f3a36"/><circle cx="{x + d}" cy="108" r="7.6" fill="#6f655c"/>'
                     f'<circle cx="{x + d}" cy="108" r="2.6" fill="#35302c"/>' for d in (-19, 19))
    return (f'{wielen}<path d="M{x - 29} 101 H{x - 10} L{x - 6} 107 H{x + 6} L{x + 10} 101 H{x + 29} L{x + 26} 108 H{x + 13} L{x + 8} 113 H{x - 8} L{x - 13} 108 H{x - 26} Z" fill="#453e38"/>'
            f'<path d="M{x - 4} 103 V111 M{x + 4} 103 V111" stroke="#877b6f" stroke-width="1.6"/>')


def wagen(breed, opbouw, onderstel="#4a4642", ligger=True, draai=46):
    """Een wagon van `breed` eenheden: opbouw boven een langsligger op y = 95."""
    buffers = "".join(f'<g transform="{t}"><rect x="0" y="95" width="9" height="4" fill="#4b4b4b"/><rect x="0" y="91" width="2.2" height="12" rx="1" fill="#333"/></g>'
                      for t in ("", f"translate({breed} 0) scale(-1 1)"))
    balk = f'<rect x="8" y="94" width="{breed - 16}" height="6" fill="{onderstel}"/><path d="M8 94.6 H{breed - 8}" stroke="#fff" stroke-opacity=".25"/>' if ligger else ""
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {breed} {HOOG}" width="{breed}" height="{HOOG}"><defs>{LICHT}'
            '<linearGradient id="ketel" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".1"/><stop offset=".22" stop-color="#fff" stop-opacity=".5"/>'
            '<stop offset=".5" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#1c140c" stop-opacity=".6"/></linearGradient></defs>'
            f'{buffers}{wagenstel(draai)}{wagenstel(breed - draai)}{balk}{opbouw}</svg>\n')


def bak(x, b, kleur, tekst="", tint="#fff"):
    """Zeecontainer met golfplaat, hoekstijlen en vuil."""
    t = f'<text x="{x + b / 2}" y="68" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="17" text-anchor="middle" fill="{tint}" fill-opacity=".85">{tekst}</text>' if tekst else ""
    return (f'<rect x="{x}" y="39" width="{b}" height="55" fill="{kleur}"/>{streep(reeks(x + 6, x + b - 6, 4.2), 42, 91, dek=.2, dik=1.7)}{t}'
            f'<rect x="{x}" y="39" width="{b}" height="55" fill="url(#licht)"/>'
            f'<path d="M{x + 1.5} 39 V94 M{x + b - 1.5} 39 V94 M{x} 40.2 H{x + b} M{x} 92.8 H{x + b}" stroke="#000" stroke-opacity=".35" stroke-width="2.6"/>')


def platte(*bakken):
    buik = '<path d="M84 99 H331 L312 106 H103 Z" fill="#3e3b38"/>' + streep(reeks(110, 306, 14), 100, 105, "#fff", .12)
    return wagen(415, buik + "".join(bakken), "#54606a")


def trailerwagen(zeil, tekst, tint):
    wiel = "".join(f'<circle cx="{x}" cy="95" r="10" fill="#25221f"/><circle cx="{x}" cy="95" r="5" fill="#8d8d8d"/>' for x in (268, 292, 316))
    return wagen(415, f'<rect x="66" y="30" width="284" height="57" fill="{zeil}"/>{streep(reeks(84, 340, 20), 33, 86, dek=.13)}'
                 f'<text x="208" y="66" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="24" text-anchor="middle" fill="{tint}">{tekst}</text>'
                 '<rect x="66" y="30" width="284" height="57" fill="url(#licht)"/><path d="M66 31 H350" stroke="#888" stroke-width="2"/><rect x="66" y="85" width="284" height="4" fill="#3a3d40"/>'
                 f'<path d="M112 89 V101 M118 89 V101" stroke="#555" stroke-width="2.5"/>{wiel}'
                 # zakwagen: de ligger loopt voor de wielen langs
                 '<path d="M8 92 H74 L86 97 H330 L342 92 H407 V99 H344 L330 109 H86 L72 99 H8 Z" fill="#6b4a3e"/><path d="M86 97.6 H330" stroke="#fff" stroke-opacity=".22"/>',
                 ligger=False, draai=42)


def auto(x, y, kleur):
    """Een SUV van 90 eenheden, wielen op y."""
    return (f'<g transform="translate({x} {y})"><path d="M2 -6 Q0 -17 8 -19 L24 -21 L36 -30 Q38 -31.5 42 -31.5 H66 Q72 -31.5 76 -27 L82 -20 Q88 -18 88 -12 V-6 Z" fill="{kleur}"/>'
            '<path d="M29 -21 L38 -28.6 H52 V-20.5 Z M55 -28.6 H65 Q69 -28.6 72 -25 L75 -20.5 H55 Z" fill="#242c33"/>'
            '<path d="M5 -13 H86" stroke="#000" stroke-opacity=".22"/><path d="M2 -7 H88" stroke="#000" stroke-opacity=".5" stroke-width="2"/>'
            '<circle cx="19" cy="-6" r="6.4" fill="#1d1b1a"/><circle cx="19" cy="-6" r="3.6" fill="#9a9a9a"/><circle cx="71" cy="-6" r="6.4" fill="#1d1b1a"/><circle cx="71" cy="-6" r="3.6" fill="#9a9a9a"/></g>')


def autowagen(kleuren):
    boven = "".join(auto(14 + i * 98, 60, k) for i, k in enumerate(kleuren[:4]))
    onder = "".join(auto(14 + i * 98, 95, k) for i, k in enumerate(kleuren[4:]))
    stijl = "".join(f'<path d="M{x} 60 V97" stroke="#8b1f1c" stroke-width="5"/><path d="M{x - 1.5} 61 V96" stroke="#fff" stroke-opacity=".25"/>' for x in (12, 109, 207, 305, 400))
    return wagen(412, f'{onder}{stijl}<rect x="8" y="59" width="396" height="5" fill="#a32622"/><path d="M8 59.6 H404" stroke="#fff" stroke-opacity=".3"/>{boven}'
                 '<path d="M8 50 H404" stroke="#77716b" stroke-width="1"/>' + streep(reeks(8, 404, 49.5), 50, 59, "#77716b", 1, 1), "#8b1f1c", draai=54)


def ketelwagen(kleur, band="", tekst=""):
    return wagen(340, f'<rect x="22" y="35" width="296" height="58" rx="17" fill="{kleur}"/>{band}<rect x="22" y="35" width="296" height="58" rx="17" fill="url(#ketel)"/>'
                 f'{streep((72, 121, 219, 268), 35, 93, dek=.22)}<rect x="154" y="29" width="32" height="7" rx="2" fill="#6d6a66"/>'
                 '<path d="M120 31 H220 M120 31 V36 M220 31 V36" stroke="#6d6a66" stroke-width="1.6"/>'
                 '<path d="M165 36 V95 M175 36 V95" stroke="#5a5651" stroke-width="1.5"/>' + "".join(f'<path d="M165 {y} H175" stroke="#5a5651"/>' for y in range(42, 95, 6))
                 + f'{tekst}<path d="M44 84 L36 95 H66 L58 84 Z M296 84 L304 95 H274 L282 84 Z" fill="#45403b"/>'
                 '<rect x="226" y="66" width="17" height="11" fill="#e9822a" stroke="#222"/><path d="M226 71.5 H243" stroke="#222"/>'
                 '<path d="M150 100 H190 V107 H150 Z" fill="#453f39"/>')


def schuifwand(kleur):
    return wagen(450, f'<path d="M14 94 V40 Q14 31 24 31 H426 Q436 31 436 40 V94 Z" fill="{kleur}"/>{streep(reeks(22, 430, 8), 41, 90, dek=.1)}'
                 '<path d="M14 94 V40 Q14 31 24 31 H426 Q436 31 436 40 V94 Z" fill="url(#licht)"/><path d="M15 39 H435" stroke="#000" stroke-opacity=".3"/>'
                 f'{streep((119, 225, 331), 38, 94, dek=.6, dik=2)}{streep((123, 229, 335), 38, 94, "#fff", .35)}'
                 '<path d="M108 66 V80 M214 66 V80 M320 66 V80" stroke="#333" stroke-width="2"/><rect x="26" y="72" width="26" height="9" fill="#f4f4f0" fill-opacity=".75"/>'
                 '<path d="M14 90 H436" stroke="#3a3a3a" stroke-width="3"/>')


def huifwagen(kleur):
    """Shimmns: schuifhuif over staalrollen."""
    kap = "M14 94 V46 Q14 33 30 33 H232 Q248 33 248 46 V94 Z"
    return wagen(262, f'<path d="{kap}" fill="{kleur}"/><path d="{kap}" fill="url(#licht)"/>{streep(reeks(36, 226, 21.1), 34, 94, dek=.32, dik=1.6)}'
                 f'{streep(reeks(38, 228, 21.1), 35, 92, "#fff", .2)}<path d="M14 94 V46 Q14 33 30 33 H32 V94 Z M248 94 V46 Q248 33 232 33 H230 V94 Z" fill="#000" fill-opacity=".2"/>'
                 '<path d="M14 90 H248" stroke="#33302d" stroke-width="3"/>')


def trechter(kleur, lading=""):
    """Open zelflosser (Falns)."""
    vorm = "M12 42 H258 V66 L236 95 H34 L12 66 Z"
    return wagen(270, f'{lading}<path d="{vorm}" fill="{kleur}"/>{streep(reeks(30, 240, 21), 44, 92, dek=.35, dik=2.4)}{streep(reeks(32, 242, 21), 44, 92, "#fff", .14)}'
                 f'<path d="{vorm}" fill="url(#licht)"/><path d="M10 42 H260" stroke="#000" stroke-opacity=".45" stroke-width="4"/><path d="M12 66 H258" stroke="#000" stroke-opacity=".35" stroke-width="1.5"/>'
                 '<rect x="186" y="71" width="24" height="9" fill="#f0eee8" fill-opacity=".7"/>')


def silowagen(kleur):
    """Gesloten zelflosser voor graan of kalk, met drie losmonden."""
    vorm = "M14 80 V44 Q16 31 34 31 H316 Q334 31 336 44 V80 L322 92 H28 Z"
    monden = "".join(f'<path d="M{x - 34} 90 H{x + 34} L{x + 11} 109 H{x - 11} Z" fill="{kleur}"/><path d="M{x - 34} 90 H{x + 34} L{x + 11} 109 H{x - 11} Z" fill="#2a1f14" fill-opacity=".38"/>' for x in (122, 175, 228))
    return wagen(350, f'{monden}<path d="{vorm}" fill="{kleur}"/>{streep(reeks(40, 310, 27), 33, 91, dek=.26, dik=1.8)}{streep(reeks(42, 312, 27), 33, 91, "#fff", .2)}'
                 f'<path d="{vorm}" fill="url(#licht)"/><path d="M40 28 H310" stroke="#6d6a66" stroke-width="2"/>{streep(reeks(40, 310, 54), 28, 32, "#6d6a66", 1, 1.6)}'
                 '<rect x="246" y="66" width="28" height="10" fill="#fff" fill-opacity=".6"/>')


KOLEN = '<path d="M16 42 Q40 30 66 37 Q92 27 124 35 Q152 27 180 36 Q212 28 254 42 Z" fill="#2b2a2a"/><path d="M50 37 L58 34 M96 33 L106 35 M150 33 L158 31 M204 34 L214 36" stroke="#6b6a68" stroke-width="1.5"/>'

TEKENINGEN = {
    "wagon_container": platte(bak(16, 128, "#b5532a"), bak(144, 128, "#e8e6e0", "", "#fff"), bak(272, 128, "#2f5d86")),
    "wagon_container2": platte(bak(16, 254, "#7d2b2b"), bak(272, 128, "#4f7355")),
    "wagon_trailer": trailerwagen("#e9e9e6", "", "#fff"),
    "wagon_trailer2": trailerwagen("#f2c31b", "", "#fff"),
    "wagon_auto": autowagen(["#d9dcde", "#23272b", "#8b9197", "#e9ebec", "#3a5a7c", "#eceeee", "#1f2326", "#9a2b28"]),
    "wagon_ketel": ketelwagen("#8f9498"),
    "wagon_ketel2": ketelwagen("#5f6a70"),
    "wagon_gas": ketelwagen("#eceae4", '<rect x="22" y="60" width="296" height="7" fill="#e07b1f"/>'),
    "wagon_dicht": schuifwand("#a9b0b3"),
    "wagon_staal": huifwagen("#5d7186"),
    "wagon_kolen": trechter("#7d3f31", KOLEN),
    "wagon_graan": silowagen("#c9bd98"),
    "wagon_kalk": silowagen("#dcdcd6"),

    # --- Locs ---
    "vectron_wit": loc("#eef0f1", "#50565b"),
    "vectron_ell": loc("#f2f4f3", "#3d4347", cabs("#3d4347") + '<path d="M98 32 H112 L86 94 H72 Z M300 32 H286 L312 94 H326 Z" fill="#7ab51d"/>',
                       naam("ELL", 199, "#7ab51d", 32)),
    "vectron_railpool": loc("#c3c8cc", "#a4abb0", cabs("#2a2e32")
                            + '<path d="M72 94 C130 62 170 92 220 80 S300 66 326 94 Z" fill="#1577bd"/>',
                            naam("RAILPOOL", 199, "#0f5f9b", 22)),
    "vectron_rfo": loc("#1d2125", "#0f1214",
                       '<path d="M84 94 L116 78 H296 L322 94 Z" fill="#3fb4e6"/><path d="M60 37 H190 L176 42 H56 Z" fill="#3fb4e6"/>'
                       '<path d="M222 78 L246 44 Q250 60 264 78 Z" fill="#3fb4e6"/>',
                       naam("RFO", 150, "#ffffff", 28)),
    "vectron_rood": loc("#c8141f", "#4b5055"),
    "vectron_dbc": loc("#e2001a", "#4b5055", "", naam("DB", 199, "#ffffff", 26)),
    "loc_neutraal": loc("#9aa3a8", "#6d757a"),
}

if __name__ == "__main__":
    for bestand, svg in TEKENINGEN.items():
        with open(os.path.join(DOEL, f"{bestand}.svg"), "w", encoding="utf-8") as f:
            f.write(svg)
    print(f"{len(TEKENINGEN)} tekeningen gemaakt")
