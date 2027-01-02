"use client"

/**
 * Home: where a signed-in person lands after their report (owner,
 * 2027-01-01). One page with the report's possible diagnoses, their record
 * (what the AI specialists were given, and what has been added since), their
 * conversations, and "Answer more questions". Every item of the report and
 * the record has a chat button that starts a conversation about it.
 *
 * Home needs a login. Someone without one who comes here is asked to create
 * it; the report they have just seen is saved to the new login.
 */
import { Suspense, useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { ArrowRight, ChevronDown, ChevronUp, FileText, Loader2, MessageCircleQuestion, Plus, RefreshCw } from "lucide-react"
import { Layout } from "@/components/layout"
import { SaveCard } from "@/components/account/save-card"
import { currentRunId, getMe, openSavedReport, restoreIntake, saveCurrentRun } from "@/lib/accounts/client"
import { loadHome, startUpdate, updatesLeftLine, type HomeData } from "@/lib/assistant/home-client"
import { aiSpecialistName } from "@/lib/interview/labels"

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" })
const shortDay = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" })
const askHref = (runId: string, about?: string) => `/assistant?run=${encodeURIComponent(runId)}${about ? `&about=${encodeURIComponent(about.slice(0, 280))}` : ""}`

/** The chat button on one item: starts a conversation about it. */
function Chat({ runId, about, label, text }: { runId: string; about: string; label: string; text?: string }) {
  return (
    <Link
      href={askHref(runId, about)}
      data-chat-about
      aria-label={`Ask your AI specialists about ${label}`}
      title="Ask about this"
      className="inline-flex shrink-0 items-center gap-1.5 border border-[#d4c5b0] bg-white px-2 py-1.5 text-sm font-semibold text-[#8b2500] hover:border-[#8b2500] hover:bg-[#faf1ea]"
    >
      <MessageCircleQuestion className="h-4 w-4" aria-hidden="true" />
      {text}
    </Link>
  )
}

function Section({ id, title, note, children }: { id: string; title: string; note?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="font-serif text-2xl text-gray-900">
        {title}
      </h2>
      {note && <p className="mt-1 text-sm text-gray-600">{note}</p>}
      <div className="mt-4">{children}</div>
    </section>
  )
}

function Group({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <div className="border-t border-[#eee6da] px-4 py-4 first:border-t-0 sm:px-5">
      <h3 className="text-[11px] font-semibold uppercase tracking-[0.07em] text-[#8b2500]">{title}</h3>
      {note && <p className="mt-0.5 text-sm text-gray-600">{note}</p>}
      <div className="mt-2">{children}</div>
    </div>
  )
}

/** One line of the record with its chat button. */
function Item({ runId, about, label, children }: { runId: string; about: string; label: string; children: React.ReactNode }) {
  return (
    <li className="flex items-start justify-between gap-3 border-t border-[#f3ede4] py-2 first:border-t-0">
      <span className="min-w-0 break-words text-[15px] leading-snug text-gray-900">{children}</span>
      <Chat runId={runId} about={about} label={label} />
    </li>
  )
}

function HomeInner() {
  const router = useRouter()
  const params = useSearchParams()
  const [data, setData] = useState<HomeData | "signed-out" | null>(null)
  const [failed, setFailed] = useState(false)
  const [open, setOpen] = useState<Set<number>>(() => new Set())
  const [leaving, setLeaving] = useState<string | null>(null)
  const [updating, setUpdating] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [hasReportHere, setHasReportHere] = useState(false)

  const load = useCallback(async (runId?: string | null) => {
    setFailed(false)
    const me = await getMe()
    if (!me.signedIn || !me.account) return setData("signed-out")
    restoreIntake(me.account.intake)
    // A report this browser is showing that the login does not hold yet is saved first.
    const here = currentRunId()
    if (here && !me.account.runs.some((r) => r.id === here)) await saveCurrentRun()
    const got = await loadHome(runId ?? here)
    if (!got) return setFailed(true)
    setData(got)
  }, [])

  useEffect(() => {
    try {
      setHasReportHere(!!sessionStorage.getItem("analysisResults"))
    } catch {
      /* storage unavailable */
    }
    load(params.get("run"))
  }, [load, params])

  async function openReport(id: string, page: "/results/analysis" | "/results/next-steps") {
    if (leaving) return
    setLeaving(page)
    setNotice(null)
    if (await openSavedReport(id)) return router.push(page)
    setLeaving(null)
    setNotice("That report could not be opened. Please try again.")
  }

  async function update(id: string) {
    if (updating) return
    setUpdating(true)
    setNotice(null)
    const result = await startUpdate(id)
    if ("next" in result) return router.push(result.next)
    setUpdating(false)
    setNotice(
      result.error === "limit"
        ? "You have used all five updates of your analysis. Everything you add is still kept in your record, and you can ask your AI specialists about it."
        : result.error === "nothing"
          ? "There is nothing new to add to your analysis yet."
          : "Your analysis could not be updated. Please try again.",
    )
  }

  if (failed) {
    return (
      <Layout>
        <div className="mx-auto max-w-lg px-4 py-14 text-center">
          <h1 className="font-serif text-2xl font-bold text-gray-900">Your Home page could not be loaded</h1>
          <button onClick={() => load(params.get("run"))} className="mt-5 bg-[#8b2500] px-5 py-3 font-semibold text-white hover:bg-[#6d1d00]">
            Try again
          </button>
        </div>
      </Layout>
    )
  }
  if (!data) {
    return (
      <Layout>
        <div className="flex justify-center py-24">
          <Loader2 className="h-6 w-6 animate-spin text-[#8b2500]" aria-label="Loading" />
        </div>
      </Layout>
    )
  }

  // ---- no login: Home is kept with one ----
  if (data === "signed-out") {
    return (
      <Layout>
        <div className="mx-auto max-w-lg px-4 py-10 sm:py-14">
          <SaveCard
            source={hasReportHere ? "results" : "page"}
            heading="Create a free login to open your Home page"
            intro={
              <>
                <p>Your Home page keeps everything about your case in one place, and it needs a login to keep it for you.</p>
                <ul className="list-disc space-y-1 pl-5">
                  <li>Your report and its possible diagnoses.</li>
                  <li>Your record: the symptoms and findings your AI specialists were given, and anything you add later.</li>
                  <li>Your conversations with your AI specialists.</li>
                  <li>More questions from your AI specialists, whenever you want to answer them.</li>
                </ul>
                <p className="text-sm text-gray-600">
                  {hasReportHere ? "The report you have just seen is saved to your login. " : ""}It is free. We ask only for an email and a password.
                </p>
              </>
            }
            onDone={() => {
              setData(null)
              load(params.get("run"))
            }}
          />
          {hasReportHere && (
            <p className="mt-4 text-center">
              <Link href="/results/analysis" className="text-sm text-gray-700 underline underline-offset-2">
                Back to your report
              </Link>
            </p>
          )}
        </div>
      </Layout>
    )
  }

  // ---- signed in, no report yet ----
  if (!data.report || !data.record) {
    return (
      <Layout>
        <div className="mx-auto max-w-lg px-4 py-14 text-center">
          <h1 className="font-serif text-3xl font-bold text-gray-900">Your Home</h1>
          <p className="mt-3 text-gray-700">You have no report yet. Start your case, and your report, your record and your conversations will be kept here.</p>
          <Link href="/start" className="mt-5 inline-block bg-[#8b2500] px-5 py-3 font-semibold text-white hover:bg-[#6d1d00]">
            Start my case
          </Link>
          <p className="mt-6 text-sm">
            <Link href="/account" className="text-gray-700 underline underline-offset-2">
              My reports and data
            </Link>
          </p>
        </div>
      </Layout>
    )
  }

  const { report, record } = data
  const id = report.id
  const conversations = data.conversations ?? []
  const waiting = data.questions?.waiting ?? 0
  const added = data.updates.added ?? 0
  const left = Math.max(0, data.updates.limit - data.updates.used)
  const toggle = (i: number) =>
    setOpen((prev) => {
      const next = new Set(prev)
      next.has(i) ? next.delete(i) : next.add(i)
      return next
    })

  return (
    <Layout>
      <div className="mx-auto max-w-3xl space-y-10 px-4 py-8 sm:px-6 sm:py-12">
        <header>
          <h1 className="font-serif text-3xl font-bold text-gray-900 sm:text-4xl">Your Home</h1>
          <p className="mt-2 text-gray-700">Your report, your record and your conversations with your AI specialists, in one place.</p>
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-gray-600">
            {data.reports.length > 1 ? (
              <label className="flex items-center gap-2">
                <span>Showing</span>
                <select
                  value={id}
                  onChange={(e) => {
                    setData(null)
                    router.replace(`/home?run=${encodeURIComponent(e.target.value)}`)
                  }}
                  className="rounded-none border border-[#d4c5b0] bg-white px-2 py-1.5 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#8b2500]"
                >
                  {data.reports.map((r, i) => (
                    <option key={r.id} value={r.id}>
                      Report of {day(r.createdAt)}
                      {i === 0 ? " (newest)" : ""}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <span>Report of {day(report.createdAt)}</span>
            )}
          </div>
        </header>

        {notice && (
          <p role="alert" className="border border-[#d9a08e] bg-[#fdf1ed] px-3 py-2 text-sm text-[#6d2010]">
            {notice}
          </p>
        )}

        {/* The main thing to do here */}
        <Link href={askHref(id)} data-home-ask className="group flex items-start gap-4 bg-[#8b2500] p-5 text-white transition-colors hover:bg-[#6d1d00] sm:gap-5 sm:p-7">
          <MessageCircleQuestion className="mt-1 h-8 w-8 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <span className="block font-serif text-2xl sm:text-3xl">Ask your AI specialists</span>
            <span className="mt-1 block leading-snug text-white/90">
              Ask about anything in your report or your record, in your own words. Answers come from your report and from named sources that are looked up, and say so when something is not established.
            </span>
            <span className="mt-4 inline-flex items-center gap-2 bg-white px-5 py-2.5 text-sm font-semibold text-[#8b2500] group-hover:bg-[#faf6f0]">
              Start a conversation <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </span>
          </span>
        </Link>

        {/* The report */}
        <Section
          id="home-diagnoses"
          title="Your possible diagnoses"
          note={
            <>
              From your report of {day(report.createdAt)}
              {report.refined ? ", refined with your answers" : ""}. Most likely first. Each is a possibility to discuss and test, not a diagnosis.
            </>
          }
        >
          {report.diagnoses.length === 0 ? (
            <p className="border border-[#d4c5b0] bg-white px-4 py-4 text-gray-700">This report has no ranked conditions.</p>
          ) : (
            <ol className="border border-[#d4c5b0] border-t-2 border-t-[#8b2500] bg-white">
              {report.diagnoses.map((d, i) => (
                <li key={d.rank} data-home-diagnosis className="border-t border-[#eee6da] first:border-t-0">
                  <div className="flex items-start gap-2 px-4 py-3 sm:px-5">
                    <button type="button" onClick={() => toggle(i)} aria-expanded={open.has(i)} className="grid min-w-0 flex-1 grid-cols-[1.75rem_1fr_auto_auto] items-baseline gap-2 text-left">
                      <span className="text-sm font-semibold text-[#8b2500]">{d.rank}</span>
                      <span className={`min-w-0 break-words text-[15px] text-gray-900 sm:text-base ${i === 0 ? "font-semibold" : ""}`}>{d.name}</span>
                      <span className="text-sm tabular-nums text-gray-600">{d.percent}%</span>
                      {open.has(i) ? <ChevronUp className="h-4 w-4 self-center text-gray-400" aria-hidden="true" /> : <ChevronDown className="h-4 w-4 self-center text-gray-400" aria-hidden="true" />}
                    </button>
                    <Chat runId={id} about={`Condition on my list: ${d.name}`} label={d.name} />
                  </div>
                  {open.has(i) && (
                    <div className="border-t border-[#f3ede4] bg-[#fdfbf8] px-4 py-3 sm:px-5">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.07em] text-[#8b2500]">Why it is on your list</p>
                      <p className="mt-1 text-[15px] leading-relaxed text-gray-800">{d.why || "Open the full report to read why this is on your list."}</p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <Chat runId={id} about={`Condition on my list: ${d.name}`} label={d.name} text="Ask about this" />
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ol>
          )}
          <div className="mt-4 flex flex-wrap gap-3">
            <button
              type="button"
              data-home-open-report
              onClick={() => openReport(id, "/results/analysis")}
              disabled={!!leaving}
              className="inline-flex items-center gap-2 bg-[#8b2500] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#6d1d00] disabled:opacity-60"
            >
              {leaving === "/results/analysis" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <FileText className="h-4 w-4" aria-hidden="true" />}
              Open the full report
            </button>
            <button
              type="button"
              onClick={() => openReport(id, "/results/next-steps")}
              disabled={!!leaving}
              className="inline-flex items-center gap-2 border border-[#8b2500] bg-white px-5 py-2.5 text-sm font-semibold text-[#8b2500] hover:bg-[#faf1ea] disabled:opacity-60"
            >
              {leaving === "/results/next-steps" && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              Tests and next steps
            </button>
          </div>
        </Section>

        {/* The record */}
        <Section id="home-record" title="Your record" note="What your AI specialists were given for this report, and what you have added since. Use the chat button beside any item to ask about it.">
          <div className="border border-[#d4c5b0] bg-white">
            <Group title="About you">
              <p className="text-[15px] text-gray-900">{record.about || "Not given"}</p>
            </Group>

            {record.symptoms.length > 0 && (
              <Group title="Symptoms and findings" note="Taken from what you wrote and your answers.">
                <ul>
                  {record.symptoms.map((s, i) => (
                    <Item key={`${s.term}-${i}`} runId={id} about={`In my record: ${s.term}${s.phrase ? ` (I wrote: "${s.phrase}")` : ""}`} label={s.term}>
                      <span className="font-medium">{s.term}</span>
                      {s.phrase && s.phrase.toLowerCase() !== s.term.toLowerCase() && <span className="block text-sm text-gray-600">You wrote: “{s.phrase}”</span>}
                    </Item>
                  ))}
                </ul>
              </Group>
            )}

            {record.absent.length > 0 && (
              <Group title="Findings you said you do not have">
                <ul>
                  {record.absent.map((f, i) => (
                    <Item key={`${f}-${i}`} runId={id} about={`In my record, a finding I said I do not have: ${f}`} label={f}>
                      {f}
                    </Item>
                  ))}
                </ul>
              </Group>
            )}

            {record.labs.length > 0 && (
              <Group title="Test results you provided">
                <ul>
                  {record.labs.map((l, i) => (
                    <Item key={`${l.name}-${i}`} runId={id} about={`My test result: ${l.name} ${l.value}`} label={l.name}>
                      <span className="font-medium">{l.name}</span> <span className="text-gray-700">{l.value}</span>
                    </Item>
                  ))}
                </ul>
              </Group>
            )}

            {record.suspected && (
              <Group title="What you suspected">
                <ul>
                  <Item runId={id} about={`What I suspected: ${record.suspected}`} label="what you suspected">
                    {record.suspected}
                  </Item>
                </ul>
              </Group>
            )}

            {record.history && (
              <Group title="Your history, in your words">
                <details>
                  <summary className="cursor-pointer text-sm font-semibold text-[#8b2500] underline underline-offset-2">Show what you told us</summary>
                  <p className="mt-2 whitespace-pre-wrap break-words text-[15px] leading-relaxed text-gray-800">{record.history}</p>
                </details>
              </Group>
            )}

            <Group
              title="Added since this report"
              note={record.answers.length + record.additions.length > 0 ? "Kept in your record. Not part of your report until you update your analysis." : undefined}
            >
              {record.answers.length + record.additions.length === 0 ? (
                <p className="text-[15px] text-gray-700">Nothing yet. Answers to more questions, and any new result or document you add, are kept here.</p>
              ) : (
                <ul data-home-added>
                  {record.answers.map((a) => (
                    <Item key={a.qid} runId={id} about={`My answer to "${a.question}": ${a.answer}`} label={`your answer to: ${a.question}`}>
                      <span className="block text-sm text-gray-600">
                        Asked by your {aiSpecialistName(a.by)}, {shortDay(a.at)}: {a.question}
                      </span>
                      <span className="font-medium">{a.answer}</span>
                    </Item>
                  ))}
                  {record.additions.map((a) => (
                    <Item key={a.id} runId={id} about={`Something I added on ${a.at.slice(0, 10)}${a.sourceName ? ` (${a.sourceName})` : ""}: ${a.text}`} label={a.sourceName || "what you added"}>
                      <span className="block text-sm text-gray-600">
                        {a.kind === "document" ? a.sourceName || "Document" : "Your note"}, {shortDay(a.at)}
                      </span>
                      <span className="line-clamp-3 whitespace-pre-wrap">{a.text}</span>
                    </Item>
                  ))}
                </ul>
              )}
              <Link href={`${askHref(id)}&add=1`} className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-[#8b2500] underline underline-offset-2">
                <Plus className="h-4 w-4" aria-hidden="true" />
                Add a new result or document
              </Link>
            </Group>
          </div>
        </Section>

        {/* More questions, and the update */}
        <Section
          id="home-questions"
          title="Answer more questions"
          note="Your AI specialists can ask you more at any time. Each answer is added to your record. Your report changes only when you ask for your analysis to be updated."
        >
          <div className="border border-[#d4c5b0] bg-white px-4 py-4 sm:px-5">
            <p className="text-[15px] text-gray-800">
              {waiting > 0
                ? `${waiting} question${waiting > 1 ? "s are" : " is"} waiting for your answer.`
                : "The AI specialists that made your report go through it again, with everything now in your record, and ask up to five questions. It takes about 15 seconds to prepare them."}
            </p>
            <Link href={`/home/questions?run=${encodeURIComponent(id)}`} data-home-more className="mt-3 inline-flex items-center gap-2 bg-[#8b2500] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#6d1d00]">
              {waiting > 0 ? "Continue answering" : "Answer more questions"} <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>

          <div className="mt-3 border border-[#d4c5b0] bg-[#faf6f0] px-4 py-4 sm:px-5" data-home-update>
            <h3 className="font-serif text-lg text-gray-900">Update my analysis</h3>
            <p className="mt-1 text-[15px] text-gray-800">
              {added === 0
                ? "Nothing has been added to your record since this report. When you answer more questions or add a result, you can have the full analysis run again with it."
                : `You have added ${added} thing${added > 1 ? "s" : ""} to your record since this report. A full new analysis takes them into account. It takes about 6 minutes, and you check what we understood before it starts.`}
            </p>
            <p className="mt-1 text-sm text-gray-600" data-home-updates-left>
              {updatesLeftLine(data.updates)} An update is used when the new report is ready.
            </p>
            <button
              type="button"
              onClick={() => update(id)}
              disabled={updating || added === 0 || left === 0}
              className="mt-3 inline-flex items-center gap-2 bg-[#1a1a1a] px-5 py-2.5 text-sm font-semibold text-white hover:bg-black disabled:cursor-not-allowed disabled:opacity-50"
            >
              {updating ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <RefreshCw className="h-4 w-4" aria-hidden="true" />}
              {updating ? "Preparing…" : "Update my analysis"}
            </button>
          </div>
        </Section>

        {/* Conversations */}
        <Section id="home-conversations" title="Your conversations" note="Each conversation with your AI specialists about this report is kept.">
          <div className="border border-[#d4c5b0] bg-white">
            {conversations.length === 0 ? (
              <p className="px-4 py-4 text-[15px] text-gray-700 sm:px-5">None yet. Each question you start is kept here.</p>
            ) : (
              <ul>
                {conversations.slice(0, 8).map((c) => (
                  <li key={c.id} className="border-t border-[#eee6da] first:border-t-0">
                    <Link href={`${askHref(id)}&c=${encodeURIComponent(c.id)}`} data-home-conversation className="flex items-baseline justify-between gap-3 px-4 py-3 hover:bg-[#faf6f0] sm:px-5">
                      <span className="line-clamp-2 min-w-0 break-words text-[15px] text-gray-900">{c.title}</span>
                      <span className="shrink-0 text-xs text-gray-500">
                        {shortDay(c.updatedAt)} · {c.questions} question{c.questions === 1 ? "" : "s"}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            <div className="border-t border-[#eee6da] px-4 py-3 sm:px-5">
              <Link href={askHref(id)} className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#8b2500] underline underline-offset-2">
                <Plus className="h-4 w-4" aria-hidden="true" />
                {conversations.length > 8 ? `New conversation, or see all ${conversations.length}` : "New conversation"}
              </Link>
            </div>
          </div>
        </Section>

        <p className="text-sm text-gray-600">
          Signed in as <span className="break-words">{data.email}</span>.{" "}
          <Link href="/account" className="text-[#8b2500] underline underline-offset-2">
            My reports and data
          </Link>
          . SecondLook does not diagnose. For urgent symptoms, call your doctor or your local emergency number.
        </p>
      </div>
    </Layout>
  )
}

export default function HomePage() {
  return (
    <Suspense fallback={null}>
      <HomeInner />
    </Suspense>
  )
}
