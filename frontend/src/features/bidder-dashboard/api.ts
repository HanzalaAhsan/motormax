import { api, buildQuery } from "@/lib/api";
import type { DashboardSummary, MyAuction, MyBid, MyWin, Paginated } from "@/types/api";

export const bidderApi = {
  summary: () => api.get<DashboardSummary>("/me/dashboard/"),
  myAuctions: (params: { page?: number; page_size?: number; active?: boolean; status?: string } = {}) =>
    api.get<Paginated<MyAuction>>(`/me/auctions/${buildQuery(params)}`),
  myBids: (params: { page?: number; page_size?: number; status?: string; auction?: string; date_from?: string; date_to?: string } = {}) =>
    api.get<Paginated<MyBid>>(`/me/bids/${buildQuery(params)}`),
  myWins: (params: { page?: number; page_size?: number } = {}) =>
    api.get<Paginated<MyWin>>(`/me/wins/${buildQuery(params)}`),
};
