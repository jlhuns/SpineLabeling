"use client"

export const dynamic = "force-dynamic"

import { useEffect } from "react"
import { useParams, useRouter } from "next/navigation"
import Link from "next/link"
import { ChevronLeft } from "lucide-react"
import { useCaseStore } from "@/store/caseStore"
import { StatusBadge } from "@/components/workflow/StatusBadge"
import { MultiViewPanel } from "@/components/viewer/MultiViewPanel"

export default function CasePage() {
  const { id } = useParams<{ id: string }>()
  const router = useRouter()
  const { activeCase, images, loadCase } = useCaseStore()

  useEffect(() => {
    if (id) loadCase(id)
  }, [id, loadCase])

  if (!activeCase) {
    return (
      <div className="min-h-screen bg-zinc-950 flex items-center justify-center">
        <p className="text-zinc-500 text-sm animate-pulse">Loading case…</p>
      </div>
    )
  }

  const meta = activeCase.metadata

  return (
    <div className="h-screen overflow-hidden bg-zinc-950 text-zinc-100 flex flex-col">
      {/* Header */}
      <header className="flex-shrink-0 border-b border-zinc-800 px-4 py-3 flex items-center gap-4">
        <Link
          href="/cases"
          className="flex items-center gap-1 text-zinc-400 hover:text-zinc-100 transition-colors text-sm"
        >
          <ChevronLeft className="w-4 h-4" />
          Cases
        </Link>

        <div className="h-4 w-px bg-zinc-800" />

        <div className="flex items-center gap-3 flex-1 min-w-0">
          <span className="font-mono text-sm text-zinc-300">{activeCase.patient_ref}</span>
          {meta.gender && <span className="text-xs text-zinc-500">{meta.gender}</span>}
          {meta.age != null && <span className="text-xs text-zinc-500">{meta.age}y</span>}
          <StatusBadge status={activeCase.status} />
          <span className="text-xs text-zinc-600 ml-1">{activeCase.dataset}</span>
        </div>

        <span className="text-xs text-zinc-600 flex-shrink-0">
          {images.length} view{images.length !== 1 ? "s" : ""}
        </span>
      </header>

      {/* Main content — full remaining height */}
      <div className="flex-1 min-h-0">
        {images.length === 0 ? (
          <div className="h-full flex items-center justify-center text-zinc-600 text-sm">
            No images for this case.
          </div>
        ) : (
          <MultiViewPanel images={images} />
        )}
      </div>
    </div>
  )
}
