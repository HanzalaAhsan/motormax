import { api, buildQuery } from "@/lib/api";
import type { NotificationItem, Paginated } from "@/types/api";

export const notificationsApi = {
  list: (params: { page?: number; page_size?: number; unread?: boolean } = {}) =>
    api.get<Paginated<NotificationItem>>(`/me/notifications/${buildQuery(params)}`),
  unreadCount: () => api.get<{ unread_count: number }>("/me/notifications/unread-count/"),
  markRead: (id: string) => api.patch<NotificationItem>(`/me/notifications/${id}/read/`),
  markAllRead: () => api.post<{ updated: number; unread_count: number }>("/me/notifications/read-all/"),
};
