/** Texts and numbers in the language macOS uses for the app. */
import i18next from "i18next";
import type { Message, MessageKey, MessageValues } from "./core/message";

const files = import.meta.glob<Record<string, string>>("./locales/*.json", {
  eager: true,
  import: "default",
});
export const LOCALES = Object.fromEntries(
  Object.entries(files).map(([path, texts]) => [/([^/]+)\.json$/.exec(path)![1]!, texts]),
);

/** Takes the first of the preferred languages that is translated. */
export function useLanguage(preferred: readonly string[]): void {
  void i18next.changeLanguage(i18next.services.languageUtils.getBestMatchFromCodes(preferred));
}

void i18next.init({
  resources: Object.fromEntries(
    Object.entries(LOCALES).map(([language, translation]) => [language, { translation }]),
  ),
  supportedLngs: Object.keys(LOCALES),
  nonExplicitSupportedLngs: true,
  fallbackLng: "en",
  initAsync: false,
  // Keys are flat. Texts only end up in textContent and attributes.
  keySeparator: false,
  nsSeparator: false,
  interpolation: { escapeValue: false },
});
// WebKit reports only the first language of macOS, or the one chosen for the app.
useLanguage(navigator.languages);

export function formatNumber(value: number, decimals?: number): string {
  return new Intl.NumberFormat(i18next.language, {
    useGrouping: false,
    minimumFractionDigits: decimals,
    // Without a limit a number is shown as entered.
    maximumFractionDigits: decimals ?? 20,
  }).format(value);
}

/** With a no-break space, so the unit stays with its number. */
export const formatMm = (mm: number) => `${formatNumber(mm, 1)}\u00a0mm`;

export function t(key: MessageKey, values: MessageValues = {}): string {
  const texts = Object.entries(values).map(([name, value]) => [
    name,
    typeof value === "number" && name !== "count" ? formatNumber(value) : value,
  ]);
  return i18next.t(key, Object.fromEntries(texts)) as string;
}

export const translate = ({ key, values }: Message) => t(key, values);

const ATTRIBUTES = ["title", "aria-label"];

/** Fills in the texts the markup only names: data-t for the content, data-t-<name> for attributes. */
export function translateDocument(): void {
  // Also decides how WebKit writes the numbers in number fields.
  document.documentElement.lang = i18next.language;
  for (const element of document.querySelectorAll<HTMLElement>("[data-t]")) {
    element.textContent = t(element.dataset.t as MessageKey);
  }
  for (const name of ATTRIBUTES) {
    for (const element of document.querySelectorAll(`[data-t-${name}]`)) {
      element.setAttribute(name, t(element.getAttribute(`data-t-${name}`) as MessageKey));
    }
  }
}
