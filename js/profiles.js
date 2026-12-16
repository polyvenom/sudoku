// Player profiles. Each profile's data lives under its own localStorage prefix: sdk.<id>.<name>
const PROFILES_KEY = 'sdk.profiles';
const ACTIVE_KEY = 'sdk.active';
const DATA_NAMES = ['settings', 'game', 'daily', 'stats', 'kitchen'];
export const AVATARS = ['🌸', '🦊', '🐱', '🐼', '🦉', '🐢', '🌻', '🍓', '⭐', '🐝', '🐬', '🍀'];

const read = (k, fb) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : fb; } catch { return fb; } };
const write = (k, v) => localStorage.setItem(k, JSON.stringify(v));
const newId = () => `p${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`;

export let profiles = read(PROFILES_KEY, []);
let activeId = localStorage.getItem(ACTIVE_KEY);

// One-time migration of pre-profile data into a first profile.
if (!profiles.length && DATA_NAMES.some((n) => localStorage.getItem(`sdk.${n}`) !== null)) {
  const id = newId();
  profiles = [{ id, name: 'Player 1', avatar: AVATARS[0] }];
  for (const n of DATA_NAMES) {
    const v = localStorage.getItem(`sdk.${n}`);
    if (v !== null) { localStorage.setItem(`sdk.${id}.${n}`, v); localStorage.removeItem(`sdk.${n}`); }
  }
  write(PROFILES_KEY, profiles);
  localStorage.setItem(ACTIVE_KEY, id);
  activeId = id;
}
if (profiles.length && !profiles.some((p) => p.id === activeId)) {
  activeId = profiles[0].id;
  localStorage.setItem(ACTIVE_KEY, activeId);
}

export const active = () => profiles.find((p) => p.id === activeId) || null;
export const keyFor = (name) => `sdk.${activeId || 'guest'}.${name}`;
export const DATA_KEYS = DATA_NAMES;

export function createProfile(name, avatar) {
  const p = { id: newId(), name: name.trim().slice(0, 16) || 'Player', avatar };
  profiles.push(p);
  write(PROFILES_KEY, profiles);
  return p;
}
export function switchTo(id) {
  localStorage.setItem(ACTIVE_KEY, id);
  location.reload();
}
export function renameProfile(id, name, avatar) {
  const p = profiles.find((x) => x.id === id);
  if (!p) return;
  if (name) p.name = name.trim().slice(0, 16);
  if (avatar) p.avatar = avatar;
  write(PROFILES_KEY, profiles);
}
export function deleteProfile(id) {
  profiles = profiles.filter((p) => p.id !== id);
  write(PROFILES_KEY, profiles);
  for (const n of DATA_NAMES) localStorage.removeItem(`sdk.${id}.${n}`);
  if (id === activeId) {
    if (profiles.length) localStorage.setItem(ACTIVE_KEY, profiles[0].id);
    else localStorage.removeItem(ACTIVE_KEY);
    location.reload();
  }
}
