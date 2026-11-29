# NEON//ARCADE · Accounts, Freunde und Multiplayer-Lobbys einrichten

Der Hub verwendet Supabase Auth und `public.profiles`. GitHub Pages liefert die
statischen Dateien aus. Für den Betrieb brauchst du keinen eigenen Server.

## 1. Profile-Migration ausführen

1. Öffne im Supabase-Projekt `tmfjoqoghivomicmbjlx` den **SQL Editor** und
   wähle **New query**.
2. Kopiere den gesamten Inhalt von
   [001_arcade_profiles.sql](supabase/migrations/001_arcade_profiles.sql) in
   die Abfrage und klicke auf **Run**, wenn die Profil-Migration noch fehlt.
3. Warte auf die Erfolgsmeldung. Die Migration ergänzt einen eindeutigen Index
   für Benutzernamen unabhängig von ihrer Grossschreibung, Einschränkungen
   für neue Schreibvorgänge sowie Zugriffsregeln für `profiles`.
   Vorhandene Zeilen und bestehende RLS-Policies bleiben erhalten.

Wenn der SQL Editor **Profile mit gleichem Benutzernamen gefunden** meldet,
wurde die Migration abgebrochen. Finde die betroffenen Profile mit dieser
Leseabfrage im SQL Editor.

```sql
select lower(username collate "C") as name,
       array_agg(username order by username) as benutzernamen,
       array_agg(id order by username) as profil_ids
from public.profiles
where username is not null
group by lower(username collate "C")
having count(*) > 1;
```

Kläre mit den betroffenen Spielern, welche eindeutigen Namen sie verwenden
möchten. Passe die betroffenen Namen im Table Editor an und führe danach die
ganze Migration erneut aus. Ein vorhandenes Profil mit einer externen
Avatar-URL erscheint im Hub mit dem Standardavatar. Bei der nächsten
Profilbearbeitung wird ein integrierter Avatar gespeichert.

Für **Phase 2** führe danach im selben SQL Editor den gesamten Inhalt von
[002_arcade_social.sql](supabase/migrations/002_arcade_social.sql) aus. Wenn
`001_arcade_profiles.sql` bereits erfolgreich angewendet wurde, genügt
`002_arcade_social.sql`. Die zweite Migration erhält die vorhandenen
Benutzer und Profile. Direkter Profilzugriff über die Data API ist danach
auf das eigene Profil beschränkt. Fremde Profile liefert die Datenbank
gezielt bei autorisierten Beziehungen oder bei der exakten Namenssuche.

Für **Phase 3** führe nach den ersten beiden Migrationen den gesamten Inhalt
von [003_arcade_multiplayer.sql](supabase/migrations/003_arcade_multiplayer.sql)
im SQL Editor aus. Sind 001 und 002 bereits angewendet, genügt 003.
Die neuen Lobby-Tabellen und internen Funktionen liegen im privaten Schema
`arcade_multiplayer`. In der Data API bleibt `public` mit den beiden
`arcade_multiplayer_*`-RPCs verfügbar. Für Phase 3 sind keine weiteren
Realtime-, Auth- oder Redirect-Einstellungen erforderlich.

Für **Phase 4** folgt
[004_arcade_cellwars_multiplayer.sql](supabase/migrations/004_arcade_cellwars_multiplayer.sql).
Wenn 001 bis 003 schon eingespielt sind, führe nur 004 aus. Die Migration
deaktiviert den Code-Beitritt serverseitig und aktiviert Match-IDs,
Spieloptionen und eine autorisierte RPC-Abfrage für den Matchdienst.
Die vorhandenen Profile, Freundschaften und Einladungsregeln bleiben erhalten.

## 2. Supabase Auth prüfen

1. Prüfe unter **Authentication → Sign In / Providers → Email**, dass der
   Email Provider, neue Registrierungen und **Confirm email** aktiviert sind.
2. Prüfe unter **Authentication → URL Configuration** die **Site URL**
   `https://lionking72937492.github.io/Games/`. Die Liste **Redirect URLs**
   braucht denselben Eintrag mit abschliessendem Schrägstrich.
3. Ergänze für den lokalen Test `http://127.0.0.1:8787/Games/` in
   **Redirect URLs**. Die Site URL kann auf GitHub Pages bleiben.
