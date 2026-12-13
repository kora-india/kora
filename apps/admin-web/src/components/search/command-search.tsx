"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import * as RadixDialog from "@radix-ui/react-dialog";
import {
  ArrowRight,
  Briefcase,
  GraduationCap,
  Loader2,
  ReceiptText,
  Search,
  Users,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@schoolos/utils";
import { can, type Permissions } from "@schoolos/types";
import { matchPages, pagesFor } from "@/lib/search-pages";
import { searchSchool, type SearchHit } from "@/lib/actions/search";
import {
  getFeeReceiptDetails,
  type FeeReceiptData,
} from "@/lib/actions/fee-allocator";
import { FeeReceiptModal } from "@/components/fees/fee-receipt-modal";

interface CommandSearchProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  role: string;
  /** A teacher's or accountant's permissions; admins see everything. */
  permissions?: Permissions;
  /** The super admin has no school, so only pages are searched. */
  hasSchool: boolean;
}

type Item =
  | { type: "page"; key: string; label: string; detail?: string; href: string }
  | { type: "hit"; key: string; hit: SearchHit };

const GROUPS: { kind: SearchHit["kind"]; label: string; icon: LucideIcon }[] = [
  { kind: "student", label: "Students", icon: Users },
  { kind: "teacher", label: "Teachers", icon: GraduationCap },
  { kind: "staff", label: "Staff", icon: Briefcase },
  { kind: "receipt", label: "Receipts", icon: ReceiptText },
];

const DEBOUNCE_MS = 200;

/** What the box can find, in words, for its placeholder and empty state. */
function searchableThings(
  role: string,
  permissions: Permissions | undefined,
  hasSchool: boolean,
) {
  if (!hasSchool) return "pages";
  const sees = (m: Parameters<typeof can>[1]) =>
    role === "SCHOOL_ADMIN" || (permissions ? can(permissions, m) : false);
  const things = [
    sees("students") && "students",
    sees("staff") && "teachers, staff",
    sees("fees") && "receipts",
    "pages",
  ].filter(Boolean) as string[];
  return things.length > 1
    ? `${things.slice(0, -1).join(", ")} and ${things[things.length - 1]}`
    : things[0];
}

