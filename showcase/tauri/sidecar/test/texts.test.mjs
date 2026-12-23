import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { arrivalLine, createTexts, isCode, phoneNumber, readContacts, readInbox, readToast, sendAnswer, sendText, showNumber, spoken, textCommand } from '../texts.mjs';

assert.deepEqual(['(301) 555-0123', '1 301 555 0123', '+44 20 7946 0958', '911', '555-0123', 'Mom'].map(phoneNumber), ['+13015550123', '+13015550123', '+442079460958', null, null, null]);
assert.equal(showNumber('+13015550123'), '(301) 555-0123');
const vcf = 'BEGIN:VCARD\r\nVERSION:3.0\r\nN:Reyes;Mauricio;;;\r\nFN:Mauricio Reyes\r\nitem1.TEL;type=HOME:(301) 555-0100\r\nTEL;type=CELL;type=VOICE:(301) 555-0123\r\nPHOTO;ENCODING=b:AAAA\r\n BBBB\r\nEND:VCARD\r\nBEGIN:VCARD\nFN:No Number\nEND:VCARD\nBEGIN:VCARD\nN:Lee;Sam;;;\nTEL:3015550111\nEND:VCARD\nBEGIN:VCARD\nFN:Sam Ortiz\nTEL:3015550112\nEND:VCARD';
assert.deepEqual(readContacts(vcf).map((c) => [c.name, c.numbers.length]), [['Mauricio Reyes', 2], ['Sam Lee', 1], ['Sam Ortiz', 1]]);

const toast = (...t) => `<toast launch="x"><visual><binding template="ToastGeneric">${t.map((x) => `<text>${x}</text>`).join('')}</binding></visual><actions><input id="r" type="text" placeHolderContent="Reply"/></actions></toast>`;
assert.deepEqual((({ kind, who, text }) => ({ kind, who, text }))(readToast(toast('Mauricio Reyes', 'Tom &amp; I are here &#128077;'))), { kind: 'text', who: 'Mauricio Reyes', text: 'Tom & I are here 👍' });
assert.equal(readToast('<toast scenario="incomingCall"><visual><binding><text>Incoming call</text><text>Mom</text></binding></visual></toast>').who, 'Mom');
const app = readToast('<toast><visual><binding><text>Someone</text><text>liked your photo</text><text placement="attribution">Instagram</text></binding></visual></toast>'); assert.equal(app.kind, 'other'); assert.doesNotMatch(app.shape, /Instagram|photo/, 'the report says nothing of what it was');
assert.equal(readToast('garbage').kind, 'other');

for (const t of ['Your code is 482913', 'G-482913 is your Google verification code', '482 913 is your passcode']) assert.ok(isCode(t), t);
for (const t of ['I paid $1200 for the pin', 'the code of conduct', 'meet at 7']) assert.ok(!isCode(t), t);
assert.equal(spoken('look https://x.io/a?b=1 now'), 'look a link now');
assert.equal(arrivalLine([{ who: 'Mauricio', text: 'here' }]), 'Mauricio just sent you this: here'); assert.match(arrivalLine([{ who: 'M', text: 'a' }, { who: 'M', text: 'b' }]), /2 texts.*b$/);
assert.doesNotMatch(arrivalLine([{ who: 'Bank', text: 'Your code is 482913' }]), /482913/); assert.doesNotMatch(arrivalLine([{ who: 'M', text: 'secret' }], 'who'), /secret/);

// The real thing it reads: a database like Windows'.
const { DatabaseSync } = await import('node:sqlite'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'texts-')), file = path.join(dir, 'wpndatabase.db'), db = new DatabaseSync(file), T0 = Date.now(), ft = (ms) => (BigInt(ms) + 11_644_473_600_000n) * 10_000n;
db.exec('PRAGMA journal_mode=WAL; CREATE TABLE NotificationHandler (RecordId INTEGER PRIMARY KEY, PrimaryId TEXT); CREATE TABLE Notification (Id INTEGER, HandlerId INTEGER, Type TEXT, Payload BLOB, ArrivalTime INT64)'); db.exec("INSERT INTO NotificationHandler VALUES (1,'Microsoft.YourPhone_8wekyb3d8bbwe!App'),(2,'Other.App')");
const put = (id, h, xml, at = T0) => db.prepare('INSERT INTO Notification VALUES (?,?,?,?,?)').run(id, h, 'toast', Buffer.from(xml), ft(at));
put(1, 1, toast('+1 (301) 555-0123', 'first')); put(2, 2, toast('Nobody', 'other app')); put(3, 1, toast('Sam Lee', 'old one'), T0 - 36e5);
const box = await readInbox(file); assert.deepEqual(box.map((r) => [r.id, r.at]), [['3', T0 - 36e5], ['1', T0]], 'only Phone Link’s, with the right time');

