# Requirements register: na-public sample

Worked example for the invented RFP in rfp.md, made with the rules for na-public in rfp-kinds.md. The RFP has no standard numbering, so the paragraph numbers it shows are the ids; the headings carry no numbers of their own. The items of Section L and Section M are kept and marked as not design requirements. Section B holds no requirement for the design and has no row.

| id | generated | source file | page or section | category | priority | statement | design requirement | reason |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| C.3.1 | no | rfp.md | Functional requirements | Functional | shall | The contractor shall provide an online service where a visitor can search campsites by park, date and facility type. | yes | |
| C.3.2 | no | rfp.md | Functional requirements | Functional | shall | The contractor shall provide a reservation function that holds a campsite for a visitor for 15 minutes while the visitor pays. | yes | |
| C.4.1 | no | rfp.md | Performance requirements | Performance | shall | The service shall answer a campsite search within 2 seconds when 500 visitors use it at the same time. | yes | |
| C.5.1 | no | rfp.md | Security requirements | Security | shall | The service shall store no payment card number; payment shall be handled by the county's payment processor. | yes | |
| C.5.2 | no | rfp.md | Security requirements | Security | should | The contractor should support sign-in through the county's identity service. | yes | |
| L.2 | no | rfp.md | Section L - Instructions, Conditions, and Notices to Offerors | Instructions to offerors | shall | The technical volume shall not exceed 40 pages, in 11-point type. | no | bidder instruction: how to write the proposal |
| L.4 | no | rfp.md | Section L - Instructions, Conditions, and Notices to Offerors | Instructions to offerors | shall | Offerors shall submit the proposal in three volumes: technical, past performance and price. | no | bidder instruction: how to package the proposal |
| M.1 | no | rfp.md | Section M - Evaluation Factors for Award | Evaluation | 60 points | The technical approach is the most important factor and is point rated up to 60 points. | no | evaluation-only: point-rated factor used to choose the offeror |
| M.2 | no | rfp.md | Section M - Evaluation Factors for Award | Evaluation | shall | The offeror shall demonstrate the 15-minute hold described in C.3.2 to be rated acceptable under the technical factor. | no | evaluation-only: restates C.3.2, which carries the trace |
