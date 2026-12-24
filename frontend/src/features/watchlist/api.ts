import { api, buildQuery } from "@/lib/api";
import type { Auction, Paginated } from "@/types/api";

export const watchlistApi = {
  list: (params: { page?: number; page_size?: number } = {}) =>
    api.get<Paginated<Auction>>(`/me/watchlist/${buildQuery(params)}`),
  add: (auctionId: string) =>
    api.post<{ id: string; auction_id: string; watchlisted: boolean; created: boolean }>("/me/watchlist/", {
      auction_id: auctionId,
    }),
  remove: (auctionId: string) => api.delete<void | { watchlisted: boolean }>(`/me/watchlist/${auctionId}/`),
};
