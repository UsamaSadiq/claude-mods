# claude-mods

Small, fun and useful mods for [Claude Code](https://claude.com/claude-code). Each one is a single command away.

![terminal-pet yawning in the empty prompt box, old hint-line usage-band](assets/cat-and-usage.png)

| Mod | What it does |
|---|---|
| [terminal-pet](#terminal-pet) | A cat in the empty prompt box that reacts to your day, plus `/pet-stats` silly stats |
| [usage-band](#usage-band) | Your session and weekly plan usage as gauges in a bar above the prompt |
| [ringtones](#ringtones) | Short synthesized chimes for finished turns, blocked calls, failures and shipping |
| [cross-fire](#cross-fire) | Holds destructive shell commands for your confirmation and says what they would hit |
| [security-guard](#security-guard) | Checks commits and PRs against the rules in your own and the project's CLAUDE.md |
| [session-resume](#session-resume) | Sends "continue" when a rate-limit window resets after a limit stopped your turn |
| [erp-log-nudge](#erp-log-nudge) | Reminds you late on weekdays to log ERP time when today is still empty |
| [render-md](#render-md) | Renders Markdown files Claude edits in a side pane |
| [urdu-reader](#urdu-reader) | Opens Urdu from Claude's replies in your browser, joined and right-to-left |
| [release-train](#release-train) | A pane that tracks your PRs from review and CI through staging and prod |
| [outbox](#outbox) | Holds every Slack message, email and GitHub comment Claude sends until you approve it |
| [agent-fleet](#agent-fleet) | A pane of the session's subagents with their progress, tokens and last tool call, and a Message box for each |
| [cmd-tray](#cmd-tray) | Saves the shell commands Claude hands you as cards to copy, pin or put in the prompt, with `/cmd` |

## Install

Type this at the prompt of a Claude Code terminal session:

```
/plugin install terminal-pet --marketplace UsamaSadiq/claude-mods
```

```
/plugin install usage-band --marketplace UsamaSadiq/claude-mods
```

The other mods install the same way: `ringtones`, `cross-fire`, `security-guard`, `session-resume`, `erp-log-nudge`, `render-md`, `urdu-reader`, `release-train`, `outbox`, `agent-fleet` and `cmd-tray`.

The first install asks to add the `UsamaSadiq/claude-mods` marketplace (answer `y`) and which scope to install into. The mod is active right away, with no restart.

To remove one: `/plugin uninstall <mod>`.

## terminal-pet

A cat lives in your empty prompt box and reacts to what's happening:

| Mood | Cat | When |
|---|---|---|
| playing | `ฅ^•ﻌ•^ฅ~ playing` | for 3 minutes after a successful `git push` or `gh pr merge` |
| hissing | `(=ↀДↀ=) hiss!` | for 2 minutes after a tool call is blocked |
| sleeping | `(=-ω-=) zzz` | 11pm to 6am |
| yawning | `(=^OωO^=) yawn` | 9pm to 11pm |
| stretching | `/ᐠ - ˕ -マ stretch?` | after 2 hours of prompting without a 15-minute break |
| eager | `/ᐠ｡ꞈ｡ᐟ\ eager` | you sent a prompt in the last 10 minutes |
| resting | `ᓚᘏᗢ resting` | otherwise |

The first matching row wins. Times are your machine's local time.

**Levels.** Commits earn 1 XP, pushes 2 and merged PRs 5. XP adds up across sessions and days. The cat earns a star at Lv3 and a crown at Lv6:

```
♔ᓚᘏᗢ resting Lv7
```

**Suggestions.** When Claude suggests your next prompt, the cat sits in front of it:

```
ᓚᘏᗢ resting Lv3  run the tests
```

Accepting the suggestion sends only the suggestion. If you accidentally submit the cat alone, it's dropped and nothing is sent.

**Silly stats.** Type `/pet-stats` for today's numbers across all your sessions:

```
ᓚᘏᗢ resting Lv3  Today's silly stats
· You typed 2,341 words to Claude, about a short story.
· You said "continue" 14 times and "please" 3 times.
· Claude ran 96 tools and edited 12 files.
· 3 commits, 2 pushes, 1 PR merged.
· Blocked 2 times. Nice try.
· Longest turn: 23m, long enough to boil 2 eggs.
· Pet: Lv3, 42 XP.
```

The same report pops up once a day after the report hour.

**Settings** (in `/config`, or asked for at install):

| Setting | Default | Meaning |
|---|---|---|
| `reportHour` | `18` | Local hour after which the daily report pops up once. `-1` turns it off. |

## usage-band

Draws your plan usage as a bar above the prompt, with time left until each window resets. The hint line under the prompt is left alone:

```
Session ▰▱▱▱▱▱▱▱ 12% · 4h 2m   Weekly ▰▰▰▱▱▱▱▱ 43% · 4d 21h
```

Each gauge has eight cells and turns yellow from 70% and red from 90%. It refreshes every minute, and straight away whenever Claude Code reports new rate-limit figures. Until the first reading arrives it shows `Usage: waiting for the first reading`. It steps aside for a survey, and it stacks above or below any other band instead of replacing it.

## ringtones

Four short chimes, synthesized for this repo, play on:

| Sound | When |
|---|---|
| done | a main-loop turn that took at least 20 seconds ends with an answer |
| ship | a `git push` or `gh pr merge` succeeds |
| blocked | a tool call is denied |
| oops | a turn ends in an error |

Sounds are debounced to one per 1.5 seconds. Playback uses `afplay`, so it is silent off macOS.

| Setting | Default | Meaning |
|---|---|---|
| `isMuted` | `false` | Silence every chime |
| `volume` | `0.6` | Linear gain, 0 to 4 |
| `minTurnSeconds` | `20` | Shortest turn that plays the done chime |

## cross-fire

Puts a confirmation in front of Bash commands that are hard to undo, with one line on what each would hit:

```
cross-fire held a force push: it rewrites the remote branch history for everyone who pulled it.
```

Held: recursive `rm` (except disposable directories such as `node_modules`, `dist`, `.venv`, and paths inside temp roots such as `/tmp`, including a `$D` set to one in plain assignments that lead the command), `git push --force` / `-f` (not `--force-with-lease`), `git reset --hard`, `git clean -f`, `git branch -D`, `git checkout -- .`, `DROP` / `TRUNCATE`, `dd of=`, `mkfs` and recursive `chmod` / `chown`.

It answers `ask` at `tool.check`, so the usual permission dialog appears. Modes that decide asks without you (`bypassPermissions`, and `auto`, where a classifier answers) may let a held command through without the question reaching you; a mod cannot read the mode to tell.

## security-guard

Holds every `git commit`, `gh pr create` and `gh pr edit` up against your own written rules, and refuses the ones that break them with a reason Claude can act on.

It reads, when present:

- `~/.claude/CLAUDE.md`
- `<project>/CLAUDE.md`
- `<project>/.claude/CLAUDE.md`
- `<project>/CLAUDE.local.md`

A judge model reads the command against the rules about commits and pull requests in those files, and the project's rule wins where they disagree. It runs only on those three commands, never on other Bash calls. With no rules found it does nothing. If the judge is unavailable or its reply is unreadable, the command goes through. Change the rules, and the guard follows.

**Settings** (in `/config`, or asked for at install):

| Setting | Default | Meaning |
|---|---|---|
| `model` | `sonnet` | The model that judges a command: an alias such as `sonnet` or `haiku`, or a full model id. |

## session-resume

When a turn ends in an error while a rate-limit window reads 100%, it waits for the reset and then sends `continue`:

```
session-resume: limit reached. Will send "continue" in 1h 01m. Type anything to cancel.
```

Typing a prompt, or `/session-resume cancel`, cancels it. `/session-resume` shows the countdown. It survives a mod reload, and it does not wait for windows that reset later than `maxWaitHours` (a weekly limit, say).

| Setting | Default | Meaning |
|---|---|---|
| `message` | `continue` | The prompt sent on reset |
| `bufferSeconds` | `45` | Wait past the reset time |
| `maxWaitHours` | `6` | Longest wait it will accept |

## erp-log-nudge

After `nudgeHour` on a weekday, once a day, it asks the ERP connector whether today has any time logged, and if not it shows a toast pointing at `/generate-erp-logs`. If the connector cannot be reached it still nudges, worded as unchecked. `/erp-nudge` checks on demand.

| Setting | Default | Meaning |
|---|---|---|
| `nudgeHour` | `20` | Local hour after which to nudge. `-1` turns it off |
| `server` | `claude_ai_ERP_MCP` | The connector's name, as `/mcp` lists it or in tool-name spelling |
| `skill` | `/generate-erp-logs` | The command the nudge points at |

## render-md

When Claude writes or edits a `.md`, `.markdown` or `.mdx` file, a pane renders it. The pane keeps tabs for the last five files. `/render-md <file>` opens any Markdown file.

| Setting | Default | Meaning |
|---|---|---|
| `autoOpen` | `true` | Open the pane by itself on an edit |

A pane opened by an edit needs a terminal at least 144 columns wide, and below that it waits undrawn until you run `/render-md`. In fullscreen it docks beside the transcript; on the main screen it opens inline above the prompt. Set `autoOpen` to `false` to only open it yourself.

## urdu-reader

Terminals can't join Urdu letters or lay text right-to-left, so Urdu in Claude's replies comes out broken. When a reply contains Urdu, the status line says so, and `/urdu` opens that reply in your browser: Urdu paragraphs set right-to-left in Nastaliq, English left-to-right, in your light or dark theme. `/urdu <text>` shows any text you pass instead.

The page is written to `/tmp/claude-urdu-reader/last.html`. Nothing is sent anywhere except the font request to Google Fonts.

## release-train

A pane that follows your pull requests from review to production. It lists every open PR you authored on GitHub, plus the ones merged in the last two weeks:

```
3 in flight · 1 failing · 1 awaiting prod          r refresh
IN FLIGHT
PROJ-412 #91 fix: rotate the session cookie name
review ✓  ci ✗  → sandbox [staging]
Merge when green  Open
ON STAGING, NOT YET IN PROD
◐ bundle #88 #90
LANDED, LAST 48H
✓ PROJ-405 #87 → main · 2h ago
```

- **In flight** puts failing PRs first, then approved PRs with green CI, then running ones, and drafts last. **Merge when green** asks Claude to merge the PR after its checks pass. **Open** opens it in your browser.
- **On staging, not yet in prod** lists repos whose newest staging merges came after their last prod merge. The lane is read from the base branch: `staging`, `sandbox`, `develop` and similar names are staging, while `production`, `release/*` and similar names are prod.
- The ticket key (`PROJ-412`) comes from the branch name or the PR title.
- A toast fires when a PR merges, turns green or red, or gets approved or has changes requested.

The pane opens by itself at the start of a session in a terminal at least 144 columns wide. Otherwise, run `/train`. It refreshes every 3 minutes and a few seconds after a `gh pr merge`, `gh pr create` or `git push`. It needs the [GitHub CLI](https://cli.github.com) signed in (`gh auth login`), and reads only from GitHub.

## outbox

Claude doesn't send anything in your name without your approval. When it is about to send a Slack message, schedule one, send, reply to or forward a Gmail email, or post a GitHub comment with `gh pr comment`, `gh issue comment`, `gh pr review --body` or `gh api …/comments`, the call stops and a card opens:

```
Slack message → C0123 (thread)
╭ Message (edit, then Send edited) ─────────────╮
│ Deployed the SSO fix to staging, no re-login  │
│ needed. Prod tomorrow.                        │
╰────────────────────────────── [Send edited] ──╯
[ s Send ]  c Copy  d Discard
Or tell Claude what to change: [shorter, drop …] [Revise]
Esc holds the message without sending it.
```

- **Send** posts the message as drafted. **Send edited** posts your edited text instead. Once you approve a message, its tool's usual permission prompt doesn't appear.
- **Discard** and **Esc** stop the send, and Claude is told not to retry.
- **Revise** sends your note back so Claude redrafts the message and asks again.
- A native notification tells you a message is waiting, so you can approve it from another window or your phone.
- If the card can't be drawn, for example on a terminal narrower than 144 columns, a Send / Discard / Hold question appears in the terminal instead.

`/outbox` lists the last 30 messages with what happened to each (sent, failed, discarded, sent back or held), each with a Copy button. Slack and Gmail drafts that Claude saves without sending pass through untouched.

## agent-fleet

When Claude runs subagents or teammates in parallel, this pane shows what each one is doing:

```
2 running · 1 done · 214k tokens
RUNNING
◐ Upstream sync check  general-purpose
  opus 5.5 · 3m 12s · 96k tok (48%) · 31 tools
  Comparing fork branches against upstream heads
  ↳ Bash git log upstream/main..foss-main
  Message
… Ticket follow-ups  general-purpose
  sonnet 5.5 · 1m 4s · 22k tok (11%) · 6 tools
  Message
FINISHED
✓ Prod log scan  logger-agent
```

- Each agent shows its model, run time, tokens (with the share of its context window), tool-call count, its latest progress line and the call it is making now.
- **Message** opens a box and sends the text to that agent. A finished subagent is resumed from its transcript with your message.
- While agents run, a row above the prompt lists them at any terminal width: `Agents ◐ Upstream sync check 31 tools ◐ Ticket follow-ups 6 tools /fleet`.
- The pane opens when an agent starts (on a terminal at least 144 columns wide), and a toast says when one starts, finishes or fails. `/fleet` opens it any time.
- The list refreshes every 2 seconds and only redraws when something changed.

## cmd-tray

When Claude hands you a shell command to run yourself, it is saved as a card, so you don't scroll back for it later. `/cmd` opens them, and `/cmd docker` filters:

```
Filter [ssh, docker, a project name…]
3 of 14 saved · matching "docker" · newest first, pinned on top
★ Read the cookie settings on prod
  foss-moneta · 2h · read-only
  ╭──────────────────────────────────────────────╮
  │ ssh prod 'docker inspect oauth2-proxy | grep…│
  ╰──────────────────────────────────────────────╯
  Put in prompt  Copy  Unpin  Delete
```

- It saves fenced `bash`, `sh`, `shell`, `zsh` and `console` blocks from Claude's replies, plus unlabelled blocks that start with a common CLI (`ssh`, `gh`, `git`, `docker`, `kubectl`, `jq`, …) and inline `` `! cmd` `` commands. The line above each block becomes its title.
- Each card is marked **read-only** or **changes state**. The second covers commands that delete, redirect into files, push, merge, restart, install, POST or run SQL writes, so a destructive command stands out before you run it.
- **Put in prompt** places `! <command>` in the prompt box for you to review and press Enter. Nothing runs by itself. **Copy**, **Pin** and **Delete** do what they say.
- The last 50 are kept across sessions, with pinned cards always kept. A repeated command moves back to the top instead of being saved twice.

## Using them together

Both mods are built to share the screen. usage-band draws above the prompt and terminal-pet uses the prompt box, so neither overwrites the other.

## Developing

Each mod lives in `plugins/<name>/`: a `.claude-plugin/plugin.json` manifest, a hooks module in `hooks/`, its state types in `types/` and tests in `tests/`.

```
claude --plugin-dir plugins/terminal-pet   # run a session with your working copy
claude plugin validate plugins/terminal-pet
claude plugin test plugins/terminal-pet
```

CI runs validate and test for every mod on each push and pull request.

## License

[MIT](LICENSE)
