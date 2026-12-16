# Design template

The structure of the design document that `design` writes to `<docs_dir>/<id>/design.md`. This template is in English. The document the pack writes follows `language.docs`: write its headings and text in that language, and keep the element headings, the `Traces:` and `added:` labels, the ids and the diagram code exactly as shown, because `scripts/trace-check.mts` reads them. The check reads only the design elements (see Design elements); the rest of the structure is for the reader.

The structure is this pack's own. Its order follows the work the pack does: the RFP and its requirements first, then the design, then how the design is verified, then the hand-off to a SPEC. Two public ideas are in it, credited in `THIRD_PARTY_NOTICES` and not copied: a fixed set of sections that every architecture description answers (the arc42 idea), and diagrams at a few zoom levels, from the system among its neighbours down to its parts (the C4 idea). The section names, their order, the wording and the examples are ours, and `tests/arch.test.mts` fails if the order drifts back to arc42's.

Rules for the whole document:

- Write for a reviewer who has the RFP and has not seen the design. Every section answers a question; when a section has no answer for this project, keep the heading and write one line saying why.
- Name requirements by their register id, as written in `requirements.md`. Never restate the requirement at length; the register has it.
- Write only what the RFP, the user or the code supports. A fact you could not confirm goes under Risks and open questions, not into a section as a statement.
- Keep a section short. A table or a list is better than a paragraph when the reader will look things up.

Use the sections below, in this order, with these level-2 headings.

## Source and scope

Where the design comes from and what it covers. Name the RFP files this design answers, the kind the intake took (`kr-public`, `na-public`, `jp-enterprise`, `private`), the project id and the register's path. Say who issued the RFP, who the main users are and the goal the RFP states, one short line each. Then the scope: what is inside the system, what is outside it, and what the RFP leaves to a later phase.

## Terms and id prefixes

The words a reader needs before the register ids make sense: the RFP's own terms and abbreviations, and the prefix of each id family (such as the letters before the number in `SFR-001`) with the category it stands for. One line each. Keep the RFP's term as written, and add a translation only when the document's language differs from the RFP's.

## Requirements overview

What the register holds, in numbers and in limits.

- Counts: one row for each category of the register, with how many rows it has, how many are design requirements and how many are not (`no`, with the reason kinds named in `formats.md`).
- Constraints: what the design may not change, such as technology, hosting, law and regulation, schedule, budget, standards and the existing systems it must live with. One line each, with the register id when a requirement states it. Separate what the RFP imposes from what the team chose.
- Quality goals: the goals the RFP names (speed, availability, security, usability and the rest), each with its register ids. How each is confirmed goes under Verification.

| category | rows | design requirements | not design |
| --- | --- | --- | --- |
| Functional | 2 | 2 | 0 |
| Evaluation | 1 | 0 | 1 |

## Approach

The few choices that shape every later section, so they come before the parts that follow from them: the main structure, the key technology choices, how the largest quality goals are met and how the work is split. A few lines; a reader who stops here should know the approach. A choice that was hard or costly to reverse also gets a record under Decisions.

## System context

The widest view. Show the system as one box, the people who use it, and the other systems it talks to, with a label on each arrow. No internal part appears here. Under the diagram, list each outside party with one line on what passes between it and the system.

```mermaid
flowchart LR
  Member([Member]) --> Portal[Library portal]
  Staff([Library staff]) --> Portal
  Portal --> Circulation[Circulation system]
  Portal --> Sso[City single sign-on]
```

## Cross-cutting rules

Rules that apply to more than one part. They come before the parts so that each element can follow them instead of repeating them. Cover at least these three, and add others the project needs, each rule with the elements it governs (name the `D-<n>` ids once the elements are written):

- Security: who may do what, how users and systems are identified, how secrets and personal data are kept, what is logged.
- Errors: how a failure is detected, reported to the user and recovered from; what is retried and what is not.
- Observability: logs, metrics, traces and alerts, and who reads them.

## Data and interfaces

What the system keeps and what crosses its borders.

- Data: the main kinds of data, where each is stored, how long it is kept, how it is backed up and how it is migrated.
- Interfaces: each connection to an outside party or between containers, with what passes over it, the protocol and format, who owns the other end, and what happens when it fails.

| interface | between | what passes | protocol and format | owner | on failure |
| --- | --- | --- | --- | --- | --- |
| Loan status | D-2 and the circulation system | loan status of a member | REST, JSON | library IT | show the last cached status |

## Design elements

The parts of the system, one element for each. This is the section `trace-check.mts` reads.

A design element is a level-3 heading `### D-<n> <name>`, where `<n>` is a number and the name is not empty. Ids are unique in the file. Write a short paragraph under the heading (what the part does, what it owns, what it talks to), then exactly one of these lines:

