export type AuthMode = "signin" | "signup";

export interface SignupFields {
  firstName: string;
  lastName: string;
  email: string;
  password: string;
  confirmPassword: string;
}

export type SignupErrors = Partial<Record<keyof SignupFields, string>>;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Plain, field-level validation for the create-account form.
 *  Every problem is returned so the form can show it right under the
 *  field — a save must never fail silently. */
export function validateSignup(fields: SignupFields): SignupErrors {
  const errors: SignupErrors = {};
  if (!fields.firstName.trim()) errors.firstName = "Enter your first name.";
  if (!fields.lastName.trim()) errors.lastName = "Enter your last name.";
  if (!fields.email.trim()) errors.email = "Enter your email address.";
  else if (!EMAIL_RE.test(fields.email.trim()))
    errors.email = "Enter a valid email address.";
  if (!fields.password) errors.password = "Choose a password.";
  else if (fields.password.length < 6)
    errors.password = "Password must be at least 6 characters.";
  if (!fields.confirmPassword)
    errors.confirmPassword = "Repeat your password.";
  else if (fields.confirmPassword !== fields.password)
    errors.confirmPassword = "Passwords do not match.";
  return errors;
}

export function fullName(firstName: string, lastName: string): string {
  return `${firstName.trim()} ${lastName.trim()}`.trim();
}

/** Turn a Supabase auth error into plain language for the player. */
export function friendlyAuthError(message: string, mode: AuthMode): string {
  const m = message.toLowerCase();
  if (m.includes("already registered") || m.includes("already exists"))
    return "An account with this email already exists. Sign in instead.";
  if (m.includes("invalid login credentials"))
    return "Invalid email or password. Please try again.";
  if (m.includes("email not confirmed"))
    return "Please verify your email first — tap the confirmation link we emailed you, then sign in.";
  if (m.includes("password") && (m.includes("weak") || m.includes("short") || m.includes("least")))
    return "Password is too weak. Use at least 6 characters.";
  if (m.includes("invalid email") || m.includes("unable to validate email"))
    return "Enter a valid email address.";
  if (m.includes("rate limit") || m.includes("too many"))
    return "Too many attempts. Please wait a minute and try again.";
  return mode === "signup"
    ? "Could not create your account. Please try again."
    : "Could not sign you in. Please try again.";
}

/** Dormant for now: email-code verification returns after custom SMTP
 *  (Resend) is set up — until then signup uses the confirmation link.
 *  Keep only digits, max 6 — the email verification code. */
export function normalizeOtpCode(value: string): string {
  return value.replace(/\D/g, "").slice(0, 6);
}

export function validateOtpCode(value: string): string | null {
  const code = normalizeOtpCode(value);
  if (!code) return "Enter the 6-digit code from your email.";
  if (code.length !== 6) return "The code must be 6 digits.";
  return null;
}

/** Plain language for OTP verify / resend failures. */
export function friendlyOtpError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes("expired")) return "That code has expired. Tap Resend code for a new one.";
  if (m.includes("invalid") || m.includes("token") || m.includes("otp"))
    return "That code is not correct. Check your email and try again.";
  if (m.includes("rate limit") || m.includes("too many") || m.includes("security purposes"))
    return "Too many attempts. Please wait a minute and try again.";
  return "Could not verify the code. Please try again.";
}
