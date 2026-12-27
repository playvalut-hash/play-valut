/** Lobby search + tab state (client-side, plain module).
 *
 * Same pattern as the nav drawer store: the search box sits in the top
 * bar on desktop and in the lobby itself on phones, and the sidebar's
 * "Hot Games" entry switches the lobby tab, so the state is shared here
 * instead of living inside one component. */

export type LobbyTab = "all" | "hot";

export interface LobbyState {
  query: string;
  tab: LobbyTab;
}

let state: LobbyState = { query: "", tab: "all" };
const initial = state;
const listeners = new Set<() => void>();

export function getLobby(): LobbyState {
  return state;
}

export function getServerLobby(): LobbyState {
  return initial;
}

export function subscribeLobby(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function setLobby(next: Partial<LobbyState>): void {
  state = { ...state, ...next };
  for (const fn of [...listeners]) fn();
}
