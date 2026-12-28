"use client";

/** Proper On/Off toggle switch (user rule 2026-12-27): every
 *  checkbox-style admin setting uses this — "Off"/"On" text beside a
 *  pill switch, like the screenshot M sent. */
export default function ToggleSwitch({
  checked,
  onChange,
  label,
  disabled = false,
  showState = true,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
  showState?: boolean;
}) {
  return (
    <span className="inline-flex shrink-0 items-center gap-2">
      {showState && (
        <span
          className={`text-[12px] font-semibold ${checked ? "text-gold" : "text-text-muted"}`}
          aria-hidden="true"
        >
          {checked ? "On" : "Off"}
        </span>
      )}
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`admin-focus relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
          checked ? "bg-gold" : "bg-surface-border"
        }`}
      >
        <span
          className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${
            checked ? "left-[22px]" : "left-0.5"
          }`}
        />
      </button>
    </span>
  );
}
