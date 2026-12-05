-- LUEG: Business Impact Analyse (BIA) je Geschaeftsprozess, workflow-gesteuert
-- Schritte: 1 Prozess beschreiben, 2 Ressourcen und Abhaengigkeiten, 3 Schadensanalyse ueber die Zeit,
-- 4 Wiederanlaufparameter (MTPD, RTO, RPO, MBCO -> BCM-Werte des Prozesses), 5 Notfallstrategie und -ablauf, 6 Pruefung und Freigabe.
SET search_path = isms, public;

ALTER TABLE measure DROP CONSTRAINT measure_source_check;
ALTER TABLE measure ADD CONSTRAINT measure_source_check
  CHECK (source IN ('risk','interview','audit','pentest','incident','management_review','bia','own'));

-- Einstellungen BCM je Mandant
CREATE TABLE bcm_setting (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id              uuid NOT NULL UNIQUE REFERENCES tenant(id),
  bia_tolerance_level    smallint NOT NULL DEFAULT 3,     -- ab dieser Auswirkungsstufe ist der Schaden nicht tragbar
  review_interval_months smallint NOT NULL DEFAULT 12,
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid
);

CREATE TABLE bia (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid NOT NULL REFERENCES tenant(id),
  ref_code         text NOT NULL,
  legal_entity_id  uuid NOT NULL REFERENCES legal_entity(id),
  asset_id         uuid NOT NULL REFERENCES asset(id),          -- Geschaeftsprozess (Schutzobjekt)
  title            text NOT NULL,
  version_no       integer NOT NULL DEFAULT 1,
  predecessor_id   uuid REFERENCES bia(id),
  status           text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','in_review','approved','superseded')),
  current_step     text NOT NULL DEFAULT 'prozess',
  owner_person_id  uuid REFERENCES person(id),                  -- Prozesseigner
  bcm_person_id    uuid REFERENCES person(id),                  -- Begleitung und Pruefung (Berater bzw. BCM)
  -- 1 Prozess
  purpose          text,
  objectives       text,
  outputs          text,
  customers        text,
  peak_times       text,
  -- 3 Schadensanalyse
  risk_model_id    uuid REFERENCES risk_model(id),              -- Kategorien und Stufen der Auswirkung
  tolerance_level  smallint,
  impact_note      text,
  -- 4 Wiederanlaufparameter
  mtpd_level_id    uuid REFERENCES bcm_level(id),
  mtpd_override_reason text,
  rto_level_id     uuid REFERENCES bcm_level(id),
  rpo_level_id     uuid REFERENCES bcm_level(id),
  mbco_level_id    uuid REFERENCES bcm_level(id),
  parameter_note   text,
  -- 5 Strategie
  strategy_note    text,
  -- 6 Pruefung und Freigabe
  review_note      text,
  submitted_at     timestamptz,
  reviewed_by      uuid REFERENCES app_user(id),
  reviewed_at      timestamptz,
  approved_by      uuid REFERENCES app_user(id),                -- erfasst durch (Login)
  approved_person_id uuid REFERENCES person(id),                -- genehmigt durch (Prozessverantwortliche/r)
  approved_at      timestamptz,
  next_review_at   date,
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid,
  archived_at timestamptz,
  UNIQUE (tenant_id, ref_code, version_no)
);
CREATE INDEX ON bia (asset_id);

-- 2 Ressourcen und Abhaengigkeiten
CREATE TABLE bia_resource (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES tenant(id),
  bia_id        uuid NOT NULL REFERENCES bia(id) ON DELETE CASCADE,
  kind          text NOT NULL CHECK (kind IN ('staff','application','system','infrastructure','information','supplier','upstream','downstream','other')),
  asset_id      uuid REFERENCES asset(id),
  name          text NOT NULL,
  description   text,
  normal_qty    numeric,              -- z.B. Personen im Normalbetrieb
  min_qty       numeric,              -- Mindestbesetzung / -bedarf im Notbetrieb
  key_person    boolean NOT NULL DEFAULT false,
  substitute    text,                 -- Stellvertretung bzw. Alternative
  needed_level_id uuid REFERENCES bcm_level(id),   -- benoetigt spaetestens nach
  sort_order    integer NOT NULL DEFAULT 0
);

-- 3 Schadensanalyse: Auswirkungsstufe je Kategorie und Zeitpunkt nach Ausfall
CREATE TABLE bia_impact (
  tenant_id          uuid NOT NULL REFERENCES tenant(id),
  bia_id             uuid NOT NULL REFERENCES bia(id) ON DELETE CASCADE,
  impact_category_id uuid NOT NULL REFERENCES impact_category(id),
  time_level_id      uuid NOT NULL REFERENCES bcm_level(id),
  level_value        smallint NOT NULL,
  rationale          text,
  PRIMARY KEY (bia_id, impact_category_id, time_level_id)
);

-- 5 Kontinuitaetsstrategien und Notfallablauf
CREATE TABLE bia_strategy (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES tenant(id),
  bia_id        uuid NOT NULL REFERENCES bia(id) ON DELETE CASCADE,
  kind          text NOT NULL CHECK (kind IN ('workaround','alternate_site','alternate_supplier','redundancy','restore','outsourcing','other')),
  description   text NOT NULL,
  prerequisites text,
  ready         boolean NOT NULL DEFAULT false,      -- vorbereitet und getestet
  measure_id    uuid REFERENCES measure(id) ON DELETE SET NULL,   -- Vorbereitung als Massnahme
  sort_order    integer NOT NULL DEFAULT 0
);

CREATE TABLE bia_procedure_step (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id             uuid NOT NULL REFERENCES tenant(id),
  bia_id                uuid NOT NULL REFERENCES bia(id) ON DELETE CASCADE,
  phase                 text NOT NULL CHECK (phase IN ('immediate','emergency','recovery','normalization')),
  description           text NOT NULL,
  responsible_person_id uuid REFERENCES person(id),
  timing                text,          -- z.B. «innert 1 Stunde»
  resources             text,
  sort_order            integer NOT NULL DEFAULT 0
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['bcm_setting','bia','bia_resource','bia_impact','bia_strategy','bia_procedure_step'] LOOP
    EXECUTE format('ALTER TABLE isms.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON isms.%I FOR ALL USING (tenant_id = isms.current_tenant()) WITH CHECK (tenant_id = isms.current_tenant())', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON isms.%I TO isms_app', t);
    EXECUTE format('CREATE TRIGGER %I AFTER INSERT OR UPDATE OR DELETE ON isms.%I FOR EACH ROW EXECUTE FUNCTION isms.tg_audit()', t || '_audit', t);
  END LOOP;
END $$;
CREATE TRIGGER bia_touch BEFORE UPDATE ON bia FOR EACH ROW EXECUTE FUNCTION isms.tg_touch();
CREATE TRIGGER bcm_setting_touch BEFORE UPDATE ON bcm_setting FOR EACH ROW EXECUTE FUNCTION isms.tg_touch();
