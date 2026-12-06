"use client"

import { useState } from "react"
import Link from "next/link"
import { Layout } from "@/components/layout"

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("")
  const [state, setState] = useState<"idle" | "busy" | "sent" | "unavailable" | "limited" | "error">("idle")

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setState("busy")
    try {
      const res = await fetch("/api/account/forgot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      })
      setState(res.status === 200 ? "sent" : res.status === 503 ? "unavailable" : res.status === 429 ? "limited" : "error")
    } catch {
      setState("error")
    }
  }

  return (
    <Layout>
      <div className="max-w-md mx-auto px-4 py-10 sm:py-16">
        <section className="bg-white border border-[#d4c5b0] p-5 sm:p-7">
          <h1 className="font-serif text-2xl font-bold text-gray-900">Reset your password</h1>
          {state === "sent" ? (
            <p className="mt-3 text-gray-700">
              If that email has a SecondLook login, we have sent a link to choose a new password. It works once and
              expires in one hour. Check your spam folder if it does not arrive.
            </p>
          ) : (
            <form onSubmit={submit} className="mt-4 space-y-3" noValidate>
              <p className="text-sm text-gray-700">Enter the email you signed up with and we will send you a link.</p>
              <label htmlFor="forgot-email" className="block text-sm font-semibold text-gray-900">
                Email
              </label>
              <input
                id="forgot-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3 py-3 border border-gray-300 rounded-none bg-white text-base focus:outline-none focus:ring-2 focus:ring-[#8b2500]"
              />
              {state === "unavailable" && (
                <p role="alert" className="text-sm text-red-700">
                  Password reset by email is not available right now. Please use the Feedback button to reach us.
                </p>
              )}
              {state === "limited" && (
                <p role="alert" className="text-sm text-red-700">Too many requests. Please wait an hour and try again.</p>
              )}
              {state === "error" && (
                <p role="alert" className="text-sm text-red-700">Please check the email address and try again.</p>
              )}
              <button
                type="submit"
                disabled={state === "busy"}
                className="w-full bg-[#8b2500] hover:bg-[#6d1d00] disabled:opacity-60 text-white font-semibold px-5 py-3"
              >
                Send the link
              </button>
            </form>
          )}
          <p className="mt-4 text-sm">
            <Link href="/sign-in" className="text-[#8b2500] underline">
              Back to sign in
            </Link>
          </p>
        </section>
      </div>
    </Layout>
  )
}
