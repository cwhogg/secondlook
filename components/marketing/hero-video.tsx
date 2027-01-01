"use client"

import { useEffect, useRef, useState } from "react"

/**
 * The example beside the homepage headline: one made-up patient's case playing
 * on a phone, from the first sentence to the result, so a visitor can see what
 * to expect. Silent, 34 seconds, loops. It plays by itself unless the visitor's
 * device asks for reduced motion, in which case it waits for a press on play.
 *
 * The film holds only the phone's screen. The six step names and their
 * captions are text here, and follow the film: BEATS gives the second each
 * step starts at, and must match mockups/video/daniel-phone.html, which the
 * files in public/video/secondlook-daniel-phone.* are recorded from.
 */
const BEATS = [
  { at: 0, label: "Your symptoms and experience", text: "Describe what is happening, in a sentence or two." },
  { at: 4.45, label: "Your AI specialists", text: "AI specialists chosen for your case ask questions, and explain why." },
  { at: 11.45, label: "Documents", text: "Add documents if you have them. They are never required." },
  { at: 16.15, label: "Check", text: "Check what was understood before the review begins." },
  { at: 20.15, label: "The review", text: "Follow the review as it happens." },
  { at: 28.65, label: "Your result", text: "A ranked list, the test that would confirm it, and AI specialists to ask." },
]

const beatAt = (seconds: number) => {
  let i = 0
  for (let k = 0; k < BEATS.length; k++) if (seconds >= BEATS[k].at) i = k
  return i
}

export function HeroVideo() {
  const ref = useRef<HTMLVideoElement>(null)
  const [still, setStill] = useState(false)
  const [beat, setBeat] = useState(0)

  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    setStill(reduce)
    if (!reduce) ref.current?.play().catch(() => setStill(true))
  }, [])

  const show = (i: number) => {
    const video = ref.current
    if (!video) return
    video.currentTime = BEATS[i].at + 0.05
    setBeat(i)
    if (!still) video.play().catch(() => {})
  }

  const label = "font-sans text-[11px] font-semibold uppercase leading-[1.35] tracking-[0.07em]"

  return (
    <figure className="mx-auto w-full max-w-[480px]">
      <div className="flex flex-col items-center gap-4 lg:flex-row lg:items-start lg:gap-7">
        <div className="w-full min-w-0 text-center lg:flex-1 lg:pt-1 lg:text-left">
          <p className="mb-3 inline-block border border-[#d4c5b0] bg-white px-2.5 py-1 font-sans text-[10px] font-semibold uppercase tracking-wider text-[#8b2500]">Example case</p>

          {/* Beside the phone on a wide screen: all six steps, the current one open. */}
          <ol className="hidden lg:block">
            {BEATS.map((b, i) => (
              <li key={b.label} className={`border-l-2 py-1.5 pl-3 transition-colors ${i === beat ? "border-[#8b2500]" : "border-[#e2d8ca]"}`}>
                <button type="button" onClick={() => show(i)} aria-current={i === beat ? "step" : undefined} className="block w-full text-left">
                  <span className={`block ${label} ${i === beat ? "text-[#8b2500]" : "text-[#5a5a5a] hover:text-[#1a1a1a]"}`}>
                    {i + 1} · {b.label}
                  </span>
                  {i === beat && <span className="mt-1 block min-h-[4rem] font-serif-body text-[15px] leading-[1.4] text-[#1a1a1a]">{b.text}</span>}
                </button>
              </li>
            ))}
          </ol>

          {/* Above the phone on a narrow screen: the current step only. */}
          <div className="mx-auto min-h-[4.75rem] max-w-[300px] lg:hidden">
            <p className={`${label} text-[#8b2500]`}>
              {beat + 1} of {BEATS.length} · {BEATS[beat].label}
            </p>
            <p className="mt-1 font-serif-body text-[15px] leading-[1.4] text-[#1a1a1a]">{BEATS[beat].text}</p>
          </div>
        </div>

        {/* The phone: a dark bezel, a camera cut-out, and the film as its screen. */}
        <div className="relative w-[250px] shrink-0 rounded-[2.2rem] border-[7px] border-[#1a1a1a] bg-[#1a1a1a] shadow-[0_22px_44px_-22px_rgba(40,30,20,0.6)]">
          <span aria-hidden="true" className="absolute left-1/2 top-[7px] z-10 h-[15px] w-[64px] -translate-x-1/2 rounded-full bg-[#1a1a1a]" />
          <video
            ref={ref}
            className="block w-full rounded-[1.75rem] bg-[#f5f0eb]"
            width={720}
            height={1494}
            muted
            loop
            playsInline
            preload="metadata"
            controls={still}
            poster="/video/secondlook-daniel-phone-poster.jpg"
            onTimeUpdate={(e) => {
              const i = beatAt(e.currentTarget.currentTime)
              setBeat((was) => (was === i ? was : i))
            }}
            aria-label="An example case from start to finish on a phone: a sentence or two, questions from AI specialists, documents, a check of what was understood, the review, and the result."
          >
            <source src="/video/secondlook-daniel-phone.webm" type="video/webm" />
            <source src="/video/secondlook-daniel-phone.mp4" type="video/mp4" />
          </video>
        </div>
      </div>
      <figcaption className="mt-3 text-center font-sans text-xs text-[#5a5a5a]">An example case, from the first sentence to the result. The patient is made up.</figcaption>
    </figure>
  )
}
