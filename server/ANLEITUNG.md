# Weightplan-Server einrichten (Cloudflare)

Der Server lässt eingeladene Personen Claude in der App nutzen, ohne eigenes Konto. Er kennt den API-Schlüssel, prüft den Einladungscode und zählt die Anfragen pro Person und Tag. Einträge, Fotos und Antworten speichert er nicht.

Dauer: etwa 20 Minuten, am PC. Die Bezeichnungen der Menüpunkte können bei Cloudflare und Anthropic leicht abweichen.

## 1. Schlüssel in der Claude Console

1. [platform.claude.com](https://platform.claude.com) öffnen und anmelden.
2. Einen Workspace anlegen, z. B. „Weightplan Freunde“, und dort ein Monatslimit setzen (z. B. 10 $).
3. In diesem Workspace einen API-Schlüssel erstellen und kopieren. Er wird nur einmal angezeigt.

## 2. Worker anlegen

1. [dash.cloudflare.com](https://dash.cloudflare.com) öffnen, kostenloses Konto anlegen oder anmelden.
2. **Workers & Pages** → **Create** → Worker aus der „Hello World“-Vorlage, Name z. B. `weightplan`, **Deploy**.
3. **Edit code** öffnen, alles löschen, den Inhalt von [worker.js](worker.js) einfügen, **Deploy**.

## 3. Datenbank für die Zähler

1. **Storage & Databases** → **D1** → **Create database**, Name z. B. `weightplan`. Tabellen legt der Server selbst an.
2. Zurück zum Worker → **Bindings** (oder **Settings** → **Bindings**) → **Add** → **D1 database**. Variable name: `DB`, Datenbank: `weightplan`.

## 4. Schlüssel und Einladungen eintragen

Beim Worker unter **Settings** → **Variables and Secrets** zwei Einträge vom Typ **Secret** anlegen:

| Name | Wert |
|---|---|
| `ANTHROPIC_API_KEY` | der Schlüssel aus Schritt 1 |
| `INVITES` | `Anna=CODE1, Ben=CODE2` |

Je Person ein eigener Code aus dem Passwortmanager: 20 Zeichen, nur Buchstaben und Ziffern (erlaubt sind 12 bis 64 Zeichen, auch `-` und `_`). Danach **Deploy**.

Optional als normale Variable: `LIMIT_USER` (eigene Anfragen pro Person und Tag, sonst 10) und `LIMIT_AUTO` (automatische Prüfungen und Wochenaufgaben, sonst 12).

## 5. Prüfen und einladen

1. Die Adresse des Workers öffnen, z. B. `https://weightplan.NAME.workers.dev`. Es erscheint `{"app":"weightplan-server"}`.
2. Die Einladung ist Adresse und Code in einer Zeile: `weightplan.NAME.workers.dev/CODE1`. Sie ist persönlich, wie ein Passwort.
3. Die Person installiert die [APK](https://github.com/chrscho388-eng/weightduelljourney/releases/download/latest/Weightplan.apk), öffnet den Tab **Profil** und fügt die Zeile unter „Einladung“ ein.

## Später

- **Jemanden sperren:** den Namen aus `INVITES` entfernen und neu bereitstellen. Ein Secret lässt sich nicht anzeigen, nur ersetzen. Bewahre die ganze Zeile deshalb im Passwortmanager auf.
- **Kosten sehen:** in der Claude Console beim Workspace. Ist das Monatslimit erreicht, meldet die App das, eintragen geht weiter von Hand.
- **Neue Version des Servers:** den Inhalt von `worker.js` neu einfügen, alles andere bleibt.
