# The story of Intentional Browsing

## The story

You open X to answer one message. Twenty minutes later you know a lot about a stranger's kitchen renovation, and the message is still waiting.

The usual fix is to block the whole site, and it never lasts, because the site is also where your friends, your subscriptions, and your search results live. Intentional Browsing takes the other side of that trade. It blocks the slot machine and leaves the building open: no home feed, but messages, profiles, search, and any link that someone sends you still work.

It began in January 2026 as a 73-line script that did one thing to one site. It now covers seven sites in two browsers. Most of the work since then has gone into one promise: what the popup says is blocked is blocked, and everything else opens.

## Principles

- **Intentional use, not abstinence.** If you went there on purpose, it opens.
- **No guilt.** The block page says that the feed is blocked. It doesn't tell you to get back to work.
- **No games.** No streaks, achievements, or "hours saved".
- **No friction theater.** No typing "FOCUS" to continue.
- **Good defaults.** It works without any setup.
- **Silence.** No notifications, ever.

## How it works

Think of a doorman with one short list.

When you head for a page, the doorman checks the address against the list before the door opens. A feed gets you walked somewhere else: the block page, your messages, or a page you chose. That's a **hard block**, and the feed never loads.

Some rooms are worth entering even though there's a slot machine in the corner. The YouTube home page has the search box, so the door opens and a stagehand throws a sheet over the machine. That's a **soft block**.

The tricky part is that modern sites move you between rooms without using the door. The address changes, but no page loads, so the doorman sees nothing. A second lookout watches for that.

Chrome and Firefox hire different doormen, but both read the same list, in `src/shared/config.ts`. [AGENTS.md](AGENTS.md) has the floor plan.

## The stack

- **TypeScript and esbuild.** One codebase, two extensions, and a build that takes about a second.
- **Manifest V3 for Chrome.** `declarativeNetRequest` hands the list to the browser, so blocking works while the extension sleeps.
- **Manifest V2 for Firefox.** `webRequest` can still stop a page before it loads.
- **Vitest and Playwright.** Fast tests for the list, and real browsers for the doors.
- **No framework, no server, no analytics.** There's nothing to phone home to.

## Changelog

| Date | Change | Why |
|------|--------|-----|
| 2026-01-20 | 0.1.0: first release, with settings for each site. Pause timers and the block counter were removed before it shipped. | Less to fiddle with |
| 2026-01-22 | 0.1.1: Firefox version repaired | The first Firefox build relied on Chrome's habits |
| 2026-10-21 | Alternative pages, and settings that apply at once | "Somewhere better" is different for everyone |
| 2027-01-01 | 0.1.2: TikTok direct links open; gaps in Chrome and Firefox blocking closed | A link from a friend isn't a feed |
| 2027-01-01 | 0.1.3: direct links to Shorts play in Chrome; the unused block counter is gone, along with any counts it saved | Same reason, and the privacy policy says that only preferences are stored |
| 2027-01-01 | 0.1.4: a saved alternative page can be cleared | A choice you can't undo isn't much of a choice |
| 2027-01-01 | 0.1.5: LinkedIn is back, blocked by address and off by default; new store listings | Its old blocking hid nothing, and the listings undersold the extension |

## Lessons learned

**Bugs hit**

- **The lookout who watched the wrong room.** Chrome missed every in-page move, because content scripts live in an isolated world and never see the page's own `history.pushState` calls. The Navigation API does see them.
- **Rules that wouldn't switch off.** In Chrome, leaving out a custom rule doesn't turn off the packaged rule beneath it. You need an explicit "allow" on top.
- **Firefox's first page of the day.** A feed that opened while the extension was starting slipped through. Listeners now register first and wait for the settings.

**Pitfalls**

- **Selectors rot.** Soft blocks depend on each site's markup. LinkedIn rebuilt its feed page, every selector stopped matching, and its support sat hidden for a year. It came back with no selectors at all: the address of the feed is blocked instead. When an address can do the job, don't ask the markup.
- **Redirects can loop.** If the safe page sits inside a blocked area, you go around forever.
- **Live sites make bad tests.** They change, and some refuse test browsers. The tests use stand-in pages.

**Patterns**

- **One list.** Both browsers build their blocking from the same rules, so a fix lands in both.
- **Test the open doors too.** A blocker that blocks too much gets uninstalled.

## Ideas not built

Blocking chosen subreddits, sites of your own, schedules, settings that sync between devices, and import and export.
