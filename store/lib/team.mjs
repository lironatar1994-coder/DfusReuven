import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {StoreError} from './store.mjs';

/* The shop's staff (the owner is the ADMIN_USER login and is not listed here). Each person has a name, a user name,
   the areas they may work in, and a password they chose themselves through an invite link the owner sends them (the
   owner never sees or types it). Passwords are kept as scrypt hashes; an invite is kept as its SHA-256, works once
   and runs out after 7 days. DATA_DIR/admin-users.json (in no backup email). */

export const CAPS = {
  orders: 'הזמנות ופניות',
  customers: 'לקוחות',
  designs: 'עיצובים',
  suppliers: 'ספקים ועלויות',
  catalog: 'מוצרים ומחירים',
  site: 'האתר וקופונים',
  reports: 'דוחות והכנסות',
};
export const ROLES = {
  manager: {name: 'ניהול מלא', caps: Object.keys(CAPS)},
  counter: {name: 'דלפק והזמנות', caps: ['orders', 'customers', 'designs']},
  designer: {name: 'עיצוב', caps: ['designs', 'orders']},
  custom: {name: 'מותאם אישית', caps: []},
};
const INVITE_DAYS = 7;
const sha = v => crypto.createHash('sha256').update(v).digest('hex');
const hashPassword = (password, salt = crypto.randomBytes(16).toString('hex')) => `scrypt$${salt}$${crypto.scryptSync(password, salt, 32).toString('hex')}`;
const passwordOk = (password, stored) => {
  const [kind, salt, hash] = String(stored || '').split('$');
  if (kind !== 'scrypt' || !salt || !hash) return false;
  const given = crypto.scryptSync(password, salt, 32), want = Buffer.from(hash, 'hex');
  return given.length === want.length && crypto.timingSafeEqual(given, want);
};
// what the admin pages and logs see of a person: never the password or the invite
const publicUser = ({password, invite, ...u}) => ({...u, invited: !!invite && invite.expires > Date.now(), hasPassword: !!password});

export function createTeam(folder, {owner = () => process.env.ADMIN_USER || '', now = () => new Date()} = {}) {
  const filename = path.join(folder, 'admin-users.json');
  let book = fs.existsSync(filename) ? JSON.parse(fs.readFileSync(filename, 'utf8')) : {users: []};
  const write = () => { const tmp = `${filename}.tmp`; fs.writeFileSync(tmp, JSON.stringify(book, null, 1), {mode: 0o600}); fs.renameSync(tmp, filename); };
  const find = id => { const u = book.users.find(x => x.id === id); if (!u) throw new StoreError('המשתמש לא נמצא', 404); return u; };
  const cleanCaps = caps => { if (!Array.isArray(caps)) throw new StoreError('בחרו לפחות אזור אחד'); const c = [...new Set(caps.filter(x => Object.hasOwn(CAPS, x)))]; if (!c.length) throw new StoreError('בחרו לפחות אזור אחד'); return c; };
  const cleanName = name => { const n = String(name || '').trim(); if (n.length < 2 || n.length > 40) throw new StoreError('שם של 2 עד 40 תווים'); return n; };
  function newInvite(u) {
    const token = crypto.randomBytes(24).toString('hex');
    u.invite = {hash: sha(token), expires: now().getTime() + INVITE_DAYS * 864e5};
    return token;
  }
  return {
    CAPS, ROLES,
    list: () => book.users.map(publicUser),
    // the person a session belongs to (active only), with what they may do
    byUsername(username) {
      if (username && username === owner()) return {username, name: book.ownerName || username, owner: true, role: 'owner', caps: Object.keys(CAPS)};
      const u = book.users.find(x => x.username === username && x.active);
      return u ? {id: u.id, username: u.username, name: u.name, owner: false, role: u.role, caps: u.caps} : null;
    },
    // the owner's name as the team and the activity log show it (the login name stays the same)
    ownerName: () => book.ownerName || owner(),
    setOwnerName(name) { book.ownerName = cleanName(name); write(); return book.ownerName; },
    // who an order can be given to: the owner and everyone active who works on orders
    people() {
      return [{username: owner(), name: book.ownerName || owner()}, ...book.users.filter(u => u.active && u.caps.includes('orders')).map(u => ({username: u.username, name: u.name}))].filter(p => p.username);
    },
    add({name, username, role = 'custom', caps}, by = 'owner') {
      const user = String(username || '').trim().toLowerCase();
      if (!/^[a-z0-9._-]{3,30}$/.test(user)) throw new StoreError('שם משתמש באנגלית, 3 עד 30 תווים (אותיות, ספרות, נקודה או מקף)');
      if (user === owner() || book.users.some(x => x.username === user)) throw new StoreError('שם המשתמש תפוס');
      if (!Object.hasOwn(ROLES, role)) throw new StoreError('התפקיד אינו מוכר');
      const u = {id: `u${crypto.randomBytes(5).toString('hex')}`, name: cleanName(name), username: user, role, caps: cleanCaps(role === 'custom' ? caps : caps?.length ? caps : ROLES[role].caps), active: true, createdAt: now().toISOString(), createdBy: by};
      const token = newInvite(u);
      book.users.push(u); write();
      return {user: publicUser(u), token};
    },
    update(id, {name, role, caps, active}) {
      const u = find(id);
      if (name !== undefined) u.name = cleanName(name);
      if (role !== undefined) { if (!Object.hasOwn(ROLES, role)) throw new StoreError('התפקיד אינו מוכר'); u.role = role; }
      if (caps !== undefined) u.caps = cleanCaps(caps);
      if (active !== undefined) u.active = active === true;
      u.updatedAt = now().toISOString(); write();
      return publicUser(u);
    },
    // a new link to choose a password (a new person, or a forgotten password); the old password stays until it is used
    invite(id) { const u = find(id); const token = newInvite(u); write(); return {user: publicUser(u), token}; },
    inviteInfo(token) {
      const u = typeof token === 'string' && /^[0-9a-f]{48}$/.test(token) ? book.users.find(x => x.invite?.hash === sha(token) && x.invite.expires > now().getTime() && x.active) : null;
      if (!u) throw new StoreError('הקישור לא בתוקף. בקשו קישור חדש', 404);
      return u;
    },
    acceptInvite(token, password) {
      const u = this.inviteInfo(token);
      if (typeof password !== 'string' || password.length < 10 || password.length > 200) throw new StoreError('סיסמה של 10 תווים לפחות');
      if (password.toLowerCase().includes(u.username)) throw new StoreError('הסיסמה לא יכולה לכלול את שם המשתמש');
      u.password = hashPassword(password); delete u.invite; u.passwordAt = now().toISOString(); write();
      return {username: u.username, name: u.name};
    },
    verify(username, password) {
      const u = book.users.find(x => x.username === String(username || '').trim().toLowerCase() && x.active && x.password);
      if (!u || typeof password !== 'string' || !passwordOk(password, u.password)) return null;
      u.lastLoginAt = now().toISOString(); write();
      return {username: u.username, name: u.name};
    },
  };
}
