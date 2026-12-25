# Specialty knowledge bases: build record

Written 2026-12-24 by `node scripts/specialty-kb/run.cjs record`. Counts come from the working files; cost is an estimate from token counts and the price table in `scripts/specialty-kb/build.ts`.

| Specialty | Leads | Sources read | Read in full text | Sources published from | Items | Criteria / pathway / questionnaire / test | Statements extracted | Removed by code | Supported, pass 1 | Supported, pass 2 | Statements published | Items held | Sources unfinished | Cost |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| neurologist | 50 | 64 | 30 | 64 | 137 | 40 / 34 / 15 / 48 | 1353 | 61 | 1303 | 1281 | 1281 | 0 | 0 | $19.04 |
| rheumatologist | 50 | 72 | 33 | 71 | 171 | 63 / 45 / 23 / 40 | 1429 | 97 | 1366 | 1323 | 1323 | 0 | 0 | $16.91 |
| cardiologist | 50 | 65 | 27 | 58 | 124 | 23 / 24 / 18 / 59 | 1187 | 111 | 1149 | 1064 | 1049 | 0 | 0 | $14.76 |
| immunologist | 50 | 59 | 31 | 57 | 155 | 45 / 49 / 15 / 46 | 1425 | 74 | 1381 | 1347 | 1345 | 0 | 0 | $17.60 |
| endocrinologist | 50 | 57 | 24 | 51 | 129 | 18 / 46 / 16 / 49 | 1077 | 62 | 1044 | 1004 | 1000 | 0 | 0 | $15.29 |
| gastroenterologist | 50 | 59 | 26 | 57 | 149 | 51 / 46 / 18 / 34 | 1241 | 59 | 1208 | 1179 | 1179 | 0 | 0 | $16.96 |
| geneticist | 50 | 62 | 28 | 60 | 131 | 34 / 45 / 18 / 34 | 1205 | 49 | 1182 | 1149 | 1138 | 0 | 0 | $16.28 |
| hematologist | 50 | 62 | 22 | 57 | 125 | 29 / 41 / 13 / 42 | 1099 | 67 | 1071 | 1025 | 1022 | 0 | 0 | $12.69 |
| psychiatrist | 50 | 57 | 28 | 56 | 112 | 40 / 25 / 18 / 29 | 1088 | 59 | 1051 | 1023 | 1021 | 0 | 0 | $15.28 |
| oncologist | 50 | 59 | 30 | 58 | 161 | 40 / 51 / 26 / 44 | 1477 | 86 | 1410 | 1386 | 1382 | 1 | 0 | $18.37 |
| pulmonologist | 50 | 66 | 31 | 62 | 144 | 43 / 36 / 15 / 50 | 1263 | 82 | 1211 | 1175 | 1175 | 0 | 0 | $18.01 |
| nephrologist | 50 | 59 | 27 | 55 | 127 | 24 / 40 / 29 / 34 | 1048 | 80 | 992 | 961 | 959 | 1 | 0 | $13.55 |
| ophthalmologist | 50 | 52 | 27 | 52 | 132 | 39 / 39 / 16 / 38 | 1138 | 76 | 1100 | 1053 | 1045 | 0 | 0 | $14.89 |
| dermatologist | 50 | 63 | 28 | 61 | 127 | 33 / 31 / 25 / 38 | 1030 | 60 | 1004 | 968 | 962 | 0 | 0 | $12.31 |
| **All 14** | 700 | 856 | 392 | 819 | 1924 | 522 / 552 / 265 / 585 | 17060 | 1023 | 16472 | 15938 | 15881 | 2 | 0 | $221.97 |

A statement is published only when the code check passed on both fetches of the text and both reviewers called it supported, so "statements published" is smaller than either "supported" column. "Items held" are items whose source a reviewer found replaced by a newer one. The general internist has no knowledge base.

## Repair pass

A statement that either reviewer rejected was rewritten once from the source, using the objection, then put through the code check and both reviewers again; it is published only if both now call it supported. An item whose title a reviewer rejected was given a new title and checked the same way. The two "supported" columns above count verdicts after this pass. A published item that still lacks statements its source gave says so to the specialist ("Left out in review").

| Specialty | Statements in dispute | Rewritten | Rewritten and confirmed by both | Titles rewritten | Titles confirmed by both | Published items marked incomplete | of which missing a criterion, threshold, item or scoring rule | Sources not yet repaired |
|---|---|---|---|---|---|---|---|---|
| neurologist | 140 | 139 | 129 | 13 | 13 | 31 | 10 | 0 |
| rheumatologist | 121 | 117 | 112 | 9 | 9 | 48 | 26 | 0 |
| cardiologist | 96 | 92 | 84 | 6 | 5 | 34 | 20 | 0 |
| immunologist | 141 | 139 | 135 | 13 | 13 | 34 | 19 | 0 |
| endocrinologist | 102 | 97 | 91 | 11 | 10 | 36 | 15 | 0 |
| gastroenterologist | 134 | 133 | 131 | 13 | 13 | 29 | 11 | 0 |
| geneticist | 113 | 111 | 106 | 13 | 12 | 28 | 10 | 0 |
| hematologist | 84 | 80 | 76 | 5 | 5 | 34 | 10 | 0 |
| psychiatrist | 139 | 137 | 131 | 11 | 11 | 37 | 12 | 0 |
| oncologist | 115 | 113 | 111 | 14 | 14 | 39 | 14 | 0 |
| pulmonologist | 105 | 102 | 99 | 14 | 14 | 32 | 13 | 0 |
| nephrologist | 94 | 89 | 87 | 4 | 4 | 40 | 19 | 0 |
| ophthalmologist | 103 | 103 | 94 | 17 | 16 | 31 | 11 | 0 |
| dermatologist | 81 | 80 | 79 | 9 | 8 | 34 | 12 | 0 |
| **All 14** | 1568 | 1532 | 1465 | 152 | 147 | 487 | 202 | 0 |
