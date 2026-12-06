import type { Metadata } from "next"

export const metadata: Metadata = { title: "My reports | SecondLook", robots: { index: false, follow: false } }

export default function AccountLayout({ children }: { children: React.ReactNode }) {
  return children
}
