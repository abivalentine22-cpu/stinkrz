// Chat media links are expensive to mint (one integration credit each), so a
// link is reused for as long as it is valid: first across component remounts
// via this module-level map, then across page reloads via session storage.
// The cache is per browser tab and is never shared between users.
const STORAGE_KEY = "stinkrz.chatMediaLinks";
const EXPIRY_MARGIN_MS = 5000;
const FALLBACK_TTL_SECONDS = 300;

let entries = null;

function load() {
  if (entries) return entries;
  entries = new Map();
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return entries;
    const parsed = JSON.parse(raw);
    for (const [messageId, value] of Object.entries(parsed)) {
      if (value?.url && value.expiresAt > Date.now() + EXPIRY_MARGIN_MS) {
        entries.set(messageId, value);
      }
    }
  } catch {
    // Storage unavailable (private mode or full); in-memory caching still works.
  }
  return entries;
}

function persist() {
  try {
    const plain = {};
    entries.forEach((value, messageId) => {
      plain[messageId] = value;
    });
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(plain));
  } catch {
    // Ignore storage failures; the link stays valid in memory for this session.
  }
}

export function readMediaLink(messageId) {
  if (!messageId) return null;
  const map = load();
  const entry = map.get(messageId);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now() + EXPIRY_MARGIN_MS) {
    map.delete(messageId);
    persist();
    return null;
  }
  return entry;
}

export function writeMediaLink(messageId, url, ttlSeconds) {
  if (!messageId || !url) return null;
  const map = load();
  const ttl = Number(ttlSeconds) > 0 ? Number(ttlSeconds) : FALLBACK_TTL_SECONDS;
  const entry = { url, expiresAt: Date.now() + ttl * 1000 };
  map.set(messageId, entry);
  persist();
  return entry;
}

export function dropMediaLink(messageId) {
  if (!messageId) return;
  const map = load();
  if (map.delete(messageId)) persist();
}