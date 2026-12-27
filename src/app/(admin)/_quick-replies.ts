/* Quick-reply presets (client-safe, not a server action).
   Same style as auto messages: short, human, no em dash. */
export const QUICK_REPLIES: Record<string, { label: string; message: string }> = {
  greeting: {
    label: "Greeting",
    message: "Hi! How can I help? 😊",
  },
  bonus_info: {
    label: "Bonus info",
    message: "First load gets a signup bonus. Reloads get a bonus too 👍",
  },
  deposit_help: {
    label: "Deposit help",
    message: "Tap Wallet, then Deposit. Pay and send the screenshot here 👍",
  },
  wait_moment: {
    label: "One moment",
    message: "One moment, checking 👍",
  },
  thanks: {
    label: "Thanks",
    message: "Anytime, good luck 🍀",
  },
  support_hours: {
    label: "Support hours",
    message: "Message here anytime. I'll reply soon 👍",
  },
};
