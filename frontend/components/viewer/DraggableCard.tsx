"use client"

import { ReactNode } from "react"
import { Rnd } from "react-rnd"
import { GripHorizontal } from "lucide-react"

interface DraggableCardProps {
  title: string
  defaultX: number
  defaultY: number
  defaultWidth: number
  defaultHeight: number
  minWidth?: number
  minHeight?: number
  children: ReactNode
  bodyClassName?: string
}

export function DraggableCard({
  title,
  defaultX,
  defaultY,
  defaultWidth,
  defaultHeight,
  minWidth = 160,
  minHeight = 100,
  children,
  bodyClassName = "",
}: DraggableCardProps) {
  return (
    <Rnd
      default={{ x: defaultX, y: defaultY, width: defaultWidth, height: defaultHeight }}
      minWidth={minWidth}
      minHeight={minHeight}
      dragHandleClassName="card-drag-handle"
      bounds="parent"
      style={{ position: "absolute" }}
    >
      <div className="w-full h-full flex flex-col bg-zinc-900 border border-zinc-700 rounded-lg shadow-2xl overflow-hidden">
        {/* Title bar — drag handle */}
        <div className="card-drag-handle flex items-center gap-2 px-3 py-2 bg-zinc-800 border-b border-zinc-700 cursor-grab active:cursor-grabbing select-none flex-shrink-0">
          <GripHorizontal className="w-3.5 h-3.5 text-zinc-600" />
          <span className="text-[11px] font-medium text-zinc-300 tracking-wide">{title}</span>
        </div>
        {/* Body */}
        <div className={`flex-1 min-h-0 overflow-hidden ${bodyClassName}`}>
          {children}
        </div>
      </div>
    </Rnd>
  )
}
