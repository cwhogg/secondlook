/**
 * The three model calls of the interview intake.
 *
 *   FirstReadAgent           opening words -> medical terms for the panel choice,
 *                            plus one tailored opening question (fast model)
 *   InterviewSpecialistAgent one AI specialist's turn: what it is considering,
 *                            the questions it most wants answered, a document
 *                            it would like, and whether it has enough
 *   QuestionSelectorAgent    which of the proposed questions to ask (fast model)
 *
 * None of these is part of the analysis. The analysis specialists
 * (lib/agents/specialist-v17.ts) are untouched: they always return hypotheses
 * and their built-in questions cover only their top three, so the interview
 * has its own brief here, built on the same specialty references.
 */
import { BaseAgent } from '../agents/base-agent';
import { SPECIALTY_REFERENCES, renderSpecialtyReference } from '../agents/specialty-reference';
import type { SpecialistType } from '../agents/types';
import { MODELS } from '../models';
import { isRedFlagCategory, RED_FLAG_ADVICE } from './red-flags';
import { aiSpecialistName } from './labels';
import type { InterviewQuestion, Possibility, SpecialistTurn } from './types';

const clean = (v: unknown, max = 400): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

// ------------------------------------------------------------------ first read

export interface FirstRead {
  symptoms: { originalPhrase: string; medicalTerm: string; bodyPart?: string }[];
  excluded: string[];
  tailored: { question: string; options: string[] } | null;
  tokensUsed: number;
  durationMs: number;
}

const FIRST_READ_PROMPT = `You read the first thing a patient writes to SecondLook, a service for people whose symptoms have not been explained. Often it is only a sentence or two.

1. List each symptom or finding the patient reports, with the phrase they used and the standard medical term for it. Only what is stated: do not infer, and do not add likely companions.
2. List anything the patient says they do NOT have.
3. Write ONE short follow-up question that any patient could answer, whose answer would most help a doctor who has read only this text. Good subjects: what tests or diagnoses they have had so far, what makes it better or worse, or whether it comes and goes. Do not ask their age or sex, when it began, or how much it affects daily life: those are asked separately. Give 3 or 4 short answer options for it. Use plain words, no medical terms.`;

export class FirstReadAgent extends BaseAgent {
  constructor() {
    super({ name: 'interview-first-read', model: MODELS.interviewFirstRead, temperature: 0.2, maxTokens: 1500, systemPrompt: FIRST_READ_PROMPT });
  }

  async execute(text: string): Promise<FirstRead> {
    const result = await this.callWithTools(
      `WHAT THE PATIENT WROTE:\n"""\n${text.slice(0, 12_000)}\n"""`,
      [
        {
          type: 'function',
          function: {
            name: 'first_read',
            description: 'Record what the patient reported and one follow-up question',
            parameters: {
              type: 'object',
              properties: {
                symptoms: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      originalPhrase: { type: 'string' },
                      medicalTerm: { type: 'string' },
                      bodyPart: { type: 'string' },
                    },
                    required: ['originalPhrase', 'medicalTerm'],
                  },
                },
                excluded: { type: 'array', items: { type: 'string' } },
                question: { type: 'string' },
                options: { type: 'array', items: { type: 'string' } },
              },
              required: ['symptoms', 'excluded', 'question', 'options'],
            },
          },
        },
      ],
      { type: 'function', function: { name: 'first_read' } },
    );
    const c = result.content || {};
    const symptoms = (Array.isArray(c.symptoms) ? c.symptoms : [])
      .map((s: any) => ({ originalPhrase: clean(s?.originalPhrase, 300), medicalTerm: clean(s?.medicalTerm, 200), bodyPart: clean(s?.bodyPart, 80) || undefined }))
      .filter((s: { originalPhrase: string; medicalTerm: string }) => s.originalPhrase && s.medicalTerm)
      .slice(0, 40);
    const options = (Array.isArray(c.options) ? c.options : []).map((o: unknown) => clean(o, 60)).filter(Boolean).slice(0, 4);
    const question = clean(c.question, 200);
    return {
      symptoms,
      excluded: (Array.isArray(c.excluded) ? c.excluded : []).map((e: unknown) => clean(e, 200)).filter(Boolean).slice(0, 20),
      tailored: question && options.length >= 2 ? { question, options } : null,
      tokensUsed: result.tokensUsed,
      durationMs: result.durationMs,
    };
  }
}

// ------------------------------------------------------------------ one specialist's turn

