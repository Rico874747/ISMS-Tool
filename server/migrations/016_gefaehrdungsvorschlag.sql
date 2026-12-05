-- LUEG: Gefaehrdungs-Vorschlaege fuer alle Kataloge ohne KI (Verknuepfung, Referenz im Text, Schluesselwoerter)
SET search_path = isms, public;
ALTER TABLE control_hazard DROP CONSTRAINT control_hazard_origin_check;
ALTER TABLE control_hazard ADD CONSTRAINT control_hazard_origin_check CHECK (origin IN ('best_practice','keyword','ai','manual'));
ALTER TABLE control_hazard ADD COLUMN basis text;   -- Herkunft des Vorschlags, z.B. «ISO 27002 5.9 über Verknüpfung», «Stichwort: Backup»
