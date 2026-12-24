import { useEffect, useState } from "react";

import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Field, Input, Select } from "@/components/ui/Field";
import type { FilterOptions } from "@/types/api";

export interface AuctionFilters {
  q: string;
  make: string;
  model: string;
  body_type: string;
  transmission: string;
  fuel_type: string;
  year_min: string;
  year_max: string;
  location: string;
}

export const EMPTY_FILTERS: AuctionFilters = {
  q: "",
  make: "",
  model: "",
  body_type: "",
  transmission: "",
  fuel_type: "",
  year_min: "",
  year_max: "",
  location: "",
};

export function countActiveFilters(filters: AuctionFilters): number {
  return (Object.keys(EMPTY_FILTERS) as (keyof AuctionFilters)[]).filter((key) => key !== "q" && filters[key] !== "").length;
}

export function FilterDrawer({
  open,
  onClose,
  options,
  value,
  onApply,
}: {
  open: boolean;
  onClose: () => void;
  options?: FilterOptions;
  value: AuctionFilters;
  onApply: (filters: AuctionFilters) => void;
}) {
  const [draft, setDraft] = useState<AuctionFilters>(value);

  useEffect(() => {
    if (open) setDraft(value);
  }, [open, value]);

  const update = (key: keyof AuctionFilters) => (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setDraft((current) => ({ ...current, [key]: event.target.value }));

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Filter auctions"
      description="Narrow live and upcoming auctions by vehicle details."
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={() => setDraft((d) => ({ ...EMPTY_FILTERS, q: d.q }))}>
            Clear all
          </Button>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() => {
              onApply(draft);
              onClose();
            }}
          >
            Apply filters
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Make" htmlFor="filter-make">
          <Select id="filter-make" value={draft.make} onChange={update("make")}>
            <option value="">Any make</option>
            {(options?.makes ?? []).map((make) => (
              <option key={make} value={make}>
                {make}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Model" htmlFor="filter-model">
          <Input id="filter-model" value={draft.model} onChange={update("model")} placeholder="e.g. Corolla" />
        </Field>
        <Field label="Body type" htmlFor="filter-body">
          <Select id="filter-body" value={draft.body_type} onChange={update("body_type")}>
            <option value="">Any body type</option>
            {(options?.body_types ?? []).map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Transmission" htmlFor="filter-transmission">
          <Select id="filter-transmission" value={draft.transmission} onChange={update("transmission")}>
            <option value="">Any transmission</option>
            {(options?.transmissions ?? []).map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Fuel type" htmlFor="filter-fuel">
          <Select id="filter-fuel" value={draft.fuel_type} onChange={update("fuel_type")}>
            <option value="">Any fuel type</option>
            {(options?.fuel_types ?? []).map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Location" htmlFor="filter-location">
          <Input id="filter-location" value={draft.location} onChange={update("location")} placeholder="e.g. Lahore" />
        </Field>
        <Field label="Year from" htmlFor="filter-year-min">
          <Select id="filter-year-min" value={draft.year_min} onChange={update("year_min")}>
            <option value="">Any year</option>
            {(options?.years ?? []).map((year) => (
              <option key={year} value={year}>
                {year}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Year to" htmlFor="filter-year-max">
          <Select id="filter-year-max" value={draft.year_max} onChange={update("year_max")}>
            <option value="">Any year</option>
            {(options?.years ?? []).map((year) => (
              <option key={year} value={year}>
                {year}
              </option>
            ))}
          </Select>
        </Field>
      </div>
    </Dialog>
  );
}
