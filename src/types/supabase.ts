/**
 * Tipos Oficiais do Banco de Dados Supabase (PostgreSQL) — Arena Voice Voto Popular
 */

export interface EventRow {
  id: string;
  name: string;
  description: string;
  status: 'draft' | 'active' | 'finished';
  current_round_id: string | null;
  current_project_id: string | null;
  results_published: boolean;
  created_at: string;
  updated_at: string;
}

export interface ProjectRow {
  id: string;
  event_id: string;
  name: string;
  category: string;
  description: string;
  banner_url: string;
  image_url?: string;
  order: number;
  active: boolean;
  status: 'active' | 'inactive' | 'draft';
  created_at: string;
  updated_at: string;
}

export interface RoundRow {
  id: string;
  event_id: string;
  project_id: string;
  status: 'waiting' | 'open' | 'closed';
  started_at: string | null;
  ended_at: string | null;
  released_at?: string | null;
  closed_at?: string | null;
  duration_seconds?: number;
  questions_snapshot?: any;
  created_at: string;
  updated_at: string;
}

export interface VoteRow {
  id: string;
  event_id: string;
  project_id: string;
  round_id: string;
  voter_id: string;
  voter_uid?: string;
  innovation_score: number;
  cptm_impact_score: number;
  development_score: number;
  innovation?: number;
  impact?: number;
  development?: number;
  created_at: string;
}

export interface QuestionMetric {
  question_id: string;
  title: string;
  position: number;
  total_answers: number;
  sum_score: number;
  average_score: number;
}

export interface ArenaChairBreakdownItem {
  chair_number: number;
  label: string;
  weight: number;
  turned: boolean;
}

export interface ArenaChairConfig {
  id?: string;
  eventId?: string;
  chairNumber: number;
  label: string;
  weight: number;
}

export interface ProjectChairState {
  chairId: string;
  chairNumber: number;
  label: string;
  weight: number;
  turned: boolean;
  updatedAt?: string | null;
  updatedBy?: string | null;
  updatedByName?: string | null;
}

export interface ArenaVoiceBoardProject {
  projectId: string;
  projectName: string;
  projectCategory?: string;
  projectOrder: number;
  active: boolean;
  hasChairRecord: boolean;
  chairStates: ProjectChairState[];
  turnedCount: number;
  turnedWeight: number;
}

export interface ArenaChairAuditLog {
  id: string;
  eventId: string;
  projectId: string;
  projectName?: string;
  chairNumber: number;
  oldTurned: boolean | null;
  newTurned: boolean;
  changedBy: string | null;
  changedByName?: string;
  changedAt: string;
  actionType: string;
}

export interface ArenaVoiceConfigData {
  eventId: string;
  useArenaVoice: boolean;
  popularVoteWeight: number;
  arenaVoiceWeight: number;
  chairsCount: number;
  chairs: ArenaChairConfig[];
  hasVotes: boolean;
  hasChairEvaluations: boolean;
  isLocked: boolean;
  resultsPublished: boolean;
}

export interface ArenaVoiceBoardData {
  eventId: string;
  eventName: string;
  eventStatus: string;
  resultsPublished: boolean;
  useArenaVoice: boolean;
  popularVoteWeight: number;
  arenaVoiceWeight: number;
  chairsCount: number;
  totalChairWeight: number;
  chairs: ArenaChairConfig[];
  projects: ArenaVoiceBoardProject[];
  auditLogs: ArenaChairAuditLog[];
}

export interface ResultRow {
  id: string;
  event_id: string;
  project_id: string;
  total_votes: number;
  sum_innovation: number;
  sum_impact: number;
  sum_development: number;
  average_innovation: number | null;
  average_impact: number | null;
  average_development: number | null;
  average_general: number | null;
  percentage: number | null;
  popular_points: number | null;
  popular_vote_weight?: number | null;
  questions_metrics?: QuestionMetric[];
  arena_voice_turned_count?: number;
  arena_voice_turned_weight?: number;
  arena_voice_total_weight?: number;
  arena_voice_percentage?: number;
  arena_voice_points?: number;
  arena_voice_weight?: number;
  final_score?: number | null;
  chairs_breakdown?: ArenaChairBreakdownItem[];
  has_chair_record?: boolean;
  updated_at: string;
}

export interface EventQuestionRow {
  id: string;
  event_id: string;
  title: string;
  description: string;
  position: number;
  active: boolean;
  required: boolean;
  min_score: number;
  max_score: number;
  created_at: string;
  updated_at: string;
}

export interface EventQuestion {
  id: string;
  eventId: string;
  title: string;
  description: string;
  position: number;
  active: boolean;
  required: boolean;
  minScore: number;
  maxScore: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface VoteAnswerRow {
  id: string;
  vote_id: string;
  question_id: string;
  score: number;
  created_at: string;
}

export interface VoteAnswer {
  id: string;
  voteId: string;
  questionId: string;
  score: number;
  createdAt?: string;
}

export interface AdminProfileRow {
  id: string;
  name: string;
  email: string;
  role: 'superadmin' | 'admin' | 'operator';
  active: boolean;
  created_at?: string;
  updated_at?: string;
}

export type AdminProfile = AdminProfileRow;

export interface EventAdminRow {
  id: string;
  event_id: string;
  user_id: string;
  role?: 'admin' | 'operator';
  granted_by?: string | null;
  created_at: string;
}

export interface EventAdminAssignment {
  id: string;
  eventId: string;
  userId: string;
  role: 'admin' | 'operator';
  grantedBy?: string | null;
  createdAt: string;
  eventName?: string;
  eventStatus?: string;
}

export interface EventSettingsRow {
  event_id: string;
  default_round_duration: number; // 10 to 3600 seconds
  popular_vote_weight: number; // 0.00 to 100.00 percent
  show_realtime_screen: boolean;
  use_arena_voice?: boolean;
  arena_voice_weight?: number;
  chairs_count?: number;
  created_at: string;
  updated_at: string;
  updated_by?: string | null;
}

export interface EventSettings {
  eventId: string;
  defaultRoundDuration: number;
  popularVoteWeight: number;
  showRealtimeScreen: boolean;
  useArenaVoice: boolean;
  arenaVoiceWeight: number;
  chairsCount: number;
  createdAt?: string;
  updatedAt?: string;
  updatedBy?: string | null;
}

export interface EventSettingsHistoryRow {
  id: string;
  event_id: string;
  setting_key: string;
  old_value: string | null;
  new_value: string;
  changed_by: string | null;
  changed_at: string;
  metadata?: Record<string, any>;
}

export interface EventSettingsHistoryItem {
  id: string;
  eventId: string;
  settingKey: string;
  oldValue: string | null;
  newValue: string;
  changedBy: string | null;
  changedAt: string;
  metadata?: Record<string, any>;
  changedByName?: string;
}



