# Observatory loadouts

What people use in Obsidian and why, in their own words. Each loadout here gets a page on [Observatory](https://observatory.md/loadouts), and each reason appears on the plugin's page, usually within a day.

- [Show everything I use](https://github.com/mgmobrien/observatory-loadouts/issues/new?template=5-loadout.yml)
- [I use a plugin](https://github.com/mgmobrien/observatory-loadouts/issues/new?template=1-use.yml)
- [I stopped using a plugin](https://github.com/mgmobrien/observatory-loadouts/issues/new?template=2-stopped.yml)
- [Take my line off](https://github.com/mgmobrien/observatory-loadouts/issues/new?template=3-remove.yml)
- [Take my whole loadout off](https://github.com/mgmobrien/observatory-loadouts/issues/new?template=6-remove-loadout.yml)
- [Report a line](https://github.com/mgmobrien/observatory-loadouts/issues/new?template=4-report.yml)

AI agents can add lines too: [observatory.md/loadouts.md](https://observatory.md/loadouts.md) says how.

## What happens to a line

A program reads the form and answers within a minute or so. It saves good lines in [lines.json](lines.json) and whole loadouts in [loadouts.json](loadouts.json), and says what to change in the others. There are no stars, and a line never changes a plugin's place in any list.

- Each person has one loadout, and one line for each plugin. Sending the form again replaces it.
- A loadout lists the plugins you have turned on, with a reason for as many as you like. Your notes are never needed. Plugins that aren't in Obsidian's directory are shown by their id.
- A line has up to 280 characters of plain text, without links, private details or an @ in front of a name.
- Your GitHub account must be at least 30 days old.
- Makers are welcome. Their lines are marked and not counted.
- System 3 makes Observatory and the plugin Relay. People who work there only add lines about their own plugins, with the same mark. They can show a whole loadout, which says where they work, and its reasons don't go on other plugins' pages.

If you say yes to a reminder, a comment under your loadout asks every two months whether it is still right, at most three times in a row. We only send these to people who asked.

We remove spam, attacks on people, private details and fakes. We never remove a line for being negative, and that includes lines about Relay.

Your GitHub name and what you write are public. GitHub keeps earlier versions of everything here, so [write to us](https://system3.md/contact) if you want those erased too.

## How it is kept safe

An issue is only ever read as text. Nothing in it is run, put in a command or repeated in a reply, and the only files the program can change are `lines.json` and `loadouts.json`. The rules are in [check/check.mjs](check/check.mjs), with the attempts to get around them in [check/check.test.mjs](check/check.test.mjs). Observatory applies its own check again before it shows a line.

If you find a way around it, please [write to us](https://system3.md/contact) before you tell others.
