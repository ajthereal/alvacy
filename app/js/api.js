/* api.js - everything that talks to Supabase: client setup, auth, data queries, photo upload and signed URLs.
   Normal use loads supabase-js from vendor/supabase.js. If the page is opened with ?mock=1 a fake in-memory
   backend (js/mock.js) is imported instead; that import never happens otherwise.
   Reads are cached for a few seconds; every write clears the cache. All functions throw a plain sentence on failure.
   Saved copy: every read is also kept on the phone (js/saved.js). Between openSaved() and closeSaved() a read
   answers with that copy at once while the real request runs; closeSaved() returns those requests. Only the
   router opens it, on screens without forms. After any write nothing saved is served again in this page load.
   Saved     storedUser canSave openSaved closeSaved isSaved hasSaved setLanding forget wipeSaved stamp writing
   Backend   initBackend sb MOCK INVITE_BASE account accountAuthed callFn ai notifyBg accessToken
   Auth      signIn signOut signingOut currentUser savePushSub removePushSub myPushSubs clientsWithoutPush
   People    getProfile(uid) getProfiles(ids) updateProfile(uid, patch) getTeam(id) getTeamCoaches(teamId)
             getTeams() -> admin: [{...team, coaches}]   createTeam(name) -> team
             faceUrls(profiles) signs profile photo links; faceUrl(path) sync, '' until signed
             uploadAvatar(blob) -> updated profile (blob: resizeImage(file, {max: 512, square: true}))
   Clients   getClients()  my team, coach's own records removed     getClient(id) insertClient updateClient mergePlan(id, planPatch, columns)
             getMyClient(uid?) -> my own record or null            getSharedSelfClients() -> coaches sharing with me
             startMyTracking('program'|'lifestyle'|'free') -> record   setShare(clientId, on)
             getHelpers addHelper removeHelper
   Book      readBook(clientId, path) -> what the AI read off a monitoring sheet photo (see bookdata.fromRead)
   Leaders   getUplines() -> [{coach_id, leader_id}] of my team, [] before the book-first migration   setUpline(coachId, leaderId|null)
   Reviews   getReviews(clientId) getReviewsSelf() getAllReviews(ids) saveReview(id|null, row) moveReview(id, date) deleteReview(id)
   Meals     getPosts(clientId, limit) getRecentPosts(ids, sinceIso) getPost insertPost
             updatePost(post, {blob?, slot?}) -> post (new photo clears the plate check)    deletePost(post) -> {warning}
             getComments getCommentsFor addComment removeComment(id) getReactions getReactionsFor addReaction -> row  removeReaction(id)
   Days      getChecklist(clientId, day) getTicks(clientIds, fromDay) setCheck(clientId, day, item, done)
   Photos    getPhotos(clientId, reviewId?) getPhotosForClients(ids, kind?) insertPhoto(row | rows) uploadBlob(clientId, blob) -> path
             signedUrls(paths) -> {path: url}   photoUrl(path) sync, '' until signed
             removeReviewPhotos(reviewId, kind, keepPath?) -> {warning}  a review's photos of one kind, but keepPath */
import { addDays, today, uuid, errMsg } from './util.js?v=6';
import * as store from './saved.js?v=6';

export const SUPABASE_URL = 'https://hcxebnkhpzhlaizfoske.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_h_3wQh0YGqAS0DfFIaoQVA_lsuruGj0';
export const INVITE_BASE = 'https://alvacy.com/app/#/join/';
// Demo data (js/mock.js) with ?mock=1, and always away from alvacy.com, so a preview copy of the app can never touch real clients.
export const LIVE_HOSTS = ['alvacy.com', 'www.alvacy.com'];
export const MOCK = new URLSearchParams(location.search).get('mock') === '1' || !LIVE_HOSTS.includes(location.hostname);

export let sb = null;
export let initError = '';
let mockApi = null;

