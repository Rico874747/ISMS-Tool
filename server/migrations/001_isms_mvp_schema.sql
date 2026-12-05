-- =====================================================================
-- ISMS-Tool · PostgreSQL-Schema MVP
-- Basis: Datenmodell Version 1.0 (freigegeben 5.12.2026), Release-Planung MVP
-- Zielsystem: PostgreSQL 16
--
-- Konventionen
--   * Alle fachlichen Tabellen: id (uuid), tenant_id, Zeitstempel, archived_at
--   * Mandantentrennung über Row-Level-Security (app.tenant_id)
--   * Globale Kataloge: tenant_id IS NULL (für alle Mandanten lesbar)
--   * Statuswerte als text mit CHECK, damit sie pro Release erweiterbar sind
--   * Zusatzfelder als JSONB (custom_fields), geprüft gegen asset_field_definition
--   * Audit-Trail per Trigger, unbeschränkte Aufbewahrung
--   * Sitzungsvariablen der Applikation: app.tenant_id, app.user_id
-- =====================================================================

BEGIN;

CREATE SCHEMA IF NOT EXISTS isms;
SET search_path = isms, public;

-- ---------------------------------------------------------------------
-- Hilfsfunktionen
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION isms.current_tenant() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('app.tenant_id', true), '')::uuid
$$;

CREATE OR REPLACE FUNCTION isms.current_app_user() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('app.user_id', true), '')::uuid
$$;

CREATE OR REPLACE FUNCTION isms.tg_touch() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  NEW.updated_by := coalesce(isms.current_app_user(), NEW.updated_by);
  RETURN NEW;
END $$;

