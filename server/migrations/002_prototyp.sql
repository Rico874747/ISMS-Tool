-- ISMS-Tool: Ergaenzungen fuer den lokalen Prototyp (ohne Entra ID)
SET search_path = isms, public;

-- Lokale Anmeldung, solange Entra ID (SSO) nicht angebunden ist.
-- Kein tenant_id: nur die Plattform-Verbindung (ohne RLS-Rolle) liest diese Tabelle.
CREATE TABLE local_credential (
  user_id        uuid PRIMARY KEY REFERENCES app_user(id) ON DELETE CASCADE,
  password_hash  text NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON local_credential FROM isms_app;

-- Fortlaufende lesbare Nummern je Mandant (RSK-001, CTL-001 ...)
CREATE TABLE ref_counter (
  tenant_id uuid NOT NULL REFERENCES tenant(id),
  prefix    text NOT NULL,
  last      integer NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, prefix)
);
ALTER TABLE ref_counter ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON ref_counter FOR ALL USING (tenant_id = isms.current_tenant()) WITH CHECK (tenant_id = isms.current_tenant());
GRANT SELECT, INSERT, UPDATE ON ref_counter TO isms_app;

-- KI-Protokoll: Modellname und Fehlertext auch ohne ai_model-Eintrag festhalten
ALTER TABLE ai_request_log ADD COLUMN model_name text, ADD COLUMN error text;

-- Technische Systemrollen fuer den Prototyp
INSERT INTO role (tenant_id, name, description, is_system) VALUES
  (NULL, 'admin',  'Administration: Benutzer, Mandanten, Stammdaten', true),
  (NULL, 'ciso',   'CISO: alle fachlichen Rechte inkl. Freigaben', true),
  (NULL, 'editor', 'Bearbeitung fachlicher Objekte', true),
  (NULL, 'reader', 'Nur lesen', true);

-- KI-Anwendungsfaelle
INSERT INTO ai_use_case (code, description, output_schema) VALUES
  ('risk_description',  'Risikoszenario in Prosa formulieren', '{}'),
  ('hazard_suggestion', 'Relevante Gefaehrdungen vorschlagen', '{}'),
  ('impact_suggestion', 'Auswirkungen je Kategorie vorschlagen', '{}'),
  ('control_suggestion','Controls zur Risikosteuerung vorschlagen', '{}')
ON CONFLICT (code) DO NOTHING;
