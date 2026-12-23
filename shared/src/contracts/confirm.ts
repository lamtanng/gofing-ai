export type ActionType = 'book_viewing' | 'send_message' | 'deposit' | 'price_offer';
export type RiskTier = 'read' | 'draft' | 'commit' | 'financial_legal';

export const ACTION_RISK: Record<ActionType, RiskTier> = {
  book_viewing: 'commit',
  send_message: 'commit',
  deposit: 'financial_legal',
  price_offer: 'financial_legal',
};

export type ConfirmationCard = {
  id: string;
  action: ActionType;
  /** exactly what will be executed; covered by params_hash */
  params: Record<string, any>;
  token: string;
  editable: string[];
  expires_at: string;
  linked_to?: string;
  status: 'pending' | 'used' | 'cancelled';
  /** UI helpers (e.g. free slots); NOT part of params_hash */
  options?: { slots?: string[] };
};

export type ExecuteFailure =
  | 'not_found' | 'invalid_token' | 'used' | 'expired' | 'hash_mismatch' | 'dependency_pending' | 'cancelled' | 'blocked'
  | 'invalid_params' | 'executor_failed'
  /** checked again at the moment of confirming */
  | 'listing_unavailable' | 'slot_unavailable';
