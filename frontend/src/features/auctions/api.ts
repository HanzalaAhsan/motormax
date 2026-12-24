import { api, buildQuery } from "@/lib/api";
import type { Auction, FilterOptions, Paginated, PublicBid } from "@/types/api";

export interface AuctionListParams {
  page?: number;
  page_size?: number;
  q?: string;
  make?: string;
  model?: string;
  year?: number | string;
  year_min?: number | string;
  year_max?: number | string;
  body_type?: string;
  transmission?: string;
  fuel_type?: string;
  location?: string;
  ordering?: string;
  status?: string;
}

type QueryParams = Record<string, string | number | boolean | null | undefined>;

export const auctionsApi = {
  listLive: (params: AuctionListParams = {}) => api.get<Paginated<Auction>>(`/auctions/live/${buildQuery(params as QueryParams)}`),
  listUpcoming: (params: AuctionListParams = {}) => api.get<Paginated<Auction>>(`/auctions/upcoming/${buildQuery(params as QueryParams)}`),
  listPast: (params: AuctionListParams = {}) => api.get<Paginated<Auction>>(`/auctions/past/${buildQuery(params as QueryParams)}`),
  listFeatured: (params: AuctionListParams = {}) => api.get<Paginated<Auction>>(`/auctions/featured/${buildQuery(params as QueryParams)}`),
  get: (id: string) => api.get<Auction>(`/auctions/${id}/`),
  bids: (id: string, params: { page?: number; page_size?: number } = {}) =>
    api.get<Paginated<PublicBid>>(`/auctions/${id}/bids/${buildQuery(params as QueryParams)}`),
  filterOptions: () => api.get<FilterOptions>("/auctions/filters/"),
  join: (id: string) => api.post<{ joined: boolean; created: boolean; auction_id: string; joined_at: string }>(`/auctions/${id}/join/`),
};
