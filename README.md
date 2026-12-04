# ISMS-Tool (Prototyp)

Webbasiertes Informationssicherheits-Managementsystem für CISOs nach ISO/IEC 27001/27002, mandantenfähig für KMU und Gruppen mit Gesellschaften. Läuft lokal auf Windows und macOS (Docker oder Podman) und später unverändert auf einem Server oder als SaaS.

**Starten:** siehe [docs/ANLEITUNG.md](docs/ANLEITUNG.md). Kurzform: Docker Desktop installieren, `start-windows.bat` bzw. `start-mac.command` ausführen, http://localhost:3000 öffnen, Login `admin@example.ch` / `admin`.

## Umfang des Prototyps

| Bereich | Inhalt |
|---|---|
| Mandanten und Gruppe | Mandanten mit getrennten Daten (Row-Level-Security in PostgreSQL), Gesellschaften mit Hierarchie und Bedeutung 1 bis 3, Umschalter «alle Gesellschaften (konsolidiert)» oder eine Gesellschaft |
| Stammdaten | Personen, ISMS-Rollen und Zuweisungen, Unternehmensprofil, Risikomodell (Skalen, Stufen, Risikoappetit), Klassifizierungsdimensionen über CIA hinaus, Schutzobjekt-Gruppen mit frei definierbaren Zusatzfeldern, Klassen, Beziehungstypen, Gefährdungen (BSI elementare Gefährdungen), Szenario-Katalog, Auswirkungskategorien |
| Schutzobjekte | Fünf Gruppen (Prozesse, Informationen, Applikationen, Systeme/Services/Plattformen, Infrastrukturen), Verknüpfungen, Vererbung des Schutzbedarfs nach dem Maximumprinzip, Anzeige mitwirkender Controls tragender Objekte |
| Risiken | Szenariobasiert: Prosa, betroffene Schutzobjekte, Gefährdungen, Auswirkungen je Kategorie (qualitativ), Controls mit Wirkung auf Wahrscheinlichkeit oder Auswirkung, Bewertung brutto/netto/Ziel mit Verlauf, rechnerischer Netto-Vorschlag, Restrisiko-Akzeptanz, Matrix und Mehrjahrestrend |
| Controls | Eigene Controls, Umsetzung und Erfüllungsgrad je Schutzobjekt, Akzeptanzkriterien, Mapping auf Normanforderungen, Ausrollen auf viele Schutzobjekte |
| Kataloge und SoA | Excel-Import mit Vorlage und Probelauf (ISO 27001 Anhang A / 27002, auch für DORA, FINMA, DSG usw.), wiederholbarer Import ohne Dubletten, SoA je Gesellschaft, SoA-Export als Excel, Controls aus Katalog erzeugen |
| Massnahmen | Mit Verantwortlichen, Terminen, Priorität, Fortschritt, Bezug zu Risiko, Control, Schutzobjekt |
| KI | Modellneutrale Schnittstelle (Anthropic Claude oder OpenAI-kompatibel, z.B. lokales Ollama), strukturierte JSON-Antworten, Vorschläge für Szenariotext, Gefährdungen, Auswirkungen und Controls, jeder Vorschlag wird von einer Person übernommen oder verworfen, Protokoll jedes Aufrufs |
| Nachvollziehbarkeit | Audit-Trail jeder Änderung mit alt/neu, logisches Löschen (Archivieren) |

## Architektur

```
Browser ──> app (Node.js 22, Fastify, TypeScript)  ──> db (PostgreSQL 17)
            ├─ /api/...   REST-Schnittstelle
            └─ /          React-Oberfläche (Mantine)
```

- **server/** Fastify-API. `migrations/` enthält das SQL-Schema; Migrationen laufen beim Start automatisch. Jede Anfrage läuft in einer Transaktion mit der Datenbankrolle `isms_app` und `app.tenant_id`, die Row-Level-Security trennt die Mandanten.
- **web/** React + Vite + Mantine.
- **server/src/ai/** KI-Adapter (`providers.ts`) und Anwendungsfälle (`routes.ts`).
- **vorlagen/** Excel-Importvorlage.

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
- Interview-Checklisten mit Erfüllungsgrad
- Gruppenrisiken mit gewichteter Konsolidierung, Risiko-Snapshots
- Prompts als versionierte Daten, Datenrichtlinie und Maskierung je Mandant für die KI
- OSCAL-, JSON- und XML-Austausch, Berichte als DOCX/PDF/PPTX
- Automatisierte Tests
