import { createClientFromRequest } from 'npm:@base44/sdk@0.8.52';

// All service-role access is constrained here; direct entity access is admin-only.
const OWNERS = {
  ScentProfile: 'user_email', StatusPost: 'user_email', Favorite: 'from_email',
  ProfileView: 'viewer_email', TypingIndicator: 'user_email',
  MessageReaction: 'user_email', Notification: 'user_email', BlockedUser: 'blocker_email',
};
const FIELDS = {
  ScentProfile: ['user_email','display_name','age','bio','avatar_url','photo_gallery','gender','sexuality','scent_category','scent_intensity','vibe_badges','fetishes','sex_kink_tags','interest_roles','sexual_health','shower_frequency','last_showered','looking_for','travel_mode','scent_preferences','location_lat','location_lng','fuzzy_location','invisible_mode','is_online','last_active','last_viewers_check','onboarding_complete','show_online_status','send_read_receipts'],
  StatusPost: ['user_email','display_name','avatar_url','content','vibe_tag','scent_category','expires_at'],
  Favorite: ['from_email','to_email'], ProfileView: ['viewer_email','viewed_email'],
  TypingIndicator: ['user_email','conversation_partner','display_name','expires_at'],
  MessageReaction: ['message_id','user_email','emoji'],
  ChatMessage: ['sender_email','receiver_email','content','is_sticker','sticker_id','media_url','media_type','read'],
  Notification: ['read'], BlockedUser: ['blocker_email','blocked_email'],
};
class Rejection extends Error {
  status: number;
  constructor(message, status = 403) { super(message); this.status = status; }
}
const fail = (message, status = 403) => { throw new Rejection(message, status); };
const pair = (a, b) => ({ $or: [{ blocker_email: a, blocked_email: b }, { blocker_email: b, blocked_email: a }] });
const participant = (email) => ({ $or: [{ sender_email: email }, { receiver_email: email }] });
const snap = (n) => Math.round(n * 100) / 100;

