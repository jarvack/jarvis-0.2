// Named lists (groceries, packing, ideas) apart from reminders: the dashboard's Lists tab and "add milk to groceries".
// Kept in ~/Roamies/Data/lists.json.
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { DIR, readJson, writeJson } from './store.mjs';

const FILE = path.join(DIR, 'lists.json'), MAX_LISTS = 40, MAX_ITEMS = 300;
let data = null;
const load = () => (data ??= { lists: (readJson(FILE, { backup: true })?.lists ?? []).filter((l) => l?.id && l.name && Array.isArray(l.items)) });
const save = () => writeJson(FILE, data, { backup: true });
const id = (p) => p + randomBytes(4).toString('hex');
const tidy = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const key = (t) => tidy(t, 200).toLowerCase().replace(/^(?:my|the)\s+/, '').replace(/\s+list$/, '');

export const allLists = () => structuredClone(load().lists);
export const findList = (name) => load().lists.find((l) => l.id === name || key(l.name) === key(name)) ?? null;

export async function createList(name) {
  const n = tidy(name, 60).replace(/\s+list$/i, '');
  if (!n) throw new Error('A list needs a name.');
  const had = findList(n);
  if (had) return had;
  if (load().lists.length >= MAX_LISTS) throw new Error(`There are already ${MAX_LISTS} lists.`);
  const l = { id: id('l'), name: n[0].toUpperCase() + n.slice(1), items: [] };
  load().lists.push(l); await save();
  return l;
}
export async function addItems(name, items) {
  const l = await createList(name);
  const added = (Array.isArray(items) ? items : [items]).map((t) => tidy(t, 200)).filter(Boolean);
  if (l.items.length + added.length > MAX_ITEMS) throw new Error(`${l.name} is full (${MAX_ITEMS} items).`);
  for (const text of added) l.items.push({ id: id('i'), text, done: false });
  await save();
  return { list: l, added };
}
const pick = (l, item) => l.items.find((i) => i.id === item) ?? l.items.find((i) => key(i.text) === key(item)) ?? l.items.find((i) => key(i.text).includes(key(item)) && key(item).length > 2);
export async function changeItem(name, item, change) {
  const l = findList(name);
  if (!l) throw new Error(`There's no list called "${name}".`);
  const i = pick(l, item);
  if (!i) throw new Error(`"${item}" isn't on ${l.name}.`);
  if (change === 'remove') l.items = l.items.filter((x) => x !== i);
  else i.done = change === 'toggle' ? !i.done : change === 'check';
  await save();
  return { list: l, item: i };
}
export async function deleteList(name) { const l = findList(name); if (l) { data.lists = load().lists.filter((x) => x !== l); await save(); } return l; }
export async function clearDone(name) { const l = findList(name); if (l) { l.items = l.items.filter((i) => !i.done); await save(); } return l; }
export const listText = (l) => `${l.name}: ${l.items.length ? l.items.map((i) => `${i.done ? '[done] ' : ''}${i.text}`).join('; ') : 'empty'}`;
export const reloadLists = () => { data = null; };
