-- LUEG: Interviews fuer die Gap-Analyse (Datenmodell-Doc, Abschnitt «Interviews fuer die Gap-Analyse», Entscheide F-I1 bis F-I6)
SET search_path = isms, public;

-- ---------------------------------------------------------------------
-- Aufgabentraeger ohne Login (Person) und Zustaendigkeit in Massnahmen
-- ---------------------------------------------------------------------
ALTER TABLE person
  ADD COLUMN function        text,
  ADD COLUMN legal_entity_id uuid REFERENCES legal_entity(id),
  ADD COLUMN is_task_owner   boolean NOT NULL DEFAULT true;
CREATE UNIQUE INDEX person_user_uq ON person (user_id) WHERE user_id IS NOT NULL;

-- Jeder Benutzer ist auch als Person (Aufgabentraeger) gefuehrt
INSERT INTO person (tenant_id, name, email, user_id)
SELECT u.tenant_id, u.display_name, u.email, u.id FROM app_user u
WHERE u.archived_at IS NULL AND NOT EXISTS (SELECT 1 FROM person p WHERE p.user_id = u.id);

ALTER TABLE measure ADD COLUMN responsible_person_id uuid REFERENCES person(id);
UPDATE measure m SET responsible_person_id = p.id FROM person p WHERE p.user_id = m.responsible_id AND m.responsible_person_id IS NULL;

-- ---------------------------------------------------------------------
-- RACI je Control und Rolle (F-I1: Standard-RACI, D aus der Vorlage = R)
-- ---------------------------------------------------------------------
CREATE TABLE control_raci (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenant(id),
  control_id  uuid NOT NULL REFERENCES control(id) ON DELETE CASCADE,
  org_role_id uuid NOT NULL REFERENCES org_role(id) ON DELETE CASCADE,
  letter      char(1) NOT NULL CHECK (letter IN ('R','A','C','I')),
  UNIQUE (control_id, org_role_id, letter)
);
-- Vorbelegung aus den Rollen der Katalog-Anforderungen
INSERT INTO control_raci (tenant_id, control_id, org_role_id, letter)
SELECT DISTINCT c.tenant_id, c.id, o.id, d.raci_type
FROM control c
JOIN control_requirement cr ON cr.control_id = c.id
JOIN requirement_role_default d ON d.requirement_id = cr.requirement_id
JOIN org_role o ON o.tenant_id = c.tenant_id AND o.code = d.org_role_code
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------
-- Gefaehrdungskataloge (F-I4, F-I6): BSI G 0 als Standard, schreibgeschuetzt
-- ---------------------------------------------------------------------
CREATE TABLE hazard_catalog (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenant(id),
  code        text NOT NULL,
  name        text NOT NULL,
  publisher   text,
  version     text,
  is_default  boolean NOT NULL DEFAULT false,
  read_only   boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid,
  UNIQUE (tenant_id, code)
);
ALTER TABLE hazard ADD COLUMN hazard_catalog_id uuid REFERENCES hazard_catalog(id);

-- Mapping Anforderung oder Control <-> Gefaehrdung
CREATE TABLE control_hazard (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL REFERENCES tenant(id),
  requirement_id uuid REFERENCES requirement(id) ON DELETE CASCADE,
  control_id     uuid REFERENCES control(id) ON DELETE CASCADE,
  hazard_id      uuid NOT NULL REFERENCES hazard(id) ON DELETE CASCADE,
  origin         text NOT NULL DEFAULT 'manual' CHECK (origin IN ('best_practice','ai','manual')),
  weight         smallint NOT NULL DEFAULT 1 CHECK (weight BETWEEN 1 AND 3),
  confirmed_by   uuid REFERENCES app_user(id),
  confirmed_at   timestamptz,
  CHECK ((requirement_id IS NULL) <> (control_id IS NULL))
);
CREATE UNIQUE INDEX control_hazard_req_uq ON control_hazard (requirement_id, hazard_id) WHERE requirement_id IS NOT NULL;
CREATE UNIQUE INDEX control_hazard_ctl_uq ON control_hazard (control_id, hazard_id) WHERE control_id IS NOT NULL;

-- ---------------------------------------------------------------------
-- Checklisten und Filterregeln
-- ---------------------------------------------------------------------
CREATE TABLE checklist (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenant(id),
  legal_entity_id uuid REFERENCES legal_entity(id),
  name            text NOT NULL,
  description     text,
  build_mode      text NOT NULL DEFAULT 'manual' CHECK (build_mode IN ('manual','rule','mixed')),
  is_template     boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid,
  archived_at timestamptz
);

CREATE TABLE checklist_rule (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenant(id),
  checklist_id    uuid NOT NULL REFERENCES checklist(id) ON DELETE CASCADE,
  name            text,
  filter          jsonb NOT NULL DEFAULT '{}',
  last_applied_at timestamptz,
  hit_count       integer,
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid
);

CREATE TABLE checklist_item (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid NOT NULL REFERENCES tenant(id),
  checklist_id     uuid NOT NULL REFERENCES checklist(id) ON DELETE CASCADE,
  source_type      text NOT NULL CHECK (source_type IN ('requirement','control','measure','custom')),
  requirement_id   uuid REFERENCES requirement(id),
  control_id       uuid REFERENCES control(id),
  measure_id       uuid REFERENCES measure(id),
  title            text NOT NULL,
  question         text,
  guidance         text,
  group_label      text,
  sort_order       integer NOT NULL DEFAULT 0,
  added_by_rule_id uuid REFERENCES checklist_rule(id) ON DELETE SET NULL
);
CREATE INDEX checklist_item_list_idx ON checklist_item (checklist_id, sort_order);

