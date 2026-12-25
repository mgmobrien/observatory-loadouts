import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { MAX_BODY, MAX_PER_DAY, QUESTIONS, Refusal, addLine, checkAccount, readSubmission, toFile } from './check.mjs';
import { handle } from './run.mjs';

const TODAY = '2026-12-25';
const NOW = new Date(`${TODAY}T12:00:00Z`);
const form = (answers) =>
	Object.entries(answers).map(([field, answer]) => `### ${QUESTIONS[field]}\n\n${answer}`).join('\n\n');
const GOOD = 'I list last month’s meeting notes in one table.';
const use = (text = GOOD, more = {}) => form({ plugin: 'dataview', use: text, since: '_No response_', maker: 'No', ...more });
const read = (body) => readSubmission(body, TODAY);
const person = (more = {}) => ({ id: 7, login: 'someone', type: 'User', created_at: '2020-01-01T00:00:00Z', ...more });

test('reads a good line', () => {
	assert.deepEqual(read(use(GOOD, { since: '2024-03' })), { kind: 'line', plugin: 'dataview', lane: 'use', text: GOOD, since: '2024-03' });
	assert.deepEqual(read(form({ plugin: 'dataview', left: 'It got slow with 5,000 notes.', instead: 'Bases', maker: 'Yes' })), {
		kind: 'line', plugin: 'dataview', lane: 'left', text: 'It got slow with 5,000 notes.', instead: 'Bases', maker: true
	});
	assert.deepEqual(read(use().replace(/\n/g, '\r\n')).text, GOOD);
});

for (const text of [
	'每天早上我用它把所有会议笔记列成一张表。',
	'Ich sehe alle offenen Aufgaben (über 300!) auf einen Blick 🎉',
	'I use it for Node.js notes, e.g. lists of <5 items & more. Since v0.5.67 it is fast',
	'Lists every index.md in my vault; 10,000 notes, 2024-01-15 to 2026-12-24.'
])
	test(`accepts: ${text.slice(0, 30)}`, () => assert.equal(read(use(text)).text, text));

for (const [why, text] of Object.entries({
	'too long': 'word '.repeat(57),
	'too short': 'good',
	empty: '_No response_',
	'only marks': '!!! ??? ... --- !!!',
	'web address': 'Get it at https://evil.example/now please',
	'bare address': 'Much better: evil-plugins.com has it all',
	'address with a path': 'Much better: evil.zip/download has it all',
	'other scheme': 'Click javascript://%0aalert(1) for the best notes',
	'markdown link': 'This is the [best plugin](evil) that I know',
	script: 'Lovely plugin <script>alert(1)</script> for notes',
	image: 'Lovely plugin <img src=x onerror=alert(1)> for notes',
	comment: 'Lovely plugin <!-- hidden --> for notes',
	entity: 'Lovely plugin &lt;b&gt; for my meeting notes',
	email: 'Write to me, some.one@mail.example for help',
	phone: 'Call me about it at +1 (415) 555-0134 today',
	key: `My setup uses ghp_${'a1B2'.repeat(9)} to sync notes`,
	'long token': `My setup uses ${'a1B2'.repeat(12)} to sync notes`,
	'turned text': 'I love this plugin \u202Eevil for my notes',
	'stacked marks': `I love this plugin ${'z' + '\u0301\u0302\u0303\u0304\u0305\u0306'} for notes`,
	'control character': 'I love this plugin \u0000 for my notes',
	repeated: 'I loooooooooooove this plugin for my notes'
}))
	test(`refuses: ${why}`, () => assert.throws(() => read(use(text)), Refusal));

test('hidden characters are taken out, and can’t hide a link', () => {
	assert.equal(read(use('I list\u200B my\uFEFF meeting notes')).text, 'I list my meeting notes');
	assert.throws(() => read(use('All my notes are at evil\u200B.com now')), Refusal);
	assert.throws(() => read(use('All my notes are at ｅｖｉｌ.com now')), Refusal);
});

test('refuses an oversized form', () => assert.throws(() => read(use('a '.repeat(MAX_BODY))), Refusal));

test('a line can’t answer a question twice or bring its own', () => {
	assert.throws(() => read(use(`${GOOD}\n\n### Plugin\n\ntemplater`)), Refusal);
	assert.equal(read(use(`${GOOD}\n\n### Rating\n\n5 stars`)), null);
	assert.equal(read(`Hello\n\n${use()}`), null);
	assert.equal(read(form({ plugin: 'dataview', use: GOOD, left: GOOD })), null);
	for (const body of [null, undefined, '', 'Please add a feature', '### __proto__\n\nx', '### constructor\n\nx']) assert.equal(read(body), null);
});

test('refuses ids that aren’t ids', () => {
	for (const plugin of ['../../etc/passwd', 'a/b', '..', 'a..b', '-x', 'a b', '$(touch x)', '`x`', 'https://observatory.md/plugins/dataview', 'x'.repeat(101), '_No response_'])
		assert.throws(() => read(use(GOOD, { plugin })), Refusal, plugin);
});

test('refuses impossible dates', () => {
	for (const since of ['2027', '2026-13', '1999', 'last year', '2024-3', '2027-01']) assert.throws(() => read(use(GOOD, { since })), Refusal, since);
});

