import type { Interpretation } from '../ai/schema';
import type { ConditionType, EscalationType, OfferKind } from '../types';

/**
 * Deterministic negotiation rules (A–J). Pure function: no I/O, no AI.
 * The AI's structured output is an INPUT; fee limits come only from the
 * invitation's frozen snapshots and can never be changed by a creator message.
 */
export interface NegotiationState {
  standardFee: number;
  maxFee: number;
  offerFee: number;
  offerKind: OfferKind;
  maxCounterSent: boolean;
  clarificationCount: number;
  maxClarifications: number;
  negotiationAttempts: number;
  maxRounds: number;
  approvedConditions: string[];
}

export type Decision =
  | { kind: 'CONFIRM'; rule: string; agreedFee: number; explanation: string }
  | { kind: 'AGREE_COUNTER'; rule: 'B'; fee: number; requestedFee: number; explanation: string }
  | { kind: 'MAX_COUNTER'; rule: 'C'; fee: number; requestedFee: number; explanation: string }
  | { kind: 'DECLINE'; rule: string; reason: 'REJECTED' | 'ABOVE_MAX_AFTER_COUNTER' | 'UNCLEAR_AFTER_CLARIFICATION'; requestedFee: number | null; explanation: string }
  | { kind: 'CLARIFY'; rule: 'I'; explanation: string }
  | { kind: 'ESCALATE'; rule: string; type: EscalationType; conditions: string[]; proposedFee: number | null; explanation: string }
  | { kind: 'OPT_OUT'; rule: 'J'; explanation: string };

const CONDITION_LABEL: Record<ConditionType, string> = {
  EXCLUSIVITY: 'Exclusivity',
  AD_USAGE: 'Advertising / paid usage rights',
  OTHER_CONDITIONS: 'Other material condition',
};

export function decide(s: NegotiationState, r: Interpretation | null): Decision {
  const d = decideInner(s, r);
  // Final guard: nothing that commits money may exceed the approved maximum.
  if ((d.kind === 'CONFIRM' && d.agreedFee > s.maxFee) || ((d.kind === 'AGREE_COUNTER' || d.kind === 'MAX_COUNTER') && d.fee > s.maxFee)) {
    return { kind: 'ESCALATE', rule: 'GUARD', type: 'INTERPRETATION_FAILED', conditions: [], proposedFee: null, explanation: 'Safety guard: a decision above the approved maximum was blocked.' };
  }
  return d;
}

