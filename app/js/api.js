/* api.js - everything that talks to Supabase: client setup, auth, data queries, photo upload and signed URLs.
   Normal use loads supabase-js from the CDN. If the page is opened with ?mock=1 a fake in-memory backend
   (js/mock.js) is imported instead; that import never happens otherwise.
   Reads are cached for a few seconds; every write clears the cache. All functions throw a plain sentence on failure.
   Backend   initBackend sb MOCK INVITE_BASE account accountAuthed callFn ai notifyBg accessToken
   Auth      signIn signOut signingOut currentUser savePushSub removePushSub myPushSubs clientsWithoutPush
   People    getProfile(uid) getProfiles(ids) updateProfile(uid, patch) getTeam(id) getTeamCoaches(teamId)
             getTeams() -> admin: [{...team, coaches}]   createTeam(name) -> team
             faceUrls(profiles) await before rendering avatar(profile); faceUrl(path) sync
             uploadAvatar(blob) -> updated profile (blob: resizeImage(file, {max: 512, square: true}))
   Clients   getClients()  my team, coach's own records removed     getClient(id) insertClient updateClient mergePlan(id, planPatch, columns)
             getMyClient(uid?) -> my own record or null            getSharedSelfClients() -> coaches sharing with me
             startMyTracking('program'|'lifestyle'|'free') -> record   setShare(clientId, on)
             getHelpers addHelper removeHelper
   Reviews   getReviews(clientId) getReviewsSelf() getAllReviews(ids) saveReview(id|null, row) moveReview(id, date) deleteReview(id)
   Meals     getPosts(clientId, limit) getRecentPosts(ids, sinceIso) getPost insertPost
             updatePost(post, {blob?, slot?}) -> post (new photo clears the plate check)    deletePost(post) -> {warning}
             getComments getCommentsFor addComment removeComment(id) getReactions getReactionsFor addReaction -> row  removeReaction(id)
   Days      getChecklist(clientId, day) getTicks(clientIds, fromDay) setCheck(clientId, day, item, done)
   Photos    getPhotos(clientId, reviewId?) getPhotosForClients(ids, kind?) insertPhoto(row | rows) uploadBlob(clientId, blob) -> path
             signedUrls(paths) -> {path: url}
             removeReviewPhotos(reviewId, kind, keepPath?) -> {warning}  a review's photos of one kind, but keepPath */
import { addDays, today, uuid, errMsg } from './util.js?v=3';

export const SUPABASE_URL = 'https://hcxebnkhpzhlaizfoske.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_h_3wQh0YGqAS0DfFIaoQVA_lsuruGj0';
export const INVITE_BASE = 'https://alvacy.com/app/#/join/';
export const MOCK = new URLSearchParams(location.search).get('mock') === '1';

export let sb = null;
export let initError = '';
let mockApi = null;

export async function initBackend() {
  try {
    if (MOCK) {
      mockApi = await import('./mock.js?v=3');
      sb = mockApi.createMock();
    } else {
      const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
      sb = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } });
    }
  } catch (e) {
    console.error(e);
    initError = 'The app could not load its connection library, so nothing can be saved or shown. Check your internet connection and reload. (' + errMsg(e) + ')';
  }
  return sb;
}
const need = () => { if (!sb) throw new Error(initError || 'The app is not connected yet. Reload the page.'); return sb; };
const must = ({ data, error }) => { if (error) throw new Error(error.message || String(error)); return data; };

// Supabase returns at most 1000 rows per request. `build` makes a fresh, stably ordered query for each page.
async function allRows(build) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const page = must(await build().range(from, from + 999));
    rows.push(...page);
    if (page.length < 1000) return rows;
  }
}

