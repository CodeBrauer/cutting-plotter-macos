/** Describes errors in the language of the app. */
import type { BackendError } from "./backend";
import { InputError, type MessageKey } from "./core/message";
import { t } from "./i18n";

/** The codes of ErrorCode in error.rs. */
const BACKEND_ERRORS: Record<BackendError["code"], MessageKey> = {
  "not-svg": "error.not-svg",
  "unreadable-file": "error.unreadable-file",
  plot: "error.plot",
  "devices-not-listed": "error.devices-not-listed",
  "device-not-offered": "error.device-not-offered",
  "queue-not-changed": "error.queue-not-changed",
  "queue-not-idle": "error.queue-not-idle",
  "print-center": "error.print-center",
  unexpected: "error.unexpected",
};

const isBackendError = (error: unknown): error is BackendError =>
  typeof error === "object" && error !== null && "code" in error && "detail" in error;

/** A translated message, followed by the original English one of the system if there is any. */
export function describeError(error: unknown): string {
  if (error instanceof InputError) return t(error.key);
  if (isBackendError(error)) {
    return [t(BACKEND_ERRORS[error.code]), error.detail].filter(Boolean).join("\n");
  }
  return `${t("error.unexpected")}\n${error instanceof Error ? error.message : String(error)}`;
}
