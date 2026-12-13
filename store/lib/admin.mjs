import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {StoreError} from './store.mjs';

export function adminAuthorized(header, user = process.env.ADMIN_USER, digest = process.env.ADMIN_PASSWORD_SHA256) {
  if (!user || !/^[a-f\d]{64}$/i.test(digest || '') || !header?.startsWith('Basic ')) return false;
  const decoded = Buffer.from(header.slice(6), 'base64').toString('utf8');
  const split = decoded.indexOf(':'); if (split < 0) return false;
  const presentedUser = crypto.createHash('sha256').update(decoded.slice(0,split)).digest();
  const expectedUser = crypto.createHash('sha256').update(user).digest();
  const presentedPassword = crypto.createHash('sha256').update(decoded.slice(split+1)).digest();
  return crypto.timingSafeEqual(presentedUser,expectedUser) && crypto.timingSafeEqual(presentedPassword,Buffer.from(digest,'hex'));
}
export const ORDER_STATUSES = ['request_saved','in_review','ready','completed','cancelled'];
export const CONTACT_STATUSES = ['open','done'];
// A status change keeps who changed it and when, so the order drawer can show the whole story.
export function setStatus(entry, status, allowed, user='admin') {
  if (!allowed.includes(status)) throw new StoreError('הסטטוס אינו תקין');
  const from = entry.status || allowed[0];
  if (from === status) return false;
  const at = new Date().toISOString();
  entry.history = [...(entry.history||[]), {at, from, to: status, user}].slice(-100);
  entry.status = status; entry.updatedAt = at;
  return true;
}
// Internal notes for the shop (never shown to the customer).
export function addNote(entry, raw, user='admin') {
  if (typeof raw !== 'string' || !raw.trim() || raw.trim().length > 1000) throw new StoreError('כתבו הערה עד 1000 תווים');
  if ((entry.notes||[]).length >= 200) throw new StoreError('יש יותר מדי הערות בבקשה הזאת');
  const note = {id: crypto.randomBytes(6).toString('hex'), at: new Date().toISOString(), user, text: raw.trim()};
  entry.notes = [...(entry.notes||[]), note]; entry.updatedAt = note.at;
  return note;
}
export function removeNote(entry, noteId) {
  const before = (entry.notes||[]).length;
  entry.notes = (entry.notes||[]).filter(n => n.id !== noteId);
  if (entry.notes.length === before) throw new StoreError('ההערה לא נמצאה', 404);
}
export function legacyRequests(folder) {
  const file = path.join(folder,'quotes.jsonl'); if (!fs.existsSync(file)) return [];
  const requests = [];
  for (const line of fs.readFileSync(file,'utf8').split('\n')) {
    try {const lead=JSON.parse(line);if(lead && typeof lead.id==='string')requests.push({...lead,files:Array.isArray(lead.files)?lead.files:[]});}catch{/* Old partial rows do not take down the inbox. */}
  }
  return requests.reverse();
}
