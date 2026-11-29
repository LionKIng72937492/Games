# NEON//ARCADE · Entwicklungsstand

## Architektur und abgeschlossene Phasen

| Phase | Stand |
| --- | --- |
| 1 · Accounts | Supabase Auth mit E-Mail-Bestätigung, Login, Logout, Passwort-Reset, Sitzung, Profil und Avataren. |
| 2 · Freunde | Exakte Namenssuche, Anfragen, Freunde, Blockierungen, Privatsphäre und sparsame Präsenz. |
| 3 · Lobbys | Private Lobbys, persönliche Einladungen, Host-Rechte, Bereit-Status und Spielhinweise auch im Vollbild. |
| 4 · Cell Wars | Autoritative Simulation über WebSocket, gemeinsamer Countdown, Bots, Kollisionen, Nahrung, Zellteilung, Zusammenführung, Ausstoss, Eliminierung, Rangliste, Ergebnisse und Revanche. Lobby-Beitritte laufen über persönliche Einladungen. |

- [index.html](index.html) bindet die Module aus `shared/accounts`,
  `shared/social` und `shared/multiplayer` ein. Die statische Website
  ist auf GitHub Pages unter `/Games/` ausgelegt. Gastzugriff und
  die vier weiteren Spiele bleiben verfügbar.
- [cell-wars/game.js](cell-wars/game.js) liefert die gemeinsame
  Spielsimulation und den Canvas-Renderer. [cell-wars/multiplayer.js](cell-wars/multiplayer.js)
  spiegelt die autoritative Welt für die Darstellung und sendet Eingaben.
  `shared/cellwars` enthält Arena-Adapter, Protokoll und Zieladresse.
  Multiplayer vergibt keine lokalen Singleplayer-Credits.
- [match-service](match-service/) nutzt vor Ort Node und im Hosting einen
  Cloudflare Worker mit SQLite Durable Object je Match-ID. Der
  Supabase-Zugriff prüft Authentifizierung, Mitgliedschaft und Blocks.
  Das Match bleibt im Speicher. SQLite speichert eine Startmarke für
  einen Neustartschutz und räumt sie nach dem Ende auf.

## Migrationen

1. [001_arcade_profiles.sql](supabase/migrations/001_arcade_profiles.sql)
   erzwingt eindeutige Spielernamen und Profilregeln.
2. [002_arcade_social.sql](supabase/migrations/002_arcade_social.sql)
   ergänzt Freundschaften, Blockierungen, Privatsphäre und Präsenz.
3. [003_arcade_multiplayer.sql](supabase/migrations/003_arcade_multiplayer.sql)
   ergänzt private Lobbys, Kapazität, Einladungen und Host-Rechte.
4. [004_arcade_cellwars_multiplayer.sql](supabase/migrations/004_arcade_cellwars_multiplayer.sql)
   ergänzt Match-ID, Match-Uhr, Optionen und autorisierten WebSocket-Zugang.
   Öffentliche alte RPC-Signaturen für Code-Beitritt und Starttest werden
   entzogen. Damit bleiben vorhandene Lobbyzeilen ohne Datenlöschung erhalten.

## Gameplay und Fehlerkorrekturen

- **Nährstoffschub:** Alle 45 Simulationssekunden verlagert die Arena acht
  grosse Pellets an einen zufällig gewählten Schutzring. Ein Marker im
  Minimap und ein kurzer Hinweis machen das Ereignis sichtbar. Der
  Pelletbestand bleibt begrenzt. Im Multiplayer sendet nur die
  autoritative Instanz den Ort und die Änderungen.
- Exakt überlappende eigene Zellen können nach der Sperrzeit wieder
  zusammengeführt werden. Vor Ablauf der Sperre werden sie getrennt.
  Bereits zusammengeführte Zellen nehmen nicht an weiteren
  Paarvergleichen desselben Ticks teil.
- Der räumliche Nahrungsindex wird nach Lage- und Mengenänderungen
  neu aufgebaut. Konsumierte Pellets werden über ihr Aktiv-Flag
  ignoriert. Das spart den vollständigen Wiederaufbau pro Tick.
- Aus Phase 2 bleiben die Fixes für Multi-Touch, Audio-Wiederaufnahme,
  ältere Speicherstände, besiegte Bots und Rangberechnung erhalten.

## Tests und Grenzen

Der bereitgestellte Worker ist als produktiver Ursprung für GitHub Pages
eingetragen. Der Client baut die WSS-Route
`wss://neon-arcade-cellwars.asllankelmendi97.workers.dev/match/<Match-ID>`
auf. Die Cell-Wars-CSP erlaubt gezielt diesen Ursprung. Lokale Vorschauen
auf `127.0.0.1` und `localhost` verwenden weiterhin
`ws://127.0.0.1:8790`.

