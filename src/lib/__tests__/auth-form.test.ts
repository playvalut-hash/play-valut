import { describe, expect, it } from "vitest";
import { friendlyAuthError, fullName, validateSignup } from "../auth-form";

const good = {
  firstName: "Ali",
  lastName: "Khan",
  email: "ali@example.com",
  password: "secret1",
  confirmPassword: "secret1",
};

describe("validateSignup", () => {
  it("accepts a complete form", () => {
    expect(validateSignup(good)).toEqual({});
  });

  it("flags every missing field, never silently", () => {
    const errors = validateSignup({
      firstName: " ",
      lastName: "",
      email: "",
      password: "",
      confirmPassword: "",
    });
    expect(Object.keys(errors).sort()).toEqual([
      "confirmPassword",
      "email",
      "firstName",
      "lastName",
      "password",
    ]);
  });

  it("flags bad email, short password and mismatch", () => {
    const errors = validateSignup({
      ...good,
      email: "not-an-email",
      password: "123",
      confirmPassword: "124",
    });
    expect(errors.email).toBeTruthy();
    expect(errors.password).toBeTruthy();
    expect(errors.confirmPassword).toBeTruthy();
  });
});

describe("fullName", () => {
  it("joins first and last name trimmed", () => {
    expect(fullName("  Ali ", " Khan ")).toBe("Ali Khan");
  });
});

describe("friendlyAuthError", () => {
  it("explains duplicate account plainly", () => {
    expect(friendlyAuthError("User already registered", "signup")).toContain(
      "already exists",
    );
  });

  it("explains bad credentials plainly", () => {
    expect(friendlyAuthError("Invalid login credentials", "signin")).toContain(
      "Invalid email or password",
    );
  });
});

describe("confirmation link flow", () => {
  it("email-not-confirmed points to the confirmation link, never a code", () => {
    const msg = friendlyAuthError("Email not confirmed", "signin");
    expect(msg).toContain("confirmation link");
    expect(msg.toLowerCase()).not.toContain("code");
  });
});
