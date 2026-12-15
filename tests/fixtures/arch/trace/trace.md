# Traceability matrix: library portal sample

Design requirements only. The register holds the other rows.

| requirement id | source | statement summary | priority | design elements | verification method | acceptance | status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| SFR-001 | rfp-sample.pdf p.12, 3.1.1 | Search the catalog by title, author or ISBN | Must | D-1 | Test | A search for an author in the sample catalog returns that author's books | designed |
| SFR-002 | rfp-sample.pdf p.12, 3.1.2 | Reserve a book that is on loan | Must | D-2 | Test | A reservation on a loaned book joins the queue for that title | designed |
| PER-001 | rfp-sample.pdf p.15, 3.3.1 | Search answers within 2 seconds at 200 members | Must | D-1 | Test | A load test with 200 members shows a 95th percentile under 2 seconds | designed |
| SER-001 | rfp-sample.pdf p.16, 3.4.1 | Sign in with the city's single sign-on | Must | D-3 | Inspection | The sign-in page hands over to the single sign-on service and keeps no password | designed |
| INR-001 | rfp-sample.pdf p.17, 3.5.1 | Read loan status from the circulation system | Should | D-4 | Demonstration | A member's loans on the portal match the circulation system | designed |
| COR-001 | rfp-sample.pdf p.18, 3.6.1 | Host inside the country | Must | not covered: hosting is set by the customer's cloud contract, outside this design | Inspection | The hosting contract names a domestic region | open |
