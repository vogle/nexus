# Workbooks made by other software

Ten small workbooks from the test suite of calamine (https://github.com/tafia/calamine, MIT, commit 89850f2, taken
2026-12-17; see THIRD_PARTY_NOTICES and licenses/calamine-LICENSE). They are copied byte for byte. The reader of
`skills/nexus-arch/scripts/xlsx.mts` is held to them by `tests/xlsx-corpus.test.mts` (CSV, stdout lines and exit code of
`read`), and `tests/xlsx-oracle.test.mts` reads them with the Python reader that `xlsx.mts` replaced.

`<name>.expected/` is `read in.xlsx out.csv` as the old reader (`xlsx.py`, openpyxl, commit 29b3433) printed and wrote it,
except for the two files marked "by hand".

| File | Made by | What it holds | Expected |
| --- | --- | --- | --- |
| date_1904_extlst.xlsx | LibreOffice 7.3 | `date1904="true"` and an `x15:workbookPr` in `extLst` | old reader |
| date_1904.xlsx | LibreOffice 7.3 | the 1904 date system | old reader |
| date_east_asian.xlsx | LibreOffice 7.4 | numFmtId 27-36 and 50-58 on 45306, 0.5 and 45306.123456789 | by hand (see below) |
| has_x000D_.xlsx | Excel | a shared string `ABC_x000D_` and a line feed `DEF` | old reader |
| has_x000D_inline.xlsx | Excel | the same text as an inline string | old reader |
| inlineStr_cdata.xlsx | not named | inline strings whose text is CDATA | old reader |
| nonstandard-xml-ns-prefix.xlsx | not named | SpreadsheetML under unusual prefixes | old reader |
| renamed_workbook_part.xlsx | not named | the workbook part is `xl/workbook2.xml` | old reader |
| richtext-after-plain.xlsx | Excel | rich text runs after a plain `<t>` | old reader |
| strict_iso_paths.xlsx | Excel | a Strict OOXML workbook (purl.oclc.org names) | by hand (see below) |

Expected by hand, with the reason:

- `date_east_asian`: the old reader printed the serial numbers (45306, 0.5, 45306.123456789) because openpyxl does not
  treat the built-in East Asian formats as dates. This reader does, on purpose (1.3.2): the first 19 rows, numFmtId 27-36
  and 50-58, read as 2024-01-15T00:00:00, 12:00:00 and 2024-01-15T02:57:46.667000 (45306 is 2024-01-15 in the 1900 date
  system, 0.5 is noon, and .123456789 of a day is 2:57:46.666569, kept to the millisecond as the old reader kept
  every time). The other rows are the old reader's, unchanged.
- `strict_iso_paths`: the old reader exited 2 ("the workbook has no sheet") because openpyxl looks for the Transitional
  namespace only. This reader reads Strict files (since the TypeScript port, 1.3.0: it matches element names without their namespace). Its 76 rows were checked against a second, independent read of the
  same sheet (a standard-library zip and XML parse of the sheet part and the shared strings, 76 rows, identical).

What this reader does not do for these files: `_x000D_` stays as written (the old reader did not decode it either, see
`tests/xlsx-pitfalls.test.mts`), and dates before 1900-03-01 are read in the 1900 system with the leap-year error
(a Strict file with `dateCompatibility="0"` says it does not have it).
