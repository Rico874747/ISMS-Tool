import Anthropic from '@anthropic-ai/sdk';
import { config } from '../config.js';

/**
 * Modellneutrale KI-Schnittstelle. Die Fachlogik kennt nur dieses Interface.
 * Neue Anbieter = neuer Adapter. Jede Antwort folgt einem JSON-Schema.
 */
export interface AiResult<T> { data: T; inputTokens?: number; outputTokens?: number; model: string }

export interface AiProvider {
  name: string;
  model: string;
  generateJson<T>(opts: { system: string; user: string; schema: Record<string, unknown>; maxTokens?: number }): Promise<AiResult<T>>;
}

/** Anthropic Claude (Prototyp-Standard). Schluessel aus ANTHROPIC_API_KEY. */
class AnthropicProvider implements AiProvider {
  name = 'anthropic';
  private client = new Anthropic();
  constructor(public model: string) {}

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

export function getProvider(): AiProvider | null {
  switch (config.ai.provider) {
    case 'anthropic': return new AnthropicProvider(config.ai.model);
    case 'openai_compatible': return config.ai.baseUrl ? new OpenAiCompatibleProvider(config.ai.model, config.ai.baseUrl, config.ai.apiKey) : null;
    default: return null;
  }
}
