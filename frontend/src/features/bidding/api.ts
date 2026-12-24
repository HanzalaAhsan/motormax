import { api, buildQuery } from "@/lib/api";
import type { BidPlaceResponse, Paginated, PublicBid } from "@/types/api";

export const biddingApi = {
  placeBid: (auctionId: string, amount: string, idempotencyKey: string) =>
    api.post<BidPlaceResponse>(`/auctions/${auctionId}/bids/`, { amount, idempotency_key: idempotencyKey }),
  publicBids: (auctionId: string, params: { page?: number; page_size?: number } = {}) =>
    api.get<Paginated<PublicBid>>(`/auctions/${auctionId}/bids/${buildQuery(params)}`),
};
