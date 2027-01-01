#!/bin/sh
# Draait bij elke start van de container, vóór nginx (/docker-entrypoint.d/).
#
# Leest de NS-sleutel uit het gekoppelde bestand en maakt er een regel nginx-
# configuratie van, in het werkgeheugen (/var/run is een tmpfs). Het bestand zelf
# wordt nooit als configuratie ingelezen: een tikfout kost dan alleen de actuele
# tijden en niet de hele site, en de sleutel komt nooit in het logboek.
BRON=/etc/nginx/geheim/ns-sleutel
DOEL=/var/run/ns-sleutel.conf
umask 077
rm -f "$DOEL" 2>/dev/null
if [ ! -r "$BRON" ]; then
    echo "ns-sleutel: geen sleutelbestand, de app toont de geplande treintijden"
    exit 0
fi
sleutel=$(tr -d ' \t\r\n' < "$BRON")
case "$sleutel" in
    ''|*[!A-Za-z0-9_-]*) geldig=nee ;;
    *) geldig=ja ;;
esac
if [ "$geldig" = nee ] || [ "${#sleutel}" -lt 16 ] || [ "${#sleutel}" -gt 128 ]; then
    echo "ns-sleutel: het sleutelbestand bevat geen geldige sleutel (alleen de sleutel zelf, zonder aanhalingstekens)"
    exit 0
fi
printf 'set $ns_sleutel "%s";\n' "$sleutel" > "$DOEL" \
    && echo "ns-sleutel: sleutel gevonden, actuele treintijden staan aan" \
    || echo "ns-sleutel: kon $DOEL niet schrijven"
exit 0
