/**
 * Staff permission metadata (Build 43) — plain module (NOT a server
 * actions file) so client components can import the labels directly.
 */
import type { StaffPermissionKey } from "./_actions";

export const STAFF_PERMISSION_META: Array<{
  key: StaffPermissionKey;
  label: string;
  hint: string;
}> = [
  {
    key: "player_block",
    label: "Block / Unblock players",
    hint: "Blocked players are locked out of the app until unblocked.",
  },
  {
    key: "chat_clear",
    label: "Clear player history",
    hint: "Deletes everything for a player — chat, game accounts, deposits, screenshots, tags and notes. Only the player account stays. Cannot be undone.",
  },
  {
    key: "shortcuts_manage",
    label: "Manage text shortcuts",
    hint: "Create and edit the shared chat shortcuts (text expander) for all staff.",
  },
  {
    key: "password_reset",
    label: "Reset player passwords",
    hint: "Set a new portal sign-in password for a player from their detail panel. Game account passwords can be edited without this grant.",
  },
  {
    key: "sheet_log",
    label: "View Sheet Log",
    hint: "See the account log: every game account created and deleted, with period and status filters.",
  },
  {
    key: "sheet_log_export",
    label: "Export Sheet Log (PDF / TSV)",
    hint: "Save the Sheet Log as PDF or copy it as TSV. Needs View Sheet Log too.",
  },
  {
    key: "player_delete",
    label: "Delete players",
    hint: "Permanently deletes the player, their accounts, deposits and chat. Cannot be undone.",
  },
];