4. Falls **Confirm signup** oder **Reset password** angepasste E-Mail-Vorlagen
   haben, prüfe unter **Authentication → Email Templates**, dass ihre Links
   weiterhin `{{ .ConfirmationURL }}` verwenden.
5. Prüfe bei einem Fehler vom Profil-Endpunkt in den **Data API**-Einstellungen,
   dass das Schema `public` und die Tabelle `profiles` für die Data API
   zugänglich sind. Die SQL-Migration vergibt die benötigten Tabellenrechte
   für angemeldete Benutzer und beschränkt den Schreibzugriff auf das eigene
   Profil.

Supabases eingebauter E-Mail-Dienst ist für Tests gedacht. Laut aktueller
Dokumentation sendet er an E-Mail-Adressen von Mitgliedern deines Supabase-Teams
und höchstens zwei E-Mails pro Stunde für das ganze Projekt. Für öffentliche
Registrierungen und Passwort-Resets brauchst du einen für dein Projekt
eingerichteten SMTP-Dienst. Die E-Mail-Bestätigung bleibt aktiviert.
[Supabase-Dokumentation zu Auth-Tests und E-Mail-Limits](https://supabase.com/docs/guides/auth/testing-auth-flows)

## 3. Lokal testen

Öffne PowerShell im Projektordner und starte den bestehenden Vorschau-Server.

```powershell
node terra-ascend/tools/serve.mjs
```

Öffne [den lokalen Hub](http://127.0.0.1:8787/Games/). Der Pfad `/Games/`
entspricht dem auf GitHub Pages. Mit **Ctrl+C** stoppst du den Server.

1. Starte im abgemeldeten Zustand ein Spiel. Kehre danach zum Hub zurück.
2. Registriere ein Testkonto mit einer Adresse, die dein E-Mail-Dienst
   erreichen kann. Prüfe, dass nach der Registrierung zuerst die
   E-Mail-Bestätigung angezeigt wird.
3. Öffne den Bestätigungslink im selben Browserprofil, in dem du dich
   registriert hast. Wähle einen Benutzernamen und Avatar. Mit zwei
   Testkonten kannst du überprüfen, dass etwa `ArcadePilot` und
   `arcadepilot` als derselbe Name gelten.
4. Lade die Seite neu. Öffne das Dropdown über deinen Avatar, ändere das
   Profil und melde dich ab. Melde dich wieder an und prüfe deine Änderungen.
5. Wähle nach dem Abmelden **Passwort vergessen?**. Öffne den Reset-Link im
   Browserprofil, in dem du ihn angefordert hast. Speichere das neue Passwort
   und melde dich damit erneut an.
6. Trenne in den Browser-Entwicklerwerkzeugen testweise die Verbindung,
   während ein Formular offen ist. Prüfe die Meldung und versuche es
   nach dem Wiederverbinden erneut.

E-Mail-Links verwenden PKCE. Supabase verknüpft den Link mit einem Nachweis im
ursprünglichen Browserprofil. Bei einem anderen Gerät oder Browserprofil
kann die automatische Anmeldung fehlschlagen. Nach einer erfolgreichen
E-Mail-Bestätigung kannst du dich direkt anmelden. Fordere für einen
Passwort-Reset bei Bedarf im aktuellen Browserprofil einen neuen Link an.
[Supabase-Dokumentation zu PKCE](https://supabase.com/docs/guides/auth/sessions/pkce-flow)

Die lokale Vorschau verwendet das konfigurierte Supabase-Projekt. Eine
Registrierung dort legt ein echtes Testkonto an. Lokale Spielstände bleiben
an den Browser und die jeweilige Website-Adresse gebunden. Accounts
synchronisieren Spielstände in Phase 1 noch nicht.

| Spiel | Vorhandener lokaler Speicher |
| --- | --- |
| Galaxy Attack | LocalStorage `galaxy_attack_save_v2` und älterer Highscore `galaxy_shooter_hi` |
| Cell Wars | LocalStorage `cellwars_save_v1` |
| Neon Frontier | LocalStorage `neon-frontier-profile-v1` und `neon-frontier-run-v1` |
| Neon Snake | LocalStorage `neon-snake-hi` |
| Terra Ascend | IndexedDB `terra-ascend-worlds` und LocalStorage `terra-ascend-preferences-v1` |

## 4. Dateien und technische Hinweise

- `index.html` enthält den Account-Bereich im bestehenden Hub-Header,
  das Dialog-Markup und die Content Security Policy. Wenn du den
  vorhandenen Inline-Starfield-Code änderst, aktualisiere seinen
  SHA-256-Hash in der Policy.
- `shared/accounts/` enthält die Supabase-Konfiguration, Auth, Sitzungslogik,
  Profilzugriff, UI, CSS und die sechs integrierten Avatare. Der Unterordner
  `vendor/` enthält die offizielle Bibliothek mit Lizenz.
  [Supabase-JavaScript-Bibliothek 2.119.2](https://www.npmjs.com/package/@supabase/supabase-js/v/2.119.2)
- `supabase/migrations/001_arcade_profiles.sql` schützt das Profilschema
  und die Schreibrechte. Das Frontend verwendet den Publishable Key.
  Supabase Auth speichert die Session im Browser und verwaltet die Passwörter
  serverseitig. E-Mail-Adressen bleiben im Auth-System.

Wenn du später selbst veröffentlichst, veröffentliche die Dateien wie üblich
über dein vorhandenes GitHub-Pages-Setup. Der Hub lädt Module, Styles und
Avatare über relative Pfade. Es ist kein Build-Schritt erforderlich.

## 5. Freundessystem mit zwei Geräten testen

Für einen Test vor der Veröffentlichung kannst du pro Gerät die lokale Vorschau
starten. Beide Vorschauen sprechen mit dem gleichen Supabase-Projekt.
Alternativ verwenden beide Geräte nach deiner Veröffentlichung die
GitHub-Pages-Adresse. In beiden Fällen brauchst du zwei bestätigte Testkonten
mit fertigen Spielerprofilen. Die E-Mail-Vorgaben aus Abschnitt 2 gelten weiter.

1. Melde Konto A und Konto B auf getrennten Geräten oder in getrennten
   Browserprofilen an. Der **Freunde**-Button erscheint neben dem Profilavatar.
2. Lass Konto B unter **Freunde → Privatsphäre** zunächst auf den
   Standardeinstellungen. Suche auf Gerät A nach dem genauen Namen von B.
   Aktiviere dann auf B **Über Benutzernamen auffindbar**, speichere und
   wiederhole die Suche auf A mit anderer Grossschreibung.
3. Sende eine Anfrage von A an B. Prüfe auf B den Badge und den Tab
   **Anfragen**. Bei sichtbarer Seite fragt ein offenes Panel ungefähr alle
   15 Sekunden ab. Bei geschlossenem Panel beträgt das Intervall rund
   32 Sekunden. Öffnen und Wiederverbinden lösen ebenfalls eine Abfrage aus.
4. Nimm die Anfrage auf B an. Prüfe den bestätigten Freundeszähler. Sende in
   separaten Durchläufen eine Anfrage, um Ablehnen und Zurückziehen zu prüfen.
5. Wähle auf B **Online anzeigen** und **Aktuelles Spiel teilen**. Starte
   Cell Wars auf B und prüfe auf A Gruppe und Spielname. Öffne auf B einen
   weiteren Tab und schliesse den Spiel-Tab wieder. Prüfe ausserdem den
   Status nach Abmelden und nach einer Verbindungsunterbrechung.
6. Wechsle auf B zu **Unsichtbar**. Sobald A seine Liste aktualisiert,
   verschwinden der sichtbare Online-Status und die Aktivität. Blockiere
   über **Optionen**. Prüfe, dass beide Seiten keine Freundschaft oder
   neue Anfrage mehr sehen. Nach dem Entblockieren wird eine Freundschaft
   über eine neue Anfrage aufgebaut.

### Realtime und Ressourcen

Für diese Phase brauchst du **keine Realtime-Einstellungen**. Die Data API
muss das Schema `public` mit den sechs `arcade_social_*`-RPCs anbieten.
Das interne Schema `arcade_social` bleibt ausserhalb der API und der
Realtime-Publication. Es enthält Beziehungen, Blockierungen, Einstellungen,
Präsenz-Leases und Rate-Limits.

Bei sichtbarem Online-Status erneuert ein aktiver Tab sein Lease regulär nach
45 Sekunden. Unsichtbare Tabs pausieren diese Abfragen. Beim Schliessen gibt
der Browser das Lease frei, soweit die Verbindung es zulässt. Spätestens
110 Sekunden nach dem letzten erfolgreichen Heartbeat läuft es ab. Auf
einem anderen Gerät ändert sich die Anzeige mit der nächsten Listenabfrage.
Ein anderer weiterhin aktiver Tab kann den Online-Status aufrechterhalten.
Der aktuell zuletzt gemeldete Tab bestimmt das sichtbare Spiel.

Pro Konto sind 30 exakte Suchvorgänge je 10 Minuten und 10 Versandversuche
je Stunde möglich. Bei 20 gleichzeitig sichtbaren Hub-Tabs mit geöffnetem
Panel sind regulär ungefähr zwei Social-Abfragen pro Sekunde zu erwarten,
wenn alle ihren Status teilen. Das ist eine Intervallabschätzung. Ein
Lasttest gegen den gehosteten Free-Tarif steht aus.

## 6. Automatisierte Tests

Die Tests greifen ausschliesslich auf Loopback und simulierte
Antworten beziehungsweise eine neu gestartete lokale PostgreSQL-Datenbank
zu. Testabhängigkeiten bleiben ausserhalb der Website. In PowerShell mit
installiertem Node.js und Chrome:

```powershell
$arcadeQaDir = Join-Path $env:TEMP 'neon-arcade-test-tools'
npm.cmd install --prefix $arcadeQaDir --no-save --no-package-lock embedded-postgres pg playwright-core wrangler@4.169.1
npm.cmd --prefix match-service ci
$env:ARCADE_QA_MODULES = Join-Path $arcadeQaDir 'node_modules'
$env:ARCADE_QA_BROWSER = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
node --test tests/social-db.test.mjs tests/cellwars.test.mjs tests/cellwars-worker.test.mjs tests/browser.test.mjs terra-ascend/tests/core.test.mjs
```

Der PostgreSQL-Test braucht einen freien lokalen Port 55482, der Browsertest
die Ports 8788 und 8790. Bei Bedarf kannst du den Datenbank- und Website-Port
mit `ARCADE_QA_PORT` und
`ARCADE_QA_WEB_PORT` ändern. Tests und Spielebefunde stehen in
[PHASE2_QA.md](PHASE2_QA.md). Die Datenbanksuite prüft Phase 3 zusätzlich
mit vier simulierten Konten. Die Browser-Suite testet Einladungen und Lobby
mit simulierten API-Antworten im bestehenden `/Games/`-Pfad.

## 7. Cell Wars Multiplayer mit zwei Konten testen

1. Spiele die Migration 004 ein. Installiere im Projektordner den lokalen
   WebSocket-Adapter.

   ```powershell
   npm.cmd --prefix match-service ci
   ```

2. Starte den Matchdienst und die vorhandene Website-Vorschau in getrennten
   Terminals. Beide Dienste binden nur an die lokale Adresse.

   ```powershell
   npm.cmd --prefix match-service run local
   ```

   ```powershell
   node terra-ascend/tools/serve.mjs
   ```

3. Öffne [den Hub](http://127.0.0.1:8787/Games/) in zwei getrennten
   Browserprofilen. Die Vorschau nutzt das konfigurierte Supabase-Projekt.
   Melde zwei bestätigte Testkonten an und verbinde sie als Freunde.
   Aktiviere beim Empfänger **Lobby → Privatsphäre → Einladungen erlauben**.
   Die Freigabe ist standardmässig aus.
4. Erstelle eine private Cell-Wars-Lobby. Stelle Spielerlimit, KI-Bots,
   Schwierigkeit und Dauer ein. Lade den Freund über die Lobby oder
   **Freunde → Optionen → Zur Lobby einladen** ein. Sobald der Empfänger
   die persönliche Einladung annimmt, gehört er zur Lobby.
5. Beide setzen sich auf **Bereit**. Der Host wählt **Spiel starten**.
   Geöffnete Hub-Tabs wechseln beim nächsten Dashboard-Abruf automatisch
   zu Cell Wars. In einem bereits geöffneten Spiel erscheint ein diskreter
   Hinweis, über den der Spieler die Partie öffnen kann.
6. Vergleicht Biomasse, Rangliste, Teilung, Ausstoss, Nahrung und das
   Nährstoff-Ereignis. Die Runde läuft bis zum gemeinsamen Ende.
   Eliminierte Spieler schauen zu. Lebende Spieler werden nach aktueller
   Masse gewertet, eliminierte nach bester Masse. Kills lösen Gleichstände
   auf. **Zur Lobby** führt zurück. Der Host kann über
   **Neue Runde vorbereiten** die Bereitschaft zurücksetzen.
7. Unterbrich die Verbindung bei einem Teilnehmer. Der Client versucht
   25 Sekunden automatisch, die Verbindung wiederherzustellen.
   **Partie öffnen** in der Lobby versucht es erneut, solange das Match
   noch verfügbar ist. Bei zwei Tabs desselben Kontos übernimmt der
   zuletzt verbundene Tab. Ein abwesender Lobby-Host stoppt eine laufende
   Serverpartie nicht. Verlässt der Host die Lobby ausdrücklich,
   endet der Zugriff für die Teilnehmer.

Die Spielwelt ist Jeder gegen jeden in der vorhandenen Arena (5600 × 5600).
Die konfigurierbaren Optionen sind 2–8 Personen, 0–20 Bots, die vier
vorhandenen Bot-Schwierigkeiten und Partien von 1, 2 oder 3 Minuten.
Der 15-Sekunden-Countdown startet serverseitig. Fehlt am Start noch ein
zweiter verbundener Spieler, wartet der Matchdienst zusätzlich höchstens
25 Sekunden. Sind nach dem Start alle Teilnehmer für 25 Sekunden weg,
endet die Serverpartie. Die Lobby lässt sich nach dem geplanten Ende
erneut verwenden oder vorher vom Host schliessen.

Die lokale Vorschau verwendet `ws://127.0.0.1:8790` nur auf Loopback.
Für zwei physische Geräte ist der spätere WSS-Endpunkt die geeignete
Testumgebung. So müssen keine Auth-Tokens über unverschlüsselte
Verbindungen im LAN gesendet werden.

## 8. Netzwerk, Datenschutz und Free-Limits

- Supabase prüft jedes WebSocket-Upgrade anhand des JWT, der aktiven
  Auth-Sitzung und der Mitgliedschaft in der passenden Match-ID. Der Spieler kann seine
  Identität im Spielpaket nicht auswählen. Während einer Partie prüft
  der Dienst die Verbindung ungefähr alle acht Sekunden erneut. Ein
  entzogener Zugriff wird bei der nächsten Prüfung durchgesetzt.
  Bei einem Fehler endet die bisherige Freigabe spätestens nach 11,5 Sekunden.
  [Supabase-Dokumentation zur Sitzungsprüfung](https://supabase.com/docs/guides/auth/sessions#how-to-ensure-an-access-token-jwt-cannot-be-used-after-a-user-signs-out)
- Der Matchdienst simuliert mit 60 festen Schritten pro Sekunde.
  Während der Partie sendet er etwa 10 Zustände pro Sekunde, bei
  Wartephasen etwa 4. Positionen und Massen sind quantisiert. Nahrung
  kommt beim Einsteigen vollständig und danach als Änderungen.
  Clients interpolieren etwa 105 ms hinter dem neuesten Zustand.
  Eingaben werden bei Änderungen höchstens etwa 8-mal pro Sekunde
  gesendet. Unveränderte Richtungen werden sparsamer erneuert.
  Übermässige, veraltete und fremde Pakete werden abgewiesen.
- Die Teilnehmer verbinden sich mit dem Matchdienst. Es gibt keine
  direkten Verbindungen zu anderen Spielern und keine öffentliche
  Liste mit Adressen. Ein Browser-Host wäre grundsätzlich manipulierbar.
  Die Simulation läuft deshalb in einer gemeinsamen Instanz und akzeptiert
  ausschliesslich Eingaben. Ein Neustart der Instanz setzt ein laufendes
  Match nicht neu auf. Die geplante Matchfrist gibt die Lobby danach frei.
- PeerJS vereinfacht WebRTC-Signalisierung. Direkte Verbindungen können
  Teilnehmern IP-Adressen offenlegen, und restriktive Netzwerke brauchen
  teils TURN. Supabase Realtime Broadcast hätte zusätzliche Fan-out- und
  Nachrichtenlimits. Für den Spielverkehr ist ein autorisierter WebSocket
  zum separaten Dienst gewählt. Supabase speichert keine laufenden
  Physik- oder Positionsdaten. [PeerJS-FAQ](https://peerjs.com/client/faq) ·
  [WebRTC IP-Privatsphäre](https://www.w3.org/TR/webrtc/#privacy-and-security-considerations) ·
  [Supabase Realtime Limits](https://supabase.com/docs/guides/realtime/limits)
- Workers Free umfasst derzeit 100'000 Durable-Object-Anfragen und
  13'000 GB-Sekunden pro Tag. Eingehende WebSocket-Nachrichten rechnen
  20:1, ausgehende Zustände werden dafür nicht einzeln gezählt.
  Bei 20 gleichzeitig aktiven Personen und maximal 8 Eingaben pro
  Sekunde sind es rund 28'800 gezählte Eingaben pro Spielstunde plus
  Verbindungsaufbau. Drei laufende Räume lägen bei rund 1'380 GB-Sekunden
  je Stunde, zehn Räume mit je zwei Spielern bei rund 4'600.
  Die Supabase-Berechtigungsprüfung verursacht bei 20 verbundenen
  Personen zusätzlich rund 150 RPC-Aufrufe pro Minute. Das sind
  Obergrenzen beziehungsweise Schätzungen ohne gehosteten Lasttest.
  Erreichte Free-Limits können Partien unterbrechen.
  [Cloudflare Durable Objects Pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/)

## 9. Spätere Veröffentlichung nach deiner Freigabe

1. Prüfe zuerst die lokalen Tests und den Sicherungscommit. Spiele 004
   im vorgesehenen Supabase-Projekt ein, falls sie noch fehlt.
   E-Mail-Bestätigung, Data API und die vorhandenen Redirects bleiben
   wie in Abschnitt 2. Supabase Realtime ist für Phase 4 entbehrlich.
2. Richte auf **Cloudflare Workers Free** einen Worker mit dem
   SQLite Durable Object aus
   [match-service/wrangler.jsonc](match-service/wrangler.jsonc) ein.
   Die Projekt-URL und der Publishable Key werden mit der Website geteilt.
   Ein Service-Role-Key ist für den Matchdienst nicht nötig.
   Ein lokaler Wrangler-Build lässt sich mit `deploy --dry-run` prüfen.
3. Erst wenn du den Worker veröffentlichen willst, verwende im Projektordner
   nach deiner Wrangler-Anmeldung folgendes Kommando.

   ```powershell
   npx wrangler@4.169.1 deploy --config match-service/wrangler.jsonc
   ```

   Trage den WSS-Ursprung des Workers in
   [shared/cellwars/config.js](shared/cellwars/config.js) ein. Die Variante
   unter `workers.dev` ist bereits in der Cell-Wars-CSP erlaubt.
   Bei einer eigenen Domain ergänze gezielt deinen WSS-Ursprung in
   `cell-wars/index.html`. Lass im Worker nur die vorgesehenen
   Website-Ursprünge in `ALLOWED_ORIGINS` zu.
4. Teste nach eigener Freigabe mit zwei Konten und zwei Geräten die
   Einladungen, denselben Spielstand, den Wechsel zwischen WLAN und
   Mobilnetz, Revanche, Touch und die Rückkehr zur Lobby. Prüfe die
   Workers-Free-Auslastung. Ein Tarifwechsel ist dafür nicht vorgesehen.
5. Vergleiche `git status` und `git log --oneline -5` mit dem getesteten
   Stand. Sichere etwaige WSS-Konfigurationsänderungen in einem eigenen
   Commit. Erst nach ausdrücklicher Freigabe veröffentlichst du den
   geprüften Stand über die für Pages konfigurierte Branch. Die
   ursprüngliche Projektadresse bleibt `/Games/`.

Den aktuellen Architektur-, Test- und Übergabestand findest du in
[PROJECT_STATUS.md](PROJECT_STATUS.md).