// ---------- Edge function: account actions ----------
export async function account(body, token) {
  if (MOCK) return mockApi.account(body);
  let res, json = {};
  try {
    res = await fetch(`${SUPABASE_URL}/functions/v1/account`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: SUPABASE_KEY, ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      body: JSON.stringify(body),
    });
  } catch (e) { throw new Error('Could not reach the server. Check your internet connection and try again.'); }
  try { json = await res.json(); } catch (e) { /* not json */ }
  if (!res.ok || json.error) throw new Error(json.error || `The server answered with an error (${res.status}). Please try again.`);
  return json;
}
// ---------- Edge functions with the signed-in user's token: ai, notify ----------
export async function callFn(name, body) {
  if (MOCK) return mockApi.fn(name, body);
  const token = await accessToken();
  if (!token) throw new Error('You are signed out. Please sign in again.');
  let res, json = {};
  try {
    res = await fetch(`${SUPABASE_URL}/functions/v1/${name}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', apikey: SUPABASE_KEY, Authorization: 'Bearer ' + token }, body: JSON.stringify(body),
    });
  } catch (e) { throw new Error('Could not reach the server. Check your internet connection and try again.'); }
  try { json = await res.json(); } catch (e) { /* not json */ }
  if (!res.ok || json.error) throw new Error(json.error || `The server answered with an error (${res.status}).`);
  return json;
}
export const ai = (body) => callFn('ai', body);
// Fire-and-forget push notification; never blocks the screen, errors only go to the console.
export function notifyBg(body) { callFn('notify', body).catch((e) => console.error('notify failed:', e?.message || e)); }
export async function accessToken() { const { data } = await need().auth.getSession(); return data?.session?.access_token || ''; }
export async function accountAuthed(body) { return account(body, await accessToken()); }

// ---------- Auth ----------
export async function signIn(email, password) {
  const { data, error } = await need().auth.signInWithPassword({ email: email.trim(), password });
  if (error) throw new Error(/invalid login/i.test(error.message) ? 'Email or password is not right. Check both and try again.' : error.message);
  return data;
}
export let signingOut = false; // lets app.js tell a chosen log out from an expired session
export async function signOut() {
  signingOut = true;
  cache.clear(); urlCache.clear(); faces.clear();
  try { await need().auth.signOut(); } finally { signingOut = false; }
}
// ---------- Push subscriptions (own rows only) ----------
export async function savePushSub(sub) {
  const q = need().from('push_subscriptions');
  must(await q.delete().eq('endpoint', sub.endpoint)); // only removes this user's own old row
  must(await need().from('push_subscriptions').insert({ endpoint: sub.endpoint, keys: sub.keys }));
}
export async function removePushSub(endpoint) { must(await need().from('push_subscriptions').delete().eq('endpoint', endpoint)); }
export async function myPushSubs() { return must(await need().from('push_subscriptions').select('endpoint')); }
// Coach only: ids of the caller's clients with no push subscription (ids only, never endpoints or keys).
export async function clientsWithoutPush() {
  if (MOCK) return mockApi.clientsWithoutPush();
  return must(await need().rpc('clients_without_push'));
}
export async function currentUser() { if (!sb) return null; const { data } = await sb.auth.getSession(); return data?.session?.user || null; }

// ---------- Tiny cache (cleared on every write) ----------
const cache = new Map();
export function memo(key, fn, ttl = 20000) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.t < ttl) return hit.p;
  const p = fn().catch((e) => { cache.delete(key); throw e; });
  cache.set(key, { t: Date.now(), p });
  return p;
}
export const invalidate = () => cache.clear();

const ids = (list) => [...list].sort().join(',');

// ---------- Profiles, teams, clients ----------
// Admin only: every team with its number of coaches (nothing about clients).
export const getTeams = () => memo('teams', async () => {
  const teams = must(await need().from('teams').select('*').order('name'));
  const coaches = must(await need().from('profiles').select('id, team_id').in('role', ['coach', 'admin']));
  return teams.map((t) => ({ ...t, coaches: coaches.filter((c) => c.team_id === t.id).length }));
});
export async function createTeam(name) {
  const clean = String(name || '').trim();
  if (!clean) throw new Error('Give the team a name first.');
  const base = clean.toLowerCase().replace(/^team\s+/, '').replace(/[^a-z0-9]/g, '').slice(0, 10) || 'team';
  const row = { name: clean, join_code: base + String(Math.floor(1000 + Math.random() * 9000)) };
  const r = must(await need().from('teams').insert(row).select().single());
  invalidate(); return r;
}

// ---------- Faces (profile photos) ----------
const faces = new Map(); // avatar_path -> {url, exp}
const siteFace = (path) => path.startsWith('/images/coach-');
export function faceUrl(path) {
  if (!path) return '';
  if (siteFace(path)) return path;
  const hit = faces.get(path);
  return hit && hit.exp > Date.now() ? hit.url : '';
}
// Failures are not fatal: the initials show instead.
export async function faceUrls(profiles) {
  const want = [...new Set((profiles || []).map((p) => p?.avatar_path).filter((p) => p && !siteFace(p) && !faceUrl(p)))];
  if (!want.length) return;
  try {
    const { data, error } = await need().storage.from('avatars').createSignedUrls(want, 3600);
    if (error) throw error;
    (data || []).forEach((d) => { if (d.signedUrl) faces.set(d.path, { url: d.signedUrl, exp: Date.now() + 50 * 60000 }); });
  } catch (e) { console.warn('Could not load profile photos:', e); }
}
export async function uploadAvatar(blob) {
  const u = await currentUser();
  if (!u) throw new Error('You are signed out. Please sign in again.');
  if (blob.size > 512 * 1024) throw new Error('That photo is too large. Try another photo.');
  const old = (await getProfile(u.id))?.avatar_path;
  const path = `${u.id}/${uuid()}.jpg`;
  const bucket = need().storage.from('avatars');
  const { error } = await bucket.upload(path, blob, { contentType: 'image/jpeg', upsert: false });
  if (error) throw new Error('Your photo could not be uploaded: ' + (error.message || 'unknown error') + '. Try again.');
  const profile = await updateProfile(u.id, { avatar_path: path });
  if (old && !siteFace(old)) { const r = await bucket.remove([old]); if (r.error) console.warn('Old profile photo not removed:', r.error); }
  await faceUrls([profile]);
  return profile;
}
export const getProfile = (uid) => memo('profile:' + uid, async () => must(await need().from('profiles').select('*').eq('id', uid).maybeSingle()));
export async function updateProfile(uid, patch) { const r = must(await need().from('profiles').update(patch).eq('id', uid).select().maybeSingle()); invalidate(); return r; }
export const getProfiles = (ids) => memo('profiles:' + [...ids].sort().join(','), async () => {
  if (!ids.length) return [];
  return must(await need().from('profiles').select('*').in('id', [...new Set(ids)]));
});
export const getTeam = (id) => memo('team:' + id, async () => must(await need().from('teams').select('*').eq('id', id).maybeSingle()));
export const getTeamCoaches = (teamId) => memo('coaches:' + teamId, async () =>
  must(await need().from('profiles').select('*').eq('team_id', teamId).in('role', ['coach', 'admin'])));
export const getClientByUser = (uid) => memo('myclient:' + uid, async () => must(await need().from('clients').select('*').eq('user_id', uid).maybeSingle()));
export async function getMyClient(uid) { return getClientByUser(uid || (await currentUser())?.id); }
const allClients = () => memo('clients', () => allRows(() => need().from('clients').select('*').order('full_name').order('id')));
const myProfile = async () => getProfile((await currentUser())?.id);
// The one place where coaches' own records are dropped from client lists (and other teams' clients with them).
export async function getClients() {
  const [rows, me] = await Promise.all([allClients(), myProfile()]);
  return rows.filter((c) => !c.is_self && c.team_id === me?.team_id);
}
export async function getSharedSelfClients() {
  const [rows, me] = await Promise.all([allClients(), myProfile()]);
  return rows.filter((c) => c.is_self && c.share_with_leader && c.user_id !== me?.id && c.team_id === me?.team_id);
}
export async function startMyTracking(mode) {
  const id = must(await need().rpc('start_my_tracking', { p_mode: mode }));
  invalidate(); return getClient(id);
}
export const setShare = (clientId, on) => updateClient(clientId, { share_with_leader: !!on });
export const getClient = (id) => memo('client:' + id, async () => must(await need().from('clients').select('*').eq('id', id).maybeSingle()));
export async function insertClient(row) { const r = must(await need().from('clients').insert(row).select().single()); invalidate(); return r; }
export async function updateClient(id, patch) { const r = must(await need().from('clients').update(patch).eq('id', id).select().single()); invalidate(); return r; }
export const getHelpers = (clientIds) => memo('helpers:' + ids(clientIds), async () => {
  if (!clientIds.length) return [];
  return allRows(() => need().from('client_helpers').select('*').in('client_id', clientIds).order('client_id').order('coach_id'));
});
export async function addHelper(client_id, coach_id) { must(await need().from('client_helpers').insert({ client_id, coach_id })); invalidate(); }
export async function removeHelper(client_id, coach_id) { must(await need().from('client_helpers').delete().eq('client_id', client_id).eq('coach_id', coach_id)); invalidate(); }

// ---------- Reviews ----------
export const getReviews = (clientId) => memo('reviews:' + clientId, async () =>
  must(await need().from('reviews').select('*').eq('client_id', clientId).order('review_date', { ascending: true }).order('created_at', { ascending: true })));
export const getAllReviews = (list) => memo('allreviews:' + ids(list), async () => {
  if (!list.length) return [];
  return allRows(() => need().from('reviews').select('*').in('client_id', list).order('review_date', { ascending: true }).order('id'));
});
export async function saveReview(id, row) {
  const t = need().from('reviews');
  const r = id ? must(await t.update(row).eq('id', id).select().single()) : must(await t.insert(row).select().single());
  invalidate(); return r;
}
export async function getReviewsSelf() { const c = await getMyClient(); return c ? getReviews(c.id) : []; }
export const moveReview = (id, date) => saveReview(id, { review_date: date });
const NOT_ALLOWED = 'It may already be gone, or your account cannot change it.';
export async function deleteReview(id) {
  const photos = must(await need().from('photos').select('path').eq('review_id', id));
  const gone = must(await need().from('reviews').delete().eq('id', id).select('id'));
  invalidate();
  if (!gone?.length) throw new Error('Nothing was deleted. ' + NOT_ALLOWED);
  return { warning: await removeFiles(photos.map((p) => p.path)) };
}
// Best effort after the row is gone; returns a sentence to show when the file stayed behind.
async function removeFiles(paths) {
  const list = paths.filter(Boolean);
  if (!list.length) return '';
  const { error } = await need().storage.from('photos').remove(list);
  if (!error) return '';
  console.warn('Photo file not removed:', error);
  return 'It is deleted, but the photo file could not be removed from storage.';
}

// Removes a review's photos of one kind (all but keepPath): the rows first, then the files, best effort.
export async function removeReviewPhotos(reviewId, kind, keepPath = '') {
  const rows = must(await need().from('photos').select('id, path').eq('review_id', reviewId).eq('kind', kind)).filter((p) => p.path !== keepPath);
  if (!rows.length) return { warning: '' };
  const gone = must(await need().from('photos').delete().in('id', rows.map((p) => p.id)).select('id'));
  invalidate();
  if (!gone?.length) throw new Error('Nothing was deleted. ' + NOT_ALLOWED);
  return { warning: await removeFiles(rows.map((p) => p.path)) };
}

// ---------- Posts, comments, reactions ----------
export const getPosts = (clientId, limit = 60) => memo(`posts:${clientId}:${limit}`, async () =>
  must(await need().from('posts').select('*').eq('client_id', clientId).order('created_at', { ascending: false }).limit(limit)));
export const getRecentPosts = (clientIds, sinceIso) => memo(`recentposts:${sinceIso.slice(0, 10)}:${ids(clientIds)}`, async () => {
  if (!clientIds.length) return [];
  return allRows(() => need().from('posts').select('*').in('client_id', clientIds).gte('created_at', sinceIso).order('created_at', { ascending: false }).order('id'));
});
export const getPost = (id) => memo('post:' + id, async () => must(await need().from('posts').select('*').eq('id', id).maybeSingle()), 5000);
export async function insertPost(row) { const r = must(await need().from('posts').insert(row).select().single()); invalidate(); return r; }
export async function updatePost(post, { blob, slot } = {}) {
  const patch = {};
  if (slot) patch.slot = slot;
  if (blob) Object.assign(patch, { photo_path: await uploadBlob(post.client_id, blob), plate: null });
  const rows = must(await need().from('posts').update(patch).eq('id', post.id).select());
  invalidate();
  if (!rows?.length) throw new Error('This meal was not changed. Only the person who posted it can change it.');
  if (blob) {
    // photos rows cannot be updated, so the old row is replaced
    try {
      must(await need().from('photos').delete().eq('post_id', post.id));
      await insertPhoto({ client_id: post.client_id, post_id: post.id, kind: 'meal', path: patch.photo_path, created_by: (await currentUser()).id });
    } catch (e) { console.warn('Photo record not updated:', e); throw new Error('The new photo is on the meal, but it could not be filed. Please choose the photo again.'); }
    await removeFiles([post.photo_path]);
  }
  return rows[0];
}
export async function deletePost(post) {
  must(await need().from('photos').delete().eq('post_id', post.id));
  const gone = must(await need().from('posts').delete().eq('id', post.id).select('id'));
  invalidate();
  if (!gone?.length) throw new Error('Nothing was deleted. ' + NOT_ALLOWED);
  return { warning: await removeFiles([post.photo_path]) };
}
export const getComments = (clientId) => memo('comments:' + clientId, async () =>
  must(await need().from('comments').select('*').eq('client_id', clientId).order('created_at', { ascending: true })), 5000);
export const getCommentsFor = (clientIds, sinceIso) => memo(`allcomments:${sinceIso.slice(0, 10)}:${ids(clientIds)}`, async () => {
  if (!clientIds.length) return [];
  return allRows(() => need().from('comments').select('*').in('client_id', clientIds).gte('created_at', sinceIso).order('id'));
});
export async function addComment(row) { const r = must(await need().from('comments').insert(row).select().single()); invalidate(); return r; }
export async function removeComment(id) { must(await need().from('comments').delete().eq('id', id)); invalidate(); }
export const getReactions = (clientId) => memo('reactions:' + clientId, async () =>
  must(await need().from('reactions').select('*').eq('client_id', clientId)), 5000);
export const getReactionsFor = (clientIds, sinceIso) => memo(`allreactions:${sinceIso.slice(0, 10)}:${ids(clientIds)}`, async () => {
  if (!clientIds.length) return [];
  return allRows(() => need().from('reactions').select('*').in('client_id', clientIds).gte('created_at', sinceIso).order('id'));
});
export async function addReaction(row) { const r = must(await need().from('reactions').insert(row).select().single()); invalidate(); return r; }
export async function removeReaction(id) { must(await need().from('reactions').delete().eq('id', id)); invalidate(); }

// ---------- Checklist ----------
export const getChecklist = (clientId, day) => memo(`check:${clientId}:${day}`, async () =>
  must(await need().from('checklist').select('*').eq('client_id', clientId).eq('day', day)), 3000);
export async function setCheck(client_id, day, item, done) {
  const t = need().from('checklist');
  if (done) must(await t.upsert({ client_id, day, item, done: true }, { onConflict: 'client_id,day,item' }));
  else must(await t.delete().eq('client_id', client_id).eq('day', day).eq('item', item));
  invalidate();
}

export const getTicks = (clientIds, fromDay) => memo(`ticks:${fromDay}:${ids(clientIds)}`, async () => {
  if (!clientIds.length) return [];
  return allRows(() => need().from('checklist').select('*').in('client_id', clientIds).gte('day', fromDay).eq('done', true).order('client_id').order('day').order('item'));
}, 3000);

// ---------- Photos / storage ----------
export const getPhotos = (clientId, reviewId) => memo(`photos:${clientId}:${reviewId || ''}`, async () => {
  let q = need().from('photos').select('*').eq('client_id', clientId);
  if (reviewId) q = q.eq('review_id', reviewId);
  return must(await q.order('created_at', { ascending: true }));
});
// Merge keys into clients.plan (read the fresh row first so other plan keys are kept).
export async function mergePlan(id, patch, extra = {}) {
  const fresh = must(await need().from('clients').select('plan').eq('id', id).single());
  const r = must(await need().from('clients').update({ ...extra, plan: { ...(fresh.plan || {}), ...patch } }).eq('id', id).select().single());
  invalidate(); return r;
}
export async function insertPhoto(row) { if (Array.isArray(row) && !row.length) return; must(await need().from('photos').insert(row)); invalidate(); }
export const getPhotosForClients = (clientIds, kind) => memo(`photosfor:${kind || ''}:${ids(clientIds)}`, async () => {
  if (!clientIds.length) return [];
  return allRows(() => { const q = need().from('photos').select('*').in('client_id', clientIds); return (kind ? q.eq('kind', kind) : q).order('created_at').order('id'); });
});
// Resized blob -> storage; returns the storage path. Path must start with <client_id>/.
export async function uploadBlob(clientId, blob) {
  const path = `${clientId}/${uuid()}.jpg`;
  const { error } = await need().storage.from('photos').upload(path, blob, { contentType: 'image/jpeg', upsert: false });
  if (error) throw new Error('Photo upload failed: ' + (error.message || 'unknown error') + '. Your photo is still here, try again.');
  return path;
}
const urlCache = new Map();
// Batch signed URLs (1 hour). Returns {path: url}. Failures just leave the path out.
export async function signedUrls(paths) {
  const out = {}; const want = [];
  [...new Set(paths.filter(Boolean))].forEach((p) => {
    const hit = urlCache.get(p);
    if (hit && hit.exp > Date.now()) out[p] = hit.url; else want.push(p);
  });
  if (want.length) {
    const { data, error } = await need().storage.from('photos').createSignedUrls(want, 3600);
    if (error) throw new Error('Could not load photos: ' + error.message);
    (data || []).forEach((d) => { if (d.signedUrl) { out[d.path] = d.signedUrl; urlCache.set(d.path, { url: d.signedUrl, exp: Date.now() + 50 * 60000 }); } });
  }
  return out;
}
export { addDays, today };
