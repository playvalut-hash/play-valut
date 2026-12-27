"use client";

import type { CSSProperties } from "react";

import { expandShortcut } from "@/lib/text-expander";
import type { ShortcutMap } from "./use-shortcut-map";

/**
 * Password field for an admin setting SOMEONE ELSE's password
 * (player reset, game account edit, agent create/edit).
 *
 * Deliberately NOT type="password": Chrome answers a focused
 * password field with its saved-login list and "Suggest strong
 * password" dropdown, which must never appear here — the admin is
 * not signing in, and the saved logins on this machine are not the
 * player's (user rule, 2026-12-23). A text input masked with
 * -webkit-text-security gives the same dots with no browser
 * password UI, and the ignore attributes keep password managers
 * out too. The admin's own login form keeps real autofill.
 *
 * Shortcut expansion (user rule, 2026-12-26): when a shortcutMap is
 * passed, typing a key like "mm" expands inline exactly as in chat,
 * but with NO trailing space — a stray space would silently become
 * part of the password.
 *
 * Eye toggle: the input remounts on show/hide (key change). Chrome
 * does not always repaint -webkit-text-security when only the style
 * flips on a focused field, which made the eye look dead (user
 * report 2026-12-26); a fresh node always paints the right mask.
 */
export function AdminPasswordInput({
  value,
  onChange,
  placeholder,
  className,
  show = false,
  required = false,
  minLength,
  ariaLabel,
  name,
  shortcutMap,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  show?: boolean;
  required?: boolean;
  minLength?: number;
  ariaLabel?: string;
  name?: string;
  shortcutMap?: ShortcutMap;
}) {
  return (
    <input
      key={show ? "shown" : "masked"}
      type="text"
      name={name}
      value={value}
      onChange={(e) => {
        const el = e.target;
        const res =
          shortcutMap && shortcutMap.size > 0
            ? expandShortcut(
                el.value,
                el.selectionStart ?? el.value.length,
                shortcutMap,
                { trailingSpace: false },
              )
            : null;
        if (res) {
          onChange(res.value);
          requestAnimationFrame(() => {
            el.focus();
            el.setSelectionRange(res.cursor, res.cursor);
          });
        } else {
          onChange(el.value);
        }
      }}
      placeholder={placeholder}
      required={required}
      minLength={minLength}
      aria-label={ariaLabel}
      autoComplete="off"
      autoCapitalize="off"
      autoCorrect="off"
      spellCheck={false}
      data-lpignore="true"
      data-1p-ignore="true"
      data-bwignore="true"
      data-form-type="other"
      style={
        {
          WebkitTextSecurity: show ? "none" : "disc",
        } as CSSProperties
      }
      className={className}
    />
  );
}
