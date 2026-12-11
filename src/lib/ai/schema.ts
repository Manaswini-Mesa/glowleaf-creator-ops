import { z } from 'zod';

export const INTENTS = [
  'ACCEPTANCE',
  'COUNTEROFFER',
  'REJECTION',
  'UNCLEAR_RESPONSE',
  'EXCLUSIVITY_REQUEST',
  'AD_USAGE_REQUEST',
  'OTHER_CONDITIONS',
  'OPT_OUT',
] as const;
// NO_RESPONSE is a system event (timer), never an AI classification.

const fee = z.number().positive().max(100_000_000).nullable();

export const InterpretationSchema = z
  .object({
    intent: z.enum(INTENTS),
    proposed_fee: fee,
    accepted_fee: fee,
    explicit_acceptance: z.boolean(),
    exclusivity_requested: z.boolean(),
    ad_usage_requested: z.boolean(),
    opt_out: z.boolean(),
    other_conditions: z.array(z.string().max(300)).max(10),
    clarification_required: z.boolean(),
    confidence: z.number().min(0).max(1),
    explanation: z.string().max(600).default(''),
  })
  .strict();
export type Interpretation = z.infer<typeof InterpretationSchema>;

/** Gemini responseSchema (OpenAPI subset) mirroring the Zod schema. */
export const GEMINI_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    intent: { type: 'STRING', enum: [...INTENTS] },
    proposed_fee: { type: 'NUMBER', nullable: true, description: 'Fee in INR the creator asks for, only if they state a number' },
    accepted_fee: { type: 'NUMBER', nullable: true, description: 'Fee in INR the creator explicitly says yes to, if they state a number' },
    explicit_acceptance: { type: 'BOOLEAN', description: 'True only if the creator clearly says yes to doing the collaboration at a fee' },
    exclusivity_requested: { type: 'BOOLEAN' },
    ad_usage_requested: { type: 'BOOLEAN' },
    opt_out: { type: 'BOOLEAN' },
    other_conditions: { type: 'ARRAY', items: { type: 'STRING' } },
    clarification_required: { type: 'BOOLEAN' },
    confidence: { type: 'NUMBER' },
    explanation: { type: 'STRING' },
  },
  required: [
    'intent', 'proposed_fee', 'accepted_fee', 'explicit_acceptance', 'exclusivity_requested', 'ad_usage_requested',
    'opt_out', 'other_conditions', 'clarification_required', 'confidence', 'explanation',
  ],
};

export interface InterpretContext {
  creatorName: string;
  campaign: string;
  deliverables: string;
  currentOfferFee: number;
  offerKind: string;
  lastBrandMessage: string | null;
  approvedConditions: string[];
}

export type InterpretResult =
  | { ok: true; source: 'gemini' | 'heuristic' | 'mock'; result: Interpretation; warnings: string[]; raw?: string; model?: string }
  | { ok: false; source: 'gemini' | 'heuristic' | 'mock'; error: string; raw?: string; model?: string; transient?: boolean };
