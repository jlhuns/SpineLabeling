"use client"

import Link from "next/link"
import { Card, CardContent, CardHeader } from "@/components/ui/card"
import { StatusBadge } from "@/components/workflow/StatusBadge"
import type { Case } from "@/types/database"

interface CaseCardProps {
  case_: Case
  imageCount?: number
}

export function CaseCard({ case_, imageCount }: CaseCardProps) {
  const meta = case_.metadata
  const updated = new Date(case_.updated_at).toLocaleDateString()

  return (
    <Link href={`/cases/${case_.id}`}>
      <Card className="bg-zinc-900 border-zinc-800 hover:border-zinc-600 hover:bg-zinc-800/80 transition-colors cursor-pointer h-full">
        <CardHeader className="pb-2 flex flex-row items-start justify-between gap-2">
          <div>
            <p className="text-xs text-zinc-500 font-mono">{case_.patient_ref}</p>
            <p className="text-sm font-medium text-zinc-100 mt-0.5">
              {meta.gender ?? "—"}, {meta.age != null ? `${meta.age}y` : "—"}
            </p>
          </div>
          <StatusBadge status={case_.status} />
        </CardHeader>

        <CardContent className="pt-0 space-y-2">
          <div className="flex items-center gap-3 text-xs text-zinc-500">
            <span>{imageCount != null ? `${imageCount} view${imageCount !== 1 ? "s" : ""}` : "—"}</span>
            <span>·</span>
            <span>{case_.dataset}</span>
          </div>

          {meta.disorders && meta.disorders.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {(meta.disorders as string[]).map((d) => (
                <span
                  key={d}
                  className="text-xs px-1.5 py-0.5 rounded bg-red-500/10 text-red-400 border border-red-500/20"
                >
                  {d}
                </span>
              ))}
            </div>
          )}

          <p className="text-xs text-zinc-600">Updated {updated}</p>
        </CardContent>
      </Card>
    </Link>
  )
}
