# Specialty knowledge bases: build record

Written 2026-12-14 by `node scripts/specialty-kb/run.cjs record`. Counts come from the working files; cost is an estimate from token counts and the price table in `scripts/specialty-kb/build.ts`.

| Specialty | Leads | Sources read | Read in full text | Sources published from | Items | Criteria / pathway / questionnaire / test | Statements extracted | Removed by code | Supported, pass 1 | Supported, pass 2 | Statements published | Items held | Sources unfinished | Cost |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| neurologist | 50 | 64 | 30 | 60 | 124 | 38 / 30 / 14 / 42 | 1353 | 61 | 1285 | 1153 | 1078 | 0 | 0 | $12.87 |
| rheumatologist | 50 | 72 | 33 | 70 | 162 | 62 / 41 / 21 / 38 | 1429 | 97 | 1353 | 1215 | 1147 | 0 | 0 | $11.75 |
| cardiologist | 50 | 65 | 27 | 57 | 119 | 20 / 23 / 18 / 58 | 1187 | 111 | 1138 | 982 | 948 | 0 | 0 | $10.31 |
| immunologist | 50 | 59 | 31 | 54 | 141 | 38 / 46 / 14 / 43 | 1425 | 74 | 1364 | 1214 | 1089 | 0 | 0 | $11.84 |
| endocrinologist | 50 | 57 | 24 | 48 | 119 | 14 / 46 / 16 / 43 | 1077 | 62 | 1039 | 913 | 865 | 0 | 0 | $9.91 |
| gastroenterologist | 50 | 59 | 26 | 55 | 136 | 45 / 42 / 18 / 31 | 1241 | 59 | 1193 | 1049 | 946 | 0 | 0 | $11.09 |
| geneticist | 50 | 62 | 28 | 57 | 119 | 32 / 39 / 18 / 30 | 1205 | 49 | 1171 | 1045 | 950 | 0 | 0 | $10.60 |
| hematologist | 50 | 62 | 22 | 55 | 119 | 26 / 38 / 13 / 42 | 1099 | 67 | 1063 | 950 | 915 | 0 | 0 | $9.13 |
| psychiatrist | 50 | 57 | 28 | 53 | 101 | 36 / 21 / 17 / 27 | 1088 | 59 | 1039 | 893 | 805 | 0 | 0 | $9.80 |
| oncologist | 50 | 59 | 30 | 56 | 147 | 36 / 44 / 26 / 41 | 1477 | 86 | 1398 | 1277 | 1107 | 1 | 0 | $12.20 |
| pulmonologist | 50 | 66 | 31 | 58 | 128 | 40 / 28 / 14 / 46 | 1263 | 82 | 1199 | 1080 | 972 | 0 | 0 | $11.90 |
| nephrologist | 50 | 59 | 27 | 55 | 123 | 23 / 38 / 29 / 33 | 1048 | 80 | 982 | 877 | 837 | 1 | 0 | $9.26 |
| ophthalmologist | 50 | 52 | 27 | 50 | 116 | 34 / 34 / 15 / 33 | 1138 | 76 | 1096 | 959 | 828 | 0 | 0 | $9.84 |
| dermatologist | 50 | 63 | 28 | 59 | 119 | 28 / 30 / 24 / 37 | 1030 | 60 | 998 | 889 | 841 | 0 | 0 | $8.90 |
| **All 14** | 700 | 856 | 392 | 787 | 1773 | 472 / 500 / 257 / 544 | 17060 | 1023 | 16318 | 14496 | 13328 | 2 | 0 | $149.40 |

A statement is published only when the code check passed on both fetches of the text and both reviewers called it supported, so "statements published" is smaller than either "supported" column. "Items held" are items whose source a reviewer found replaced by a newer one. The general internist has no knowledge base.
