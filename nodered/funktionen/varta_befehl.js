// Befehl an den VARTA: nicht umsetzbar
// Der VARTA (element, pulse, one, flex) nimmt über Modbus keine Lade- oder Entladebefehle an und regelt immer selbst
// auf Eigenverbrauch. Netzladen, Wasserlinie und „Akku entlädt nicht ins Auto“ bleiben deshalb Berechnung und
// Protokoll (ems_ausfuehrung); hier wird der Befehl nur angezeigt. Einmal je Start steht ein Hinweis im Log.
// ─ Eingang: msg.befehl vom Knoten „Befehl verteilen“ (nur bei BATTERIE_QUELLE = geraet)
// ─ Umgebung: BATTERIE_ADAPTER (nur bei varta aktiv)

if (env.get('BATTERIE_ADAPTER') !== 'varta') return null;
const b = msg.befehl || {};
if (!context.get('gemeldet')) {
    context.set('gemeldet', true);
    node.warn('VARTA nimmt keine Befehle an: EMS-Befehle an die Batterie werden nur protokolliert');
}
const kurz = b.modus === 'laden' ? `laden ${b.leistung_W} W`
    : b.modus === 'begrenzt' ? `laden ≤ ${b.max_laden_W ?? '∞'}, entladen ≤ ${b.max_entladen_W ?? '∞'} W` : b.modus;
node.status({ fill: 'grey', shape: 'ring', text: `nicht umsetzbar (VARTA): ${kurz}` });
return null;
