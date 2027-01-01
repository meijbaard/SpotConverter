#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Maakt de eigen zijaanzichten van de Vectron, de neutrale loc en de wagons als SVG.

Zelf getekend, in de trant van de tekeningen van Arthur's treinenpagina: met
schaduw en vuil, op dezelfde schaal (ongeveer 21 eenheden per meter, wielen op 119). Een nieuwe kleurstelling
is een regel in TEKENINGEN plus een regel bij "193" in materieel.json.

Gebruik: python3 tekeningen/maak_tekeningen.py
"""
import os

DOEL = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "assets", "images")
BREED, HOOG = 398, 120
# Zelfde belichting op alles: glans bovenaan, schaduw en remstof onderaan
LICHT = ('<linearGradient id="licht" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".28"/>'
         '<stop offset=".3" stop-color="#fff" stop-opacity="0"/><stop offset=".65" stop-color="#000" stop-opacity=".04"/>'
         '<stop offset="1" stop-color="#3a2c1e" stop-opacity=".42"/></linearGradient>')


# --- Vectron ---
# Maten naar het echte voorbeeld: 18,98 m lang, draaistellen 9,5 m uit elkaar,
# wielbasis 3 m, wielen 1,25 m. Een Vectron heeft geen zijraam in de cabine: alleen
# een ruitje in de deur, en de voorruit als donkere rand langs de schuine neus.

KAST = "M12 89 L10.5 70 L12 66 L26 43.5 Q28.5 39.5 34 39 H364 Q369.5 39.5 372 43.5 L386 66 L387.5 70 L386 89 Z"


def spiegel(s):
    """Hetzelfde aan beide kanten."""
    return f'{s}<g transform="translate({BREED} 0) scale(-1 1)">{s}</g>'


def rechthoek(x, y, b, h, kleur, **kw):
    extra = "".join(f' {k.replace("_", "-")}="{v}"' for k, v in kw.items())
    return f'<rect x="{x}" y="{y}" width="{b}" height="{h}" fill="{kleur}"{extra}/>'


def lijn(d, kleur, dik=1.0, **kw):
    extra = "".join(f' {k.replace("_", "-")}="{v}"' for k, v in kw.items())
    return f'<path d="{d}" stroke="{kleur}" stroke-width="{dik}" fill="none"{extra}/>'


def wiel(x):
    return (f'<circle cx="{x}" cy="106.5" r="13" fill="#3b2f26"/><circle cx="{x}" cy="106.5" r="11.6" fill="#8b7b69"/>'
            f'<circle cx="{x}" cy="106.5" r="10.3" fill="#5d4d3e"/><circle cx="{x}" cy="106.5" r="7" fill="#6f5e4c"/>'
            f'<circle cx="{x}" cy="106.5" r="4.6" fill="#40342a"/><circle cx="{x}" cy="106.5" r="2" fill="#8b7b69"/>')


def vectron_draaistel():
    """Draaistel met raam, schroefveren, dempers en zandstrooiers, rond x = 102."""
    s = wiel(71) + wiel(133)
    # raam boven de wielen langs, verlaagd in het midden
    s += '<path d="M52 97 H152 V102 H145 L141 98.5 H125 L120 104 V109 H84 V104 L79 98.5 H63 L59 102 H52 Z" fill="#4b3d31"/>'
    s += '<path d="M52 97.6 H152" stroke="#9a8975" stroke-width=".9"/>' + rechthoek(86, 103, 32, 8, "#5e4e3f") + rechthoek(88, 104.5, 28, 1.2, "#8b7b69")
    for x in (71, 133):  # aspot met veer
        s += rechthoek(x - 4.5, 99, 9, 6, "#54463a") + lijn(f"M{x - 4} 100.5 H{x + 4} M{x - 4} 102.5 H{x + 4}", "#a08f7a", .8)
    for x in (90, 97, 104, 111):  # secundaire vering
        s += rechthoek(x, 94.5, 4, 8, "#3a2f26") + lijn(f"M{x} 96.5 H{x + 4} M{x} 98.5 H{x + 4} M{x} 100.5 H{x + 4}", "#a08f7a", .8)
    s += lijn("M120 100 L150 104", "#8b7b69", 1.8) + lijn("M149 104 H157", "#4b3d31", 2.6)   # slingerdemper
    s += lijn("M56 101 V112 L60 116 M148 101 V112 L144 116", "#4b3d31", 1.6)                   # zandstrooiers
    s += rechthoek(97, 111, 10, 4, "#40342a")
    return s


def vectron_neus():
    """Bufferbalk, buffer, baanruimer en luchtslangen aan het eind."""
    return (rechthoek(0, 92, 2.4, 11, "#3c3f42", rx=.8) + rechthoek(2, 95.5, 9, 4.6, "#6d7277") + lijn("M2 96.4 H11", "#a9aeb2", .8)
            + '<path d="M11 89 H50 V97 H44 L40 101 H14 L11 97 Z" fill="#54595e"/>' + rechthoek(14, 92, 8, 6, "#2d3033")
            + '<path d="M17 101 H42 L38 112 L34 115.5 H20 L16 111 Z" fill="#5d4d3e"/><path d="M19 103 H39 M18.5 106.5 H38" stroke="#8b7b69" stroke-width=".9"/>'
            + lijn("M9 99 Q7.5 105 10.5 108", "#2b2b2b", 1.3))


def vectron_dak():
    """Dakuitrusting: hoogspanningsleiding op isolatoren en vier stroomafnemers, één opgestoken."""
    s = ""
    for x in (88, 104, 122, 150, 214, 232, 262, 286, 302, 318):
        s += rechthoek(x, 34, 3, 8, "#4d5256") + lijn(f"M{x - .8} 36 H{x + 3.8} M{x - .8} 38.4 H{x + 3.8}", "#8d9398", .9)
    s += lijn("M84 33 H330", "#8e9499", 1.3)
    for a, b in ((52, 104), (106, 156), (296, 348)):  # neergelaten: dubbele arm met sleepstuk
        s += lijn(f"M{a} 30.5 H{b}", "#b5504a", 1.6) + lijn(f"M{a + 3} 33 L{b - 8} 31.5", "#84898d", 1.2) + lijn(f"M{a + 2} 28.4 H{a + 15} M{a + 4} 28.4 V31", "#6b7075", 1.2)
    s += rechthoek(163, 31, 12, 8, "#7d8286") + rechthoek(177, 34, 9, 5, "#a4a9ad") + rechthoek(190, 32.5, 16, 6.5, "#8b9094") + lijn("M166 31 V27.5 M172 31 V28.5", "#5a5f63", 1.5)
    s += rechthoek(240, 35, 14, 4, "#a4a9ad")
    # opgestoken: onderarm, bovenarm, koppelstang en sleepstuk
    s += lijn("M284 33 L254 18.5 L290 4", "#6b7075", 1.7) + lijn("M279 33.5 L255.5 21", "#8e9499", .9) + lijn("M257 17 L291 6.5", "#b5504a", .7)
    s += lijn("M283 3.6 H300 M284 1.6 H299 M283 3.6 L281 5.4 M300 3.6 L302 5.4", "#55595d", 1.2) + rechthoek(274, 32, 18, 3, "#6b7075")
    return s + spiegel(lijn("M40 39 V34.5 M38.6 34.5 H41.4", "#6b7075", 1.1))


def vectron_kast(kast, verf, frame, dak, lijnkleur, rail, glas):
    """De kast met verf, deuren, roosters, koplampen en opschriften."""
    s = f'<g clip-path="url(#k)"><rect width="{BREED}" height="{HOOG}" fill="{kast}"/>{verf}'
    # verdiept dak met luchtroosters
    s += f'<path d="M77 38 H321 V49 H77 Z" fill="{dak}"/>'
    for a, b in ((79, 133), (265, 319)):
        s += rechthoek(a, 42.5, b - a, 5, "#33373a") + streep([a + 2 + n * 2.6 for n in range(int((b - a - 3) / 2.6) + 1)], 42.5, 47.5, "#7d8387", .8, .8)
    s += lijn("M133 43 H265 M133 46 H265", "#000", .7, stroke_opacity=.3) + lijn("M77 49.3 H321", "#000", .8, stroke_opacity=.4)
    s += f'<rect y="39" width="{BREED}" height="50" fill="url(#licht)"/></g>'
    # naden tussen kop, deur en machineruimte
    s += spiegel(lijn("M33.5 64 V89 M77 49 V89 M12 66.5 H53", lijnkleur, .7, stroke_opacity=.38))
    s += lijn("M140 50 V88 M199 50 V88 M258 50 V88", lijnkleur, .6, stroke_opacity=.2) + lijn("M70 84.6 H328", lijnkleur, .6, stroke_opacity=.3)
    # onderrand van de kast en het onderstel
    s += f'<path d="M12 88 H386 L385.5 94 H12.5 Z" fill="{frame}"/>' + lijn("M12 88.4 H386", "#fff", .7, stroke_opacity=.3) + lijn("M12.5 94 H385.5", "#000", .9, stroke_opacity=.5)
    s += "".join(rechthoek(x, 90, 5, 2.2, "#1e2022") for x in (84, 116, 152, 241, 277, 309))
    kop = ('<path d="M12.6 65.5 L26.2 43.8 L30.4 44.4 L17.4 66 Z" fill="#1b2126"/><path d="M15 64.6 L27.4 45.2" stroke="#7f95a3" stroke-width="1"/>' if glas else "")
    # koplampen in hun donkere huis
    kop += '<path d="M11.4 74 L17.5 75 L18.5 85.5 L12 86 Z" fill="#23282c"/>' + rechthoek(12.4, 76, 3.8, 3.6, "#fff3bf") + rechthoek(12.8, 81.6, 3.6, 2.8, "#c8342b")
    # deur met ruitje, klink, treden en handstangen
    kop += rechthoek(53, 51, 16, 37.4, "#000", fill_opacity=.05) + lijn("M53 88 V52.5 Q53 51 54.5 51 H67.5 Q69 51 69 52.5 V88", lijnkleur, 1, stroke_opacity=.62)
    kop += rechthoek(57, 54, 8, 10.5, "#1b2126", rx=1.2) + '<path d="M58 63.5 V55 H61.5 Z" fill="#9fb2bd" fill-opacity=".75"/>' + rechthoek(64, 71.5, 3, 1.4, "#22272a")
    kop += lijn("M50.6 57 V88 M71.4 57 V88", rail, 1.2) + lijn("M50.6 57 H52.4 M71.4 57 H69.6", rail, 1)
    kop += lijn("M55 94 V107 M67 94 V107 M55 99 H67 M55 104 H67 M55 107 H67", "#7d8286", 1.1)
    kop += rechthoek(73.2, 55.5, 3, 5, "#22272a", rx=.6)  # spiegelcamera
    s += spiegel(kop) + f'<path d="{KAST}" fill="none" stroke="#14171a" stroke-opacity=".6" stroke-width=".9"/>'
    return s + "".join(rechthoek(x, 81, b, 1.3, lijnkleur, fill_opacity=.55) for x, b in ((292, 24), (82, 9), (94, 5)))


def loc(kast, frame, verf="", tekst="", dak="#6a7075", lijnkleur="#000", rail="#c7ccd0", glas=True):
    buik = (rechthoek(160, 94, 78, 6, "#4a4e52") + '<path d="M168 100 H230 L226 112 H172 Z" fill="#5d4d3e"/>' + lijn("M170 103 H228 M171 107 H227", "#8b7b69", .9)
            + rechthoek(190, 101, 18, 9, "#40342a") + rechthoek(154, 96, 10, 10, "#54463a") + rechthoek(234, 96, 10, 10, "#54463a"))
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {BREED} {HOOG}" width="{BREED}" height="{HOOG}">'
            f'<defs>{LICHT}<clipPath id="k"><path d="{KAST}"/></clipPath></defs>{vectron_dak()}<path d="M50 94 H348 V99 H50 Z" fill="#2c2621"/>'
            f'{buik}{spiegel(vectron_draaistel())}{spiegel(vectron_neus())}{vectron_kast(kast, verf, frame, dak, lijnkleur, rail, glas)}{tekst}</svg>\n')


def naam(t, x, kleur, maat=24, y=77, **kw):
    extra = "".join(f' {k.replace("_", "-")}="{v}"' for k, v in kw.items())
    return (f'<text x="{x}" y="{y}" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="{maat}" '
            f'text-anchor="middle" fill="{kleur}"{extra}>{t}</text>')


HAAI = ('<path d="M196 73 C214 60 240 56 262 60 C266 54 273 50 281 49.5 C277 55 277 59 279 63 C292 66 303 68 313 69 C318 63 325 59 331 58 '
        'C327 65 327 70 331 79 C324 77 318 75 312 73.5 C296 77 282 78 268 77.5 C265 82 259 85 251 86 C254 82 254 79 253 77 C232 77 212 77 196 73 Z" fill="#8fd3ef"/>'
        '<path d="M200 74 C222 78 248 78.500 262 77 C240 72 220 72 200 74 Z" fill="#fff"/><circle cx="213" cy="67.500" r="1.500" fill="#14171a"/>'
        '<path d="M232 64 Q229 69 232 74 M236 63.500 Q233 69 236 74 M240 63 Q237 69 240 74" stroke="#14171a" stroke-width="1" fill="none"/>')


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
    "vectron_wit": loc("#eceeef", "#565c61"),
    "vectron_rood": loc("#d0161f", "#4f5459", lijnkleur="#1a0203"),
    "vectron_dbc": loc("#e2001a", "#4f5459", lijnkleur="#1a0203",
                       tekst='<rect x="181" y="55" width="36" height="25" rx="3" fill="#fff"/><rect x="183.500" y="57.500" width="31" height="20" rx="1.500" fill="#e2001a"/>' + naam("DB", 199, "#fff", 17, 73.6)),
    "vectron_ell": loc("#f1f3f2", "#3d4347", '<path d="M0 38 H52 L36 90 H0 Z M398 38 H346 L362 90 H398 Z" fill="#454c51"/>'
                       '<path d="M52 38 H60 L44 90 H36 Z M346 38 H338 L354 90 H362 Z" fill="#7ab51d"/><path d="M77 84 H321 V90 H77 Z" fill="#7ab51d"/>',
                       naam("ELL", 199, "#454c51", 27, 78)),
    "vectron_railpool": loc("#c5cacd", "#a9afb3", '<path d="M0 38 H80 L66 90 H0 Z M398 38 H318 L332 90 H398 Z" fill="#262a2e"/>'
                            '<path d="M66 90 L69 80 C120 70 150 90 205 83 S300 72 329 80 L332 90 Z" fill="#1577bd"/><path d="M69 80 C120 70 150 90 205 83 S300 72 329 80" stroke="#fff" stroke-width="1" fill="none"/>',
                            naam("RAILPOOL", 199, "#1b2024", 17, 69)),
    "vectron_rfo": loc("#202428", "#111416", '<path d="M70 90 L84 82 H340 L352 90 Z" fill="#3fb4e6"/><path d="M78 79.500 H190" stroke="#3fb4e6" stroke-width="1.500"/>',
                       naam("RAIL FORCE ONE", 135, "#fff", 12, 68) + HAAI, dak="#3a3f43", lijnkleur="#fff", rail="#9aa0a5"),
    "loc_neutraal": loc("#9ba2a7", "#6d757a"),
}

if __name__ == "__main__":
    for bestand, svg in TEKENINGEN.items():
        with open(os.path.join(DOEL, f"{bestand}.svg"), "w", encoding="utf-8") as f:
            f.write(svg)
    print(f"{len(TEKENINGEN)} tekeningen gemaakt")
