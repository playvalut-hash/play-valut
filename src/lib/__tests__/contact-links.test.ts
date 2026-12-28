import { describe, expect, it } from "vitest";

import {
  EMPTY_CONTACT_LINKS,
  facebookHref,
  telegramHref,
  validateContactValue,
  visibleContactButtons,
  whatsappHref,
} from "../contact-links";

describe("whatsappHref", () => {
  it("turns a formatted number into a wa.me link", () => {
    expect(whatsappHref("+1 (555) 123-4567")).toBe("https://wa.me/15551234567");
    expect(whatsappHref("0092 300 1234567")).toBe("https://wa.me/923001234567");
  });

  it("accepts ready WhatsApp links", () => {
    expect(whatsappHref("wa.me/15551234567")).toBe("https://wa.me/15551234567");
    expect(whatsappHref("https://chat.whatsapp.com/AbCdEf")).toBe(
      "https://chat.whatsapp.com/AbCdEf",
    );
  });

  it("rejects junk and other sites", () => {
    expect(whatsappHref("")).toBeNull();
    expect(whatsappHref("123")).toBeNull();
    expect(whatsappHref("https://example.com/15551234567")).toBeNull();
  });
});

describe("facebookHref", () => {
  it("accepts page links with or without https", () => {
    expect(facebookHref("facebook.com/playvault")).toBe(
      "https://facebook.com/playvault",
    );
    expect(facebookHref("https://www.facebook.com/playvault")).toBe(
      "https://www.facebook.com/playvault",
    );
  });

  it("rejects other sites", () => {
    expect(facebookHref("https://example.com/playvault")).toBeNull();
    expect(facebookHref("playvault")).toBeNull();
  });
});

describe("telegramHref", () => {
  it("accepts handle, @handle and t.me links", () => {
    expect(telegramHref("@playvault")).toBe("https://t.me/playvault");
    expect(telegramHref("playvault")).toBe("https://t.me/playvault");
    expect(telegramHref("t.me/playvault")).toBe("https://t.me/playvault");
  });

  it("rejects other sites", () => {
    expect(telegramHref("https://example.com/playvault")).toBeNull();
  });
});

describe("validateContactValue", () => {
  it("empty is fine, junk gets a plain error", () => {
    expect(validateContactValue("whatsapp", "")).toBeNull();
    expect(validateContactValue("whatsapp", "+1 555 123 4567")).toBeNull();
    expect(validateContactValue("facebook", "not a link")).toMatch(/Facebook/);
    expect(validateContactValue("telegram", "https://example.com/x")).toMatch(
      /Telegram/,
    );
  });
});

describe("visibleContactButtons", () => {
  it("shows only enabled channels with a valid value, fixed order", () => {
    const buttons = visibleContactButtons({
      whatsapp: { value: "+1 555 123 4567", enabled: true },
      facebook: { value: "facebook.com/playvault", enabled: false },
      telegram: { value: "@playvault", enabled: true },
    });
    expect(buttons.map((b) => b.id)).toEqual(["whatsapp", "telegram"]);
    expect(buttons[0].href).toBe("https://wa.me/15551234567");
  });

  it("empty settings show nothing", () => {
    expect(visibleContactButtons(EMPTY_CONTACT_LINKS)).toEqual([]);
  });
});
