"use client"

import { useState, useRef, useCallback, useMemo } from "react"
import Image from "next/image"
import { X, GripVertical } from "lucide-react"
import { ImageCanvas } from "./ImageCanvas"
import { AnnotationToolbar, DEFAULT_TOOL } from "./AnnotationToolbar"
import { DraggableCard } from "./DraggableCard"
import { MaskPreview } from "./MaskPreview"
import { useCaseStore } from "@/store/caseStore"
import type { CaseImage, Annotation } from "@/types/database"
import type { ActiveTool } from "./AnnotationToolbar"
import type { ImageCanvasRef, NewAnnotationPayload } from "./ImageCanvas"

interface MultiViewPanelProps {
  images: CaseImage[]
}

function imagePublicUrl(storagePath: string): string {
  return `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/spine-images/${storagePath}`
}

function angleLabel(deg: number): string {
  if (deg === 0) return "AP 0°"
  if (deg === 90) return "LA 90°"
  return `${deg}°`
}

export function MultiViewPanel({ images }: MultiViewPanelProps) {
  const [activeTool, setActiveTool] = useState<ActiveTool>(DEFAULT_TOOL)

  // Work card: which images are open, which is focused
  const [workImageIds, setWorkImageIds] = useState<string[]>(() =>
    images[0] ? [images[0].id] : [],
  )
  const [activeWorkId, setActiveWorkId] = useState<string>(images[0]?.id ?? "")

  // Drag-over state for the work card drop zone
  const [workDragOver, setWorkDragOver] = useState(false)

  // Per-image canvas refs (keyed by image id)
  const canvasRefMap = useRef<Map<string, ImageCanvasRef | null>>(new Map())

  // Polygon progress ref — written by the active canvas, read by MaskPreview via rAF (no React state)
  const polyProgressRef = useRef<{ x: number; y: number }[]>([])

  const { annotations, addAnnotation } = useCaseStore()

  // Stable per-image annotation callbacks
  const annotationCallbacks = useMemo(() => {
    const map = new Map<string, (payload: NewAnnotationPayload) => void>()
    for (const id of workImageIds) {
      map.set(id, (payload: NewAnnotationPayload) => {
        addAnnotation({
          image_id: id,
          type: payload.type,
          data: payload.data as unknown as Annotation["data"],
          depth_hint: payload.depthHint,
          vertebra_level: payload.vertebraLevel,
          source: "user",
          created_by: null,
          diagnosis_code: null,
        })
      })
    }
    return map
  }, [workImageIds, addAnnotation])

  const addToWork = useCallback((id: string) => {
    setWorkImageIds((prev) => (prev.includes(id) ? prev : [...prev, id]))
    setActiveWorkId(id)
  }, [])

  const removeFromWork = useCallback((id: string) => {
    setWorkImageIds((prev) => {
      const next = prev.filter((x) => x !== id)
      return next
    })
    setActiveWorkId((prev) => (prev === id ? (workImageIds.find((x) => x !== id) ?? "") : prev))
  }, [workImageIds])

  const handlePolygonProgress = useCallback((pts: { x: number; y: number }[]) => {
    polyProgressRef.current = pts
  }, [])

  const activeWorkImage = images.find((i) => i.id === activeWorkId)

  if (images.length === 0) {
    return <div className="relative w-full h-full flex items-center justify-center text-zinc-600 text-sm">No images</div>
  }

  return (
    <div className="relative w-full h-full bg-zinc-950 overflow-hidden">

      {/* ── Views card ──────────────────────────────────────────────────── */}
      <DraggableCard
        title="Views"
        defaultX={10} defaultY={10}
        defaultWidth={150} defaultHeight={Math.min(images.length * 125 + 50, 580)}
        minWidth={120} minHeight={120}
        bodyClassName="overflow-y-auto"
      >
        <div className="flex flex-col gap-2 p-2">
          {images.map((img) => {
            const url = imagePublicUrl(img.storage_path)
            const inWork = workImageIds.includes(img.id)
            const annCount = (annotations[img.id] ?? []).filter((a) => a.source === "user").length
            return (
              <div
                key={img.id}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData("imageId", img.id)
                  e.dataTransfer.effectAllowed = "copy"
                }}
                onClick={() => addToWork(img.id)}
                className={`
                  group relative flex flex-col items-center gap-1 p-1.5 rounded-md border
                  transition-colors cursor-pointer select-none
                  ${inWork
                    ? "border-blue-500 bg-blue-500/10"
                    : "border-zinc-800 hover:border-zinc-500 bg-zinc-950 hover:bg-zinc-800/50"
                  }
                `}
              >
                <GripVertical className="absolute top-1 right-1 w-3 h-3 text-zinc-600 opacity-0 group-hover:opacity-100" />
                <div className="relative w-full aspect-[3/4] bg-zinc-800 rounded overflow-hidden">
                  <Image src={url} alt={img.filename} fill className="object-cover" sizes="120px" unoptimized />
                </div>
                <span className={`text-[10px] font-mono ${inWork ? "text-blue-300" : "text-zinc-500"}`}>
                  {angleLabel(img.projection_angle_deg)}
                </span>
                {annCount > 0 && (
                  <span className="text-[9px] text-zinc-600">{annCount} ann</span>
                )}
              </div>
            )
          })}
        </div>
      </DraggableCard>

      {/* ── Annotation tools card ────────────────────────────────────────── */}
      <DraggableCard
        title="Annotation Tools"
        defaultX={170} defaultY={10}
        defaultWidth={185} defaultHeight={600}
        minWidth={160} minHeight={300}
      >
        <AnnotationToolbar
          tool={activeTool}
          onChange={setActiveTool}
          onUndo={() => canvasRefMap.current.get(activeWorkId)?.undo()}
          onClear={() => canvasRefMap.current.get(activeWorkId)?.clearUserAnnotations()}
        />
      </DraggableCard>

      {/* ── Work card (multi-image) ──────────────────────────────────────── */}
      <DraggableCard
        title="Work"
        defaultX={365} defaultY={10}
        defaultWidth={870} defaultHeight={660}
        minWidth={300} minHeight={200}
      >
        <div
          className={`flex h-full transition-colors ${workDragOver ? "bg-blue-500/5 ring-1 ring-blue-500/40 ring-inset" : ""}`}
          onDragOver={(e) => { e.preventDefault(); setWorkDragOver(true) }}
          onDragLeave={() => setWorkDragOver(false)}
          onDrop={(e) => {
            e.preventDefault()
            setWorkDragOver(false)
            const id = e.dataTransfer.getData("imageId")
            if (id) addToWork(id)
          }}
        >
          {workImageIds.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center gap-2 text-zinc-600">
              <p className="text-sm">Drag images from Views or click a thumbnail</p>
            </div>
          ) : (
            workImageIds.map((id) => {
              const img = images.find((i) => i.id === id)
              if (!img) return null
              const url = imagePublicUrl(img.storage_path)
              const isActive = id === activeWorkId
              return (
                <div
                  key={id}
                  className={`flex flex-col flex-1 min-w-0 border-r border-zinc-800 last:border-r-0 ${isActive ? "ring-1 ring-blue-500/50 ring-inset" : ""}`}
                  onMouseDown={() => setActiveWorkId(id)}
                >
                  {/* Per-pane header */}
                  <div className="flex items-center justify-between px-2 py-1 bg-zinc-800/60 border-b border-zinc-700 flex-shrink-0">
                    <span className={`text-[10px] font-mono ${isActive ? "text-blue-300" : "text-zinc-400"}`}>
                      {angleLabel(img.projection_angle_deg)} — {img.filename}
                    </span>
                    <button
                      onMouseDown={(e) => e.stopPropagation()}
                      onClick={(e) => { e.stopPropagation(); removeFromWork(id) }}
                      className="ml-2 text-zinc-600 hover:text-zinc-200 transition-colors"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>

                  {/* Canvas */}
                  <div className="flex-1 min-h-0">
                    <ImageCanvas
                      key={id}
                      ref={(r) => { canvasRefMap.current.set(id, r) }}
                      imageUrl={url}
                      imageWidth={img.width_px}
                      imageHeight={img.height_px}
                      annotations={annotations[id] ?? []}
                      activeTool={isActive ? activeTool : { ...activeTool, type: "pan" }}
                      onAnnotationCreated={annotationCallbacks.get(id)!}
                      onPolygonProgress={isActive ? handlePolygonProgress : undefined}
                    />
                  </div>
                </div>
              )
            })
          )}
        </div>
      </DraggableCard>

      {/* ── Mask preview card ────────────────────────────────────────────── */}
      <DraggableCard
        title="Mask Preview"
        defaultX={365} defaultY={680}
        defaultWidth={280} defaultHeight={200}
        minWidth={150} minHeight={120}
      >
        <MaskPreview
          progressRef={polyProgressRef}
          imageWidth={activeWorkImage?.width_px ?? null}
          imageHeight={activeWorkImage?.height_px ?? null}
        />
      </DraggableCard>

      {/* ── Image info card ──────────────────────────────────────────────── */}
      {activeWorkImage && (
        <DraggableCard
          title="Image Info"
          defaultX={655} defaultY={680}
          defaultWidth={340} defaultHeight={110}
          minWidth={220} minHeight={80}
        >
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-xs text-zinc-400">
            <span className="font-mono font-medium text-zinc-200">{angleLabel(activeWorkImage.projection_angle_deg)}</span>
            {activeWorkImage.width_px && activeWorkImage.height_px && (
              <span>{activeWorkImage.width_px} × {activeWorkImage.height_px} px</span>
            )}
            <span>{activeWorkImage.pixel_spacing_mm} mm/px</span>
            <span className="text-zinc-600 font-mono">{activeWorkImage.filename}</span>
          </div>
          <p className="px-4 text-[10px] text-zinc-700">
            Scroll to zoom · Drag to pan · Esc = cancel polygon · Ctrl+Z = undo
          </p>
        </DraggableCard>
      )}
    </div>
  )
}
