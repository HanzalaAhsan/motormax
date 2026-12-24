export type AuctionStatus = "DRAFT" | "UPCOMING" | "LIVE" | "COMPLETED" | "CANCELLED" | "UNSOLD";

export interface Paginated<T> {
  count: number;
  page: number;
  page_size: number;
  total_pages: number;
  next: string | null;
  previous: string | null;
  results: T[];
}

export interface User {
  id: string;
  email: string;
  full_name: string;
  phone_number: string;
  is_email_verified: boolean;
  is_staff: boolean;
  is_active: boolean;
  is_suspended: boolean;
  can_bid: boolean;
  notify_outbid: boolean;
  notify_bid_accepted: boolean;
  notify_auction_start: boolean;
  notify_results: boolean;
  date_joined: string;
  created_at: string;
}

export interface VehicleSummary {
  id: string;
  make: string;
  model: string;
  variant: string;
  year: number;
  mileage: number;
  transmission: string;
  fuel_type: string;
  body_type: string;
  exterior_color: string;
  registration_city: string;
  location: string;
  title: string;
  primary_image: string | null;
}

export interface VehicleImage {
  id: string;
  url: string;
  alt_text: string;
  is_primary: boolean;
  sort_order: number;
  created_at: string;
}

export interface VehicleDetail extends VehicleSummary {
  engine_capacity: string;
  description: string;
  condition_notes: string;
  images: VehicleImage[];
  is_archived: boolean;
  created_at: string;
  updated_at: string;
}

export interface VehiclePayload {
  make: string;
  model: string;
  variant?: string;
  year: number;
  mileage: number;
  transmission: string;
  fuel_type: string;
  engine_capacity?: string;
  body_type: string;
  exterior_color?: string;
  registration_city?: string;
  location?: string;
  description?: string;
  condition_notes?: string;
}

export type ResultStatus = "SOLD" | "UNSOLD_NO_BIDS" | "UNSOLD_RESERVE_NOT_MET" | "CANCELLED";

export interface AuctionResult {
  result_status: ResultStatus;
  result_status_display: string;
  final_amount: string | null;
  finalized_at: string;
  finalization_reason: string;
}

export interface Auction {
  id: string;
  title: string;
  description?: string;
  terms_version?: string;
  status: AuctionStatus;
  currency: string;
  starting_price: string;
  current_price: string;
  minimum_next_bid: string;
  minimum_increment: string;
  has_bids: boolean;
  has_reserve: boolean;
  bids_count: number;
  participants_count: number | null;
  is_featured: boolean;
  start_at: string;
  end_at: string;
  effective_end_at: string;
  anti_sniping_enabled: boolean;
  extension_seconds: number;
  maximum_extensions: number | null;
  extension_count: number;
  published_at: string | null;
  closed_at: string | null;
  created_at: string;
  vehicle: VehicleSummary & {
    engine_capacity?: string;
    description?: string;
    condition_notes?: string;
    images?: VehicleImage[];
  };
  result: AuctionResult | null;
  is_watchlisted: boolean;
  server_time: string;
}

export interface PublicBid {
  id: string;
  amount: string;
  created_at: string;
  display_name: string;
}

export interface AuctionState {
  type: "AUCTION_STATE";
  auction_id: string;
  server_time: string;
  status: AuctionStatus;
  currency: string;
  starting_price: string;
  current_price: string;
  minimum_increment: string;
  minimum_next_bid: string;
  has_bids: boolean;
  bids_count: number;
  start_at: string;
  ends_at: string;
  original_end_at: string;
  anti_sniping_enabled: boolean;
  extension_seconds: number;
  maximum_extensions: number | null;
  extension_count: number;
  published_at: string | null;
  closed_at: string | null;
  participants_count?: number;
  can_bid?: boolean;
  is_authenticated?: boolean;
}

export interface BidAcceptedEvent {
  type: "BID_ACCEPTED";
  auction_id: string;
  bid: { id: string; amount: string; created_at: string; display_name: string };
  currency: string;
  current_price: string;
  minimum_next_bid: string;
  bids_count: number;
  ends_at: string;
  server_time: string;
}

