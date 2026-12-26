/**
 * Decides whether a line may go on Observatory. Nothing here talks to the network, so every rule
 * can be tested. Each refusal says how to fix it, and never repeats what was sent.
 */

export const MAX_BODY = 4000;
export const MAX_TEXT = 280;
export const MIN_LETTERS = 10;
export const MAX_INSTEAD = 60;
export const MIN_ACCOUNT_DAYS = 30;
export const MAX_PER_DAY = 40;
export const MAX_PER_PERSON = 300;
/** A whole loadout: everything someone has turned on, in one form */
export const MAX_LOADOUT_BODY = 40_000;
export const MAX_PLUGINS = 400;
export const MIN_KNOWN = 3;

/** People who work at System 3, which makes Relay and Observatory. They write about their own plugins only. */
export const SYSTEM_3 = ['mgmobrien', 'dtkav', 'no-instructions'];
export const SYSTEM_3_PLUGINS = ['system3-relay', 'relay-comments'];

/** The questions in .github/ISSUE_TEMPLATE. GitHub puts them in the issue as headings. */
export const QUESTIONS = {
	plugin: 'Plugin',
	use: 'What do you use it for, and why this one?',
	left: 'Why did you stop using it?',
	since: 'Since when?',
	instead: 'What do you use instead?',
	maker: 'Do you help make this plugin?',
	remove: 'Plugin to take your line off',
	about: 'Which line?',
	report: 'What is wrong with it?',
	plugins: 'Which plugins do you use?',
	purpose: 'What do you use Obsidian for?',
	stopped: 'Which plugins did you stop using?',
	remind: 'Should we remind you to update it?',
	removeLoadout: 'Take your whole loadout off?'
};
const FIELDS = new Map(Object.entries(QUESTIONS).map(([field, question]) => [question, field]));

const LOADOUT = ['plugins', 'purpose', 'stopped', 'remind'];

export class Refusal extends Error {}
const refuse = (message) => {
	throw new Refusal(message);
};

