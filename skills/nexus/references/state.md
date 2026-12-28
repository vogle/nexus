# Session state

What a pack is doing in one Claude Code session, kept so the Nexus status line and `/nexus status` can show it. Every pack records it the same way with `scripts/state.mjs` in this skill's folder; the status line shows whatever pack wrote last, so a new pack needs no change here.

## Files

Under the project (the folder Claude Code was started in), in `.nexus/.local/state/`. `.nexus/.local/` ignores itself through its own `.gitignore`, so nothing in it is committed. The script refuses to write or delete there when `.nexus`, `.nexus/.local` or `.nexus/.local/state` is a symlink or a file, so a cloned repository cannot point it at a folder outside the project; it never follows a symlink at a state file or `.gitignore`, and it removes only old files with state file names. One pair per session: two terminals never see each other's work.

- `<session id>.json`, the state:

  | Key | Value |
  | --- | --- |
  | `pack` | the pack id (`dev`, `blog`) |
  | `stage` | the stage running now (`plan`, `build`, `draft`) |
  | `title` | the task in a few words, optional |
  | `progress` | `{done, total, unit}`, such as 2 of 5 `slices`, optional |
  | `checks` | `pass`, `fail` or `running`, optional |
  | `note` | one short phrase, optional, such as what the session waits for; the status line and the stage line above the prompt show it as written |
  | `branch`, `updated_at` | set by the script |

- `<session id>.line`, written with it for the status line, one value per line: the expiry (epoch seconds, 12 hours after the update), the branch, the check result, the pack and the stage (in capitals), the title, the progress text (`2/5 slices`) and the note. Icons and colors are added by `statusline.sh`, so they change without new state. The stage line of the plugin's agent progress mod (`hooks/progress/`, Claude Code only) reads the same file under the same expiry and branch conditions; like the status line, it draws the stage when the current branch cannot be read (a detached HEAD, or a session started in a subfolder of the repository). It is hidden in a project where the Nexus status line is installed, since both show the same values. The mod's second line, the agents running now, reads no state file and shows there too.

Pack and stage names, and the progress unit, are lowercase words (`[a-z][a-z0-9-]*`). Text is cut to one line, without control characters.

## Commands

A pack skill writes these in its `SKILL.md`, where Claude Code fills in `${CLAUDE_SKILL_DIR}`, `${CLAUDE_PROJECT_DIR}` and `${CLAUDE_SESSION_ID}` (it does not fill them in other files the skill reads). The core skill is reached as `${CLAUDE_SKILL_DIR}/../nexus/`, because a pack's entry skill and `nexus` are sibling folders in a plugin install and in an `npx skills` install alike. Codex fills in none of them: skip the commands there. `node` is always there for a pack installed with `npx skills`.

```
node "${CLAUDE_SKILL_DIR}/../nexus/scripts/state.mjs" set --project "${CLAUDE_PROJECT_DIR}" --session "${CLAUDE_SESSION_ID}" --pack <pack> --stage <stage> [--title '<text>'] [--done N --total M --unit <word>] [--checks pass|fail|running|none] [--note '<text>']
node ".../state.mjs" clear --project "${CLAUDE_PROJECT_DIR}" --session "${CLAUDE_SESSION_ID}" --pack <pack>
node ".../state.mjs" list --project "${CLAUDE_PROJECT_DIR}"
```

- A plugin install also passes `--data "${CLAUDE_PLUGIN_DATA}"` to `set`, `clear` and `install-statusline`; outside a plugin the shell turns it into an empty value, which means none.
- Which session `set`, `clear` and `show` use: the `CLAUDE_CODE_SESSION_ID` environment variable when it is set and a valid id, otherwise `--session` (then required; without either the command exits 2). Why: `${CLAUDE_SESSION_ID}` is filled in once, when the skill loads. After the conversation continues in a new session (resume, fork), the embedded id is the old one, so state would be written under it while the status line reads the live `session_id` from its input and shows nothing. Claude Code sets `CLAUDE_CODE_SESSION_ID` to the live id in the Bash tool's environment. It is not in the official documentation, so the script uses it only when present and falls back to `--session` otherwise; keep passing `--session`. Codex has neither, so the commands are skipped there. When both exist and differ, the environment id wins; `show` then adds `session_from: "env"` and the ignored value as `session_given` to its JSON. `set` and `clear` print nothing new.
- Always pass `--project`: without it the script uses the current folder, and it never reads the `CLAUDE_PROJECT_DIR` environment variable, which a shell can inherit from elsewhere.
- Quote text in single quotes (`'it'\''s'` for a `'`), so the shell does not expand `$` or backticks in it.
- Allow the exact prefix in the skill's `allowed-tools` (`Bash(node "${CLAUDE_SKILL_DIR}/../nexus/scripts/state.mjs" *)`); a rule with `..` matches as written, so Claude Code does not ask each time.
- Send each command as a parallel tool call next to a call the stage makes anyway, so recording costs no extra model round trip.
- `set` with the same pack and stage keeps the fields it is not given; a new stage keeps only `title`; another pack starts fresh. `--title ''` or `--note ''` removes the field, `--checks none` removes the result.
- `clear` with `--pack` removes the files only when that pack wrote them.
- `list` prints one JSON line per session, newest first, with `age_minutes`, and `this_session: true` on the row of the live session (`CLAUDE_CODE_SESSION_ID`, when set and valid).
- Files older than seven days are removed on the next `set`.

