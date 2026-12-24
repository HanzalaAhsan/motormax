import { createBrowserRouter, Navigate } from "react-router-dom";

import { RequireAdmin, RequireAuth } from "@/app/guards";
import { AdminLayout } from "@/components/layout/AdminLayout";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { PublicLayout } from "@/components/layout/PublicLayout";
import { AdminAuditLogPage } from "@/pages/AdminAuditLogPage";
import { AdminAuctionsPage } from "@/pages/AdminAuctionsPage";
import { AdminBidMonitorPage } from "@/pages/AdminBidMonitorPage";
import { AdminDashboardPage } from "@/pages/AdminDashboardPage";
import { AdminUsersPage } from "@/pages/AdminUsersPage";
import { AdminVehiclesPage } from "@/pages/AdminVehiclesPage";
import { AuctionDetailPage } from "@/pages/AuctionDetailPage";
import { LiveAuctionsPage, PastAuctionsPage, UpcomingAuctionsPage } from "@/pages/AuctionListPage";
import { DashboardPage } from "@/pages/DashboardPage";
import { HowItWorksPage, InfoPage, NotFoundPage } from "@/pages/HowItWorksPage";
import { LandingPage } from "@/pages/LandingPage";
import { LoginPage } from "@/pages/LoginPage";
import { MyAuctionsPage } from "@/pages/MyAuctionsPage";
import { MyBidsPage } from "@/pages/MyBidsPage";
import { MyWinsPage } from "@/pages/MyWinsPage";
import { NotificationsPage } from "@/pages/NotificationsPage";
import { ForgotPasswordPage, ResetPasswordPage } from "@/pages/PasswordPages";
import { RegisterPage } from "@/pages/RegisterPage";
import { VerifyEmailPage } from "@/pages/VerifyEmailPage";
import { WatchlistPage } from "@/pages/WatchlistPage";

export const router = createBrowserRouter([
  {
    element: <PublicLayout />,
    children: [
      { path: "/", element: <LandingPage /> },
      { path: "/auctions/live", element: <LiveAuctionsPage /> },
      { path: "/auctions/upcoming", element: <UpcomingAuctionsPage /> },
      { path: "/auctions/past", element: <PastAuctionsPage /> },
      { path: "/auctions/:id", element: <AuctionDetailPage /> },
      { path: "/how-it-works", element: <HowItWorksPage /> },
      { path: "/terms", element: <InfoPage kind="terms" /> },
      { path: "/privacy", element: <InfoPage kind="privacy" /> },
      { path: "/contact", element: <InfoPage kind="contact" /> },
      { path: "/login", element: <LoginPage /> },
      { path: "/register", element: <RegisterPage /> },
      { path: "/verify-email", element: <VerifyEmailPage /> },
      { path: "/forgot-password", element: <ForgotPasswordPage /> },
      { path: "/reset-password", element: <ResetPasswordPage /> },
    ],
  },
  {
    element: <RequireAuth />,
    children: [
      {
        path: "/dashboard",
        element: <DashboardLayout />,
        children: [
          { index: true, element: <DashboardPage /> },
          { path: "auctions", element: <MyAuctionsPage /> },
          { path: "bids", element: <MyBidsPage /> },
          { path: "won", element: <MyWinsPage /> },
          { path: "watchlist", element: <WatchlistPage /> },
          { path: "notifications", element: <NotificationsPage /> },
        ],
      },
    ],
  },
  {
    element: <RequireAdmin />,
    children: [
      {
        path: "/admin",
        element: <AdminLayout />,
        children: [
          { index: true, element: <AdminDashboardPage /> },
          { path: "vehicles", element: <AdminVehiclesPage /> },
          { path: "auctions", element: <AdminAuctionsPage /> },
          { path: "monitoring", element: <AdminBidMonitorPage /> },
          { path: "users", element: <AdminUsersPage /> },
          { path: "audit", element: <AdminAuditLogPage /> },
        ],
      },
    ],
  },
  {
    element: <PublicLayout />,
    children: [
      { path: "/404", element: <NotFoundPage /> },
      { path: "*", element: <NotFoundPage /> },
    ],
  },
  { path: "/home", element: <Navigate to="/" replace /> },
]);
