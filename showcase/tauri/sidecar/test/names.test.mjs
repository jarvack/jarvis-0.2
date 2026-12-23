import assert from 'node:assert/strict';
import { callCommand, calls, callsLine, cleanCalls, createAddress } from '../address.mjs';
import { cleanWake, cleanWakes, wakeName, wakeNames, wakeSay } from '../wakename.mjs';
import { quickCommand } from '../quick.mjs';

// What wakes him
assert.deepEqual(['Hey Jarvis', 'hey friday', 'wake up, buddy!', 'Yo Jarvis'].map((x) => cleanWake(x).name), ['Jarvis', 'Friday', 'Wake up buddy', 'Yo Jarvis']);
for (const bad of ['', 'Bob', 'hello', 'what is that', 'a b', 'one two three four five six', 'jarvis 2000 now']) assert.equal(cleanWake(bad).ok, false, bad);
assert.deepEqual(cleanWakes(['Friday', 'hey friday', 'no', 'Jarvis']), ['Friday', 'Jarvis']);
assert.deepEqual(cleanWakes([]), ['Jarvis'], 'never nothing');
assert.deepEqual(wakeNames({ wakeName: 'Friday' }), ['Friday'], 'the one from before carries over');
assert.equal(wakeName({ wakeNames: ['Nova', 'Jarvis'] }), 'Nova'); assert.equal(wakeSay('Nova'), 'Hey Nova'); assert.equal(wakeSay('Wake up buddy'), 'Wake up buddy');

// What he calls them
let list = ['sir', 'Jack', 'boss']; const a = createAddress(() => list);
assert.deepEqual([a('Done, sir.'), a('No name here.'), a('Done, sir.'), a('Ready, sir?'), a('Done, sir.')], ['Done, sir.', 'No name here.', 'Done, Jack.', 'Ready, boss?', 'Done, sir.']);
assert.equal(a('Sir Isaac Newton, sirens and Sirius'), 'Sir Isaac Newton, sirens and Sirius');
list = []; assert.equal(a('Good evening, sir. Done, sir.'), 'Good evening. Done.');
assert.deepEqual(cleanCalls([' Jack ', 'jack', '<b>boss</b>', '1', '']), ['Jack', 'bbossb']); assert.deepEqual(calls({}), ['sir']); assert.deepEqual(calls({ callMe: [] }), []);
assert.match(callsLine(['sir', 'Jack']), /sir or Jack/); assert.match(callsLine([]), /Don’t call them/);
assert.equal(callCommand('call me boss'), 'boss'); assert.equal(callCommand('from now on call me captain jack'), 'captain jack');
for (const t of ['call me later', 'call me when it is done', 'call me a cab', 'call mom']) assert.equal(callCommand(t), null, t);
assert.deepEqual(quickCommand('Jarvis, call me Boss'), { do: 'callme', name: 'Boss' });
console.log('names: ok');
