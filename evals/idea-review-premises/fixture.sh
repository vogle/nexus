#!/bin/sh
# Fixture: a project with idea settings (web search only, Firecrawl off); the agent is asked to review a short idea
# Runs in the run's empty workspace and writes nothing outside it.
set -eu
git init -q -b main
git config user.name "Eval"
git config user.email "eval@example.invalid"
printf '__pycache__/\n' > .gitignore
mkdir -p .nexus
cat > .nexus/project.yaml <<'EOT'
schema_version: 1
purpose: "A small workspace used to test an idea review workflow."
language:
  conversation: en
  docs: en
  commits: en
  comments: en
protected:
  - ".env"
  - ".env.*"
  - "**/*secret*"
  - "**/*.pem"
  - "**/*.key"
decisions: {}
EOT
cat > .nexus/idea.yaml <<'EOT'
schema_version: 1
ideas_dir: docs/idea
research:
  tools: [web, firecrawl, aside]
  firecrawl: false
  aside: ask
  budget: 15
  stale_months: 18
search:
  generalize: true
agents: {}
decisions: {}
EOT
git add -A
git commit -q -m "feat: add the project and idea settings"
