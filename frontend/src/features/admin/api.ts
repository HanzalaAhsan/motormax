import { api, buildQuery } from "@/lib/api";
import type {
  AdminAuction,
  AdminAuctionPayload,
  AdminBid,
  AdminDashboardData,
  AdminUser,
  AuctionJoinResponse,
  AuditLogItem,
  Paginated,
  VehicleDetail,
  VehiclePayload,
} from "@/types/api";

export const adminApi = {
  dashboard: () => api.get<AdminDashboardData>("/admin/dashboard/"),

  listVehicles: (params: { page?: number; page_size?: number; q?: string; archived?: boolean } = {}) =>
    api.get<Paginated<VehicleDetail>>(`/admin/vehicles/${buildQuery(params)}`),
  createVehicle: (payload: VehiclePayload) => api.post<VehicleDetail>("/admin/vehicles/", payload),
  updateVehicle: (id: string, payload: Partial<VehiclePayload>) => api.patch<VehicleDetail>(`/admin/vehicles/${id}/`, payload),
  archiveVehicle: (id: string) => api.delete<{ id: string; is_archived: boolean; message: string }>(`/admin/vehicles/${id}/`),
  uploadVehicleImages: (id: string, files: File[], altText = "") => {
    const formData = new FormData();
    files.forEach((file) => formData.append("images", file));
    if (altText) formData.append("alt_text", altText);
    return api.post<{ uploaded: number; images: { id: string }[]; vehicle: VehicleDetail }>(
      `/admin/vehicles/${id}/images/`,
      undefined,
      { formData },
    );
  },
  deleteVehicleImage: (vehicleId: string, imageId: string) =>
    api.delete<void>(`/admin/vehicles/${vehicleId}/images/${imageId}/`),
  updateVehicleImage: (vehicleId: string, imageId: string, payload: { is_primary?: boolean; alt_text?: string }) =>
    api.patch(`/admin/vehicles/${vehicleId}/images/${imageId}/`, payload),
  reorderVehicleImages: (vehicleId: string, imageIds: string[]) =>
    api.post<{ images: { id: string }[] }>(`/admin/vehicles/${vehicleId}/images/reorder/`, { image_ids: imageIds }),

  listAuctions: (params: { page?: number; page_size?: number; q?: string; status?: string } = {}) =>
    api.get<Paginated<AdminAuction>>(`/admin/auctions/${buildQuery(params)}`),
  createAuction: (payload: AdminAuctionPayload) => api.post<AdminAuction>("/admin/auctions/", payload),
  updateAuction: (id: string, payload: Partial<AdminAuctionPayload>) => api.patch<AdminAuction>(`/admin/auctions/${id}/`, payload),
  publishAuction: (id: string) => api.post<AdminAuction>(`/admin/auctions/${id}/publish/`),
  cancelAuction: (id: string, reason: string) => api.post<AdminAuction>(`/admin/auctions/${id}/cancel/`, { reason }),
  closeAuction: (id: string, reason: string) =>
    api.post<AdminAuction & { closed_now: boolean }>(`/admin/auctions/${id}/close/`, { reason }),
  auctionBids: (id: string, params: { page?: number; page_size?: number } = {}) =>
    api.get<Paginated<AdminBid>>(`/admin/auctions/${id}/bids/${buildQuery(params)}`),
  allBids: (params: { page?: number; page_size?: number; auction?: string } = {}) =>
    api.get<Paginated<AdminBid>>(`/admin/bids/${buildQuery(params)}`),

  listUsers: (params: { page?: number; page_size?: number; q?: string; status?: string } = {}) =>
    api.get<Paginated<AdminUser>>(`/admin/users/${buildQuery(params)}`),
  setUserStatus: (id: string, payload: { action: "suspend" | "reactivate"; reason?: string }) =>
    api.patch<AdminUser>(`/admin/users/${id}/status/`, payload),

  listAuditLogs: (params: {
    page?: number;
    page_size?: number;
    action?: string;
    entity_type?: string;
    entity_id?: string;
    actor?: string;
    date_from?: string;
    date_to?: string;
  } = {}) => api.get<Paginated<AuditLogItem>>(`/admin/audit-logs/${buildQuery(params)}`),
};

export type { AuctionJoinResponse };
