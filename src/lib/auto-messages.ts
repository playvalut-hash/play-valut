/**
 * Every automatic chat message, in one place.
 *
 * Style rule (user, 2026-12-27): short and human, like a real agent
 * typing quickly. No long polished sentences, no AI feeling, and
 * never an em dash. Keep each one to a quick line a person would
 * actually send.
 */

function pick(options: readonly string[]): string {
  return options[Math.floor(Math.random() * options.length)];
}

export const GREETING_REPLY = "Hey! Which game do you want? 🎮";

export const THANKS_REPLIES = [
  "Anytime 😊",
  "You're welcome 👍",
  "No problem 😊",
] as const;

export function thanksReply(): string {
  return pick(THANKS_REPLIES);
}

export const CLOSING_REPLIES = [
  "Okay, good luck 🍀",
  "Sure, message anytime 👍",
  "Alright, have fun 🎮",
] as const;

export function closingReply(): string {
  return pick(CLOSING_REPLIES);
}

export function accountCreating(gameName: string): string {
  return `Making your ${gameName} account, one sec 👍`;
}

export function accountReady(gameName: string): string {
  return `${gameName} account is ready 🎉 Login is in the card above.`;
}

export const ACCOUNT_ALREADY_ACTIVE = "You already have this account 👍";

/** Player's own Play Again message from My Games (2026-12-27). */
export function playAgainText(gameName: string): string {
  return `I want to play ${gameName}`;
}

const PLAY_AGAIN_REPLIES = [
  "Sure 👍 How much do you want to load?",
  "Great 🎮 How much load this time?",
  "Nice 👍 How much do you want to add?",
] as const;

export function playAgainReply(): string {
  return pick(PLAY_AGAIN_REPLIES);
}

export function alreadyActiveAdminNote(name: string, gameName: string): string {
  return `${name} wants ${gameName} again. Please check.`;
}

export function depositSubmitted(amount: number | string): string {
  return `Got your $${amount} screenshot 👍 Checking it now.`;
}

export function depositApproved(amount: number | string): string {
  return `Your $${amount} deposit is approved 🎉 Loading credits now.`;
}

export function depositRejected(note?: string | null): string {
  const clean = note?.trim();
  return clean
    ? `Sorry, deposit not approved. ${clean}`
    : "Sorry, deposit not approved. Please message us.";
}

export function depositCaption(amount: number | string, methodName: string): string {
  return `Deposit $${amount} via ${methodName}`;
}

/* Card titles and lead-ins */
export const GAMES_LIST_TITLE = "Pick a game 👇";
export const WHICH_GAME_TITLE = "Which game? 👇";
export const PAY_LIST_TITLE = "How do you want to pay?";

export function singleGameTitle(gameName: string): string {
  return `${gameName}? Tap to get your account`;
}

export function paymentDetailsLead(methodName: string): string {
  return `${methodName} details 👇`;
}

/* Push notification bodies for card sends */
export const PUSH_GAMES_LIST = "Pick a game 👇";
export const PUSH_PAY_LIST = "Payment options sent 👇";
export const PUSH_ACTIVATE = "Tap to activate your account";

/* Payment card body */
export const PAYMENT_CARD_TEXT = "Pay here, then send your screenshot 👍";
export const PAYMENT_NO_LINK_TEXT =
  "Send to the handle above, then upload your screenshot.";
export const SCREENSHOT_RECEIVED_TEXT = "Got it 👍 Checking now.";
export const IVE_PAID_BUTTON = "I've paid, upload screenshot";

/* Account card footer */
export const ACCOUNT_CARD_READY = "Ready to play";
export const ACCOUNT_CARD_CREATING = "Making your login...";

/* Activation and permission cards */
export const ACTIVATE_CARD_TEXT = "Tap below, then Continue with Google.";
export const NOTIFY_CARD_TEXT = "Get offers and replies right away 🔔";
export const INSTALL_CARD_TEXT = "Keep PlayVault on your home screen 📱";
export const NOTIFY_DONE_TEXT = "Notifications are on 👍";
export const INSTALL_DONE_TEXT = "Added 👍 Open it from your home screen.";

/** All fixed strings, for the style test. */
export const ALL_AUTO_MESSAGES: readonly string[] = [
  GREETING_REPLY,
  ...THANKS_REPLIES,
  ...CLOSING_REPLIES,
  accountCreating("Juwa 777"),
  accountReady("Juwa 777"),
  ACCOUNT_ALREADY_ACTIVE,
  ...PLAY_AGAIN_REPLIES,
  alreadyActiveAdminNote("Ali", "Juwa 777"),
  depositSubmitted(20),
  depositApproved(20),
  depositRejected(),
  depositRejected("Screenshot is not clear."),
  depositCaption(20, "Cash App"),
  GAMES_LIST_TITLE,
  WHICH_GAME_TITLE,
  PAY_LIST_TITLE,
  singleGameTitle("Juwa 777"),
  paymentDetailsLead("Cash App"),
  PUSH_GAMES_LIST,
  PUSH_PAY_LIST,
  PUSH_ACTIVATE,
  PAYMENT_CARD_TEXT,
  PAYMENT_NO_LINK_TEXT,
  SCREENSHOT_RECEIVED_TEXT,
  IVE_PAID_BUTTON,
  ACCOUNT_CARD_READY,
  ACCOUNT_CARD_CREATING,
  ACTIVATE_CARD_TEXT,
  NOTIFY_CARD_TEXT,
  INSTALL_CARD_TEXT,
  NOTIFY_DONE_TEXT,
  INSTALL_DONE_TEXT,
];
