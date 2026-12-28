"use client";

import { useRef, useState } from "react";
import type { SpinPrize } from "@/lib/spin";
import { spinWheel, type SpinRecord } from "./_actions";

/** Segment fills: deep greens with one gold accent, matte, no neon. */
const SEGMENT_FILLS = [
  "#0b3d2e",
  "#35b779",
  "#083829",
  "#1d7a52",
  "#062b20",
  "#d4af37",
  "#0e4b39",
  "#2a9d6e",
  "#083829",
  "#35b779",
  "#0b3d2e",
  "#1d7a52",
];

export default function SpinWheel({
  prizes,
  isGuest,
  initialSpins,
  initialBalance,
  initialSpinsLeft,
  setupPending,
}: {
  prizes: SpinPrize[];
  isGuest: boolean;
  initialSpins: SpinRecord[];
  initialBalance: number;
  initialSpinsLeft: number;
  setupPending: boolean;
}) {
  const [rotation, setRotation] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [spins, setSpins] = useState<SpinRecord[]>(initialSpins);
  const [balance, setBalance] = useState(initialBalance);
  const [spinsLeft, setSpinsLeft] = useState(initialSpinsLeft);
  const [error, setError] = useState<string | null>(null);
  const [resultLine, setResultLine] = useState<string | null>(null);
  const turnsRef = useRef(0);

  const segment = 360 / prizes.length;
  const gradient = prizes
    .map((_, i) => {
      const fill = SEGMENT_FILLS[i % SEGMENT_FILLS.length];
      return `${fill} ${i * segment}deg ${(i + 1) * segment}deg`;
    })
    .join(", ");

  async function onSpin() {
    if (spinning || spinsLeft <= 0) return;
    setError(null);
    setSpinning(true);
    const result = await spinWheel();
    if (!result.ok) {
      setSpinning(false);
      setError(result.error);
      return;
    }
    // Land the winning segment under the top pointer: segment i
    // spans [i*seg, (i+1)*seg) clockwise from the top, so rotate
    // by full turns minus its centre angle.
    turnsRef.current += 5;
    const centre = result.prizeIndex * segment + segment / 2;
    setRotation(turnsRef.current * 360 - centre);
    window.setTimeout(() => {
      setSpinning(false);
      setSpins((prev) => [
        ...prev,
        {
          spinNumber: result.spinNumber,
          label: result.prizeLabel,
          points: result.delta,
        },
      ]);
      setBalance(result.balance);
      setSpinsLeft(result.spinsLeft);
      setResultLine(result.message);
    }, 4200);
  }

  const canSpin = !isGuest && spinsLeft > 0 && !spinning && !setupPending;

  return (
    <div className="flex flex-col items-center">
      <div className="mb-4 flex items-center gap-2">
        <span className="rounded-full border border-gold/40 bg-gold/10 px-4 py-1.5 text-sm font-extrabold text-gold">
          Coins: {balance}
        </span>
        <span className="rounded-full border border-line bg-surface-card px-4 py-1.5 text-sm font-bold text-text-secondary">
          {spinsLeft} free {spinsLeft === 1 ? "spin" : "spins"} left today
        </span>
      </div>
      <div className="relative mt-2">
        {/* Pointer */}
        <div
          aria-hidden
          className="absolute -top-1 left-1/2 z-10 h-0 w-0 -translate-x-1/2 border-x-[11px] border-t-[18px] border-x-transparent border-t-[#d4af37] drop-shadow"
        />
        <div
          role="img"
          aria-label={`Prize wheel with ${prizes.length} prizes`}
          className="relative h-[300px] w-[300px] rounded-full border-4 border-[#35b779]/50 shadow-[0_18px_50px_rgba(0,0,0,0.5)] sm:h-[340px] sm:w-[340px]"
          style={{
            background: `conic-gradient(from 0deg, ${gradient})`,
            transform: `rotate(${rotation}deg)`,
            transition: spinning
              ? "transform 4.2s cubic-bezier(0.12, 0.8, 0.08, 1)"
              : undefined,
          }}
        >
          {prizes.map((prize, i) => (
            <span
              key={`${prize.label}-${i}`}
              className="absolute left-1/2 top-1/2 origin-left text-[11px] font-extrabold uppercase tracking-wide text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)] sm:text-xs"
              style={{
                transform: `rotate(${i * segment + segment / 2 - 90}deg) translateX(58px)`,
                width: "86px",
              }}
            >
              {prize.label}
            </span>
          ))}
          <span className="absolute left-1/2 top-1/2 flex h-16 w-16 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-[#35b779]/60 bg-[#062b20] text-center text-[10px] font-extrabold uppercase leading-tight text-[#35b779]">
            Spin
            <br />
            &amp; Win
          </span>
        </div>
      </div>

      {error ? (
        <p
          role="alert"
          className="mt-5 max-w-sm rounded-xl border border-danger/40 bg-danger/10 px-4 py-2.5 text-center text-sm font-semibold text-danger"
        >
          {error}
        </p>
      ) : null}

      {resultLine ? (
        <p className="mt-5 max-w-sm text-center text-sm font-semibold leading-relaxed text-text-secondary">
          {resultLine}
        </p>
      ) : null}

      {spins.length > 0 ? (
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          {spins.map((spin) => (
            <span
              key={spin.spinNumber}
              className="rounded-full border border-line bg-surface-card px-3 py-1 text-xs font-bold text-text-secondary"
            >
              Spin {spin.spinNumber}: {spin.label}
            </span>
          ))}
        </div>
      ) : null}

      {isGuest ? (
        <div className="mt-6 w-full max-w-sm rounded-2xl border border-line bg-surface-card px-5 py-4 text-center">
          <p className="text-sm leading-relaxed text-text-secondary">
            Activate your account first, then your 3 free spins are
            ready every day.
          </p>
        </div>
      ) : setupPending ? (
        <p className="mt-6 max-w-sm text-center text-sm font-semibold text-text-secondary">
          Spin &amp; Win is being set up. Please check back in a little
          while.
        </p>
      ) : spinsLeft <= 0 ? (
        <div className="mt-6 w-full max-w-sm rounded-2xl border border-gold/30 bg-gold/10 px-5 py-4 text-center">
          <p className="font-display text-lg font-extrabold text-gold">
            Coins: {balance}
          </p>
          <p className="mt-1 text-sm leading-relaxed text-text-secondary">
            All 3 free spins used today. Your next 3 spins reset
            tomorrow. Good luck.
          </p>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => void onSpin()}
          disabled={!canSpin}
          className="mt-6 min-h-[52px] rounded-full bg-gold px-10 font-display text-base font-extrabold text-gold-ink shadow-[0_10px_30px_rgba(53,183,121,0.35)] transition hover:brightness-110 disabled:opacity-60"
        >
          {spinning ? "Spinning..." : `Spin free (${spinsLeft} left)`}
        </button>
      )}
    </div>
  );
}
