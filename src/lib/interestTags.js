// Shared canonical labels for profile editors, displays and discovery matching.
const TAG_ALIASES = {
  "Hairy Body": "Body Hair",
  "Dom": "Dominant",
  "Sub": "Submissive",
  "Sweat": "Body Sweat",
};

/** @param {string[] | null | undefined} tags @returns {string[]} */
export function normalizeInterestTags(tags) {
  return [...new Set((tags || []).map(tag => Object.hasOwn(TAG_ALIASES, tag) ? TAG_ALIASES[tag] : tag))];
}

// Favorites take display precedence; never discard distinct or unfamiliar tags.
/** @param {{fetishes?: string[], sex_kink_tags?: string[]}} profile */
export function profileInterestTags(profile) {
  const fetishes = normalizeInterestTags(profile?.fetishes);
  const sexKinkTags = normalizeInterestTags(profile?.sex_kink_tags)
    .filter(tag => !fetishes.includes(tag));
  return { fetishes, sexKinkTags };
}

/** @param {string} tag @param {{interest_roles_active?: boolean, interest_roles?: {tag: string, role: string}[]}} profile */
export function interestLabel(tag, profile) {
  const label = normalizeInterestTags([tag])[0];
  if (profile?.interest_roles_active !== true) return label;
  const role = profile.interest_roles?.find(item => item.tag === label)?.role;
  const names = { giving: "Giving", receiving: "Receiving", both: "Both" };
  return Object.hasOwn(names, role) ? `${label} · ${names[role]}` : label;
}
