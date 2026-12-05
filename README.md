# LUEG (Prototyp)

**Alles im Blick. Immer einen Schritt voraus.**

LUEG ist ein webbasiertes Informationssicherheits-Managementsystem für CISOs nach ISO/IEC 27001/27002, mandantenfähig für KMU und Gruppen mit Gesellschaften. Läuft lokal auf Windows und macOS (Docker oder Podman) und später unverändert auf einem Server oder als SaaS.

**Starten:** siehe [docs/ANLEITUNG.md](docs/ANLEITUNG.md). Kurzform: Docker Desktop installieren, `start-windows.bat` bzw. `start-mac.command` ausführen, http://localhost:3000 öffnen, Login `admin@example.ch` / `admin`. **Aktualisieren:** `update-windows.bat` bzw. `update-mac.command` (holt den neuesten Stand von GitHub, Daten bleiben erhalten).

## Umfang des Prototyps

| Bereich | Inhalt |
|---|---|
| Mandanten und Gruppe | Mandanten mit getrennten Daten (Row-Level-Security in PostgreSQL), Struktur Konzerngruppe oder Einzelfirma (genau eine Gesellschaft, ohne Gruppenfelder), Verhältnis Beratungsmandat (mit Auftrag, Zeitraum, Ansprechperson), eigene Organisation, Vorlage oder Demo, ein Login für alle Mandanten (Identität und Mitgliedschaften), Assistent «Neuer Mandant» mit Kopie von Stammdaten, Katalogen (Lizenzbestätigung) und Controls aus einer Vorlage, Einladungen, Gesellschaften mit Hierarchie und Bedeutung 1 bis 3, Umschalter «alle Gesellschaften (konsolidiert)» oder eine Gesellschaft |
| Stammdaten | Personen, ISMS-Rollen und Zuweisungen, Unternehmensprofil, Risikomodell (Skalen, Stufen, Risikoappetit), Klassifizierungsdimensionen über CIA hinaus, Schutzobjekt-Gruppen mit frei definierbaren Zusatzfeldern, Klassen, Beziehungstypen, Gefährdungen (BSI elementare Gefährdungen), Szenario-Katalog, Auswirkungskategorien |
| Schutzobjekte | Fünf Gruppen (Prozesse, Informationen, Applikationen, Systeme/Services/Plattformen, Infrastrukturen), Verknüpfungen, Vererbung des Schutzbedarfs nach dem Maximumprinzip, Anzeige mitwirkender Controls tragender Objekte |
| Risiken | Szenariobasiert: Prosa, betroffene Schutzobjekte, Gefährdungen, Auswirkungen je Kategorie (qualitativ), Controls mit Wirkung auf Wahrscheinlichkeit oder Auswirkung, Bewertung brutto/netto/Ziel mit Verlauf, rechnerischer Netto-Vorschlag, Restrisiko-Akzeptanz, Matrix und Mehrjahrestrend |
| Controls | Eigene und aus Katalogen übernommene Controls (1:1 mit Text und verantwortlichen Rollen), Umsetzung und Erfüllungsgrad je Schutzobjekt, Akzeptanzkriterien, Mapping auf Normanforderungen, Anwendbarkeitsregeln je Gruppe/Klasse/Schutzbedarf (Pflicht oder Vorschlag), direkte Zuordnung «ISO x.y» am Schutzobjekt, Ausrollen auf viele Schutzobjekte, Erfüllungsmatrix als Heatmap |
| Kataloge und SoA | Import im Standardformat OSCAL (JSON, XML, LUEG-OSCAL-Tabelle xlsx/csv), freie Excel-Kataloge über Importprofile nach OSCAL umgewandelt, OSCAL-Export je Katalog; Kataloge versioniert und je Mandant (lizenzierte Normtexte), wiederholbarer Import ohne Dubletten, SoA je Gesellschaft mit abgeleitetem Umsetzungsstand, SoA-Export als Excel, Abdeckung je Anforderung (Schutzobjekte, Ø Erfüllungsgrad) |
| Interviews (Gap-Analyse) | Checklisten von Grund auf (Katalog nach Kapiteln, eigene Controls, offene Massnahmen, eigene Prüfpunkte) oder per Filterregel (Rolle und RACI-Buchstabe, Kapitel, Attribute, Schlüsselcontrols, Erfüllungsgrad), «Regel neu anwenden» mit Anzeige neuer und wegfallender Punkte, Vorlagen; Interview-Maske mit Kassetten-Navigation (⏮ ◀ ▶ ⏭, Alt+Pfeiltasten), Sprung zu, «nur offene», automatisches Speichern; Befund, Massnahmen zur Verbesserung (mehrere mit «+ Massnahme»), Erfüllungsgrad in 10-%-Schritten je Gesellschaft, Zuständigkeit (auch neue Person ohne Login), Termin, Priorität, Risiken und Gefährdungen (Vorschläge aus der Matrix, Katalog oder frei); Ergebnisse gelten ab dem Speichern und bleiben änderbar |
| RACI und Gefährdungen | Standard-RACI je Control als Matrix (mindestens ein R, höchstens ein A; «D» der Vorlage = R), Gefährdungskataloge (BSI G 0 Standard und schreibgeschützt, weitere einrichtbar), Gefährdungsmatrix Anforderung × Gefährdung mit Best-Practice-Vorschlag ISO/IEC 27002:2022 → G 0, Bestätigen oder Verwerfen je Zeile/Spalte, Excel-Export |
| Massnahmen | Mit Verantwortlichen, Terminen, Priorität, Fortschritt, Bezug zu Risiko, Control, Schutzobjekt |
| KI | Modellneutrale Schnittstelle (Anthropic Claude oder OpenAI-kompatibel, z.B. lokales Ollama), strukturierte JSON-Antworten, Vorschläge für Szenariotext, Gefährdungen, Auswirkungen und Controls, jeder Vorschlag wird von einer Person übernommen oder verworfen, Protokoll jedes Aufrufs |
| Nachvollziehbarkeit | Audit-Trail jeder Änderung mit alt/neu, logisches Löschen (Archivieren) |

