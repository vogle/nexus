# RFP kinds

How `intake` reads an RFP, by kind. The design document has one structure for every kind; what changes with the kind is where the requirements are, how their ids read, and which parts of the RFP are not about the design. Four kinds: `kr-public`, `na-public`, `jp-enterprise`, `private`. The register's columns and rules are in `formats.md`.

## Choosing the kind

- Read the first pages of every RFP file, and the headings of the rest, and match them against each kind's detection signs below.
- Tell the user which kind you took and which signs showed it, then let them confirm or pick another. Do not read further before they have.
- One kind covers the whole set of files for one project. When the files point to two kinds, ask which one the requirements follow.
- The signs are what usually shows; none is required. When no kind clearly fits, offer `private`, which assumes the least.

## Rules for every kind

- Take every requirement of the RFP into the register, in document order, one row each. The evaluation-only and bidder instruction items go in too, marked `no` with the reason (`formats.md`).
- Keep the RFP's own id exactly as written: its prefix, zeros, dots and case. Never renumber, merge or reorder ids.
- When no id is given, generate `R-<n>` in document order, set `generated` to `yes`, and skip any number an RFP id already uses.
- Copy the statement as written, in the RFP's language. The category and the priority are also as the RFP gives them.
- A section is marked not-design by its heading. Everything under that heading, down to the next heading of the same or a higher level, is `no`. A requirement-like sentence in such a section is still a row, and still `no`.
- A mandatory criterion or a score that restates a requirement stays `no`; its reason names the requirement it restates, which carries the trace.
- When the same id appears twice with different text, do not choose: show both to the user and ask which one holds.
- Page or section: the page number and the section number together when the file has pages; the section heading's own words when it has none.

## kr-public

- **Detection signs**: Korean text; a 제안요청서 issued by a public body (often published on 나라장터); a chapter of detailed requirements with a requirements list and one table per requirement; ids made of a three-letter code and a number such as `SFR-001`; chapters named 제안서 작성 요령 and 제안서 평가.
- **Requirements are in**: the requirements chapter (제안요청 내용 or 요구사항 상세) and its appendix tables. The classes follow the NIA guide for staged project management of public information projects (공공정보화사업 단계별 사업관리 가이드): 시스템 장비 구성 (`ECR`), 기능 (`SFR`), 성능 (`PER`), 인터페이스 (`INR`), 데이터 (`DAR`), 테스트 (`TER`), 보안 (`SER`), 품질 (`QUR`), 제약사항 (`COR`), 프로젝트 관리 (`PMR`) and 프로젝트 지원 (`PSR`). Each requirement is a table with the fields 요구사항 분류, 고유번호, 명칭, 정의, 세부내용, 산출정보, 관련 요구사항 and 출처.
- **Id pattern**: `(?<![A-Za-z0-9-])(?:[A-Z]{2,5}-)?(?:ECR|SFR|PER|INR|DAR|TER|SER|QUR|COR|PMR|PSR)-\d{2,4}(?![0-9])`. The code may follow an agency prefix. Example ids: `SFR-001`, `OF-ECR-002`.
- **Priority words**: `필수`, `선택`, and an importance grade `상`, `중`, `하` where the table gives one. The words `선택` and `상`, `중`, `하` are common in practice, not from an official source; the NIA guide was not found to define them. Keep the word as written. Many tables give none; then the cell stays empty.
- **Not-design markers**: matched in a heading, ignoring case.
  - `제안서 작성 요령`: how to write and submit the proposal, such as the page limit, the paper size, the binding and the number of copies.
  - `제안서 평가`: the evaluation items and the points for each, and how the winner is chosen.
  - `입찰 참가 자격`: who may bid, such as registration, licences and past work.
- **Notes**: 요구사항 분류 goes to `category`, 고유번호 to `id`. Copy 명칭, 정의 and 세부내용 into `statement` in that order, and keep 산출정보 and 관련 요구사항 there when they matter, since the register has no column for them. 출처 says where the requirement came from; it does not replace `source file` and `page or section`. PMR and PSR items describe how the project is run, not the system; keep them in the register and let the user confirm at approval whether the design answers them. The 제안서 작성 요령 and 제안서 평가 chapters usually carry no ids, so their items get generated `R-<n>` ids. The audit of a public project checks that each requirement reached the design through a traceability table, which is why the ids must survive unchanged.

## na-public

