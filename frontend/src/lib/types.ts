export type Role = "student" | "staff" | "admin";
export interface User {
  id: string;
  full_name: string;
  email: string;
  student_code?: string | null;
  phone?: string | null;
  avatar_path?: string | null;
  role: Role;
  is_active: boolean;
  totp_enabled?: boolean;
  failed_login_attempts?: number;
  locked_until?: string | null;
  created_at: string;
}
export interface UserSession {
  id: string;
  ip_address: string | null;
  user_agent: string | null;
  created_at: string;
  expires_at: string;
  is_current: boolean;
}
export interface AuditChainStatus {
  valid: boolean;
  checked_count: number;
  legacy_unhashed_count: number;
  first_broken_id: string | null;
  first_broken_seq: number | null;
  latest_hash: string | null;
}
export interface LockedAccountItem {
  id: string;
  email: string;
  full_name: string;
  role: Role;
  failed_login_attempts: number;
  locked_until: string;
}
export interface SecurityOverview {
  login_policy?: { attempts: number; minutes: number };
  checked_at: string;
  live_runs: number;
  lab_denials: number;
  timeline: { at: string; total: number; lab: number; alert: number }[];
  failed_logins_24h: number;
  critical_alerts_24h: number;
  access_denied_24h: number;
  active_sessions: number;
  total_users: number;
  totp_enabled_users: number;
  e2ee_enabled_users?: number;
  e2ee_messages_total?: number;
  locked_accounts: LockedAccountItem[];
  audit_chain: AuditChainStatus;
}
export interface SecurityAuditEntry {
  incident?: {
    status: "investigating" | "resolved";
    by: string;
    at: string;
  } | null;
  id: string;
  actor_email: string | null;
  actor_name: string | null;
  entity_type: string;
  entity_id: string;
  action: string;
  severity: "INFO" | "WARNING" | "CRITICAL";
  ip_address: string | null;
  user_agent: string | null;
  chain_seq: number | null;
  prev_hash: string | null;
  entry_hash: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  created_at: string;
}
export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
}
export interface Equipment {
  id: string;
  code: string;
  name: string;
  product_type: string;
  quantity_total: number;
  quantity_reserved: number;
  quantity_available: number;
  unit: string;
  price: string;
  description: string | null;
  image_path: string | null;
  created_at: string;
  updated_at: string;
}
export type EquipmentInput = Pick<
  Equipment,
  | "code"
  | "name"
  | "product_type"
  | "quantity_total"
  | "unit"
  | "price"
  | "description"
>;
export interface ImportResult {
  valid: boolean;
  total: number;
  imported: number;
  errors: { row: number; message: string }[];
  preview: EquipmentInput[];
}
export type LoanStatus =
  "PENDING" | "APPROVED" | "BORROWED" | "RETURNED" | "REJECTED" | "CANCELLED";
export interface LoanStudent {
  id: string;
  full_name: string;
  email: string;
  student_code?: string | null;
  phone?: string | null;
}
export interface Loan {
  id: string;
  code: string;
  student_id: string;
  student?: LoanStudent | null;
  approved_by_name?: string | null;
  status: LoanStatus;
  requested_at: string;
  due_at: string;
  approved_at?: string | null;
  handed_over_at?: string | null;
  returned_at?: string | null;
  created_at: string;
  rejection_reason: string | null;
  items: {
    equipment_id: string;
    code: string;
    name: string;
    quantity: number;
    unit: string;
    unit_price?: string;
  }[];
  timeline?: {
    action: string;
    created_at: string;
    details: Record<string, unknown>;
  }[];
}
export type ContactCategory =
  "GENERAL" | "EQUIPMENT_ISSUE" | "LOAN_SUPPORT" | "OTHER";
export type ContactStatus = "OPEN" | "IN_PROGRESS" | "RESOLVED";
export interface ContactMessage {
  id: string;
  user_id: string;
  sender_name: string;
  sender_email?: string | null;
  sender_student_code?: string | null;
  sender_phone?: string | null;
  category: ContactCategory;
  subject: string;
  message: string;
  equipment_code?: string | null;
  status: ContactStatus;
  staff_reply?: string | null;
  handled_by?: string | null;
  handled_by_name?: string | null;
  resolved_at?: string | null;
  created_at: string;
  updated_at: string;
}
export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}
export interface ChatAction {
  label: string;
  route: string;
  kind: "primary" | "default";
}
export interface ChatCard {
  type: "equipment" | "loan" | "contact" | "link";
  title: string;
  subtitle: string;
  badge?: string | null;
  badge_color?: string | null;
  actions: ChatAction[];
}
export interface ChatStatus {
  enabled: boolean;
  provider: string;
  model: string;
  llm_configured: boolean;
  quick_prompts: string[];
}
export interface ChatResponse {
  reply: string;
  engine: string;
  mode: "llm" | "fallback";
  fallback_reason?: string | null;
  cards: ChatCard[];
  suggestions: string[];
  requires_confirmation: boolean;
}
export interface DetectedCode {
  format: string;
  value: string;
}
export interface ExistingEquipmentMatch {
  id: string;
  code: string;
  name: string;
  product_type: string;
  quantity_available: number;
  quantity_total: number;
  unit: string;
  price: string;
  description?: string | null;
}
export interface EquipmentScanResult {
  engine: string;
  mode_used: "vision" | "barcode" | "ocr" | "fallback";
  raw_text: string;
  confidence: number | null;
  detected_codes: DetectedCode[];
  existing_match: ExistingEquipmentMatch | null;
  suggestions: {
    name: string | null;
    code_candidate: string | null;
    product_type: string | null;
    unit: string | null;
    description: string | null;
  };
  requires_confirmation: boolean;
  warning: string;
}

export interface E2eePublicJwk {
  kty: "EC";
  crv: "P-256";
  x: string;
  y: string;
}

export interface E2eeUserKeyBundle {
  user_id: string;
  algorithm: string;
  public_key_jwk: E2eePublicJwk;
  key_fingerprint: string;
  encrypted_private_key?: string;
  kdf_salt?: string;
  kdf_iv?: string;
  kdf_iterations?: number;
  created_at: string;
  updated_at: string;
}

export interface E2eeKeyStatusResponse {
  configured: boolean;
  bundle: E2eeUserKeyBundle | null;
}

export interface E2eeDirectoryUser {
  id: string;
  full_name: string;
  email: string;
  student_code?: string | null;
  role: Role;
  has_e2ee_key: boolean;
  key_fingerprint?: string | null;
  public_key_jwk?: E2eePublicJwk | null;
}

export interface E2eeMediaMeta {
  id: string;
  storage_name: string;
  media_kind: "image" | "video" | "file";
  cipher_size: number;
  cipher_sha256: string;
}

export interface E2eeMessageItem {
  id: string;
  conversation_id: string;
  sender_id: string;
  recipient_id: string;
  ciphertext_b64: string;
  msg_iv: string;
  wrapped_key_b64: string;
  wrap_iv: string;
  algorithm: string;
  media_id: string | null;
  media_kind: "none" | "image" | "video" | "file";
  media_meta: E2eeMediaMeta | null;
  sender_key_fingerprint: string;
  recipient_key_fingerprint: string;
  created_at: string;
}

export interface E2eeConversationItem {
  id: string;
  peer: E2eeDirectoryUser | null;
  message_count: number;
  last_message_at: string | null;
  last_message: E2eeMessageItem | null;
  created_at: string;
}