Die produktive Route hat einen Handshake mit GitHub-Pages-Ursprung und
ungültigem Token mit HTTP 403 abgewiesen. Ohne Token und mit fremdem
Ursprung kam jeweils HTTP 404. Die veröffentlichte Cell-Wars-Seite war
unter `/Games/cell-wars/` erreichbar. Der produktive Zwei-Konten-Test
mit einem gültigen Match und der aktualisierten Website steht aus.

Die vollständige lokale Suite bestand alle 22 Tests. Im letzten Lauf
benötigten 600 Simulationsschritte mit acht konfigurierten Spielern und
20 Bots rund 43 ms im lokalen Node-Prozess. Die Chromium-Messung im
Singleplayer ergab im Mittel 4,2 ms pro sichtbarem Frame. Beides sind
lokale Stichproben. Die Spielintervalle von 60 Simulationsschritten und
zehn Zuständen pro Sekunde bleiben auf echten Geräten und Netzen zu prüfen.

- Lokales PostgreSQL prüft die vier Migrationen, alte und fremde IDs,
  Zugriffsschutz, konkurrierende Beitritte, private Einladungen,
  Match-Konfiguration, Blocks, Ende und Revanche.
- Lokale WebSocket-Tests prüfen mehrere gleichzeitige Teilnehmer,
  gemeinsame Zustände, Eingaben, Disconnects, Wiederverbindung und
  widerrufenen Zugriff. Die Chromium-Suite nutzt getrennte Browserprofile,
  einen echten lokalen WebSocket-Matchdienst und simulierte Supabase-Antworten.
- Regressionen für Singleplayer, Touch, fünf Spielrouten unter `/Games/`,
  Accounts, Freunde und die 14 Terra-Ascend-Tests sind Teil der Tests.
  Der Worker-Build wurde im Wrangler-Dry-Run geprüft. Der lokale
  Cloudflare-Runtime startete ein SQLite Durable Object und spielte
  eine autorisierte Partie über zwei WebSocket-Verbindungen.
- **Noch offen** sind echte zwei Geräte, verschiedene Internetnetze,
  gemessene Latenzen auf dem gehosteten Worker, ein Dauerlasttest
  mit 20 Personen und der öffentliche E-Mail-Versand. Der Supabase-
  Standardversand hat dafür eingeschränkte Empfänger und Limits.
  [Supabase-Dokumentation zum SMTP-Dienst](https://supabase.com/docs/guides/auth/auth-smtp)

## Datenschutz und Kosten

Spieler verbinden sich per WSS mit dem Matchdienst. Das vermeidet
direkten Austausch von IP-Adressen zwischen Spielern. Der Host-Account
steuert die Lobby und simuliert das Match nicht. Ein browserbasierter
Host könnte seine Simulation grundsätzlich manipulieren. Die aktuelle
Architektur setzt auf die gemeinsame Serverinstanz. Auch serverseitig
gelten Verbindungs-, Paket- und Berechtigungsgrenzen. Die Details zu
WebRTC, PeerJS, Dauer und Free-Kontingenten stehen in [SETUP.md](SETUP.md).

## Wieder einsteigen und später freigeben

Lokal `npm.cmd --prefix match-service ci` ausführen. Danach mit zwei
Terminals `npm.cmd --prefix match-service run local` und
`node terra-ascend/tools/serve.mjs` starten. Der vollständige
Zwei-Konten-Test, die Tests mit verschiedenen Geräten und die
spätere Freigabe stehen in [SETUP.md](SETUP.md).

Den lokalen Sicherungsstand kannst du mit `git log -1 --format=%H`
identifizieren. Diese Datei liegt im selben Commit. Die Commit-ID steht
auch im Abschlussbericht. Vor einer späteren Freigabe zuerst die offenen
Tests abhaken und den geprüften Stand mit `git status` und
`git log --oneline -5` abgleichen.

## Nächste Entwicklungsphasen

1. Zwei Geräte und ein privates Worker-Testsetup prüfen. Netzwerkqualität
   und Free-Auslastung bei realistischen Gruppen erfassen.
2. Nach stabilen Partien schrittweise weitere Arena-Ereignisse,
   alternative Arenen und Team-Modus testen. Neue Mechaniken sollen
   in derselben autoritativen Simulation bleiben.
3. Erst danach persistente Match-Statistiken, faire Achievements und
   kosmetische Freischaltungen planen. Diese Daten brauchen eigene
   serverseitige Schreibregeln. Pay-to-Win ist nicht vorgesehen.
