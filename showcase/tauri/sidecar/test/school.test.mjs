// Grades, homework, music, modes and the world view: the sums, what's understood, and what's refused.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { changeText, changes, findCat, letterOf, needed, nextUp, standing, whatIf, worthRedoing } from '../grades.mjs';
import { SignInError, readStudentVue, readXml, schoolHost } from '../studentvue.mjs';
import { canvasHost, readCanvas } from '../canvas.mjs';
import { createSchool, needText } from '../school.mjs';
import { cleanLink, findSaved, musicCommand, playButton, saveMusic, spotifyLink } from '../music.mjs';
import { modeCommand } from '../modes.mjs';
import { TAR, createWorld, worldCommand, worldHash } from '../world.mjs';
import { quickCommand } from '../quick.mjs';
import { cleanStep, stepText } from '../routines.mjs';
import { BLOCK, SAFE, checkOpen } from '../safety.mjs';
import { flushWrites } from '../store.mjs';

// ---------- sums ----------
const gov = { id: 'gov', name: 'AP US Government', cats: [{ name: 'All Tasks', weight: 90 }, { name: 'Practice', weight: 10 }], items: [
  { id: '1', name: 'Test 1', cat: 'All Tasks', got: 80, of: 100 }, { id: '2', name: 'Notes', cat: 'Practice', got: 10, of: 10 }, { id: '3', name: 'Not graded', cat: 'All Tasks', got: null, of: 50 }, { id: '4', name: 'Excused', cat: 'All Tasks', got: 0, of: 50, counts: false }] };
assert.equal(standing(gov).pct, 82);
assert.equal(standing({ ...gov, items: gov.items.slice(0, 1) }).pct, 80, 'an empty category shares out its weight');
assert.equal(standing({ items: [{ got: 5, of: 10 }, { got: 30, of: 30 }] }).pct, 87.5, 'no weights: every point is the same');
assert.equal(standing({ items: [] }).pct, null);
assert.deepEqual([letterOf(89.5), letterOf(89.5, { round: true }), letterOf(90), letterOf(12), letterOf(null)], ['B', 'A', 'A', 'E', null]);
{ // 50 points of All Tasks: (80 + x) / 150 × 90 + 10
  const r = needed(gov, { of: 50, cat: 'All Tasks', target: 85 });
  assert.equal(r.state, 'possible'); assert.equal(r.need, 45);
  assert.equal(whatIf(gov, [{ got: 45, of: 50, cat: 'All Tasks' }]).then, 85, 'the answer, tried out');
  assert.ok(whatIf(gov, [{ got: 44.8, of: 50, cat: 'All Tasks' }]).then < 85, 'and a little less is too little');
  assert.equal(needed(gov, { of: 50, cat: 'All Tasks', target: 90 }).state, 'out');
  assert.equal(needed(gov, { of: 10, cat: 'Practice', target: 70 }).state, 'safe');
  assert.match(needText({ course: 'Gov', ...r }), /^45 points \(90%\) gets Gov to 85/);
  assert.throws(() => needed(gov, { of: 0, cat: 'All Tasks', target: 90 }), /How many points/);
  assert.equal(needed({ ...gov, items: [] }, { of: 20, cat: 'All Tasks', target: 90 }).need, 18, 'the first thing graded');
}
assert.deepEqual(['all task', 'an all-tasks', 'practice', 'homework', ''].map((t) => findCat(gov, t)?.name ?? null), ['All Tasks', 'All Tasks', 'Practice', null, null]);
{ const [w] = worthRedoing(gov); assert.equal(w.name, 'Test 1'); assert.equal(w.gain, 9); }
assert.equal(worthRedoing({ ...gov, items: [...gov.items, { id: '5', name: 'Small', cat: 'Practice', got: 2, of: 10, redo: true }] })[0].name, 'Small', 'what is open to a redo comes first');
assert.deepEqual(nextUp(82), { letter: 'A', at: 90, gap: 8 }); assert.equal(nextUp(95), null);

