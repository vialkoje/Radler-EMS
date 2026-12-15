# Geräte-Adapter: echte Geräte anbinden

Jedes Gerät hängt über einen **Adapter** am EMS. Der Adapter ist das einzige Stück, das das Gerät kennt. Die
Regeln bleiben gleich, egal ob Fronius, SMA, Kostal, go-e, KEBA oder Vaillant dahinter steckt.

## Ablauf beim Anbinden

1. **Modell und Schnittstelle klären** (Checkliste unten): Modbus TCP, HTTP/JSON, MQTT, Cloud-API?
   Lokale Schnittstellen sind besser (kein Internet nötig, schneller, keine Sperren).
2. **Zugang** in `~/radler-ems/secrets.env` eintragen (`WECHSELRICHTER_HOST` …), Node-RED neu starten.
3. **Lesen:** Im Geräte-Tab vor den Knoten „Adapter …: lesen (Vorlage)“ einen Abfrage-Knoten setzen (HTTP-Request,
   `node-red-contrib-modbus`, MQTT-in), im Funktionsknoten die Antwort ins Format unten umrechnen.
4. `<GERÄT>_QUELLE=geraet` setzen, Node-RED neu starten. Der Simulator lässt dieses Gerät dann weg.
5. **Prüfen** (Grafana „Energie“): Stimmen die Vorzeichen? Speist die Anlage ein, muss `netz.bezug_W` negativ sein.
   Lädt der Akku, muss `batterie.leistung_W` negativ sein. Stimmt die Bilanz (`haus.verbrauch_W` plausibel, nie
   dauerhaft 0)?
6. **Schreiben:** Funktionsknoten „Adapter …: senden (Vorlage)“ ausfüllen, dahinter den Schreib-Knoten. Erst mit
   `…_MODUS=beobachten` einige Tage zusehen (Grafana „Entscheidungen“), dann einzelne Befehle von Hand testen, dann
   `aktiv`.
7. Im Generator nachziehen (`nodered/build.py`), damit es im Repository steht, und die Erkenntnisse hier ergänzen.

Wichtig: Änderungen nur im Editor gehen beim nächsten `flows_einspielen.py` verloren. Entweder vorher in den
Generator übernehmen oder die Flows im Editor exportieren und ins Repository legen.

## Schnittstelle: lesen

Ausgang des Adapters → Link „→ Messwerte“:

```js
{ geraet: 'batterie', quelle: 'geraet', payload: { soc_pct: 54.2, leistung_W: -1830 } }
```

| `geraet` | Felder | Vorzeichen / Werte | Takt |
|---|---|---|---|
| `pv` | `leistung_W` | ≥ 0 (AC-Leistung der PV; beim Hybrid-WR ohne Batterieanteil) | 10 s |
| `bkw` | `leistung_W`, optional `soc_pct` | ≥ 0, AC-Abgabe des Balkonkraftwerks | 10–60 s |
| `netz` | `bezug_W` | **> 0 Bezug, < 0 Einspeisung** (Zähler am Netzanschluss) | 10 s |
| `batterie` | `soc_pct`, `leistung_W` | **> 0 Entladen, < 0 Laden** | 10 s |
| `wallbox` | `leistung_W`, `status`, `ampere` | status: `getrennt`, `angesteckt`, `laedt`, `pausiert`, `stoerung` | 10–60 s |
| `auto` | `soc_pct` | 0–100 | 5–15 min |
| `wp` | `leistung_W`, `status`, optional `aussen_C`, `raum_C`, `ww_C` (Warmwasser) | status: `aus`, `heizen`, `warmwasser`, `stoerung` | 60 s |

Zusätzliche Felder sind erlaubt (landen in der InfluxDB), z. B. `tagesertrag_kWh`, `temperatur_C`.

Den **Netzwert** zuletzt schicken: Mit ihm rechnet das Prozessabbild die Hausbilanz aus den anderen Werten.

## Schnittstelle: Befehle

Eingang des Adapters (nur mit `<GERÄT>_QUELLE=geraet`):

| Gerät | Befehl | Bedeutung |
|---|---|---|
| Batterie | `{ modus: 'eigenverbrauch' }` | Normalbetrieb des Geräts: auf 0 W am Netz regeln |
| | `{ modus: 'laden', leistung_W }` | aus dem Netz laden (Netzladen) |
| | `{ modus: 'begrenzt', max_laden_W, max_entladen_W }` | Eigenverbrauch mit Grenzen, `null` = keine, `0` = gesperrt |
| Wallbox | `{ modus: 'frei' }` / `{ modus: 'pause' }` | laden mit voller Leistung / nicht laden |
| | `{ modus: 'strom', ampere }` | laden mit diesem Strom je Phase (PV-Laden) |
| Wärmepumpe | `{ sgready, anhebung_K, ww_absenken }` | siehe [Wärmepumpe](waermepumpe.md) |