/** The answers by field, or null when the issue isn't one of our forms */
export function readForm(body) {
	if (typeof body !== 'string' || !body.trim()) return null;
	const most = body.includes(`### ${QUESTIONS.plugins}`) ? MAX_LOADOUT_BODY : MAX_BODY;
	if (body.length > most) refuse(`This is too long. The whole form can have ${most} characters.`);
	const parts = body
		.replace(/\r\n?/g, '\n')
		// Some agents sign what they send
		.replace(/\n---\n[^#]{0,200}$/, '')
		.split(/^### (.*)$/m);
	if (parts[0].trim() || parts.length < 3) return null;
	const answers = {};
	for (let i = 1; i < parts.length; i += 2) {
		const field = FIELDS.get(parts[i].trim());
		if (!field) return null;
		if (Object.hasOwn(answers, field)) refuse('The same question is answered twice.');
		const answer = parts[i + 1].trim();
		answers[field] = answer === '_No response_' ? '' : answer;
	}
	return answers;
}

const ENDINGS =
	'com|net|org|io|app|dev|co|me|ai|ru|cn|xyz|info|biz|shop|store|site|online|top|club|link|ly|gg|tv|to|cc|vip|live|pro|de|uk|fr|nl|eu|in|br|jp|kr|us|ca|au';
const LINK = new RegExp(`[a-z][a-z0-9+.-]*://|www\\.|[\\p{L}\\d-]\\.(?:${ENDINGS})(?![\\p{L}\\d])|[\\p{L}\\d-]\\.\\p{L}{2,}/`, 'iu');
const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const HTML_OR_LINK = /<\/?[a-z!]|\]\s*[([]|&#?\w+;/i;
const SECRET = /\b(?:gh[oprsu]_|github_pat_|sk-|xox[abp]-|AKIA|AIza|eyJ)[\w-]{8,}|[\w+/=-]{45,}/;
// Only words that have no use here. Everything else is left to people who report a line.
const SLUR = /\b(?:n[i1]gg(?:er|a)s?|f[a4]gg?[o0]ts?|k[i1]kes?|tr[a4]nn(?:y|ies)|sp[i1]cs|ch[i1]nks?)\b/i;

/** GitHub tells everyone who is named like this about the issue, and about every answer to it */
export const namesSomeone = (text) => /(?<![\p{L}\d_])@[a-z\d]/iu.test(text ?? '');

/** One line of plain text, or a refusal */
export function cleanText(raw, { max, min = 1, what }) {
	// Characters that turn text around or hide in it
	if (/[\u202A-\u202E\u2066-\u2069]/.test(raw)) refuse(`${what} has hidden characters in it. Type it again.`);
	const text = raw
		.normalize('NFC')
		.replace(/[\p{Cf}\p{Co}\p{Cn}]/gu, '')
		.replace(/\s+/gu, ' ')
		.trim();
	if (/[\p{Cc}\p{Cs}]/u.test(text) || /\p{M}{4,}/u.test(text)) refuse(`${what} has characters in it that we can’t show.`);
	const length = [...text].length;
	if (length > max) refuse(`${what} is ${length} characters long. It can have ${max}.`);
	if ((text.match(/\p{L}/gu) ?? []).length < min) refuse(`${what} is too short to help anyone. Say a little more.`);
	if (LINK.test(text)) refuse(`${what} has a link in it. Leave links out.`);
	if (EMAIL.test(text)) refuse(`${what} has an email address in it. Leave out private details.`);
	if ((text.match(/\+?\d[\d ().-]{7,}\d/g) ?? []).some((found) => found.replace(/\D/g, '').length > 8))
		refuse(`${what} has what looks like a phone number in it. Leave out private details.`);
	if (HTML_OR_LINK.test(text)) refuse(`${what} has code in it. Use plain words.`);
	if (SECRET.test(text)) refuse(`${what} has what looks like a key or password in it. If it is one, replace it now, because this page may be public.`);
	if (/(.)\1{7,}/u.test(text)) refuse(`${what} repeats the same character. Use plain words.`);
	if (SLUR.test(text)) refuse(`${what} has an insult in it.`);
	return text;
}

const isId = (id) => /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(id) && !id.includes('..');
/** A year or a month that has begun */
const isPast = (date, today) => /^20[2-9]\d(-(0[1-9]|1[0-2]))?$/.test(date) && date <= today.slice(0, date.length);

function pluginId(raw) {
	const id = raw.trim();
	if (!isId(id))
		refuse('“Plugin” must be the plugin’s id, which is the last part of its address on observatory.md/plugins, such as dataview.');
	return id;
}

function sinceWhen(raw, today) {
	const since = raw.trim();
	if (!since) return undefined;
	if (!isPast(since, today))
		refuse('“Since when?” must be a year or a month, such as 2024 or 2024-03. You can also leave it empty.');
	return since;
}

/** `dataview`, `dataview: reason` or `dataview (since 2024-03): reason` */
const PLUGIN_LINE = /^(?:[-*]\s+)?([^\s:()]+)(?:\s*\(([^()]*)\))?(?:\s*:\s*(.*))?$/u;

/** The plugins in one answer, one on each line. The list from community-plugins.json works too. */
function pluginList(raw, { question, word, today }) {
	const text = raw.replace(/^```\w*[ \t]*$/gm, '').trim();
	let rows = text.split('\n');
	if (text.startsWith('[')) {
		try {
			rows = JSON.parse(text);
		} catch {
			refuse(`“${question}” starts like a JSON list, but it isn’t complete.`);
		}
		if (!Array.isArray(rows) || rows.some((row) => typeof row !== 'string'))
			refuse(`“${question}” must be a list of plugin ids.`);
	}
	const plugins = [];
	for (const [i, row] of rows.entries()) {
		if (!row.trim()) continue;
		const where = `Line ${i + 1} of “${question}”`;
		const [, id, when, why] = PLUGIN_LINE.exec(row.trim()) ?? refuse(`${where} must be a plugin’s id, with a colon and the reason after it if there is one, such as “dataview: Lists my open projects”.`);
		if (!isId(id)) refuse(`${where} must start with a plugin’s id, as in .obsidian/community-plugins.json.`);
		if (plugins.some((plugin) => plugin.id === id)) refuse(`${where} has a plugin that is already in the list.`);
		const plugin = { id };
		if (when !== undefined) {
			const date = when.trim().replace(new RegExp(`^${word}\\s+`, 'i'), '');
			if (!isPast(date, today)) refuse(`${where} has a date we can’t read. Write “(${word} 2024)” or “(${word} 2024-03)”, or leave it out.`);
			plugin[word] = date;
		}
		if (why?.trim()) plugin.why = cleanText(why, { max: MAX_TEXT, min: MIN_LETTERS, what: `The reason on line ${i + 1} of “${question}”` });
		plugins.push(plugin);
	}
	if (plugins.length > MAX_PLUGINS) refuse(`“${question}” can have ${MAX_PLUGINS} plugins.`);
	return plugins;
}

function readLoadout(answers, today) {
	const loadout = { kind: 'loadout' };
	if (answers.purpose) loadout.purpose = cleanText(answers.purpose, { max: MAX_TEXT, min: MIN_LETTERS, what: `“${QUESTIONS.purpose}”` });
	loadout.plugins = pluginList(answers.plugins, { question: QUESTIONS.plugins, word: 'since', today });
	const stopped = pluginList(answers.stopped ?? '', { question: QUESTIONS.stopped, word: 'until', today });
	if (stopped.some(({ id }) => loadout.plugins.some((plugin) => plugin.id === id)))
		refuse('A plugin is in both lists. Leave it in the one that is true today.');
	if (stopped.length) loadout.stopped = stopped;
	if (/^yes\b/i.test(answers.remind ?? '')) loadout.remind = true;
	return loadout;
}

/** A loadout needs plugins that others can look up. The rest are allowed, but their names must be harmless. */
export function checkPlugins({ plugins, stopped = [] }, known) {
	const strange = [...plugins, ...stopped].filter(({ id }) => !known.has(id));
	for (const { id } of strange) cleanText(id, { max: 100, what: 'The id of a plugin that isn’t in Obsidian’s directory' });
	if (plugins.filter(({ id }) => known.has(id)).length < MIN_KNOWN)
		refuse(`A loadout needs at least ${MIN_KNOWN} plugins from Obsidian’s directory. Write their ids as in .obsidian/community-plugins.json, or use the form for one plugin.`);
}

/** Null for an issue that isn't one of ours, else { kind, plugin, ... } */
export function readSubmission(body, today) {
	const answers = readForm(body);
	if (!answers) return null;
	if ('report' in answers) return { kind: 'report' };
	if ('remove' in answers) return { kind: 'remove', plugin: pluginId(answers.remove) };
	if ('removeLoadout' in answers)
		return /^yes\b/i.test(answers.removeLoadout) ? { kind: 'remove-loadout' } : refuse('Choose “Yes” to take your loadout off.');
	// In the whole form, because what an agent signs with isn't read as an answer
	if (namesSomeone(body)) refuse('There is an @ in front of a name, and GitHub would write to that person. Leave the @ out.');
	if ('plugins' in answers) return Object.keys(answers).every((field) => LOADOUT.includes(field)) ? readLoadout(answers, today) : null;
	const lanes = ['use', 'left'].filter((lane) => lane in answers);
	if (lanes.length !== 1 || !('plugin' in answers)) return null;
	const [lane] = lanes;
	const line = {
		kind: 'line',
		plugin: pluginId(answers.plugin),
		lane,
		text: cleanText(answers[lane], { max: MAX_TEXT, min: MIN_LETTERS, what: 'Your answer' })
	};
	const since = sinceWhen(answers.since ?? '', today);
	if (since) line.since = since;
	if (lane === 'left' && answers.instead)
		line.instead = cleanText(answers.instead, { max: MAX_INSTEAD, what: '“What do you use instead?”' });
	if (/^yes\b/i.test(answers.maker ?? '')) line.maker = true;
	return line;
}

/** Whether this account may send something */
export function checkSender(user, now) {
	if (user.type !== 'User') refuse('Lines come from people. Send it from your own GitHub account.');
	const days = (now.getTime() - Date.parse(user.created_at)) / 86_400_000;
	// Written this way round so that a missing date is refused too
	if (!(days >= MIN_ACCOUNT_DAYS))
		refuse(`Your GitHub account must be at least ${MIN_ACCOUNT_DAYS} days old. This keeps out accounts made for fake reviews.`);
}

/** Whether this account may add a line about this plugin */
export function checkAccount(user, plugin, now) {
	checkSender(user, now);
	if (SYSTEM_3.includes(user.login.toLowerCase()) && !SYSTEM_3_PLUGINS.includes(plugin))
		refuse('System 3 makes Observatory, so people who work there don’t add lines about other plugins.');
}

/** The saved lines with this one in place of an earlier one by the same person */
export function addLine(lines, { kind, ...line }, user, issue, today) {
	const others = lines.filter(({ plugin, id }) => !(plugin === line.plugin && id === user.id));
	if (others.filter(({ id }) => id === user.id).length >= MAX_PER_PERSON)
		refuse(`You already have ${MAX_PER_PERSON} lines, which is the most one person can have.`);
	const maker = line.maker || SYSTEM_3.includes(user.login.toLowerCase());
	const { maker: _, ...rest } = line;
	const saved = { ...rest, who: user.login, id: user.id, ...(maker && { maker: true }), date: today, issue };
	return [...others, saved].sort(
		(a, b) => (a.plugin < b.plugin ? -1 : a.plugin > b.plugin ? 1 : a.id - b.id)
	);
}

/** The saved loadouts with this one in place of the person's earlier one */
export function addLoadout(loadouts, { kind, ...loadout }, user, issue, today) {
	// Readers should know it when someone works at System 3
	const ours = SYSTEM_3.includes(user.login.toLowerCase());
	const saved = { who: user.login, id: user.id, ...(ours && { ours: true }), date: today, issue, ...loadout };
	return [...loadouts.filter(({ id }) => id !== user.id), saved].sort((a, b) => a.id - b.id);
}

/** The saved loadouts without one plugin of one person. The rest of that person's list stays. */
export const dropPlugin = (loadouts, plugin, person) =>
	loadouts.flatMap((loadout) => {
		if (loadout.id !== person) return [loadout];
		const without = (list) => list.filter(({ id }) => id !== plugin);
		const { stopped = [], ...rest } = loadout;
		const left = { ...rest, plugins: without(loadout.plugins) };
		if (without(stopped).length) left.stopped = without(stopped);
		return left.plugins.length ? [left] : [];
	});

/** One line of the file for each person's line, so that a change shows only what changed */
export const toFile = (lines) => `[${lines.length ? '\n' : ''}${lines.map((line) => JSON.stringify(line)).join(',\n')}\n]\n`;
