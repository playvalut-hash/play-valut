import { describe, expect, it } from "vitest";
import { friendlyAuthError, friendlyOtpError, fullName, normalizeOtpCode, validateOtpCode, validateSignup } from "../auth-form";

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

describe("email OTP code", () => {
  it("keeps only 6 digits", () => {
    expect(normalizeOtpCode("12 34-56 78")).toBe("123456");
    expect(normalizeOtpCode("abc")).toBe("");
  });
  it("validates code plainly", () => {
    expect(validateOtpCode("")).toContain("6-digit");
    expect(validateOtpCode("123")).toContain("6 digits");
    expect(validateOtpCode("123456")).toBeNull();
  });
  it("explains wrong and expired codes", () => {
    expect(friendlyOtpError("Token has expired")).toContain("expired");
    expect(friendlyOtpError("Invalid token")).toContain("not correct");
  });
  it("email-not-confirmed points to the confirmation link (code dormant until Resend)", () => {
    expect(friendlyAuthError("Email not confirmed", "signin")).toContain("confirmation link");
  });
});
