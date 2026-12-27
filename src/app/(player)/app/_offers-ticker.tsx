"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { TagIcon } from "@/components/icons";

import {
  getTickerSnapshot,
  subscribeTicker,
  type LiveTickerOffer,
  type TickerState,
} from "./_ticker-store";

/** Offers ticker — live, no page reload.
 *
 * - Mobile: a top bar with a measured conveyor (see below), offers
 *   sliding right-to-left, news-ticker style, pinned at the very top
 *   while the page scrolls, including above the support chat.
 * - Desktop: a right rail, a touch narrower than the left sidebar,
 *   offers rising bottom-to-top like live comments — slow (20s
 *   each), staggered (a new one enters every 15s, when the
 *   previous is near the top), so the rail is never empty and
 *   offers follow one after another with distance.
 *
 * Both pieces stay mounted (returning null while hidden) and follow
 * the live store, so an added offer appears instantly, a
 * paused/deleted/expired offer vanishes instantly, and the on/off
 * switch hides the whole ticker instantly — the player never reloads.
 * Tapping an offer sends "I am interested in {offer}" into the
 * player's support thread (the same send path as a typed message,
 * so support is notified of it like any other message) and opens
 * the chat so support can answer. (Hover-pause was removed: a
 * cursor resting on the ticker froze it and read as broken.) */

/** Clicking a running offer: the interest text must show INSTANTLY
 *  in the chat, not after a server round trip — so the click never
 *  awaits a send. Cross-page, it stores the message and lets the
 *  Link navigate; the chat page consumes the key on mount and
 *  sends through its own send path (instant echo, same failure
 *  handling as a typed message). Same-page — the layout renders
 *  the ticker above/beside the chat too, so a click there would
 *  not remount the page — it dispatches an event the chat page
 *  listens for instead. */
const OFFER_INTEREST_KEY = "pv_offer_interest";


