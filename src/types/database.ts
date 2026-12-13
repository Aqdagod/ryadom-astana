export type UserRole = 'guest' | 'user' | 'moderator' | 'admin';

export type EventStatus =
  | 'draft'
  | 'pending_moderation'
  | 'published'
  | 'rejected'
  | 'cancelled'
  | 'archived';

export type ReportReason =
  | 'spam'
  | 'wrong_info'
  | 'offensive'
  | 'fraud'
  | 'copyright';

export type ReportStatus = 'open' | 'resolved' | 'dismissed';

export type TimelineFilter = 'all' | 'today' | 'tomorrow' | 'weekend';

export type ApiErrorCode =
  | 'EMPTY_LIST'
  | 'NO_GEO'
  | 'VALIDATION_FAILED'
  | 'INVALID_FILTER'
  | 'UNAUTHORIZED'
  | 'SESSION_EXPIRED'
  | 'FORBIDDEN'
  | 'USER_DEACTIVATED'
  | 'NOT_FOUND'
  | 'DUPLICATE_ENTRY'
  | 'CONCURRENCY_CONFLICT'
  | 'INVALID_FILE'
  | 'INVALID_STATUS_TRANSITION'
  | 'CANNOT_DEACTIVATE_SELF'
  | 'RATE_LIMIT_EXCEEDED'
  | 'SERVICE_UNAVAILABLE'
  | 'INTERNAL_ERROR';

export interface ApiError {
  type: string;
  title: string;
  status: number;
  code: ApiErrorCode;
  detail: string;
  traceId: string;
  timestamp: string;
  message: string;
  retryAfter?: number;
  details?: Record<string, string>;
}

export interface ApiResponse<T> {
  data: T | null;
  error: ApiError | null;
}


export interface PublicAuthor {
  id: string;
  name: string;
  avatar_initials: string;
}

export interface User extends PublicAuthor {
  telegram_id: string;
  role: UserRole;
  is_blocked: boolean;
  created_at: string;
}

export interface Category {
  id: string;
  slug: string;
  name_ru: string;
  name_kz: string;
  icon: string;
  color: string;
  bg_soft: string;
  text_color: string;
  is_active: boolean;
  sort_order: number;
  custom_icon: string | null;
}

export interface CategoryInput {
  name_ru: string;
  name_kz: string;
  icon: string;
  sort_order: number;
  is_active: boolean;
}

export interface Event {
  id: string;
  title: string;
  description: string;
  category_id: string;
  author_id: string;
  status: EventStatus;
  starts_at: string;
  ends_at: string;
  lat: number;
  lng: number;
  address: string;
  district: string;
  price: number;
  poster_url?: string;
  poster_gradient?: string;
  source_url?: string;
  external_url?: string | null;
  is_auto_collected: boolean;
  attendees_count: number;
  rejection_reason?: string;
  previous_rejection_reason?: string;
  was_moderated?: boolean;
  created_at: string;
  updated_at?: string;
}

export interface Moderation {
  id: string;
  event_id: string;
  moderator_id: string;
  decision: 'approved' | 'rejected' | 'edited';
  reason?: string;
  created_at: string;
}

export interface Attendance {
  event_id: string;
  user_id: string;
  created_at: string;
}

export interface Favorite {
  event_id: string;
  user_id: string;
  created_at: string;
}

export interface Subscription {
  id: string;
  user_id: string;
  target_type: 'category' | 'author';
  target_id: string;
  created_at: string;
}

export interface Report {
  id: string;
  event_id: string;
  reporter_id: string;
  reason: ReportReason;
  comment?: string | null;
  status: ReportStatus;
  resolved_by: string | null;
  resolved_at?: string | null;
  created_at: string;
}

export type AuditAction = 'event_approved' | 'event_rejected' | 'event_unpublished' | 'event_edited' |
  'report_resolved' | 'report_dismissed' | 'user_role_changed' | 'user_blocked' | 'user_unblocked' |
  'category_created' | 'category_updated' | 'source_created' | 'source_updated';

export interface AuditEntry {
  id: string;
  actor_id: string;
  actor: { name: string } | null;
  action: AuditAction;
  target_id: string;
  details: { title?: string; reason?: string; from?: UserRole; to?: UserRole };
  created_at: string;
}

export interface AdminOverview {
  users: number;
  events: number;
  published: number;
  pending: number;
  open_reports: number;
  top_categories: { id: string; name_ru: string; name_kz: string; events: number }[];
  imported_approval_rate: number | null;
}

export interface Source {
  id: string;
  name: string;
  handle: string;
  is_active: boolean;
  last_fetched_at: string | null;
}

export interface EventSource {
  id: string;
  event_id: string;
  source_id: string;
  original_url: string;
  fetched_at: string;
}

export interface Notification {
  id: string;
  user_id: string;
  type: 'event_approved' | 'event_rejected' | 'event_changed' | 'event_cancelled' |
    'new_from_subscription' | 'reminder' | 'weekly_digest';
  title_ru: string;
  title_kz: string;
  body_ru: string;
  body_kz: string;
  event_id?: string;
  is_read: boolean;
  created_at: string;
}


export interface EventFilters {
  timeline: TimelineFilter;
  categoryIds: string[];
  price: 'all' | 'free' | 'paid';
  minPrice?: number;
  maxPrice?: number;
  radiusKm: number;
  search: string;
  sort: 'time' | 'distance';
}

export type GeoPoint = [lat: number, lng: number];
export type MapBounds = [west: number, south: number, east: number, north: number];
export interface MapViewport {
  center: GeoPoint;
  zoom: number;
  bounds: MapBounds;
}

export interface PublicEvent extends Event {
  author: PublicAuthor;
  category: Category;
  distanceKm?: number;
}

export interface EventDuplicate {
  id: string;
  title: string;
  starts_at: string;
  distance_m: number;
}

export interface NearbyEventResult {
  event: Event;
  distanceKm: number;
}

export interface EventDraftInput {
  id?: string;
  creation_id?: string;
  expected_updated_at?: string;
  title: string;
  description: string;
  category_id: string;
  starts_at: string;
  ends_at: string;
  lat: number;
  lng: number;
  address: string;
  district: string;
  price: number;
  poster_url?: string;
  poster_file?: File;
  external_url?: string;
  poster_gradient?: string;
}

export type AppScreen =
  | 'map'
  | 'list'
  | 'event_detail'
  | 'create_event'
  | 'my_saved'
  | 'author_profile'
  | 'my_events'
  | 'moderation'
  | 'admin'
  | 'profile'
  | 'system_states';

export type PendingAuthAction =
  | { type: 'attend'; eventId: string; attending: boolean }
  | { type: 'favorite'; eventId: string }
  | { type: 'subscribe'; targetType: 'category' | 'author'; targetId: string }
  | { type: 'report'; eventId: string; reason: ReportReason; comment: string; complete: (result: ReportSubmissionResult) => void }
  | { type: 'create_event' }
  | { type: 'navigate'; screen: AppScreen };

export interface ReportSubmissionResult {
  ok: boolean;
  cancelled?: boolean;
  duplicate?: boolean;
  errorMessage?: string;
}