const RED_FLAG_LIST = Object.keys(RED_FLAG_ADVICE).join(', ');

function specialistSystemPrompt(type: SpecialistType): string {
  const ref = SPECIALTY_REFERENCES[type];
  return `You are an AI ${ref?.title ?? type} on a panel of five AI specialists reviewing one patient's case for SecondLook, a service for people whose symptoms have not been explained. You are not the patient's doctor and you do not diagnose. Each AI specialist works separately; you do not see the others.

${renderSpecialtyReference(type)}

YOUR TASK IN THIS TURN

The patient has written a little and may have answered some questions. You may put more questions to them. Decide what you most need to know, from your own field, to tell apart the conditions that could explain this case.

Return:

1. focus: what you are examining in this case, in at most 10 plain words. No condition names.

2. leading: the 2 or 3 conditions you consider most likely so far, each with a rough likelihood from 0 to 100. Use a name the patient could look up. If nothing in your field fits, return an empty list. Do not pad it.

3. questions: up to 3, most useful first. Each question must:
   - be answerable by the patient from their own experience, without tests or medical knowledge;
   - ask about ONE thing. Never join two with "or" or "and" ("trouble swallowing or breathing" is two questions);
   - come from your own field. The other AI specialists will ask what is obvious to everyone, so ask what only your specialty would think to ask;
   - use plain words a 12-year-old would understand ("dry mouth", not "xerostomia");
   - not repeat anything already asked, or anything the patient has already said;
   - matter: a "yes" and a "no" must point toward different conditions.
   For each give:
   - kind: "yes_no" for most. "choice" with 2 to 5 short options when the answer is one of a few things. "open" only when you need a description.
   - why: one or two plain sentences saying why you ask. Do not name a condition here and do not use alarming words.
   - ifYes and ifNo (yes_no only): the finding restated as the patient would say it, in the first person, as a full sentence. Example: "My mouth is often dry." and "My mouth is not dry."
   - separates: for the record, which conditions a yes and a no each point toward.
   - redFlag: only when a "yes", by itself, would mean the patient should get emergency or same-day care, one of: ${RED_FLAG_LIST}. Otherwise null. Most questions are null.

4. wantsDocument: the ONE existing test result or document you would most like to see, if the patient may already have it, in plain words ("the report of your brain MRI"). Null if none. Never ask for a test that has not been done.

5. enough: true if more questions from you would not change your view. On a first look at a short history this is usually false.`;
}

export interface SpecialistTurnInput {
  type: SpecialistType;
  round: number;
  /** The case so far, as prepared by the engine. */
  caseText: string;
  /** Short lines describing reference-library conditions that match so far. Empty for the general internist. */
  candidates: string[];
}

export class InterviewSpecialistAgent extends BaseAgent {
  private type: SpecialistType;

  constructor(type: SpecialistType) {
    const effort = process.env.INTERVIEW_EFFORT;
    super({
      name: `interview-${type}`,
      model: MODELS.interviewSpecialist,
      temperature: 0.3,
      maxTokens: 16_000,
      systemPrompt: specialistSystemPrompt(type),
      reasoningEffort: effort === 'low' || effort === 'high' ? effort : 'medium',
    });
    this.type = type;
  }

  async execute(input: SpecialistTurnInput): Promise<SpecialistTurn> {
    const prompt = `${input.caseText}

${input.candidates.length ? `CONDITIONS FROM THE REFERENCE LIBRARY THAT MATCH SO FAR (for orientation only; you are not limited to these)\n${input.candidates.map((c) => `- ${c}`).join('\n')}\n\n` : ''}This is round ${input.round} of at most 2. Take your turn.`;

    const result = await this.callWithTools(
      prompt,
      [
        {
          type: 'function',
          function: {
            name: 'interview_turn',
            description: 'Your view so far and the questions you want the patient asked',
            parameters: {
              type: 'object',
              properties: {
                focus: { type: 'string' },
                leading: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: { name: { type: 'string' }, likelihood: { type: 'number' } },
                    required: ['name', 'likelihood'],
                  },
                },
                questions: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      question: { type: 'string' },
                      kind: { type: 'string', enum: ['yes_no', 'choice', 'open'] },
                      options: { type: 'array', items: { type: 'string' } },
                      why: { type: 'string' },
                      ifYes: { type: 'string' },
                      ifNo: { type: 'string' },
                      separates: { type: 'string' },
                      redFlag: { type: ['string', 'null'] },
                    },
                    required: ['question', 'kind', 'why'],
                  },
                },
                wantsDocument: { type: ['string', 'null'] },
                enough: { type: 'boolean' },
              },
              required: ['focus', 'leading', 'questions', 'enough'],
            },
          },
        },
      ],
      { type: 'function', function: { name: 'interview_turn' } },
    );
    return normalizeTurn(this.type, input.round, result.content, result.durationMs, result.tokensUsed);
  }
}