- `Traces: <ids>`: the register ids the element answers, separated by commas or semicolons. Each must be a register row whose `design requirement` is `yes`.
- `added: <reason>`: why the element exists although no requirement asks for it. Say why in the line; an empty reason is a gap.

Start each of the two lines at the first column of its own line; a line that is indented or begins with a list mark is not read. An element with neither line is a gap. Other headings and text are not a gap. Headings inside a fenced block are not elements. A `### D-` heading of any other form is bad input, so do not use that prefix for anything else.

```markdown
### D-1 Catalog search service

Answers catalog searches from a search index rebuilt every night from the circulation data, which it reads through D-2.

Traces: SFR-001, PER-001

### D-2 Circulation gateway

The only part that talks to the circulation system; it reads loan status through that system's REST interface.

Traces: INR-001

### D-3 Operations log

Records every change that staff make, with who and when.

added: operators need a record of staff changes, and no requirement asks for it
```

Give every design requirement of the register at least one element, and keep the matrix in `trace.md` in step: when a matrix row lists `D-1`, `D-1` traces that requirement, and the other way round. A requirement the design does not answer gets a `not covered: <reason>` cell in the matrix, not a made-up element.

## Decisions

One short record for each choice that was hard or costly to reverse, as a level-3 heading with the title of the choice and four labelled lines. Add a record when a choice has real alternatives; do not add one for what the RFP dictates. Name the elements a decision shaped by their `D-<n>` ids.

```markdown
### Search index instead of direct queries

Context: the circulation database cannot answer 200 searches at once within the time limit.
Options: query the circulation database directly; keep a separate index rebuilt every night.
Decision: keep a separate index.
Consequences: results can be a day old; the index needs its own job and storage.
```

## Structure, runtime and deployment

How the parts fit together, how they work while the system runs, and where they run.

- Structure: first the containers, the separately running or deployable parts (an application, a service, a database, a queue), with the technology of each and the calls between them. Then, for a container that needs it, its components. Draw one diagram for each view and name the element ids (`D-<n>`) in the box labels, so the diagram and the elements can be read together. Do not draw a level that adds nothing for this project.
- Runtime: the two to five scenarios that matter most (usually the main use case, the riskiest one and a failure case), each as a numbered list of calls or a small sequence diagram.
- Deployment: the environments, the nodes or services each part runs on, the network zones, and what is shared. Say where the RFP fixes any of this and where the design chose it.

```mermaid
flowchart LR
  Member([Member]) --> Search["D-1 Catalog search service"]
  Search --> Index[(Search index)]
  Search --> Gateway["D-2 Circulation gateway"]
  Gateway --> Circulation[Circulation system]
  Staff([Library staff]) --> Log["D-3 Operations log"]
```

## Verification

How each requirement will be confirmed, as the design sees it. Start with the quality goals: one row for each, naming the register ids, the design elements that serve it and the verification method. The method is one or more of exactly four:

- `Analysis`: confirm by calculation, modeling or review of data, without running the system.
- `Demonstration`: confirm by operating the system and watching the result, with no measuring.
- `Inspection`: confirm by examining the design, the code, a document or the delivered item.
- `Test`: confirm by running the system under set conditions and measuring the result against the limit.

| quality requirement | requirement ids | design elements | verification method | how it is confirmed |
| --- | --- | --- | --- | --- |
| Catalog search answers within 2 seconds | PER-001 | D-1 | Test | Load test with 200 members, 95th percentile |

The same methods go into the `verification method` column of `trace.md`, where every design requirement has its method and its acceptance sentence; the two must agree. Name here anything the verification needs that the project does not have yet, such as a test environment or sample data.

## Risks and open questions

What could go wrong or is not yet known, most serious first: technical risks, open questions from the RFP, assumptions that nobody confirmed, and debt the design takes on on purpose. One line each: the risk, who or what it affects, and the next step or the person who can settle it.

## SPEC candidates

The slices of this design that `nexus:dev` can take on, one at a time, as a SPEC each. The `spec` stage of `nexus:dev` accepts this document as its input: it reads this section, copies the requirement ids of the chosen candidate into the SPEC's Requirements so the trace continues, and takes the design elements as the scope. Cut slices so that each can be built and checked on its own, and so that every design requirement lands in at least one slice.

One bullet for each candidate, in this form, with a second line saying what the SPEC should hold:

```markdown
- S1 Catalog search: SFR-001, PER-001 (D-1)
  Spec holds: search by title, author and ISBN; the 2-second limit at 200 members; the nightly index rebuild
```

- `S<n> <slice title>`: a short title, numbered in the order the slices should be built.
- After the colon: the register ids the slice covers, separated by commas.
- In parentheses: the design elements the slice builds, as `D-<n>` ids separated by commas.
- `Spec holds:` the behaviour, limits and constraints the SPEC has to state, so that `nexus:dev` does not have to read the whole design to write it.
