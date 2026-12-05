-- LUEG: anpassbare Risikomodelle (Grösse, Versionen, Farbe je Feld, Akzeptanzlinie) und mehrere Risikoanalysen (Risikosichten)
SET search_path = isms, public;

-- ---------------------------------------------------------------------
-- Risikomodell: Stufen mit Farbe, Farbe je Feld, akzeptable Felder (Akzeptanzlinie), Versionsbezug
-- ---------------------------------------------------------------------
ALTER TABLE risk_model
  ADD COLUMN description      text,
  ADD COLUMN level_defs       jsonb NOT NULL DEFAULT '[]',   -- [{"label":"tief","color":"#2f9e44"}, ...] von tief nach hoch
  ADD COLUMN cell_colors      jsonb NOT NULL DEFAULT '{}',   -- {"W,A": "#hex"} uebersteuert die Farbe der Stufe
  ADD COLUMN acceptable_cells jsonb,                         -- ["W,A", ...] akzeptable Felder; NULL = Score bis appetite_score
  ADD COLUMN base_model_id    uuid REFERENCES risk_model(id);

UPDATE risk_model SET level_defs = '[{"label":"tief","color":"#2f9e44"},{"label":"mittel","color":"#f59f00"},{"label":"hoch","color":"#f76707"},{"label":"sehr hoch","color":"#e03131"}]'
 WHERE level_defs = '[]';

-- ---------------------------------------------------------------------
-- Risikoanalyse (Risikosicht): unternehmensweit oder fachspezifisch (Produkt, Projekt, Applikation, Prozess)
-- Die bisherige risk_analysis bleibt die Bewertungsperiode (z.B. 2026) innerhalb einer Risikoanalyse.
-- ---------------------------------------------------------------------
CREATE TABLE risk_view (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenant(id),
  name            text NOT NULL,
  kind            text NOT NULL DEFAULT 'enterprise' CHECK (kind IN ('enterprise','product','project','application','process','other')),
  description     text,
  legal_entity_id uuid REFERENCES legal_entity(id),   -- leer = ganze Gruppe
  asset_id        uuid REFERENCES asset(id),          -- Bezug, z.B. Applikation oder Prozess
  risk_model_id   uuid NOT NULL REFERENCES risk_model(id),
  is_default      boolean NOT NULL DEFAULT false,     -- «Standard-Risikoanalyse» auf der Übersicht, genau eine je Mandant
  owner_id        uuid REFERENCES app_user(id),
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid,
  archived_at timestamptz
);
CREATE UNIQUE INDEX risk_view_default_uq ON risk_view (tenant_id) WHERE is_default AND archived_at IS NULL;
ALTER TABLE risk_view ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON risk_view FOR ALL USING (tenant_id = isms.current_tenant()) WITH CHECK (tenant_id = isms.current_tenant());
GRANT SELECT, INSERT, UPDATE, DELETE ON risk_view TO isms_app;
CREATE TRIGGER risk_view_audit AFTER INSERT OR UPDATE OR DELETE ON risk_view FOR EACH ROW EXECUTE FUNCTION isms.tg_audit();
CREATE TRIGGER risk_view_touch BEFORE UPDATE ON risk_view FOR EACH ROW EXECUTE FUNCTION isms.tg_touch();

ALTER TABLE risk          ADD COLUMN risk_view_id uuid REFERENCES risk_view(id);
ALTER TABLE risk_analysis ADD COLUMN risk_view_id uuid REFERENCES risk_view(id);

-- Bestehende Mandanten: eine unternehmensweite Standard-Risikoanalyse mit dem aktiven Modell
INSERT INTO risk_view (tenant_id, name, kind, risk_model_id, is_default)
SELECT t.id, 'Cyber-Risiken ' || t.name, 'enterprise',
       (SELECT m.id FROM risk_model m WHERE m.tenant_id = t.id ORDER BY m.status = 'active' DESC, m.version DESC LIMIT 1), true
  FROM tenant t WHERE EXISTS (SELECT 1 FROM risk_model m WHERE m.tenant_id = t.id);
UPDATE risk r          SET risk_view_id = v.id FROM risk_view v WHERE v.tenant_id = r.tenant_id AND v.is_default;
UPDATE risk_analysis a SET risk_view_id = v.id FROM risk_view v WHERE v.tenant_id = a.tenant_id AND v.is_default;

-- Ohne Angabe gehoeren neue Risiken und Perioden zur Standard-Risikoanalyse
CREATE FUNCTION isms.tg_default_risk_view() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.risk_view_id IS NULL THEN
    SELECT id INTO NEW.risk_view_id FROM isms.risk_view WHERE tenant_id = NEW.tenant_id AND is_default AND archived_at IS NULL;
  END IF;
  IF NEW.risk_view_id IS NULL THEN RAISE EXCEPTION 'Keine Risikoanalyse gewählt' USING ERRCODE = 'check_violation'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER risk_default_view BEFORE INSERT ON risk FOR EACH ROW EXECUTE FUNCTION isms.tg_default_risk_view();
CREATE TRIGGER risk_analysis_default_view BEFORE INSERT ON risk_analysis FOR EACH ROW EXECUTE FUNCTION isms.tg_default_risk_view();
CREATE INDEX risk_view_idx ON risk (risk_view_id);
CREATE INDEX risk_analysis_view_idx ON risk_analysis (risk_view_id, legal_entity_id);

-- Bisherige Perioden heissen neu «Bewertung <Jahr>» (die «Risikoanalyse» ist jetzt die übergeordnete Sicht)
UPDATE risk_analysis SET name = regexp_replace(name, '^Risikoanalyse ', 'Bewertung ') WHERE name LIKE 'Risikoanalyse %';
