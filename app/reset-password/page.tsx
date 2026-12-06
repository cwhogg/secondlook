"use client"

import { Suspense, useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { Layout } from "@/components/layout"

function ResetForm() {
  const router = useRouter()
  const token = useSearchParams().get("token") || ""
  const [password, setPassword] = useState("")
  const [state, setState] = useState<"idle" | "busy" | "expired" | "short" | "error">("idle")

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (password.length < 8) return setState("short")
    setState("busy")
    try {
      const res = await fetch("/api/account/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
      })
      const data = await res.json().catch(() => null)
      if (res.status === 200) return router.push("/account")
      setState(data?.error === "link-expired" ? "expired" : "error")
    } catch {
      setState("error")
    }
  }

  return (
    <section className="bg-white border border-[#d4c5b0] p-5 sm:p-7">
      <h1 className="font-serif text-2xl font-bold text-gray-900">Choose a new password</h1>
      {!token || state === "expired" ? (
        <p className="mt-3 text-gray-700">
          This link has expired or was already used.{" "}
          <Link href="/forgot-password" className="text-[#8b2500] underline">
            Ask for a new one
          </Link>
          .
        </p>
      ) : (
        <form onSubmit={submit} className="mt-4 space-y-3" noValidate>
          <label htmlFor="new-password" className="block text-sm font-semibold text-gray-900">
            New password
          </label>
          <input
            id="new-password"
            type="password"
            autoComplete="new-password"
            minLength={8}
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full px-3 py-3 border border-gray-300 rounded-none bg-white text-base focus:outline-none focus:ring-2 focus:ring-[#8b2500]"
          />
          <p className="text-xs text-gray-500">At least 8 characters. Other devices will be signed out.</p>
          {state === "short" && <p role="alert" className="text-sm text-red-700">Use at least 8 characters.</p>}
          {state === "error" && <p role="alert" className="text-sm text-red-700">That did not work. Please try again.</p>}
          <button
            type="submit"
            disabled={state === "busy"}
            className="w-full bg-[#8b2500] hover:bg-[#6d1d00] disabled:opacity-60 text-white font-semibold px-5 py-3"
          >
            Save new password
          </button>
        </form>
      )}
    </section>
  )
}

export default function ResetPasswordPage() {
  return (
    <Layout>
      <div className="max-w-md mx-auto px-4 py-10 sm:py-16">
        <Suspense fallback={null}>
          <ResetForm />
        </Suspense>
      </div>
    </Layout>
  )
}
