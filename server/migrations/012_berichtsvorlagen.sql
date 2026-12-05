-- LUEG: Berichtsvorlagen je Mandant (Seite, Deckblatt, Kopf-/Fusszeile, Farben, Schrift, Inhalte)
-- mehrere Vorlagen, eine Standardvorlage, Zuordnung je Berichtsart; Kundenschrift mit Lizenzbestaetigung
SET search_path = isms, public;

ALTER TABLE report_image DROP CONSTRAINT report_image_mime_type_check;
ALTER TABLE report_image ADD CONSTRAINT report_image_mime_type_check
  CHECK (mime_type IN ('image/png','image/jpeg','image/svg+xml','font/ttf','font/otf'));
ALTER TABLE report_image ADD COLUMN license_confirmed_by uuid REFERENCES app_user(id);
ALTER TABLE report_image ADD COLUMN license_confirmed_at timestamptz;

CREATE TABLE report_layout (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenant(id),
  name        text NOT NULL,
  description text,
  is_default  boolean NOT NULL DEFAULT false,
  settings    jsonb NOT NULL DEFAULT '{}',     -- page, cover, header, footer, style, content (siehe src/reports/layout.ts)
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid,
  UNIQUE (tenant_id, name)
);
CREATE UNIQUE INDEX report_layout_one_default ON report_layout (tenant_id) WHERE is_default;

-- abweichende Vorlage je Berichtsart (sonst Standardvorlage)
CREATE TABLE report_layout_assignment (
  tenant_id   uuid NOT NULL REFERENCES tenant(id),
  report_type text NOT NULL,
  layout_id   uuid NOT NULL REFERENCES report_layout(id) ON DELETE CASCADE,
  PRIMARY KEY (tenant_id, report_type)
);

ALTER TABLE report_run ADD COLUMN layout_id uuid REFERENCES report_layout(id) ON DELETE SET NULL;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['report_layout','report_layout_assignment'] LOOP
    EXECUTE format('ALTER TABLE isms.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON isms.%I FOR ALL USING (tenant_id = isms.current_tenant()) WITH CHECK (tenant_id = isms.current_tenant())', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON isms.%I TO isms_app', t);
    EXECUTE format('CREATE TRIGGER %I AFTER INSERT OR UPDATE OR DELETE ON isms.%I FOR EACH ROW EXECUTE FUNCTION isms.tg_audit()', t || '_audit', t);
  END LOOP;
END $$;
CREATE TRIGGER report_layout_touch BEFORE UPDATE ON report_layout FOR EACH ROW EXECUTE FUNCTION isms.tg_touch();

-- Bestehende Einstellungen als Standardvorlage uebernehmen
INSERT INTO report_layout (tenant_id, name, is_default, settings)
SELECT s.tenant_id, 'Standard', true, jsonb_build_object(
  'header', jsonb_build_object('logo_left_id', s.logo_left_id, 'logo_right_id', s.logo_right_id),
  'footer', jsonb_build_object('text', s.footer_text, 'product_note', 'both'),
  'issuer', jsonb_build_object('name', s.issuer_name, 'details', s.issuer_details))
FROM report_settings s;

-- Logos gehoeren jetzt zu den Vorlagen
UPDATE report_settings SET logo_left_id = NULL, logo_right_id = NULL;
