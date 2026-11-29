# Phase 2 · Spielebefunde und Tests

## Behobene Fehler

| Spiel | Befund | Korrektur und Prüfung |
| --- | --- | --- |
| Cell Wars | Bei älteren Spielständen ohne Audiowerte schrieb der Leser `NaN` in dieselben Standardwerte, aus denen er den Ersatz lesen wollte. Web Audio konnte danach beim Setzen der Lautstärke abbrechen. | Der Leser übernimmt nur endliche gespeicherte Werte. Der Browsertest lädt einen älteren Spielstand, prüft Credits und Namen, startet Audio und kontrolliert die Standardlautstärken. |
| Cell Wars | Das Loslassen oder Abbrechen eines zweiten Fingers beendete die Steuerung des ersten Fingers. | Nur der Pointer, der die Steuerung übernommen hat, kann sie freigeben. Der Test sendet zwei Pointer-IDs und kontrolliert die weitere Bewegung sowie die Freigabe des ersten Pointers. |
| Cell Wars | Eine im laufenden Kollisionsdurchgang gefressene Zelle konnte spätere Zellen im selben Durchgang noch wegdrücken. | Der Paarvergleich dieser Zelle endet mit ihrem Tod. Der Test stellt eine geschützte Zelle neben eine gefressene Zelle und prüft ihre Position. |
| Cell Wars | Besiegte Bot-Teams blieben nach ihrem Respawn dauerhaft in der Teamliste. KI- und Ranglisten-Abfragen liefen mit der Zeit über immer mehr tote Einträge. | Leere Bot-Teams werden aus der aktiven Liste entfernt. Die bestehende Respawn-Warteschlange bleibt zuständig. Der Test simuliert 80 Bot-Niederlagen und prüft die Grösse der aktiven Liste. |
| Cell Wars | Der Simulationsschritt sortierte die komplette Rangliste für den Spielerrang. Nach der ersten Führung wurde dieselbe Prüfung weiter berechnet. | Der Spielerrang wird ohne Sortierung berechnet. Bestehende Reihenfolge bei Gleichstand bleibt erhalten. Nach der ersten Führung entfällt die zusätzliche Prüfung für die Rangmeldung. Der Test vergleicht Rang und Laufzeit mit der sortierten Rangliste. |
| Cell Wars | Beim Verlassen der Seite wurde der Musik-Timer gestoppt. Beim Zurückkehren aus dem Browsercache startete ein bereits vorhandener AudioContext den Timer nicht mehr. | Der Timer stoppt beim Verbergen oder Verlassen der Seite und kann bei sichtbarer Seite mit laufendem AudioContext neu starten. Der Test simuliert `pagehide` und `pageshow`. |
| Neon Snake | Nach einem Treffer zeigte die Tempoanzeige `NaN`. Bei gesperrtem LocalStorage konnte das Spiel beim Start oder beim Speichern abbrechen. | Tempo wird vor dem Formatieren berechnet. Spielstände verwenden weiter denselben Schlüssel. Bei gesperrtem Speicher läuft der Highscore für die aktuelle Seite weiter. Der Browsertest spielt einen Treffer mit gesperrtem Speicher durch. |
| Neon Snake | Beim letzten freien Feld suchte der Zufallsgenerator endlos nach einer neuen Position für Futter. | Eine volle Arena beendet die Runde als Sieg. Der Browsertest belegt das letzte Feld und prüft den Sieg-Dialog. |

Cell Wars nutzt für Maus, Tastatur und Touch-Buttons gemeinsam injizierte
Split- und Eject-Befehle. Die Regeln für Zellgrösse, Masse, Bewegung,
Spawn-Timing und Kollisionen bleiben dabei bestehen. Diese Übergänge und
der bestehende feste Tick sind in [SETUP.md](SETUP.md) für Phase 3 beschrieben.

## Automatisierte Prüfungen

- **Isoliertes PostgreSQL mit drei simulierten Konten.** Beide Migrationen,
  erneutes Ausführen von Phase 2, Erhalt bestehender Profile und
  Profilbearbeitung mit eigenen Rechten. Exakte Suche, Standardprivatsphäre,
  Anfragen und Freundschaften, beidseitige Blockierungen, Limits und
  Zugriffsschutz für fremde Daten einschliesslich direkter Tabellen-
  und Realtime-Publication-Prüfung. Zwei getrennte Verbindungen verifizierten
  die Sperre für gleichzeitig überkreuz gesendete Anfragen. Ein weiterer
  Test prüfte das Endergebnis bei Blockieren parallel zur Annahme.
- **Chromium mit simulierten Supabase-Antworten.** Login, Neuladen,
  Profilbearbeitung, Logout und Wiederanmeldung. Suche mit anderer
  Grossschreibung, Benachrichtigungszähler nach automatischer Abfrage,
  Annahme, Freundeszähler, Blockieren und Entblockieren. Ein zweiter
  Tab meldete die Aktivität aus Cell Wars. Netzwerkunterbrechung und
  Wiederverbindung wurden emuliert. Der Test öffnete das Panel bei 320,
  390, 768 und 1440 px und prüfte Tab-Navigation und Escape.
- **Spiele und Hosting-Pfad.** Alle fünf Spielkarten wurden als Gast unter
  `/Games/` im Browser geöffnet. Die Browser-Suite prüft JavaScript-
  Konsolenfehler und die Cell-Wars- und Snake-Befunde aus der Tabelle.
  Die vorhandene Terra-Ascend-Suite hat 14 Tests.

Die Browser-Suite misst auch das mittlere Cell-Wars-Frameintervall und
vergleicht die zwei Rangberechnungen im gleichen Browserprozess.
Im letzten Chromium-Lauf betrug das mittlere Frameintervall 4,2 ms.
15'000 Rangabfragen benötigten 4,1 ms mit der neuen Berechnung und 12,9 ms
mit Sortierung. Diese Messungen decken lokale Regressionen ab. Die FPS
auf echten Geräten hängen von Hardware, Browser und Grafikeinstellungen ab.

## Separat zu prüfen

- Migration und Zwei-Geräte-Ablauf im gehosteten Supabase-Projekt, echter
  E-Mail-Versand und längere Lastmessung mit 20 gleichzeitigen Spielern.
- Bedienung, Audio und langfristige FPS auf physischen iPads, Smartphones
  und unterschiedlichen PCs. Die automatisierte Prüfung lief in Chromium
  mit emulierten Mobilgrössen und Touch-Eingaben.
- Terra Ascend besitzt laut [Entwicklungsstatus](terra-ascend/DEVELOPMENT_STATUS.md)
  derzeit eine Desktop-Steuerung. Eine vollständige Touch-Steuerung bleibt
  eine separate Spielaufgabe. Galaxy Attack lässt sich über Browser-Zurück
  verlassen. Einen eigenen Hub-Link kann ein späteres Spiel-Update ergänzen.
