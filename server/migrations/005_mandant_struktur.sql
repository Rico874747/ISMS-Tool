-- Neuer Mandant: Konzerngruppe oder Einzelfirma (Doc-Abschnitt «Neuer Mandant: Konzerngruppe oder Einzelfirma», Entscheide F-M1 bis F-M4)
SET search_path = isms, public;

-- Struktur und Verhaeltnis getrennt (F-M1). Das Verhaeltnis ist tenant.type; relation ist die sprechende Lesart davon.
ALTER TABLE tenant
  ADD COLUMN structure text NOT NULL DEFAULT 'group' CHECK (structure IN ('group','single')),
  ADD COLUMN industry  text,
  ADD COLUMN relation  text GENERATED ALWAYS AS (CASE type WHEN 'consulting' THEN 'consulting' WHEN 'customer' THEN 'own' ELSE type END) STORED;

-- Mandatsangaben eines Beratungsmandats (0..1 je Mandant). Der Beraterzugang endet nicht automatisch (F-M4).
CREATE TABLE engagement (
  id                        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id                 uuid NOT NULL UNIQUE REFERENCES tenant(id),
  partner_identity_id       uuid REFERENCES identity(id),      -- Beraterin/Berater, die/der das Mandat fuehrt
  title                     text NOT NULL,                     -- Auftrag, z.B. «Gap-Analyse ISO 27001»
  start_date                date,
  end_date                  date,
  client_contact_person_id  uuid REFERENCES person(id),
  status                    text NOT NULL DEFAULT 'running' CHECK (status IN ('running','completed')),
  notes                     text,
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid,
  CHECK (end_date IS NULL OR start_date IS NULL OR end_date >= start_date)
);
ALTER TABLE engagement ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON engagement FOR ALL USING (tenant_id = isms.current_tenant()) WITH CHECK (tenant_id = isms.current_tenant());
GRANT SELECT, INSERT, UPDATE, DELETE ON engagement TO isms_app;
CREATE TRIGGER engagement_audit AFTER INSERT OR UPDATE OR DELETE ON engagement FOR EACH ROW EXECUTE FUNCTION isms.tg_audit();
CREATE TRIGGER engagement_touch BEFORE UPDATE ON engagement FOR EACH ROW EXECUTE FUNCTION isms.tg_touch();

-- Einzelfirma: genau eine Gesellschaft, ohne uebergeordnete Gesellschaft und ohne Gruppenfelder
CREATE FUNCTION isms.tg_single_entity() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = isms, public AS $$
BEGIN
  IF (SELECT structure FROM isms.tenant WHERE id = NEW.tenant_id) <> 'single' THEN RETURN NEW; END IF;
  IF NEW.parent_id IS NOT NULL OR NEW.ownership_pct IS NOT NULL OR NEW.group_importance IS NOT NULL OR NEW.is_group_holding THEN
    RAISE EXCEPTION 'Einzelfirma: keine Gruppenfelder (übergeordnete Gesellschaft, Beteiligung, Bedeutung, Holding)' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.archived_at IS NULL AND EXISTS (SELECT 1 FROM isms.legal_entity e WHERE e.tenant_id = NEW.tenant_id AND e.id <> NEW.id AND e.archived_at IS NULL) THEN
    RAISE EXCEPTION 'Eine Einzelfirma hat genau eine Gesellschaft. Für einen weiteren Kunden bitte einen neuen Mandanten anlegen.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER legal_entity_single BEFORE INSERT OR UPDATE ON legal_entity FOR EACH ROW EXECUTE FUNCTION isms.tg_single_entity();
