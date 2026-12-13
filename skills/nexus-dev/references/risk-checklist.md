<!-- Modified from MoAI-ADK (Apache-2.0); see THIRD_PARTY_NOTICES. -->
<!-- Modified from ECC (MIT); see THIRD_PARTY_NOTICES. -->

# Risk checklist

Read in `spec` when you write `## Risks`, and in build and review when the changed code deletes, moves or overwrites files, records or branches when it runs. Answer from evidence (imports, calls, routes, schemas, configuration, `git grep`, tests), never from folder names or a guess; mark what you could not confirm as `unverified`.

## Before the change

Answer in order and put every answer that carries a risk into the SPEC's `## Risks`.

1. **Code.** Which entry points, callers, downstream consumers, generated files and compatibility layers does the change reach?
2. **Data.** Do schemas, migrations, stored records, serialized formats, caches or idempotency keys change? What happens to data written before the change?
3. **Interfaces.** Do APIs, messages, file formats, command-line options or settings change? Who consumes them and who provides them?
4. **Tests.** Which acceptance criteria and which existing tests prove the change, and which regression checks must still pass?
5. **Docs.** Which documents, decision records or examples describe what changes?
6. **Release.** In what order is it deployed, how long must old and new work side by side, how is it rolled back, and what can never be undone (deleted data, sent messages, published versions)? A change that deletes, moves, overwrites or migrates data or files, or changes a public interface, permissions or deployment without a rollback and a list of irreversible effects is not ready: leave a `[NEEDS CLARIFICATION]`.

## Delete, move or overwrite

For every place the change removes, moves or overwrites something the user owns, check each guard and name the test that makes it refuse.

1. **Every part of the path.** Refuse a link in any component, not only the last name: a linked parent can lead into another repository, where nothing is tracked and the code deletes it.
2. **Machine output in its NUL form.** Parse what git and other tools print with `-z` (or their NUL-separated option), and act only when exactly one record matches; a line break in a name must not make a second record.
3. **Nothing becomes unreachable.** Keep a branch or ref on every commit before removing the branch or worktree that holds it.
4. **Save the way back first.** Write the backup or record that lets the user undo before the removal; when saving fails, remove nothing.
5. **Leave what was just made.** An empty target, a new folder or a file another run is writing is not "unused": give it a minimum age and skip anything younger.
6. **Another owner's contents stay.** A nested repository (a `.git` folder or file), and anything this repository does not track as its own, is not yours to move or delete.
7. **Fail closed.** Input that cannot be read, a count over the limit or an answer that cannot be told apart from "none" means do nothing and say why.
8. **Break each guard on purpose.** A guard no test can break is untested: the builder removes it, sees a test fail, then puts it back (`references/test-design.md` item 9). A reviewer checks the build log for that evidence and never edits the code.
