-- LUEG: Katalogimport mit Spaltenzuordnung (Importprofile), Kurzfassung und Beschreibung, Zusatzfelder
SET search_path = isms, public;

ALTER TABLE requirement_text ADD COLUMN summary text;       -- «Kurzfassung» (z.B. Spalte «Text» der Kundenvorlage)
ALTER TABLE requirement_text ADD COLUMN description text;   -- «Beschreibung» (z.B. Spalte «Kurztext»)
ALTER TABLE requirement ADD COLUMN custom_fields jsonb NOT NULL DEFAULT '{}';  -- weitere Spalten aus dem Import

-- Zuordnung Spalten -> Felder, je Mandant; wird beim naechsten Import an den Spaltenkoepfen wiedererkannt
CREATE TABLE import_profile (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenant(id),
  name        text NOT NULL,
  description text,
  signature   text[] NOT NULL DEFAULT '{}',   -- normalisierte Spaltenkoepfe des Hauptblatts
  mapping     jsonb NOT NULL,                 -- siehe server/src/catalog/mapping.ts
  created_at  timestamptz NOT NULL DEFAULT now(), created_by uuid,
  updated_at  timestamptz NOT NULL DEFAULT now(), updated_by uuid,
  UNIQUE (tenant_id, name)
);
ALTER TABLE import_profile ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON import_profile FOR ALL USING (tenant_id = isms.current_tenant()) WITH CHECK (tenant_id = isms.current_tenant());
GRANT SELECT, INSERT, UPDATE, DELETE ON import_profile TO isms_app;
CREATE TRIGGER import_profile_audit AFTER INSERT OR UPDATE OR DELETE ON import_profile FOR EACH ROW EXECUTE FUNCTION isms.tg_audit();
CREATE TRIGGER import_profile_touch BEFORE UPDATE ON import_profile FOR EACH ROW EXECUTE FUNCTION isms.tg_touch();
