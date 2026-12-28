import { getSpinState } from "./_actions";
import SpinWheel from "./_wheel";

/** Spin & Win: one free spin per registered player per day. */
export const instant = false;

export default async function SpinPage() {
  const state = await getSpinState();
  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-8 pt-5 md:pt-7">
      <h1 className="font-display text-2xl font-extrabold text-text-primary">
        Spin &amp; Win
      </h1>
      <p className="mt-1 text-sm text-text-secondary">
        One free spin every day. Give the wheel a spin and see where
        it lands.
      </p>
      <div className="mt-6 rounded-3xl border border-line bg-surface-card px-4 py-7">
        <SpinWheel
          prizes={state.prizes}
          isGuest={state.isGuest}
          initialTodayPrize={state.todayPrize}
          setupPending={state.setupPending}
        />
      </div>
    </div>
  );
}
