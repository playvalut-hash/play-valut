"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import type { DashboardAnalytics } from "../../../_actions";

const SERIES = [
  { key: "messages", label: "Messages", color: "var(--color-gold)" },
  { key: "deposits", label: "Deposits", color: "#f0cd6a" },
  { key: "newPlayers", label: "New customers", color: "#a9e5c8" },
  { key: "freeplay", label: "Freeplay", color: "#f2977c" },
] as const;

type SeriesKey = (typeof SERIES)[number]["key"];

function LineChart({ data }: { data: DashboardAnalytics }) {
  const [active, setActive] = useState<SeriesKey>("messages");
  const [hover, setHover] = useState<number | null>(null);
  const values = data.days.map((d) => d[active]);
  const max = Math.max(...values, 1);
  const W = 720;
  const H = 220;
  const pts = values.map((v, i) => [
    (i / (values.length - 1)) * (W - 24) + 12,
    H - 24 - (v / max) * (H - 48),
  ] as const);
  const path = pts.map((p, i) => `${i === 0 ? "M" : "L"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
  const color = SERIES.find((s) => s.key === active)?.color ?? "var(--color-gold)";
  return (
    <div className="rounded-3xl border border-line bg-gradient-to-br from-card to-surface-input p-5 shadow-[0_18px_44px_rgba(0,0,0,.35)]">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-sm font-bold text-text-primary">Last 30 days</h2>
        {SERIES.map((s) => (
          <button
            key={s.key}
            type="button"
            onClick={() => setActive(s.key)}
            className="rounded-full px-3 py-1 text-[11px] font-bold transition hover:scale-105"
            style={{
              background: active === s.key ? s.color : "transparent",
              color: active === s.key ? "var(--color-gold-ink)" : s.color,
              border: `1px solid ${s.color}`,
            }}
          >
            {s.label}
          </button>
        ))}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`${active} chart`}>
        <defs>
          <linearGradient id="pvFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.35" />
            <stop offset="100%" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={`${path} L${W - 12},${H - 24} L12,${H - 24} Z`} fill="url(#pvFill)" />
        <path d={path} fill="none" stroke={color} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
        {pts.map((p, i) => (
          <circle
            key={i}
            cx={p[0]}
            cy={p[1]}
            r={hover === i ? 6 : 3}
            fill={color}
            className="cursor-pointer transition-all"
            onMouseEnter={() => setHover(i)}
            onMouseLeave={() => setHover(null)}
          >
            <title>{`${data.days[i].date}: ${values[i]}`}</title>
          </circle>
        ))}
      </svg>
      <p className="mt-1 text-center text-xs text-text-muted">
        {hover !== null
          ? `${data.days[hover].date} — ${values[hover]} ${active}`
          : `Peak ${max} · hover a point for the day`}
      </p>
    </div>
  );
}

function PieChart({ data }: { data: DashboardAnalytics }) {
  const parts = [
    { label: "Messages", value: data.totals.messages30d, color: "var(--color-gold)" },
    { label: "Deposits", value: data.totals.deposits30d, color: "#f0cd6a" },
    { label: "Freeplay", value: data.totals.freeplay30d, color: "#f2977c" },
    { label: "Guests", value: data.totals.guests, color: "#a9e5c8" },
  ];
  const total = Math.max(parts.reduce((s, p) => s + p.value, 0), 1);
  let acc = 0;
  const slices = parts.map((p) => {
    const start = (acc / total) * Math.PI * 2;
    acc += p.value;
    const end = (acc / total) * Math.PI * 2;
    const large = end - start > Math.PI ? 1 : 0;
    const x1 = 90 + 78 * Math.sin(start);
    const y1 = 90 - 78 * Math.cos(start);
    const x2 = 90 + 78 * Math.sin(end);
    const y2 = 90 - 78 * Math.cos(end);
    return { ...p, d: `M90,90 L${x1.toFixed(1)},${y1.toFixed(1)} A78,78 0 ${large} 1 ${x2.toFixed(1)},${y2.toFixed(1)} Z` };
  });
  return (
    <div className="rounded-3xl border border-line bg-gradient-to-br from-card to-surface-input p-5">
      <h2 className="mb-3 text-sm font-bold text-text-primary">Activity mix (30 days)</h2>
      <div className="flex items-center gap-4">
        <svg viewBox="0 0 180 180" className="h-36 w-36 shrink-0">
          {slices.map((s) => (
            <path key={s.label} d={s.d} fill={s.color} opacity="0.88" className="transition hover:opacity-100">
              <title>{`${s.label}: ${s.value}`}</title>
            </path>
          ))}
          <circle cx="90" cy="90" r="38" fill="var(--color-surface-input)" />
          <text x="90" y="87" textAnchor="middle" fill="var(--color-ink)" fontSize="17" fontWeight="800">
            {data.totals.players}
          </text>
          <text x="90" y="104" textAnchor="middle" fill="var(--color-ink-2)" fontSize="9">
            total customers
          </text>
        </svg>
        <ul className="space-y-1.5 text-xs">
          {parts.map((p) => (
            <li key={p.label} className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: p.color }} />
              <span className="text-text-secondary">{p.label}</span>
              <b className="ml-auto pl-4 text-text-primary">{p.value}</b>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export default function DashboardAnalyticsView({ data }: { data: DashboardAnalytics }) {
  const compare = useMemo(
    () => [
      { label: "Messages", today: data.today.messages, yday: data.yesterday.messages },
      { label: "Deposits", today: data.today.deposits, yday: data.yesterday.deposits },
      { label: "New customers", today: data.today.newPlayers, yday: data.yesterday.newPlayers },
      { label: "Freeplay", today: data.today.freeplay, yday: data.yesterday.freeplay },
    ],
    [data],
  );
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {compare.map((c) => {
          const up = c.today >= c.yday;
          return (
            <div
              key={c.label}
              className="rounded-3xl border border-line bg-gradient-to-br from-card to-surface-input p-4 transition hover:-translate-y-0.5 hover:border-gold/50"
            >
              <p className="text-[12px] font-medium text-text-secondary">{c.label} today</p>
              <p className="mt-1 text-[26px] font-extrabold text-text-primary">{c.today}</p>
              <p className={`text-[12px] font-semibold ${up ? "text-emerald-400" : "text-rose-400"}`}>
                {up ? "▲" : "▼"} {Math.abs(c.today - c.yday)} vs yesterday ({c.yday})
              </p>
            </div>
          );
        })}
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <LineChart data={data} />
        </div>
        <PieChart data={data} />
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="rounded-3xl border border-line bg-card p-5">
          <h2 className="mb-3 text-sm font-bold text-text-primary">Daily report</h2>
          <div className="space-y-2">
            {data.reportLines.map((line, i) => (
              <div
                key={i}
                className="max-w-[92%] rounded-2xl rounded-bl-md bg-surface-input px-3.5 py-2 text-[12.5px] leading-relaxed text-text-primary shadow"
                style={{ animation: `pvRise .4s ease ${i * 0.07}s both` }}
              >
                {line}
              </div>
            ))}
          </div>
          <style>{`@keyframes pvRise { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }`}</style>
        </div>

        <div className="rounded-3xl border border-line bg-card p-5">
          <h2 className="mb-3 text-sm font-bold text-text-primary">Most active customers (30 days)</h2>
          {data.topPlayers.length === 0 ? (
            <p className="text-xs text-text-muted">No customer messages yet.</p>
          ) : (
            <ul className="space-y-1">
              {data.topPlayers.map((p) => (
                <li key={p.id}>
                  <Link
                    href={`/admin?player=${p.id}`}
                    className="flex items-center justify-between rounded-xl px-3 py-2 text-sm transition hover:bg-surface-elevated"
                  >
                    <span className="font-semibold text-text-primary">{p.name}</span>
                    <span className="rounded-full bg-gold/15 px-2 py-0.5 text-[11px] font-bold text-gold">
                      {p.messages} msgs
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-3xl border border-line bg-card p-5">
          <h2 className="mb-3 text-sm font-bold text-text-primary">Agents</h2>
          <ul className="space-y-2">
            {data.agents.map((a) => (
              <li key={a.name} className="flex items-center gap-2.5 text-sm">
                <span className={`h-2.5 w-2.5 rounded-full ${a.online ? "bg-emerald-400 shadow-[0_0_8px_#34d399]" : "bg-zinc-600"}`} />
                <span className="font-semibold text-text-primary">{a.name}</span>
                <span className="text-[11px] uppercase tracking-wide text-text-muted">{a.role.replace("_", " ")}</span>
                <span className="ml-auto text-[11px] text-text-muted">
                  {a.online ? "online" : a.lastSeen ? `seen ${new Date(a.lastSeen).toLocaleTimeString()}` : "—"}
                </span>
              </li>
            ))}
          </ul>
          <div className="mt-4 grid grid-cols-2 gap-2 text-center">
            <div className="rounded-2xl bg-surface-input p-3">
              <p className="text-lg font-extrabold text-text-primary">{data.totals.players}</p>
              <p className="text-[11px] text-text-muted">total customers</p>
            </div>
            <div className="rounded-2xl bg-surface-input p-3">
              <p className="text-lg font-extrabold text-emerald-400">${data.totals.depositTotal30d.toFixed(0)}</p>
              <p className="text-[11px] text-text-muted">approved deposits 30d</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
