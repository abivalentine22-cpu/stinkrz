const ACTIVITY_TIMEOUT_MINS = 48 * 60;
const ONLINE_TIMEOUT_MINS = 15;

export function visibleMapProfile(profile, ownerMapView = false, now = Date.now()) {
  if (!Number.isFinite(profile.location_lat) || !Number.isFinite(profile.location_lng)) return null;
  if (profile.invisible_mode) return null;
  if (ownerMapView !== true && profile.show_online_status !== false) {
    const minutesSince = profile.last_active ? (now - Date.parse(profile.last_active)) / 60000 : Infinity;
    if (!Number.isFinite(minutesSince) || minutesSince > ACTIVITY_TIMEOUT_MINS) return null;
  }
  const minutesSince = profile.last_active ? (now - Date.parse(profile.last_active)) / 60000 : Infinity;
  return {
    ...profile,
    is_online: profile.show_online_status !== false && !!profile.is_online &&
      Number.isFinite(minutesSince) && minutesSince >= 0 && minutesSince <= ONLINE_TIMEOUT_MINS,
  };
}
