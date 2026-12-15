// VARTA-Speicher (element, pulse, one, flex) über Modbus TCP lesen: Batterie und Netzzähler
// Zwei Schritte in einem Knoten:
//   msg.schritt fehlt     → Anfrage bauen (Ausgang 1 → Modbus-Getter „VARTA lesen“, dessen Antwort kommt mit
//                            msg.schritt = 'antwort' zurück)
//   msg.schritt = 'antwort' → Register auswerten (Ausgang 2 → Link „→ Messwerte“)
// Register (Holding, Funktion 3, Unit VARTA_UNIT), wie die Community-Integrationen sie nutzen; am VARTA element
// 18 kWh am 15.12.2026 geprüft (Ladestand, Leistung, Zustand, Netz, Kapazität):
//   1064 Anzahl Module · 1065 Zustand · 1066 Wirkleistung (W, s16, > 0 Laden, < 0 Entladen) · 1067 Scheinleistung
//   1068 Ladestand (%) · 1071 Kapazität (× 10 Wh) · 1074 / 1075 max. Entlade- / Ladeleistung (W, s16)
//   1078 Netzleistung am VARTA-Zähler (W, s16; Vorzeichen VARTA_NETZ_VORZEICHEN)
// Der VARTA nimmt keine Befehle an: Er regelt selbst auf Eigenverbrauch (siehe „Befehl verteilen“).
// ─ Umgebung: BATTERIE_QUELLE = geraet und BATTERIE_ADAPTER = varta → Batterie vom VARTA,
//             NETZ_QUELLE = geraet und NETZ_ADAPTER = varta → Netzleistung vom VARTA-Zähler,
//             VARTA_UNIT (1), VARTA_NETZ_VORZEICHEN (1: Register > 0 = Bezug, −1: umgekehrt)

const START = 1064, ANZAHL = 15;
const batterie = env.get('BATTERIE_QUELLE') === 'geraet' && env.get('BATTERIE_ADAPTER') === 'varta';
const netz = env.get('NETZ_QUELLE') === 'geraet' && env.get('NETZ_ADAPTER') === 'varta';

if (msg.schritt !== 'antwort') {
    if (!batterie && !netz) {
        node.status({ fill: 'grey', shape: 'ring', text: 'nicht aktiv (BATTERIE_ADAPTER/NETZ_ADAPTER ≠ varta)' });
        return [null, null];
    }
    const unit = parseInt(env.get('VARTA_UNIT'), 10) || 1;
    return [{ schritt: 'antwort', topic: 'varta', payload: { value: 0, fc: 3, unitid: unit, address: START, quantity: ANZAHL } }, null];
}

const r = msg.payload;
if (!Array.isArray(r) || r.length < ANZAHL) {
    node.status({ fill: 'red', shape: 'ring', text: 'Antwort unvollständig' });
    return [null, null];
}
const reg = a => r[a - START];
const s16 = v => (v >= 32768 ? v - 65536 : v);
const soc = reg(1068);
if (!(soc >= 0 && soc <= 100)) {
    node.warn(`VARTA: unplausibler Ladestand ${soc} – Antwort verworfen`);
    return [null, null];
}
const ZUSTAND = { 0: 'beschäftigt', 1: 'Betrieb', 2: 'Laden', 3: 'Entladen', 4: 'Standby', 5: 'Fehler', 6: 'Service', 7: 'Inselbetrieb' };
const wirk = s16(reg(1066));                        // VARTA: > 0 Laden
const zustand = ZUSTAND[reg(1065)] || `Zustand ${reg(1065)}`;
const msgs = [];
if (batterie) {
    msgs.push({ geraet: 'batterie', quelle: 'geraet', payload: {
        soc_pct: soc,
        leistung_W: -wirk,                          // EMS: > 0 Entladen, < 0 Laden
        zustand,
        kapazitaet_Wh: reg(1071) * 10,
        max_laden_W: s16(reg(1075)),
        max_entladen_W: Math.abs(s16(reg(1074))),
        module: reg(1064),
    } });
}
const vorzeichen = parseFloat(env.get('VARTA_NETZ_VORZEICHEN')) || 1;
const netzW = s16(reg(1078)) * vorzeichen;
if (netz) msgs.push({ geraet: 'netz', quelle: 'geraet', payload: { bezug_W: netzW } });   // zuletzt: Hausbilanz
node.status({ fill: 'green', shape: 'dot',
    text: `${soc} % · ${wirk > 0 ? 'lädt' : wirk < 0 ? 'entlädt' : 'ruht'} ${Math.abs(wirk)} W (${zustand}) · Netz ${netzW} W` });
return [null, msgs.length ? msgs : null];
