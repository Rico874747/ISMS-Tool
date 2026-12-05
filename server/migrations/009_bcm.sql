-- LUEG: BCM-Werte an Schutzobjekten (MTPD, MBCO, RTO, RPO)
-- Prozesse geben die Anforderung vor (Soll), Plattformen liefern die Faehigkeit (Ist).
-- Das strengste Soll wird entlang der Abhaengigkeiten nach unten vererbt; Ist > Soll = Luecke.
SET search_path = isms, public;

-- Stufen, frei definierbar je Mandant (Zeitstufen fuer MTPD/RTO/RPO, Prozentstufen fuer MBCO)
CREATE TABLE bcm_level (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid NOT NULL REFERENCES tenant(id),
  kind       text NOT NULL CHECK (kind IN ('time','mbco')),
  label      text NOT NULL,
  value      numeric NOT NULL,          -- Stunden (time) bzw. Prozent (mbco)
  description text,
  sort_order smallint NOT NULL DEFAULT 0,
  UNIQUE (tenant_id, kind, label)
);

-- Welche Werte gelten fuer welche Schutzobjekt-Gruppe, als Soll (target) oder Ist (actual)
CREATE TABLE bcm_applicability (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL REFERENCES tenant(id),
  asset_group_id uuid NOT NULL REFERENCES asset_group(id) ON DELETE CASCADE,
  parameter      text NOT NULL CHECK (parameter IN ('mtpd','mbco','rto','rpo')),
  role           text NOT NULL CHECK (role IN ('target','actual')),
  UNIQUE (asset_group_id, parameter)
);

-- Werte je Schutzobjekt: eigener Wert (Soll oder Ist je Gruppe) und begruendete Abweichung vom vererbten Soll
CREATE TABLE asset_bcm (
  tenant_id         uuid NOT NULL REFERENCES tenant(id),
  asset_id          uuid NOT NULL REFERENCES asset(id) ON DELETE CASCADE,
  parameter         text NOT NULL CHECK (parameter IN ('mtpd','mbco','rto','rpo')),
  level_id          uuid REFERENCES bcm_level(id),
  target_override_level_id uuid REFERENCES bcm_level(id),
  override_reason   text,
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid,
  PRIMARY KEY (asset_id, parameter),
  CHECK (target_override_level_id IS NULL OR coalesce(trim(override_reason), '') <> '')
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['bcm_level','bcm_applicability','asset_bcm'] LOOP
    EXECUTE format('ALTER TABLE isms.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON isms.%I FOR ALL USING (tenant_id = isms.current_tenant()) WITH CHECK (tenant_id = isms.current_tenant())', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON isms.%I TO isms_app', t);
    EXECUTE format('CREATE TRIGGER %I AFTER INSERT OR UPDATE OR DELETE ON isms.%I FOR EACH ROW EXECUTE FUNCTION isms.tg_audit()', t || '_audit', t);
  END LOOP;
END $$;
CREATE TRIGGER asset_bcm_touch BEFORE UPDATE ON asset_bcm FOR EACH ROW EXECUTE FUNCTION isms.tg_touch();

-- Standard fuer bestehende Mandanten
CREATE FUNCTION isms.seed_bcm_defaults(t uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM isms.bcm_level WHERE tenant_id = t) THEN
    INSERT INTO isms.bcm_level (tenant_id, kind, label, value, sort_order) VALUES
      (t,'time','1 Stunde',1,1),(t,'time','4 Stunden',4,2),(t,'time','8 Stunden',8,3),(t,'time','24 Stunden',24,4),
      (t,'time','72 Stunden',72,5),(t,'time','1 Woche',168,6),(t,'time','2 Wochen',336,7),(t,'time','1 Monat',720,8),
      (t,'mbco','25 % (Notbetrieb)',25,1),(t,'mbco','50 % (eingeschränkt)',50,2),(t,'mbco','75 % (weitgehend)',75,3),(t,'mbco','100 % (voll)',100,4);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM isms.bcm_applicability WHERE tenant_id = t) THEN
    INSERT INTO isms.bcm_applicability (tenant_id, asset_group_id, parameter, role)
    SELECT t, g.id, x.p, x.r FROM isms.asset_group g
      JOIN (VALUES ('process','mtpd','target'),('process','mbco','target'),('process','rto','target'),('process','rpo','target'),
                   ('information','rpo','target'),
                   ('application','rto','actual'),('application','rpo','actual'),
                   ('system','rto','actual'),('system','rpo','actual'),
                   ('infrastructure','rto','actual')) x(code, p, r) ON x.code = g.code
     WHERE g.tenant_id = t;
  END IF;
END $$;
SELECT isms.seed_bcm_defaults(id) FROM tenant WHERE EXISTS (SELECT 1 FROM asset_group g WHERE g.tenant_id = tenant.id);

-- Bisherige Zusatzfelder RTO/RPO (Stunden) in Stufen uebernehmen (naechste Stufe, die den Wert abdeckt) und entfernen
INSERT INTO asset_bcm (tenant_id, asset_id, parameter, level_id)
SELECT a.tenant_id, a.id, p.parameter,
       (SELECT l.id FROM bcm_level l WHERE l.tenant_id = a.tenant_id AND l.kind = 'time' AND l.value >= (a.custom_fields->>p.key)::numeric ORDER BY l.value LIMIT 1)
  FROM asset a JOIN (VALUES ('rto','rto_hours'),('rpo','rpo_hours')) p(parameter, key) ON a.custom_fields ? p.key
 WHERE (a.custom_fields->>p.key) ~ '^[0-9.]+$'
ON CONFLICT DO NOTHING;
UPDATE asset SET custom_fields = custom_fields - 'rto_hours' - 'rpo_hours' WHERE custom_fields ?| ARRAY['rto_hours','rpo_hours'];
DELETE FROM asset_field_definition WHERE key IN ('rto_hours','rpo_hours');
