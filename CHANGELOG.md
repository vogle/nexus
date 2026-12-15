# Changelog

## 1.0.0 — 2026-12-15

The first public release. Nexus is one plugin for Claude Code and Codex: a hub skill and four workflow packs that hand their work to each other through documents.

```
idea (brief) → arch (design and trace) → dev (SPEC and code) → qa (test report)
```

### Packs

- **core** (`/nexus`): the settings every pack shares (purpose, languages, protected paths), the Nexus output style, the status line, writing rules for Korean, Japanese and English with `prose-check`, and a guard hook for protected paths.
- **dev** (`/nexus:dev`): setup, plan, spec, build, review and finish for a code change. It sizes the change first, asks for two approvals (the plan and the commit), builds test-first through agents, and has the change reviewed by an agent that did not write it.
- **arch** (`/nexus:arch`): turns an awarded project's RFP (PDF, DOCX, Excel) or an approved idea brief into a requirements register, a design document and a traceability matrix, checked by `trace-check`, and exports them to DOCX and Excel.
- **qa** (`/nexus:qa`): plans browser test scenarios from a SPEC, an arch matrix or a description, runs them after approval with Aside, agent-browser or Playwright, and writes a report with evidence. It visits only the allowed hosts, never types passwords and asks before risky steps. Chrome DevTools MCP adds performance traces when it is set up with its privacy flags.
- **idea** (`/nexus:idea`): reviews an idea's premises with the user, researches its open questions with sourced evidence, and writes an idea brief checked by `brief-check`.

### Agents

The plugin ships the agents of every pack: `dev-researcher`, `dev-slicer`, `dev-builder`, `dev-documenter`, `dev-reviewer`, `dev-finisher`, `arch-reviewer`, `qa-reviewer`, `idea-researcher` and `idea-reviewer`.

### Install

```
/plugin marketplace add vogle/nexus
/plugin install nexus@vogle
```

Codex: `codex plugin marketplace add vogle/nexus`, then `codex plugin add nexus@vogle`. Skill folders also work: `npx skills add vogle/nexus --skill nexus nexus:dev nexus:arch nexus:qa nexus:idea -a claude-code -a codex`.

Before 1.0.0 the plugin was developed in private as versions 0.x.