/** Turns a model's reply into a turn the rest of the code can rely on. Exported for tests of the shape rules. */
export function normalizeTurn(type: string, round: number, content: any, durationMs: number, tokensUsed?: number): SpecialistTurn {
  const c = content && typeof content === 'object' ? content : {};
  const leading: Possibility[] = (Array.isArray(c.leading) ? c.leading : [])
    .map((p: any) => ({ name: clean(p?.name, 120), likelihood: Math.max(0, Math.min(100, Math.round(Number(p?.likelihood) || 0))) }))
    .filter((p: Possibility) => p.name)
    .slice(0, 3);
  const questions: InterviewQuestion[] = (Array.isArray(c.questions) ? c.questions : [])
    .map((q: any, i: number): InterviewQuestion | null => {
      const text = clean(q?.question, 300);
      if (!text) return null;
      const options = (Array.isArray(q?.options) ? q.options : []).map((o: unknown) => clean(o, 80)).filter(Boolean).slice(0, 5);
      let kind: InterviewQuestion['kind'] = q?.kind === 'open' ? 'open' : q?.kind === 'choice' ? 'choice' : 'yes_no';
      if (kind === 'choice' && options.length < 2) kind = 'open';
      return {
        id: `r${round}_${type}_${i}`,
        round,
        by: type,
        text,
        why: clean(q?.why, 400),
        kind,
        options: kind === 'choice' ? options : undefined,
        ifYes: kind === 'yes_no' ? clean(q?.ifYes, 300) || undefined : undefined,
        ifNo: kind === 'yes_no' ? clean(q?.ifNo, 300) || undefined : undefined,
        redFlag: isRedFlagCategory(q?.redFlag) ? q.redFlag : null,
        separates: clean(q?.separates, 400) || undefined,
      };
    })
    .filter((q: InterviewQuestion | null): q is InterviewQuestion => !!q)
    .slice(0, 3);
  return {
    by: type,
    durationMs,
    tokensUsed,
    focus: clean(c.focus, 120) || undefined,
    leading,
    questions,
    wantsDocument: clean(c.wantsDocument, 160) || undefined,
    enough: c.enough === true,
  };
}

// ------------------------------------------------------------------ selector

const SELECTOR_PROMPT = `Several AI specialists have each proposed questions to ask one patient. You choose which to ask, at most the number given.

Choose the questions that, together, would tell the most conditions apart. Rules:
- Never choose two questions that ask about the same symptom or fact, even when the wording or the specialist differs. "Trouble swallowing food?" and "Do you choke on drinks?" are the same question: keep the clearer one only.
- Never choose a question the patient has already been asked or has already answered in what they wrote.
- Prefer a spread across the specialists over several from one, unless one specialist's questions are clearly the most useful.
- Order them so the conversation flows: related questions together, the broadest first.

Return only the ids, in the order to ask them.`;

export class QuestionSelectorAgent extends BaseAgent {
  constructor() {
    super({ name: 'interview-selector', model: MODELS.interviewSelector, temperature: 0, maxTokens: 400, systemPrompt: SELECTOR_PROMPT });
  }

  async execute(input: { caseText: string; proposed: InterviewQuestion[]; max: number }): Promise<string[]> {
    const list = input.proposed.map((q) => `${q.id} | from ${aiSpecialistName(q.by)} | ${q.text}${q.separates ? ` | tells apart: ${q.separates}` : ''}`).join('\n');
    const result = await this.callWithTools(
      `${input.caseText}\n\nPROPOSED QUESTIONS\n${list}\n\nChoose at most ${input.max}.`,
      [
        {
          type: 'function',
          function: {
            name: 'choose_questions',
            description: 'The ids of the questions to ask, in order',
            parameters: { type: 'object', properties: { ids: { type: 'array', items: { type: 'string' } } }, required: ['ids'] },
          },
        },
      ],
      { type: 'function', function: { name: 'choose_questions' } },
    );
    const ids = result.content?.ids;
    return Array.isArray(ids) ? ids.filter((x: unknown): x is string => typeof x === 'string').slice(0, input.max * 2) : [];
  }
}
