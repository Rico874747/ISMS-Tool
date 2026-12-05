import Anthropic from '@anthropic-ai/sdk';
import { config } from '../config.js';
import { withAdmin } from '../db.js';
import { decryptSecret } from './secret.js';

/**
 * Modellneutrale KI-Schnittstelle. Die Fachlogik kennt nur dieses Interface.
 * Neue Anbieter = neuer Adapter. Jede Antwort folgt einem JSON-Schema.
 */
export interface AiResult<T> { data: T; inputTokens?: number; outputTokens?: number; model: string }

export interface AiProvider {
  name: string;
  model: string;
  generateJson<T>(opts: { system: string; user: string; schema: Record<string, unknown>; maxTokens?: number }): Promise<AiResult<T>>;
  listModels(): Promise<string[]>;
}

/** Anthropic Claude (Prototyp-Standard). Schluessel aus der Verbindung, sonst aus ANTHROPIC_API_KEY. */
class AnthropicProvider implements AiProvider {
  name = 'anthropic';
  private client: Anthropic;
  constructor(public model: string, apiKey?: string | null) {
    this.client = apiKey ? new Anthropic({ apiKey }) : new Anthropic();
  }

  async listModels() {
    const out: string[] = [];
    for await (const m of this.client.models.list({ limit: 100 })) out.push(m.id);
    return out;
  }

  async generateJson<T>({ system, user, schema, maxTokens = 16000 }: { system: string; user: string; schema: Record<string, unknown>; maxTokens?: number }) {
    const response = await this.client.beta.messages.create({
      model: this.model,
      max_tokens: maxTokens,
      system,
      messages: [{ role: 'user', content: user }],
      output_config: { effort: 'medium', format: { type: 'json_schema', schema } },
      // Bei einer Ablehnung durch Sicherheitsfilter uebernimmt automatisch ein Ersatzmodell
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
    });
    if (response.stop_reason === 'refusal') throw new Error('Die KI hat die Anfrage abgelehnt');
    if (response.stop_reason === 'max_tokens') throw new Error('Die KI-Antwort war zu lang und wurde abgeschnitten');
    const text = response.content.filter((b) => b.type === 'text').map((b) => (b as { text: string }).text).join('');
    return { data: JSON.parse(text) as T, inputTokens: response.usage.input_tokens, outputTokens: response.usage.output_tokens, model: response.model };
  }
}

/**
 * Generischer Adapter fuer OpenAI-kompatible Schnittstellen:
 * lokale Modelle (Ollama, vLLM, LM Studio), Azure OpenAI, Mistral u.a.
 */
class OpenAiCompatibleProvider implements AiProvider {
  name = 'openai_compatible';
  constructor(public model: string, private baseUrl: string, private apiKey: string) {}

  async listModels() {
    const res = await fetch(`${this.baseUrl.replace(/\/$/, '')}/models`, { headers: this.apiKey ? { Authorization: `Bearer ${this.apiKey}` } : {} });
    if (!res.ok) throw new Error(`KI-Dienst antwortet mit ${res.status}`);
    const body = await res.json() as { data?: { id: string }[] };
    return (body.data ?? []).map((m) => m.id);
  }

