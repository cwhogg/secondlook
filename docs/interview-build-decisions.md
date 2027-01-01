# Interview intake: decisions made during the build

Written for the owner to review after the build. Each item is a choice I made without asking, with the reason and how to change it. Nothing here is live until the branch `interview-intake` is committed and deployed.

## Waiting and time

1. **No seconds countdown.** Waiting screens show a count of real events ("3 of 5 ready") and the analysis shows whole minutes ("About 4 minutes left"). A specialist's turn varies and a full analysis has run from about 330 to 600 seconds, so a seconds timer would often be wrong. You had not answered this one. To change: `RoundWait` in `components/interview/parts.tsx`, `timeLeftLabel` in `lib/results/stage-timing.ts`.
2. **Rounds take about 10 seconds, not 40.** Measured on three made-up patients: panel choice 6 to 16 s, each round 9 to 12 s. The screen says "This usually takes about ten seconds."
3. **Time left is worked out from fixed medians**, measured on 2026-12-31 from the 40 most recent runs (specialists 111 s, criteria check 62 s, double-check 57 s, and so on). It is not recalculated from live data. Re-measure when a stage's model changes.
4. **Round 1 starts as soon as the panel is chosen**, while the visitor is still answering the opening questions. Answers given after that point reach round 2 and the written history, not round 1. This is what keeps the first wait short.

## Questions and answers

5. **Models.** The AI specialists' interview turn uses the same model as the analysis specialists (`gpt-6.3-astra`) at medium effort, with no outside look-ups. The first read and the question selector use `gpt-5.4-mini`. New roles are in `lib/models.ts`.
6. **One tailored opening question**, written by the fast model from the opening words. It is offered only if it arrives before the visitor finishes the fixed opening questions; otherwise it is skipped.
7. **A yes or no is written into the history as the patient's own sentence.** Each specialist supplies the sentence for "yes" and for "no" with its question ("My mouth is not dry."). This reads like a history the analysis was built for, instead of a list of questions and answers.
8. **"Not sure" is not a finding.** It goes on the "Still unknown" list and into the history only if the visitor typed something with it.
9. **How much it affects daily life travels as the severity number only.** Written as a sentence, the reader turned it into a finding of its own ("functional impairment").
10. **Urgent-care messages.** Six fixed categories with fixed wording. A specialist may tag a question so that a "yes" triggers one; typed words are matched against fixed patterns. Each category is shown once per interview. The patterns are deliberately broad ("I had chest pain years ago" also matches).

## Documents

11. **The existing uploader and readers are reused as they are.** A photo's description joins the history as text.
12. **A value the reader was unsure of is marked "hard to read"** in the list. There is no Yes / Fix control yet; correcting a value is done on "What we understood" by marking a row or typing in the box.
13. **Nothing is asked during the analysis wait**, so "+ Add documents" is not on that screen. It is on every interview screen and on the report.

## Agreement and consent

14. **The line under the first box covers both ways in:** "By pressing Start my case, or adding documents, you agree that AI models will read what you write and add here, and to our terms and privacy policy. SecondLook does not diagnose." You approved the wording without "or adding documents".
15. **The full consent reuses today's wording and version unchanged**, so the button on "What we understood" is labelled "Start my analysis" to match the sentence "By clicking Start my analysis, you confirm you are 18 or older…".

## "What we understood"

16. **Corrections are added to the history as notes** ("Correction: this is not right: …") and the history is read again. Rows cannot be edited in place.
17. **The same finding read twice is shown once** with both sources. Only the display is merged.
18. **Findings the visitor said they do not have are also given codes**, for display.
19. **Two things from the old Review step are not carried over:** the integrative-medicine on/off switch (it stays on unless the visitor turned it off before, and is still offered on the results) and the history notices.

## Analysis screen

20. **Two reporting additions to the analysis**, which change no result: each AI specialist's top three possibilities are sent when it finishes, and the ranking is sent when the double-check begins. Files: `lib/pipeline/orchestrator.ts`, `lib/types/pipeline.ts`.
21. **The reason given when the panel changes is built from fixed descriptions** of the two specialties ("your case points more toward the kidneys than toward joints…"). It is not written by a model from the visitor's answers.
22. **Look-ups are shown as counts** ("checked 7 references"), never the search terms.

## Storage, limits and records

23. **Interviews made outside the live site are stored apart** (`ivdev:` keys, kept one day), so development never mixes with visitors' interviews.
24. **Limits:** 8 interview starts per address per hour, 4 panel choices and 4 rounds per interview per hour. No bot check was added.
25. **One entry per uploaded file.** The reader can report a PDF twice, as text and as lab values. It is kept as one document, and when it has lab values its raw text is dropped, because the values travel as lab results.
26. **"Start a new analysis" now clears everything** from the previous case on the device, including the interview and the added notes.

## Site and wording

27. **The old form is unreachable, not deleted.** `/step-1` to `/step-5` forward to `/start` (a temporary redirect in `next.config.mjs`, so it can be undone). The old waiting-screen component is also left in the repository, unused.
28. **"Update my analysis" in the assistant** now goes through "What we understood" instead of the old Review screen.
29. **The questions offered after the result are still there.** The plan said they would go away for interview visitors. Removing them means changing the results pages, so I left them; they are optional for the visitor and may repeat an interview question.
30. **"About 10 minutes" is unchanged on the site.** The three real runs took about six minutes with answers given instantly; a person reading and answering about thirteen questions adds roughly three.
31. **The film is in the home page's top panel**, where the static example list was. It plays silently and loops, and waits for a press on play when the device asks for reduced motion. It was made from the click-through demo, not from the build, so one button reads "This is right. Start the analysis" where the build says "Start my analysis".
32. **Wording changed on:** the home page, How it works, Compare, Methodology, FAQ (buttons and two sentences), `llms.txt`, and the privacy policy. "AI specialists" is now used wherever the panel is meant; a plain "specialist" remains where a real doctor is meant.
33. **The results card "Questions about this report?" is now "Ask your AI specialists".**
34. **The floating Feedback button does not show on the interview and analysis screens**, because it sat on top of their footers. It still shows elsewhere, and "Was this useful?" is on the results.
35. **Visit-tracking step numbers were reused** (1 opening questions, 2 the AI specialists' questions, 3 documents, 4 what we understood, 5 consent). Days before 31 December keep their old meaning, though the labels in admin now show the new names.
36. **A page for reading interviews** is at `/admin/interviews`.

## Needs your attention before it goes live

- **The privacy policy's "Effective" date is unchanged** (December 25, 2026). I added the interview to sections 3 and 6 but did not move the date; set it to the day this ships.
- **Not evaluated.** Nothing yet measures the analysis on histories gathered by interview. The accuracy figures on the site were measured on full written case descriptions.
- **No bot check** on the interview routes, only the per-address limits.
- **An interview can only be resumed on the device it was started on.**
- **The walkthrough's answers were given by a simulated patient** (a model told the patient's full story and asked to answer only what was asked), not typed by a person.
- **Not built:** the "This question didn't make sense" link, the opt-in follow-up email, and a control for fixing a hard-to-read lab value in place.