## Rules for a pack

1. `set` at the start of each stage, except `setup`, with the stage and the task as `title`.
2. `set` again when countable work moves (`--done`), and when checks finish (`--checks`).
3. `clear` when the work ends: after the last stage, or when the user drops it.
4. Never block or delay a stage for state: when the script or `node` is missing, or a command fails, go on and do not mention it unless the user asks.
5. Put nothing secret in `title` or `note`; they show on the screen.

## Status line (Claude Code)

`install-statusline` replaces `statusLine` in `.claude/settings.local.json` with a short `sh` command that:

1. runs the status line in effect before (local, project or user settings), unchanged, with the same input;
2. runs `scripts/statusline.sh`, which prints this session's line when it has not expired and the branch matches, and nothing otherwise. Each part has its own 256-color: icon and pack bold violet, stage bold sky blue, title light gray, progress amber, the check result green, red or yellow, the note dim gray, the ` · ` separators gray. A non-empty `NO_COLOR` turns all color off:

```
🧭 DEV · BUILD · Add payment retries · 2/5 slices · ✅        icons: emoji (default)
󰆌 DEV · BUILD · Add payment retries · 2/5 slices · 󰄬        icons: nerd
```

- Two icon sets, chosen with `install-statusline --icons emoji|nerd` and kept as `nexus_icons` in the command. `emoji` works in any terminal. `nerd` uses Nerd Font glyphs (md-compass_outline U+F018C; md-check U+F012C, md-close U+F0156 and md-timer_sand U+F051F); without a Nerd Font they show as boxes. `install-statusline` suggests `nerd` when the status line it wraps already draws Nerd Font glyphs (in its command or in the script file it names), and `emoji` otherwise. Run it again with the other `--icons` to switch.

- The added part is sourced into the same shell and starts no process but `date` (the branch comes from `.git/HEAD`): about 6 ms. Node runs only when a pack records state.
- The replaced setting is kept in the same command, in a `# nexus-wrap:` comment, so nothing else stores it. `uninstall-statusline` puts it back when it came from the same file, and otherwise removes the key so the project or user status line applies again.
- Under a plugin install, `install-statusline --data <plugin data folder>` copies `statusline.sh` there and the command points at the copy, because the plugin's own folder changes with every update. `set --data` replaces the copy whenever it differs from the script's own `statusline.sh`. The data folder is one per plugin, shared by every project: two projects on different plugin versions can replace each other's copy, and a line written in another format then shows nothing until the next `set` — never a wrong line. Without `--data` the command points at the skill's script.
- When the script (or its copy) is gone, the command runs the wrapped status line alone.
- When `.claude/settings.local.json` or the `.claude` folder is a symlink, the script writes the file it leads to and reports it as `settings_target`. If that file is outside the project, it refuses unless given `--allow-outside`, so a cloned repository cannot make it write to another settings file.
- `/nexus setup` step 9 installs and removes it. Under the Claude Code plugin it offers it only when the user asks.

## Commit attribution (Claude Code)

`attribution` reads or writes the `attribution` key of a project settings file, the text Claude Code adds to commits and pull requests ([settings reference](https://code.claude.com/docs/en/settings-reference.md)). It touches no other key.

```
node ".../state.mjs" attribution --project "${CLAUDE_PROJECT_DIR}"
node ".../state.mjs" attribution --project "${CLAUDE_PROJECT_DIR}" --mode off|custom|default [--commit '<text>'] [--pr '<text>'] [--scope local|project] [--dry-run] [--allow-outside]
```

- Without `--mode` it prints `current`, the key's value in the local, project and user settings (`null` where unset), and `legacy`, the deprecated `includeCoAuthoredBy` in the same files, which still hides the text when `false`. It writes nothing.
- `--mode off` writes `{"commit": "", "pr": "", "sessionUrl": false}`, the form older Claude Code versions also read (they skip a whole settings file that holds `attribution: false`).
- `--mode custom` writes only the texts given (`--commit`, `--pr`, or both); a text left out keeps Claude Code's default, and an empty one hides that text.
- `--mode default` removes the key from that file, so the remaining settings files, or Claude Code's default, apply again.
- `--scope local` (the default) writes `.claude/settings.local.json`; `--scope project` writes `.claude/settings.json`, which the team shares. The user settings are never written.
- A symlinked file or `.claude` folder is handled as for the status line: `settings_target`, and `--allow-outside` for a file outside the project. When any of the three settings files is not a JSON object, it writes nothing and exits 1, even when that file is not the one it would write.
- `/nexus setup` step 10 runs it.
