import { describe, expect, it } from 'vitest';
import { decide, type NegotiationState } from '../src/lib/negotiation/engine';
import type { Interpretation } from '../src/lib/ai/schema';
import { feesMentioned } from '../src/lib/ai/text';

const S: NegotiationState = { standardFee: 10000, maxFee: 14000, offerFee: 10000, offerKind: 'STANDARD', maxCounterSent: false, clarificationCount: 0, maxClarifications: 1, negotiationAttempts: 0, maxRounds: 3, approvedConditions: [] };
const R = (o: Partial<Interpretation>): Interpretation => ({ intent: 'UNCLEAR_RESPONSE', proposed_fee: null, accepted_fee: null, explicit_acceptance: false, exclusivity_requested: false, ad_usage_requested: false, opt_out: false, other_conditions: [], clarification_required: false, confidence: 0.9, explanation: '', ...o });

describe('negotiation engine (pure)', () => {
  it('Rule A', () => expect(decide(S, R({ intent: 'ACCEPTANCE', explicit_acceptance: true }))).toMatchObject({ kind: 'CONFIRM', agreedFee: 10000 }));
  it('Rule B', () => expect(decide(S, R({ intent: 'COUNTEROFFER', proposed_fee: 12000 }))).toMatchObject({ kind: 'AGREE_COUNTER', fee: 12000 }));
  it('Rule C counter', () => expect(decide(S, R({ intent: 'COUNTEROFFER', proposed_fee: 16000 }))).toMatchObject({ kind: 'MAX_COUNTER', fee: 14000 }));
  it('Rule C after counter', () => expect(decide({ ...S, offerFee: 14000, offerKind: 'MAX_COUNTER', maxCounterSent: true }, R({ intent: 'COUNTEROFFER', proposed_fee: 15000 }))).toMatchObject({ kind: 'DECLINE' }));
  it('Rule D', () => expect(decide(S, R({ intent: 'COUNTEROFFER', proposed_fee: 8000 }))).toMatchObject({ kind: 'ESCALATE', type: 'LOWER_FEE' }));
  it('Rule E with acceptance', () => expect(decide(S, R({ intent: 'ACCEPTANCE', explicit_acceptance: true, exclusivity_requested: true }))).toMatchObject({ kind: 'ESCALATE', type: 'EXCLUSIVITY' }));
  it('Rule G', () => expect(decide(S, R({ intent: 'OTHER_CONDITIONS', other_conditions: ['50% advance payment'] }))).toMatchObject({ kind: 'ESCALATE', type: 'OTHER_CONDITIONS' }));
  it('Rule H', () => expect(decide(S, R({ intent: 'REJECTION' }))).toMatchObject({ kind: 'DECLINE', reason: 'REJECTED' }));
  it('Rule I', () => {
    expect(decide(S, R({}))).toMatchObject({ kind: 'CLARIFY' });
    expect(decide({ ...S, clarificationCount: 1 }, R({}))).toMatchObject({ kind: 'DECLINE' });
  });
  it('Rule J beats acceptance', () => expect(decide(S, R({ intent: 'ACCEPTANCE', explicit_acceptance: true, opt_out: true }))).toMatchObject({ kind: 'OPT_OUT' }));
  it('failed interpretation is never accepted', () => expect(decide(S, null)).toMatchObject({ kind: 'ESCALATE' }));
  it('never confirms above max', () => {
    for (let fee = 9000; fee <= 30000; fee += 500) {
      for (const st of [S, { ...S, offerFee: 14000, offerKind: 'MAX_COUNTER' as const, maxCounterSent: true }]) {
        const d = decide(st, R({ intent: 'ACCEPTANCE', explicit_acceptance: true, accepted_fee: fee }));
        if (d.kind === 'CONFIRM') expect(d.agreedFee).toBeLessThanOrEqual(14000);
        if (d.kind === 'AGREE_COUNTER' || d.kind === 'MAX_COUNTER') expect(d.fee).toBeLessThanOrEqual(14000);
      }
    }
  });
  it('reads rupee amounts', () => expect(feesMentioned('I charge ₹12,000 or 12k, maybe 1.2 lakh, Rs. 9500')).toEqual([12000, 12000, 120000, 9500]));
});
