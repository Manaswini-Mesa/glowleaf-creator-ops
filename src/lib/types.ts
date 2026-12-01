export const FINAL_STATUSES = ['CONFIRMED', 'DECLINED', 'NO_RESPONSE', 'ESCALATED'] as const;
export type FinalStatus = (typeof FINAL_STATUSES)[number];

export const INTERNAL_STATUSES = [
  'VALIDATED',
  'OUTREACH_SENT',
  'AWAITING_REPLY',
  'REMINDER_SENT',
  'NEGOTIATING',
  'CLARIFICATION_SENT',
  'MANAGER_REVIEW',
  'FINALIZED',
] as const;
export type InternalStatus = (typeof INTERNAL_STATUSES)[number];

export type OfferKind = 'STANDARD' | 'AGREED_COUNTER' | 'MAX_COUNTER' | 'MANAGER_TERMS';
export type Mode = 'simulation' | 'live';

export type ConditionType = 'EXCLUSIVITY' | 'AD_USAGE' | 'OTHER_CONDITIONS';
export type EscalationType = ConditionType | 'LOWER_FEE' | 'INTERPRETATION_FAILED' | 'NEGOTIATION_LIMIT';
export type ManagerDecision = 'APPROVE_CONDITION' | 'REJECT_CONDITION' | 'REVISED_TERMS' | 'DECLINE';

export type JobType = 'INITIAL' | 'REMINDER' | 'REPLY' | 'ESCALATION_NOTICE' | 'SUMMARY' | 'DEADLINE';

export interface Invitation {
  id: string;
  invite_id: string;
  batch_id: string;
  campaign_id: string;
  creator_id: string;
  deliverables: string;
  post_deadline: string;
  manager_email: string;
  standard_fee_snapshot: number;
  max_fee_snapshot: number;
  offer_fee: number;
  offer_kind: OfferKind;
  proposed_fee: number | null;
  agreed_fee: number | null;
  max_counter_sent: boolean;
  approved_conditions: string[];
  current_status: InternalStatus;
  final_status: FinalStatus | null;
  gmail_thread_id: string | null;
  reminder_count: number;
  clarification_count: number;
  negotiation_attempt_count: number;
  initial_email_sent_at: Date | null;
  last_response_at: Date | null;
  last_communication_at: Date | null;
  next_action: string | null;
  next_action_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

export interface Creator {
  id: string;
  creator_id: string;
  name: string;
  email: string;
  niche: string | null;
  standard_fee: number;
  max_fee: number;
  opted_out: boolean;
  created_at: Date;
  updated_at: Date;
}

export interface Batch {
  id: string;
  file_name: string;
  file_size: number;
  status: 'INVALID' | 'VALIDATED' | 'PROCESSING' | 'COMPLETED' | 'CANCELLED';
  mode: Mode;
  validation: unknown;
  parsed: unknown;
  started_at: Date | null;
  deadline_at: Date | null;
  completed_at: Date | null;
  summary_sent_at: Date | null;
  created_at: Date;
}

export interface MessageRow {
  id: string;
  invitation_id: string | null;
  batch_id: string | null;
  gmail_message_id: string | null;
  gmail_thread_id: string | null;
  rfc_message_id: string | null;
  direction: 'OUTBOUND' | 'INBOUND';
  kind: string;
  sender: string;
  recipient: string;
  subject: string;
  body: string;
  simulated: boolean;
  received_at: Date | null;
  sent_at: Date | null;
  processing_status: string;
  ai_source: string | null;
  ai_result: unknown;
  ai_error: string | null;
  decision: string | null;
  created_at: Date;
}

export interface Escalation {
  id: string;
  invitation_id: string;
  message_id: string | null;
  escalation_type: EscalationType;
  reason: string;
  requested_conditions: string[];
  proposed_fee: number | null;
  creator_message: string;
  manager_email: string;
  escalation_status: 'PENDING' | 'RESOLVED' | 'EXPIRED';
  manager_decision: ManagerDecision | null;
  manager_fee: number | null;
  manager_notes: string | null;
  created_at: Date;
  resolved_at: Date | null;
}

export interface EmailJob {
  id: string;
  invitation_id: string | null;
  batch_id: string | null;
  job_type: JobType;
  payload: Record<string, unknown>;
  scheduled_at: Date;
  executed_at: Date | null;
  locked_at: Date | null;
  status: 'PENDING' | 'RUNNING' | 'DONE' | 'FAILED' | 'CANCELLED' | 'SKIPPED' | 'SUPPRESSED';
  retry_count: number;
  idempotency_key: string;
  error_message: string | null;
}