function decideInner(s: NegotiationState, r: Interpretation | null): Decision {
  if (!r) {
    return {
      kind: 'ESCALATE', rule: 'SAFE', type: 'INTERPRETATION_FAILED', conditions: [], proposedFee: null,
      explanation: 'The reply could not be interpreted reliably, so nothing was agreed automatically. A manager needs to read it.',
    };
  }

  // Rule J: opt-out overrides everything.
  if (r.opt_out || r.intent === 'OPT_OUT') return { kind: 'OPT_OUT', rule: 'J', explanation: 'Creator asked not to be emailed again.' };

  // Rules E, F, G: material conditions go to the manager, untouched.
  const conds: { type: ConditionType; text: string }[] = [];
  if (r.exclusivity_requested && !s.approvedConditions.includes('EXCLUSIVITY')) conds.push({ type: 'EXCLUSIVITY', text: CONDITION_LABEL.EXCLUSIVITY });
  if (r.ad_usage_requested && !s.approvedConditions.includes('AD_USAGE')) conds.push({ type: 'AD_USAGE', text: CONDITION_LABEL.AD_USAGE });
  if (r.other_conditions.length && !s.approvedConditions.includes('OTHER_CONDITIONS')) {
    for (const c of r.other_conditions) conds.push({ type: 'OTHER_CONDITIONS', text: c });
  } else if (r.intent === 'OTHER_CONDITIONS' && !s.approvedConditions.includes('OTHER_CONDITIONS')) {
    conds.push({ type: 'OTHER_CONDITIONS', text: CONDITION_LABEL.OTHER_CONDITIONS });
  }
  if (conds.length) {
    const rule = conds[0].type === 'EXCLUSIVITY' ? 'E' : conds[0].type === 'AD_USAGE' ? 'F' : 'G';
    return {
      kind: 'ESCALATE', rule, type: conds[0].type, conditions: conds.map((c) => c.text),
      proposedFee: r.proposed_fee ?? r.accepted_fee ?? null,
      explanation: `Creator raised ${conds.map((c) => c.text.toLowerCase()).join(', ')}. Not covered by the brief, so neither accepted nor rejected.`,
    };
  }

  // Rule H: clear rejection.
  if (r.intent === 'REJECTION') {
    const afterCounter = s.offerKind === 'MAX_COUNTER';
    return {
      kind: 'DECLINE', rule: afterCounter ? 'C' : 'H', reason: 'REJECTED', requestedFee: r.proposed_fee,
      explanation: afterCounter ? 'Creator rejected the maximum counteroffer.' : 'Creator declined the collaboration.',
    };
  }

  const acceptIntents = ['ACCEPTANCE', 'EXCLUSIVITY_REQUEST', 'AD_USAGE_REQUEST', 'OTHER_CONDITIONS'];
  const accepted = r.explicit_acceptance && acceptIntents.includes(r.intent);
  let fee: number | null = r.proposed_fee;

  if (accepted) {
    const af = r.accepted_fee ?? (r.proposed_fee == null ? s.offerFee : null);
    if (af != null && Math.abs(af - s.offerFee) < 0.01) {
      const rule = s.offerKind === 'STANDARD' ? 'A' : s.offerKind === 'MAX_COUNTER' ? 'C' : s.offerKind === 'AGREED_COUNTER' ? 'B' : 'MANAGER';
      return { kind: 'CONFIRM', rule, agreedFee: s.offerFee, explanation: `Creator clearly accepted the offered fee of ${s.offerFee}.` };
    }
    // "Yes" to a different number: treat that number as their ask.
    fee = af ?? r.proposed_fee;
  }

  if (fee != null && (r.intent === 'COUNTEROFFER' || accepted)) {
    if (fee < s.standardFee) {
      return {
        kind: 'ESCALATE', rule: 'D', type: 'LOWER_FEE', conditions: [], proposedFee: fee,
        explanation: `Creator proposed ${fee}, below the standard fee of ${s.standardFee}. No rule covers a lower fee, so the manager decides.`,
      };
    }
    if (fee <= s.maxFee) {
      if (s.negotiationAttempts >= s.maxRounds) {
        return {
          kind: 'ESCALATE', rule: 'LIMIT', type: 'NEGOTIATION_LIMIT', conditions: [], proposedFee: fee,
          explanation: `Negotiation reached ${s.negotiationAttempts} rounds without a clear yes. Manager review required.`,
        };
      }
      return {
        kind: 'AGREE_COUNTER', rule: 'B', fee, requestedFee: fee,
        explanation: `Requested ${fee} is within the approved maximum of ${s.maxFee}. Brand agrees and asks the creator to confirm; not confirmed until they say yes.`,
      };
    }
    if (!s.maxCounterSent) {
      return {
        kind: 'MAX_COUNTER', rule: 'C', fee: s.maxFee, requestedFee: fee,
        explanation: `Requested ${fee} exceeds the approved maximum of ${s.maxFee}. One counteroffer at exactly ${s.maxFee}.`,
      };
    }
    return {
      kind: 'DECLINE', rule: 'C', reason: 'ABOVE_MAX_AFTER_COUNTER', requestedFee: fee,
      explanation: `Creator still wants ${fee} after the one counteroffer at the maximum (${s.maxFee}). Polite no.`,
    };
  }

  // Rule I: unclear → one clarification, then treat as a no.
  if (s.clarificationCount < s.maxClarifications) {
    return { kind: 'CLARIFY', rule: 'I', explanation: r.explanation || 'Reply did not clearly accept, counter or decline.' };
  }
  return {
    kind: 'DECLINE', rule: 'I', reason: 'UNCLEAR_AFTER_CLARIFICATION', requestedFee: null,
    explanation: 'Reply was still unclear after the one clarification request, so it is treated as a no.',
  };
}
