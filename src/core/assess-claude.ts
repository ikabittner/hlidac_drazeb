import Anthropic from '@anthropic-ai/sdk';
import { ASSESSMENT_SCHEMA, SYSTEM_PROMPT, buildUserPrompt, validateAssessment, type Assessment, type Assessor, type AssessInput, type AssessOutput } from './assess.js';

export const ASSESS_MODEL = 'claude-opus-5-5';

/** Posouzení přes Claude API. Klíč z ANTHROPIC_API_KEY (lokálně) nebo předaný (Worker). */
export class ClaudeAssessor implements Assessor {
  readonly name = `claude:${ASSESS_MODEL}`;
  private client: Anthropic;

  constructor(apiKey?: string) {
    this.client = new Anthropic(apiKey ? { apiKey } : {});
  }

  async assess(input: AssessInput): Promise<AssessOutput> {
    const response = await this.client.beta.messages.create({
      model: ASSESS_MODEL,
      max_tokens: 16000,
      thinking: { type: 'adaptive' },
      output_config: {
        effort: 'medium',
        format: { type: 'json_schema', schema: ASSESSMENT_SCHEMA as unknown as Record<string, unknown> },
      },
      // při odmítnutí bezpečnostním filtrem zkusí API doporučený záložní model
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: SYSTEM_PROMPT,
      messages: [{ role: 'user', content: buildUserPrompt(input) }],
    });

    if (response.stop_reason === 'refusal') throw new Error('Model posouzení odmítl.');
    if (response.stop_reason === 'max_tokens') throw new Error('Odpověď modelu se nevešla do limitu.');
    const text = response.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
    let parsed: Assessment;
    try {
      parsed = JSON.parse(text) as Assessment;
    } catch {
      throw new Error('Model nevrátil platný JSON.');
    }
    const { assessment, dropped } = validateAssessment(parsed, `${input.title}\n${input.description}`);
    return {
      assessment,
      droppedIssues: dropped,
      model: response.model,
      usage: { input_tokens: response.usage.input_tokens, output_tokens: response.usage.output_tokens },
    };
  }
}
