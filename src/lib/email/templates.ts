import { inr, longDate, plainFee } from '../format';

export interface TemplateInvite {
  invite_id: string;
  creatorName: string;
  campaign: string;
  deliverables: string;
  post_deadline: string;
}
const first = (name: string) => name.trim().split(/\s+/)[0] || name;
export const subjectFor = (inviteId: string) => `[${inviteId}] Glowleaf Creator Collaboration`;
export const replySubject = (inviteId: string) => `Re: ${subjectFor(inviteId)}`;

export function initialEmail(i: TemplateInvite, fee: number, signature: string) {
  return {
    subject: subjectFor(i.invite_id),
    body: `Hi ${first(i.creatorName)},

We're reaching out from Glowleaf regarding our upcoming ${i.campaign}.

We would love to collaborate with you on this campaign.

Campaign: ${i.campaign}
Deliverables: ${i.deliverables}
Posting deadline: ${longDate(i.post_deadline)}
Proposed collaboration fee: ${inr(fee)}

Please let us know if you are happy to proceed at this fee. If you have a different fee expectation, feel free to share it with us.

Looking forward to hearing from you.

${signature}`,
  };
}

export function reminderEmail(i: TemplateInvite, fee: number, signature: string) {
  return {
    subject: replySubject(i.invite_id),
    body: `Hi ${first(i.creatorName)},

Just following up on our note about the ${i.campaign} campaign (${i.deliverables}, posting by ${longDate(i.post_deadline)}) at a fee of ${inr(fee)}.

Could you let us know whether you'd like to take part? A quick yes or no is perfect.

${signature}`,
  };
}

export function confirmationEmail(i: TemplateInvite, fee: number, signature: string) {
  return {
    subject: replySubject(i.invite_id),
    body: `Hi ${first(i.creatorName)},

Wonderful, thank you! You're confirmed for ${i.campaign}.

Deliverables: ${i.deliverables}
Posting deadline: ${longDate(i.post_deadline)}
Agreed fee: ${inr(fee)}

We'll be in touch shortly with the brief and next steps.

${signature}`,
  };
}

export function agreeCounterEmail(i: TemplateInvite, fee: number, signature: string) {
  return {
    subject: replySubject(i.invite_id),
    body: `Hi ${first(i.creatorName)},

Thanks for sharing your fee. We're happy to go ahead at ${inr(fee)} for ${i.deliverables}.

Could you please reply to confirm you're happy to proceed at ${inr(fee)}? Once you confirm, we'll lock you in for ${i.campaign}.

${signature}`,
  };
}

export function maxCounterEmail(i: TemplateInvite, fee: number, signature: string) {
  return {
    subject: replySubject(i.invite_id),
    body: `Hi ${first(i.creatorName)},

Thank you for coming back to us. The highest fee we're able to offer for this campaign is ${inr(fee)} for ${i.deliverables}.

If that works for you, please reply to confirm you're happy to proceed at ${inr(fee)}.

${signature}`,
  };
}

export function declineAboveMaxEmail(i: TemplateInvite, signature: string) {
  return {
    subject: replySubject(i.invite_id),
    body: `Hi ${first(i.creatorName)},

Thank you for considering ${i.campaign}. Unfortunately we aren't able to go above the fee we offered, so we won't be able to work together on this one.

We really appreciate your time and hope to collaborate in the future.

${signature}`,
  };
}

export function rejectionAckEmail(i: TemplateInvite, signature: string) {
  return {
    subject: replySubject(i.invite_id),
    body: `Hi ${first(i.creatorName)},

Thanks for letting us know. No problem at all. We'd love to work with you on a future campaign.

${signature}`,
  };
}

export function clarificationEmail(i: TemplateInvite, fee: number, signature: string) {
  return {
    subject: replySubject(i.invite_id),
    body: `Hi ${first(i.creatorName)},

Thanks for getting back to us!

Could you please confirm whether you are happy to proceed with the collaboration at the proposed fee of ${inr(fee)}?

${signature}`,
  };
}

export function unclearCloseEmail(i: TemplateInvite, signature: string) {
  return {
    subject: replySubject(i.invite_id),
    body: `Hi ${first(i.creatorName)},

Thanks for your reply. As we couldn't confirm the collaboration, we'll close this invitation for ${i.campaign} for now. We'd be glad to work together on a future campaign.

${signature}`,
  };
}

export function managerTermsEmail(i: TemplateInvite, kind: 'APPROVE_CONDITION' | 'REJECT_CONDITION' | 'REVISED_TERMS', fee: number, conditions: string[], note: string | null, signature: string) {
  const list = conditions.length ? conditions.join('; ') : 'your request';
  const intro =
    kind === 'APPROVE_CONDITION'
      ? `Good news: we can accommodate ${list}.`
      : kind === 'REJECT_CONDITION'
        ? `Thank you for your patience. Unfortunately we aren't able to accommodate ${list} for this campaign.`
        : `Thank you for your patience. We'd like to propose the following terms.`;
  return {
    subject: replySubject(i.invite_id),
    body: `Hi ${first(i.creatorName)},

${intro}${note ? `\n\n${note.trim()}` : ''}

Campaign: ${i.campaign}
Deliverables: ${i.deliverables}
Posting deadline: ${longDate(i.post_deadline)}
Fee: ${inr(fee)}

Could you please reply to confirm you're happy to proceed on these terms at ${inr(fee)}?

${signature}`,
  };
}

export function managerDeclineEmail(i: TemplateInvite, signature: string) {
  return {
    subject: replySubject(i.invite_id),
    body: `Hi ${first(i.creatorName)},

Thank you for your interest in ${i.campaign}. After reviewing your request, we won't be able to move forward on this occasion. We hope to work together in the future.

${signature}`,
  };
}

export interface EscalationEmailData {
  invite_id: string; creatorName: string; creatorEmail: string; campaign: string;
  standardFee: number; maxFee: number; proposedFee: number | null; conditions: string[];
  creatorMessage: string; reason: string; reviewUrl: string;
}
export function escalationEmail(e: EscalationEmailData) {
  return {
    subject: `[${e.invite_id}] ESCALATION`,
    body: `A creator reply needs your decision. Automated messages to this creator are paused until you decide.

Invitation ID: ${e.invite_id}
Creator: ${e.creatorName} <${e.creatorEmail}>
Campaign: ${e.campaign}
Standard fee: ${plainFee(e.standardFee)}
Maximum approved fee: ${plainFee(e.maxFee)}
Creator's proposed fee: ${e.proposedFee == null ? '-' : plainFee(e.proposedFee)}
Additional conditions requested: ${e.conditions.length ? e.conditions.join('; ') : '-'}
Reason for escalation: ${e.reason}

Original creator message:
----------------------------------------
${e.creatorMessage.trim()}
----------------------------------------

Review and decide: ${e.reviewUrl}`,
  };
}

export const SUMMARY_SUBJECT = 'Creator outreach summary';
export function summaryLines(rows: { invite_id: string; status: string; agreed_fee: number | null }[]) {
  return [...rows]
    .sort((a, b) => a.invite_id.localeCompare(b.invite_id, 'en', { numeric: true }))
    .map((r) => `${r.invite_id} | ${r.status} | ${r.status === 'CONFIRMED' && r.agreed_fee != null ? plainFee(r.agreed_fee) : '-'}`);
}
