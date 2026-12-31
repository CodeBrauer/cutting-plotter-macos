import { readFileSync } from "node:fs";
import { join } from "node:path";
import i18next from "i18next";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { describeError } from "./errors";
import { InputError } from "./core/message";
import { formatMm, LOCALES, t, useLanguage } from "./i18n";

const GUI = join(import.meta.dirname, "..");
const english = LOCALES.en!;

const PLURAL = /_(zero|one|two|few|many|other)$/;
const baseOf = (key: string) => key.replace(PLURAL, "");
const placeholders = (text: string) => [...text.matchAll(/{{(.+?)}}/g)].map(([, name]) => name).sort();

/** The keys a language needs: those of English, with its own plural forms. */
function expectedKeys(language: string): string[] {
  const forms = new Intl.PluralRules(language).resolvedOptions().pluralCategories;
  const keys = Object.keys(english).flatMap((key) =>
    PLURAL.test(key) ? forms.map((form) => `${baseOf(key)}_${form}`) : [key],
  );
  return [...new Set(keys)].sort();
}

beforeEach(() => useLanguage(["en"]));
afterAll(() => useLanguage(["en"]));

describe.each(Object.entries(LOCALES))("translation %s", (language, texts) => {
  it("has exactly the keys of English", () => {
    expect(Object.keys(texts).sort()).toEqual(expectedKeys(language));
  });

  it("has a text with the same placeholders for every key", () => {
    for (const [key, text] of Object.entries(texts)) {
      const reference = english[key] ?? english[`${baseOf(key)}_other`]!;
      expect(text.trim(), key).not.toBe("");
      expect(placeholders(text), key).toEqual(placeholders(reference));
    }
  });
});

it("declares every language to macOS", () => {
  const plist = readFileSync(join(GUI, "src-tauri/Info.plist"), "utf8");
  const list = /<key>CFBundleLocalizations<\/key>\s*<array>(.*?)<\/array>/s.exec(plist)![1]!;
  const declared = [...list.matchAll(/<string>(.+?)<\/string>/g)].map(([, code]) => code);
  expect(declared.sort()).toEqual(Object.keys(LOCALES).sort());
});

it("knows every key in the markup", () => {
  const html = readFileSync(join(GUI, "index.html"), "utf8");
  const keys = [...html.matchAll(/ data-(?:t|t-[a-z-]+|info)="([^"]*)"/g)].map(([, key]) => key!);
  expect(keys.length).toBeGreaterThan(0);
  expect(keys.filter((key) => !(key in english))).toEqual([]);
});

describe("language of the app", () => {
  it.each([
    [["de-DE", "en-DE"], "de"],
    [["de-AT"], "de"],
    [["en-GB", "de-DE"], "en"],
    [["fr-FR", "de-DE"], "de"],
    [["fr-FR"], "en"],
    [[], "en"],
  ])("%j uses %s", (preferred, expected) => {
    useLanguage(preferred);
    expect(i18next.resolvedLanguage).toBe(expected);
  });
});

describe("texts", () => {
  it("writes numbers in the notation of the language", () => {
    expect(formatMm(1234.56)).toBe("1234.6\u00a0mm");
    expect(t("change.simplified", { tolerance: 0.05 })).toContain("0.05 mm");
    useLanguage(["de-DE"]);
    expect(formatMm(1234.56)).toBe("1234,6\u00a0mm");
    expect(t("change.simplified", { tolerance: 0.05 })).toContain("0,05 mm");
  });

  it("picks the plural form", () => {
    expect(t("plotter.disconnected-waiting", { count: 1 })).toMatch(/^1 job waiting/);
    expect(t("plotter.disconnected-waiting", { count: 3 })).toMatch(/^3 jobs waiting/);
  });

  it("keeps the original message of an error below the translated one", () => {
    useLanguage(["de"]);
    expect(describeError({ code: "queue-not-idle", detail: "" })).toBe(t("error.queue-not-idle"));
    expect(describeError({ code: "plot", detail: "Error: x" })).toBe(`${t("error.plot")}\nError: x`);
    expect(describeError(new Error("odd"))).toBe(`${t("error.unexpected")}\nodd`);
    expect(describeError(new InputError("invalid.width"))).toBe(t("invalid.width"));
  });
});
