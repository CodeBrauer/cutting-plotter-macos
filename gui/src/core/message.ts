/** Texts as keys and values, so the logic does not depend on the language of the app. */
import type en from "../locales/en.json";

type WithoutPlural<Key> = Key extends `${infer Base}_${Intl.LDMLPluralRule}` ? Base : Key;

/** English is the reference, i18n.test.ts compares the other languages with it. */
export type MessageKey = WithoutPlural<keyof typeof en>;

/** `count` picks the plural form. */
export type MessageValues = Record<string, string | number>;

export interface Message {
  key: MessageKey;
  values?: MessageValues;
}

/** A mistake the user can correct. */
export class InputError extends RangeError {
  constructor(readonly key: MessageKey) {
    super(key);
  }
}