-- ---------------------------------------------------------------------
-- Interviews und Antworten
-- ---------------------------------------------------------------------
CREATE TABLE interview (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id              uuid NOT NULL REFERENCES tenant(id),
  ref_code               text,
  title                  text NOT NULL,
  checklist_id           uuid NOT NULL REFERENCES checklist(id),   -- eigene Kopie der Vorlage (feste Liste)
  template_checklist_id  uuid REFERENCES checklist(id) ON DELETE SET NULL,
  legal_entity_id        uuid NOT NULL REFERENCES legal_entity(id),
  asset_id               uuid REFERENCES asset(id),
  org_unit_id            uuid REFERENCES org_unit(id),
  interview_date         date,
  interviewer_id         uuid REFERENCES app_user(id),
  participant_person_ids uuid[] NOT NULL DEFAULT '{}',
  hazard_catalog_ids     uuid[] NOT NULL DEFAULT '{}',
  current_item_id        uuid REFERENCES checklist_item(id) ON DELETE SET NULL,
  status                 text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','in_progress','in_review','completed')),
  reviewed_at            date,
  notes                  text,
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid,
  archived_at timestamptz,
  UNIQUE (tenant_id, ref_code)
);

CREATE TABLE interview_answer (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         uuid NOT NULL REFERENCES tenant(id),
  interview_id      uuid NOT NULL REFERENCES interview(id) ON DELETE CASCADE,
  checklist_item_id uuid NOT NULL REFERENCES checklist_item(id) ON DELETE CASCADE,
  control_id        uuid REFERENCES control(id),                -- aufgeloestes Control (Katalogpunkte werden bei Bedarf angelegt)
  finding_text      text,
  improvement_text  text,
  fulfillment_pct   smallint CHECK (fulfillment_pct BETWEEN 0 AND 100 AND fulfillment_pct % 10 = 0),
  status            text NOT NULL DEFAULT 'open' CHECK (status IN ('open','done','skipped')),
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid,
  UNIQUE (interview_id, checklist_item_id)
);

CREATE TABLE interview_answer_measure (
  answer_id  uuid NOT NULL REFERENCES interview_answer(id) ON DELETE CASCADE,
  measure_id uuid NOT NULL REFERENCES measure(id) ON DELETE CASCADE,
  tenant_id  uuid NOT NULL REFERENCES tenant(id),
  sort_order smallint NOT NULL DEFAULT 0,
  PRIMARY KEY (answer_id, measure_id)
);

CREATE TABLE interview_answer_risk (
  answer_id uuid NOT NULL REFERENCES interview_answer(id) ON DELETE CASCADE,
  risk_id   uuid NOT NULL REFERENCES risk(id) ON DELETE CASCADE,
  tenant_id uuid NOT NULL REFERENCES tenant(id),
  PRIMARY KEY (answer_id, risk_id)
);

CREATE TABLE interview_answer_hazard (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id),
  answer_id uuid NOT NULL REFERENCES interview_answer(id) ON DELETE CASCADE,
  hazard_id uuid REFERENCES hazard(id),
  free_text text,                                   -- frei erfasst, bleibt ausserhalb der Kataloge (F-I4)
  origin    text NOT NULL DEFAULT 'manual' CHECK (origin IN ('suggested','manual')),
  CHECK ((hazard_id IS NULL) <> (free_text IS NULL))
);

-- Erfuellungsgrad je Control und Gesellschaft (F-I2)
CREATE TABLE control_entity_status (
  control_id          uuid NOT NULL REFERENCES control(id) ON DELETE CASCADE,
  legal_entity_id     uuid NOT NULL REFERENCES legal_entity(id),
  tenant_id           uuid NOT NULL REFERENCES tenant(id),
  fulfillment_pct     smallint CHECK (fulfillment_pct BETWEEN 0 AND 100),
  source_interview_id uuid REFERENCES interview(id) ON DELETE SET NULL,
  assessed_at         timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (control_id, legal_entity_id)
);

-- Umsetzung am Schutzobjekt kann aus einem Interview stammen
ALTER TABLE control_implementation DROP CONSTRAINT control_implementation_origin_check;
ALTER TABLE control_implementation ADD CONSTRAINT control_implementation_origin_check CHECK (origin IN ('manual','rule','inherited','ai','interview'));

-- ---------------------------------------------------------------------
-- RLS, Rechte, Trigger fuer die neuen Tabellen
-- ---------------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['control_raci','hazard_catalog','control_hazard','checklist','checklist_rule','checklist_item','interview',
                           'interview_answer','interview_answer_measure','interview_answer_risk','interview_answer_hazard','control_entity_status']
  LOOP
    EXECUTE format('ALTER TABLE isms.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON isms.%I FOR ALL USING (tenant_id = isms.current_tenant()) WITH CHECK (tenant_id = isms.current_tenant())', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON isms.%I TO isms_app', t);
    EXECUTE format('CREATE TRIGGER %I AFTER INSERT OR UPDATE OR DELETE ON isms.%I FOR EACH ROW EXECUTE FUNCTION isms.tg_audit()', t || '_audit', t);
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'isms' AND table_name = t AND column_name = 'updated_by') THEN
      EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON isms.%I FOR EACH ROW EXECUTE FUNCTION isms.tg_touch()', t || '_touch', t);
    END IF;
  END LOOP;
END $$;
