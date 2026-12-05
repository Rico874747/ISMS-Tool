-- LUEG: Drucken / PDF-Berichte
-- Berichtseinstellungen je Mandant (Logos per Upload, Herausgeber, Fusszeile, Vertraulichkeit, Unterschriften)
-- und Protokoll jedes Ausdrucks in report_run (Audit-Trail).
SET search_path = isms, public;

-- Hochgeladene Bilder fuer Berichte (getrennt, damit Binaerdaten nicht im Audit-Trail landen)
CREATE TABLE report_image (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid NOT NULL REFERENCES tenant(id),
  filename   text,
  mime_type  text NOT NULL CHECK (mime_type IN ('image/png','image/jpeg','image/svg+xml')),
  data       bytea NOT NULL,
  sha256     text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid
);

CREATE TABLE report_settings (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id               uuid NOT NULL UNIQUE REFERENCES tenant(id),
  logo_left_id            uuid REFERENCES report_image(id) ON DELETE SET NULL,   -- z.B. Kundenlogo
  logo_right_id           uuid REFERENCES report_image(id) ON DELETE SET NULL,   -- z.B. Beraterlogo
  show_lueg_logo          boolean NOT NULL DEFAULT false,
  issuer_name             text,     -- Herausgeber, z.B. Beratungsfirma
  issuer_details          text,     -- Adresse, Kontakt
  footer_text             text,
  default_confidentiality text NOT NULL DEFAULT 'internal' CHECK (default_confidentiality IN ('public','internal','confidential','secret')),
  signature_owner_label   text NOT NULL DEFAULT 'Risk Owner',
  signature_accept_label  text NOT NULL DEFAULT 'Risikoakzeptanz durch',
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid
);

-- Protokoll: Ausdrucke ohne Vorlage zulassen und Berichtsart, Titel, Vertraulichkeit festhalten
ALTER TABLE report_run ALTER COLUMN template_id DROP NOT NULL;
ALTER TABLE report_run ADD COLUMN report_type text;
ALTER TABLE report_run ADD COLUMN title text;
ALTER TABLE report_run ADD COLUMN confidentiality text;
ALTER TABLE report_run ADD COLUMN object_id uuid;
ALTER TABLE report_run ADD COLUMN page_count integer;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['report_image','report_settings'] LOOP
    EXECUTE format('ALTER TABLE isms.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON isms.%I FOR ALL USING (tenant_id = isms.current_tenant()) WITH CHECK (tenant_id = isms.current_tenant())', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON isms.%I TO isms_app', t);
  END LOOP;
END $$;
CREATE TRIGGER report_settings_audit AFTER INSERT OR UPDATE OR DELETE ON report_settings FOR EACH ROW EXECUTE FUNCTION isms.tg_audit();
CREATE TRIGGER report_settings_touch BEFORE UPDATE ON report_settings FOR EACH ROW EXECUTE FUNCTION isms.tg_touch();
