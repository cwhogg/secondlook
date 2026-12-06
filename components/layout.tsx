"use client"

import React from "react"
import Link from "next/link"
import { ArrowLeft } from "lucide-react"
import { cn } from "@/lib/utils"
import { AccountLink } from "@/components/account/account-link"
import { TestUserGroundTruthBanner } from "@/components/test-user-ground-truth-banner"

interface LayoutProps {
  children: React.ReactNode
  title?: string
  showBackButton?: boolean
  onBack?: () => void
  className?: string
}

const Layout = React.forwardRef<HTMLDivElement, LayoutProps>(
  ({ children, title, showBackButton, onBack, className }, ref) => {
    return (
      <div className={cn("min-h-screen bg-[#f5f0eb]", className)} ref={ref}>
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:top-2 focus:left-2 focus:bg-[#8b2500] focus:text-white focus:px-4 focus:py-2 focus:text-sm focus:font-semibold"
        >
          Skip to main content
        </a>

        {/* Header */}
        <header className="bg-white border-b border-[#d4c5b0] sticky top-0 z-40">
          <div className="mobile-padding py-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-4">
                {showBackButton && (
                  <button
                    onClick={onBack}
                    className="touch-target p-2 -ml-2 rounded-none hover:bg-[#faf6f0] transition-colors"
                    aria-label="Go back"
                  >
                    <ArrowLeft className="h-5 w-5" />
                  </button>
                )}
                <Link href="/" className="text-xl font-bold text-[#8b2500] hover:text-[#6d1d00] font-serif transition-colors">
                  SecondLook
                </Link>
                {title && <h1 className="text-lg font-semibold text-neutral-900 truncate hidden sm:block">{title}</h1>}
              </div>
              <AccountLink className="text-sm font-semibold text-[#8b2500] hover:text-[#6d1d00] underline-offset-4 hover:underline whitespace-nowrap" />
            </div>
          </div>
        </header>

        {/* Ground-truth banner: only renders when sessionStorage carries a
            testUserGroundTruth payload (set by the "Create Test User"
            shortcut on step-1). No-op for real patient sessions. */}
        <TestUserGroundTruthBanner />

        {/* Main Content */}
        <main id="main-content" className="flex-1">{children}</main>

        {/* Footer */}
        <footer className="bg-white border-t border-[#e5ddd3] pb-safe">
          <div className="mobile-padding py-6">
            <div className="text-center text-sm text-neutral-600">
              <p className="mb-2">
                SecondLook provides educational information only and is not a substitute for professional medical
                advice.
              </p>
              <p className="mb-3">Always consult with a qualified healthcare provider for medical concerns.</p>
              <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-neutral-500">
                <span>© Woggner Strategies, LLC · dba HoggHealth</span>
                <span className="hidden sm:inline">·</span>
                <Link href="/legal/terms" className="hover:text-[#8b2500] hover:underline">
                  Terms of Use
                </Link>
                <span className="hidden sm:inline">·</span>
                <Link href="/legal/privacy" className="hover:text-[#8b2500] hover:underline">
                  Privacy Policy
                </Link>
                <span className="hidden sm:inline">·</span>
                <span>Beta · Not a medical device</span>
              </div>
            </div>
          </div>
        </footer>
      </div>
    )
  },
)

Layout.displayName = "Layout"

export { Layout }
