"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { searchPlayersForPalette } from "../../_actions";

/** Ctrl+K: find any player from anywhere, land on their chat. */
export default function CommandPalette() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<Array<{ id: string; name: string; email: string | null }>>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((v) => !v);
      }
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (open) {
      setQ("");
      setRows([]);
      setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [open]);

  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-[90] flex items-start justify-center bg-black/60 p-4 pt-[12vh] backdrop-blur-sm"
      onClick={() => setOpen(false)}
    >
      <div
        className="w-full max-w-md overflow-hidden rounded-2xl border border-gold/40 bg-[#151a26] shadow-[0_24px_64px_rgba(0,0,0,.6)]"
        onClick={(e) => e.stopPropagation()}
      >
        <input
          ref={inputRef}
          value={q}
          onChange={(e) => {
            const value = e.target.value;
            setQ(value);
            if (timerRef.current) clearTimeout(timerRef.current);
            timerRef.current = setTimeout(() => {
              void searchPlayersForPalette(value).then(setRows).catch(() => setRows([]));
            }, 180);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && rows[0]) {
              setOpen(false);
              router.push(`/admin?player=${rows[0].id}`);
            }
          }}
          placeholder="Search player by name or email…"
          className="w-full border-b border-surface-border bg-transparent px-4 py-3.5 text-sm text-text-primary outline-none placeholder:text-text-muted"
        />
        <div className="max-h-72 overflow-y-auto p-1.5">
          {rows.length === 0 ? (
            <p className="px-3 py-4 text-center text-xs text-text-muted">
              {q.trim() ? "No player found" : "Type a name — Enter opens the first match"}
            </p>
          ) : (
            rows.map((r, i) => (
              <button
                key={r.id}
                type="button"
                onClick={() => {
                  setOpen(false);
                  router.push(`/admin?player=${r.id}`);
                }}
                className="flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left transition hover:bg-surface-elevated"
              >
                <span className="text-sm font-semibold text-text-primary">{r.name}</span>
                <span className="text-[11px] text-text-muted">{r.email ?? "guest"}{i === 0 ? " · Enter" : ""}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
