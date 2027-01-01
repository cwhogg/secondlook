"use client"

import { useEffect, useRef, useState } from "react"

/**
 * The short film beside the homepage headline: one made-up patient's case,
 * from the first sentence to the result, so a visitor can see what to expect.
 * Silent, 37 seconds, loops. It plays by itself unless the visitor's device
 * asks for reduced motion, in which case it waits for a press on play.
 *
 * Files: public/video/secondlook-daniel.{mp4,webm} and its poster, made from
 * mockups/video/daniel-film.html. "Example case" is on screen throughout.
 */
export function HeroVideo() {
  const ref = useRef<HTMLVideoElement>(null)
  const [still, setStill] = useState(false)

  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    setStill(reduce)
    if (!reduce) ref.current?.play().catch(() => setStill(true))
  }, [])

  return (
    <figure className="mx-auto w-full max-w-[420px]">
      <video
        ref={ref}
        className="block w-full border border-[#d4c5b0] bg-[#f5f0eb] sm:shadow-[10px_10px_0_#faf6f0,10px_10px_0_1px_#d4c5b0]"
        width={1080}
        height={1350}
        muted
        loop
        playsInline
        preload="metadata"
        controls={still}
        poster="/video/secondlook-daniel-poster.jpg"
        aria-label="An example case from start to finish: a sentence or two, questions from AI specialists, documents, a check of what was understood, the review, and the result."
      >
        <source src="/video/secondlook-daniel.webm" type="video/webm" />
        <source src="/video/secondlook-daniel.mp4" type="video/mp4" />
      </video>
      <figcaption className="mt-3 text-center font-sans text-xs text-[#5a5a5a] sm:pr-3">An example case, from the first sentence to the result. The patient is made up.</figcaption>
    </figure>
  )
}
