// Topics for navigation guides: articles about the search for a diagnosis
// itself, not about one disease. The cron publishes one after every two
// disease posts (see pipeline.ts) until the list runs out. A topic is covered
// once a post carries its id in `guideTopic`.
export interface GuideTopic {
  id: string
  slug: string
  /** The question the guide answers, as a person would ask an assistant. */
  question: string
  /** What the guide should cover. Process and practical steps only. */
  brief: string
}

export const GUIDE_TOPICS: GuideTopic[] = [
  {
    id: "normal-tests-still-sick",
    slug: "normal-test-results-but-still-sick-what-to-do-next",
    question: "My test results are normal but I still feel sick. What should I do next?",
    brief:
      "Why normal results do not mean nothing is wrong; how to ask what was and was not tested; how to ask what the doctor is thinking and what would change the plan; when to ask for a referral; how to keep a record between visits.",
  },
  {
    id: "prepare-specialist-visit",
    slug: "how-to-prepare-for-a-specialist-appointment-without-a-diagnosis",
    question: "How do I prepare for a specialist appointment when I still have no diagnosis?",
    brief:
      "What to bring; a one-page summary; a symptom timeline; the three questions to open with; how to use limited appointment time; what to ask before leaving; what to do afterwards.",
  },
  {
    id: "symptom-timeline",
    slug: "how-to-write-a-symptom-timeline-for-your-doctor",
    question: "How do I write a symptom timeline my doctor will actually use?",
    brief:
      "What a timeline is and why doctors find it useful; what to include and leave out; how to date things you only roughly remember; how to note what makes symptoms better or worse; keeping it to one page; a simple layout.",
  },
  {
    id: "doctors-disagree",
    slug: "what-to-do-when-doctors-disagree-about-your-diagnosis",
    question: "What should I do when my doctors disagree about what is wrong?",
    brief:
      "Why specialists can reach different conclusions from the same history; how to ask each one what evidence would change their mind; getting records shared between them; asking one doctor to coordinate; when a second opinion helps.",
  },
  {
    id: "ask-for-referral",
    slug: "how-to-ask-for-a-referral-to-a-specialist",
    question: "How do I ask my doctor for a referral to a specialist?",
    brief:
      "How to raise it without confrontation; describing what is unexplained rather than naming a diagnosis; asking which specialty fits; what to do if the answer is no; following up on a referral that stalls.",
  },
  {
    id: "second-opinion",
    slug: "when-and-how-to-ask-for-a-second-opinion",
    question: "When should I ask for a second opinion, and how do I do it?",
    brief:
      "Situations where a second opinion is reasonable; how to tell your current doctor; what records to send ahead; how to brief the new doctor without steering them; what to do when the two opinions differ.",
  },
  {
    id: "symptoms-come-and-go",
    slug: "how-to-describe-symptoms-that-come-and-go",
    question: "How do I describe symptoms that come and go, especially when they are gone on the day of my appointment?",
    brief:
      "Recording episodes when they happen; photos and videos; what details matter (start, length, triggers, what it stopped you doing); asking whether a test can be timed to an episode; describing a typical episode and the worst one.",
  },
  {
    id: "ai-tool-before-visit",
    slug: "how-to-use-an-ai-symptom-tool-safely-before-a-doctor-visit",
    question: "How can I use an AI symptom tool safely before I see my doctor?",
    brief:
      "What such tools can and cannot do; treating the output as questions, not answers; what to share and what to keep private; how to bring a result to an appointment without putting the doctor on the defensive; warning signs that need care now, not a tool.",
  },
  {
    id: "long-search",
    slug: "how-to-keep-going-when-the-search-for-a-diagnosis-takes-years",
    question: "How do I keep going when the search for a diagnosis takes years?",
    brief:
      "Pacing the search; keeping records so each new doctor does not start from zero; finding others in the same position; looking after day-to-day function while the cause is unknown; when and how to restart after a pause.",
  },
  {
    id: "child-unexplained-symptoms",
    slug: "what-to-do-when-your-child-has-symptoms-no-one-can-explain",
    question: "What should I do when my child has symptoms no one can explain?",
    brief:
      "Keeping a record a pediatrician can use; videos of episodes; development and school observations; asking about a referral; coordinating several specialists; looking after the rest of the family during the search.",
  },
]
