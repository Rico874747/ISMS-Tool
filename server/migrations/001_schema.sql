-- ISMS-Tool: Grundschema (Prototyp)
-- Mandantentrennung: jede fachliche Tabelle hat tenant_id und eine Row-Level-Security-Policy.
-- Die Anwendung arbeitet pro Anfrage mit der Rolle isms_app und setzt app.tenant_id.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'isms_app') THEN
    CREATE ROLE isms_app NOLOGIN;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- Plattform (global, ohne RLS)
-- ---------------------------------------------------------------------------
CREATE TABLE tenant (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE app_user (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  display_name text NOT NULL,
  password_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE user_tenant (
  user_id uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'editor' CHECK (role IN ('admin','ciso','editor','reader')),
  PRIMARY KEY (user_id, tenant_id)
);

-- ---------------------------------------------------------------------------
-- Querschnitt
-- ---------------------------------------------------------------------------
CREATE TABLE audit_log (
  id bigserial PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  object_type text NOT NULL,
  object_id uuid,
  action text NOT NULL,
  changes jsonb,
  user_id uuid,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_log_obj ON audit_log(tenant_id, object_type, object_id);

CREATE TABLE ref_counter (
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  prefix text NOT NULL,
  last integer NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, prefix)
);

-- ---------------------------------------------------------------------------
-- Organisation
-- ---------------------------------------------------------------------------
CREATE TABLE legal_entity (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL,
  short_name text,
  parent_id uuid REFERENCES legal_entity(id),
  country text DEFAULT 'CH',
  industry text,
  group_importance smallint DEFAULT 2 CHECK (group_importance BETWEEN 1 AND 3),
  is_group_holding boolean NOT NULL DEFAULT false,
  notes text,
  archived_at timestamptz
);

CREATE TABLE org_role (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text,
  sort_order integer DEFAULT 0
);

CREATE TABLE person (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL,
  email text,
  job_title text,
  legal_entity_id uuid REFERENCES legal_entity(id),
  user_id uuid REFERENCES app_user(id),
  archived_at timestamptz
);

CREATE TABLE person_role (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  person_id uuid NOT NULL REFERENCES person(id) ON DELETE CASCADE,
  org_role_id uuid NOT NULL REFERENCES org_role(id) ON DELETE CASCADE,
  legal_entity_id uuid REFERENCES legal_entity(id),
  deputy_id uuid REFERENCES person(id)
);

CREATE TABLE company_profile (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL UNIQUE REFERENCES tenant(id) ON DELETE CASCADE,
  industry text,
  size text,
  locations text,
  regulatory_context text,
  critical_processes text,
  technology_landscape text,
  risk_appetite_statement text
);

-- ---------------------------------------------------------------------------
-- Stammdaten: Skalen, Risikomodell, Klassifizierung
-- ---------------------------------------------------------------------------
CREATE TABLE scale (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  code text NOT NULL,
  name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('likelihood','impact','classification','fulfillment')),
  UNIQUE (tenant_id, code)
);

CREATE TABLE scale_level (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  scale_id uuid NOT NULL REFERENCES scale(id) ON DELETE CASCADE,
  value integer NOT NULL,
  label text NOT NULL,
  description text,
  color text,
  UNIQUE (scale_id, value)
);

CREATE TABLE risk_model (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL,
  version text NOT NULL DEFAULT '1.0',
  likelihood_scale_id uuid NOT NULL REFERENCES scale(id),
  impact_scale_id uuid NOT NULL REFERENCES scale(id),
  -- Risikostufen nach Score (W x A): [{min_score, label, color}]
  level_thresholds jsonb NOT NULL DEFAULT '[]',
  appetite_score integer,
  impact_aggregation text NOT NULL DEFAULT 'max',
  active boolean NOT NULL DEFAULT true
);

CREATE TABLE impact_category (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text,
  sort_order integer DEFAULT 0
);

CREATE TABLE classification_dimension (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  code text NOT NULL,
  name text NOT NULL,
  scale_id uuid NOT NULL REFERENCES scale(id),
  inherits boolean NOT NULL DEFAULT true,
  sort_order integer DEFAULT 0
);

-- ---------------------------------------------------------------------------
-- Schutzobjekte (Assets)
-- ---------------------------------------------------------------------------
CREATE TABLE asset_group (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  code text NOT NULL,
  name text NOT NULL,
  ref_prefix text NOT NULL DEFAULT 'SO',
  field_schema jsonb NOT NULL DEFAULT '[]',
  sort_order integer DEFAULT 0,
  UNIQUE (tenant_id, code)
);

CREATE TABLE asset_class (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  group_id uuid NOT NULL REFERENCES asset_group(id),
  parent_id uuid REFERENCES asset_class(id),
  name text NOT NULL,
  description text,
  -- Zusatzfelder: [{key, label, type: text|number|date|select|bool, options: []}]
  field_schema jsonb NOT NULL DEFAULT '[]'
);

CREATE TABLE asset_relation_type (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL,
  inverse_name text,
  inherits_protection boolean NOT NULL DEFAULT true
);

CREATE TABLE asset (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  legal_entity_id uuid REFERENCES legal_entity(id),
  ref_code text,
  name text NOT NULL,
  description text,
  group_id uuid NOT NULL REFERENCES asset_group(id),
  class_id uuid REFERENCES asset_class(id),
  owner_id uuid REFERENCES person(id),
  lifecycle_status text DEFAULT 'in Betrieb',
  custom_fields jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  archived_at timestamptz
);

CREATE TABLE asset_classification (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  asset_id uuid NOT NULL REFERENCES asset(id) ON DELETE CASCADE,
  dimension_id uuid NOT NULL REFERENCES classification_dimension(id) ON DELETE CASCADE,
  level_value integer NOT NULL,
  rationale text,
  UNIQUE (asset_id, dimension_id)
);

CREATE TABLE asset_relation (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  source_asset_id uuid NOT NULL REFERENCES asset(id) ON DELETE CASCADE,
  target_asset_id uuid NOT NULL REFERENCES asset(id) ON DELETE CASCADE,
  relation_type_id uuid NOT NULL REFERENCES asset_relation_type(id),
  notes text,
  UNIQUE (source_asset_id, target_asset_id, relation_type_id),
  CHECK (source_asset_id <> target_asset_id)
);

-- ---------------------------------------------------------------------------
-- Kataloge: Gefaehrdungen, Szenarien, Frameworks
-- ---------------------------------------------------------------------------
CREATE TABLE hazard (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  code text,
  name text NOT NULL,
  category text,
  description text,
  source text
);

CREATE TABLE scenario_template (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  code text,
  name text NOT NULL,
  description text
);

CREATE TABLE framework (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL,
  version text,
  publisher text,
  description text,
  imported_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE requirement (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  framework_id uuid NOT NULL REFERENCES framework(id) ON DELETE CASCADE,
  parent_id uuid REFERENCES requirement(id) ON DELETE CASCADE,
  code text NOT NULL,
  title text NOT NULL,
  text text,
  purpose text,
  guidance text,
  category text,
  attributes jsonb NOT NULL DEFAULT '{}',
  sort_order integer DEFAULT 0,
  is_control boolean NOT NULL DEFAULT true,
  UNIQUE (framework_id, code)
);

CREATE TABLE soa_entry (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  legal_entity_id uuid REFERENCES legal_entity(id),
  requirement_id uuid NOT NULL REFERENCES requirement(id) ON DELETE CASCADE,
  applicable boolean NOT NULL DEFAULT true,
  justification text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE NULLS NOT DISTINCT (requirement_id, legal_entity_id)
);

-- ---------------------------------------------------------------------------
-- Controls
-- ---------------------------------------------------------------------------
CREATE TABLE control (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  ref_code text,
  name text NOT NULL,
  description text,
  control_type text,           -- praeventiv, detektiv, korrektiv
  nature text,                 -- organisatorisch, technisch, physisch, personell
  owner_id uuid REFERENCES person(id),
  implementation_status text DEFAULT 'geplant',
  acceptance_criteria text,
  test_frequency text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  archived_at timestamptz
);

CREATE TABLE control_requirement (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  control_id uuid NOT NULL REFERENCES control(id) ON DELETE CASCADE,
  requirement_id uuid NOT NULL REFERENCES requirement(id) ON DELETE CASCADE,
  coverage text NOT NULL DEFAULT 'voll',
  UNIQUE (control_id, requirement_id)
);

CREATE TABLE control_implementation (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  control_id uuid NOT NULL REFERENCES control(id) ON DELETE CASCADE,
  asset_id uuid NOT NULL REFERENCES asset(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'geplant',
  fulfillment_pct integer NOT NULL DEFAULT 0 CHECK (fulfillment_pct BETWEEN 0 AND 100),
  responsible_id uuid REFERENCES person(id),
  notes text,
  last_assessed_at date,
  UNIQUE (control_id, asset_id)
);

-- ---------------------------------------------------------------------------
-- Risiken (szenariobasiert)
-- ---------------------------------------------------------------------------
CREATE TABLE risk (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  legal_entity_id uuid REFERENCES legal_entity(id),
  ref_code text,
  title text NOT NULL,
  scenario_template_id uuid REFERENCES scenario_template(id),
  description text,
  risk_owner_id uuid REFERENCES person(id),
  status text NOT NULL DEFAULT 'Entwurf',
  treatment_option text,
  next_review_at date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  archived_at timestamptz
);

CREATE TABLE risk_asset (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  risk_id uuid NOT NULL REFERENCES risk(id) ON DELETE CASCADE,
  asset_id uuid NOT NULL REFERENCES asset(id) ON DELETE CASCADE,
  rationale text,
  UNIQUE (risk_id, asset_id)
);

CREATE TABLE risk_hazard (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  risk_id uuid NOT NULL REFERENCES risk(id) ON DELETE CASCADE,
  hazard_id uuid NOT NULL REFERENCES hazard(id) ON DELETE CASCADE,
  relevance text DEFAULT 'mittel',
  rationale text,
  origin text NOT NULL DEFAULT 'manuell',
  UNIQUE (risk_id, hazard_id)
);

CREATE TABLE risk_impact (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  risk_id uuid NOT NULL REFERENCES risk(id) ON DELETE CASCADE,
  impact_category_id uuid NOT NULL REFERENCES impact_category(id) ON DELETE CASCADE,
  level_value integer NOT NULL,
  description text,
  origin text NOT NULL DEFAULT 'manuell',
  UNIQUE (risk_id, impact_category_id)
);

CREATE TABLE risk_control (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  risk_id uuid NOT NULL REFERENCES risk(id) ON DELETE CASCADE,
  control_id uuid NOT NULL REFERENCES control(id) ON DELETE CASCADE,
  effect text NOT NULL DEFAULT 'likelihood' CHECK (effect IN ('likelihood','impact')),
  reduction smallint NOT NULL DEFAULT 1 CHECK (reduction BETWEEN 0 AND 3),
  rationale text,
  origin text NOT NULL DEFAULT 'manuell',
  UNIQUE (risk_id, control_id)
);

CREATE TABLE risk_assessment (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  risk_id uuid NOT NULL REFERENCES risk(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('gross','net','target')),
  likelihood integer NOT NULL,
  impact integer NOT NULL,
  score integer NOT NULL,
  level_label text,
  level_color text,
  proposed_likelihood integer,
  proposed_impact integer,
  rationale text,
  assessed_by text,
  assessed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX risk_assessment_risk ON risk_assessment(risk_id, kind, assessed_at DESC);

CREATE TABLE risk_acceptance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  risk_id uuid NOT NULL REFERENCES risk(id) ON DELETE CASCADE,
  assessment_id uuid REFERENCES risk_assessment(id),
  accepted_by_id uuid REFERENCES person(id),
  accepted_at date NOT NULL DEFAULT current_date,
  valid_until date,
  justification text,
  conditions text
);

-- ---------------------------------------------------------------------------
-- Massnahmen
-- ---------------------------------------------------------------------------
CREATE TABLE measure (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  legal_entity_id uuid REFERENCES legal_entity(id),
  ref_code text,
  title text NOT NULL,
  description text,
  measure_type text DEFAULT 'Verbesserung',
  responsible_id uuid REFERENCES person(id),
  due_date date,
  priority text DEFAULT 'mittel',
  status text NOT NULL DEFAULT 'offen',
  progress_pct integer NOT NULL DEFAULT 0 CHECK (progress_pct BETWEEN 0 AND 100),
  risk_id uuid REFERENCES risk(id) ON DELETE SET NULL,
  control_id uuid REFERENCES control(id) ON DELETE SET NULL,
  asset_id uuid REFERENCES asset(id) ON DELETE SET NULL,
  completed_at date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  archived_at timestamptz
);

-- ---------------------------------------------------------------------------
-- KI
-- ---------------------------------------------------------------------------
CREATE TABLE ai_request_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  use_case text NOT NULL,
  provider text,
  model text,
  input_tokens integer,
  output_tokens integer,
  latency_ms integer,
  status text NOT NULL,
  error text,
  user_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE ai_suggestion (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  risk_id uuid REFERENCES risk(id) ON DELETE CASCADE,
  kind text NOT NULL,           -- description, control, hazard, impact
  content jsonb NOT NULL,
  status text NOT NULL DEFAULT 'vorgeschlagen', -- vorgeschlagen, uebernommen, verworfen
  request_log_id uuid REFERENCES ai_request_log(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  decided_by uuid
);

-- ---------------------------------------------------------------------------
-- Vererbung des Schutzbedarfs (Maximumprinzip entlang der Beziehungen)
-- Fluss: source -> target, wenn der Beziehungstyp inherits_protection = true
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION effective_classification()
RETURNS TABLE (asset_id uuid, dimension_id uuid, own_value integer, effective_value integer, source_asset_id uuid)
LANGUAGE sql STABLE AS $$
  WITH RECURSIVE flow(asset_id, dimension_id, value, origin, depth, path) AS (
    SELECT ac.asset_id, ac.dimension_id, ac.level_value, ac.asset_id, 0, ARRAY[ac.asset_id]
      FROM asset_classification ac
      JOIN asset a ON a.id = ac.asset_id AND a.archived_at IS NULL
    UNION ALL
    SELECT r.target_asset_id, f.dimension_id, f.value, f.origin, f.depth + 1, f.path || r.target_asset_id
      FROM flow f
      JOIN asset_relation r ON r.source_asset_id = f.asset_id
      JOIN asset_relation_type t ON t.id = r.relation_type_id AND t.inherits_protection
      JOIN classification_dimension d ON d.id = f.dimension_id AND d.inherits
      JOIN asset a ON a.id = r.target_asset_id AND a.archived_at IS NULL
     WHERE NOT r.target_asset_id = ANY(f.path) AND f.depth < 20
  ),
  ranked AS (
    SELECT f.*, row_number() OVER (PARTITION BY f.asset_id, f.dimension_id ORDER BY f.value DESC, f.depth ASC) rn
      FROM flow f
  )
  SELECT r.asset_id, r.dimension_id,
         (SELECT level_value FROM asset_classification x WHERE x.asset_id = r.asset_id AND x.dimension_id = r.dimension_id),
         r.value,
         CASE WHEN r.origin = r.asset_id THEN NULL ELSE r.origin END
    FROM ranked r WHERE r.rn = 1;
$$;

-- ---------------------------------------------------------------------------
-- Row-Level-Security fuer alle Tabellen mit tenant_id
-- ---------------------------------------------------------------------------
DO $$
DECLARE t record;
BEGIN
  FOR t IN
    SELECT c.table_name FROM information_schema.columns c
      JOIN information_schema.tables tb ON tb.table_name = c.table_name AND tb.table_schema = c.table_schema
     WHERE c.table_schema = 'public' AND c.column_name = 'tenant_id' AND tb.table_type = 'BASE TABLE'
       AND c.table_name <> 'user_tenant'
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t.table_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t.table_name);
    EXECUTE format($p$CREATE POLICY tenant_isolation ON %I
                     USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
                     WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid)$p$, t.table_name);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO isms_app', t.table_name);
  END LOOP;
END $$;

GRANT SELECT ON tenant TO isms_app;
GRANT SELECT (id, display_name, email) ON app_user TO isms_app;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO isms_app;
GRANT EXECUTE ON FUNCTION effective_classification() TO isms_app;
