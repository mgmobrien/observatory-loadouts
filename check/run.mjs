/**
 * Runs when someone opens an issue. It reads the issue as data: nothing from it is ever run, put in
 * a command or repeated in a reply. The only file it can change is lines.json.
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { MAX_PER_DAY, Refusal, addLine, checkAccount, readSubmission, toFile } from './check.mjs';

const FILE = 'lines.json';
const SITE = 'https://observatory.md';
const FORMS = 'https://github.com/mgmobrien/observatory-loadouts/issues';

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
async function change(api, message, edit, wait) {
	for (let attempt = 1; ; attempt++) {
		const { sha } = await api(`/contents/${FILE}`, { accept: 'application/vnd.github.object+json' });
		const lines = JSON.parse(await api(`/git/blobs/${sha}`, { accept: 'application/vnd.github.raw+json' }));
		const next = edit(lines);
		if (toFile(next) === toFile(lines)) return;
		try {
			await api(`/contents/${FILE}`, {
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

export async function handle({ issue, api, pluginExists, now = new Date(), wait = (ms) => new Promise((done) => setTimeout(done, ms)) }) {
	const today = now.toISOString().slice(0, 10);
	const { number } = issue;
	const answer = async (text, state_reason) => {
		await api(`/issues/${number}/comments`, { method: 'POST', body: { body: text } });
		await api(`/issues/${number}`, { method: 'PATCH', body: { state: 'closed', state_reason } });
	};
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
			await change(api, `Take off a line about ${sent.plugin}`, (lines) => {
				mine = lines.filter(({ plugin, id }) => plugin === sent.plugin && id === user.id);
				return lines.filter((line) => !mine.includes(line));
			}, wait);
			if (!mine.length) throw new Refusal('We have no line from you about this plugin.');
			for (const line of mine)
				await api(`/issues/${line.issue}`, { method: 'PATCH', body: { title: 'Taken back', body: 'The person who wrote this took it back.' } }).catch(() => {});
			await answer('Your line is off. The plugin’s page follows within a day. GitHub keeps earlier versions, so [write to us](https://system3.md/contact) if you want those erased too.', 'completed');
			return 'removed';
		}

		checkAccount(user, sent.plugin, now);
		const since = new Date(now.getTime() - 86_400_000).toISOString();
		const recent = await api(`/issues?creator=${encodeURIComponent(user.login)}&state=all&since=${since}&per_page=100`);
		if (recent.filter(({ created_at }) => created_at >= since).length > MAX_PER_DAY)
			throw new Refusal(`You can send ${MAX_PER_DAY} forms a day. Send the rest tomorrow.`);
		if (!(await pluginExists(sent.plugin)))
			throw new Refusal('We don’t know a plugin with this id. It is the last part of the plugin’s address on observatory.md/plugins, such as dataview.');
		await change(api, `Add a line about ${sent.plugin}`, (lines) => addLine(lines, sent, user, number, today), wait);
		await answer(
			`Thank you! Your line will be on [the plugin’s page](${SITE}/plugins/${sent.plugin}#who-uses-it) within a day. To change it, send the form again. To take it off, use [this form](${FORMS}/new?template=3-remove.yml).`,
			'completed'
		);
		return 'added';
	} catch (error) {
		if (error instanceof Refusal) {
			await answer(`This line wasn’t added. ${error.message}`, 'not_planned');
			return 'refused';
		}
		await answer('Something went wrong on our side, and your line wasn’t added. Please send the form again later.', 'not_planned');
		throw error;
	}
}

async function onObservatory(id) {
	const response = await fetch(`${SITE}/plugins/${encodeURIComponent(id)}.md`, { method: 'HEAD' });
	if (response.ok) return true;
	if (response.status === 404) return false;
	throw new Error(`Observatory answered ${response.status}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
	const { issue } = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
	const api = github(process.env.GITHUB_TOKEN, process.env.GITHUB_REPOSITORY);
	console.log(await handle({ issue, api, pluginExists: onObservatory }));
}
