"use client"

/**
 * Documents in the interview: the sheet that adds them (on every screen),
 * the list of what was read, and the one clear ask at the end of the
 * interview. Reading is done by the existing readers through the uploader
 * the old Documents step used; nothing about reading a file is new here.
 *
 * The visitor is shown what was read, not asked to check it against the
 * original (owner, 2026-12-31). Only a value the reader itself was unsure of
 * is pointed out.
 */
import { UnifiedFileUpload } from "@/components/unified-file-upload"
import type { ClientDocument } from "@/lib/interview/client"
import type { InterviewLab } from "@/lib/interview/types"
import { btn, btnGhost } from "./parts"

export const DOCUMENT_KINDS = "Lab or imaging reports, clinic letters, medical records, or a medical history you have written down."

/** A value the lab reader marked as hard to read (its own confidence below 0.6, as on the old Documents step). */
const unsure = (l: InterviewLab) => typeof l.confidence === "number" && l.confidence < 0.6

/** The lab reader's flag in words: H, L, HH, LL, CRIT, null (in range) or absent (the report did not say). */
function flagWords(flag: unknown): string {
  if (flag === null) return "In range"
  const f = String(flag ?? "").toUpperCase()
  return f === "H" ? "High" : f === "L" ? "Low" : f === "HH" ? "Very high" : f === "LL" ? "Very low" : f === "CRIT" ? "Critical" : f ? String(flag) : "–"
}

export function DocumentUploader({ onAdd }: { onAdd: (doc: ClientDocument) => void }) {
  return (
    <UnifiedFileUpload
      onLabsExtracted={(labs, fileName) => onAdd({ name: fileName, labs: labs as unknown as InterviewLab[] })}
      onPhotoExtracted={(p) => onAdd({ name: p.fileName, labs: [], text: p.bodyPart ? `${p.bodyPart}: ${p.description}` : p.description })}
      onDocumentExtracted={(d) => onAdd({ name: d.fileName, labs: [], text: d.extractedText })}
    />
  )
}

/** What was read from the documents added so far. */
export function DocumentList({ documents }: { documents: ClientDocument[] }) {
  if (documents.length === 0) return null
  return (
    <ul className="flex flex-col gap-3">
      {documents.map((d, i) => (
        <li key={`${d.name}-${i}`} className="border border-[#d4c5b0] bg-white">
          <p className="border-b border-[#eee6da] bg-[#faf6f0] px-3 py-2 font-sans text-[13px] text-[#1a1a1a]">
            <span className="font-semibold">{d.name}</span>
            <span className="text-[#5a5a5a]">
              {" · "}
              {d.labs.length > 0 ? `${d.labs.length} result${d.labs.length > 1 ? "s" : ""} read` : "read"}
            </span>
          </p>
          {d.labs.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[320px] font-sans text-[13px]">
                <thead>
                  <tr className="text-left text-[10px] uppercase tracking-[0.06em] text-[#5a5a5a]">
                    <th className="px-3 py-1.5 font-semibold">Test</th>
                    <th className="px-3 py-1.5 font-semibold">Value</th>
                    <th className="px-3 py-1.5 font-semibold">Flag</th>
                  </tr>
                </thead>
                <tbody>
                  {d.labs.slice(0, 12).map((l, j) => (
                    <tr key={j} className={`border-t border-[#eee6da] ${unsure(l) ? "bg-[#faf1ea]" : ""}`}>
                      <td className="px-3 py-1.5">{l.testName}</td>
                      <td className="px-3 py-1.5 tabular-nums">
                        {l.value} {typeof l.unit === "string" ? l.unit : ""}
                        {unsure(l) && <span className="ml-2 text-xs font-semibold text-[#8b2500]">hard to read</span>}
                      </td>
                      <td className={`px-3 py-1.5 ${flagWords(l.flag) !== "In range" && flagWords(l.flag) !== "–" ? "font-semibold text-[#8b2500]" : "text-[#5a5a5a]"}`}>{flagWords(l.flag)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {d.labs.length > 12 && <p className="border-t border-[#eee6da] px-3 py-1.5 font-sans text-xs text-[#5a5a5a]">and {d.labs.length - 12} more</p>}
            </div>
          )}
          {d.text && <p className="line-clamp-4 px-3 py-2 font-serif-body text-sm leading-relaxed text-[#1a1a1a]">{d.text}</p>}
        </li>
      ))}
    </ul>
  )
}

/** The sheet opened by "+ Add documents" on any interview screen. */
export function AddDocumentsSheet({ documents, onAdd, onClose }: { documents: ClientDocument[]; onAdd: (doc: ClientDocument) => void; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-[rgba(40,30,20,0.4)] sm:items-center" role="dialog" aria-modal="true" aria-label="Add documents" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="flex max-h-[88vh] w-full max-w-[600px] flex-col gap-3 overflow-y-auto border-t-2 border-[#8b2500] bg-[#f5f0eb] px-4 py-5 sm:px-6">
        <h2 className="font-serif-body text-[1.2rem] font-semibold text-[#1a1a1a]">Add documents</h2>
        <p className="font-sans text-sm text-[#5a5a5a]">{DOCUMENT_KINDS} Take a photo or choose a file. Your AI specialists will have what is read from them.</p>
        <DocumentUploader onAdd={onAdd} />
        <DocumentList documents={documents} />
        <button type="button" className={btn} onClick={onClose}>
          {documents.length > 0 ? "Done" : "Close"}
        </button>
      </div>
    </div>
  )
}

/** The ask at the end of the interview, before "What we understood". */
export function DocumentsAsk({
  documents,
  wants,
  busy,
  onAdd,
  onContinue,
}: {
  documents: ClientDocument[]
  wants: string[]
  busy: boolean
  onAdd: () => void
  onContinue: () => void
}) {
  const have = documents.length > 0
  return (
    <>
      <h1 className="font-serif-body text-[1.35rem] font-semibold leading-snug text-[#1a1a1a]">{have ? "Anything else to add?" : "Do you have any documents to add?"}</h1>
      <p className="font-serif-body text-base leading-relaxed text-[#5a5a5a]">
        The more your AI specialists have to go on, the better your result. You can add documents now, or later from your report. Your analysis starts either way.
      </p>
      <section className="border border-[#e3cdb8] bg-[#faf1ea] px-4 py-3.5">
        <h2 className="font-serif-body text-[15px] font-semibold text-[#1a1a1a]">What counts as a document</h2>
        <p className="mt-0.5 font-sans text-[13px] leading-relaxed text-[#5a5a5a]">Lab results · imaging reports · clinic letters and discharge summaries · medical records · a medical history you have written down. A photo, a PDF or pasted text.</p>
        {wants.length > 0 && (
          <>
            <h2 className="mt-3 font-serif-body text-[15px] font-semibold text-[#1a1a1a]">Most useful for your case</h2>
            <p className="mt-0.5 font-sans text-[13px] leading-relaxed text-[#5a5a5a]">{wants.join(" · ")}</p>
          </>
        )}
      </section>
      <DocumentList documents={documents} />
      <button type="button" data-primary-cta className={have ? btnGhost : btn} onClick={onAdd} disabled={busy}>
        {have ? "Add another document" : "Add documents"}
      </button>
      <button type="button" data-primary-cta className={have ? btn : btnGhost} onClick={onContinue} disabled={busy}>
        {busy ? "One moment…" : have ? "Continue" : "Not now, continue"}
      </button>
    </>
  )
}