/** Countdown label for expiring offers: "· ends in 5h 12m". */
function countdownLabel(expiresAt: string | null): string {
  if (!expiresAt) return "";
  const ms = new Date(expiresAt).getTime() - Date.now();
  if (ms <= 0) return "";
  const mins = Math.floor(ms / 60000);
  if (mins < 60) return ` · ends in ${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 48) return ` · ends in ${hours}h ${mins % 60}m`;
  return ` · ends in ${Math.floor(hours / 24)}d`;
}

function handleOfferClick(
  e: ReactMouseEvent<HTMLAnchorElement>,
  text: string,
): void {
  const message = `I am interested in ${text}`;
  if (window.location.pathname === "/app/chat") {
    e.preventDefault();
    window.dispatchEvent(
      new CustomEvent<string>("pv:offer-interest", { detail: message }),
    );
  } else {
    sessionStorage.setItem(OFFER_INTEREST_KEY, message);
  }
}

function useLiveTicker(initial: TickerState): TickerState {
  const [state, setState] = useState(initial);
  useEffect(
    () => subscribeTicker(() => setState(getTickerSnapshot())),
    [],
  );
  return state;
}

/** Cycles through live offers, one crossing at a time. The position
 *  wraps with modulo, so a deleted offer is replaced instantly by
 *  whatever now sits at that position — no stale card lingers until
 *  its crossing would have ended. The cycle counter forces a fresh
 *  animation even when the same lone offer comes around again. */
function useTickerCycle(offers: LiveTickerOffer[]) {
  const [pos, setPos] = useState(0);
  const [cycle, setCycle] = useState(0);
  const current =
    offers.length === 0 ? null : offers[pos % offers.length];
  const advance = () => {
    setPos((p) => p + 1);
    setCycle((c) => c + 1);
  };
  return { current, cycle, advance };
}

/** Mobile ticker: a measured conveyor, not a blind loop.
 *
 * Two slots take turns crossing the bar. Each slot measures its own
 * text width (and the bar's width) before it starts, then runs at a
 * constant ~30px/s — so a long offer gets a proportionally longer
 * crossing (its length sets its time; it never rushes, and it never
 * overwrites the next offer). The next slot starts a short gap
 * AFTER the current one's tail clears the right edge (delay =
 * current width / speed + gap), so consecutive offers run with a
 * visible distance between them instead of back-to-back, while the
 * bar itself is never empty: the next offer is already entering
 * long before the current one leaves. A LONE offer is the
 * exception: it runs on a single slot looping in pure CSS, so it
 * is never on screen twice at once (two staggered copies of one
 * offer read as a duplicate). The list key above remounts the
 * whole conveyor on any real list change, restarting it from the
 * first offer instantly. */

const TICKER_SPEED_PX_S = 30;
/** Visible distance between consecutive mobile offers: 3s at
 *  ~30px/s ≈ 90px of clear bar between two texts. */
const CONVEYOR_GAP_S = 3;

interface ConveyorSlotState {
  offer: LiveTickerOffer;
  round: number;
  /** Seconds before this run starts (tail-clear stagger + gap). */
  delay: number;
  /** Measured text width, once laid out. */
  width: number | null;
  /** Seconds for this run, once measured. */
  duration: number | null;
}

function ConveyorSlot({
  slot,
  onMeasured,
  onEnd,
  infinite,
  onOfferClick,
}: {
  slot: ConveyorSlotState;
  onMeasured: (width: number, barWidth: number) => void;
  onEnd: () => void;
  /** A lone offer loops in pure CSS — no JS restart, no second copy. */
  infinite?: boolean;
  onOfferClick: (
    e: ReactMouseEvent<HTMLAnchorElement>,
    text: string,
  ) => void;
}) {
  // Measure-then-animate: the slot first lays out hidden (no animation
  // class, so no instant 0s run firing animationEnd), reports its
  // width via a callback ref, and only then animates with its measured
  // duration. The ref guard skips re-measuring after the width lands.
  const measureRef = useCallback(
    (el: HTMLAnchorElement | null) => {
      if (!el || slot.width !== null) return;
      const barWidth =
        (el.offsetParent as HTMLElement | null)?.clientWidth ??
        window.innerWidth;
      onMeasured(el.offsetWidth, barWidth);
    },
    [slot.width, onMeasured],
  );
  const animated = slot.width !== null && slot.duration !== null;
  return (
    <Link
      ref={measureRef}
      href="/app/chat"
      onClick={(e) => onOfferClick(e, slot.offer.text)}
      onAnimationEnd={animated && !infinite ? onEnd : undefined}
      className={
        animated
          ? "pv-ticker-item-x absolute left-0 top-1/2 whitespace-nowrap text-[13px] font-bold text-gold"
          : "invisible absolute left-0 top-1/2 whitespace-nowrap text-[13px] font-bold text-gold"
      }
      style={
        animated
          ? {
              animationDuration: `${slot.duration}s`,
              animationDelay: `${slot.delay}s`,
              animationFillMode: "backwards",
              animationIterationCount: infinite ? "infinite" : 1,
            }
          : undefined
      }
    >
      ✦ {slot.offer.text}{countdownLabel(slot.offer.expiresAt)}
    </Link>
  );
}

function MobileConveyor({ offers }: { offers: LiveTickerOffer[] }) {
  // A lone offer runs on ONE slot looping in pure CSS — it is never
  // on screen twice at once. Two or more offers use the staggered
  // conveyor below (different texts, never duplicated, never empty).
  const single = offers.length === 1;
  const nextRef = useRef(1);
  const widthARef = useRef<number | null>(null);
  const widthBRef = useRef<number | null>(null);
  const [slotA, setSlotA] = useState<ConveyorSlotState>(() => ({
    offer: offers[0],
    round: 0,
    delay: 0,
    width: null,
    duration: null,
  }));
  const [slotB, setSlotB] = useState<ConveyorSlotState | null>(null);

  const onMeasuredA = useCallback(
    (width: number, barWidth: number) => {
      widthARef.current = width;
      setSlotA((s) =>
        s.width === null
          ? { ...s, width, duration: (barWidth + width) / TICKER_SPEED_PX_S }
          : s,
      );
      if (single) return;
      // The second slot joins once the first is measured, starting
      // a short gap after the first one's tail clears the right
      // edge — so the two texts run with distance, not back-to-back.
      setSlotB((b) =>
        b === null
          ? {
              offer: offers[nextRef.current % offers.length],
              round: 0,
              delay: width / TICKER_SPEED_PX_S + CONVEYOR_GAP_S,
              width: null,
              duration: null,
            }
          : b,
      );
      nextRef.current += 1;
    },
    [offers, single],
  );

  const onMeasuredB = useCallback((width: number, barWidth: number) => {
    widthBRef.current = width;
    setSlotB((s) =>
      s && s.width === null
        ? { ...s, width, duration: (barWidth + width) / TICKER_SPEED_PX_S }
        : s,
    );
  }, []);

  const onEndA = useCallback(() => {
    const offer = offers[nextRef.current % offers.length];
    nextRef.current += 1;
    setSlotA((s) => ({
      offer,
      round: s.round + 1,
      delay: (widthBRef.current ?? 0) / TICKER_SPEED_PX_S + CONVEYOR_GAP_S,
      width: null,
      duration: null,
    }));
  }, [offers]);

  const onEndB = useCallback(() => {
    const offer = offers[nextRef.current % offers.length];
    nextRef.current += 1;
    setSlotB((s) =>
      s === null
        ? s
        : {
            offer,
            round: s.round + 1,
            delay: (widthARef.current ?? 0) / TICKER_SPEED_PX_S + CONVEYOR_GAP_S,
            width: null,
            duration: null,
          },
    );
  }, [offers]);

  return (
    <>
      <ConveyorSlot
        key={`a-${slotA.round}`}
        slot={slotA}
        onMeasured={onMeasuredA}
        onEnd={onEndA}
        infinite={single}
        onOfferClick={handleOfferClick}
      />
      {slotB && (
        <ConveyorSlot
          key={`b-${slotB.round}`}
          slot={slotB}
          onMeasured={onMeasuredB}
          onEnd={onEndB}
          onOfferClick={handleOfferClick}
        />
      )}
    </>
  );
}

/** Desktop rail: a staggered stream, Facebook-Live-comments style.
 *  Each card rises bottom-to-top over a slow 20s. With 2+ offers a
 *  new card enters every 15s — when the previous one is already
 *  near the top (75% up), so the two run with a clear distance
 *  between them instead of crowding the rail, yet the next one is
 *  already in 5s before the previous vanishes, so the rail is
 *  NEVER empty and offers follow one after another. Each card
 *  removes itself when its own rise ends, so at most two are ever
 *  in flight, and only briefly. A LONE offer keeps the old
 *  single-card loop (a staggered second copy of the same offer
 *  would read as a duplicate). The list key above remounts the
 *  whole stream on any real list change, so a new order-0 offer
 *  does not wait out the previous crossing. */
const RAIL_RISE_S = 20;
const RAIL_STAGGER_S = 15;

function DesktopStream({ offers }: { offers: LiveTickerOffer[] }) {
  const { current, cycle, advance } = useTickerCycle(offers);
  const [slots, setSlots] = useState<Array<{ key: number; index: number }>>(
    () => (offers.length >= 2 ? [{ key: 0, index: 0 }] : []),
  );
  const nextRef = useRef(1);
  useEffect(() => {
    if (offers.length < 2) return;
    const iv = setInterval(() => {
      const key = nextRef.current;
      const index = nextRef.current;
      nextRef.current += 1;
      setSlots((prev) => [...prev, { key, index }]);
    }, RAIL_STAGGER_S * 1000);
    return () => clearInterval(iv);
  }, [offers]);
  if (offers.length < 2) {
    if (!current) return null;
    return (
      <Link
        key={`${current.id}-${cycle}`}
        href="/app/chat"
        onClick={(e) => handleOfferClick(e, current.text)}
        onAnimationEnd={advance}
        className="pv-ticker-item-y absolute inset-x-3 rounded-2xl border border-line-2 bg-surface-elevated px-3.5 py-3 text-[13px] shadow-lg shadow-black/20 font-bold leading-snug text-text-primary transition-colors hover:border-gold/60"
        style={{ animationDuration: `${RAIL_RISE_S}s` }}
      >
        {current.text}{countdownLabel(current.expiresAt)}
      </Link>
    );
  }
  return (
    <>
      {slots.map((s) => {
        const offer = offers[s.index % offers.length];
        return (
          <Link
            key={s.key}
            href="/app/chat"
            onClick={(e) => handleOfferClick(e, offer.text)}
            onAnimationEnd={() =>
              setSlots((prev) => prev.filter((x) => x.key !== s.key))
            }
            className="pv-ticker-item-y absolute inset-x-3 rounded-2xl border border-line-2 bg-surface-elevated px-3.5 py-3 text-[13px] shadow-lg shadow-black/20 font-bold leading-snug text-text-primary transition-colors hover:border-gold/60"
            style={{ animationDuration: `${RAIL_RISE_S}s` }}
          >
            {offer.text}{countdownLabel(offer.expiresAt)}
          </Link>
        );
      })}
    </>
  );
}

export function MobileOffersTicker({ initial }: { initial: TickerState }) {
  const { enabled, offers } = useLiveTicker(initial);
  // Phones hide the top bar on the chat screen, so the ticker moves up.
  const chat = usePathname() === "/app/chat";
  if (!enabled || offers.length === 0) return null;
  return (
    <div
      aria-label="Offers"
      className={`sticky z-30 h-10 shrink-0 overflow-hidden border-b border-line bg-bg-2 md:top-16 lg:hidden ${
        chat
          ? "top-[env(safe-area-inset-top)]"
          : "top-[calc(3.5rem+env(safe-area-inset-top))]"
      }`}
    >
      <MobileConveyor
        key={offers.map((o) => o.id).join(",")}
        offers={offers}
      />
    </div>
  );
}

export function DesktopOffersRail({ initial }: { initial: TickerState }) {
  const { enabled, offers } = useLiveTicker(initial);
  if (!enabled || offers.length === 0) return null;
  return (
    <aside
      aria-label="Offers"
      className="hidden w-[clamp(180px,16vw,232px)] shrink-0 flex-col border-l border-line lg:sticky lg:top-16 lg:flex lg:h-[calc(100dvh-4rem)]"
    >
      <h2 className="flex shrink-0 items-center gap-2 border-b border-line px-4 py-3.5 text-sm font-bold text-text-primary">
        <TagIcon className="h-4 w-4 text-gold" />
        Live offers
      </h2>
      <div className="relative min-h-0 flex-1 overflow-hidden px-3 pb-4">
        <DesktopStream
          key={offers.map((o) => o.id).join(",")}
          offers={offers}
        />
      </div>
    </aside>
  );
}
