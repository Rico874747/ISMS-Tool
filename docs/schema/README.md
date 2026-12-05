# ISMS-Tool · Datenbank MVP

Basis: Datenmodell Version 1.0 (freigegeben 5.12.2026), Release MVP. PostgreSQL 16.

| Datei | Inhalt |
|---|---|
| isms_mvp_schema.sql | Schema `isms`: 80 Tabellen, 3 Sichten, Row-Level-Security auf allen Mandantentabellen, Audit-Trigger, Rolle `isms_app` |
| seed_demo_iso27002_de.sql | Demo-Mandant «Demo AG» mit ISO/IEC 27002:2022 (de) aus der Kundenvorlage: 4 Kapitel, 93 Controls, Attribute, 17 Rollen mit Durchfuehrung (RACI R). Lizenzierter Normtext, nur intern verwenden; bewusst nicht im Repository (Import über die Oberfläche). |
| gen_seed_from_catalog.py | Erzeugt den Seed aus `kataloge/iso27002-2022_de.json` |
| test_mvp_schema.sql | 8 Tests: Vererbung Schutzbedarf, Zyklusschutz, Netto-Vorschlag, Begruendungspflicht, Mandantentrennung lesen/schreiben, Audit-Log unveraenderbar |

## Ausfuehren

```
createdb isms
psql -d isms -v ON_ERROR_STOP=1 -f isms_mvp_schema.sql
psql -d isms -v ON_ERROR_STOP=1 -f seed_demo_iso27002_de.sql
```

Die Applikation verbindet sich mit einer Login-Rolle in `isms_app` und setzt pro Request
`SET app.tenant_id = '<uuid>'` und `SET app.user_id = '<uuid>'`.

Testlauf 5.12.2026 auf PostgreSQL 16.15: alle 8 Tests wie erwartet.