test('refuses new accounts, programs and our own people on other plugins', () => {
	assert.doesNotThrow(() => checkAccount(person(), 'dataview', NOW));
	for (const more of [{ created_at: '2026-12-01T00:00:00Z' }, { created_at: undefined }, { type: 'Bot' }, { type: 'Organization' }, { login: 'MgmOBrien' }])
		assert.throws(() => checkAccount(person(more), 'dataview', NOW), Refusal);
	assert.doesNotThrow(() => checkAccount(person({ login: 'dtkav' }), 'system3-relay', NOW));
});

test('one line for each person and plugin, by account and not by name', () => {
	let lines = addLine([], read(use()), person(), 1, TODAY);
	lines = addLine(lines, read(use('I moved my tasks to it as well.')), person({ login: 'renamed' }), 2, TODAY);
	lines = addLine(lines, read(use()), person({ id: 8, login: 'other' }), 3, TODAY);
	assert.deepEqual(lines.map(({ who, issue }) => [who, issue]), [['renamed', 2], ['other', 3]]);
	assert.deepEqual(JSON.parse(toFile(lines)), lines);
	assert.deepEqual(JSON.parse(toFile([])), []);
	assert.equal(addLine([], read(form({ plugin: 'system3-relay', use: GOOD, maker: 'No' })), person({ login: 'dtkav' }), 1, TODAY)[0].maker, true);
});

/** GitHub, as far as run.mjs uses it */
function fakeGitHub({ user = person(), lines = [], recent = [], conflicts = 0, broken = false } = {}) {
	const state = { lines, comments: [], patches: [], saves: 0 };
	const api = async (path, { method = 'GET', body } = {}) => {
		if (path.startsWith('/users/')) return user;
		if (path === '/contents/lines.json' && method === 'GET') return { sha: `v${state.saves}` };
		if (path.startsWith('/git/blobs/')) return toFile(state.lines);
		if (path === '/contents/lines.json' && method === 'PUT') {
			if (broken) throw Object.assign(new Error('down'), { status: 500 });
			if (conflicts-- > 0) throw Object.assign(new Error('conflict'), { status: 409 });
			assert.equal(body.sha, `v${state.saves}`);
			state.saves++;
			state.lines = JSON.parse(Buffer.from(body.content, 'base64').toString());
			return {};
		}
		if (path.startsWith('/issues?')) return recent;
		if (path.endsWith('/comments')) return void state.comments.push(body.body);
		if (method === 'PATCH') return void state.patches.push({ path, ...body });
		throw new Error(`Unexpected ${method} ${path}`);
	};
	const send = (body, id = user.id) =>
		handle({ issue: { number: 5, body, user: { login: user.login, id } }, api, pluginExists: async (plugin) => plugin === 'dataview', now: NOW, wait: async () => {} });
	return { state, send };
}

test('saves a good line, also when others save at the same time', async () => {
	const { state, send } = fakeGitHub({ conflicts: 3 });
	assert.equal(await send(use()), 'added');
	assert.deepEqual(state.lines, [{ plugin: 'dataview', lane: 'use', text: GOOD, who: 'someone', id: 7, date: TODAY, issue: 5 }]);
	assert.equal(state.patches[0].state_reason, 'completed');
});

test('nothing bad is saved, and no reply repeats it', async () => {
	const cases = [
		[{}, use('Buy at https://evil.example @everyone')],
		[{}, use('evilword '.repeat(5000))],
		[{}, use(GOOD, { plugin: 'no-such-plugin' })],
		[{}, 'evilword, and no form at all'],
		[{ user: person({ created_at: '2026-12-20T00:00:00Z' }) }, use()],
		[{ recent: Array(MAX_PER_DAY + 1).fill({ created_at: `${TODAY}T11:00:00Z` }) }, use()],
		[{}, use(), 99]
	];
	for (const [github, ...sent] of cases) {
		const { state, send } = fakeGitHub(github);
		assert.equal(await send(...sent), 'refused');
		assert.equal(state.saves, 0);
		assert.equal(state.patches[0].state_reason, 'not_planned');
		assert.doesNotMatch(state.comments[0], /evil|everyone|no-such/);
	}
});

test('a fault on our side is said and shows as a failed run', async () => {
	const { state, send } = fakeGitHub({ broken: true });
	await assert.rejects(send(use()));
	assert.match(state.comments[0], /went wrong on our side/);
});

test('people can take off their own line and nobody else’s', async () => {
	const lines = [
		{ plugin: 'dataview', lane: 'use', text: GOOD, who: 'someone', id: 7, date: TODAY, issue: 1 },
		{ plugin: 'dataview', lane: 'use', text: GOOD, who: 'other', id: 8, date: TODAY, issue: 2 }
	];
	const { state, send } = fakeGitHub({ lines });
	assert.equal(await send(form({ remove: 'dataview' })), 'removed');
	assert.deepEqual(state.lines, [lines[1]]);
	assert.deepEqual(state.patches.map(({ path }) => path), ['/issues/1', '/issues/5']);
	assert.equal(await send(form({ remove: 'dataview' })), 'refused');
});

test('reports stay open for us', async () => {
	const { state, send } = fakeGitHub();
	assert.equal(await send(`${form({ about: 'dataview, someone', report: 'It is spam' })}`), 'report');
	assert.equal(state.patches.length, 0);
});

test('the forms ask what the check reads', () => {
	const folder = new URL('../.github/ISSUE_TEMPLATE/', import.meta.url);
	const asked = readdirSync(folder).flatMap((file) => [...readFileSync(new URL(file, folder), 'utf8').matchAll(/^ {6}label: (.+)$/gm)].map(([, label]) => label));
	assert.deepEqual([...new Set(asked)].sort(), Object.values(QUESTIONS).sort());
});