-- =====================================================================
-- 1  PLATTFORM
-- =====================================================================
CREATE TABLE tenant (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name             text NOT NULL,
  slug             text NOT NULL UNIQUE,
  status           text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','closed')),
  default_language text NOT NULL DEFAULT 'de',
  settings         jsonb NOT NULL DEFAULT '{}',
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE legal_entity (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          uuid NOT NULL REFERENCES tenant(id),
  parent_id          uuid REFERENCES legal_entity(id),
  name               text NOT NULL,
  ownership_pct      numeric(5,2),
  country            text,
  is_group_holding   boolean NOT NULL DEFAULT false,
  consolidation      text NOT NULL DEFAULT 'full' CHECK (consolidation IN ('full','proportional','info_only')),
  group_importance   smallint CHECK (group_importance BETWEEN 1 AND 3),
  employee_class     smallint CHECK (employee_class BETWEEN 1 AND 3),
  regulatory_context text[] NOT NULL DEFAULT '{}',
  custom_fields      jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid,
  archived_at timestamptz
);

CREATE TABLE app_user (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES tenant(id),
  external_id   text,                         -- Entra ID Object-ID
  email         text NOT NULL,
  display_name  text NOT NULL,
  language      text NOT NULL DEFAULT 'de',
  active        boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid,
  archived_at timestamptz,
  UNIQUE (tenant_id, email),
  UNIQUE (tenant_id, external_id)
);

CREATE TABLE org_unit (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenant(id),
  legal_entity_id uuid NOT NULL REFERENCES legal_entity(id),
  parent_id       uuid REFERENCES org_unit(id),
  name            text NOT NULL,
  type            text,
  manager_id      uuid REFERENCES app_user(id),
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid,
  archived_at timestamptz
);

ALTER TABLE app_user ADD COLUMN org_unit_id uuid REFERENCES org_unit(id);

CREATE TABLE person (                        -- Verantwortliche ohne Login
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenant(id),
  name        text NOT NULL,
  email       text,
  org_unit_id uuid REFERENCES org_unit(id),
  user_id     uuid REFERENCES app_user(id),
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid,
  archived_at timestamptz
);

-- Technische Berechtigungsrollen (RBAC mit Scope)
CREATE TABLE role (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid REFERENCES tenant(id),  -- NULL = Systemrolle
  name        text NOT NULL,
  description text,
  is_system   boolean NOT NULL DEFAULT false
);

CREATE TABLE permission (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  object_type text NOT NULL,
  action      text NOT NULL CHECK (action IN ('read','create','update','delete','approve','export','import')),
  UNIQUE (object_type, action)
);

CREATE TABLE role_permission (
  role_id       uuid NOT NULL REFERENCES role(id) ON DELETE CASCADE,
  permission_id uuid NOT NULL REFERENCES permission(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE role_assignment (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid NOT NULL REFERENCES tenant(id),
  user_id    uuid NOT NULL REFERENCES app_user(id),
  role_id    uuid NOT NULL REFERENCES role(id),
  scope_type text NOT NULL DEFAULT 'global' CHECK (scope_type IN ('global','legal_entity','org_unit','scope')),
  scope_id   uuid,
  valid_from date, valid_to date,
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid
);

-- Audit-Trail (append-only, unbeschränkte Aufbewahrung)
CREATE TABLE audit_log (
  id             bigserial PRIMARY KEY,
  tenant_id      uuid,
  object_type    text NOT NULL,
  object_id      uuid,
  action         text NOT NULL CHECK (action IN ('INSERT','UPDATE','DELETE')),
  changed_fields jsonb,
  user_id        uuid,
  request_id     text,
  occurred_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON audit_log (tenant_id, object_type, object_id);

-- Eingefrorene Stände freigabepflichtiger Objekte
CREATE TABLE object_version (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenant(id),
  object_type text NOT NULL,
  object_id   uuid NOT NULL,
  version_no  integer NOT NULL,
  snapshot    jsonb NOT NULL,
  status      text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','in_review','approved','superseded')),
  approved_by uuid REFERENCES app_user(id),
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid,
  UNIQUE (object_type, object_id, version_no)
);

CREATE TABLE approval (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenant(id),
  object_type text NOT NULL,
  object_id   uuid NOT NULL,
  version_id  uuid REFERENCES object_version(id),
  approver_id uuid NOT NULL REFERENCES app_user(id),
  decision    text CHECK (decision IN ('approved','rejected','returned')),
  comment     text,
  requested_at timestamptz NOT NULL DEFAULT now(),
  decided_at  timestamptz
);

CREATE TABLE file_object (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenant(id),
  filename    text NOT NULL,
  mime_type   text,
  storage_uri text NOT NULL,                 -- z.B. Azure Blob
  sha256      text NOT NULL,
  size_bytes  bigint,
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid
);

CREATE TABLE task (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL REFERENCES tenant(id),
  title        text NOT NULL,
  description  text,
  assignee_id  uuid REFERENCES app_user(id),
  due_date     date,
  status       text NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','done','cancelled')),
  object_type  text,
  object_id    uuid,
  recurrence   text,
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid
);
CREATE INDEX ON task (tenant_id, assignee_id, status, due_date);

CREATE TABLE comment (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenant(id),
  object_type text NOT NULL,
  object_id   uuid NOT NULL,
  author_id   uuid NOT NULL REFERENCES app_user(id),
  body        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- =====================================================================
-- 2  STAMMDATEN UND KONFIGURATION
-- =====================================================================
CREATE TABLE scale (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id),
  name      text NOT NULL,
  type      text NOT NULL CHECK (type IN ('likelihood','impact','classification','maturity','fulfillment','effectiveness','other'))
);

CREATE TABLE scale_level (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenant(id),
  scale_id    uuid NOT NULL REFERENCES scale(id) ON DELETE CASCADE,
  value       smallint NOT NULL,
  label       text NOT NULL,
  description text,
  color       text,
  UNIQUE (scale_id, value)
);

CREATE TABLE risk_model (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id            uuid NOT NULL REFERENCES tenant(id),
  name                 text NOT NULL,
  version              integer NOT NULL DEFAULT 1,
  likelihood_scale_id  uuid NOT NULL REFERENCES scale(id),
  impact_scale_id      uuid NOT NULL REFERENCES scale(id),
  matrix               jsonb NOT NULL,   -- {"L,I": "Risikostufe"}, z.B. {"1,1":"tief", ...}
  impact_aggregation   text NOT NULL DEFAULT 'max' CHECK (impact_aggregation IN ('max','weighted')),
  appetite_score       numeric,          -- Netto-Score bis hier akzeptabel
  acceptance_authority jsonb NOT NULL DEFAULT '{}',  -- Risikostufe -> OrgRole
  valid_from           date,
  status               text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','superseded')),
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid
);

-- Auswirkungskategorien, nur qualitativ (finanzielle Bewertung im ERM)
CREATE TABLE impact_category (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES tenant(id),
  risk_model_id uuid NOT NULL REFERENCES risk_model(id) ON DELETE CASCADE,
  code          text NOT NULL,   -- operational, legal, financial, reputation, privacy, safety
  name          text NOT NULL,
  weight        numeric NOT NULL DEFAULT 1,
  sort_order    smallint NOT NULL DEFAULT 0,
  UNIQUE (risk_model_id, code)
);

CREATE TABLE impact_level_definition (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          uuid NOT NULL REFERENCES tenant(id),
  impact_category_id uuid NOT NULL REFERENCES impact_category(id) ON DELETE CASCADE,
  level_id           uuid NOT NULL REFERENCES scale_level(id),
  description        text NOT NULL,
  UNIQUE (impact_category_id, level_id)
);

CREATE TABLE classification_scheme (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id),
  name      text NOT NULL,
  version   integer NOT NULL DEFAULT 1,
  status    text NOT NULL DEFAULT 'active' CHECK (status IN ('draft','active','superseded'))
);

CREATE TABLE classification_dimension (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id                uuid NOT NULL REFERENCES tenant(id),
  scheme_id                uuid NOT NULL REFERENCES classification_scheme(id) ON DELETE CASCADE,
  code                     text NOT NULL,   -- C, I, A, ...
  name                     text NOT NULL,
  scale_id                 uuid NOT NULL REFERENCES scale(id),
  inherits_via_dependency  boolean NOT NULL DEFAULT true,
  sort_order               smallint NOT NULL DEFAULT 0,
  UNIQUE (scheme_id, code)
);

-- Fachliche Rollen und RACI
CREATE TABLE org_role (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid NOT NULL REFERENCES tenant(id),
  code             text NOT NULL,      -- z.B. R20 aus der Katalogvorlage
  name             text NOT NULL,
  description      text,
  default_role_id  uuid REFERENCES role(id),
  UNIQUE (tenant_id, code)
);

CREATE TABLE org_role_assignment (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenant(id),
  org_role_id     uuid NOT NULL REFERENCES org_role(id),
  user_id         uuid REFERENCES app_user(id),
  person_id       uuid REFERENCES person(id),
  legal_entity_id uuid REFERENCES legal_entity(id),
  org_unit_id     uuid REFERENCES org_unit(id),
  deputy_user_id  uuid REFERENCES app_user(id),
  valid_from date, valid_to date,
  CHECK (user_id IS NOT NULL OR person_id IS NOT NULL)
);

CREATE TABLE raci_matrix (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id),
  name      text NOT NULL,
  scope     text,
  version   integer NOT NULL DEFAULT 1,
  status    text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','superseded'))
);

CREATE TABLE raci_activity (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL REFERENCES tenant(id),
  raci_matrix_id uuid NOT NULL REFERENCES raci_matrix(id) ON DELETE CASCADE,
  name           text NOT NULL,
  process        text,
  sort_order     smallint NOT NULL DEFAULT 0
);

CREATE TABLE raci_assignment (
  tenant_id        uuid NOT NULL REFERENCES tenant(id),
  raci_activity_id uuid NOT NULL REFERENCES raci_activity(id) ON DELETE CASCADE,
  org_role_id      uuid NOT NULL REFERENCES org_role(id),
  raci_type        char(1) NOT NULL CHECK (raci_type IN ('R','A','C','I')),
  PRIMARY KEY (raci_activity_id, org_role_id, raci_type)
);
-- Regel: genau ein A pro Aktivität
CREATE UNIQUE INDEX raci_one_accountable ON raci_assignment (raci_activity_id) WHERE raci_type = 'A';

-- =====================================================================
-- 3  ASSET-VERWALTUNG (Schutzobjekte) MIT VERERBUNG
-- =====================================================================
CREATE TABLE asset_group (                   -- 5 feste Gruppen, pro Mandant umbenennbar
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid NOT NULL REFERENCES tenant(id),
  code       text NOT NULL CHECK (code IN ('process','information','application','system','infrastructure')),
  name       text NOT NULL,
  sort_order smallint NOT NULL,                -- Reihenfolge der Vererbung
  icon       text,
  UNIQUE (tenant_id, code)
);

CREATE TABLE asset_class (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id              uuid NOT NULL REFERENCES tenant(id),
  asset_group_id         uuid NOT NULL REFERENCES asset_group(id),
  parent_id              uuid REFERENCES asset_class(id),
  name                   text NOT NULL,
  default_classification jsonb NOT NULL DEFAULT '{}'
);

CREATE TABLE asset_field_definition (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id              uuid NOT NULL REFERENCES tenant(id),
  asset_group_id         uuid REFERENCES asset_group(id),
  asset_class_id         uuid REFERENCES asset_class(id),
  key                    text NOT NULL,
  label                  text NOT NULL,
  data_type              text NOT NULL CHECK (data_type IN ('text','number','date','select','multiselect','person','asset_ref','url','boolean')),
  options                jsonb,
  required               boolean NOT NULL DEFAULT false,
  default_value          jsonb,
  inherit_to_subclasses  boolean NOT NULL DEFAULT true,
  section                text,
  sort_order             smallint NOT NULL DEFAULT 0,
  CHECK ((asset_group_id IS NULL) <> (asset_class_id IS NULL))
);

CREATE TABLE asset (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid NOT NULL REFERENCES tenant(id),
  legal_entity_id  uuid NOT NULL REFERENCES legal_entity(id),
  ref_code         text,
  asset_group_id   uuid NOT NULL REFERENCES asset_group(id),
  asset_class_id   uuid REFERENCES asset_class(id),
  name             text NOT NULL,
  description      text,
  owner_id         uuid REFERENCES app_user(id),
  custodian_id     uuid REFERENCES app_user(id),
  org_unit_id      uuid REFERENCES org_unit(id),
  lifecycle_status text NOT NULL DEFAULT 'active' CHECK (lifecycle_status IN ('planned','active','retiring','retired')),
  external_ref     text,                       -- CMDB-ID
  last_review_at   date,
  next_review_at   date,
  custom_fields    jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid,
  archived_at timestamptz,
  UNIQUE (tenant_id, ref_code)
);
CREATE INDEX ON asset (tenant_id, asset_group_id);
CREATE INDEX ON asset USING gin (custom_fields);

CREATE TABLE asset_relation_type (
  id                         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id                  uuid NOT NULL REFERENCES tenant(id),
  source_group_id            uuid NOT NULL REFERENCES asset_group(id),
  target_group_id            uuid NOT NULL REFERENCES asset_group(id),
  name                       text NOT NULL,     -- z.B. verarbeitet, läuft auf
  reverse_name               text,
  propagates_protection_need boolean NOT NULL DEFAULT true,   -- Schutzbedarf von Quelle zu Ziel
  propagates_controls        boolean NOT NULL DEFAULT true    -- Controls von Ziel zu Quelle
);

CREATE TABLE asset_relation (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid NOT NULL REFERENCES tenant(id),
  source_asset_id  uuid NOT NULL REFERENCES asset(id) ON DELETE CASCADE,
  target_asset_id  uuid NOT NULL REFERENCES asset(id) ON DELETE CASCADE,
  relation_type_id uuid NOT NULL REFERENCES asset_relation_type(id),
  redundancy       boolean NOT NULL DEFAULT false,   -- Verteilungseffekt
  notes            text,
  valid_from date, valid_to date,
  CHECK (source_asset_id <> target_asset_id),
  UNIQUE (source_asset_id, target_asset_id, relation_type_id)
);

-- Zyklen in vererbenden Beziehungen verhindern
CREATE OR REPLACE FUNCTION isms.tg_asset_relation_no_cycle() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
    WITH RECURSIVE down(id) AS (
      SELECT NEW.target_asset_id
      UNION
      SELECT r.target_asset_id FROM isms.asset_relation r JOIN down d ON r.source_asset_id = d.id
    ) SELECT 1 FROM down WHERE id = NEW.source_asset_id
  ) THEN
    RAISE EXCEPTION 'Asset-Beziehung würde einen Zyklus erzeugen (% -> %)', NEW.source_asset_id, NEW.target_asset_id;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER asset_relation_no_cycle BEFORE INSERT OR UPDATE ON asset_relation
  FOR EACH ROW EXECUTE FUNCTION isms.tg_asset_relation_no_cycle();

-- Eigener Schutzbedarf und begründete Anpassung je Dimension
CREATE TABLE asset_classification (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         uuid NOT NULL REFERENCES tenant(id),
  asset_id          uuid NOT NULL REFERENCES asset(id) ON DELETE CASCADE,
  dimension_id      uuid NOT NULL REFERENCES classification_dimension(id),
  own_level_id      uuid REFERENCES scale_level(id),
  adjustment        text NOT NULL DEFAULT 'none' CHECK (adjustment IN ('none','cumulation','distribution','other')),
  adjusted_level_id uuid REFERENCES scale_level(id),
  adjustment_reason text,
  approved_by       uuid REFERENCES app_user(id),
  assessed_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (asset_id, dimension_id),
  CHECK (adjustment = 'none' OR (adjusted_level_id IS NOT NULL AND adjustment_reason IS NOT NULL))
);

-- Wirksamer Schutzbedarf: Maximumprinzip entlang der Abhängigkeiten,
-- danach begründete Anpassung (Kumulation, Verteilung)
CREATE OR REPLACE VIEW v_asset_protection_need WITH (security_invoker = true) AS
WITH RECURSIVE own AS (
  SELECT ac.tenant_id, ac.asset_id, ac.dimension_id, sl.value AS lvl
  FROM asset_classification ac JOIN scale_level sl ON sl.id = ac.own_level_id
),
flow(tenant_id, asset_id, dimension_id, lvl, source_asset_id, depth) AS (
  SELECT o.tenant_id, o.asset_id, o.dimension_id, o.lvl, o.asset_id, 0 FROM own o
  UNION ALL
  SELECT f.tenant_id, r.target_asset_id, f.dimension_id, f.lvl, f.source_asset_id, f.depth + 1
  FROM flow f
  JOIN asset_relation r ON r.source_asset_id = f.asset_id
  JOIN asset_relation_type t ON t.id = r.relation_type_id AND t.propagates_protection_need
  JOIN classification_dimension d ON d.id = f.dimension_id AND d.inherits_via_dependency
  WHERE f.depth < 20
),
agg AS (
  SELECT tenant_id, asset_id, dimension_id,
         max(lvl) FILTER (WHERE depth = 0) AS own_level,
         max(lvl) FILTER (WHERE depth > 0) AS inherited_level,
         max(lvl) AS max_level
  FROM flow GROUP BY tenant_id, asset_id, dimension_id
)
SELECT a.tenant_id, a.asset_id, a.dimension_id, a.own_level, a.inherited_level,
       coalesce(adj.value, a.max_level) AS effective_level,
       ac.adjustment, ac.adjustment_reason,
       (SELECT f.source_asset_id FROM flow f
         WHERE f.asset_id = a.asset_id AND f.dimension_id = a.dimension_id AND f.depth > 0
         ORDER BY f.lvl DESC, f.depth LIMIT 1) AS inherited_from_asset_id
FROM agg a
LEFT JOIN asset_classification ac ON ac.asset_id = a.asset_id AND ac.dimension_id = a.dimension_id
LEFT JOIN scale_level adj ON adj.id = ac.adjusted_level_id;

-- =====================================================================
-- 4  KATALOGE (Frameworks als Daten)
-- =====================================================================
CREATE TABLE framework (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid REFERENCES tenant(id),    -- NULL = global
  code         text NOT NULL,                 -- z.B. B22
  name         text NOT NULL,
  publisher    text,
  type         text NOT NULL CHECK (type IN ('standard','law','regulation','internal','other')),
  jurisdiction text
);

CREATE TABLE framework_version (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid REFERENCES tenant(id),
  framework_id uuid NOT NULL REFERENCES framework(id),
  version      text NOT NULL,
  valid_from   date,
  status       text NOT NULL DEFAULT 'active' CHECK (status IN ('draft','active','superseded')),
  source       text,                           -- z.B. Kundenvorlage, Datei
  UNIQUE (framework_id, version)
);

CREATE TABLE requirement (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id            uuid REFERENCES tenant(id),
  framework_version_id uuid NOT NULL REFERENCES framework_version(id) ON DELETE CASCADE,
  parent_id            uuid REFERENCES requirement(id),
  code                 text NOT NULL,          -- 5, 5.15
  level                text NOT NULL DEFAULT 'control' CHECK (level IN ('chapter','section','control')),
  is_certifiable       boolean NOT NULL DEFAULT true,
  is_key_control       boolean NOT NULL DEFAULT false,
  priority             smallint,
  mandatory            boolean NOT NULL DEFAULT false,
  weight               numeric NOT NULL DEFAULT 1,
  sort_order           integer NOT NULL DEFAULT 0,
  UNIQUE (framework_version_id, code)
);

-- Mehrsprachige Normtexte (Lizenz beim Kunden)
CREATE TABLE requirement_text (
  requirement_id    uuid NOT NULL REFERENCES requirement(id) ON DELETE CASCADE,
  language          text NOT NULL,
  tenant_id         uuid REFERENCES tenant(id),
  title             text NOT NULL,
  text              text,                      -- «Massnahme»
  purpose           text,                      -- «Zweck»
  guidance          text,                      -- «Anleitung»
  other_information text,
  PRIMARY KEY (requirement_id, language)
);

CREATE TABLE requirement_attribute (
  requirement_id uuid NOT NULL REFERENCES requirement(id) ON DELETE CASCADE,
  tenant_id      uuid REFERENCES tenant(id),
  dimension      text NOT NULL,   -- Control type, Information security properties, ...
  value          text NOT NULL,   -- Preventive, Confidentiality, Protect, ...
  PRIMARY KEY (requirement_id, dimension, value)
);
CREATE INDEX ON requirement_attribute (dimension, value);

-- Standardrollen je Anforderung (Vorlage: «D» = Durchführung -> RACI R)
CREATE TABLE requirement_role_default (
  requirement_id uuid NOT NULL REFERENCES requirement(id) ON DELETE CASCADE,
  tenant_id      uuid REFERENCES tenant(id),
  org_role_code  text NOT NULL,              -- Auflösung auf org_role.code je Mandant
  raci_type      char(1) NOT NULL DEFAULT 'R' CHECK (raci_type IN ('R','A','C','I')),
  PRIMARY KEY (requirement_id, org_role_code, raci_type)
);

CREATE TABLE requirement_mapping (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id             uuid REFERENCES tenant(id),
  source_requirement_id uuid NOT NULL REFERENCES requirement(id) ON DELETE CASCADE,
  target_requirement_id uuid NOT NULL REFERENCES requirement(id) ON DELETE CASCADE,
  relation              text NOT NULL CHECK (relation IN ('equal','subset','superset','intersects')),
  confidence            text,
  source                text
);

CREATE TABLE isms_scope (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenant(id),
  legal_entity_id uuid NOT NULL REFERENCES legal_entity(id),
  name            text NOT NULL,
  description     text,
  boundaries      text,
  exclusions      text,
  status          text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','superseded')),
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid
);

CREATE TABLE scope_asset (
  scope_id  uuid NOT NULL REFERENCES isms_scope(id) ON DELETE CASCADE,
  asset_id  uuid NOT NULL REFERENCES asset(id) ON DELETE CASCADE,
  tenant_id uuid NOT NULL REFERENCES tenant(id),
  PRIMARY KEY (scope_id, asset_id)
);

CREATE TABLE applicable_framework (
  scope_id             uuid NOT NULL REFERENCES isms_scope(id) ON DELETE CASCADE,
  framework_version_id uuid NOT NULL REFERENCES framework_version(id),
  tenant_id            uuid NOT NULL REFERENCES tenant(id),
  reason               text CHECK (reason IN ('law','contract','voluntary')),
  since                date,
  PRIMARY KEY (scope_id, framework_version_id)
);

-- =====================================================================
-- 5  CONTROLS, UMSETZUNG JE SCHUTZOBJEKT, SoA
-- =====================================================================
CREATE TABLE control (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id             uuid NOT NULL REFERENCES tenant(id),
  legal_entity_id       uuid REFERENCES legal_entity(id),   -- NULL = gruppenweit
  ref_code              text,
  name                  text NOT NULL,
  description           text,
  control_type          text CHECK (control_type IN ('preventive','detective','corrective')),
  nature                text CHECK (nature IN ('organizational','technical','physical','people')),
  owner_id              uuid REFERENCES app_user(id),
  implementation_status text NOT NULL DEFAULT 'planned' CHECK (implementation_status IN ('planned','partial','implemented','not_applicable')),
  test_frequency        text,
  automation            text CHECK (automation IN ('manual','semi','automatic')),
  custom_fields         jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid,
  archived_at timestamptz,
  UNIQUE (tenant_id, ref_code)
);

CREATE TABLE control_requirement (
  control_id     uuid NOT NULL REFERENCES control(id) ON DELETE CASCADE,
  requirement_id uuid NOT NULL REFERENCES requirement(id),
  tenant_id      uuid NOT NULL REFERENCES tenant(id),
  coverage       text NOT NULL DEFAULT 'full' CHECK (coverage IN ('full','partial')),
  notes          text,
  PRIMARY KEY (control_id, requirement_id)
);

CREATE TABLE acceptance_criterion (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id            uuid NOT NULL REFERENCES tenant(id),
  control_id           uuid NOT NULL REFERENCES control(id) ON DELETE CASCADE,
  asset_class_id       uuid REFERENCES asset_class(id),
  min_protection_level smallint,                 -- gilt ab diesem Schutzbedarf
  text                 text NOT NULL,
  measurable           boolean NOT NULL DEFAULT false,
  threshold            text,
  verification_method  text CHECK (verification_method IN ('interview','document','technical_test','scan','automatic'))
);

CREATE TABLE control_implementation (
  id                           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id                    uuid NOT NULL REFERENCES tenant(id),
  control_id                   uuid NOT NULL REFERENCES control(id) ON DELETE CASCADE,
  asset_id                     uuid NOT NULL REFERENCES asset(id) ON DELETE CASCADE,
  implementation_description   text,
  responsible_id               uuid REFERENCES app_user(id),
  status                       text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','partial','implemented','not_applicable')),
  fulfillment_pct              numeric(5,2) CHECK (fulfillment_pct BETWEEN 0 AND 100),
  effectiveness_level_id       uuid REFERENCES scale_level(id),
  inheritance                  text NOT NULL DEFAULT 'own' CHECK (inheritance IN ('own','inherited','partly_inherited')),
  inherited_from_impl_id       uuid REFERENCES control_implementation(id),
  last_assessed_at             date,
  next_assessment_at           date,
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid,
  UNIQUE (control_id, asset_id)
);

CREATE TABLE criterion_result (
  id                         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id                  uuid NOT NULL REFERENCES tenant(id),
  control_implementation_id  uuid NOT NULL REFERENCES control_implementation(id) ON DELETE CASCADE,
  criterion_id               uuid NOT NULL REFERENCES acceptance_criterion(id) ON DELETE CASCADE,
  result                     text NOT NULL CHECK (result IN ('met','partial','not_met','not_applicable')),
  assessed_by                uuid REFERENCES app_user(id),
  assessed_at                timestamptz NOT NULL DEFAULT now(),
  source                     text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','interview','import','automatic'))
);

CREATE TABLE control_exception (
  id                        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id                 uuid NOT NULL REFERENCES tenant(id),
  control_implementation_id uuid NOT NULL REFERENCES control_implementation(id) ON DELETE CASCADE,
  reason                    text NOT NULL,
  compensating_measures     text,
  approved_by               uuid REFERENCES app_user(id),
  valid_until               date NOT NULL
);

CREATE TABLE soa_document (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id            uuid NOT NULL REFERENCES tenant(id),
  scope_id             uuid NOT NULL REFERENCES isms_scope(id),
  framework_version_id uuid NOT NULL REFERENCES framework_version(id),
  version_no           integer NOT NULL DEFAULT 1,
  status               text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','in_review','approved','superseded')),
  approved_by          uuid REFERENCES app_user(id),
  approved_at          timestamptz,
  UNIQUE (scope_id, framework_version_id, version_no)
);

CREATE TABLE soa_entry (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id               uuid NOT NULL REFERENCES tenant(id),
  soa_document_id         uuid NOT NULL REFERENCES soa_document(id) ON DELETE CASCADE,
  requirement_id          uuid NOT NULL REFERENCES requirement(id),
  applicable              boolean NOT NULL DEFAULT true,
  justification_inclusion text,
  justification_exclusion text,
  UNIQUE (soa_document_id, requirement_id),
  CHECK (applicable OR justification_exclusion IS NOT NULL)
);

-- Umsetzungsstatus der SoA, abgeleitet aus den gemappten Controls
CREATE OR REPLACE VIEW v_soa_status WITH (security_invoker = true) AS
SELECT e.tenant_id, e.soa_document_id, e.requirement_id, e.applicable,
       count(cr.control_id)                                        AS mapped_controls,
       count(*) FILTER (WHERE c.implementation_status = 'implemented') AS implemented_controls,
       CASE
         WHEN NOT e.applicable THEN 'not_applicable'
         WHEN count(cr.control_id) = 0 THEN 'no_control'
         WHEN bool_and(c.implementation_status = 'implemented') THEN 'implemented'
         WHEN bool_or(c.implementation_status IN ('implemented','partial')) THEN 'partial'
         ELSE 'planned'
       END AS derived_status
FROM soa_entry e
LEFT JOIN control_requirement cr ON cr.requirement_id = e.requirement_id AND cr.tenant_id = e.tenant_id
LEFT JOIN control c ON c.id = cr.control_id AND c.archived_at IS NULL
GROUP BY e.tenant_id, e.soa_document_id, e.requirement_id, e.applicable;

-- =====================================================================
-- 6  RISIKOMODUL (szenariobasiert, brutto/netto)
-- =====================================================================
CREATE TABLE hazard (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid REFERENCES tenant(id),     -- NULL = globaler Katalog
  code        text,
  name        text NOT NULL,
  category    text CHECK (category IN ('natural','technical','human_deliberate','human_negligent','organizational')),
  description text,
  source      text
);

CREATE TABLE scenario_template (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id            uuid REFERENCES tenant(id),
  name                 text NOT NULL,
  description          text,
  typical_hazard_ids   uuid[] NOT NULL DEFAULT '{}',
  typical_asset_groups text[] NOT NULL DEFAULT '{}',
  suggested_control_ids uuid[] NOT NULL DEFAULT '{}'
);

CREATE TABLE company_profile (                -- Kontext für die KI
  tenant_id              uuid NOT NULL REFERENCES tenant(id),
  legal_entity_id        uuid NOT NULL REFERENCES legal_entity(id) PRIMARY KEY,
  industry               text,
  size                   text,
  locations              text,
  regulatory_context     text,
  critical_processes     text,
  technology_landscape   text,
  risk_appetite_statement text,
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid
);

CREATE TABLE risk (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id             uuid NOT NULL REFERENCES tenant(id),
  legal_entity_id       uuid NOT NULL REFERENCES legal_entity(id),
  ref_code              text,
  title                 text NOT NULL,
  scenario_text         text,                  -- Prosa, firmenbezogen
  scenario_template_id  uuid REFERENCES scenario_template(id),
  risk_owner_id         uuid REFERENCES app_user(id),
  scope_id              uuid REFERENCES isms_scope(id),
  status                text NOT NULL DEFAULT 'identified' CHECK (status IN ('identified','assessed','in_treatment','accepted','closed')),
  treatment_option      text CHECK (treatment_option IN ('mitigate','avoid','transfer','accept')),
  predecessor_risk_ids  uuid[] NOT NULL DEFAULT '{}',   -- Herkunft bei Aufteilen/Zusammenlegen
  next_review_at        date,
  custom_fields         jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid,
  archived_at timestamptz,
  UNIQUE (tenant_id, ref_code)
);

CREATE TABLE risk_asset (
  risk_id            uuid NOT NULL REFERENCES risk(id) ON DELETE CASCADE,
  asset_id           uuid NOT NULL REFERENCES asset(id) ON DELETE CASCADE,
  tenant_id          uuid NOT NULL REFERENCES tenant(id),
  impact_override_id uuid REFERENCES scale_level(id),
  rationale          text,
  PRIMARY KEY (risk_id, asset_id)
);

CREATE TABLE risk_hazard (
  risk_id      uuid NOT NULL REFERENCES risk(id) ON DELETE CASCADE,
  hazard_id    uuid NOT NULL REFERENCES hazard(id),
  tenant_id    uuid NOT NULL REFERENCES tenant(id),
  relevance    text CHECK (relevance IN ('high','medium','low')),
  rationale    text,
  origin       text NOT NULL DEFAULT 'manual' CHECK (origin IN ('manual','ai_suggestion')),
  PRIMARY KEY (risk_id, hazard_id)
);

CREATE TABLE risk_analysis (                  -- eingefrorener Stand je Zeitpunkt
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES tenant(id),
  legal_entity_id uuid NOT NULL REFERENCES legal_entity(id),
  name          text NOT NULL,             -- z.B. Risikoanalyse 2027
  period_start  date, period_end date,
  scope_id      uuid REFERENCES isms_scope(id),
  risk_model_id uuid NOT NULL REFERENCES risk_model(id),
  status        text NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress','completed','approved')),
  frozen        boolean NOT NULL DEFAULT false,
  approved_by   uuid REFERENCES app_user(id),
  approved_at   timestamptz
);

CREATE TABLE risk_assessment (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          uuid NOT NULL REFERENCES tenant(id),
  risk_id            uuid NOT NULL REFERENCES risk(id) ON DELETE CASCADE,
  risk_analysis_id   uuid NOT NULL REFERENCES risk_analysis(id),
  type               text NOT NULL CHECK (type IN ('gross','net','target')),
  likelihood_level_id uuid NOT NULL REFERENCES scale_level(id),
  impact_level_id     uuid NOT NULL REFERENCES scale_level(id),  -- aggregiert aus risk_impact
  score              numeric,
  risk_level         text,
  suggested_score    numeric,               -- rechnerischer Netto-Vorschlag
  override_reason    text,                  -- Pflicht, wenn vom Vorschlag abgewichen wird
  rationale          text,
  assessed_by        uuid REFERENCES app_user(id),
  assessed_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (risk_id, risk_analysis_id, type),
  CHECK (suggested_score IS NULL OR score IS NULL OR score = suggested_score OR override_reason IS NOT NULL)
);

CREATE TABLE risk_impact (
  risk_assessment_id uuid NOT NULL REFERENCES risk_assessment(id) ON DELETE CASCADE,
  impact_category_id uuid NOT NULL REFERENCES impact_category(id),
  tenant_id          uuid NOT NULL REFERENCES tenant(id),
  level_id           uuid NOT NULL REFERENCES scale_level(id),
  description        text,
  origin             text NOT NULL DEFAULT 'manual' CHECK (origin IN ('manual','ai_suggestion')),
  PRIMARY KEY (risk_assessment_id, impact_category_id)
);

CREATE TABLE risk_control (
  risk_id            uuid NOT NULL REFERENCES risk(id) ON DELETE CASCADE,
  control_id         uuid NOT NULL REFERENCES control(id) ON DELETE CASCADE,
  tenant_id          uuid NOT NULL REFERENCES tenant(id),
  effect             text NOT NULL CHECK (effect IN ('likelihood','impact','both')),
  expected_reduction smallint NOT NULL DEFAULT 1 CHECK (expected_reduction BETWEEN 0 AND 5),  -- Stufen
  origin             text NOT NULL DEFAULT 'manual' CHECK (origin IN ('manual','ai_suggestion')),
  PRIMARY KEY (risk_id, control_id)
);

CREATE TABLE risk_acceptance (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          uuid NOT NULL REFERENCES tenant(id),
  risk_id            uuid NOT NULL REFERENCES risk(id) ON DELETE CASCADE,
  risk_assessment_id uuid NOT NULL REFERENCES risk_assessment(id),
  within_appetite    boolean NOT NULL,
  required_authority text,
  accepted_by        uuid REFERENCES app_user(id),
  accepted_at        timestamptz,
  valid_until        date NOT NULL,
  justification      text NOT NULL,
  conditions         text,
  version_id         uuid REFERENCES object_version(id)
);

-- Netto-Vorschlag: Brutto minus Wirkung der Controls, gewichtet mit
-- dem tatsächlichen Erfüllungsgrad an den betroffenen Schutzobjekten.
-- Ergebnis ist ein Vorschlag; der Risk Owner bestätigt oder übersteuert.
CREATE OR REPLACE VIEW v_risk_net_suggestion WITH (security_invoker = true) AS
WITH gross AS (
  SELECT ra.tenant_id, ra.risk_id, ra.risk_analysis_id,
         l.value AS l_gross, i.value AS i_gross
  FROM risk_assessment ra
  JOIN scale_level l ON l.id = ra.likelihood_level_id
  JOIN scale_level i ON i.id = ra.impact_level_id
  WHERE ra.type = 'gross'
),
ctrl AS (
  SELECT rc.risk_id, rc.effect, rc.expected_reduction,
         coalesce(avg(ci.fulfillment_pct) FILTER (WHERE ci.asset_id IN (SELECT asset_id FROM risk_asset x WHERE x.risk_id = rc.risk_id)), 0) / 100.0 AS fulfillment
  FROM risk_control rc
  LEFT JOIN control_implementation ci ON ci.control_id = rc.control_id
  GROUP BY rc.risk_id, rc.control_id, rc.effect, rc.expected_reduction
),
red AS (
  SELECT risk_id,
         sum(expected_reduction * fulfillment) FILTER (WHERE effect IN ('likelihood','both')) AS red_l,
         sum(expected_reduction * fulfillment) FILTER (WHERE effect IN ('impact','both'))     AS red_i
  FROM ctrl GROUP BY risk_id
)
SELECT g.tenant_id, g.risk_id, g.risk_analysis_id, g.l_gross, g.i_gross,
       greatest(1, round(g.l_gross - coalesce(r.red_l, 0)))::int AS l_net_suggested,
       greatest(1, round(g.i_gross - coalesce(r.red_i, 0)))::int AS i_net_suggested,
       greatest(1, round(g.l_gross - coalesce(r.red_l, 0)))::int
     * greatest(1, round(g.i_gross - coalesce(r.red_i, 0)))::int AS score_net_suggested
FROM gross g LEFT JOIN red r ON r.risk_id = g.risk_id;

-- =====================================================================
-- 7  KI-UNTERSTÜTZUNG (modellneutral, Prototyp: Anthropic Claude)
-- =====================================================================
CREATE TABLE ai_provider (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL REFERENCES tenant(id),
  adapter_type   text NOT NULL CHECK (adapter_type IN ('anthropic','azure_openai','mistral','bedrock','vertex','openai_compatible')),
  endpoint       text,
  region         text,
  credential_ref text NOT NULL,                -- Verweis auf Key Vault, nie der Schlüssel
  hosting        text NOT NULL CHECK (hosting IN ('external','tenant_cloud','local')),
  status         text NOT NULL DEFAULT 'active' CHECK (status IN ('active','disabled'))
);

CREATE TABLE ai_model (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id             uuid NOT NULL REFERENCES tenant(id),
  provider_id           uuid NOT NULL REFERENCES ai_provider(id),
  model_name            text NOT NULL,
  supports_json_schema  boolean NOT NULL DEFAULT true,
  data_residency        text,
  approved_by           uuid REFERENCES app_user(id),
  approved_at           timestamptz
);

CREATE TABLE ai_use_case (
  code          text PRIMARY KEY,   -- risk_description, control_suggestion, hazard_suggestion, impact_suggestion
  description   text NOT NULL,
  output_schema jsonb NOT NULL
);

CREATE TABLE ai_routing (
  tenant_id                uuid NOT NULL REFERENCES tenant(id),
  use_case_code            text NOT NULL REFERENCES ai_use_case(code),
  model_id                 uuid NOT NULL REFERENCES ai_model(id),
  fallback_model_id        uuid REFERENCES ai_model(id),
  max_classification_level smallint,
  enabled                  boolean NOT NULL DEFAULT true,
  PRIMARY KEY (tenant_id, use_case_code)
);

CREATE TABLE prompt_template (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id            uuid REFERENCES tenant(id),   -- NULL = Standard
  use_case_code        text NOT NULL REFERENCES ai_use_case(code),
  version              integer NOT NULL,
  system_prompt        text NOT NULL,
  user_prompt_template text NOT NULL,
  status               text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','superseded'))
);

CREATE TABLE ai_request_log (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          uuid NOT NULL REFERENCES tenant(id),
  use_case_code      text NOT NULL REFERENCES ai_use_case(code),
  model_id           uuid REFERENCES ai_model(id),
  prompt_template_id uuid REFERENCES prompt_template(id),
  masked_fields      integer NOT NULL DEFAULT 0,
  input_tokens       integer, output_tokens integer,
  cost               numeric(12,6),
  latency_ms         integer,
  status             text NOT NULL CHECK (status IN ('ok','schema_error','blocked_by_policy','error')),
  user_id            uuid REFERENCES app_user(id),
  created_at         timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE ai_suggestion (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         uuid NOT NULL REFERENCES tenant(id),
  target_type       text NOT NULL CHECK (target_type IN ('risk_description','control','hazard','impact','measure')),
  target_risk_id    uuid REFERENCES risk(id) ON DELETE CASCADE,
  ai_request_log_id uuid REFERENCES ai_request_log(id),
  content           jsonb NOT NULL,
  rationale         text,
  status            text NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed','accepted','edited','rejected')),
  decided_by        uuid REFERENCES app_user(id),
  decided_at        timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  CHECK (status = 'proposed' OR decided_by IS NOT NULL)    -- human in the loop
);

-- =====================================================================
-- 8  MASSNAHMEN UND EVIDENZEN
-- =====================================================================
CREATE TABLE measure (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id                uuid NOT NULL REFERENCES tenant(id),
  legal_entity_id          uuid NOT NULL REFERENCES legal_entity(id),
  ref_code                 text,
  title                    text NOT NULL,
  description              text,
  type                     text CHECK (type IN ('new_control','improvement','correction')),
  responsible_id           uuid REFERENCES app_user(id),
  due_date                 date,
  priority                 smallint CHECK (priority BETWEEN 1 AND 3),
  status                   text NOT NULL DEFAULT 'open' CHECK (status IN ('proposed','open','in_progress','done','cancelled')),
  progress_pct             smallint CHECK (progress_pct BETWEEN 0 AND 100),
  completed_at             date,
  effectiveness_check_due  date,
  effectiveness_result     text,
  custom_fields            jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid,
  archived_at timestamptz,
  UNIQUE (tenant_id, ref_code)
);

CREATE TABLE risk_measure (
  risk_id    uuid NOT NULL REFERENCES risk(id) ON DELETE CASCADE,
  measure_id uuid NOT NULL REFERENCES measure(id) ON DELETE CASCADE,
  tenant_id  uuid NOT NULL REFERENCES tenant(id),
  PRIMARY KEY (risk_id, measure_id)
);

CREATE TABLE control_measure (
  control_id uuid NOT NULL REFERENCES control(id) ON DELETE CASCADE,
  measure_id uuid NOT NULL REFERENCES measure(id) ON DELETE CASCADE,
  tenant_id  uuid NOT NULL REFERENCES tenant(id),
  PRIMARY KEY (control_id, measure_id)
);

CREATE TABLE evidence (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL REFERENCES tenant(id),
  title          text NOT NULL,
  description    text,
  evidence_type  text CHECK (evidence_type IN ('document','screenshot','export','log','system','report')),
  file_id        uuid REFERENCES file_object(id),
  url            text,
  source         text NOT NULL DEFAULT 'manual',
  collected_at   timestamptz NOT NULL DEFAULT now(),
  collected_by   uuid REFERENCES app_user(id),
  valid_until    date,
  review_status  text NOT NULL DEFAULT 'open' CHECK (review_status IN ('open','accepted','rejected')),
  reviewer_id    uuid REFERENCES app_user(id),
  CHECK (file_id IS NOT NULL OR url IS NOT NULL)
);

CREATE TABLE evidence_link (
  evidence_id uuid NOT NULL REFERENCES evidence(id) ON DELETE CASCADE,
  object_type text NOT NULL CHECK (object_type IN ('control','control_implementation','soa_entry','measure','risk','criterion_result')),
  object_id   uuid NOT NULL,
  tenant_id   uuid NOT NULL REFERENCES tenant(id),
  PRIMARY KEY (evidence_id, object_type, object_id)
);

-- =====================================================================
-- 9  BERICHTE UND IMPORT
-- =====================================================================
CREATE TABLE report_template (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid REFERENCES tenant(id),
  name             text NOT NULL,
  report_type      text NOT NULL CHECK (report_type IN ('risk_report','risk_comparison','soa','measure_overview')),
  output_format    text NOT NULL CHECK (output_format IN ('pdf','docx','pptx','xlsx')),
  template_file_id uuid REFERENCES file_object(id),
  parameters       jsonb NOT NULL DEFAULT '{}'
);

CREATE TABLE report_run (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL REFERENCES tenant(id),
  template_id  uuid NOT NULL REFERENCES report_template(id),
  parameters   jsonb NOT NULL DEFAULT '{}',
  file_id      uuid REFERENCES file_object(id),
  generated_by uuid REFERENCES app_user(id),
  generated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE exchange_profile (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid REFERENCES tenant(id),
  name           text NOT NULL,
  format         text NOT NULL CHECK (format IN ('xlsx','csv','json','xml','oscal')),
  direction      text NOT NULL CHECK (direction IN ('import','export')),
  object_types   text[] NOT NULL,
  field_mapping  jsonb NOT NULL,
  value_mapping  jsonb NOT NULL DEFAULT '{}'
);

CREATE TABLE exchange_job (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenant(id),
  profile_id      uuid NOT NULL REFERENCES exchange_profile(id),
  mode            text NOT NULL CHECK (mode IN ('dry_run','insert','upsert','replace')),
  file_id         uuid REFERENCES file_object(id),
  status          text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','running','done','failed')),
  stats           jsonb NOT NULL DEFAULT '{}',
  warnings        jsonb NOT NULL DEFAULT '[]',
  executed_by     uuid REFERENCES app_user(id),
  started_at      timestamptz, finished_at timestamptz
);

CREATE TABLE external_identifier (
  object_type    text NOT NULL,
  object_id      uuid NOT NULL,
  tenant_id      uuid REFERENCES tenant(id),
  system         text NOT NULL,
  external_id    text NOT NULL,
  last_synced_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (object_type, object_id, system)
);

-- =====================================================================
-- 10  TRIGGER: updated_at und Audit-Trail
-- =====================================================================
CREATE OR REPLACE FUNCTION isms.tg_audit() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = isms, public AS $$
DECLARE
  o jsonb := CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END;
  n jsonb := CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END;
  diff jsonb;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    SELECT jsonb_object_agg(k, jsonb_build_object('old', o->k, 'new', n->k)) INTO diff
    FROM jsonb_object_keys(n) k
    WHERE (o->k) IS DISTINCT FROM (n->k) AND k NOT IN ('updated_at','updated_by');
    IF diff IS NULL THEN RETURN NEW; END IF;
  ELSE
    diff := coalesce(n, o);
  END IF;
  INSERT INTO isms.audit_log (tenant_id, object_type, object_id, action, changed_fields, user_id, request_id)
  VALUES (coalesce((n->>'tenant_id')::uuid, (o->>'tenant_id')::uuid), TG_TABLE_NAME,
          coalesce((n->>'id')::uuid, (o->>'id')::uuid), TG_OP, diff,
          isms.current_app_user(), current_setting('app.request_id', true));
  RETURN coalesce(NEW, OLD);
END $$;

DO $$
DECLARE t text;
BEGIN
  -- updated_at automatisch pflegen
  FOR t IN SELECT table_name FROM information_schema.columns
           WHERE table_schema = 'isms' AND column_name = 'updated_at'
             AND table_name IN (SELECT table_name FROM information_schema.tables WHERE table_schema='isms' AND table_type='BASE TABLE')
             AND table_name IN (SELECT table_name FROM information_schema.columns WHERE table_schema='isms' AND column_name='updated_by')
  LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON isms.%I FOR EACH ROW EXECUTE FUNCTION isms.tg_touch()', t || '_touch', t);
  END LOOP;

  -- Audit-Trail auf allen fachlichen Tabellen (ausser Log und Systemtabellen)
  FOR t IN SELECT table_name FROM information_schema.tables
           WHERE table_schema = 'isms' AND table_type = 'BASE TABLE'
             AND table_name NOT IN ('audit_log','ai_request_log','permission','role_permission','ai_use_case')
  LOOP
    EXECUTE format('CREATE TRIGGER %I AFTER INSERT OR UPDATE OR DELETE ON isms.%I FOR EACH ROW EXECUTE FUNCTION isms.tg_audit()', t || '_audit', t);
  END LOOP;
END $$;

-- =====================================================================
-- 11  ROW-LEVEL-SECURITY (Mandantentrennung)
-- =====================================================================
DO $$
DECLARE t text; nullable boolean;
BEGIN
  FOR t, nullable IN
    SELECT c.table_name, c.is_nullable = 'YES'
    FROM information_schema.columns c
    JOIN information_schema.tables tb ON tb.table_schema = c.table_schema AND tb.table_name = c.table_name AND tb.table_type = 'BASE TABLE'
    WHERE c.table_schema = 'isms' AND c.column_name = 'tenant_id'
  LOOP
    EXECUTE format('ALTER TABLE isms.%I ENABLE ROW LEVEL SECURITY', t);
    IF nullable THEN
      -- globale Kataloge (tenant_id NULL) sind lesbar, aber nur über eigene Policy schreibbar
      EXECUTE format('CREATE POLICY tenant_read ON isms.%I FOR SELECT USING (tenant_id IS NULL OR tenant_id = isms.current_tenant())', t);
      EXECUTE format('CREATE POLICY tenant_write ON isms.%I FOR ALL USING (tenant_id = isms.current_tenant()) WITH CHECK (tenant_id = isms.current_tenant())', t);
    ELSE
      EXECUTE format('CREATE POLICY tenant_isolation ON isms.%I FOR ALL USING (tenant_id = isms.current_tenant()) WITH CHECK (tenant_id = isms.current_tenant())', t);
    END IF;
  END LOOP;
END $$;

-- Tenant-Tabelle selbst: nur der eigene Mandant sichtbar
ALTER TABLE tenant ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_self ON tenant FOR SELECT USING (id = isms.current_tenant());

-- Applikationsrolle ohne Besitzrechte, damit RLS greift
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'isms_app') THEN
    CREATE ROLE isms_app NOLOGIN;
  END IF;
END $$;
GRANT USAGE ON SCHEMA isms TO isms_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA isms TO isms_app;
REVOKE UPDATE, DELETE ON audit_log FROM isms_app;          -- Audit-Trail unveränderlich
GRANT USAGE ON ALL SEQUENCES IN SCHEMA isms TO isms_app;

COMMIT;
