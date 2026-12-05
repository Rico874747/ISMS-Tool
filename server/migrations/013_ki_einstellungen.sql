-- LUEG: KI direkt in der Anwendung einstellen
-- Verbindungen gelten plattformweit (Anbieter, Modell, verschluesselter Schluessel); je Mandant: KI an/aus, Verbindung, nur lokale Modelle
SET search_path = isms, public;

CREATE TABLE ai_connection (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name              text NOT NULL UNIQUE,
  adapter_type      text NOT NULL CHECK (adapter_type IN ('anthropic','openai_compatible')),
  base_url          text,                                   -- nur openai_compatible (z.B. Ollama, vLLM, Azure OpenAI)
  model             text NOT NULL,
  api_key_enc       text,                                   -- AES-256-GCM, nie im Klartext und nie an den Browser
  api_key_hint      text,                                   -- letzte 4 Zeichen zur Wiedererkennung
  hosting           text NOT NULL DEFAULT 'external' CHECK (hosting IN ('external','local')),
  is_default        boolean NOT NULL DEFAULT false,
  enabled           boolean NOT NULL DEFAULT true,
  last_test_at      timestamptz,
  last_test_ok      boolean,
  last_test_message text,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  updated_by        text
);
CREATE UNIQUE INDEX ai_connection_one_default ON ai_connection ((true)) WHERE is_default;
REVOKE ALL ON ai_connection FROM isms_app;   -- nur ueber Plattformrechte (Schluessel)

-- Einstellung je Mandant (Datenrichtlinie)
CREATE TABLE tenant_ai_setting (
  tenant_id      uuid PRIMARY KEY REFERENCES tenant(id),
  mode           text NOT NULL DEFAULT 'default' CHECK (mode IN ('default','connection','off')),
  connection_id  uuid REFERENCES ai_connection(id) ON DELETE SET NULL,
  local_only     boolean NOT NULL DEFAULT false,          -- nur lokal betriebene Modelle (keine Daten nach aussen)
  note           text,
  updated_at     timestamptz NOT NULL DEFAULT now(),
  updated_by     uuid
);
ALTER TABLE tenant_ai_setting ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON tenant_ai_setting FOR ALL USING (tenant_id = isms.current_tenant()) WITH CHECK (tenant_id = isms.current_tenant());
GRANT SELECT, INSERT, UPDATE, DELETE ON tenant_ai_setting TO isms_app;
CREATE TRIGGER tenant_ai_setting_audit AFTER INSERT OR UPDATE OR DELETE ON tenant_ai_setting FOR EACH ROW EXECUTE FUNCTION isms.tg_audit();