Batteriebefehle kommen alle 60 s, Wallbox und WP bei Änderung und alle 15 min. **Timeout am Gerät nutzen**, wo es geht:
Ohne neuen Befehl soll das Gerät nach einigen Minuten in den Normalbetrieb fallen.

Kann ein Gerät etwas nicht (z. B. keine Ladegrenze, nur „Netzladen an/aus“), setzt der Adapter das Nächstbeste um
und schreibt eine Warnung ins Log (`node.warn` reicht).

## Checkliste je Gerät (vor dem Hackathon einholen)

**PV-Wechselrichter und Zähler**
- Hersteller, Modell, Firmware; Hybrid-Wechselrichter (Batterie dran) ja/nein
- Smart Meter am Netzanschluss? Welcher (Modell, Einbauort)? Liefert er die Netzleistung über den Wechselrichter?
- Lokale Schnittstelle: Modbus TCP (SunSpec?) aktivierbar? Port, Unit-ID; oder HTTP/JSON-API
- Dachflächen: Neigung, Ausrichtung, kWp je Fläche → `PV_FLAECHEN`

**Balkonkraftwerk (falls vorhanden)**
- Wechselrichter (Hersteller, Modell), Einspeisegrenze (800 W) → `BKW_MAX_W`; Module: Neigung, Ausrichtung, Wp → `BKW_FLAECHEN`
- Lokale Schnittstelle? Viele Mikro-Wechselrichter haben keine; dann einen Messstecker (z. B. Shelly Plug S, lokal per HTTP oder MQTT) davor
- Mit eigenem Akku (z. B. Anker Solix, Zendure, Solakon ONE)? Dann regelt er oft selbst auf Nulleinspeisung, siehe [Simulator](simulator.md#grenzen) und Haus-EMS

**PV-Batterie**
- Hersteller, Modell, nutzbare Kapazität, max. Lade-/Entladeleistung → `BATTERIE_*`
- Lässt sich per Modbus/API laden/entladen begrenzen oder aus dem Netz laden? Gibt es einen Timeout?
- Notstrom-Reserve am Gerät eingestellt? (→ `BATTERIE_MIN_SOC`)

**Wallbox und Auto**
- Wallbox: Hersteller, Modell; Modbus TCP, HTTP-API (z. B. go-e, Warp, openWB), OCPP? Pausieren und Ladestrom setzen
  möglich? 1/3 Phasen, max. Strom → `WB_*`
- Ist die Wallbox an eine Cloud/App mit eigener Ladeplanung gebunden? (muss dann auf „sofort laden“ stehen)
- Auto: Akku (kWh netto), Ladeziel im Auto, Schnittstelle für den Ladestand (Hersteller-API, OBD-Dongle)? Sonst
  manuell.
- Abfahrtszeiten → `WB_ABFAHRT`, `WB_ABFAHRT_TAGE`

**Wärmepumpe**
- Hersteller, Modell, Regler; Fußbodenheizung oder Heizkörper; Pufferspeicher
- SG-Ready-Eingang vorhanden und belegt? Sonst Modbus/HTTP (Sollwertverschiebung, Warmwasser-Sollwert)?
- Stromzähler für die WP (eigener Zähler, Smart-Plug-Messung nicht möglich bei 400 V)? Sonst schätzen aus Status.
- Raumtemperatur: Fühler vorhanden (Thermostate, Zigbee)? → `wp.raum_C`

**Strom**
- Tarif: fester Preis oder dynamisch (Tibber, Rabot, …)? Bei festem Preis: Netzladen `NL_MODUS=aus`,
  `WB_STRATEGIE=sperre` und günstige WP-Fenster nutzen nichts; PV-Überschussregeln bleiben sinnvoll.
- Abgaben und Netzentgelt je kWh (brutto) → `ABGABEN_CT`; Einspeisevergütung → `EINSPEISE_CT`

## Nützliche Paletten

Im Editor „Palette verwalten“, oder auf dem Pi in `~/.node-red`: `npm install <paket>` und Node-RED neu starten.

| Paket | für |
|---|---|
| `node-red-contrib-modbus` | Modbus TCP (Wechselrichter, Wallbox, WP); eine Client-Verbindung je Gerät für alle Knoten |
| `node-red-contrib-ocpp` | Wallboxen mit OCPP (Node-RED als Zentrale) |
| eingebaut: `http request`, `mqtt in/out` | HTTP/JSON-Geräte, Shelly, Tasmota, evcc, Zigbee2MQTT |

## Fertige Adapter

### VARTA-Speicher

VARTA element, pulse, one und flex lassen sich lokal über **Modbus TCP** (Port 502, Unit 1) lesen, ohne Cloud und
ohne Zugangsdaten. Gruppe „Adapter VARTA (Modbus TCP)“ im Tab „🔋 PV-Batterie“, alle 10 s:

| Einstellung | Wert |
|---|---|
| `BATTERIE_QUELLE` / `BATTERIE_ADAPTER` | `geraet` / `varta`: Ladestand und Leistung vom VARTA |
| `NETZ_QUELLE` / `NETZ_ADAPTER` | `geraet` / `varta`: Netzleistung vom Zähler des VARTA (er misst den Netzanschluss ohnehin) |
| `VARTA_HOST`, `VARTA_UNIT` | Adresse des Speichers (im Router fest vergeben), Unit-ID (1) |
| `VARTA_NETZ_VORZEICHEN` | `1`: Register 1078 > 0 ist Bezug; `-1`, wenn es sich umgekehrt zeigt |

| Register (Holding, Funktion 3) | Inhalt | im EMS |
|---|---|---|
| 1064 | Anzahl Batteriemodule | `batterie.module` |
| 1065 | Zustand (0 beschäftigt, 1 Betrieb, 2 Laden, 3 Entladen, 4 Standby, 5 Fehler, 6 Service, 7 Inselbetrieb) | `batterie.zustand` |
| 1066 | Wirkleistung in W, s16, **> 0 Laden** | `batterie.leistung_W` mit umgedrehtem Vorzeichen |
| 1068 | Ladestand in % | `batterie.soc_pct` |
| 1071 | Kapazität in 10 Wh | `batterie.kapazitaet_Wh` |
| 1074 / 1075 | max. Entlade- / Ladeleistung in W, s16 | `batterie.max_entladen_W` / `max_laden_W` |
| 1078 | Netzleistung am VARTA-Zähler in W, s16 | `netz.bezug_W` (× `VARTA_NETZ_VORZEICHEN`) |

Die Belegung stammt aus Community-Integrationen und ist am VARTA element 18 kWh geprüft (15.12.2026: 10 %, −414 W
beim Entladen, Zustand 3, 1761 × 10 Wh). **Steuern lässt sich der VARTA nicht:** Er regelt immer selbst auf
Eigenverbrauch. Befehle des EMS zeigt der Knoten „VARTA: Befehl (nur Anzeige)“ nur an; Netzladen, Wasserlinie und
„Akku entlädt nicht ins Auto“ bleiben für diesen Akku Berechnung und Protokoll. Das Vorzeichen der Netzleistung bei
Einspeisung einmal an einem sonnigen Tag prüfen (Grafana „Energie“, Netz negativ bei Einspeisung).

## Lehren aus Haus-EMS (Fehler, die dort im Betrieb aufgetreten sind)

| Regel für den Adapter | Was in Haus-EMS passiert ist |
|---|---|
| **Eine Modbus-Verbindung je Gerät** für alle Lese- und Schreibknoten | zwei Verbindungen zum selben Gerät → Lesefehler |
| **Modbus-Timeout ≥ 3 s** am Client-Knoten (Standard 1 s ist zu knapp, wenn viele Abfragen an einer Verbindung hängen) | Wallbox: nach einer langsamen Antwort galt die Verbindung kurz als gestört, 69 Lese- und 18 Schreibfehler in 17 Tagen (behoben mit 3 s, flows-33) |
| Register **einzeln und in fester Reihenfolge** schreiben | ein Block über mehrere Register setzte beim Solakon die Leistung auf 0 |
| **Leistung in jedem Zustand lesen**, nicht nur im Zustand „lädt“ | die Wallbox meldete eine Stunde „pausiert“, während das Auto mit 10 kW lud; die Leistung fehlte, der Zusage-Wächter schlug Alarm (flows-28) |
| **Antwort prüfen**, bevor man sie auswertet: kein JSON (z. B. eine HTML-Wartungsseite) → verwerfen, ohne Fehler | die sonnen lieferte jede Nacht beim Neustart eine HTML-Seite; der JSON-Knoten meldete jede Nacht zwei Fehler (flows-33). Die Funktionsknoten von Radler-EMS prüfen das schon (Test „HTML-Seite statt JSON“) |
| **Change-Knoten nur auf Objekte schreiben** (`msg.topic` ist meist Text) | „reset counter“ setzte `msg.topic.reset`, brach ab und verwarf die Nachricht; der Abrufzähler der PV-Prognose wurde nie zurückgesetzt, nach zwei Tagen kamen keine Prognosen mehr (flows-33) |
| **Vorzeichen am Gerät prüfen** und im Adapter auf die Konvention oben umrechnen | mehrere Geräte zählen Einspeisung bzw. Entladung positiv |
| **Einheiten prüfen** (W oder kW) | die Wallbox speichert kW; Tagesbericht und EMS rechneten sie anfangs als W (1000-mal zu klein) |
