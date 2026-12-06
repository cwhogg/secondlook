import type { Metadata } from "next"

export const metadata: Metadata = { title: "Ask about your report | SecondLook", robots: { index: false, follow: false } }

export default function AssistantLayout({ children }: { children: React.ReactNode }) {
  return children
}