export function CommandSearch({
  open,
  onOpenChange,
  role,
  permissions,
  hasSchool,
}: Readonly<CommandSearchProps>) {
  const router = useRouter();
  const listId = useId();
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [searched, setSearched] = useState("");
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [active, setActive] = useState(0);
  const [receipt, setReceipt] = useState<FeeReceiptData | null>(null);
  const [openingReceipt, setOpeningReceipt] = useState<string | null>(null);
  const latest = useRef(0);
  const listRef = useRef<HTMLDivElement>(null);

  const pages = useMemo(() => pagesFor(role, permissions), [role, permissions]);
  const things = searchableThings(role, permissions, hasSchool);

  // A fresh box each time it opens.
  useEffect(() => {
    if (open) return;
    setQuery("");
    setHits([]);
    setSearched("");
    setFailed(false);
    setActive(0);
  }, [open]);

  // Ask the server once typing pauses; only the latest answer counts.
  useEffect(() => {
    const q = query.trim();
    if (!hasSchool || q.length < 2) {
      latest.current++;
      setHits([]);
      setSearched(q);
      setLoading(false);
      return;
    }
    setLoading(true);
    const id = ++latest.current;
    const timer = setTimeout(async () => {
      try {
        const res = await searchSchool(q);
        if (id !== latest.current) return;
        setFailed("error" in res);
        setHits("error" in res ? [] : res.hits);
      } catch {
        if (id !== latest.current) return;
        setFailed(true);
        setHits([]);
      }
      setSearched(q);
      setLoading(false);
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query, hasSchool]);

  const { sections, items } = useMemo(() => {
    const matched = matchPages(query, pages, query.trim() ? 5 : 8);
    const pageItems: Item[] = matched.pages.map((p) => ({
      type: "page",
      key: `page:${p.href}`,
      label: p.label,
      detail: p.section,
      href: p.href,
    }));
    const pageSection = {
      label: query.trim() ? "Pages" : "Go to",
      icon: ArrowRight,
      items: pageItems,
    };
    const recordSections = GROUPS.map((g) => ({
      label: g.label,
      icon: g.icon,
      items: hits
        .filter((h) => h.kind === g.kind)
        .map(
          (hit): Item => ({ type: "hit", key: `${hit.kind}:${hit.id}`, hit }),
        ),
    }));
    // A page named like the query ("fee plan") comes first; otherwise people
    // and receipts do, and pages follow.
    const ordered = matched.named
      ? [pageSection, ...recordSections]
      : [...recordSections, pageSection];
    const shown = ordered.filter((s) => s.items.length > 0);
    return { sections: shown, items: shown.flatMap((s) => s.items) };
  }, [query, pages, hits]);

  // The first result is the one Enter opens, until the arrows move.
  useEffect(() => setActive(0), [items.length, searched]);

  useEffect(() => {
    listRef.current
      ?.querySelector(`[data-index="${active}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const choose = async (item: Item | undefined) => {
    if (!item) return;
    if (item.type === "page") {
      onOpenChange(false);
      router.push(item.href);
      return;
    }
    const { hit } = item;
    if (hit.href) {
      onOpenChange(false);
      router.push(hit.href);
      return;
    }
    if (hit.receiptNo) {
      setOpeningReceipt(hit.receiptNo);
      const res = await getFeeReceiptDetails(hit.receiptNo).catch(() => null);
      setOpeningReceipt(null);
      if (!res?.success || !res.data) {
        toast.error(res?.error || "Couldn't open that receipt");
        return;
      }
      onOpenChange(false);
      setReceipt(res.data);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (items.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => (i + 1) % items.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => (i - 1 + items.length) % items.length);
    } else if (e.key === "Home" && e.ctrlKey) {
      e.preventDefault();
      setActive(0);
    } else if (e.key === "End" && e.ctrlKey) {
      e.preventDefault();
      setActive(items.length - 1);
    } else if (e.key === "Enter") {
      e.preventDefault();
      void choose(items[active]);
    }
  };

  const q = query.trim();
  const waiting = loading || (hasSchool && q.length >= 2 && searched !== q);
  let index = -1;

  return (
    <>
      <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
        <RadixDialog.Portal>
          <RadixDialog.Overlay className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] data-[state=open]:animate-in data-[state=open]:fade-in-0" />
          <RadixDialog.Content
            aria-describedby={undefined}
            className="fixed left-1/2 top-[12vh] z-50 w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-2xl border bg-card shadow-2xl data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95"
          >
            <RadixDialog.Title className="sr-only">Search</RadixDialog.Title>
            <div className="flex items-center gap-3 border-b px-4">
              {waiting ? (
                <Loader2
                  className="h-4 w-4 shrink-0 animate-spin text-muted-foreground"
                  aria-hidden
                />
              ) : (
                <Search
                  className="h-4 w-4 shrink-0 text-muted-foreground"
                  aria-hidden
                />
              )}
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={onKeyDown}
                placeholder={`Search ${things}…`}
                role="combobox"
                aria-label="Search"
                aria-expanded={items.length > 0}
                aria-controls={listId}
                aria-autocomplete="list"
                aria-activedescendant={
                  items[active] ? `${listId}-${active}` : undefined
                }
                className="h-12 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
              />
              <kbd className="hidden rounded border bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground sm:inline">
                Esc
              </kbd>
            </div>

            <div
              ref={listRef}
              id={listId}
              role="listbox"
              aria-label="Results"
              className="max-h-[min(60vh,28rem)] overflow-y-auto p-2"
            >
              {sections.map((section) => (
                <div
                  key={section.label}
                  role="group"
                  aria-label={section.label}
                  className="mb-1 last:mb-0"
                >
                  <p
                    aria-hidden
                    className="px-2 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"
                  >
                    {section.label}
                  </p>
                  {section.items.map((item) => {
                    index++;
                    const i = index;
                    const selected = i === active;
                    const Icon = section.icon;
                    const title =
                      item.type === "page" ? item.label : item.hit.title;
                    const detail =
                      item.type === "page" ? item.detail : item.hit.detail;
                    const busy =
                      item.type === "hit" &&
                      openingReceipt !== null &&
                      item.hit.receiptNo === openingReceipt;
                    return (
                      <div
                        key={item.key}
                        id={`${listId}-${i}`}
                        data-index={i}
                        role="option"
                        aria-selected={selected}
                        onMouseMove={() => !selected && setActive(i)}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => void choose(item)}
                        className={cn(
                          "flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2 text-sm",
                          selected
                            ? "bg-violet-50 text-violet-900 dark:bg-violet-900/30 dark:text-violet-100"
                            : "text-foreground",
                        )}
                      >
                        <span
                          className={cn(
                            "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg",
                            selected
                              ? "bg-violet-100 text-violet-700 dark:bg-violet-900/60 dark:text-violet-200"
                              : "bg-muted text-muted-foreground",
                          )}
                        >
                          {busy ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Icon className="h-4 w-4" aria-hidden />
                          )}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">
                            {title}
                          </span>
                          {detail && (
                            <span className="block truncate text-xs text-muted-foreground">
                              {detail}
                            </span>
                          )}
                        </span>
                        {selected && (
                          <kbd className="hidden shrink-0 rounded border bg-background px-1.5 py-0.5 text-[10px] text-muted-foreground sm:inline">
                            ↵
                          </kbd>
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}

              {items.length === 0 && (
                <div className="px-4 py-10 text-center text-sm text-muted-foreground">
                  {waiting ? (
                    "Searching…"
                  ) : failed ? (
                    "Search isn't working right now. Try again in a moment."
                  ) : (
                    <>
                      Nothing matches “{q}”.
                      <span className="mt-1 block text-xs">
                        Try part of a name, or an admission, roll, phone or
                        receipt number.
                      </span>
                    </>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center gap-4 border-t px-4 py-2 text-[11px] text-muted-foreground">
              <span>
                <kbd className="font-sans">↑↓</kbd> to move
              </span>
              <span>
                <kbd className="font-sans">↵</kbd> to open
              </span>
              <span className="ml-auto hidden sm:inline">
                Spelling needn't be exact
              </span>
            </div>
          </RadixDialog.Content>
        </RadixDialog.Portal>
      </RadixDialog.Root>

      {/* On <body>: the top bar's backdrop blur would otherwise hold this
          full-screen modal inside the bar. */}
      {receipt &&
        createPortal(
          <FeeReceiptModal
            isOpen
            onClose={() => setReceipt(null)}
            receiptData={receipt}
          />,
          document.body,
        )}
    </>
  );
}
