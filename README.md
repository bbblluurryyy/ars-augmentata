# Ars Augmentata – Prototyp 1: Szenen-Wiedererkennung

Technischer Test: Wie zuverlässig wird eine Szene draußen wiedererkannt?
Verstecken und Finden laufen auf demselben Gerät. Kein Server, kein GPS, keine Fotos.

## Dateien

| Datei | Inhalt |
|---|---|
| `index.html` | alle Screens (Start, Verstecken, Finden, Debug, Botschaft) |
| `css/style.css` | Gestaltung |
| `js/config.js` | **alle Schwellenwerte und Parameter** |
| `js/cv-loader.js` | lädt OpenCV.js mit Fortschrittsanzeige |
| `js/camera.js` | Rückkamera, Frame auf 480 px verkleinern |
| `js/fingerprint.js` | ORB-Fingerabdruck, Ratio-Test, RANSAC-Homographie |
| `js/store.js` | IndexedDB (Einträge + Testlogs) |
| `js/log.js` | Testlog aufzeichnen und als JSON exportieren |
| `js/app.js` | Ablauf und Oberfläche |
| `serve.rb` | lokaler HTTPS-Server fürs iPhone (Ruby, vorinstalliert) |

## Auf GitHub Pages veröffentlichen

1. Auf github.com ein neues **öffentliches** Repository anlegen, z. B. `ars-augmentata`.
2. Dateien hochladen, entweder im Browser („Add file → Upload files“, alle Dateien und Ordner hineinziehen) oder per Terminal:
   ```bash
   git init
   git add .
   git commit -m "Prototyp 1"
   git branch -M main
   git remote add origin https://github.com/DEIN-NAME/ars-augmentata.git
   git push -u origin main
   ```
3. Im Repository: **Settings → Pages → Build and deployment → Source: „Deploy from a branch“**, Branch `main`, Ordner `/ (root)`, Save.
4. Nach ca. 1 Minute ist die Seite unter `https://DEIN-NAME.github.io/ars-augmentata/` erreichbar (HTTPS automatisch).
5. Auf dem iPhone in Safari öffnen, Kamera erlauben. Tipp: „Teilen → Zum Home-Bildschirm“.

Bei Änderungen einfach erneut pushen. Safari cached stark; im Zweifel Seite neu laden.

## Lokal über HTTPS auf dem iPhone testen

Safari gibt die Kamera nur über HTTPS frei. `serve.rb` nutzt das Ruby, das auf jedem Mac vorinstalliert ist, und erzeugt beim ersten Start selbst eine kleine Zertifizierungsstelle im Ordner `certs/`. Es muss nichts installiert werden.

**1. Server starten** (im Terminal, im Projektordner):
```bash
ruby serve.rb
```
Er zeigt die Adresse fürs iPhone an, z. B. `https://192.168.1.23:8443`. Fragt macOS, ob Ruby eingehende Verbindungen annehmen darf: erlauben.

**2. Einmalig: dem iPhone das Zertifikat beibringen**
1. `open certs` öffnet den Ordner. Die Datei `rootCA.pem` per AirDrop aufs iPhone schicken.
2. iPhone: Einstellungen → „Profil geladen“ (ganz oben) → Installieren.
3. Einstellungen → Allgemein → Info → ganz unten **Zertifikatsvertrauenseinstellungen** → „Ars Augmentata Dev CA“ einschalten.

**3.** Die angezeigte Adresse auf dem iPhone in Safari öffnen (Mac und iPhone im selben WLAN).

Wechselt die IP des Macs (anderes WLAN), stellt `serve.rb` das Server-Zertifikat automatisch neu aus. Das iPhone muss nichts neu lernen.

`certs/rootCA-key.pem` bleibt auf dem Mac und wird vom Server nicht ausgeliefert. Nicht weitergeben: Wer diesen Schlüssel hat, kann Zertifikate ausstellen, denen dein iPhone vertraut. Nach dem Kurs das Profil auf dem iPhone wieder löschen (Einstellungen → Allgemein → VPN und Geräteverwaltung).

## Testlog

Beim Finden wird jede Auswertung protokolliert und alle 5 s in IndexedDB gesichert. Export im Debug-Panel oder auf dem Startscreen (iOS öffnet den Teilen-Dialog → „In Dateien sichern“ oder AirDrop).
„Markieren“ setzt einen Zeitstempel ins Log, z. B. „jetzt stehe ich an der richtigen Stelle“.

Aufbau pro Frame: `t` (ms seit Sitzungsstart), `best`/`bestLabel`, `score` (Inlier), `good` (Matches nach Ratio-Test), `kp` (Keypoints im Frame), `ms` (Rechenzeit), `threshold`, `streak`, `found`, `scores` (alle Einträge).
