import { BadgeCheck, Clock, Gavel, ListChecks, Search, Trophy, UserPlus } from "lucide-react";
import { Link } from "react-router-dom";

const STEPS = [
  { icon: UserPlus, title: "Create an account", text: "Register with your name and email, then verify your email address. Verified, active accounts are automatically eligible to bid — no manual approval is required." },
  { icon: Search, title: "Find a vehicle auction", text: "Browse live and upcoming auctions by make, body type, year and location. Read the specifications, condition notes and auction terms carefully." },
  { icon: ListChecks, title: "Review vehicle and auction details", text: "Check the starting price, minimum increment, reserve-price notice and anti-sniping rules on the auction page before committing to a bid." },
  { icon: Gavel, title: "Join while the auction is live", text: "Open a live auction room, sign in and watch the current highest bid and minimum next bid update in real time." },
  { icon: BadgeCheck, title: "Place a valid bid", text: "Submit a bid at or above the minimum next bid. The server validates it inside a PostgreSQL transaction. If the bid is stale, you'll see the updated minimum immediately." },
  { icon: Clock, title: "Follow live updates", text: "Accepted bids broadcast instantly to everyone in the room. Bids in the final seconds may extend the auction, and you'll be notified if someone outbids you." },
  { icon: Trophy, title: "Review the final result", text: "When the clock runs out, the auction is finalized exactly once. The highest qualifying bid wins if the reserve is met; otherwise the auction ends unsold." },
];