// Owner preview is server-only until Unleashed billing is launched.
const OWNER_ACCOUNT_ID = "69faa8a3ff7324c96aef6557";
const isOwnerAdmin = me => me?.id === OWNER_ACCOUNT_ID && me?.role === "admin";
const DISCOVERY_OPTIONS = ["ABDL", "Armpit Worship", "BDSM", "Body Hair", "Body Sweat", "Bondage", "Bottom", "Butt Plugs", "Chastity", "Choking", "Cuck", "Daddy", "Dominant", "Double Penetration", "Edge Play", "Edging", "Exhibitionism", "Farts", "Feet", "Fisting", "Furry", "Gags", "Gear", "Group Play", "Handler", "Hole Stretching", "Impact Play", "Kinky", "Latex", "Leather", "Massage", "Musk", "Oral", "Pet Play", "Photo & Video", "Pits", "Praise", "Public Play", "Pup", "Puppy Play", "Rimming", "Roleplay", "Rope", "Rubber", "Scat", "Sensory Play", "Servicing", "Shoes / Sneakers", "Side", "Sloppy Kissing", "Sneakers", "Socks", "Spanking", "Spit", "Submissive", "Switch", "Taking Orders", "Throat Training", "Top", "Underwear", "Uniforms", "Vanilla", "Vers", "Voyeurism", "Water Sports", "Wax Play", "Worn Clothes", "Worn Underwear", "Wrestling"];
const DISCOVERY_ALIASES = { "Hairy Body": "Body Hair", Dom: "Dominant", Sub: "Submissive", Sweat: "Body Sweat" };
const canonicalTags = tags => [...new Set((Array.isArray(tags) ? tags : []).filter(tag => typeof tag === 'string').map(tag => Object.hasOwn(DISCOVERY_ALIASES, tag) ? DISCOVERY_ALIASES[tag] : tag))];
const INTEREST_ROLE_TAGS = ["Armpit Worship", "Body Sweat", "Bondage", "Butt Plugs", "Choking", "Edging", "Feet", "Fisting", "Gags", "Hole Stretching", "Impact Play", "Massage", "Oral", "Praise", "Rimming", "Sensory Play", "Servicing", "Spanking", "Spit", "Throat Training", "Water Sports", "Wax Play"];
const activeEntitlement = grant => grant?.source !== 'stripe_test' && (grant?.source !== 'stripe' || grant.livemode === true) && grant?.plan === 'unleashed' && grant.status === 'active' && Date.parse(grant.expires_at) > Date.now();
function hasActiveEntitlement(grants) {
  const manual = grants.find(grant => !['stripe','stripe_test'].includes(grant.source));
  if (activeEntitlement(manual)) return true;
  const seen = new Set();
  for (const grant of grants) {
    if (grant.source !== 'stripe' || !grant.stripe_subscription_id || seen.has(grant.stripe_subscription_id)) continue;
    seen.add(grant.stripe_subscription_id);
    if (activeEntitlement(grant)) return true;
  }
  return false;
}
function cleanInterestRoles(value, selected) {
  if (!Array.isArray(value) || value.length > 40) fail('Invalid interest roles', 400);
  const tags = new Set(canonicalTags(selected));
  const roles = new Map();
  for (const item of value) {
    if (!item || typeof item !== 'object' || Array.isArray(item) || Object.keys(item).some(key => !['tag','role'].includes(key)) || typeof item.tag !== 'string' || !['giving','receiving','both'].includes(item.role)) fail('Invalid interest role', 400);
    const tag = canonicalTags([item.tag])[0];
    if (!INTEREST_ROLE_TAGS.includes(tag) || !tags.has(tag) || roles.has(tag)) fail('Choose a role only for a selected, applicable interest', 400);
    roles.set(tag, item.role);
  }
  return [...roles].map(([tag, role]) => ({ tag, role }));
}
async function withInterestRoles(entities, rows, viewer) {
  const userIds = [...new Set(rows.filter(row => Array.isArray(row.interest_roles) && row.interest_roles.length && row.interest_roles_user_id).map(row => row.interest_roles_user_id))];
  const grants = userIds.length ? await all(entities.PremiumEntitlement, { user_id: { $in: userIds } }, '-updated_date') : [];
  const latest = new Map();
  for (const grant of grants) latest.set(grant.user_id, [...(latest.get(grant.user_id) || []), grant]);
  let ownerPreview = isOwnerAdmin(viewer);
  if (userIds.includes(OWNER_ACCOUNT_ID) && !ownerPreview) {
    const owners = await entities.User.filter({ id: OWNER_ACCOUNT_ID }, undefined, 1);
    ownerPreview = isOwnerAdmin(owners[0]);
  }
  return rows.map(row => {
    const safe = { ...row };
    const rolesUser = row.interest_roles_user_id;
    const active = !!rolesUser && (hasActiveEntitlement(latest.get(rolesUser) || []) || (rolesUser === OWNER_ACCOUNT_ID && ownerPreview));
    delete safe.interest_roles_user_id;
    safe.interest_roles_active = active;
    if (row.user_email !== viewer?.email) {
      const selected = new Set(canonicalTags([...(row.fetishes || []), ...(row.sex_kink_tags || [])]));
      safe.interest_roles = active && Array.isArray(row.interest_roles) ? row.interest_roles.filter(item => item && INTEREST_ROLE_TAGS.includes(item.tag) && selected.has(item.tag) && ['giving','receiving','both'].includes(item.role)) : [];
    }
    return safe;
  });
}
function cleanExcludedRoles(value) {
  if (!Array.isArray(value) || value.length > 100) fail('Invalid role exclusions', 400);
  const unique = new Map();
  for (const item of value) {
    if (!item || typeof item !== 'object' || Array.isArray(item) || Object.keys(item).some(key => !['tag','role'].includes(key)) || typeof item.tag !== 'string' || item.tag.length > 80 || !['giving','receiving','both'].includes(item.role)) fail('Invalid role exclusion', 400);
    const tag = canonicalTags([item.tag])[0];
    if (!INTEREST_ROLE_TAGS.includes(tag)) fail('Role filters are unavailable for this interest', 400);
    unique.set(JSON.stringify([tag, item.role]), { tag, role: item.role });
  }
  return [...unique.values()];
}
async function discoveryState(entities, me) {
  if (!me.id) fail('Sign in again to load discovery preferences', 401);
  const [preferences, entitlements] = await Promise.all([
    entities.DiscoveryPreference.filter({ user_id: me.id }, '-updated_date', 1),
    all(entities.PremiumEntitlement, { user_id: me.id }, '-updated_date'),
  ]);
  const preview = isOwnerAdmin(me);
  const active = preview || hasActiveEntitlement(entitlements.filter(grant => grant.user_id === me.id));
  const preference = preferences[0]?.user_id === me.id ? preferences[0] : null;
  return { active, preview, enabled: preference?.enabled === true, excluded_tags: canonicalTags(preference?.excluded_tags), excluded_roles: cleanExcludedRoles(preference?.excluded_roles || []), preference };
}
function applyDiscovery(rows, me, state) {
  if (!state.active || !state.enabled || (!state.excluded_tags.length && !state.excluded_roles.length)) return rows;
  const excluded = new Set(state.excluded_tags);
  const roles = new Set(state.excluded_roles.map(item => JSON.stringify([item.tag, item.role])));
  return rows.filter(row => {
    if (row.user_email === me.email) return true;
    if (canonicalTags([...(row.fetishes || []), ...(row.sex_kink_tags || [])]).some(tag => excluded.has(tag))) return false;
    // Only match published roles. Unspecified or inactive premium roles stay visible.
    return row.interest_roles_active !== true || !(row.interest_roles || []).some(item => roles.has(JSON.stringify([item.tag, item.role])));
  });
}
function discoveryResponse(state) {
  return { active: state.active, preview: state.preview, enabled: state.enabled, excluded_tags: state.excluded_tags, excluded_roles: state.excluded_roles, available_tags: DISCOVERY_OPTIONS, role_tags: INTEREST_ROLE_TAGS };
}


