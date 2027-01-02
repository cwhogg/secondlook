"use client"

import { useEffect } from "react"
import { useRouter } from "next/navigation"
import { Layout } from "@/components/layout"
import { SaveCard } from "@/components/account/save-card"
import { getMe, restoreIntake } from "@/lib/accounts/client"

export default function SignInPage() {
  const router = useRouter()
  useEffect(() => {
    getMe().then((me) => me.signedIn && router.replace("/home"))
  }, [router])
  return (
    <Layout>
      <div className="max-w-md mx-auto px-4 py-10 sm:py-16">
        <SaveCard
          source="page"
          startMode="signin"
          heading="Sign in to your Home page"
          onDone={(account) => {
            restoreIntake(account.intake)
            // With a saved report, land on Home: the report, the record and the conversations.
            router.push(account.runs.length > 0 ? "/home" : "/account")
          }}
        />
      </div>
    </Layout>
  )
}
