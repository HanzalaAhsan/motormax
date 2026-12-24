/**
 * Prototype UI visibility flags for the bidder portal.
 *
 * Hiding an item only removes it from the interface: routes, pages, API
 * endpoints, WebSocket events and components remain fully implemented.
 * Flip a flag to `true` to bring the option back in the UI.
 */
export const BIDDER_UI = {
  /** Watchlist page + heart buttons on auction cards and the bid panel. */
  watchlist: false,
  /** Bid history page + dashboard shortcut card. */
  bidHistory: false,
  /** Won auctions page. */
  wonAuctions: false,
  /** Profile & notification preferences form on the dashboard overview. */
  profilePreferences: false,
  /** Header notification bell (the Notifications page stays in the dashboard nav). */
  notificationBell: false,
  /** Dashboard shortcut cards (Watchlist / Notifications / Bid history). */
  dashboardShortcuts: false,
  /** Core pages kept visible for the prototype demo. */
  notificationsPage: true,
  myAuctionsPage: true,
  dashboardOverview: true,
} as const;
