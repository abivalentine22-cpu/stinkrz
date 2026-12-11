// This is an idempotency identifier, not an authentication credential.
// Older iPhone browsers can provide getRandomValues without randomUUID.
export function createCheckoutAttempt(cryptoApi = globalThis.crypto) {
  if (typeof cryptoApi?.randomUUID === "function") return cryptoApi.randomUUID();
  if (typeof cryptoApi?.getRandomValues === "function") {
    const bytes = cryptoApi.getRandomValues(new Uint8Array(16));
    return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
  }
  return Date.now().toString(36) + "-" + Math.random().toString(36).slice(2) + "-" + Math.random().toString(36).slice(2);
}

export function checkoutErrorMessage(error) {
  const serverMessage = error?.response?.data?.error;
  if (typeof serverMessage === "string" && serverMessage.length <= 300) return serverMessage;
  const status = error?.response?.status;
  if (status === 401) return "Please sign out and sign back in, then reopen Settings.";
  if (status === 403) return "Your account could not access billing. Please sign in again or contact billing support.";
  if (status === 404) return "Billing is temporarily unavailable. Please refresh Settings and try again.";
  if (status === 429) return "Too many attempts. Please wait a moment and retry.";
  if (error?.code === "ERR_NETWORK") return "The billing request could not reach Stinkrz. Check your connection and retry.";
  if (error?.message === "Unexpected checkout.") return "Stripe did not return the expected checkout link.";
  return "Billing could not finish. Please retry or contact billing support.";
}
