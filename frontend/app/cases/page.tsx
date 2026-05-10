"use client"

export const dynamic = "force-dynamic"

import { useEffect, useState } from "react"
import { supabase } from "@/lib/supabase"
import { CaseCard } from "@/components/cases/CaseCard"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import type { Case, WorkflowStatus } from "@/types/database"

const ALL_STATUSES: WorkflowStatus[] = [
  "Labeling", "Labeling Done", "QASO",
  "Needs Work", "Fixing", "Fixing Done", "Approved",
]

interface CaseWithCount extends Case {
  image_count: number
}

export default function CasesPage() {
  const [cases, setCases] = useState<CaseWithCount[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [search, setSearch] = useState("")
  const [statusFilter, setStatusFilter] = useState<string>("all")

  useEffect(() => {
    async function load() {
      // Fetch cases and image counts in parallel with two simple queries
      const [casesRes, countsRes] = await Promise.all([
        supabase.from("cases").select("*").order("updated_at", { ascending: false }),
        supabase.from("case_images").select("case_id"),
      ])

      if (casesRes.error) {
        setLoadError(casesRes.error.message)
        setLoading(false)
        return
      }

      // Count images per case client-side from the flat list
      const countMap: Record<string, number> = {}
      for (const row of countsRes.data ?? []) {
        countMap[row.case_id] = (countMap[row.case_id] ?? 0) + 1
      }

      const mapped = (casesRes.data ?? []).map((row) => ({
        ...row,
        image_count: countMap[row.id] ?? 0,
      }))
      setCases(mapped)
      setLoading(false)
    }
    load()
  }, [])

  const filtered = cases.filter((c) => {
    const matchSearch =
      !search ||
      c.patient_ref.toLowerCase().includes(search.toLowerCase()) ||
      String(c.metadata?.age ?? "").includes(search)
    const matchStatus = statusFilter === "all" || c.status === statusFilter
    return matchSearch && matchStatus
  })

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      {/* Header */}
      <header className="border-b border-zinc-800 px-6 py-4 flex items-center justify-between">
        <h1 className="text-lg font-semibold tracking-tight">SpineLabeling</h1>
        <span className="text-xs text-zinc-500">{cases.length} cases</span>
      </header>

      <main className="p-6 space-y-5">
        {/* Filters */}
        <div className="flex gap-3">
          <Input
            placeholder="Search patient ref or age…"
            value={search}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setSearch(e.target.value)}
            className="max-w-xs bg-zinc-900 border-zinc-700 text-zinc-100 placeholder:text-zinc-600"
          />
          <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v ?? "all")}>
            <SelectTrigger className="w-44 bg-zinc-900 border-zinc-700 text-zinc-100">
              <SelectValue placeholder="All statuses" />
            </SelectTrigger>
            <SelectContent className="bg-zinc-900 border-zinc-700">
              <SelectItem value="all">All statuses</SelectItem>
              {ALL_STATUSES.map((s) => (
                <SelectItem key={s} value={s}>{s}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* Grid */}
        {loadError ? (
          <div className="text-red-400 text-sm bg-red-500/10 border border-red-500/20 rounded-md p-4">
            <p className="font-medium mb-1">Failed to load cases</p>
            <p className="font-mono text-xs">{loadError}</p>
          </div>
        ) : loading ? (
          <div className="text-zinc-500 text-sm">Loading cases…</div>
        ) : filtered.length === 0 ? (
          <div className="text-zinc-500 text-sm">No cases found.</div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
            {filtered.map((c) => (
              <CaseCard key={c.id} case_={c} imageCount={c.image_count} />
            ))}
          </div>
        )}
      </main>
    </div>
  )
}