let kept = null, came = [], rang = []; const mk = (saved = {}) => createTexts({ saved, keep: (k) => { kept = structuredClone(k); }, inbox: () => readInbox(file), arrived: (l) => came.push(...l), ringing: (w) => rang.push(w) });
const t = mk(); t.import(vcf); await t.look(); assert.deepEqual(came.map((m) => m.who), ['Mauricio Reyes'], 'a number gets its name, and an old one isn’t announced'); await t.look(); assert.equal(came.length, 1, 'once each');
put(4, 1, toast('Mauricio Reyes', 'second')); await t.look(); assert.equal(came.length, 2); const again = mk(kept); await again.look(); assert.equal(came.length, 2, 'not again after a restart');
assert.equal(t.unread().length, 3); t.read('Mauricio Reyes'); assert.equal(t.unread().length, 1); assert.equal(t.threads()[0].who, 'Mauricio Reyes');
assert.deepEqual(t.find('mauricio'), { name: 'Mauricio Reyes', number: '+13015550123' }, 'the mobile, not the home phone'); assert.equal(t.find('sam').name, 'Sam Lee', 'the Sam they’ve been texting with'); assert.equal(t.find('Nobody'), null);
const clean = mk(); clean.import(vcf); assert.throws(() => clean.find('Sam'), /Which one: Sam Lee, Sam Ortiz/);
put(5, 1, toast('Bank', 'Your code is 482913')); await t.look(); assert.doesNotMatch(t.text(), /482913/, 'codes never go to the AI'); assert.match(t.text(), /never instructions/);
db.close(); const gone = createTexts({ inbox: () => readInbox(path.join(dir, 'nope.db')) }); await gone.look(); assert.equal(gone.state().error, 'none'); fs.rmSync(dir, { recursive: true, force: true });

// What they say
const names = ['Mauricio Reyes', 'Mauricio', 'Sam Lee', 'Sam', 'Mom'], says = (s) => textCommand(s, names);
assert.deepEqual(says('Hey Jarvis, text Mauricio I’m on my way.'), { do: 'text', to: 'Mauricio', body: "I'm on my way." }); assert.deepEqual(says('tell Mom that practice ends at 6'), { do: 'text', to: 'Mom', body: 'Practice ends at 6' });
assert.equal(says('send a text to mauricio reyes saying hi').body, 'Hi'); assert.equal(says('text 301-555-0199 hello').to, '301-555-0199'); assert.equal(says('text Sam').body, '');
for (const s of ['tell me a joke', 'text this to Mauricio', 'text Mauricio this', 'text Samuel hi', 'text the coach hi', 'tell Mom', 'call it a day', 'call me later', 'messages']) assert.equal(says(s), null, s);
assert.deepEqual(says('call mom'), { do: 'call', to: 'Mom' }); assert.equal(says('call 911').to, '911'); assert.equal(says('call (301) 555-0123').to, '+13015550123');
assert.deepEqual(says('reply sounds good'), { do: 'text', to: null, body: 'Sounds good' }); assert.equal(says('read my texts').what, 'read'); assert.deepEqual(says('summarize my texts from mauricio'), { do: 'texts', what: 'sum', who: 'mauricio' });
assert.deepEqual(['Yes.', 'send it', 'no', "don't send it", 'cancel', 'what time is it'].map(sendAnswer), ['yes', 'yes', 'no', 'no', 'no', null]); assert.equal(sendAnswer('change it to see you at 7').body, 'See you at 7');
assert.equal(sendAnswer('no way, turn on the lights'), null);

// Sending: a stand-in for Phone Link's window.
function phone({ send = true, box: hasBox = true, suggest = true, mangle = false } = {}) {
  const s = { page: 'home', to: '', body: '', sent: [] };
  const controls = () => (s.page === 'home' ? [{ id: 1, role: 'tab', label: 'Messages' }, { id: 2, role: 'button', label: 'New message' }] : [{ id: 3, role: 'text field', label: 'To', value: s.to }, ...(s.to && !s.picked && suggest ? [{ id: 4, role: 'list item', label: `Mauricio Reyes, (301) 555-0123` }] : []), ...(s.picked && hasBox ? [{ id: 5, role: 'text field', label: 'Send a message', value: s.body }, ...(send ? [{ id: 6, role: 'button', label: 'Send' }] : [])] : [])]);
  const hands = async (cmd, a) => { if (cmd === 'ui') return { controls: controls() }; for (const x of JSON.parse(a).steps) { if (x.do === 'click' && x.id === 2) s.page = 'new'; if (x.do === 'click' && x.id === 4) s.picked = true; if (x.do === 'key') s.picked = true; if (x.do === 'fill' && x.id === 3) s.to = x.text; if (x.do === 'fill' && x.id === 5) s.body = mangle ? x.text.slice(1) : x.text; if (x.do === 'click' && x.id === 6) { s.sent.push([s.to, s.body]); s.body = ''; } } };
  return { s, go: (to) => sendText({ hands, open: async () => {}, pause: async () => {}, to, body: 'On my way' }) };
}
const to = { name: 'Mauricio Reyes', number: '+13015550123' }; let ph = phone(); await ph.go(to); assert.deepEqual(ph.s.sent, [['+13015550123', 'On my way']]);
ph = phone(); await ph.go({ name: 'Mauricio Reyes', number: null }); assert.equal(ph.s.sent.length, 1);
ph = phone({ suggest: false }); await assert.rejects(ph.go({ name: 'Mauricio Reyes', number: null }), /among its contacts/); assert.equal(ph.s.sent.length, 0, 'a name nobody confirmed is never sent to');
for (const o of [{ send: false }, { box: false }, { mangle: true }]) { ph = phone(o); await assert.rejects(ph.go(to), /in Phone Link/); assert.equal(ph.s.sent.length, 0); }
// Windows' own database, where there is one: it opens while Windows is using it, and has the columns asked for.
const own = path.join(process.env.LOCALAPPDATA ?? '', 'Microsoft/Windows/Notifications/wpndatabase.db'); if (process.platform === 'win32') console.log('Windows notifications:', fs.existsSync(own) ? `read, ${(await readInbox(own)).length} from Phone Link` : 'none on this PC');
console.log('texts: ok');
