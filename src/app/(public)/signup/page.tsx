import { redirect } from "next/navigation";

export const instant = false;

/** Sign-up lives on /login as the "Create account" mode (first/last
 *  name, email, password, confirm). The old /signup URL sends people
 *  straight to that mode instead of a dead link. */
export default function SignupPage() {
  redirect("/login?mode=signup");
}
