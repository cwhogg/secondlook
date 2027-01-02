"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { getMe, onAccountChange } from "@/lib/accounts/client"

/** Header link: "Sign in" for a visitor, "Your Home" once signed in (the Home page links on to "My reports and data"). */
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
    <Link href={signedIn ? "/home" : "/sign-in"} className={className}>
      {signedIn ? "Your Home" : "Sign in"}
    </Link>
  )
}
