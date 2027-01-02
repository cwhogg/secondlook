"use client"

import { useState } from "react"
import Link from "next/link"
import { Loader2, ShieldCheck } from "lucide-react"
import type { AccountView } from "@/lib/types/account"
import { signIn, signUp, type AuthError } from "@/lib/accounts/client"

const ERRORS: Record<AuthError, string> = {
  exists: "That email already has a login. Sign in instead, or reset your password.",
  "wrong-credentials": "That email and password do not match.",
  "rate-limited": "Too many tries. Please wait a few minutes and try again.",
  invalid: "Check the email address, and use a password of at least 8 characters.",
  server: "Something went wrong on our side. Your analysis is not affected. Please try again.",
}

interface SaveCardProps {
  /** Where the card is shown; recorded with the sign-up for the admin funnel. */
  source: "waiting" | "gate" | "results" | "page"
  heading: string
  /** The reasons, shown above the form. Omit on the plain sign-in page. */
  intro?: React.ReactNode
  startMode?: "signup" | "signin"
  onDone: (account: AccountView) => void
  className?: string
}

/** Create a login (email + password), or sign in to an existing one. */
export function SaveCard({ source, heading, intro, startMode = "signup", onDone, className = "" }: SaveCardProps) {
  const [mode, setMode] = useState<"signup" | "signin">(startMode)
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [adult, setAdult] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (busy) return
    setError(null)
    if (mode === "signup" && password.length < 8) return setError("Use a password of at least 8 characters.")
    if (mode === "signup" && !adult) return setError("Please confirm the statement below the password.")
    setBusy(true)
    const result = mode === "signup" ? await signUp({ email, password, source }) : await signIn({ email, password })
    setBusy(false)
    if (result.account) return onDone(result.account)
    if (result.error === "exists") setMode("signin")
    setError(ERRORS[result.error || "server"])
  }

  const input =
    "w-full px-3 py-3 border border-gray-300 rounded-none bg-white text-base text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#8b2500] focus:border-transparent"

  return (
    <section aria-label={heading} className={`bg-white border border-[#d4c5b0] p-5 sm:p-7 text-left ${className}`}>
      <div className="flex items-start gap-3">
        <ShieldCheck className="h-6 w-6 text-[#8b2500] shrink-0 mt-0.5" aria-hidden="true" />
        <div className="min-w-0">
          <h2 className="font-serif text-xl sm:text-2xl font-bold text-gray-900 leading-snug">{heading}</h2>
          {intro && <div className="mt-2 text-sm sm:text-base text-gray-700 space-y-2">{intro}</div>}
        </div>
      </div>

      {/* key={mode}: sign-up and sign-in are separate forms to the browser, so its password
          manager offers "suggest a strong password" on one and "fill saved password" on the other. */}
      <form key={mode} onSubmit={submit} className="mt-5 space-y-3" noValidate>
        <div>
          <label htmlFor={`${source}-email`} className="block text-sm font-semibold text-gray-900 mb-1">
            Email
          </label>
          <input
            id={`${source}-email`}
            type="email"
            name="email"
            autoComplete="username"
            inputMode="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={input}
          />
        </div>
        <div>
          <label htmlFor={`${source}-password`} className="block text-sm font-semibold text-gray-900 mb-1">
            {mode === "signup" ? "Choose a password" : "Password"}
          </label>
          <input
            id={`${source}-password`}
            type="password"
            name="password"
            autoComplete={mode === "signup" ? "new-password" : "current-password"}
            required
            minLength={mode === "signup" ? 8 : undefined}
            {...(mode === "signup" ? { passwordrules: "minlength: 8;" } : {})}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={input}
          />
          {mode === "signup" && (
            <p className="mt-1 text-xs text-gray-500">
              At least 8 characters. Your phone or browser can suggest a strong one and remember it for you.
            </p>
          )}
        </div>

        {mode === "signup" && (
          <label className="flex items-start gap-2.5 text-sm text-gray-700 cursor-pointer">
            <input
              type="checkbox"
              checked={adult}
              onChange={(e) => setAdult(e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 accent-[#8b2500]"
            />
            <span>
              I am 18 or older and this login is my own. If this case is about a child, I am their parent or legal
              guardian. I agree to the{" "}
              <Link href="/legal/terms" target="_blank" className="text-[#8b2500] underline">
                Terms
              </Link>{" "}
              and{" "}
              <Link href="/legal/privacy" target="_blank" className="text-[#8b2500] underline">
                Privacy Policy
              </Link>
              .
            </span>
          </label>
        )}

        {error && (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={busy}
          className="w-full inline-flex items-center justify-center gap-2 bg-[#8b2500] hover:bg-[#6d1d00] disabled:opacity-60 text-white font-semibold px-5 py-3 text-base transition-colors"
        >
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          {mode === "signup" ? "Create login and save" : "Sign in"}
        </button>
      </form>

      <p className="mt-4 text-sm text-gray-600">
        {mode === "signup" ? (
          <>
            Already have a login?{" "}
            <button type="button" onClick={() => { setMode("signin"); setError(null) }} className="text-[#8b2500] underline">
              Sign in
            </button>
          </>
        ) : (
          <>
            <button type="button" onClick={() => { setMode("signup"); setError(null) }} className="text-[#8b2500] underline">
              Create a login
            </button>
            {" · "}
            <Link href="/forgot-password" className="text-[#8b2500] underline">
              Forgot your password?
            </Link>
          </>
        )}
      </p>
    </section>
  )
}

/** The reasons for creating a login, in one place so every screen says the same thing. */
export function WhySave() {
  return (
    <>
      <p>
        You have put a lot into this, and we do not want you to lose it. Without a login, your answers and your report
        stay in this browser only.
      </p>
      <ul className="list-disc pl-5 space-y-1">
        <li>Your report is kept on your own Home page, with your record, and you can open it again on any device.</li>
        <li>You can ask questions about it and get answers that show their sources.</li>
        <li>Your AI specialists can ask you more questions later, and you can add new test results and update the analysis.</li>
        <li>You can download or delete everything at any time.</li>
      </ul>
      <p className="text-sm text-gray-600">
        It is free. We ask only for an email and a password, and use the email to sign you in, reset your password and
        warn you before an unused account is deleted.
      </p>
    </>
  )
}
