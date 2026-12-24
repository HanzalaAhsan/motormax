import { api } from "@/lib/api";
import type { User } from "@/types/api";

export interface LoginPayload {
  email: string;
  password: string;
}

export interface RegisterPayload {
  full_name: string;
  email: string;
  phone_number?: string;
  password: string;
  confirm_password: string;
  accept_terms: boolean;
}

export interface RegisterResponse {
  user: User;
  message: string;
  dev_verification_token?: string;
}

export interface MessageResponse {
  message: string;
  dev_verification_token?: string;
  dev_reset_token?: string;
}

export const authApi = {
  me: () => api.get<User>("/auth/me/"),
  login: (payload: LoginPayload) => api.post<{ user: User; token: string }>("/auth/login/", payload),
  register: (payload: RegisterPayload) => api.post<RegisterResponse>("/auth/register/", payload),
  logout: () => api.post<void>("/auth/logout/"),
  verifyEmail: (token: string) => api.post<{ user: User; message: string }>("/auth/verify-email/", { token }),
  resendVerification: (email: string) => api.post<MessageResponse>("/auth/resend-verification/", { email }),
  forgotPassword: (email: string) => api.post<MessageResponse>("/auth/forgot-password/", { email }),
  resetPassword: (payload: { token: string; password: string; confirm_password: string }) =>
    api.post<MessageResponse>("/auth/reset-password/", payload),
  updateProfile: (payload: Partial<Pick<User, "full_name" | "phone_number" | "notify_outbid" | "notify_bid_accepted" | "notify_auction_start" | "notify_results">>) =>
    api.patch<User>("/auth/me/", payload),
};