export function HowItWorksPage() {
  return (
    <div className="container-page py-12 sm:py-16">
      <div className="max-w-3xl">
        <p className="text-[11px] font-semibold tracking-[0.18em] text-primary uppercase">Bidding guide</p>
        <h1 className="mt-1 text-3xl font-extrabold text-ink sm:text-4xl">How MotorMax live auctions work</h1>
        <p className="mt-3 text-base leading-relaxed text-muted">
          MotorMax is a live automotive auction platform. Bidding is server-authoritative: the browser never decides
          whether a bid is accepted, what the current price is, or when an auction ends.
        </p>
      </div>

      <ol className="mt-10 grid gap-4 md:grid-cols-2">
        {STEPS.map((step, index) => {
          const Icon = step.icon;
          return (
            <li key={step.title} className="card-surface flex gap-4 p-5">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
                <Icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <p className="text-[11px] font-semibold tracking-wider text-muted uppercase">Step {index + 1}</p>
                <h2 className="mt-0.5 text-lg font-semibold text-ink">{step.title}</h2>
                <p className="mt-1.5 text-sm leading-relaxed text-muted">{step.text}</p>
              </div>
            </li>
          );
        })}
      </ol>

      <div className="mt-10 grid gap-5 lg:grid-cols-2">
        <section className="card-surface p-6">
          <h2 className="text-lg font-semibold text-ink">Bid rules at a glance</h2>
          <ul className="mt-3 space-y-2.5 text-sm leading-relaxed text-muted">
            <li>• The minimum next bid is the starting price when no bids exist, otherwise the current highest bid plus the minimum increment.</li>
            <li>• All money is handled with exact decimal arithmetic — no floating point rounding.</li>
            <li>• Accepted bids are immutable. They cannot be edited or deleted through ordinary admin screens.</li>
            <li>• A bidder must be signed in, active, and email-verified. Suspended accounts are blocked on every request.</li>
            <li>• Retried requests with the same idempotency key never create duplicate bids.</li>
          </ul>
        </section>
        <section className="card-surface p-6" id="terms">
          <h2 className="text-lg font-semibold text-ink">Sale confirmation & settlement</h2>
          <p className="mt-3 text-sm leading-relaxed text-muted">
            A winning bid is the highest qualifying bid at closing. Winning a bid may be subject to separate sale
            confirmation and settlement rules, including document verification and ownership transfer. This platform does
            not collect payments, deposits or escrow funds, and no payment button is provided until a real settlement flow
            is implemented.
          </p>
          <p className="mt-3 text-sm leading-relaxed text-muted">
            Reserve price: when an auction has a reserve, the highest bid must meet or exceed it for a sale to occur. If
            the reserve is not met, the auction is recorded as unsold and no bidder is declared the winner.
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <Link to="/auctions/live" className="inline-flex h-10 items-center rounded-[10px] bg-primary px-4 text-sm font-semibold text-[#04130d] hover:bg-primary-hover">
              Browse live auctions
            </Link>
            <Link to="/register" className="inline-flex h-10 items-center rounded-[10px] border border-border px-4 text-sm font-semibold text-ink hover:border-primary/50">
              Create an account
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}

export function InfoPage({ kind }: { kind: "terms" | "privacy" | "contact" }) {
  const content = {
    terms: {
      title: "Terms of use",
      intro: "These placeholder terms describe how the MotorMax live auction module operates in this release.",
      points: [
        "Bids are binding offers to purchase the listed vehicle, subject to separate sale confirmation and settlement.",
        "The server is the sole authority for bid acceptance, auction timing, extension decisions and winner determination.",
        "Accounts must provide accurate details and verify their email address before bidding. Suspended accounts cannot bid.",
        "Administrators may cancel an auction with a recorded reason; bids are preserved for audit purposes.",
        "No payment, deposit or escrow collection is provided in this release.",
      ],
    },
    privacy: {
      title: "Privacy policy",
      intro: "We collect only the data required to run live auctions securely.",
      points: [
        "Public bid activity uses privacy-preserving masked bidder labels — never names or email addresses.",
        "Account details, bids, notifications and audit records are stored in PostgreSQL.",
        "Session cookies are HttpOnly and SameSite-protected; state-changing requests are CSRF-protected.",
        "Private bidder information is never broadcast to auction rooms or included in public responses.",
        "Notification preferences let you control in-app and email updates.",
      ],
    },
    contact: {
      title: "Contact us",
      intro: "Questions about an auction, your account or a result? Our auctions team is here to help.",
      points: [
        "Email: support@motormax.example (placeholder address for this release).",
        "Support hours: Monday to Saturday, 9:00–18:00 PKT.",
        "Include the auction ID when contacting us about a specific vehicle or bid.",
        "For account suspension appeals, include your registered email address.",
        "Security issues: report responsibly to security@motormax.example.",
      ],
    },
  }[kind];

  return (
    <div className="container-page py-12 sm:py-16">
      <div className="max-w-3xl">
        <p className="text-[11px] font-semibold tracking-[0.18em] text-primary uppercase">MotorMax Auctions</p>
        <h1 className="mt-1 text-3xl font-extrabold text-ink sm:text-4xl">{content.title}</h1>
        <p className="mt-3 text-base leading-relaxed text-muted">{content.intro}</p>
        <ul className="mt-8 space-y-3">
          {content.points.map((point) => (
            <li key={point} className="card-surface p-4 text-sm leading-relaxed text-muted">
              {point}
            </li>
          ))}
        </ul>
        <p className="mt-8 text-sm text-muted">
          See also{" "}
          <Link to="/how-it-works" className="font-semibold text-primary hover:underline">
            How it works
          </Link>
          .
        </p>
      </div>
    </div>
  );
}

export function NotFoundPage() {
  return (
    <div className="container-page flex min-h-[60vh] flex-col items-center justify-center py-16 text-center">
      <p className="text-7xl font-extrabold text-primary/30">404</p>
      <h1 className="mt-3 text-2xl font-bold text-ink">This page took a wrong turn</h1>
      <p className="mt-2 max-w-md text-sm text-muted">The page you are looking for does not exist or has been moved.</p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <Link to="/" className="inline-flex h-11 items-center rounded-xl bg-primary px-5 text-sm font-semibold text-[#04130d] hover:bg-primary-hover">
          Back to home
        </Link>
        <Link to="/auctions/live" className="inline-flex h-11 items-center rounded-xl border border-border px-5 text-sm font-semibold text-ink hover:border-primary/50">
          Browse live auctions
        </Link>
      </div>
    </div>
  );
}
