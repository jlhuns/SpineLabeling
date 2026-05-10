import { Badge } from "@/components/ui/badge"
import type { WorkflowStatus } from "@/types/database"

const STATUS_STYLES: Record<WorkflowStatus, string> = {
  "Labeling":      "bg-blue-500/20 text-blue-300 border-blue-500/30",
  "Labeling Done": "bg-cyan-500/20 text-cyan-300 border-cyan-500/30",
  "QASO":          "bg-purple-500/20 text-purple-300 border-purple-500/30",
  "Needs Work":    "bg-orange-500/20 text-orange-300 border-orange-500/30",
  "Fixing":        "bg-yellow-500/20 text-yellow-300 border-yellow-500/30",
  "Fixing Done":   "bg-lime-500/20 text-lime-300 border-lime-500/30",
  "Approved":      "bg-green-500/20 text-green-300 border-green-500/30",
}

export function StatusBadge({ status }: { status: WorkflowStatus }) {
  return (
    <Badge
      variant="outline"
      className={`text-xs font-medium ${STATUS_STYLES[status]}`}
    >
      {status}
    </Badge>
  )
}
