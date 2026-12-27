"use client";

import { useEffect, useState } from "react";

import { getShortcutsForChat } from "../../_actions";
import type { ShortcutEntry } from "@/lib/text-expander";

export type ShortcutMap = ReadonlyMap<string, ShortcutEntry>;

/**
 * Enabled text shortcuts for inline expansion, loaded once per admin.
 * Shared by the chat composer, the account edit / password-reset
 * fields and agent password fields (user rule 2026-12-26: a shortcut
 * like "mm" must expand in the password box too, not only in chat).
 * Fails soft to an empty map so typing never breaks.
 */
export function useShortcutMap(adminId: string): ShortcutMap {
  const [shortcutMap, setShortcutMap] = useState<ShortcutMap>(new Map());
  useEffect(() => {
    let alive = true;
    getShortcutsForChat(adminId)
      .then((list) => {
        if (alive)
          setShortcutMap(
            new Map(
              list.map((s) => [
                s.key,
                { expansion: s.expansion, triggerMode: s.triggerMode },
              ]),
            ),
          );
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [adminId]);
  return shortcutMap;
}
