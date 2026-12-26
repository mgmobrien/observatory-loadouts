/**
 * Runs when someone opens an issue. It reads the issue as data: nothing from it is ever run, put in
 * a command or repeated in a reply. The only files it can change are lines.json and loadouts.json.
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { MAX_PER_DAY, Refusal, addLine, addLoadout, checkAccount, checkPlugins, checkSender, dropPlugin, readSubmission, toFile } from './check.mjs';

const LINES = 'lines.json';
export const LOADOUTS = 'loadouts.json';
const SITE = 'https://observatory.md';
const FORMS = 'https://github.com/mgmobrien/observatory-loadouts/issues';
const ERASE = 'GitHub keeps earlier versions, so [write to us](https://system3.md/contact) if you want those erased too.';

export function github(token, repository, fetcher = fetch) {
	return async (path, { method = 'GET', body, accept = 'application/vnd.github+json' } = {}) => {
		const response = await fetcher(`https://api.github.com${path.startsWith('/users/') ? '' : `/repos/${repository}`}${path}`, {
			method,
			headers: { Authorization: `Bearer ${token}`, Accept: accept, 'X-GitHub-Api-Version': '2022-11-28' },
			body: body && JSON.stringify(body)
		});
		if (!response.ok) throw Object.assign(new Error(`${method} ${path}: ${response.status}`), { status: response.status });
		return accept.includes('raw') ? response.text() : response.json();
	};
}

/** Two people can send a line in the same second, so a refused save starts again from the newest file */
export async function change(api, file, message, edit, wait) {
	for (let attempt = 1; ; attempt++) {
		const { sha } = await api(`/contents/${file}`, { accept: 'application/vnd.github.object+json' });
		const lines = JSON.parse(await api(`/git/blobs/${sha}`, { accept: 'application/vnd.github.raw+json' }));
		const next = edit(lines);
		if (toFile(next) === toFile(lines)) return;
		try {
			await api(`/contents/${file}`, {
				method: 'PUT',
				body: { message, sha, content: Buffer.from(toFile(next)).toString('base64') }
			});
			return;
		} catch (error) {
			if (error.status !== 409 || attempt === 8) throw error;
			await wait(attempt * 500 + Math.random() * 1500);
		}
	}
}

