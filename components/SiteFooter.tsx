import { ExternalLink, MessageSquare } from 'lucide-react'

export const PRINTKLOUD_FACEBOOK_URL =
  'https://www.facebook.com/profile.php?id=61598067446217'

export function FacebookMark({ className = 'size-4' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      <path d="M22 12.06C22 6.5 17.52 2 12 2S2 6.5 2 12.06c0 5.02 3.66 9.18 8.44 9.94v-7.03H7.9v-2.91h2.54V9.85c0-2.52 1.49-3.91 3.78-3.91 1.09 0 2.24.2 2.24.2v2.47h-1.26c-1.24 0-1.63.78-1.63 1.57v1.88h2.78l-.44 2.91h-2.34V22c4.78-.76 8.43-4.92 8.43-9.94Z" />
    </svg>
  )
}

export function SiteFooter() {
  return (
    <footer className="border-t border-white/[0.08] bg-[#090d16] text-slate-300">
      <div className="mx-auto flex max-w-[1600px] flex-col gap-4 px-4 py-6 sm:px-6 md:flex-row md:items-center md:justify-between lg:px-10">
        <div className="space-y-1">
          <p className="flex items-center gap-2 text-sm font-semibold text-white">
            <MessageSquare className="size-4 text-teal-300" aria-hidden="true" />
            Queries, Suggestions &amp; Updates
          </p>
          <p className="text-xs leading-relaxed text-slate-400">
            Have a question or suggestion? Message us on our official Facebook page — all PrintKloud updates and announcements are posted there.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <a
            href={PRINTKLOUD_FACEBOOK_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-[#1877F2]/40 bg-[#1877F2]/15 px-4 text-xs font-semibold text-sky-100 transition-colors hover:border-[#1877F2]/70 hover:bg-[#1877F2]/25 hover:text-white"
          >
            <FacebookMark className="size-4 text-[#4C9BFF]" />
            <span>PrintKloud on Facebook</span>
            <ExternalLink className="size-3.5 opacity-75" aria-hidden="true" />
          </a>
          <span className="text-[11px] text-slate-500">
            PrintKloud · printkloud.me
          </span>
        </div>
      </div>
    </footer>
  )
}
