"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { getMe, onAccountChange } from "@/lib/accounts/client"

/** Header link: "Sign in" for a visitor, "My reports" once signed in. */
export function AccountLink({ className = "" }: { className?: string }) {
  const [signedIn, setSignedIn] = useState<boolean | null>(null)
  useEffect(() => {
    let alive = true
    const refresh = () => getMe().then((me) => alive && setSignedIn(me.signedIn))
    refresh()
    const off = onAccountChange(refresh)
    return () => {
      alive = false
      off()
    }
  }, [])
  return (
    <Link href={signedIn ? "/account" : "/sign-in"} className={className}>
      {signedIn ? "My reports" : "Sign in"}
    </Link>
  )
}
