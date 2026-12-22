# AI day in review

One lesson a day from your own AI prompts, plus a clear look at which tools you used and why. Works with Claude, ChatGPT and Gemini on Mac, Windows and Linux.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/report-dark.png"><img src="docs/report-light.png" alt="The report. At the top, a lesson compares three short prompts with one stronger message. Below it, a bar shows which AI models answered." width="800"></picture>

*The screenshots use made-up data.*

## What you get

- **One lesson a day.** What you sent, a stronger version, and what to try next time. The next report can tell you whether the lesson showed up.
- **A playbook.** Keep the lessons you like and they come back on quiet days.
- **Which AI answered, and why.** Every project, login and model, with guesses marked as guesses.
- **Your usual day.** The last 14 days, and a summary of the week on Fridays.
- **Plan limits.** How much of each plan is used, with a warning at 75% or once paid credits are spent.
- **A page you can share.** The counts and the lesson, without your prompts or project names.

## Try it

You need [Node](https://nodejs.org) 24 or later. There is nothing else to install.

1. `npm run demo` shows an example with made-up data.
2. `npm run setup` finds your AI tools and asks which are work or personal.
3. `npm run report` builds your page and opens it.

It was built and is used on a Mac. Windows and Linux support is new: the [automated tests](.github/workflows/test.yml) pass there with made-up logs. If a count looks wrong or a log isn't found, please [open an issue](https://github.com/michaewahl/ai-day-in-review/issues), without pasting your prompts.

Your first page has the numbers. The lesson and the other written parts need an AI agent.

## Use it with T3 Code

[T3 Code](https://github.com/pingdotgg/t3code) can run the report on a schedule and show it in a thread, where you can reply to it.

1. Run `npm run setup` once.
2. Add this folder to T3 Code as a project.
3. Start a thread and say: "Read daily-prompt.md, fill in this folder's path, and schedule it for weekdays at 5:30pm in one thread. Then run it now."

Without T3 Code, give [daily-prompt.md](daily-prompt.md) to any AI agent that can run commands on your computer.

## Reply to it

- **keep** saves the lesson to your playbook, which appears at the bottom of later reports.
- **another** swaps in a different lesson.
- If a reason is marked as a guess, reply with the real one and later reports will use it.

Replies work when an AI agent runs the report. By hand, use `node reply.mjs`.

## Share it

<img src="docs/share.png" alt="The share page: a general lesson, which AI models answered, and prompts per day." width="600">

`npm run share` makes a page with the counts, the models and the general part of the lesson. It leaves out your prompts, project names and plan limits. An AI wrote the lesson, so read it before you send the page. The page counts prompts, which says nothing about how good or useful the work was, so please don't use it to compare people.

## What it covers

- **Included:** Claude Code, Claude Cowork, Codex, and Gemini runs inside T3 Code.
- **Not included:** tools running inside WSL on Windows, claude.ai, chatgpt.com and gemini.google.com chats, phone apps, and prompts typed directly in the Antigravity app.
- **Plan limits** do count everything each login did, chats included. They are the last numbers Claude Code and Codex saved on this computer. A warning appears at 75%, or once paid credits are spent. Gemini saves no limits.

## Privacy

- Prompt text is left out of the data (titles and counts only) if the login is marked as work, or the folder or repo matches `workName`. The exception is your personal repos, under `githubUser`. If a work login writes your report and that's allowed where you work, set `"includeWorkText": true`.
- `out/` and every `*.local.json` file stay on your computer. Git ignores them, because they hold prompt text and settings.
- The code sends nothing anywhere. If an AI agent writes the lesson, it reads `out/data.json`, so that AI's provider sees the prompts in it.
- Work done on a personal login, in a folder that doesn't match `workName`, can't be recognized, so its text is included. Check your employer's rules before you use this for work.

## Settings

Setup writes `settings.local.json`. You can edit it:

| Setting | What it does |
|---|---|
| `workName` | A word that marks a folder, repo or email as work. `""` if you have no work use. |
| `githubUser` | Repos under this name count as personal. |
| `timeZone`, `reportTime` | Each report covers the time since the last weekday at this time. |
| `claude` | Each Claude Code login folder, marked `work` or `personal`. |
| `chatgpt`, `gemini` | `work` or `personal`. Remove one if you don't use it. |
| `cowork` | `true` to include Claude Cowork. |
| `rules` | Your own rules for choosing an AI, such as "Opus is the default". The report uses them to explain why. |

## Files

`collect.mjs` reads the logs and `limits.mjs` the plan limits, into `out/data.json`. An agent writes `out/notes.json` (format at the top of `render.mjs`). `render.mjs` builds the page. `reply.mjs` saves your replies. `open.mjs` opens the page. `npm test` checks that work text stays out, quotes are real, share pages hold nothing private, and a new user can get from setup to a first page.

The logs it reads aren't documented by the companies that make these tools, so an update to one of them can break a count. When a log can't be read, the page says so.

[MIT license](LICENSE). This is a personal project, not affiliated with T3 Code, Anthropic, OpenAI or Google.
