'use client'

import type { ReactNode } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import {
  BookOpen,
  LayoutGrid,
  MapPin,
  Printer,
  ShieldCheck,
  Tag,
  Wallet,
} from 'lucide-react'
import { Navbar } from '@/components/Navbar'
import { cn } from '@/lib/utils'

interface AdminNavItem {
  label: string
  href: string
  icon: typeof Printer
  badge?: string
  accent: string
}

const OPERATIONS_NAV: AdminNavItem[] = [
  {
    label: 'Print Queue',
    href: '/admin',
    icon: Printer,
    accent: 'text-teal-300',
  },
  {
    label: 'Eco Stamp Sheets',
    href: '/admin/stamp-sheets',
    icon: LayoutGrid,
    badge: '4 / 6',
    accent: 'text-emerald-300',
  },
]

const PRIVILEGES_NAV: AdminNavItem[] = [
  {
    label: 'User Credits',
    href: '/admin/credits',
    icon: Wallet,
    accent: 'text-teal-300',
  },
  {
    label: 'Promo Codes',
    href: '/admin/promo-codes',
    icon: Tag,
    accent: 'text-emerald-300',
  },
  {
    label: 'Receiving Places',
    href: '/admin/receiving-places',
    icon: MapPin,
    accent: 'text-violet-300',
  },
  {
    label: 'Class Lectures',
    href: '/admin/lectures',
    icon: BookOpen,
    accent: 'text-cyan-300',
  },
]

const ALL_ADMIN_NAV: AdminNavItem[] = [...OPERATIONS_NAV, ...PRIVILEGES_NAV]

function isRouteActive(pathname: string, href: string) {
  if (href === '/admin') return pathname === '/admin'
  return pathname === href || pathname.startsWith(`${href}/`)
}

export function AdminShell({ children }: { children: ReactNode }) {
  const pathname = usePathname()

  return (
    <div className="min-h-screen bg-[#090d16] text-slate-100">
      <Navbar />

      {/* Mobile / Tablet compact admin navigation strip */}
      <div className="border-b border-white/[0.07] bg-[#0b101b] px-4 py-2.5 lg:hidden">
        <nav aria-label="Admin navigation" className="flex gap-1.5 overflow-x-auto pb-0.5">
          {ALL_ADMIN_NAV.map((item) => {
            const Icon = item.icon
            const active = isRouteActive(pathname, item.href)
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors',
                  active
                    ? 'border-teal-300/35 bg-teal-300/12 text-white'
                    : 'border-white/[0.07] bg-white/[0.02] text-slate-400 hover:bg-white/[0.05] hover:text-slate-100',
                )}
              >
                <Icon className={cn('size-3.5', active ? item.accent : 'text-slate-500')} />
                <span>{item.label}</span>
              </Link>
            )
          })}
        </nav>
      </div>

      <div className="mx-auto flex max-w-[1720px]">
        {/* Desktop Admin Sidebar */}
        <aside
          aria-label="Admin privileges sidebar"
          className="hidden lg:sticky lg:top-[68px] lg:flex lg:h-[calc(100vh-68px)] lg:w-64 lg:shrink-0 lg:flex-col lg:justify-between lg:border-r lg:border-white/[0.07] lg:bg-[#0b101b] lg:px-4 lg:py-6"
        >
          <div className="space-y-6 overflow-y-auto">
            <div className="flex items-center gap-2.5 px-2.5">
              <span className="flex size-8 items-center justify-center rounded-lg border border-teal-300/25 bg-teal-300/10 text-teal-200">
                <ShieldCheck className="size-4" aria-hidden="true" />
              </span>
              <div>
                <p className="text-xs font-semibold tracking-wide text-white">Admin Console</p>
                <p className="text-[10px] text-slate-500">PrintKloud Operator</p>
              </div>
            </div>

            <div>
              <p className="px-2.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
                Operations
              </p>
              <nav className="mt-2 space-y-1">
                {OPERATIONS_NAV.map((item) => {
                  const Icon = item.icon
                  const active = isRouteActive(pathname, item.href)
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-sm font-medium transition-colors',
                        active
                          ? 'border-teal-300/30 bg-teal-300/10 text-white shadow-sm'
                          : 'border-transparent text-slate-400 hover:bg-white/[0.04] hover:text-slate-100',
                      )}
                    >
                      <span className="flex items-center gap-2.5">
                        <Icon
                          className={cn('size-4 shrink-0', active ? item.accent : 'text-slate-500')}
                          aria-hidden="true"
                        />
                        <span>{item.label}</span>
                      </span>
                      {item.badge && (
                        <span className="rounded bg-white/[0.07] px-1.5 py-0.5 font-mono text-[10px] text-emerald-200">
                          {item.badge}
                        </span>
                      )}
                    </Link>
                  )
                })}
              </nav>
            </div>

            <div>
              <p className="px-2.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
                Admin Privileges
              </p>
              <nav className="mt-2 space-y-1">
                {PRIVILEGES_NAV.map((item) => {
                  const Icon = item.icon
                  const active = isRouteActive(pathname, item.href)
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-sm font-medium transition-colors',
                        active
                          ? 'border-teal-300/30 bg-teal-300/10 text-white shadow-sm'
                          : 'border-transparent text-slate-400 hover:bg-white/[0.04] hover:text-slate-100',
                      )}
                    >
                      <Icon
                        className={cn('size-4 shrink-0', active ? item.accent : 'text-slate-500')}
                        aria-hidden="true"
                      />
                      <span>{item.label}</span>
                    </Link>
                  )
                })}
              </nav>
            </div>
          </div>

          <div className="mt-6 rounded-xl border border-white/[0.07] bg-[#101722] px-3.5 py-3">
            <div className="flex items-center gap-2.5">
              <span className="relative flex size-2.5">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-40" />
                <span className="relative inline-flex size-2.5 rounded-full bg-emerald-400" />
              </span>
              <div>
                <p className="text-xs font-medium text-slate-200">Operator online</p>
                <p className="text-[10px] text-slate-500">KUET · Khulna</p>
              </div>
            </div>
          </div>
        </aside>

        {/* Main Content */}
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </div>
  )
}
