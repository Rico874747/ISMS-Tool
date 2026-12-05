-- ISMS-Tool: Ergaenzungen nach Prototyp-Test (Datenmodell-Doc, Abschnitt «Ergaenzungen nach Prototyp-Test»)
-- A  Beratungsmandate: globale Login-Identitaet, Mitgliedschaften, Mandantentyp, Anlage aus Vorlage
-- B  Katalog-Controls: Herkunft, Anwendbarkeitsregeln je Schutzobjekt-Gruppe/-Klasse, Abdeckung je Anforderung
SET search_path = isms, public;

-- ---------------------------------------------------------------------
-- A  Identity und TenantMembership (Plattform-Tabellen, nur ohne RLS-Rolle lesbar)
-- ---------------------------------------------------------------------
CREATE TABLE identity (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email          text NOT NULL UNIQUE CHECK (email = lower(email)),
  display_name   text NOT NULL,
  password_hash  text,                          -- lokale Anmeldung (bis Entra ID angebunden ist)
  external_id    text UNIQUE,                   -- Entra ID Object-ID
  mfa_enabled    boolean NOT NULL DEFAULT false,
  last_tenant_id uuid REFERENCES tenant(id),
  created_at     timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON identity FROM isms_app;

CREATE TABLE tenant_membership (
  identity_id    uuid NOT NULL REFERENCES identity(id) ON DELETE CASCADE,
  tenant_id      uuid NOT NULL REFERENCES tenant(id),
  app_user_id    uuid NOT NULL REFERENCES app_user(id),
  via_partner_id uuid REFERENCES tenant(id),    -- Zugriff ueber Beratungspartner (Release 3: Partner-Cockpit)
  valid_from     date,
  valid_until    date,
  invited_by     uuid REFERENCES identity(id),
  created_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (identity_id, tenant_id),
  UNIQUE (app_user_id)
);
REVOKE ALL ON tenant_membership FROM isms_app;
-- Rolle im Mandanten bleibt in role_assignment (mandantenbezogen, RLS)

ALTER TABLE app_user ADD COLUMN identity_id uuid REFERENCES identity(id);

ALTER TABLE tenant
  ADD COLUMN type text NOT NULL DEFAULT 'customer' CHECK (type IN ('customer','consulting','demo','template')),
  ADD COLUMN owner_identity_id uuid REFERENCES identity(id),          -- Beraterin/Berater, die/der den Mandanten fuehrt
  ADD COLUMN created_from_template_id uuid REFERENCES tenant(id),
  ADD COLUMN license_note text;                                      -- Lizenzquelle der kopierten Kataloge

-- Bestehende Konten uebernehmen: eine Identitaet je E-Mail, Mitgliedschaft je Mandant
INSERT INTO identity (email, display_name, password_hash)
SELECT DISTINCT ON (lower(u.email)) lower(u.email), u.display_name, c.password_hash
FROM app_user u JOIN local_credential c ON c.user_id = u.id
ORDER BY lower(u.email), u.created_at;

UPDATE app_user u SET identity_id = i.id FROM identity i
WHERE i.email = lower(u.email) AND EXISTS (SELECT 1 FROM local_credential c WHERE c.user_id = u.id);

INSERT INTO tenant_membership (identity_id, tenant_id, app_user_id)
SELECT u.identity_id, u.tenant_id, u.id FROM app_user u WHERE u.identity_id IS NOT NULL
ON CONFLICT DO NOTHING;

UPDATE tenant SET type = 'demo' WHERE name LIKE '%(Demo)%';

DROP TABLE local_credential;

-- ---------------------------------------------------------------------
-- B  Controls aus Katalogen und Anwendbarkeitsregeln
-- ---------------------------------------------------------------------
ALTER TABLE control
  ADD COLUMN origin text NOT NULL DEFAULT 'own' CHECK (origin IN ('catalog','own','ai')),
  ADD COLUMN source_requirement_id uuid REFERENCES requirement(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX control_source_requirement_uq ON control (tenant_id, source_requirement_id) WHERE source_requirement_id IS NOT NULL;

CREATE TABLE control_applicability_rule (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id            uuid NOT NULL REFERENCES tenant(id),
  control_id           uuid NOT NULL REFERENCES control(id) ON DELETE CASCADE,
  asset_group_id       uuid NOT NULL REFERENCES asset_group(id),
  asset_class_id       uuid REFERENCES asset_class(id),      -- NULL = alle Klassen der Gruppe
  min_protection_level smallint,                             -- gilt ab diesem Schutzbedarf (Maximum ueber alle Dimensionen)
  mode                 text NOT NULL DEFAULT 'suggest' CHECK (mode IN ('mandatory','suggest')),
  active               boolean NOT NULL DEFAULT true,
  notes                text,
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid
);
CREATE INDEX control_applicability_rule_group_idx ON control_applicability_rule (tenant_id, asset_group_id);
ALTER TABLE control_applicability_rule ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON control_applicability_rule FOR ALL USING (tenant_id = isms.current_tenant()) WITH CHECK (tenant_id = isms.current_tenant());
GRANT SELECT, INSERT, UPDATE, DELETE ON control_applicability_rule TO isms_app;
CREATE TRIGGER control_applicability_rule_touch BEFORE UPDATE ON control_applicability_rule FOR EACH ROW EXECUTE FUNCTION isms.tg_touch();
CREATE TRIGGER control_applicability_rule_audit AFTER INSERT OR UPDATE OR DELETE ON control_applicability_rule FOR EACH ROW EXECUTE FUNCTION isms.tg_audit();

ALTER TABLE control_implementation
  ADD COLUMN origin text NOT NULL DEFAULT 'manual' CHECK (origin IN ('manual','rule','inherited','ai')),
  ADD COLUMN rule_id uuid REFERENCES control_applicability_rule(id) ON DELETE SET NULL;

-- Hoechster wirksamer Schutzbedarf je Schutzobjekt (fuer Regeln mit Mindest-Schutzbedarf)
CREATE OR REPLACE VIEW v_asset_max_protection WITH (security_invoker = true) AS
SELECT a.tenant_id, a.id AS asset_id, max(p.effective_level) AS max_level
FROM asset a LEFT JOIN v_asset_protection_need p ON p.asset_id = a.id
GROUP BY a.tenant_id, a.id;

-- Abdeckung je Anforderung: Controls, Schutzobjekte mit Umsetzung, durchschnittlicher Erfuellungsgrad
CREATE OR REPLACE VIEW v_requirement_coverage WITH (security_invoker = true) AS
SELECT r.tenant_id, r.id AS requirement_id, r.framework_version_id,
       count(DISTINCT cr.control_id)::int                                              AS controls,
       count(DISTINCT ci.asset_id) FILTER (WHERE ci.status <> 'not_applicable')::int   AS assets,
       count(DISTINCT ci.asset_id) FILTER (WHERE ci.status = 'not_applicable')::int    AS assets_not_applicable,
       round(avg(coalesce(ci.fulfillment_pct,
             CASE ci.status WHEN 'implemented' THEN 100 WHEN 'partial' THEN 50 ELSE 0 END))
             FILTER (WHERE ci.status <> 'not_applicable'))                             AS avg_fulfillment
FROM requirement r
LEFT JOIN control_requirement cr ON cr.requirement_id = r.id
LEFT JOIN control c ON c.id = cr.control_id AND c.archived_at IS NULL
LEFT JOIN control_implementation ci ON ci.control_id = c.id
GROUP BY r.tenant_id, r.id, r.framework_version_id;

GRANT SELECT ON v_asset_max_protection, v_requirement_coverage TO isms_app;
