# Goals einrichten: Sync und Installation

Du brauchst zwei kostenlose Konten. Beides dauert zusammen etwa 15 Minuten.

- **Supabase** speichert deine Daten, damit Handy und Mac denselben Stand haben.
- **GitHub Pages** stellt die App online, damit du sie auf allen Geräten installieren kannst.

Die App läuft danach komplett unabhängig von Claude.

---

## Teil A: Supabase (Datenbank für den Sync)

1. Geh auf **supabase.com** und klicke auf **Start your project**. Registriere dich, am einfachsten mit deinem GitHub-Konto (siehe Teil B, Schritt 1).
2. Klicke auf **New project**.
   - Name: `goals`
   - Region: **Central EU (Frankfurt)**
   - Database Password: Lass eins erzeugen und speichere es in deinem Passwort-Manager. Die App braucht es nicht.
3. Warte, bis das Projekt fertig ist (ca. 1 Minute). Öffne dann links den **SQL Editor**.
   - Klicke auf **New query**.
   - Kopiere den Inhalt der Datei `supabase.sql` hinein und klicke auf **Run**.
   - Unten muss "Success" stehen.
4. Öffne **Project Settings → API Keys** (oder oben den Button **Connect**). Kopiere:
   - die **Project URL** (sieht aus wie `https://abcdefgh.supabase.co`)
   - den **publishable key** (beginnt mit `sb_publishable_…`; bei älteren Projekten heißt er `anon` `public`)

   Diese beiden Werte darfst du mir schicken. Sie sind dafür gemacht, öffentlich in einer App zu stehen. Deine Daten schützt die Datenbank-Regel aus Schritt 3. **Den `secret`- bzw. `service_role`-Key bitte nie weitergeben.**

## Teil B: GitHub Pages (App online stellen)

1. Geh auf **github.com** und registriere dich.
2. Klicke oben rechts auf **+ → New repository**.
   - Name: `goals`
   - Sichtbarkeit: **Public**. Kostenloses Hosting gibt es nur für öffentliche Repositories. Öffentlich ist dabei nur der Programmcode, deine Daten liegen in Supabase.
   - Dann **Create repository**.
3. Klicke auf den Link **uploading an existing file**. Markiere im Ordner `goals-app` alle Dateien (⌘ + A) und zieh sie hinein. Es gibt keine Unterordner. Klicke dann auf **Commit changes**.
4. Öffne **Settings → Pages**.
   - Source: **Deploy from a branch**
   - Branch: **main**, Ordner **/ (root)**
   - Dann **Save**.

   Nach 1 bis 2 Minuten steht oben deine Adresse, z.B. `https://deinname.github.io/goals/`.
5. Zurück in Supabase: Trag unter **Authentication → URL Configuration → Site URL** diese Adresse ein. Dorthin führt dann der Bestätigungslink aus der E-Mail.

## Teil C: Installieren und anmelden

**Mac (Safari):** Öffne die Adresse und wähle im Menü **Ablage → Zum Dock hinzufügen**.
In Chrome gibt es dafür ein Installieren-Symbol rechts in der Adressleiste.

**iPhone (Safari):** Öffne die Adresse, tippe auf **Teilen → Zum Home-Bildschirm** und starte die App dann über das neue Symbol.
Wichtig: Melde dich in der installierten App an, nicht im Safari-Tab. Auf dem iPhone haben beide getrennte Speicher.

**Anmelden:** Geh in der App auf **Einstellungen → Sync zwischen Geräten**.
- Beim ersten Mal: **Konto erstellen**, dann den Link in der E-Mail bestätigen und **Anmelden**.
- Auf jedem weiteren Gerät einfach mit denselben Daten **Anmelden**.

**Empfohlen, danach:** Schalte in Supabase unter **Authentication → Sign In / Providers** die Option **Allow new users to sign up** aus. Dann kann niemand sonst ein Konto in deiner Datenbank anlegen.

---

## Wie der Sync funktioniert

- Jede Änderung wird nach etwa 1,5 Sekunden hochgeladen. Wenn du die App öffnest oder zu ihr zurückkehrst, holt sie den neuesten Stand.
- Offline kannst du ganz normal eintragen. Sobald du wieder online bist, wird alles abgeglichen.
- Hast du auf zwei Geräten denselben Wert geändert, gilt die neuere Änderung.
- Das Backup unter Einstellungen funktioniert zusätzlich weiter.

## Später Änderungen hochladen

Wenn ich die App verbessere, lädst du die geänderten Dateien genauso wie in Teil B, Schritt 3 hoch. Gleichnamige Dateien werden dabei ersetzt.
Die installierte App holt sich die neue Version beim nächsten Öffnen mit Internetverbindung.