  async generateJson<T>({ system, user, schema, maxTokens = 8000 }: { system: string; user: string; schema: Record<string, unknown>; maxTokens?: number }) {
    const res = await fetch(`${this.baseUrl.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(this.apiKey ? { Authorization: `Bearer ${this.apiKey}` } : {}) },
      body: JSON.stringify({
        model: this.model,
        max_tokens: maxTokens,
        messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
        response_format: { type: 'json_schema', json_schema: { name: 'antwort', schema, strict: true } },
      }),
    });
    if (!res.ok) throw new Error(`KI-Dienst antwortet mit ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const body = await res.json() as { choices: { message: { content: string } }[]; usage?: { prompt_tokens: number; completion_tokens: number } };
    return { data: JSON.parse(body.choices[0].message.content) as T, inputTokens: body.usage?.prompt_tokens, outputTokens: body.usage?.completion_tokens, model: this.model };
  }
}

export interface ConnectionRow { id: string; name: string; adapter_type: string; base_url: string | null; model: string; api_key_enc: string | null; hosting: string; enabled: boolean }

/** Adapter fuer eine gespeicherte Verbindung */
export function providerFor(c: ConnectionRow): AiProvider {
  const key = decryptSecret(c.api_key_enc);
  if (c.api_key_enc && !key) throw new Error('Der gespeicherte API-Schlüssel kann nicht entschlüsselt werden (SESSION_SECRET geändert?). Bitte neu erfassen.');
  if (c.adapter_type === 'anthropic') {
    if (!key) throw new Error('Für Anthropic ist ein API-Schlüssel nötig');
    return new AnthropicProvider(c.model, key);
  }
  if (!c.base_url) throw new Error('Adresse (Base URL) fehlt');
  return new OpenAiCompatibleProvider(c.model, c.base_url, key ?? '');
}

/** KI aus der Datei .env (Rueckfall, solange in der Anwendung keine Verbindung erfasst ist) */
export function envProvider(): AiProvider | null {
  switch (config.ai.provider) {
    case 'anthropic': return new AnthropicProvider(config.ai.model);
    case 'openai_compatible': return config.ai.baseUrl ? new OpenAiCompatibleProvider(config.ai.model, config.ai.baseUrl, config.ai.apiKey) : null;
    default: return null;
  }
}

export interface Resolved { provider: AiProvider | null; source: 'connection' | 'env' | 'none'; connection?: { id: string; name: string; hosting: string } | null; reason?: string }

/** KI fuer einen Mandanten: Einstellung des Mandanten, sonst Standardverbindung, sonst .env */
export async function resolveProvider(tenantId: string): Promise<Resolved> {
  const { setting, connections } = await withAdmin(async (db) => ({
    setting: (await db.query(`SELECT * FROM isms.tenant_ai_setting WHERE tenant_id = $1`, [tenantId])).rows[0] ?? null,
    connections: (await db.query(`SELECT * FROM isms.ai_connection`)).rows as (ConnectionRow & { is_default: boolean })[],
  }));
  if (setting?.mode === 'off') return { provider: null, source: 'none', reason: 'KI ist für diesen Mandanten ausgeschaltet (Verwaltung › KI).' };
  let conn: (ConnectionRow & { is_default: boolean }) | undefined;
  if (setting?.mode === 'connection') {
    conn = connections.find((c) => c.id === setting.connection_id);
    if (!conn) return { provider: null, source: 'none', reason: 'Die für diesen Mandanten gewählte KI-Verbindung gibt es nicht mehr (Verwaltung › KI).' };
  } else conn = connections.find((c) => c.is_default);
  if (!conn) {
    if (connections.length) return { provider: null, source: 'none', reason: 'Keine Standardverbindung festgelegt (Verwaltung › KI).' };
    if (setting?.local_only && config.ai.provider !== 'openai_compatible') return { provider: null, source: 'none', reason: 'Für diesen Mandanten sind nur lokale Modelle erlaubt.' };
    const p = envProvider();
    return p ? { provider: p, source: 'env' } : { provider: null, source: 'none', reason: 'Keine KI eingerichtet (Verwaltung › KI).' };
  }
  const info = { id: conn.id, name: conn.name, hosting: conn.hosting };
  if (!conn.enabled) return { provider: null, source: 'none', connection: info, reason: `Die KI-Verbindung «${conn.name}» ist deaktiviert.` };
  if (setting?.local_only && conn.hosting !== 'local') return { provider: null, source: 'none', connection: info, reason: `Für diesen Mandanten sind nur lokale Modelle erlaubt; «${conn.name}» ist ein externer Dienst.` };
  try {
    return { provider: providerFor(conn), source: 'connection', connection: info };
  } catch (e) {
    return { provider: null, source: 'none', connection: info, reason: (e as Error).message };
  }
}
