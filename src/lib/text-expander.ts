/**
 * Text-expander core (Build 59) — pure helpers shared by the admin chat
 * composer, the shortcut management actions and the unit tests.
 *
 * Rule (Blaze-style): typing a known shortcut key followed by a SPACE
 * replaces "key " with the expansion. The key must stand alone (start of
 * the text or right after whitespace) so it never fires inside a bigger
 * word like "ty" inside "party".
 */

export const SHORTCUT_KEY_PATTERN = /^[^\s]{1,32}$/;

export function normalizeShortcutKey(raw: string): string | null {
  const k = raw.trim().toLowerCase();
  return SHORTCUT_KEY_PATTERN.test(k) ? k : null;
}

export interface ExpansionResult {
  value: string;
  cursor: number;
}

export type ShortcutTriggerMode = "instant" | "space";

export interface ShortcutEntry {
  expansion: string;
  triggerMode: ShortcutTriggerMode;
}

export function expandShortcut(
  value: string,
  cursor: number,
  shortcuts: ReadonlyMap<string, string | ShortcutEntry>,
  options?: { trailingSpace?: boolean },
): ExpansionResult | null {
  if (cursor < 1) return null;
  const withSpace = value[cursor - 1] === " ";
  const end = withSpace ? cursor - 1 : cursor;

  // The word immediately before the cursor (or trigger space).
  let start = end;
  while (start > 0 && !/\s/.test(value[start - 1])) start--;
  const word = value.slice(start, end);
  if (!word) return null;

  const entry = shortcuts.get(word.toLowerCase());
  if (entry === undefined) return null;
  const rawExpansion = typeof entry === "string" ? entry : entry.expansion;
  // Random reply variants (2026-12-25): replies are stored separated
  // by a line with only %%% — the panel must pick ONE reply, never
  // paste the whole bundle into the composer.
  const variants = rawExpansion.split(/^%%%$/m);
  const expansion =
    variants.length > 1
      ? variants[Math.floor(Math.random() * variants.length)].replace(/^\n|\n$/g, "")
      : rawExpansion;
  const mode: ShortcutTriggerMode =
    typeof entry === "string" ? "space" : entry.triggerMode;
  // 'space' shortcuts need the space; 'instant' fire on the key alone
  // (and also if a space somehow follows before expansion ran).
  if (mode === "space" && !withSpace) return null;

  // Continue-typing space, unless the expansion already ends with one
  // (or with a newline — a paragraph usually ends the thought).
  // Password/username fields pass trailingSpace:false — a stray space
  // would silently become part of the credential (user report
  // 2026-12-26: "mm" must expand in the password box exactly).
  const tail =
    options?.trailingSpace === false ||
    expansion.endsWith(" ") ||
    expansion.endsWith("\n")
      ? ""
      : " ";
  const replacement = expansion + tail;
  return {
    value: value.slice(0, start) + replacement + value.slice(cursor),
    cursor: start + replacement.length,
  };
}
