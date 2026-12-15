#!/bin/sh
# Zugang zur myenergi-Schnittstelle in ~/radler-ems/secrets.env eintragen (auf dem Pi ausführen).
# Fragt die Seriennummer des Hubs (bei der zappi mit eingebautem Hub ihre eigene) und den API-Schlüssel ab.
# Der Schlüssel wird beim Tippen nicht angezeigt und nirgends ausgegeben.
SECRETS="${SECRETS:-$HOME/radler-ems/secrets.env}"
printf 'Seriennummer des myenergi-Hubs (zappi): '; read -r SNO
printf 'API-Schlüssel (wird nicht angezeigt): '; stty -echo; read -r KEY; stty echo; echo
[ -n "$SNO" ] && [ -n "$KEY" ] || { echo "Abgebrochen: Seriennummer oder Schlüssel leer."; exit 1; }
touch "$SECRETS"; chmod 600 "$SECRETS"
setze() {
  grep -v "^$1=" "$SECRETS" > "$SECRETS.neu"; printf '%s=%s\n' "$1" "$2" >> "$SECRETS.neu"
  mv "$SECRETS.neu" "$SECRETS"; chmod 600 "$SECRETS"
}
setze MYENERGI_HUB_SERIAL "$SNO"
setze MYENERGI_API_KEY "$KEY"
echo "Eingetragen in $SECRETS: MYENERGI_HUB_SERIAL=$SNO, MYENERGI_API_KEY=(${#KEY} Zeichen)"
