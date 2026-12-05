-- LUEG: Reifegrad-Bewertung in Interviews (z.B. IKT-Minimalstandard, Assessment-Methode des BACS)
SET search_path = isms, public;

-- Bewertungsart: Erfuellungsgrad in % (bisher) oder Reifegrad Tier 0-4 / n/a
ALTER TABLE checklist ADD COLUMN scale text NOT NULL DEFAULT 'fulfillment' CHECK (scale IN ('fulfillment','maturity'));
ALTER TABLE interview ADD COLUMN scale text NOT NULL DEFAULT 'fulfillment' CHECK (scale IN ('fulfillment','maturity'));
-- Soll-Wert: Vorgabe fuer alle Kategorien und Abweichungen je Kategorie (Anforderungs-Code -> Wert)
ALTER TABLE interview ADD COLUMN maturity_target numeric(3,2) NOT NULL DEFAULT 2.6 CHECK (maturity_target BETWEEN 0 AND 4);
ALTER TABLE interview ADD COLUMN maturity_targets jsonb NOT NULL DEFAULT '{}';

ALTER TABLE interview_answer ADD COLUMN maturity smallint CHECK (maturity BETWEEN 0 AND 4);
ALTER TABLE interview_answer ADD COLUMN not_applicable boolean NOT NULL DEFAULT false;
ALTER TABLE interview_answer ADD CONSTRAINT interview_answer_maturity_na CHECK (NOT (not_applicable AND maturity IS NOT NULL));
