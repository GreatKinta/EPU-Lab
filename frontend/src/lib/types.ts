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
  failed_logins_24h: number;
  critical_alerts_24h: number;
  access_denied_24h: number;
  active_sessions: number;
  total_users: number;
  totp_enabled_users: number;
  locked_accounts: LockedAccountItem[];
  audit_chain: AuditChainStatus;
}
export interface SecurityAuditEntry {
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
  | "GENERAL"
  | "EQUIPMENT_ISSUE"
  | "LOAN_SUPPORT"
  | "OTHER";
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
