# Imports from other agent kits

Read during `setup` step 2 only when the project has one of the folders below. Each row maps a setting another kit left in the project to a `.nexus/project.yaml` value. Record the source as `detected` with `from: <file> <key>`. Values already saved in `.nexus/project.yaml` win over these. Each pack's own setup reads the rows for its own settings file.

## MoAI-ADK (`.moai/config/sections/`)

| File | Key | Setting | Mapping |
| --- | --- | --- | --- |
| `language.yaml` | `language.conversation_language` | `language.conversation` | as is (`ko`, `en`, …) |
| `language.yaml` | `language.documentation` | `language.docs` | as is |
| `language.yaml` | `language.git_commit_messages` | `language.commits` | as is |
| `language.yaml` | `language.code_comments` | `language.comments` | as is |
