/**
 * Text Blaze export import (2026-12-24).
 * Blaze exports folders as JSON; snippet objects carry shortcut +
 * text (field names vary by version), so walk the whole tree and
 * collect anything that looks like a snippet. Blaze dynamic tokens
 * are converted to PlayVault extension syntax where we support them:
 * {formtext}/{formparagraph} -> {field:Label}, {formmenu} ->
 * {choice:A|B}, {time:...} -> {date}/{time}. Unsupported tokens
 * stay literal so nothing is silently dropped.
 */

export interface ImportedShortcut {
  key: string;
  expansion: string;
  description?: string;
}

const KEY_OK = /^[a-z0-9][a-z0-9_-]{0,31}$/;

export function sanitizeImportKey(raw: string): string | null {
  const k = raw.trim().toLowerCase().replace(/^\/+/, "");
  return KEY_OK.test(k) ? k : null;
}

export function convertBlazeTokens(text: string): string {
  return text
    .replace(/\{form(?:text|paragraph)(?::([^}]*))?\}/gi, (_m, spec: string) => {
      const name = /(?:name|label)\s*=\s*([^;]+)/i.exec(spec ?? "")?.[1]?.trim();
      return `{field:${name || "Text"}}`;
    })
    .replace(/\{formmenu(?::([^}]*))?\}/gi, (_m, spec: string) => {
      const values = /values\s*=\s*([^;]+)/i.exec(spec ?? "")?.[1] ?? "";
      const options = values.split(",").map((v) => v.trim()).filter(Boolean);
      return options.length ? `{choice:${options.join("|")}}` : "{field:Choice}";
    })
    .replace(/\{formdate(?::[^}]*)?\}/gi, "{date}")
    .replace(/\{time(?::[^}]*)?\}/gi, "{time}")
    .replace(/\{key:tab\}/gi, "{key:Tab}")
    .replace(/\{key:enter\}/gi, "{key:Enter}");
}

function asText(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v : null;
}

export function parseBlazeExport(data: unknown): ImportedShortcut[] {
  const out: ImportedShortcut[] = [];
  const seen = new Set<string>();
  const walk = (node: unknown) => {
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    if (!node || typeof node !== "object") return;
    const o = node as Record<string, unknown>;
    const rawKey =
      asText(o.shortcut) ?? asText(o.abbreviation) ?? asText(o.key) ?? asText(o.trigger);
    const rawText =
      asText(o.text) ?? asText(o.body) ?? asText(o.content) ?? asText(o.expansion);
    if (rawKey && rawText) {
      const key = sanitizeImportKey(rawKey);
      if (key && !seen.has(key)) {
        seen.add(key);
        out.push({
          key,
          expansion: convertBlazeTokens(rawText).slice(0, 2000),
          description:
            asText(o.name)?.slice(0, 120) ?? asText(o.label)?.slice(0, 120) ?? undefined,
        });
      }
    }
    Object.values(o).forEach(walk);
  };
  walk(data);
  return out;
}