## Architektur

```
Browser ──> app (Node.js 22, Fastify, TypeScript)  ──> db (PostgreSQL 17)
            ├─ /api/...   REST-Schnittstelle
            └─ /          React-Oberfläche (Mantine)
```

- **server/** Fastify-API. `migrations/001_isms_mvp_schema.sql` ist das freigegebene Datenmodell v1.0 (Schema `isms`), `002_prototyp.sql` ergänzt Nummernkreise und Systemrollen, `003_beratung_controls.sql` Login-Identitäten, Mitgliedschaften, Mandantentyp, Anwendbarkeitsregeln und die Abdeckungssicht. Migrationen laufen beim Start automatisch. Jede Anfrage läuft in einer Transaktion mit der Datenbankrolle `isms_app`, `app.tenant_id` und `app.user_id`; die Row-Level-Security trennt die Mandanten, ein Trigger schreibt den Audit-Trail.
- **docs/schema/** Beschreibung und Testskript des Datenmodells.
- **web/** React + Vite + Mantine.
- **server/src/ai/** KI-Adapter (`providers.ts`) und Anwendungsfälle (`routes.ts`).
- **vorlagen/** LUEG-OSCAL-Tabelle (leere Importvorlage).

Tech-Stack-Begründung: eine Sprache (TypeScript) für Oberfläche und Server hält den Prototyp klein und wartbar; PostgreSQL deckt Mandantentrennung (RLS), JSONB-Zusatzfelder und rekursive Abfragen (Vererbung) ab; Docker Compose macht Windows und Mac identisch.

## Entwicklung

Voraussetzungen: Node.js 22, Docker.

```bash
docker compose up -d db                     # nur die Datenbank (Port 5433)
cd server && npm install
DATABASE_URL=postgres://isms:isms-lokal@localhost:5433/isms npm run dev
cd web && npm install && npm run dev        # http://localhost:5173
```

## Noch nicht enthalten (nächste Schritte)

- Anmeldung über Microsoft Entra ID (SSO), feinere Rechte je Gesellschaft
- Berichtsimport (Audit, Pentest, Schwachstellenscans) mit Befunden und Massnahmenvorschlägen
- Abdeckungssicht je Gefährdung, KI-Vorschläge für die Gefährdungsmatrix
- Gruppenrisiken mit gewichteter Konsolidierung, Risiko-Snapshots
- Prompts als versionierte Daten, Datenrichtlinie und Maskierung je Mandant für die KI
- OSCAL-, JSON- und XML-Austausch, Berichte als DOCX/PDF/PPTX
- Automatisierte Tests
