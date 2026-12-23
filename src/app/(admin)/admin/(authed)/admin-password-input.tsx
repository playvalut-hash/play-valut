"use client";

import type { CSSProperties } from "react";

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
}) {
  return (
    <input
      type="text"
      name={name}
      value={value}
      onChange={(e) => onChange(e.target.value)}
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
