MEIN BUDGET V1.6 - CLOUD-SYNC-TESTVERSION

Die bisherige Budget-App mit optionaler Widget-Synchronisierung per HTTPS.
Cloudflare-URL und WRITE_TOKEN nur in den App-Einstellungen eintragen,
niemals in den Quellcode. Scriptable benoetigt separat das neue Cloud-Skript
und READ_TOKEN. Nur eine installierte App als schreibende Quelle einrichten.

Nur der zusammengefasste Widget-Stand wird uebertragen; Ausgaben und Notizen
bleiben im lokalen Speicher. Lokale JSON-Backups weiterhin regelmaessig sichern.
Keine Weiterleitung zu Scriptable beim Speichern einer Ausgabe.
Offline-Aenderungen werden beim naechsten Online-Oeffnen nachgesendet.
Widget-Aktualisierungen bleiben von iOS abhaengig; KV kann verzoegert liefern.

Die bestehende Adresse, Datenstruktur und persoenlichen Ueberraschungen bleiben
erhalten. Nur mit unveraenderter URL/localStorage-Datenbasis aktualisieren.
Schluessel sind absichtlich nicht im Budget-Backup enthalten.

Einrichtung: separate 00-ANLEITUNG.txt im vollstaendigen Installationspaket.