export interface AuctionExtendedEvent {
  type: "AUCTION_EXTENDED";
  auction_id: string;
  ends_at: string;
  previous_ends_at: string | null;
  extension_seconds: number;
  extension_count: number;
  maximum_extensions: number | null;
  server_time: string;
}

export interface AuctionStartedEvent {
  type: "AUCTION_STARTED";
  auction_id: string;
  status: AuctionStatus;
  currency: string;
  starting_price: string;
  current_price: string;
  minimum_next_bid: string;
  ends_at: string;
  server_time: string;
}

export interface AuctionEndedEvent {
  type: "AUCTION_ENDED";
  auction_id: string;
  status: AuctionStatus;
  result_status: ResultStatus | null;
  currency: string;
  final_amount: string | null;
  closed_at: string | null;
  server_time: string;
}

export interface AuctionCancelledEvent {
  type: "AUCTION_CANCELLED";
  auction_id: string;
  status: AuctionStatus;
  reason: string;
  closed_at: string | null;
  server_time: string;
}

export interface OutbidEvent {
  type: "OUTBID_NOTIFICATION";
  auction_id: string;
  currency: string;
  current_price: string;
  minimum_next_bid: string;
  ends_at: string;
  server_time: string;
}

export interface WsNotificationEvent {
  type: "NOTIFICATION";
  id: string;
  notification_type: string;
  title: string;
  message: string;
  auction_id: string | null;
  is_read: boolean;
  created_at: string;
}

export interface ConnectionStatusEvent {
  type: "CONNECTION_STATUS";
  status: string;
  auction_id: string;
  server_time: string;
}

export interface PongEvent {
  type: "PONG";
  auction_id: string;
  server_time: string;
}

export interface WsErrorEvent {
  type: "BID_REJECTED" | "ERROR";
  auction_id?: string;
  code: string;
  message: string;
  server_time: string;
}

export type AuctionSocketEvent =
  | AuctionState
  | BidAcceptedEvent
  | AuctionExtendedEvent
  | AuctionStartedEvent
  | AuctionEndedEvent
  | AuctionCancelledEvent
  | OutbidEvent
  | WsNotificationEvent
  | ConnectionStatusEvent
  | PongEvent
  | WsErrorEvent;

export interface BidPlaceResponse {
  bid: {
    id: string;
    auction_id: string;
    amount: string;
    status: string;
    created_at: string;
    display_name: string;
  };
  auction: AuctionState;
  idempotent_replay: boolean;
  extended: boolean;
  started: boolean;
}

export interface NotificationItem {
  id: string;
  type: string;
  type_display: string;
  title: string;
  message: string;
  auction_id: string | null;
  is_read: boolean;
  created_at: string;
  read_at: string | null;
}

export interface DashboardSummary {
  auctions_joined: number;
  active_bids: number;
  currently_leading: number;
  outbid: number;
  won: number;
  lost: number;
  watchlist_count: number;
  unread_notifications: number;
  total_bids: number;
  server_time: string;
}

export type MyAuctionStatus = "JOINED" | "LEADING" | "OUTBID" | "UPCOMING" | "WON" | "LOST" | "CANCELLED" | "NOT_SOLD";

export interface MyAuction {
  id: string;
  title: string;
  status: AuctionStatus;
  currency: string;
  starting_price: string;
  current_price: string;
  minimum_next_bid: string;
  has_bids: boolean;
  bids_count: number;
  start_at: string;
  end_at: string;
  effective_end_at: string;
  published_at: string | null;
  closed_at: string | null;
  vehicle: VehicleSummary;
  result: AuctionResult | null;
  my_latest_bid: { id: string; amount: string; created_at: string } | null;
  my_highest_bid: string | null;
  is_leading: boolean;
  is_outbid: boolean;
  my_status: MyAuctionStatus;
  joined_at: string | null;
  server_time?: string;
}

export type BidDerivedStatus = "LEADING" | "OUTBID" | "WON" | "LOST" | "NOT_SOLD" | "CANCELLED" | "ENDED" | AuctionStatus;

