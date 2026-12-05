-- LUEG: Assessments je Bereich (z.B. IT und OT) und konsolidierte Bewertung
SET search_path = isms, public;

ALTER TABLE interview ADD COLUMN area text;                                  -- Bereich, z.B. «IT», «OT», «Netzleitstelle»
ALTER TABLE interview ADD COLUMN area_asset_ids uuid[] NOT NULL DEFAULT '{}'; -- optional: Schutzobjekte (z.B. Zonen nach IEC 62443) des Bereichs

CREATE TABLE maturity_consolidation (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenant(id),
  ref_code        text,
  title           text NOT NULL,
  legal_entity_id uuid NOT NULL REFERENCES legal_entity(id),
  notes           text,
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid,
  archived_at timestamptz,
  UNIQUE (tenant_id, ref_code)
);
CREATE TABLE maturity_consolidation_member (
  consolidation_id uuid NOT NULL REFERENCES maturity_consolidation(id) ON DELETE CASCADE,
  interview_id     uuid NOT NULL REFERENCES interview(id) ON DELETE CASCADE,
  tenant_id        uuid NOT NULL REFERENCES tenant(id),
  weight           numeric(5,2) NOT NULL DEFAULT 1 CHECK (weight > 0),
  sort_order       smallint NOT NULL DEFAULT 0,
  PRIMARY KEY (consolidation_id, interview_id)
);

ALTER TABLE maturity_consolidation ENABLE ROW LEVEL SECURITY;
ALTER TABLE maturity_consolidation_member ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON maturity_consolidation FOR ALL USING (tenant_id = isms.current_tenant()) WITH CHECK (tenant_id = isms.current_tenant());
CREATE POLICY tenant_isolation ON maturity_consolidation_member FOR ALL USING (tenant_id = isms.current_tenant()) WITH CHECK (tenant_id = isms.current_tenant());
GRANT SELECT, INSERT, UPDATE, DELETE ON maturity_consolidation, maturity_consolidation_member TO isms_app;
CREATE TRIGGER maturity_consolidation_audit AFTER INSERT OR UPDATE OR DELETE ON maturity_consolidation FOR EACH ROW EXECUTE FUNCTION isms.tg_audit();
CREATE TRIGGER maturity_consolidation_touch BEFORE UPDATE ON maturity_consolidation FOR EACH ROW EXECUTE FUNCTION isms.tg_touch();
