-- LUEG: eigene Attribut-Dimensionen fuer Controls (fuer alle Mandanten gleich) und Werte je Control
-- Katalog-Attribute (z.B. ISO 27002) bleiben in requirement_attribute und sind schreibgeschuetzt.
SET search_path = isms, public;

-- Plattformweit: keine tenant_id, kein RLS; die App darf nur lesen, Aenderungen laufen ueber Plattformrechte
CREATE TABLE attribute_dimension (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code        text NOT NULL UNIQUE,
  name        text NOT NULL,
  description text,
  options     text[] NOT NULL DEFAULT '{}',   -- erlaubte Werte; leer = freier Text
  multi       boolean NOT NULL DEFAULT true,  -- mehrere Werte je Control
  sort_order  integer NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  archived_at timestamptz
);
GRANT SELECT ON attribute_dimension TO isms_app;

INSERT INTO attribute_dimension (code, name, description, options, multi, sort_order) VALUES
  ('effort',   'Aufwand',     'Aufwand für Einführung und Betrieb', ARRAY['tief','mittel','hoch'], false, 1),
  ('cost',     'Kosten',      'Kosten für Einführung und Betrieb', ARRAY['tief','mittel','hoch'], false, 2),
  ('interval', 'Prüfintervall', 'Wie oft die Wirksamkeit geprüft wird', ARRAY['monatlich','quartalsweise','halbjährlich','jährlich','anlassbezogen'], false, 3),
  ('layer',    'Wirkungsebene', 'Wo das Control wirkt', ARRAY['Mensch','Prozess','Technik','Lieferant','Gebäude'], true, 4);

-- Werte je Control (mandantenbezogen)
CREATE TABLE control_attribute (
  tenant_id    uuid NOT NULL REFERENCES tenant(id),
  control_id   uuid NOT NULL REFERENCES control(id) ON DELETE CASCADE,
  dimension_id uuid NOT NULL REFERENCES attribute_dimension(id) ON DELETE CASCADE,
  value        text NOT NULL,
  PRIMARY KEY (control_id, dimension_id, value)
);
CREATE INDEX control_attribute_dim_idx ON control_attribute (dimension_id, value);
ALTER TABLE control_attribute ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON control_attribute FOR ALL USING (tenant_id = isms.current_tenant()) WITH CHECK (tenant_id = isms.current_tenant());
GRANT SELECT, INSERT, UPDATE, DELETE ON control_attribute TO isms_app;
CREATE TRIGGER control_attribute_audit AFTER INSERT OR UPDATE OR DELETE ON control_attribute FOR EACH ROW EXECUTE FUNCTION isms.tg_audit();