export interface MyBid {
  id: string;
  auction_id: string;
  amount: string;
  created_at: string;
  status: string;
  bid_status: BidDerivedStatus;
  auction: {
    id: string;
    title: string;
    status: AuctionStatus;
    currency: string;
    current_price: string;
    minimum_next_bid: string;
    effective_end_at: string;
    vehicle: { id: string; title: string; primary_image: string | null };
  };
  auction_result: ResultStatus | null;
}

export interface MyWin {
  id: string;
  auction_id: string;
  auction: {
    id: string;
    title: string;
    currency: string;
    closed_at: string | null;
    vehicle: { id: string; title: string; primary_image: string | null; location: string };
  };
  final_amount: string;
  result_status: ResultStatus;
  result_status_display: string;
  finalized_at: string;
  next_steps: string;
}

export interface AdminAuction {
  id: string;
  vehicle: VehicleSummary;
  title: string;
  description: string;
  status: AuctionStatus;
  currency: string;
  starting_price: string;
  current_price: string;
  minimum_increment: string;
  minimum_next_bid: string;
  reserve_price: string | null;
  start_at: string;
  end_at: string;
  effective_end_at: string;
  anti_sniping_enabled: boolean;
  extension_seconds: number;
  maximum_extensions: number | null;
  extension_count: number;
  is_featured: boolean;
  terms_version: string;
  current_highest_bid_id: string | null;
  bids_count: number;
  last_bid_at: string | null;
  created_by: string | null;
  created_by_email: string | null;
  published_at: string | null;
  closed_at: string | null;
  result: AuctionResult | null;
  created_at: string;
  updated_at: string;
}

export interface AdminAuctionPayload {
  vehicle_id: string;
  title?: string;
  description?: string;
  currency?: string;
  starting_price: string;
  minimum_increment: string;
  reserve_price?: string | null;
  start_at: string;
  end_at: string;
  anti_sniping_enabled: boolean;
  extension_seconds: number;
  maximum_extensions?: number | null;
  is_featured?: boolean;
  terms_version?: string;
}

export interface AdminBid {
  id: string;
  auction_id: string;
  bidder_id: string;
  bidder_email: string | null;
  bidder_name: string | null;
  amount: string;
  status: string;
  idempotency_key: string | null;
  created_at: string;
  request_metadata: Record<string, unknown>;
}

export interface AdminUser {
  id: string;
  email: string;
  full_name: string;
  phone_number: string;
  is_active: boolean;
  is_email_verified: boolean;
  is_staff: boolean;
  is_superuser: boolean;
  is_suspended: boolean;
  can_bid: boolean;
  suspended_at: string | null;
  suspension_reason: string;
  date_joined: string;
  created_at: string;
  bids_count: number;
  won_count: number;
}

export interface AuditLogItem {
  id: string;
  actor: string | null;
  actor_email: string | null;
  actor_name: string | null;
  action: string;
  entity_type: string;
  entity_id: string;
  reason: string;
  before_data: Record<string, unknown>;
  after_data: Record<string, unknown>;
  created_at: string;
}

export interface AdminDashboardData {
  metrics: {
    total_auctions: number;
    live_auctions: number;
    upcoming_auctions: number;
    draft_auctions: number;
    completed_auctions: number;
    cancelled_auctions: number;
    unsold_auctions: number;
    registered_bidders: number;
    verified_bidders: number;
    total_accepted_bids: number;
    total_vehicles: number;
  };
  auctions_created_over_time: { date: string; count: number }[];
  bid_activity_over_time: { date: string; count: number }[];
  auctions_by_status: { status: AuctionStatus; label: string; count: number }[];
  top_categories: { category: string; label: string; count: number }[];
  recent_activity: AuditLogItem[];
  server_time: string;
}

export interface FilterOptions {
  makes: string[];
  models: string[];
  locations: string[];
  years: number[];
  body_types: { value: string; label: string }[];
  fuel_types: { value: string; label: string }[];
  transmissions: { value: string; label: string }[];
}

export interface AuctionJoinResponse {
  joined: boolean;
  created: boolean;
  auction_id: string;
  user_id: string;
  joined_at: string;
}
