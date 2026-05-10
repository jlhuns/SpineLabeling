"use client"

import { Slider } from "@/components/ui/slider"
import { Separator } from "@/components/ui/separator"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { Hand, Pencil, Minus, Pentagon, Undo2, Trash2 } from "lucide-react"
import type { DepthHint } from "@/types/database"

export type ToolType = "pan" | "brush" | "edge_line" | "polygon"

export interface ActiveTool {
  type: ToolType
  color: string
  strokeWidth: number
  opacity: number
  depthHint: DepthHint
  vertebraLevel: string | null
}

export const DEFAULT_TOOL: ActiveTool = {
  type: "pan",
  color: "#ff4444",
  strokeWidth: 4,
  opacity: 0.85,
  depthHint: "through",
  vertebraLevel: null,
}

interface AnnotationToolbarProps {
  tool: ActiveTool
  onChange: (tool: ActiveTool) => void
  onUndo: () => void
  onClear: () => void
  undoDisabled?: boolean
}

const TOOL_BUTTONS: { type: ToolType; label: string }[] = [
  { type: "pan",       label: "Pan / Zoom" },
  { type: "brush",     label: "Free-form brush" },
  { type: "edge_line", label: "Edge line (2-click)" },
  { type: "polygon",   label: "Polygon (click points, dbl-click to close)" },
]

const TOOL_ICONS: Record<ToolType, React.ReactNode> = {
  pan:       <Hand className="w-4 h-4" />,
  brush:     <Pencil className="w-4 h-4" />,
  edge_line: <Minus className="w-4 h-4" />,
  polygon:   <Pentagon className="w-4 h-4" />,
}

const DEPTH_HINTS: { value: DepthHint; label: string; description: string }[] = [
  { value: "through",   label: "Through",   description: "Full depth beam (default)" },
  { value: "surface",   label: "Surface",   description: "Anterior/near surface" },
  { value: "posterior", label: "Posterior", description: "Posterior/far surface" },
  { value: "internal",  label: "Internal",  description: "Inside mesh (pedicle, canal)" },
]

const PRESET_COLORS = [
  "#ff4444", "#ff8800", "#ffdd00",
  "#44ff88", "#44ddff", "#8844ff",
  "#ff44cc", "#ffffff",
]

export function AnnotationToolbar({
  tool,
  onChange,
  onUndo,
  onClear,
  undoDisabled,
}: AnnotationToolbarProps) {
  const set = (patch: Partial<ActiveTool>) => onChange({ ...tool, ...patch })

  return (
    <div className="flex flex-col gap-3 p-3 h-full bg-zinc-900 text-zinc-100 overflow-y-auto">

      {/* Tool selector */}
      <div>
        <p className="text-[10px] uppercase tracking-widest text-zinc-500 mb-2">Tool</p>
        <div className="grid grid-cols-2 gap-1">
          {TOOL_BUTTONS.map(({ type, label }) => (
            <Tooltip key={type}>
              <TooltipTrigger
                onClick={() => set({ type })}
                className={`
                  flex items-center justify-center h-9 rounded-md border transition-colors
                  ${tool.type === type
                    ? "bg-blue-600 border-blue-500 text-white"
                    : "bg-zinc-800 border-zinc-700 text-zinc-400 hover:border-zinc-500 hover:text-zinc-200"
                  }
                `}
              >
                {TOOL_ICONS[type]}
              </TooltipTrigger>
              <TooltipContent side="bottom">{label}</TooltipContent>
            </Tooltip>
          ))}
        </div>
      </div>

      <Separator className="bg-zinc-800" />

      {/* Color */}
      <div>
        <p className="text-[10px] uppercase tracking-widest text-zinc-500 mb-2">Color</p>
        <div className="grid grid-cols-4 gap-1 mb-2">
          {PRESET_COLORS.map((c) => (
            <button
              key={c}
              onClick={() => set({ color: c })}
              className={`
                h-7 rounded border-2 transition-transform hover:scale-110
                ${tool.color === c ? "border-white scale-110" : "border-transparent"}
              `}
              style={{ backgroundColor: c }}
            />
          ))}
        </div>
        <div className="flex items-center gap-2">
          <input
            type="color"
            value={tool.color}
            onChange={(e) => set({ color: e.target.value })}
            className="w-8 h-7 rounded cursor-pointer bg-transparent border border-zinc-700"
          />
          <span className="text-xs font-mono text-zinc-400">{tool.color}</span>
        </div>
      </div>

      {/* Size + opacity — only relevant when drawing */}
      {tool.type !== "pan" && (
        <>
          <Separator className="bg-zinc-800" />

          <div>
            <div className="flex justify-between mb-2">
              <p className="text-[10px] uppercase tracking-widest text-zinc-500">Size</p>
              <span className="text-xs text-zinc-400">{tool.strokeWidth}px</span>
            </div>
            <Slider
              min={1} max={40} step={1}
              value={[tool.strokeWidth]}
              onValueChange={(vals) => set({ strokeWidth: (vals as number[])[0] })}
              className="w-full"
            />
          </div>

          <div>
            <div className="flex justify-between mb-2">
              <p className="text-[10px] uppercase tracking-widest text-zinc-500">Opacity</p>
              <span className="text-xs text-zinc-400">{Math.round(tool.opacity * 100)}%</span>
            </div>
            <Slider
              min={0.1} max={1} step={0.05}
              value={[tool.opacity]}
              onValueChange={(vals) => set({ opacity: (vals as number[])[0] })}
              className="w-full"
            />
          </div>

          <Separator className="bg-zinc-800" />

          {/* Depth hint */}
          <div>
            <p className="text-[10px] uppercase tracking-widest text-zinc-500 mb-2">Depth (3D)</p>
            <Select
              value={tool.depthHint}
              onValueChange={(v) => set({ depthHint: v as DepthHint })}
            >
              <SelectTrigger className="h-8 text-xs bg-zinc-800 border-zinc-700">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="bg-zinc-900 border-zinc-700">
                {DEPTH_HINTS.map(({ value, label, description }) => (
                  <SelectItem key={value} value={value} className="text-xs">
                    <span className="font-medium">{label}</span>
                    <span className="text-zinc-500 ml-1">— {description}</span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </>
      )}

      {/* Actions */}
      <div className="mt-auto pt-2 flex flex-col gap-1">
        <Separator className="bg-zinc-800 mb-1" />
        <button
          onClick={onUndo}
          disabled={undoDisabled}
          className="flex items-center gap-2 px-3 py-2 rounded-md text-xs text-zinc-300 hover:bg-zinc-800 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
        >
          <Undo2 className="w-3.5 h-3.5" /> Undo
          <span className="ml-auto text-zinc-600">Ctrl+Z</span>
        </button>
        <button
          onClick={onClear}
          className="flex items-center gap-2 px-3 py-2 rounded-md text-xs text-red-400 hover:bg-red-500/10 transition-colors"
        >
          <Trash2 className="w-3.5 h-3.5" /> Clear all
        </button>
      </div>
    </div>
  )
}