export async function initBackend() {
  try {
    if (MOCK) {
      mockApi = await import('./mock.js?v=6');
      sb = mockApi.createMock();
    } else {
      const { createClient } = await import('../vendor/supabase.js?v=6');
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
  await wipeSaved(); // nothing of an earlier person stays on this phone
  const { data, error } = await need().auth.signInWithPassword({ email: email.trim(), password });
  if (error) throw new Error(/invalid login/i.test(error.message) ? 'Email or password is not right. Check both and try again.' : error.message);
  return data;
}
export let signingOut = false; // lets app.js tell a chosen log out from an expired session
export async function signOut() {
  signingOut = true;
  try { await need().auth.signOut(); await wipeSaved(); } finally { signingOut = false; }
}
// ---------- Push subscriptions (own rows only) ----------
export async function savePushSub(sub) {
  const q = need().from('push_subscriptions');
  must(await q.delete().eq('endpoint', sub.endpoint)); // only removes this user's own old row
  must(await need().from('push_subscriptions').insert({ endpoint: sub.endpoint, keys: sub.keys }));
  cache.delete('pushsubs');
}
export async function removePushSub(endpoint) { must(await need().from('push_subscriptions').delete().eq('endpoint', endpoint)); cache.delete('pushsubs'); }
export const myPushSubs = () => memo('pushsubs', async () => must(await need().from('push_subscriptions').select('endpoint')));
// Coach only: ids of the caller's clients with no push subscription (ids only, never endpoints or keys).
export async function clientsWithoutPush() {
  if (MOCK) return mockApi.clientsWithoutPush();
  return must(await need().rpc('clients_without_push'));
}
// The person supabase-js keeps on this phone, read without the network (their token may be out of date).
const AUTH_KEY = `sb-${new URL(SUPABASE_URL).hostname.split('.')[0]}-auth-token`;
export function storedUser() {
  if (MOCK) return null;
  try { return JSON.parse(localStorage.getItem(AUTH_KEY))?.user || null; } catch (e) { return null; }
}
export async function currentUser() {
  if (!sb) return null;
  if (pass) return storedUser(); // showing the saved screen must not wait for the login renewal
  const { data } = await sb.auth.getSession();
  return data?.session?.user || null;
}

// ---------- Tiny cache (cleared on every write) and the saved copy ----------
const cache = new Map();   // key -> {p, t, pending}
const served = new Set();  // saved keys already shown once in this page load
const recipes = new Map(); // key -> fn, the reads of screens with a saved copy, to save them again after a write
let pass = null;           // {hits: key -> promise, fresh: [promise]} while a saved screen is being built
let landing = false, wrote = false, epoch = 0, writes = 0, refill = 0;
const MAX_AGE = 7 * 86400000;
export const canSave = () => !!sb && !wrote && !!storedUser();
export const openSaved = () => { pass ||= { hits: new Map(), fresh: [] }; };
export const closeSaved = () => { const fresh = pass?.fresh || []; pass = null; return fresh; };
export const isSaved = () => !!pass;
export const setLanding = (on) => { landing = on; };
export const forget = () => cache.clear(); // drop what is in memory, the saved copy stays
export const stamp = () => epoch;          // moves with every write
export const writing = () => writes > 0;

// a date inside the key would make yesterday's copy useless today
const savedKey = (uid, key) => `${uid}|${key.replace(/^(recentposts|allcomments|allreactions|ticks):\d{4}-\d\d-\d\d:/, '$1:').replace(/^(check:[^:]+):.*/, '$1')}`;
const dayOf = (key) => /^check:[^:]+:(.*)/.exec(key)?.[1] || '';
// invite links and team codes are not kept on the phone
const strip = (v) => (Array.isArray(v) ? v.map(strip) : v && typeof v === 'object'
  ? Object.fromEntries(Object.entries(v).filter(([k]) => k !== 'invite_token' && k !== 'join_code')) : v);
async function readSaved(uid, key) {
  const hit = await store.get('data', savedKey(uid, key));
  if (!hit || Date.now() - hit.t > MAX_AGE) return null;
  return dayOf(key) === hit.day ? hit : { ...hit, v: [] }; // ticks of an earlier day are not today's ticks
}
export const hasSaved = async (key) => !MOCK && !!storedUser() && !!(await readSaved(storedUser().id, key));
async function keep(uid, at, key, v) {
  // without a valid login the server answers with empty lists, which must not replace the copy
  const { data } = await sb.auth.getSession();
  if (data?.session?.user?.id === uid && at === epoch) await store.put('data', savedKey(uid, key), { v: strip(v), t: Date.now(), day: dayOf(key) });
}

function load(key, fn) {
  const uid = storedUser()?.id, at = epoch;
  const entry = { t: Date.now(), pending: true };
  entry.p = fn().then((v) => {
    entry.pending = false; entry.t = Date.now();
    if (uid && key !== 'pushsubs') keep(uid, at, key, v).catch((e) => console.warn('Not saved on this phone:', e));
    return v;
  }, (e) => { if (cache.get(key) === entry) cache.delete(key); throw e; });
  cache.set(key, entry);
  return entry;
}
export function memo(key, fn, ttl = 20000) {
  if (landing && key !== 'pushsubs') recipes.set(key, fn);
  if (pass?.hits.has(key)) return pass.hits.get(key);
  let hit = cache.get(key);
  if (!hit || (!hit.pending && Date.now() - hit.t >= ttl)) hit = null;
  const uid = pass && !wrote && !served.has(key) && key !== 'pushsubs' && (!hit || hit.pending) && storedUser()?.id;
  if (!uid) return (hit || load(key, fn)).p;
  const current = pass, fresh = (hit || load(key, fn)).p;
  fresh.catch(() => {}); // the router reports it
  const p = readSaved(uid, key).then((saved) => {
    if (!saved || wrote) return fresh;
    served.add(key); current.fresh.push(fresh);
    return saved.v;
  });
  current.hits.set(key, p);
  return p;
}
export function invalidate() {
  cache.clear(); pass?.hits.clear();
  wrote = true; epoch++;
  if (MOCK) return;
  store.clear('data');
  // read the landing screens again shortly after the last write, so the next opening has a copy
  clearTimeout(refill);
  refill = setTimeout(() => {
    if (writes || !storedUser() || navigator.onLine === false) return;
    recipes.forEach((fn, key) => memo(key, fn).catch((e) => console.warn('Could not save a fresh copy:', e)));
  }, 1500);
}
// Every write runs through this: nothing saved is shown from the moment it starts.
const write = (fn) => async (...args) => {
  writes++; invalidate();
  try { return await fn(...args); } finally { writes--; invalidate(); }
};
export async function wipeSaved() {
  clearTimeout(refill);
  cache.clear(); urlCache.clear(); faces.clear(); recipes.clear(); served.clear(); pass = null; epoch++;
  if (!MOCK) await store.wipe();
}

const ids = (list) => [...list].sort().join(',');

// ---------- Profiles, teams, clients ----------
// Admin only: every team with its number of coaches (nothing about clients).
export const getTeams = () => memo('teams', async () => {
  const teams = must(await need().from('teams').select('*').order('name'));
  const coaches = must(await need().from('profiles').select('id, team_id').in('role', ['coach', 'admin']));
  return teams.map((t) => ({ ...t, coaches: coaches.filter((c) => c.team_id === t.id).length }));
});
export const createTeam = write(async function(name) {
  const clean = String(name || '').trim();
  if (!clean) throw new Error('Give the team a name first.');
  const base = clean.toLowerCase().replace(/^team\s+/, '').replace(/[^a-z0-9]/g, '').slice(0, 10) || 'team';
  const row = { name: clean, join_code: base + String(Math.floor(1000 + Math.random() * 9000)) };
  const r = must(await need().from('teams').insert(row).select().single());
  return r;
});

// ---------- Faces (profile photos) ----------
const faces = new Map(); // avatar_path -> {url, exp}
const siteFace = (path) => path.startsWith('/images/coach-');
const live = (map, path) => { const hit = map.get(path); return hit && hit.exp > Date.now() ? hit.url : ''; };
export function faceUrl(path) {
  if (!path) return '';
  return siteFace(path) ? path : live(faces, path);
}
// signed links outlive the page, so a repeat opening shows photos from the browser's own cache
let linkTimer = 0;
function keepLinks() {
  const uid = storedUser()?.id, at = epoch;
  if (!uid) return;
  clearTimeout(linkTimer);
  linkTimer = setTimeout(() => {
    const ok = (map) => [...map].filter(([, x]) => x.exp > Date.now());
    if (at === epoch && storedUser()?.id === uid) store.put('urls', uid, { photos: ok(urlCache), faces: ok(faces) });
  }, 300);
}
export async function loadLinks() {
  const uid = storedUser()?.id;
  const hit = uid && await store.get('urls', uid);
  hit?.photos.forEach(([p, x]) => { if (!urlCache.has(p)) urlCache.set(p, x); });
  hit?.faces.forEach(([p, x]) => { if (!faces.has(p)) faces.set(p, x); });
}
// Failures are not fatal: the initials show instead.
export async function faceUrls(profiles) {
  const want = [...new Set((profiles || []).map((p) => p?.avatar_path).filter((p) => p && !siteFace(p) && !faceUrl(p)))];
  if (!want.length) return;
  try {
    const { data, error } = await need().storage.from('avatars').createSignedUrls(want, 3600);
    if (error) throw error;
    (data || []).forEach((d) => { if (d.signedUrl) faces.set(d.path, { url: d.signedUrl, exp: Date.now() + 50 * 60000 }); });
    keepLinks();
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
export const updateProfile = write(async function(uid, patch) { const r = must(await need().from('profiles').update(patch).eq('id', uid).select().maybeSingle()); return r; });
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
export const startMyTracking = write(async function(mode) {
  const id = must(await need().rpc('start_my_tracking', { p_mode: mode }));
  return getClient(id);
});
export const setShare = (clientId, on) => updateClient(clientId, { share_with_leader: !!on });
export const getClient = (id) => memo('client:' + id, async () => must(await need().from('clients').select('*').eq('id', id).maybeSingle()));
export const insertClient = write(async function(row) { const r = must(await need().from('clients').insert(row).select().single()); return r; });
export const updateClient = write(async function(id, patch) { const r = must(await need().from('clients').update(patch).eq('id', id).select().single()); return r; });
export const getHelpers = (clientIds) => memo('helpers:' + ids(clientIds), async () => {
  if (!clientIds.length) return [];
  return allRows(() => need().from('client_helpers').select('*').in('client_id', clientIds).order('client_id').order('coach_id'));
});
export const addHelper = write(async function(client_id, coach_id) { must(await need().from('client_helpers').insert({ client_id, coach_id })); });
export const removeHelper = write(async function(client_id, coach_id) { must(await need().from('client_helpers').delete().eq('client_id', client_id).eq('coach_id', coach_id)); });

// ---------- The paper book and leaders (book-first version) ----------
export async function readBook(clientId, path, startDate) {
  return ai({ action: 'book', client_id: clientId, path, start_date: startDate });
}
const missingTable = (e) => /coach_uplines|does not exist|schema cache/i.test(errMsg(e));
export const getUplines = () => memo('uplines', async () => {
  try { return must(await need().from('coach_uplines').select('coach_id, leader_id').order('coach_id')); }
  catch (e) { if (missingTable(e)) { console.warn('Leaders are not set up on the server yet:', errMsg(e)); return []; } throw e; }
});
export const setUpline = write(async function(coachId, leaderId) {
  try {
    if (!leaderId) must(await need().from('coach_uplines').delete().eq('coach_id', coachId));
    else must(await need().from('coach_uplines').upsert({ coach_id: coachId, leader_id: leaderId }, { onConflict: 'coach_id' }));
  } catch (e) {
    if (missingTable(e)) throw new Error('Leaders are not switched on in the database yet, so this was not saved.');
    throw e;
  }
});

// ---------- Reviews ----------
export const getReviews = (clientId) => memo('reviews:' + clientId, async () =>
  must(await need().from('reviews').select('*').eq('client_id', clientId).order('review_date', { ascending: true }).order('created_at', { ascending: true })));
export const getAllReviews = (list) => memo('allreviews:' + ids(list), async () => {
  if (!list.length) return [];
  return allRows(() => need().from('reviews').select('*').in('client_id', list).order('review_date', { ascending: true }).order('id'));
});
export const saveReview = write(async function(id, row) {
  const t = need().from('reviews');
  const r = id ? must(await t.update(row).eq('id', id).select().single()) : must(await t.insert(row).select().single());
  return r;
});
export async function getReviewsSelf() { const c = await getMyClient(); return c ? getReviews(c.id) : []; }
export const moveReview = (id, date) => saveReview(id, { review_date: date });
const NOT_ALLOWED = 'It may already be gone, or your account cannot change it.';
export const deleteReview = write(async function(id) {
  const photos = must(await need().from('photos').select('path').eq('review_id', id));
  const gone = must(await need().from('reviews').delete().eq('id', id).select('id'));
  if (!gone?.length) throw new Error('Nothing was deleted. ' + NOT_ALLOWED);
  return { warning: await removeFiles(photos.map((p) => p.path)) };
});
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
export const removeReviewPhotos = write(async function(reviewId, kind, keepPath = '') {
  const rows = must(await need().from('photos').select('id, path').eq('review_id', reviewId).eq('kind', kind)).filter((p) => p.path !== keepPath);
  if (!rows.length) return { warning: '' };
  const gone = must(await need().from('photos').delete().in('id', rows.map((p) => p.id)).select('id'));
  if (!gone?.length) throw new Error('Nothing was deleted. ' + NOT_ALLOWED);
  return { warning: await removeFiles(rows.map((p) => p.path)) };
});

// ---------- Posts, comments, reactions ----------
export const getPosts = (clientId, limit = 60) => memo(`posts:${clientId}:${limit}`, async () =>
  must(await need().from('posts').select('*').eq('client_id', clientId).order('created_at', { ascending: false }).limit(limit)));
export const getRecentPosts = (clientIds, sinceIso) => memo(`recentposts:${sinceIso.slice(0, 10)}:${ids(clientIds)}`, async () => {
  if (!clientIds.length) return [];
  return allRows(() => need().from('posts').select('*').in('client_id', clientIds).gte('created_at', sinceIso).order('created_at', { ascending: false }).order('id'));
});
export const getPost = (id) => memo('post:' + id, async () => must(await need().from('posts').select('*').eq('id', id).maybeSingle()), 5000);
export const insertPost = write(async function(row) { const r = must(await need().from('posts').insert(row).select().single()); return r; });
export const updatePost = write(async function(post, { blob, slot } = {}) {
  const patch = {};
  if (slot) patch.slot = slot;
  if (blob) Object.assign(patch, { photo_path: await uploadBlob(post.client_id, blob), plate: null });
  const rows = must(await need().from('posts').update(patch).eq('id', post.id).select());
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
});
export const deletePost = write(async function(post) {
  must(await need().from('photos').delete().eq('post_id', post.id));
  const gone = must(await need().from('posts').delete().eq('id', post.id).select('id'));
  if (!gone?.length) throw new Error('Nothing was deleted. ' + NOT_ALLOWED);
  return { warning: await removeFiles([post.photo_path]) };
});
export const getComments = (clientId) => memo('comments:' + clientId, async () =>
  must(await need().from('comments').select('*').eq('client_id', clientId).order('created_at', { ascending: true })), 5000);
export const getCommentsFor = (clientIds, sinceIso) => memo(`allcomments:${sinceIso.slice(0, 10)}:${ids(clientIds)}`, async () => {
  if (!clientIds.length) return [];
  return allRows(() => need().from('comments').select('*').in('client_id', clientIds).gte('created_at', sinceIso).order('id'));
});
export const addComment = write(async function(row) { const r = must(await need().from('comments').insert(row).select().single()); return r; });
export const removeComment = write(async function(id) { must(await need().from('comments').delete().eq('id', id)); });
export const getReactions = (clientId) => memo('reactions:' + clientId, async () =>
  must(await need().from('reactions').select('*').eq('client_id', clientId)), 5000);
export const getReactionsFor = (clientIds, sinceIso) => memo(`allreactions:${sinceIso.slice(0, 10)}:${ids(clientIds)}`, async () => {
  if (!clientIds.length) return [];
  return allRows(() => need().from('reactions').select('*').in('client_id', clientIds).gte('created_at', sinceIso).order('id'));
});
export const addReaction = write(async function(row) { const r = must(await need().from('reactions').insert(row).select().single()); return r; });
export const removeReaction = write(async function(id) { must(await need().from('reactions').delete().eq('id', id)); });

// ---------- Checklist ----------
export const getChecklist = (clientId, day) => memo(`check:${clientId}:${day}`, async () =>
  must(await need().from('checklist').select('*').eq('client_id', clientId).eq('day', day)), 3000);
export const setCheck = write(async function(client_id, day, item, done) {
  const t = need().from('checklist');
  if (done) must(await t.upsert({ client_id, day, item, done: true }, { onConflict: 'client_id,day,item' }));
  else must(await t.delete().eq('client_id', client_id).eq('day', day).eq('item', item));
});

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
export const mergePlan = write(async function(id, patch, extra = {}) {
  const fresh = must(await need().from('clients').select('plan').eq('id', id).single());
  const r = must(await need().from('clients').update({ ...extra, plan: { ...(fresh.plan || {}), ...patch } }).eq('id', id).select().single());
  return r;
});
export const insertPhoto = write(async function(row) { if (Array.isArray(row) && !row.length) return; must(await need().from('photos').insert(row)); });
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
export const photoUrl = (path) => (path ? live(urlCache, path) : '');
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
    keepLinks();
  }
  return out;
}
export { addDays, today };
