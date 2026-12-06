-- LUEG: Anpassung der Oberflaeche (Thema, Menueleiste, Favoriten) je Person und Mandant, Vorgabe je Mandant
SET search_path = isms, public;

-- je Person und Mandant (app_user ist mandantenbezogen): Thema, Standort, Menue-Anzeige, ausgeblendete Funktionen, Favoriten, Reihenfolge
ALTER TABLE app_user ADD COLUMN ui_settings jsonb NOT NULL DEFAULT '{}';

-- Vorgabe der Administration je Mandant: fuer alle ausgeblendete Funktionen
CREATE TABLE tenant_ui_setting (
  tenant_id      uuid PRIMARY KEY REFERENCES tenant(id),
  hidden_modules text[] NOT NULL DEFAULT '{}',
  updated_at     timestamptz NOT NULL DEFAULT now(),
  updated_by     uuid
);
ALTER TABLE tenant_ui_setting ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON tenant_ui_setting FOR ALL USING (tenant_id = isms.current_tenant()) WITH CHECK (tenant_id = isms.current_tenant());
GRANT SELECT, INSERT, UPDATE, DELETE ON tenant_ui_setting TO isms_app;