export async function handle({ issue, api, pluginExists, knownPlugins, now = new Date(), wait = (ms) => new Promise((done) => setTimeout(done, ms)) }) {
	const today = now.toISOString().slice(0, 10);
	const { number } = issue;
	const answer = async (text, state_reason) => {
		await api(`/issues/${number}/comments`, { method: 'POST', body: { body: text } });
		await api(`/issues/${number}`, { method: 'PATCH', body: { state: 'closed', state_reason } });
	};
	/** Changes loadouts.json, and gives the issue of the person's earlier loadout if there was one */
	const swapLoadout = async (edit, message, user) => {
		let old;
		await change(api, LOADOUTS, message, (loadouts) => {
			old = loadouts.find(({ id }) => id === user.id)?.issue;
			return edit(loadouts);
		}, wait);
		return old;
	};
	const blank = (old, title, body) => api(`/issues/${old}`, { method: 'PATCH', body: { title, body } }).catch(() => {});
	try {
		const sent = readSubmission(issue.body, today);
		// Reports are for us to read
		if (sent?.kind === 'report') return 'report';
		if (!sent)
			throw new Refusal(`This isn’t one of our forms. [Choose one here](${FORMS}/new/choose), or see how agents can send a line at ${SITE}/loadouts.md.`);

		const user = await api(`/users/${encodeURIComponent(issue.user.login)}`);
		if (user.id !== issue.user.id) throw new Refusal('Your GitHub name changed while we were reading this. Please send it again.');
		if (sent.kind === 'remove') {
			let mine;
			await change(api, LINES, `Take off a line about ${sent.plugin}`, (lines) => {
				mine = lines.filter(({ plugin, id }) => plugin === sent.plugin && id === user.id);
				return lines.filter((line) => !mine.includes(line));
			}, wait);
			let listed;
			await change(api, LOADOUTS, `Take ${sent.plugin} out of a loadout`, (loadouts) => {
				const next = dropPlugin(loadouts, sent.plugin, user.id);
				// The issue still shows the plugin, so its text goes too
				listed = toFile(next) === toFile(loadouts) ? undefined : loadouts.find(({ id }) => id === user.id).issue;
				return next;
			}, wait);
			if (!mine.length && !listed) throw new Refusal('We have no line from you about this plugin.');
			if (listed) await blank(listed, 'Changed', 'The person who wrote this took a plugin out of it.');
			for (const line of mine)
				await blank(line.issue, 'Taken back', 'The person who wrote this took it back.');
			await answer(`Your line is off. The plugin’s page follows within a day. ${ERASE}`, 'completed');
			return 'removed';
		}

		if (sent.kind === 'remove-loadout') {
			const old = await swapLoadout((loadouts) => loadouts.filter(({ id }) => id !== user.id), 'Take off a loadout', user);
			if (!old) throw new Refusal('We have no loadout from you.');
			await blank(old, 'Taken back', 'The person who wrote this took it back.');
			await answer(`Your loadout is off, and its page follows within a day. ${ERASE}`, 'completed');
			return 'removed';
		}

		if (sent.kind === 'loadout') checkSender(user, now);
		else checkAccount(user, sent.plugin, now);
		const since = new Date(now.getTime() - 86_400_000).toISOString();
		const recent = await api(`/issues?creator=${encodeURIComponent(user.login)}&state=all&since=${since}&per_page=100`);
		if (recent.filter(({ created_at }) => created_at >= since).length > MAX_PER_DAY)
			throw new Refusal(`You can send ${MAX_PER_DAY} forms a day. Send the rest tomorrow.`);
		if (sent.kind === 'loadout') {
			checkPlugins(sent, await knownPlugins());
			const old = await swapLoadout((loadouts) => addLoadout(loadouts, sent, user, number, today), 'Save a loadout', user);
			if (old) await blank(old, 'Replaced', 'The person who wrote this sent a newer loadout.');
			await answer(
				`Thank you! Your loadout will be at ${SITE}/loadouts/from/${user.login.toLowerCase()} within a day, and your reasons on the plugins’ pages. To change it, send the form again. To take it off, use [this form](${FORMS}/new?template=6-remove-loadout.yml).`,
				'completed'
			);
			return 'added';
		}
		if (!(await pluginExists(sent.plugin)))
			throw new Refusal('We don’t know a plugin with this id. It is the last part of the plugin’s address on observatory.md/plugins, such as dataview.');
		await change(api, LINES, `Add a line about ${sent.plugin}`, (lines) => addLine(lines, sent, user, number, today), wait);
		await answer(
			`Thank you! Your line will be on [the plugin’s page](${SITE}/plugins/${sent.plugin}#who-uses-it) within a day. To change it, send the form again. To take it off, use [this form](${FORMS}/new?template=3-remove.yml).`,
			'completed'
		);
		return 'added';
	} catch (error) {
		if (error instanceof Refusal) {
			await answer(`This wasn’t added. ${error.message}`, 'not_planned');
			return 'refused';
		}
		await answer('Something went wrong on our side, and this wasn’t added. Please send the form again later.', 'not_planned');
		throw error;
	}
}

async function onObservatory(id) {
	const response = await fetch(`${SITE}/plugins/${encodeURIComponent(id)}.md`, { method: 'HEAD' });
	if (response.ok) return true;
	if (response.status === 404) return false;
	throw new Error(`Observatory answered ${response.status}`);
}

/** The ids of all the plugins with a page */
async function allPlugins() {
	const response = await fetch(`${SITE}/observatory/plugin-directory.json`);
	if (!response.ok) throw new Error(`Observatory answered ${response.status}`);
	const known = new Set((await response.json()).plugins.map(({ id }) => id));
	if (known.size < 1000) throw new Error(`Observatory lists only ${known.size} plugins`);
	return known;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
	const { issue } = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
	const api = github(process.env.GITHUB_TOKEN, process.env.GITHUB_REPOSITORY);
	console.log(await handle({ issue, api, pluginExists: onObservatory, knownPlugins: allPlugins }));
}
