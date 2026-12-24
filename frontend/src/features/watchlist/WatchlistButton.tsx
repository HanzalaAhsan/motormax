import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Heart } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";

import { useAuth } from "@/features/auth/AuthProvider";
import { watchlistApi } from "@/features/watchlist/api";
import { cn } from "@/lib/utils";

export function WatchlistButton({
  auctionId,
  watchlisted,
  variant = "icon",
  className,
}: {
  auctionId: string;
  watchlisted: boolean;
  variant?: "icon" | "full";
  className?: string;
}) {
  const { isAuthenticated } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();

  const mutation = useMutation({
    mutationFn: async () => {
      if (watchlisted) {
        await watchlistApi.remove(auctionId);
      } else {
        await watchlistApi.add(auctionId);
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["watchlist"] });
      queryClient.invalidateQueries({ queryKey: ["auction", auctionId] });
      queryClient.invalidateQueries({ queryKey: ["auction-lists"] });
      queryClient.invalidateQueries({ queryKey: ["me"] });
    },
  });

  const onClick = (event: React.MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    if (!isAuthenticated) {
      navigate(`/login?next=${encodeURIComponent(location.pathname + location.search)}`);
      return;
    }
    mutation.mutate();
  };

  if (variant === "full") {
    return (
      <button
        type="button"
        onClick={onClick}
        disabled={mutation.isPending}
        aria-pressed={watchlisted}
        className={cn(
          "inline-flex h-10 items-center justify-center gap-2 rounded-[10px] border px-4 text-sm font-semibold transition disabled:opacity-60",
          watchlisted
            ? "border-primary/50 bg-primary/10 text-primary hover:bg-primary/20"
            : "border-border bg-surface-elevated text-ink hover:border-primary/50",
          className,
        )}
      >
        <Heart className={cn("h-4 w-4", watchlisted && "fill-current")} aria-hidden="true" />
        {watchlisted ? "Watching" : "Add to watchlist"}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={mutation.isPending}
      aria-label={watchlisted ? "Remove from watchlist" : "Add to watchlist"}
      aria-pressed={watchlisted}
      title={watchlisted ? "Remove from watchlist" : "Add to watchlist"}
      className={cn(
        "inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/10 bg-black/55 text-ink backdrop-blur transition hover:border-primary/60 hover:text-primary disabled:opacity-60",
        watchlisted && "border-primary/60 bg-primary/20 text-primary",
        className,
      )}
    >
      <Heart className={cn("h-4 w-4", watchlisted && "fill-current")} aria-hidden="true" />
    </button>
  );
}
