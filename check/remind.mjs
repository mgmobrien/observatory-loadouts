/**
 * Runs once a week. People who said yes to a reminder get a comment on the issue with their loadout
 * when it is two months old, and GitHub sends them an email. Nobody else is ever written to, and we
 * never see an email address.
 *
 * GitHub switches off scheduled runs in a repository where nothing happened for 60 days. If that
 * happens, switch this one on again on the Actions page.
 */
import { pathToFileURL } from 'node:url';
import { toFile } from './check.mjs';
import { LOADOUTS, change, github } from './run.mjs';

export const EVERY_DAYS = 60;
/** Someone who doesn't answer this many isn't reminded again until they send a new loadout */
export const MOST = 3;

const daysBetween = (from, to) => (Date.parse(to) - Date.parse(from)) / 86_400_000;
export const isDue = ({ remind, date, reminded = [] }, today) =>
	remind === true && reminded.length < MOST && daysBetween(reminded.at(-1) ?? date, today) >= EVERY_DAYS;

export async function remind({ api, now = new Date(), wait = (ms) => new Promise((done) => setTimeout(done, ms)) }) {
	const today = now.toISOString().slice(0, 10);
	let due;
	// Saved first, so that a run that breaks halfway can't write to anyone twice
	await change(api, LOADOUTS, 'Note who is reminded today', (loadouts) => {
		due = loadouts.filter((loadout) => isDue(loadout, today));
		return loadouts.map((loadout) => (due.includes(loadout) ? { ...loadout, reminded: [...(loadout.reminded ?? []), today] } : loadout));
	}, wait);
	let failed = 0;
	for (const { who, issue, date } of due) {
		const body = `Your [loadout on Observatory](https://observatory.md/loadouts/from/${who.toLowerCase()}) is from ${date}, and you asked us to remind you. If something changed, give your agent this message, or [fill in the form again](https://github.com/mgmobrien/observatory-loadouts/issues/new?template=5-loadout.yml):

> Read https://observatory.md/loadouts.md, then send my loadout: the plugins I have turned on in Obsidian, why I use them, and what I stopped using.

To stop these reminders, send it with “No” to the last question.`;
		await api(`/issues/${issue}/comments`, { method: 'POST', body: { body } }).catch(() => failed++);
	}
	return { due: due.length, failed };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
	const result = await remind({ api: github(process.env.GITHUB_TOKEN, process.env.GITHUB_REPOSITORY) });
	console.log(result);
	if (result.failed) process.exitCode = 1;
}