// ---------- StudentVUE ----------
assert.equal(schoolHost('http://md-x-psv.edupoint.com/PXP2_Login.aspx?x=1'), 'https://md-x-psv.edupoint.com');
for (const bad of ['', 'nonsense', 'https://a:b@x.com', 'ftp://x.com']) assert.throws(() => schoolHost(bad), undefined, bad);
const book = `<Gradebook Type="Traditional"><ReportingPeriods><ReportPeriod Index="0" GradePeriod="MP1" StartDate="8/26/2026" EndDate="10/30/2026"/><ReportPeriod Index="1" GradePeriod="MP2" StartDate="11/2/2026" EndDate="1/22/2027"/></ReportingPeriods><ReportingPeriod GradePeriod="MP2" StartDate="11/2/2026" EndDate="1/22/2027"/><Courses>
<Course Period="1" Title="AP US Gov &amp; Politics (SOC2100A)" Staff="R. Alvarez"><Marks><Mark MarkName="MP2" CalculatedScoreString="B" CalculatedScoreRaw="82"><GradeCalculationSummary><AssignmentGradeCalc Type="All Tasks" Weight="90%" Points="80.00" PointsPossible="100.00"/><AssignmentGradeCalc Type="Practice" Weight="10%" Points="10" PointsPossible="10"/><AssignmentGradeCalc Type="TOTAL" Weight="100%"/></GradeCalculationSummary><Assignments>
<Assignment GradebookID="1" Measure="Test 1" Type="All Tasks" Date="12/1/2026" DueDate="12/1/2026" Score="80 out of 100" Points="80.00 / 100.0000" Notes="(R)"/><Assignment GradebookID="2" Measure="Notes" Type="Practice" Date="12/2/2026" DueDate="12/3/2026" Score="10" Points="10.00 / 10.0000" Notes=""/>
<Assignment GradebookID="3" Measure="Essay" Type="All Tasks" Date="12/9/2026" DueDate="12/20/2026" Score="Not Graded" Points="50.0000 Points Possible" Notes=""/><Assignment GradebookID="4" Measure="Debate &lt;b&gt;" Type="All Tasks" Date="12/9/2026" DueDate="12/20/2026" Score="Not Due" Points="20.0000 Points Possible" Notes="(Not For Grading)"/><Assignment GradebookID="5" Measure="Prep" Type="Practice" Date="12/9/2026" DueDate="12/10/2026" Score="0" Points="0.00 / 10.0000" Notes="Missing"/>
</Assignments></Mark></Marks></Course></Courses></Gradebook>`;
const enc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const envelope = (x) => `<soap:Envelope><soap:Body><ProcessWebServiceRequestResponse><ProcessWebServiceRequestResult>${enc(x)}</ProcessWebServiceRequestResult></ProcessWebServiceRequestResponse></soap:Body></soap:Envelope>`;
const reply = (body, status = 200) => ({ status, ok: status < 400, text: async () => body, json: async () => JSON.parse(body), headers: new Map() });
const calls = [];
const oldSite = async (url, o) => { calls.push([url, o]); return url.includes('/api/v1/') ? reply('<html>Not found</html>', 404) : reply(envelope(book)); };
const sign = { host: 'https://sv.example.com', user: 'jack<1', pass: 'p"w&' };
{
  const g = await readStudentVue(sign, oldSite), [c] = g.courses;
  assert.equal(g.period, 'MP2'); assert.deepEqual(g.periods.map((p) => p.name), ['MP1', 'MP2']);
  assert.deepEqual([c.name, c.period, c.teacher, c.letter, c.pct], ['AP US Gov & Politics', '1', 'R. Alvarez', 'B', 82]);
  assert.deepEqual(c.cats, [{ name: 'All Tasks', weight: 90 }, { name: 'Practice', weight: 10 }]);
  assert.deepEqual(c.items.map((i) => [i.got, i.of, i.counts, i.missing, i.redo]), [[80, 100, true, false, true], [10, 10, true, false, false], [null, 50, true, false, false], [null, 20, false, false, false], [0, 10, true, true, false]]);
  assert.equal(c.items[0].due, '2026-12-01');
  assert.ok(calls.every(([u, o]) => u.startsWith('https://sv.example.com/') && o.redirect === 'error'), 'the password never follows a redirect');
  assert.ok(calls.at(-1)[1].body.includes('<userID>jack&#60;1</userID><password>p&#34;w&#38;</password>'), 'and is escaped');
}
{ // The newer service: the same book, as JSON
  const j = { type: 'Traditional', reportingPeriods: [{ index: '1', gradePeriod: 'MP2', startDate: '11/02/2026', endDate: '01/22/2027' }], reportingPeriod: { gradePeriod: 'MP2' }, courses: [{ period: '1', title: 'AP US Gov (SOC2100A)', staff: 'R. Alvarez', marks: [{ markName: 'MP2', calculatedScoreString: 'B', calculatedScoreRaw: '82', gradeCalculationSummary: { assignmentGradeCalcs: [{ type: 'All Tasks', weight: '90%' }, { type: 'TOTAL', weight: '100%' }] }, assignments: [{ gradebookID: '1', measure: 'Test 1', type: 'All Tasks', dueDate: '12/01/2026', displayScore: '80 out of 100', points: '80.00 / 100.0000' }] }] }] };
  const seen = [], site = async (url, o) => { seen.push([url, o]); return url.endsWith('AttemptLogin') ? reply('{"access_token":"tok"}') : reply(JSON.stringify({ error: null, data: { traditionalGradebook: j } })); };
  const [c] = (await readStudentVue(sign, site)).courses;
  assert.deepEqual([c.name, c.pct, c.cats, c.items[0].got, c.items[0].due], ['AP US Gov', 82, [{ name: 'All Tasks', weight: 90 }], 80, '2026-12-01']);
  assert.equal(seen[1][1].headers.authorization, 'Bearer tok');
}
{ // A wrong password: one try, not one on each service
  let n = 0; const no = async () => { n++; return reply('{"error":{"code":"500","message":"Invalid user id or password"},"data":null}'); };
  await assert.rejects(readStudentVue(sign, no), SignInError); assert.equal(n, 1);
}
await assert.rejects(readStudentVue({ ...sign, host: 'https://127.0.0.1' }, oldSite), /can't be used/, 'nothing on this computer or network');
assert.equal(readXml('<a X="1"><b/><tag tag="q" kids="r"/></a>').kids[0].x, '1');

// ---------- Canvas ----------
assert.equal(canvasHost('school.instructure.com/courses/1'), 'https://school.instructure.com');
const NOW = Date.parse('2026-12-22T18:00:00Z'), page = (l, link = '') => ({ ok: true, status: 200, json: async () => l, headers: new Map([['link', link]]) });
{
  const urls = [], site = async (u, o) => {
    urls.push([u, o]);
    if (u.includes('missing_submissions')) return page([{ id: 9, name: 'Old essay', due_at: '2026-12-01T04:59:00Z', points_possible: 40, html_url: 'https://evil.example/x', course: { name: 'English' } }]);
    return page([{ plannable_type: 'assignment', plannable_id: 7, context_name: 'Precalc', html_url: '/courses/1/assignments/7', plannable: { title: '4.3 set', due_at: '2026-12-23T04:59:00Z', points_possible: 20 }, submissions: { submitted: false } }, { plannable_type: 'calendar_event', plannable_id: 1, plannable: { title: 'Party' } }, { plannable_type: 'quiz', plannable_id: 8, context_name: 'Gov', plannable: { title: 'Quiz', due_at: '2026-12-24T04:59:00Z' }, submissions: { submitted: true } }], '<https://evil.example/api/v1/next>; rel="next"');
  };
  const w = await readCanvas({ host: 'https://school.instructure.com', token: 't' }, site, NOW);
  assert.deepEqual(w.map((x) => [x.name, x.done, x.missing, x.url]), [['Old essay', false, true, null], ['4.3 set', false, false, 'https://school.instructure.com/courses/1/assignments/7'], ['Quiz', true, false, null]]);
  assert.ok(urls.every(([u, o]) => u.startsWith('https://school.instructure.com/') && !o.method), 'the token stays with their Canvas, and only reads');
}

// ---------- the tab ----------
{
  const store = new Map(), secrets = { get: async (k) => store.get(k) ?? null, set: async (k, v) => { store.set(k, v); }, delete: async (k) => { store.delete(k); } };
  let answer = await readStudentVue(sign, oldSite), clock = NOW, tries = 0; const told = [];
  const s = createSchool({ secrets, now: () => clock, news: (l) => told.push(...l), grades: async () => { tries++; if (answer instanceof Error) throw answer; return structuredClone(answer); }, homework: async () => [{ id: '7', name: '4.3 set', course: 'Precalc', due: NOW + 36e5, points: 20, done: false, missing: false }] });
  await s.linkGrades({ host: 'sv.example.com', user: 'jack', pass: 'secret-pass' });
  assert.equal(s.state().courses[0].pct, 82); assert.equal(told.length, 0, 'the first look is not news');
  await s.linkCanvas({ host: 'school.instructure.com', token: 'tok' });
  await flushWrites();
  const file = readFileSync(path.join(process.env.ROAMIES_DATA_DIR ?? os.homedir(), 'Roamies/Data/school.json'), 'utf8');
  assert.ok(!/secret-pass|"tok"/.test(file), 'no password or token in the file');
  assert.match(s.text('gov'), /AP US Gov & Politics: 82% \(B\)/); assert.match(s.dueText(7), /4\.3 set \(Precalc\)/); assert.match(s.brief(), /4\.3 set for Precalc/);
  assert.equal(s.need({ course: 'government', points: 50, category: 'all task', target: 'B' }).cat, 'All Tasks');
  assert.throws(() => s.need({ course: 'chemistry', points: 50 }), /Which class/);
  answer.courses[0].items[2].got = 48; answer.courses[0].pct = 87.1; clock += 2 * 36e5;
  await s.refresh(); assert.match(told[0], /went up from 82% to 87.1% \(Essay: 48 out of 50\)/);
  // A refused password stops the hourly look, so the account isn't locked.
  answer = new SignInError('Invalid'); clock += 2 * 36e5; await s.refresh(); const n = tries; clock += 9 * 36e5; await s.refresh(); assert.equal(tries, n); assert.match(s.state().error, /refused/);
  const m = await s.saveCourse({ name: 'Physics', pct: '', cats: [{ name: 'Labs', weight: 100 }], items: [{ name: 'Lab 1', cat: 'Labs', got: 9, of: 10 }] });
  assert.equal(s.state().courses.find((c) => c.id === m.id).pct, 90);
  await s.unlinkGrades(); assert.deepEqual(s.state().courses.map((c) => c.name), ['Physics']); assert.equal(store.has('studentvue'), false);
}
assert.equal(changes([], [gov]).length, 0); assert.match(changeText({ course: 'Gov', from: 90, to: 88, graded: [], missing: ['Prep'] }), /down from 90% to 88% \(Prep is marked missing\)/);

// ---------- music, modes, world, pointing ----------
const music = (word, more = {}) => ({ do: 'music', word, ...more });
for (const [said, want] of [
  ['Jarvis, pause the music', music('pause')], ['stop the music please', music('pause')], ['play', music('play')], ['next song', music('next')], ['skip this', music('next')], ['what song is this?', music('status')],
  ['turn it up', music('volume', { level: '+10' })], ['turn the volume down a bit', music('volume', { level: '-5' })], ['set the volume to 40%', music('volume', { level: '40' })], ['turn it down to twenty', music('volume', { level: '20' })], ['put Spotify at 30', music('volume', { level: '30', app: 'spotify' })], ['mute discord', music('volume', { level: 'mute', app: 'discord' })],
  ['play my gym playlist', music('find', { what: 'gym' })], ['speak up', music('voice', { by: 20 })],
  ['study mode', { do: 'mode', mode: 'study' }], ['turn on game mode', { do: 'mode', mode: 'game' }], ['exit game mode', { do: 'mode', mode: null }], ["I'm going to do my homework", { do: 'mode', mode: 'study' }],
  ['show me flights over Tokyo', { do: 'world', layers: ['flights'], place: 'tokyo' }], ['fly to the Grand Canyon', { do: 'world', layers: null, place: 'grand canyon' }],
  ['explain this', { do: 'point' }], ['what is this?', { do: 'point' }], ['what does this button do', { do: 'point' }],
  ['show me my grades', { do: 'dashboard', on: true, tab: 'school' }], ["open God's Eye View", { do: 'dashboard', on: true, tab: 'world' }], ['Stop.', { do: 'stop' }],
]) assert.deepEqual(quickCommand(said), want, said);
for (const said of ['turn it off', 'that sounds good', 'show me the weather', 'what is study mode', 'explain that again', 'explain this to my mom in an email', 'what is this week looking like', 'set a timer to 20', 'take me to bed', 'turn left']) assert.ok(!['music', 'mode', 'world', 'point'].includes(quickCommand(said)?.do), said);
assert.equal(musicCommand('volume loud'), null); assert.equal(modeCommand('mode'), null); assert.equal(worldCommand('show me the news'), null);
assert.deepEqual(spotifyLink('https://open.spotify.com/intl-de/playlist/37i9dQZF1DXcBWIGoYBM5M?si=1'), { kind: 'playlist', uri: 'spotify:playlist:37i9dQZF1DXcBWIGoYBM5M' });
for (const bad of ['', 'file:///c:/x.exe', 'javascript:alert(1)', 'https://a:b@x.com']) assert.throws(() => cleanLink(bad), undefined, bad);
{ const l = saveMusic(saveMusic([], { name: 'Gym mix', link: 'https://youtu.be/x' }), { name: 'gym', link: 'Spotify' }); assert.equal(l.length, 1); assert.equal(findSaved(l, 'my gym playlist')?.link, 'Spotify'); assert.equal(findSaved(l, 'chess'), null); }
assert.equal(playButton([{ id: 1, role: 'button', label: 'Play', bounds: [500, 940, 32, 32] }, { id: 2, role: 'button', label: 'Play Evening', bounds: [300, 400, 56, 56] }, { id: 3, role: 'button', label: 'Play Song', bounds: [300, 500, 16, 16] }], [0, 0, 1600, 1000]).id, 2, 'the page’s own, not the one in the bar');
assert.equal(checkOpen('spotify:playlist:37i9dQZF1DXcBWIGoYBM5M', '/home/x').level, SAFE);
for (const bad of ['spotify:search:x', 'spotify:playlist:../../x', 'spotify:playlist:37i9dQZF1DXcBWIGoYBM5M&x=1', 'spotify:app:evil']) assert.equal(checkOpen(bad, '/home/x').level, BLOCK, bad);
assert.deepEqual(cleanStep({ do: 'music', action: 'play', target: 'gym' }), { do: 'music', action: 'play', target: 'gym' }); assert.equal(stepText(cleanStep({ do: 'music', action: 'volume', level: '35' })), 'Volume to 35');
assert.throws(() => cleanStep({ do: 'music', action: 'volume' }), /level/); assert.throws(() => cleanStep({ do: 'mode', mode: 'party' }), /mode/);
assert.equal(worldHash({ lat: 35.68, lon: 139.7, layers: ['flights', 'ships'] }), '#v=2&lat=35.6800&lon=139.7000&alt=9000&heading=0&pitch=-50&l=f.a'); assert.equal(worldHash({}), null);

// ---------- the world's download: only the exact file, unpacked and started ----------
{
  const t = mkdtempSync(path.join(os.tmpdir(), 'world-')), src = path.join(t, 'src'), here = path.join(t, 'here'), dir = path.join(t, 'data');
  mkdirSync(path.join(src, 'server'), { recursive: true }); mkdirSync(here); mkdirSync(dir);
  writeFileSync(path.join(src, 'jarvis.json'), '{}'); writeFileSync(path.join(src, 'package.json'), '{"type":"module"}');
  writeFileSync(path.join(src, 'server/jarvis.js'), "console.log(JSON.stringify({port:4321}));process.stdin.on('end',()=>process.exit()).resume();");
  execFileSync(TAR, ['-czf', path.join(t, 'p.tgz'), '-C', src, '.']);
  const bytes = readFileSync(path.join(t, 'p.tgz')), sha256 = createHash('sha256').update(bytes).digest('hex'), body = (b) => async () => ({ ok: true, body: (async function* () { yield b.subarray(0, 100); yield b.subarray(100); })() });
  writeFileSync(path.join(here, 'world.json'), JSON.stringify({ id: 'w1', url: 'https://x/p.tgz', bytes: bytes.length, sha256 }));
  const bad = createWorld({ dir, here, get: body(Buffer.concat([bytes.subarray(0, -1), Buffer.from([1])])) });
  assert.equal(bad.state().status, 'none'); assert.equal(bad.open(), null, 'nothing is downloaded without being asked to');
  await bad.open({ install: true }); assert.match(bad.state().error, /damaged/); assert.ok(!existsSync(path.join(dir, 'world/w1')));
  const w = createWorld({ dir, here, get: body(bytes) }); await w.open({ install: true });
  assert.deepEqual([w.state().status, w.state().port], ['on', 4321]); w.look('#v=2'); assert.deepEqual(w.state().view, { hash: '#v=2', n: 1 });
  w.stop(); assert.equal(w.state().status, 'ready'); assert.equal(createWorld({ dir, here }).state().status, 'ready', 'kept for next time');
  assert.equal(createWorld({ dir, here: t }).state().status, 'absent');
}
console.log('school, music, modes and world: passed');
