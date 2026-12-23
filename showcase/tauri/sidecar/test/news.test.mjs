// News: feeds read as plain words, the same story found across outlets, and the sums kept fair.
import assert from 'node:assert/strict';
import { OUTLETS, balance, charged, compareInput, createNews, group, parseCompare, readFeed, sideOf, stories, webLink } from '../news.mjs';

// As many on the left as on the right, or the percentages would mean nothing.
const n = (s) => OUTLETS.filter((o) => sideOf(o.lean) === s).length;
assert.equal(n('left'), n('right')); assert.ok(n('center') >= 8); assert.equal(new Set(OUTLETS.map((o) => o.id)).size, OUTLETS.length);
for (const o of OUTLETS) assert.ok(!o.feed || webLink(o.feed)?.startsWith('https://'), o.id);

const NOW = Date.parse('2026-12-22T18:00:00Z'), rss = (items) => `<?xml version="1.0"?><rss><channel><title>x</title>${items}</channel></rss>`;
{
  const l = readFeed(rss(`<item><title><![CDATA[Senate passes &amp; sends <b>bill</b>]]></title><link>https://a.com/1</link><description>&lt;p&gt;It passed &lt;script&gt;alert(1)&lt;/script&gt;60 to 40.&lt;/p&gt;</description><pubDate>Tue, 22 Dec 2026 17:00:00 GMT</pubDate></item><item><title>Bad link</title><link>javascript:alert(1)</link></item><item><title>Storm hits coast - CNN</title><link>https://news.google.com/rss/articles/abc</link><source url="https://www.cnn.com">CNN</source><pubDate>Tue, 22 Dec 2026 16:00:00 GMT</pubDate></item>`), NOW);
  assert.deepEqual(l.map((a) => [a.title, a.text, a.by]), [['Senate passes & sends bill', 'It passed 60 to 40.', ''], ['Storm hits coast', '', 'CNN']]);
  assert.equal(readFeed('<feed><entry><title>Atom one</title><link href="https://b.com/2"/><updated>2026-12-22T10:00:00Z</updated></entry></feed>', NOW)[0].url, 'https://b.com/2'); assert.deepEqual(readFeed('nonsense', NOW), []);
}
const lean = Object.fromEntries(OUTLETS.map((o) => [o.id, o])), art = (id, title, text = '', h = 1) => ({ title, text, url: `https://${lean[id]?.site ?? id}/${encodeURIComponent(title)}`, at: NOW - h * 36e5, outlet: id, name: lean[id]?.name ?? id, lean: lean[id]?.lean ?? null, topic: null, by: '', home: '' });
const LIST = [
  art('nyt', 'Senate Passes Spending Bill, Averting Shutdown', 'The vote came hours before funding was due to lapse.'), art('fox', 'Senate passes massive spending bill as conservatives fume over price tag', 'The bill heads to the president after a late night vote.'), art('reuters', 'US Senate approves spending bill to avert government shutdown'), art('npr', 'The Senate has passed a bill to keep the government open', 'Lawmakers voted to fund the government through March.', 3), art('nypost', 'Senate rams through bloated $1.7T spending bill to dodge shutdown'),
  art('cbs', 'Powerful earthquake strikes off coast of Japan, tsunami warning issued', 'The magnitude 7.4 quake struck near Hokkaido.'), art('bbc', 'Japan earthquake: Tsunami warning after 7.4 magnitude quake'), art('washtimes', 'Magnitude 7.4 earthquake hits Japan; tsunami warnings issued'),
  art('ap', 'Senate confirms new ambassador to Japan', '', 5), art('hill', 'Supreme Court to hear case on social media age limits'), art('examiner', 'Supreme Court agrees to take up social media age verification law'), art('guardian', 'Apple unveils cheaper laptop'), art('dailywire', 'Apple recalls chargers over fire risk'),
];
{
  const g = group(LIST).map((x) => x.map((a) => a.outlet).sort().join()).sort();
  assert.ok(g.includes('bbc,cbs,washtimes'), g.join(' | ')); assert.ok(g.includes('fox,npr,nypost,nyt,reuters'), g.join(' | ')); assert.ok(g.includes('examiner,hill')); for (const lone of ['ap', 'guardian', 'dailywire']) assert.ok(g.includes(lone), `${lone} is its own story: ${g.join(' | ')}`);
}
{
  const b = balance([art('nyt', 'x'), art('npr', 'x'), art('fox', 'x'), art('blog', 'x')]); assert.deepEqual([b.left, b.center, b.right, b.all], [2, 0, 1, 3], 'one with no rating isn’t counted'); assert.equal(b.pct.left + b.pct.center + b.pct.right, 100);
  assert.equal(balance([art('nyt', 'x'), art('npr', 'x'), art('cnn', 'x'), art('bbc', 'x')]).blind, 'right'); assert.equal(balance([art('fox', 'x'), art('nypost', 'x'), art('caller', 'x'), art('bbc', 'x')]).blind, 'left'); assert.equal(balance([art('blog', 'x')]).pct, null);
}
{
  const s = stories(group(LIST), {}, NOW), bill = s.find((x) => /spending|shutdown|government open/i.test(x.title)); assert.equal(charged(bill.title).length, 0); assert.notEqual(bill.articles.find((a) => a.title === bill.title).outlet, 'nypost');
  // Swap every outlet for one on the other side: the order must not change. Lean never decides what comes first.
  const mirror = { nyt: 'examiner', npr: 'caller', cbs: 'natreview', ap: 'newsmax', guardian: 'fox', fox: 'guardian', nypost: 'huffpost', washtimes: 'abc', examiner: 'nbc', dailywire: 'msnow' }, key = (x) => x.map((y) => y.articles.map((a) => a.title).sort()[0]);
  const flip = LIST.map((a) => ({ ...art(mirror[a.outlet] ?? a.outlet, a.title, a.text), at: a.at })); assert.deepEqual(key(stories(group(flip), {}, NOW)), key(s));
  assert.ok(stories(group(LIST), { tech: 3 }, NOW).findIndex((x) => /laptop/.test(x.title)) < s.findIndex((x) => /laptop/.test(x.title)), 'what they follow comes higher');
}
assert.deepEqual(charged('Senator slams radical plan'), ['slams', 'radical']); assert.deepEqual(charged('Senate passes bill'), []); assert.equal(charged('far-left and far-right').length, 2, 'both ends alike');
{
  assert.match(compareInput({ articles: LIST.slice(0, 5) }), /^LEFT\n- New York Times: [\s\S]*CENTER\n- Reuters[\s\S]*RIGHT\n- Fox News/); assert.equal(parseCompare('no'), null); assert.equal(parseCompare('{"facts":""}'), null);
  assert.deepEqual(parseCompare('ok {"facts":"It passed.","left":"a","right":3}'), { facts: 'It passed.', left: 'a', center: '', right: '', differ: '', unknown: '' });
}
{
  let kept = null, asked = 0; const urls = [], item = (t) => rss(`<item><title>${t}</title><link>https://x.com/${encodeURIComponent(t)}</link><pubDate>${new Date(NOW - 36e5).toUTCString()}</pubDate></item>`);
  const get = async (u) => { urls.push(u); if (u.includes('nytimes')) return item('Senate passes spending bill to avert shutdown'); if (u.includes('moxie') && u.includes('latest')) return item('Senate passes spending bill as shutdown looms'); if (u.includes('npr')) throw new Error('down'); return rss(''); };
  const news = createNews({ get, now: () => NOW, keep: (d) => { kept = structuredClone(d); }, place: () => 'Springfield', ask: async () => { asked++; return '{"facts":"The Senate passed it."}'; } });
  await news.refresh(); const st = news.state(), s = st.stories[0]; assert.equal(s.size, 2); assert.deepEqual(s.balance.pct, { left: 50, center: 0, right: 50 }); assert.ok(urls.some((u) => /site%3Anpr\.org/.test(u)), 'a feed that is down goes through Google News'); assert.equal(st.outlets.find((o) => o.id === 'npr').ok, false);
  assert.deepEqual(st.answering, { left: 1, center: 0, right: 1 }); assert.equal(asked, 0, 'no AI until a story is opened'); assert.equal((await news.compare(s.id)).facts, 'The Senate passed it.'); await news.compare(s.id); assert.equal(asked, 1, 'once each'); await news.refresh(true); assert.equal(news.state().stories[0].compare.facts, 'The Senate passed it.');
  await news.follow('Rock climbing'); assert.equal(kept.follows['Rock climbing'], 1); await news.follow('soccer'); assert.equal(kept.follows.soccer, 1); await news.follow('Soccer', false); assert.equal(kept.follows.soccer, undefined);
  news.opened(news.state().stories[0].id); assert.ok(!JSON.stringify(kept).match(/"(?:lean|side|outlet)"/), 'which side they read is never kept'); news.hide(news.state().stories[0].id); assert.equal(news.state().stories.length, 0); assert.match(news.text(), /50% left, 0% center, 50% right/);
}
console.log('news tests: passed');
