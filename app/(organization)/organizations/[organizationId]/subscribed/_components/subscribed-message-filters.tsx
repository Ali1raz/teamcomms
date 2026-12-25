"use client";

import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import {
  hasActiveSubscribedMessageFilters,
  useSubscribedMessageFilters,
} from "../search-params";

export function SubscribedMessageFilters() {
  const [filters, setFilters] = useSubscribedMessageFilters();
  const [search, setSearch] = useState(filters.search);
  const debouncedSearch = useDebouncedValue(search);
  const lastPushedRef = useRef(filters.search);

  useEffect(() => {
    if (filters.search === lastPushedRef.current) {
      return;
    }

    lastPushedRef.current = filters.search;
    setSearch(filters.search);
  }, [filters.search]);

  useEffect(() => {
    if (search !== debouncedSearch || debouncedSearch === filters.search) {
      return;
    }

    lastPushedRef.current = debouncedSearch;
    setFilters({ search: debouncedSearch, page: 1 });
  }, [search, debouncedSearch, filters.search, setFilters]);

  const isFiltered = hasActiveSubscribedMessageFilters(filters);

  function reset() {
    setSearch("");
    setFilters({ search: null, page: 1 });
  }

  return (
    <div className="flex flex-wrap items-center gap-2 justify-between">
      <div className="flex items-center gap-2 sm:max-w-xs w-full">
        <Input
          aria-label="Search subscribed messages"
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search subscribed messages..."
          value={search}
        />
        {isFiltered && (
          <Button type="button" onClick={reset} variant="outline">
            <X className="size-4" aria-hidden="true" />
            <span className="hidden sm:flex">Reset</span>
          </Button>
        )}
      </div>
    </div>
  );
}
