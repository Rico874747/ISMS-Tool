-- LUEG: Filter fuer Massnahmen (Status «verschoben», Quelle, eigene Attribute auch fuer Massnahmen)
SET search_path = isms, public;

ALTER TABLE measure DROP CONSTRAINT measure_status_check;
ALTER TABLE measure ADD CONSTRAINT measure_status_check CHECK (status IN ('proposed','open','in_progress','postponed','done','cancelled'));

-- Woher kommt die Massnahme?
ALTER TABLE measure ADD COLUMN source text NOT NULL DEFAULT 'own'
  CHECK (source IN ('risk','interview','audit','pentest','incident','management_review','own'));
UPDATE measure SET source = 'interview' WHERE custom_fields->>'source' = 'interview';
UPDATE measure m SET source = 'risk' WHERE source = 'own' AND EXISTS (SELECT 1 FROM risk_measure rm WHERE rm.measure_id = m.id);

-- Eigene Attribute gelten fuer Controls, Massnahmen oder beides
ALTER TABLE attribute_dimension ADD COLUMN applies_to text[] NOT NULL DEFAULT '{control}';
UPDATE attribute_dimension SET applies_to = '{control,measure}' WHERE code IN ('effort','cost');

CREATE TABLE measure_attribute (
  tenant_id    uuid NOT NULL REFERENCES tenant(id),
  measure_id   uuid NOT NULL REFERENCES measure(id) ON DELETE CASCADE,
  dimension_id uuid NOT NULL REFERENCES attribute_dimension(id) ON DELETE CASCADE,
  value        text NOT NULL,
  PRIMARY KEY (measure_id, dimension_id, value)
);
CREATE INDEX measure_attribute_dim_idx ON measure_attribute (dimension_id, value);
ALTER TABLE measure_attribute ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON measure_attribute FOR ALL USING (tenant_id = isms.current_tenant()) WITH CHECK (tenant_id = isms.current_tenant());
GRANT SELECT, INSERT, UPDATE, DELETE ON measure_attribute TO isms_app;
CREATE TRIGGER measure_attribute_audit AFTER INSERT OR UPDATE OR DELETE ON measure_attribute FOR EACH ROW EXECUTE FUNCTION isms.tg_audit();
