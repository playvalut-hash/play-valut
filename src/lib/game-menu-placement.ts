/**
 * Placement for the admin "Create game account" picker menu.
 *
 * User report (2026-12-26 late): the menu only opened downward and
 * was as narrow as the trigger (the Create button eats the rest of
 * the row), so owned rows truncated to "Juwa 77…". It must be wider
 * and open upward or downward depending on which side has room,
 * without being clipped by the details panel's scroll container —
 * the menu is therefore position:fixed with coordinates from here.
 */
export type GameMenuPlacement = {
  direction: "down" | "up";
  left: number;
  top: number;
  width: number;
  maxHeight: number;
};

export function gameMenuPlacement(
  trigger: { top: number; bottom: number; left: number; right: number },
  viewport: { width: number; height: number },
  itemCount: number,
): GameMenuPlacement {
  const margin = 8;
  const triggerWidth = trigger.right - trigger.left;
  // Wider than the trigger (full panel width and a bit into the
  // chat), never wider than the viewport.
  const width = Math.max(
    160,
    Math.min(Math.max(360, triggerWidth), viewport.width - margin * 2),
  );
  const left = Math.min(
    Math.max(margin, trigger.left - margin),
    Math.max(margin, viewport.width - width - margin),
  );

  const desiredHeight = Math.min(340, itemCount * 38 + 10);
  const spaceBelow = viewport.height - trigger.bottom - margin;
  const spaceAbove = trigger.top - margin;
  const direction: "down" | "up" =
    spaceBelow >= desiredHeight || spaceBelow >= spaceAbove ? "down" : "up";
  const available = direction === "down" ? spaceBelow : spaceAbove;
  const maxHeight = Math.max(120, Math.min(desiredHeight, available - 4));
  const top =
    direction === "down"
      ? trigger.bottom + 4
      : Math.max(margin, trigger.top - 4 - maxHeight);

  return { direction, left, top, width, maxHeight };
}
