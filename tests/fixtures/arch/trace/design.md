# Design: library portal sample

Invented sample for the trace-check tests.

## Source and scope

Members of a city library use a web portal to search the catalog, reserve books and see their loans. The portal sits beside the library's existing circulation system.

## System context

```mermaid
flowchart LR
  Member --> Portal
  Portal --> Circulation[Circulation system]
```

## Design elements

### D-1 Catalog search service

Answers catalog searches from a search index that is rebuilt every night from the circulation data.

Traces: SFR-001, PER-001

### D-2 Reservation service

Keeps the reservation queue for each title and tells a member when a copy is ready.

Traces: SFR-002

### D-3 Sign-in and access control

Delegates sign-in to the city's single sign-on service and keeps the member role in the session.

Traces: SER-001

### D-4 Circulation gateway

The only component that talks to the circulation system. It reads loan status through the REST interface and caches it for one minute.

Traces: INR-001

### D-5 Operations log

Records every change that library staff make, with who and when.

added: operators need a record of staff changes, and no requirement asks for it

## Decisions

### Search index instead of direct queries

Context: direct queries against the circulation database would not meet the response time at 200 members.
Options: query the circulation database directly; keep a separate index rebuilt every night.
Decision: keep a separate index.
Consequences: results can be a day old; the index needs its own job and storage.

## SPEC candidates

- S1 Catalog search: SFR-001, PER-001 (D-1)
  Spec holds: search by title, author and ISBN; the 2-second limit at 200 members; the nightly index rebuild
- S2 Reservations: SFR-002 (D-2)
  Spec holds: the reservation queue for each title; the notice to a member when a copy is ready
- S3 Sign-in and circulation link: SER-001, INR-001 (D-3, D-4)
  Spec holds: sign-in through the city's single sign-on with the member role kept in the session; loan status read from the circulation system and cached for one minute
