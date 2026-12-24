import { useEffect, useState } from "react";
import { Camera, ChevronLeft, ChevronRight } from "lucide-react";

import type { VehicleImage } from "@/types/api";

export function VehicleGallery({ images, title }: { images: VehicleImage[]; title: string }) {
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    setActiveIndex(0);
  }, [images]);

  if (images.length === 0) {
    return (
      <div className="flex aspect-[16/10] w-full flex-col items-center justify-center gap-2 rounded-2xl border border-border bg-black/30 text-muted">
        <Camera className="h-6 w-6" aria-hidden="true" />
        <p className="text-sm">No vehicle images available</p>
      </div>
    );
  }

  const active = images[Math.min(activeIndex, images.length - 1)];
  const go = (delta: number) => setActiveIndex((current) => (current + delta + images.length) % images.length);

  return (
    <div className="space-y-3">
      <div className="group relative aspect-[16/10] w-full overflow-hidden rounded-2xl border border-border bg-black/40">
        <img src={active.url} alt={active.alt_text || title} className="h-full w-full object-cover" />
        {images.length > 1 ? (
          <>
            <button
              type="button"
              onClick={() => go(-1)}
              aria-label="Previous image"
              className="absolute top-1/2 left-3 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-white/15 bg-black/60 text-white backdrop-blur transition hover:border-primary/60 hover:text-primary"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => go(1)}
              aria-label="Next image"
              className="absolute top-1/2 right-3 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-white/15 bg-black/60 text-white backdrop-blur transition hover:border-primary/60 hover:text-primary"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
            <span className="absolute right-3 bottom-3 rounded-full bg-black/70 px-2.5 py-1 text-xs font-medium text-white tabular-nums">
              {activeIndex + 1} / {images.length}
            </span>
          </>
        ) : null}
      </div>
      {images.length > 1 ? (
        <div className="grid grid-cols-4 gap-2 sm:grid-cols-5" role="list" aria-label="Vehicle images">
          {images.map((image, index) => (
            <button
              key={image.id}
              type="button"
              role="listitem"
              onClick={() => setActiveIndex(index)}
              aria-label={`Show image ${index + 1}`}
              aria-pressed={index === activeIndex}
              className={`aspect-[16/10] overflow-hidden rounded-lg border-2 transition ${
                index === activeIndex ? "border-primary" : "border-transparent opacity-70 hover:opacity-100"
              }`}
            >
              <img src={image.url} alt={image.alt_text || `${title} thumbnail ${index + 1}`} className="h-full w-full object-cover" />
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
