import type React from "react"
import type { Metadata } from "next"
import { RestoreReport } from "@/components/restore-report"

export const metadata: Metadata = {
  robots: { index: false, follow: false },
}

export default function ResultsLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <div className="min-h-screen bg-gray-50">
      <RestoreReport>{children}</RestoreReport>
    </div>
  )
}