async function all(entity, query, sort = '-created_date') {
  const result = [];
  for (let skip = 0; skip < 10000; skip += 500) {
    const page = await entity.filter(query, sort, 500, skip);
    result.push(...page);
    if (page.length < 500) return result;
  }
  fail('Too many records; narrow the query', 400);
}
async function assertUnblocked(entities, a, b) {
  if (!b || typeof b !== 'string' || b === a) fail('Invalid recipient', 400);
  if ((await entities.BlockedUser.filter(pair(a, b), undefined, 1)).length) fail('Interaction unavailable');
  const profiles = await entities.ScentProfile.filter({ user_email: b }, undefined, 1);
  if (!profiles.length) fail('Interaction unavailable');
}
function sanitizeProfile(row, email) {
  if (row.user_email === email) return row;
  const publicRow = { ...row };
  // Never expose exact GPS to other users, even for legacy precise profiles.
  if (Number.isFinite(row.location_lat)) publicRow.location_lat = snap(row.location_lat);
  if (Number.isFinite(row.location_lng)) publicRow.location_lng = snap(row.location_lng);
  publicRow.fuzzy_location = true;
  delete publicRow.last_viewers_check;
  delete publicRow.send_read_receipts;
  if (row.show_online_status === false) {
    publicRow.is_online = false;
    delete publicRow.last_active;
  }
  return publicRow;
}
async function readRows(entities, entity, email, query, measure = (_stage, work) => work(), pagination = null, viewer = null) {
  // Read permissions and records concurrently; filter only after both finish.
  const blocksPromise = measure("permissions", () => all(entities.BlockedUser, { $or: [{ blocker_email: email }, { blocked_email: email }] }));
  let hidden;
  let scope = {};
  if (entity === 'ChatMessage') scope = participant(email);
  if (entity === 'Favorite') scope = { $or: [{ from_email: email }, { to_email: email }] };
  if (entity === 'ProfileView') scope = { $or: [{ viewer_email: email }, { viewed_email: email }] };
  if (entity === 'TypingIndicator') scope = { $or: [{ user_email: email }, { conversation_partner: email }] };
  if (entity === 'Notification') scope = { user_email: email };
  if (entity === 'BlockedUser') scope = { blocker_email: email };
  if (entity === 'MessageReaction') {
    const blocks = await blocksPromise;
    hidden = new Set(blocks.map(b => b.blocker_email === email ? b.blocked_email : b.blocker_email));
    const approved = [];
    const needed = pagination ? pagination.skip + pagination.limit : 1000;
    // Authorize the parents of candidate reactions, never the full inbox.
    for (let offset = 0; approved.length < needed; offset += 500) {
      const page = await entities.MessageReaction.filter(query, pagination?.sort || '-created_date', 500, offset);
      if (!page.length) break;
      const messageIds = [...new Set(page.map(reaction => reaction.message_id))];
      const parents = await entities.ChatMessage.filter({ $and: [participant(email), { id: { $in: messageIds } }] }, undefined, 500);
      const allowed = new Set(parents.filter(message => !hidden.has(message.sender_email) && !hidden.has(message.receiver_email)).map(message => message.id));
      approved.push(...page.filter(reaction => allowed.has(reaction.message_id) && !hidden.has(reaction.user_email)));
      if (page.length < 500) break;
    }
    return pagination ? approved.slice(pagination.skip, needed) : approved;
  }
  // Avoid an unnecessary compound filter around empty scopes. Profile reads
  // have no additional scope; send their validated query straight to storage.
  const storageQuery = !Object.keys(scope).length ? query
    : !Object.keys(query).length ? scope : { $and: [scope, query] };
  // Message lists page through scoped storage instead of reading the entire inbox.
  // Apply blocks before counting pagination so hidden conversations create no gaps.
  if (entity === 'ChatMessage' && pagination) {
    const blocks = await blocksPromise;
    const hidden = new Set(blocks.map(b => b.blocker_email === email ? b.blocked_email : b.blocker_email));
    const approved = [];
    const needed = pagination.skip + pagination.limit;
    await measure("records", async () => {
      for (let offset = 0; approved.length < needed; offset += 500) {
        const page = await entities.ChatMessage.filter(storageQuery, pagination.sort, 500, offset);
        approved.push(...page.filter(row => !hidden.has(row.sender_email) && !hidden.has(row.receiver_email)));
        if (page.length < 500) break;
      }
    });
    return approved.slice(pagination.skip, needed).map(row => {
      const safe = { ...row, has_private_media: !!row.media_uri, legacy_media_unavailable: !!row.media_url && !row.media_uri };
      delete safe.media_uri; delete safe.media_url;
      return safe;
    });
  }
  const [blocks, rows] = await Promise.all([blocksPromise, measure("records", () => all(entities[entity], storageQuery))]);
  hidden = new Set(blocks.map(b => b.blocker_email === email ? b.blocked_email : b.blocker_email));
  const visible = await measure("filter", () => rows.filter(row => {
    if (entity === 'BlockedUser') return true;
    const emails = ['user_email','sender_email','receiver_email','from_email','to_email','viewer_email','viewed_email','conversation_partner','actor_email'];
    if (emails.some(key => hidden.has(row[key]))) return false;
    if (entity === 'ScentProfile' && row.user_email !== email && row.invisible_mode) return false;
    if (entity === 'TypingIndicator' && Date.parse(row.expires_at) <= Date.now()) return false;
    return true;
  }));
  const prepared = entity === 'ScentProfile' ? await withInterestRoles(entities, visible, viewer) : visible;
  return prepared.map(row => {
    if (entity === 'ScentProfile') return sanitizeProfile(row, email);
    if (entity === 'ChatMessage') {
      const safe = { ...row, has_private_media: !!row.media_uri, legacy_media_unavailable: !!row.media_url && !row.media_uri };
      delete safe.media_uri;
      delete safe.media_url;
      return safe;
    }
    return row;
  });
}
export async function handleRequest(req, makeClient = createClientFromRequest) {
  const started = Date.now();
  const timings = {};
  const requestId = crypto.randomUUID();
  let profileRead = false;
  let ownerDiagnostics = false;
  const measure = async (stage, work) => {
    const before = Date.now();
    try { return await work(); }
    finally { timings[stage] = Date.now() - before; }
  };
  const respond = (body, options: ResponseInit = {}) => {
    const diagnostics = { requestId, total: Date.now() - started, ...timings };
    if (profileRead) console.info("profile_request_timing", JSON.stringify({ ...diagnostics, status: options.status || 200 }));
    return Response.json(ownerDiagnostics ? { ...body, diagnostics } : body, options);
  };
  try {
    const client = makeClient(req);
    let me;
    try { me = await measure("authentication", () => client.auth.me()); } catch { return respond({ error: 'Unauthorized' }, { status: 401 }); }
    if (!me?.email) return respond({ error: 'Unauthorized' }, { status: 401 });
    const { entity, action, id, ids, data = {}, query = {}, sort = '-created_date', limit = 1000, skip = 0 } = await req.json();
    profileRead = entity === "ScentProfile" && (action === "list" || action === "get");
    ownerDiagnostics = profileRead && isOwnerAdmin(me);
    if (!Object.hasOwn(FIELDS, entity)) fail('Unsupported entity', 400);
    const entities = client.asServiceRole.entities;
    if (action === 'discoveryPreferences' || action === 'saveDiscoveryPreferences') {
      if (entity !== 'ScentProfile') fail('Unsupported preference entity', 400);
      const state = await discoveryState(entities, me);
      if (action === 'saveDiscoveryPreferences') {
        if (!state.active) fail('Stinkrz Unleashed is required to change discovery filters', 403);
        if (!data || typeof data !== 'object' || Array.isArray(data) || Object.keys(data).some(key => !['enabled','excluded_tags','excluded_roles'].includes(key)) || typeof data.enabled !== 'boolean' || !Array.isArray(data.excluded_tags) || data.excluded_tags.length > 100 || data.excluded_tags.some(tag => typeof tag !== 'string' || tag.length > 80)) fail('Invalid discovery preferences', 400);
        const tags = canonicalTags(data.excluded_tags);
        if (tags.some(tag => !DISCOVERY_OPTIONS.includes(tag))) fail('Unknown discovery interest', 400);
        const roles = data.excluded_roles === undefined ? state.excluded_roles : cleanExcludedRoles(data.excluded_roles);
        const patch = { user_id: me.id, enabled: data.enabled, excluded_tags: tags, excluded_roles: roles };
        if (state.preference) await entities.DiscoveryPreference.update(state.preference.id, patch);
        else await entities.DiscoveryPreference.create(patch);
        return respond({ result: discoveryResponse({ ...state, enabled: patch.enabled, excluded_tags: tags, excluded_roles: roles }) });
      }
      return respond({ result: discoveryResponse(state) });
    }
    if (action === 'discoveryList') {
      if (entity !== 'ScentProfile') fail('Unsupported discovery entity', 400);
      const [rows, state] = await Promise.all([readRows(entities, entity, me.email, {}, measure, null, me), discoveryState(entities, me)]);
      return respond({ result: applyDiscovery(rows, me, state) });
    }
    if (action === 'mapList') {
      if (entity !== 'ScentProfile') fail('Unsupported map entity', 400);
      const ownerMapView = isOwnerAdmin(me);
      const now = Date.now();
      const [rows, state] = await Promise.all([readRows(entities, entity, me.email, {}, measure, null, me), discoveryState(entities, me)]);
      const profiles = applyDiscovery(rows, me, state).filter(row => {
        if (row.user_email === me.email) return true;
        if (!Number.isFinite(row.location_lat) || !Number.isFinite(row.location_lng) || row.invisible_mode) return false;
        if (ownerMapView || row.show_online_status === false) return true;
        const elapsed = now - Date.parse(row.last_active);
        return Number.isFinite(elapsed) && elapsed <= 48 * 60 * 60 * 1000;
      });
      return respond({ result: { profiles, ownerMapView } });
    }
    if (['get','update','delete'].includes(action) && (typeof id !== 'string' || !id.trim())) fail('Invalid record id', 400);
    if (action === 'forMessages') {
      if (entity !== 'MessageReaction' || !Array.isArray(ids) || !ids.length || ids.length > 500 || ids.some(value => typeof value !== 'string' || !value.trim() || value.length > 200)) fail('Invalid reaction message ids', 400);
      if (!Number.isInteger(skip) || skip < 0 || skip > 100000 || !Number.isInteger(limit) || limit < 1 || limit > 1000) fail('Invalid reaction pagination', 400);
      const [parents, blocks] = await Promise.all([
        entities.ChatMessage.filter({ $and: [participant(me.email), { id: { $in: [...new Set(ids)] } }] }, undefined, 500),
        all(entities.BlockedUser, { $or: [{ blocker_email: me.email }, { blocked_email: me.email }] }),
      ]);
      const hidden = new Set(blocks.map(block => block.blocker_email === me.email ? block.blocked_email : block.blocker_email));
      const allowedIds = parents.filter(message => !hidden.has(message.sender_email) && !hidden.has(message.receiver_email)).map(message => message.id);
      if (!allowedIds.length) return respond({ result: { rows: [], nextSkip: null } });
      const page = await entities.MessageReaction.filter({ message_id: { $in: allowedIds } }, '-created_date', limit, skip);
      return respond({ result: { rows: page.filter(reaction => !hidden.has(reaction.user_email)), nextSkip: page.length === limit ? skip + limit : null } });
    }
    if (action === 'reconcileMessages') {
      if (entity !== 'ChatMessage' || !Array.isArray(ids) || ids.length < 1 || ids.length > 1000 || ids.some(value => typeof value !== 'string' || !value.trim() || value.length > 200)) fail('Invalid message ids', 400);
      // Scope and block checks are identical to ordinary message reads. Never
      // trust a cached client row to establish continued access.
      const rows = await readRows(entities, entity, me.email, { id: { $in: [...new Set(ids)] } }, measure);
      return respond({ result: rows });
    }
    if (action === 'list' || action === 'get') {
      if (!query || typeof query !== 'object' || Array.isArray(query)) fail('Invalid query', 400);
      // Raw GPS must never influence caller-controlled predicates. Rounding
      // response rows alone still allows exact-coordinate existence probing.
      const privateProfileKeys = ['location_lat','location_lng','last_viewers_check','send_read_receipts','interest_roles'];
      if (entity === 'ScentProfile' && (Object.keys(query).some(key => privateProfileKeys.includes(key)) || (typeof sort === 'string' && privateProfileKeys.includes(sort.replace(/^-/, ''))))) fail('Unsupported profile filter or sort', 400);
      for (const [key, value] of Object.entries(query)) {
        if (!['id', 'created_date', ...(entity === 'Notification' ? ['user_email','actor_email','type','message_id','read'] : FIELDS[entity])].includes(key) || !['string','boolean','number'].includes(typeof value)) fail('Invalid query', 400);
      }
      if (typeof sort !== 'string' || !['id','created_date','updated_date',...FIELDS[entity]].includes(sort.replace(/^-/, ''))) fail('Invalid sort', 400);
      if (!Number.isInteger(limit) || limit < 1 || limit > 1000 || !Number.isInteger(skip) || skip < 0 || skip > 100000) fail('Invalid pagination', 400);
      const messagePage = ['ChatMessage','MessageReaction'].includes(entity) && action === 'list' ? { sort, limit, skip } : null;
      const rows = await readRows(entities, entity, me.email, action === 'get' ? { id } : query, measure, messagePage, me);
      const descending = sort.startsWith('-');
      const key = sort.replace(/^-/, '');
      rows.sort((a,b) => ((a[key] > b[key]) ? 1 : (a[key] < b[key] ? -1 : 0)) * (descending ? -1 : 1));
      if (action === 'get') {
        if (!rows[0]) fail('Record unavailable', 404);
        return respond({ result: rows[0] });
      }
      if (!Number.isInteger(limit) || limit < 1 || limit > 1000 || !Number.isInteger(skip) || skip < 0) fail('Invalid pagination', 400);
      return respond({ result: messagePage ? rows : rows.slice(skip, skip + limit) });
    }
    if (!['create','update','delete'].includes(action)) fail('Unsupported action', 400);
    if (!data || typeof data !== 'object' || Array.isArray(data)) fail('Invalid data', 400);
    for (const key of Object.keys(data)) if (!FIELDS[entity].includes(key)) fail('Invalid field', 400);
    let row = null;
    if (action !== 'create') {
      row = (await entities[entity].filter({ id }, undefined, 1))[0];
      if (!row) fail('Record unavailable', 404);
      const owner = entity === 'ChatMessage' ? (action === 'update' ? 'receiver_email' : 'sender_email') : OWNERS[entity];
      if (row[owner] !== me.email && !(action === 'delete' && me.role === 'admin' && ['ScentProfile','StatusPost'].includes(entity))) fail('Forbidden');
      if (action === 'delete') {
        await entities[entity].delete(id);
        return respond({ result: { success: true } });
      }
    }
    const patch = { ...data };
    const merged = { ...row, ...patch };
    if (entity === 'Notification') {
      if (action === 'create' || Object.keys(patch).some(k => k !== 'read') || typeof patch.read !== 'boolean') fail('Forbidden');
    } else if (entity === 'ChatMessage') {
      if (action === 'create') {
        if (patch.sender_email && patch.sender_email !== me.email) fail('Forbidden');
        patch.sender_email = me.email;
        patch.read = false;
        if (patch.media_url || patch.media_type) fail('Use protected media upload', 400);
        if (typeof patch.content !== 'string' || !patch.content.trim() || patch.content.length > 10000) fail('Invalid message', 400);
      } else {
        if (Object.keys(patch).some(k => k !== 'read') || patch.read !== true) fail('Forbidden');
        const profiles = await entities.ScentProfile.filter({ user_email: me.email }, undefined, 1);
        if (profiles[0]?.send_read_receipts === false) {
          const safe = { ...row, has_private_media: !!row.media_uri, legacy_media_unavailable: !!row.media_url && !row.media_uri };
          delete safe.media_uri; delete safe.media_url;
          return respond({ result: safe });
        }
      }
      await assertUnblocked(entities, me.email, action === 'create' ? patch.receiver_email : row.sender_email);
    } else {
      const owner = OWNERS[entity];
      if (patch[owner] && patch[owner] !== me.email) fail('Forbidden');
      if (action === 'create') patch[owner] = me.email;
      if (entity === 'BlockedUser' && action === 'update') fail('Unblock and create a new block instead', 400);
      if (entity === 'Favorite' || entity === 'ProfileView' || entity === 'TypingIndicator') {
        const targetKey = { Favorite: 'to_email', ProfileView: 'viewed_email', TypingIndicator: 'conversation_partner' }[entity];
        if (row && patch[targetKey] && patch[targetKey] !== row[targetKey]) fail('Recipient cannot change');
        await assertUnblocked(entities, me.email, merged[targetKey]);
        if (entity === 'TypingIndicator') patch.expires_at = new Date(Date.now() + 4000).toISOString();
      }
      if (entity === 'MessageReaction') {
        if (row && patch.message_id && patch.message_id !== row.message_id) fail('Message cannot change');
        const message = (await entities.ChatMessage.filter({ id: merged.message_id }, undefined, 1))[0];
        if (!message || ![message.sender_email,message.receiver_email].includes(me.email)) fail('Forbidden');
        await assertUnblocked(entities, me.email, message.sender_email === me.email ? message.receiver_email : message.sender_email);
        if (typeof merged.emoji !== 'string' || merged.emoji.length > 32) fail('Invalid reaction', 400);
      }
      if (entity === 'BlockedUser') {
        if (!patch.blocked_email || patch.blocked_email === me.email) fail('Invalid block', 400);
        const existing = await entities.BlockedUser.filter({ blocker_email: me.email, blocked_email: patch.blocked_email }, undefined, 1);
        if (existing[0]) return respond({ result: existing[0] });
      }
      if (entity === 'ScentProfile') {
        if (Object.hasOwn(patch, 'interest_roles')) {
          if (!me.id) fail('Sign in again to edit interest roles', 401);
          const selected = [...(merged.fetishes || []), ...(merged.sex_kink_tags || [])];
          const roles = cleanInterestRoles(patch.interest_roles, selected);
          // Clearing saved role details is allowed even after premium expires.
          if (roles.length && !(await discoveryState(entities, me)).active) fail('Stinkrz Unleashed is required for interest roles', 403);
          patch.interest_roles = roles;
          patch.interest_roles_user_id = me.id;
        }
        if (patch.scent_intensity !== undefined && (!Number.isInteger(patch.scent_intensity) || patch.scent_intensity < 1 || patch.scent_intensity > 5)) fail('Scent intensity must be between 1 and 5', 400);
        if (patch.age !== undefined && (!Number.isInteger(patch.age) || patch.age < 18 || patch.age > 120)) fail('Stinkrz is for adults 18 or older', 400);
        if (action === 'create') {
          patch.fuzzy_location = patch.fuzzy_location !== false;
          patch.show_online_status = patch.show_online_status !== false;
          patch.send_read_receipts = patch.send_read_receipts !== false;
        }
        const effective = { ...row, ...patch };
        const lat = patch.location_lat ?? row?.location_lat;
        const lng = patch.location_lng ?? row?.location_lng;
        if (lat != null || lng != null) {
          if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) fail('Invalid location', 400);
          if (effective.fuzzy_location !== false) {
            patch.location_lat = snap(lat); patch.location_lng = snap(lng);
          }
        }
        if (effective.invisible_mode) { patch.location_lat = null; patch.location_lng = null; }
        if (effective.show_online_status === false) { patch.is_online = false; patch.last_active = null; }
      }
    }
    const result = action === 'create' ? await entities[entity].create(patch) : await entities[entity].update(id, patch);
    if (entity === 'ScentProfile') return respond({ result: (await withInterestRoles(entities, [result], me))[0] });
    if (entity === 'ChatMessage') {
      const safe = { ...result, has_private_media: !!result.media_uri, legacy_media_unavailable: !!result.media_url && !result.media_uri };
      delete safe.media_uri; delete safe.media_url;
      return respond({ result: safe });
    }
    return respond({ result });
  } catch (error) {
    return respond({ error: error instanceof Rejection ? error.message : 'Request failed' }, { status: error.status || 500 });
  }
}
// Deno passes connection info as its second argument; keep it out of the test client factory.
Deno.serve((req) => handleRequest(req));