- **Detection signs**: English (or Canadian French); a solicitation or Request for Proposals from a government body; the uniform contract format with lettered Sections A to M, or a Canadian RFP in numbered Parts 1 to 7; a Statement of Work (SOW), Performance Work Statement (PWS) or Statement of Objectives (SOO); the words offeror or bidder; clauses with `shall`.
- **Requirements are in**: for a US federal solicitation, Section C (description, specifications or SOW/PWS), under the uniform contract format of FAR 15.204, plus the attachments Section C names. For a Canadian PSPC solicitation, Part 7 (the resulting contract clauses) and the Statement of Work annex. Section L (instructions, conditions and notices to offerors) and Section M (evaluation factors for award) do not carry requirements for the design. When the RFP has a SOO and asks the offeror to write the PWS, the requirements to trace are those of the offeror's own PWS: read the SOO for the objectives and register the PWS items once they exist.
- **Id pattern**: `(?<![A-Za-z0-9.])(?:[CLM]\.\d+(?:\.\d+)*|SOW \d+(?:\.\d+)+|[MR]\d+)(?![A-Za-z0-9])`. There is no standard numbering: the id is the section or paragraph number the RFP shows, so keep it as written. The `M1` and `R1` form for a mandatory or rated criterion of a PSPC RFP is common in practice, not from an official source; no official convention was found, so the pattern only helps to find such ids. Example ids: `C.3.1`, `L.2`, `SOW 4.2`, `M1`.
- **Priority words**: `shall` and `must` (mandatory), `should` (desired), `may` (optional); in evaluation text `mandatory` and `point-rated`. Write the word as it stands in the sentence.
- **Not-design markers**: matched in a heading, ignoring case.
  - `Section L`: instructions, conditions and notices to offerors, such as page limits, volumes and the due date.
  - `Section M`: evaluation factors for award, such as the technical, past performance and price factors and their order.
  - `Part 4`: in a PSPC RFP, the evaluation procedures and basis of selection, which hold the mandatory pass or fail criteria and the point-rated criteria.
- **Notes**: Parts 2 and 3 of a PSPC RFP usually give the bidder instructions and the bid preparation instructions; treat them as `Section L`. This is common in practice, not from an official source, so check the headings of the RFP in hand before you rely on it. A mandatory criterion in Part 4 that restates an SOW item is `no`, and its reason names that SOW item. Use the section number the SOW gives as the id; when the SOW has no numbers, use the heading path as the page or section and generate `R-<n>`.

## jp-enterprise

- **Detection signs**: Japanese text; a 提案依頼書 (RFP) from a company, often with a 要件定義 or 機能要件 and 非機能要件 section; a requirements list in Excel attached as 別紙; ids such as `F-001` and `N-001`; the words 必須, 希望 and 将来.
- **Requirements are in**: the 機能要件 and 非機能要件 sections, or the Excel list that holds them. There is no standard form. For 非機能要件, many RFPs use the six categories of the IPA 非機能要求グレード as headings: 可用性, 性能・拡張性, 運用・保守性, 移行性, セキュリティ and システム環境・エコロジー. Use them as category names only, as the RFP gives them; do not add requirements from the grade tables.
- **Id pattern**: `(?<![A-Za-z0-9-])(?:NFR|FR|F|N)-\d{2,4}(?![0-9])`. This is the common shape, not a standard; keep whatever the RFP uses. Example ids: `F-001`, `N-012`.
- **Priority words**: `必須` (must), `希望` (wanted), `将来` (future).
- **Not-design markers**: matched in a heading, ignoring case.
  - `提案書作成要領`: how to write the proposal, such as the layout, the language and the number of pages.
  - `評価基準`: the evaluation items and the points for each.
  - `提出方法`: where, when and how the proposal is submitted.
- **Notes**: a `将来` item is a requirement for a later phase. Keep it with `yes` unless the user says otherwise at approval, and let the matrix say `not covered: future phase` when the design leaves it out. The Excel list is read with `xlsx.mts read`, which reads every sheet of the workbook; one sheet row is one register row, and the sheet name goes into `page or section`.

## private

- **Detection signs**: none of the above; a company or a person sends a brief, a request for quotation, a mail, a slide deck or a few pages of needs; no id column and no standard chapters; sometimes a section on how to answer and how the choice will be made.
- **Requirements are in**: wherever the issuer states what the system must do or be: a list, a table, a section called scope or needs, or plain paragraphs. Split paragraphs into one requirement per statement. Items that only describe the background or the company are not requirements and do not become rows.
- **Id pattern**: `(?<![A-Za-z0-9-])(?:REQ|FR|NFR|UC|US)-\d{1,4}(?![0-9])`. These are the shapes issuers use most, not a standard; keep whatever the issuer wrote. When the issuer gave no id, use the generated `R-<n>` with `generated` set to `yes`. Example ids: `REQ-12`, `FR-3`.
- **Priority words**: `Must`, `Should`, `Could`, `Won't`, or whatever words the issuer uses. Keep them as written, and leave the cell empty when none is given.
- **Not-design markers**: matched in a heading, ignoring case.
  - `How to respond`: the format, length, language and deadline of the answer.
  - `Selection criteria`: how the issuer will choose among the answers.
  - `Evaluation criteria`: the scoring or the weighing of the answers.
- **Notes**: number the generated ids in document order from `R-1`, and never reuse a number an issuer id contains. When only some items carry issuer ids, keep those and generate ids for the rest. A brief with no section structure has no `page or section` to copy: give the page, the paragraph number or the first words of the paragraph, and say which in the cell. Ask the user to confirm the split of paragraphs into requirements at approval, since there is no id to anchor it.
