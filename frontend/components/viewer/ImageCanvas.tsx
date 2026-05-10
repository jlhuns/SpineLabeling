"use client"

import {
  useEffect, useRef, useCallback,
  forwardRef, useImperativeHandle,
} from "react"
import type { Annotation } from "@/types/database"
import type { ActiveTool } from "./AnnotationToolbar"

export interface NewAnnotationPayload {
  type: Annotation["type"]
  data: Record<string, unknown>
  depthHint: Annotation["depth_hint"]
  vertebraLevel: string | null
}

export interface ImageCanvasRef {
  undo: () => void
  clearUserAnnotations: () => void
}

interface ImageCanvasProps {
  imageUrl: string
  imageWidth: number | null
  imageHeight: number | null
  annotations: Annotation[]
  activeTool: ActiveTool
  onAnnotationCreated: (payload: NewAnnotationPayload) => void
  onPolygonProgress?: (imagePoints: { x: number; y: number }[]) => void
}

let fabricModule: typeof import("fabric") | null = null
async function getFabric() {
  if (!fabricModule) fabricModule = await import("fabric")
  return fabricModule
}

// ── Coordinate helpers ─────────────────────────────────────────────────────
interface ImgTransform { left: number; top: number; scaleX: number; scaleY: number }

function canvasToImage(cx: number, cy: number, t: ImgTransform) {
  return { x: (cx - t.left) / t.scaleX, y: (cy - t.top) / t.scaleY }
}

function imageToCanvas(ix: number, iy: number, t: ImgTransform) {
  return { x: ix * t.scaleX + t.left, y: iy * t.scaleY + t.top }
}

// Convert a Fabric event's pointer into scene (object-space) coordinates,
// inverting whatever zoom/pan is applied via viewportTransform.
function scenePoint(canvas: import("fabric").Canvas, e: Event): { x: number; y: number } {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  if (typeof (canvas as any).getScenePoint === "function") {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (canvas as any).getScenePoint(e) as { x: number; y: number }
  }
  // Manual fallback: invert viewportTransform
  const vp = canvas.getViewportPoint(e as MouseEvent)
  const t = canvas.viewportTransform as number[]
  const det = t[0] * t[3] - t[1] * t[2]
  if (Math.abs(det) < 1e-10) return { x: vp.x, y: vp.y }
  return {
    x: (t[3] * (vp.x - t[4]) - t[2] * (vp.y - t[5])) / det,
    y: (t[0] * (vp.y - t[5]) - t[1] * (vp.x - t[4])) / det,
  }
}

function fabricPathToImagePoints(
  pathData: [string, ...number[]][],
  t: ImgTransform,
): { x: number; y: number }[] {
  return pathData
    .filter((cmd) => cmd.length >= 3)
    .map((cmd) => {
      const cx = cmd[cmd.length - 2] as number
      const cy = cmd[cmd.length - 1] as number
      return canvasToImage(cx, cy, t)
    })
}

function imagePointsToSVGPath(points: { x: number; y: number }[], t: ImgTransform): string {
  return points
    .map((p, i) => {
      const { x, y } = imageToCanvas(p.x, p.y, t)
      return `${i === 0 ? "M" : "L"} ${x} ${y}`
    })
    .join(" ")
}

// ── Component ──────────────────────────────────────────────────────────────

export const ImageCanvas = forwardRef<ImageCanvasRef, ImageCanvasProps>(
  function ImageCanvas(
    { imageUrl, imageWidth, imageHeight, annotations, activeTool, onAnnotationCreated, onPolygonProgress },
    ref,
  ) {
    const containerRef = useRef<HTMLDivElement>(null)
    const canvasElRef = useRef<HTMLCanvasElement>(null)
    const fabricRef = useRef<import("fabric").Canvas | null>(null)
    const imgTransformRef = useRef<ImgTransform | null>(null)

    // Latest stable refs for callbacks (so initCanvas deps stay minimal)
    const onPolygonProgressRef = useRef(onPolygonProgress)
    useEffect(() => { onPolygonProgressRef.current = onPolygonProgress }, [onPolygonProgress])

    // User-drawn objects (for undo)
    const userObjectsRef = useRef<import("fabric").FabricObject[]>([])

    // Edge-line state
    const lineStartRef = useRef<{ x: number; y: number } | null>(null)
    const tempLineRef = useRef<import("fabric").Line | null>(null)

    // Polygon state
    const polyPointsRef = useRef<{ x: number; y: number }[]>([])
    const polyGroupsRef = useRef<{ dot: import("fabric").Circle; line?: import("fabric").Line }[]>([])
    const polyPreviewLineRef = useRef<import("fabric").Line | null>(null)
    const polyFillPreviewRef = useRef<import("fabric").Path | null>(null)

    // Pan state
    const isDragging = useRef(false)
    const lastPos = useRef({ x: 0, y: 0 })

    // ── Imperative API ────────────────────────────────────────────────────
    useImperativeHandle(ref, () => ({
      undo() {
        const canvas = fabricRef.current
        if (!canvas) return
        if (polyPointsRef.current.length > 0) { undoLastPolyPoint(canvas); return }
        const last = userObjectsRef.current.pop()
        if (last) { canvas.remove(last); canvas.renderAll() }
      },
      clearUserAnnotations() {
        const canvas = fabricRef.current
        if (!canvas) return
        cancelPolygon(canvas)
        userObjectsRef.current.forEach((obj) => canvas.remove(obj))
        userObjectsRef.current = []
        canvas.renderAll()
      },
    }))

    // ── Polygon helpers ──────────────────────────────────────────────────
    function removeFillPreview(canvas: import("fabric").Canvas) {
      if (polyFillPreviewRef.current) {
        canvas.remove(polyFillPreviewRef.current)
        polyFillPreviewRef.current = null
      }
    }

    function cancelPolygon(canvas: import("fabric").Canvas) {
      polyGroupsRef.current.forEach(({ dot, line }) => { canvas.remove(dot); if (line) canvas.remove(line) })
      if (polyPreviewLineRef.current) canvas.remove(polyPreviewLineRef.current)
      removeFillPreview(canvas)
      polyGroupsRef.current = []
      polyPointsRef.current = []
      polyPreviewLineRef.current = null
      onPolygonProgressRef.current?.([])
    }

    function undoLastPolyPoint(canvas: import("fabric").Canvas) {
      const group = polyGroupsRef.current.pop()
      if (!group) return
      canvas.remove(group.dot)
      if (group.line) canvas.remove(group.line)
      polyPointsRef.current.pop()
      if (polyPreviewLineRef.current) { canvas.remove(polyPreviewLineRef.current); polyPreviewLineRef.current = null }
      removeFillPreview(canvas)

      const pts = polyPointsRef.current
      if (pts.length > 0) {
        getFabric().then((fabric) => {
          const last = pts[pts.length - 1]
          const prev = new fabric.Line([last.x, last.y, last.x, last.y], {
            stroke: activeTool.color, strokeWidth: activeTool.strokeWidth,
            selectable: false, evented: false, opacity: 0.5, strokeDashArray: [6, 4],
          })
          polyPreviewLineRef.current = prev
          canvas.add(prev)
          canvas.renderAll()
        })
      } else {
        canvas.renderAll()
      }
    }

    async function closePolygon(canvas: import("fabric").Canvas) {
      const fabric = await getFabric()
      const pts = polyPointsRef.current
      const t = imgTransformRef.current

      // Clean up temp objects
      polyGroupsRef.current.forEach(({ dot, line }) => { canvas.remove(dot); if (line) canvas.remove(line) })
      if (polyPreviewLineRef.current) canvas.remove(polyPreviewLineRef.current)
      removeFillPreview(canvas)
      polyGroupsRef.current = []
      polyPreviewLineRef.current = null

      if (pts.length < 3) { polyPointsRef.current = []; onPolygonProgressRef.current?.([]); canvas.renderAll(); return }

      // Commit final polygon
      const fabricPts = pts.map((p) => ({ x: p.x, y: p.y }))
      const poly = new fabric.Polygon(fabricPts, {
        fill: activeTool.color + "26",
        stroke: activeTool.color,
        strokeWidth: activeTool.strokeWidth,
        selectable: false, evented: false,
        opacity: activeTool.opacity,
      })
      canvas.add(poly)
      canvas.renderAll()
      userObjectsRef.current.push(poly)

      if (t) {
        const imgPoints = pts.map((p) => canvasToImage(p.x, p.y, t))
        onAnnotationCreated({
          type: "polygon",
          data: { points: imgPoints, strokeColor: activeTool.color, strokeWidth: activeTool.strokeWidth, opacity: activeTool.opacity },
          depthHint: activeTool.depthHint,
          vertebraLevel: activeTool.vertebraLevel,
        })
      }

      polyPointsRef.current = []
      onPolygonProgressRef.current?.([])
    }

    // ── Render existing annotations ─────────────────────────────────────
    const renderAnnotations = useCallback(
      async (canvas: import("fabric").Canvas) => {
        const fabric = await getFabric()
        const t = imgTransformRef.current
        if (!t) return

        for (const ann of annotations) {
          if (ann.source !== "import" && ann.source !== "user") continue
          let obj: import("fabric").FabricObject | null = null

          if (ann.type === "edge_line") {
            const d = ann.data as { x1: number; y1: number; x2: number; y2: number; color: string }
            const s = imageToCanvas(d.x1, d.y1, t)
            const e = imageToCanvas(d.x2, d.y2, t)
            obj = new fabric.Line([s.x, s.y, e.x, e.y], {
              stroke: d.color ?? "#00ff88", strokeWidth: 2,
              selectable: false, evented: false, opacity: 0.7,
            })
          } else if (ann.type === "free_paint") {
            const d = ann.data as { path: { x: number; y: number }[]; color: string; strokeWidth: number; opacity: number }
            if (!d.path?.length) continue
            obj = new fabric.Path(imagePointsToSVGPath(d.path, t), {
              stroke: d.color, strokeWidth: d.strokeWidth,
              fill: null as unknown as string,
              selectable: false, evented: false, opacity: d.opacity,
            })
          } else if (ann.type === "polygon") {
            const d = ann.data as { points: { x: number; y: number }[]; strokeColor: string; strokeWidth: number; opacity: number }
            if (!d.points?.length) continue
            obj = new fabric.Polygon(d.points.map((p) => imageToCanvas(p.x, p.y, t)), {
              fill: d.strokeColor + "26", stroke: d.strokeColor, strokeWidth: d.strokeWidth,
              selectable: false, evented: false, opacity: d.opacity,
            })
          }

          if (obj) canvas.add(obj)
        }
        canvas.renderAll()
      },
      [annotations],
    )

    // ── Tool mode switching ──────────────────────────────────────────────
    const applyTool = useCallback(
      async (canvas: import("fabric").Canvas) => {
        const fabric = await getFabric()

        canvas.isDrawingMode = false
        lineStartRef.current = null
        if (tempLineRef.current) { canvas.remove(tempLineRef.current); tempLineRef.current = null }
        cancelPolygon(canvas)
        canvas.off("mouse:down")
        canvas.off("mouse:move")
        canvas.off("mouse:up")
        canvas.off("mouse:dblclick")
        canvas.off("mouse:wheel")
        canvas.off("path:created")
        canvas.renderAll()

        const t = imgTransformRef.current

        // ── Pan ─────────────────────────────────────────────────────────
        if (activeTool.type === "pan") {
          canvas.defaultCursor = "grab"
          canvas.on("mouse:down", (opt) => {
            isDragging.current = true
            canvas.defaultCursor = "grabbing"
            lastPos.current = { x: (opt.e as MouseEvent).clientX, y: (opt.e as MouseEvent).clientY }
          })
          canvas.on("mouse:move", (opt) => {
            if (!isDragging.current) return
            const e = opt.e as MouseEvent
            const vpt = canvas.viewportTransform as number[]
            vpt[4] += e.clientX - lastPos.current.x
            vpt[5] += e.clientY - lastPos.current.y
            lastPos.current = { x: e.clientX, y: e.clientY }
            canvas.requestRenderAll()
          })
          canvas.on("mouse:up", () => {
            isDragging.current = false
            canvas.defaultCursor = "grab"
          })
        }

        // ── Brush ────────────────────────────────────────────────────────
        if (activeTool.type === "brush") {
          canvas.isDrawingMode = true
          const brush = new fabric.PencilBrush(canvas)
          brush.color = activeTool.color
          brush.width = activeTool.strokeWidth
          canvas.freeDrawingBrush = brush
          canvas.freeDrawingCursor = "crosshair"

          canvas.on("path:created", (opt: { path: import("fabric").Path }) => {
            const path = opt.path
            if (!t) return
            const rawPath = path.path as unknown as [string, ...number[]][]
            const points = fabricPathToImagePoints(rawPath, t)
            path.set({ selectable: false, evented: false, opacity: activeTool.opacity })
            canvas.renderAll()
            userObjectsRef.current.push(path)
            onAnnotationCreated({
              type: "free_paint",
              data: { path: points, color: activeTool.color, strokeWidth: activeTool.strokeWidth, opacity: activeTool.opacity },
              depthHint: activeTool.depthHint,
              vertebraLevel: activeTool.vertebraLevel,
            })
          })
        }

        // ── Edge line ────────────────────────────────────────────────────
        if (activeTool.type === "edge_line") {
          canvas.defaultCursor = "crosshair"

          canvas.on("mouse:move", (opt) => {
            if (!lineStartRef.current || !tempLineRef.current) return
            const p = scenePoint(canvas, opt.e)
            tempLineRef.current.set({ x2: p.x, y2: p.y })
            canvas.renderAll()
          })

          canvas.on("mouse:down", (opt) => {
            const p = scenePoint(canvas, opt.e)
            if (!lineStartRef.current) {
              lineStartRef.current = p
              const temp = new fabric.Line([p.x, p.y, p.x, p.y], {
                stroke: activeTool.color, strokeWidth: activeTool.strokeWidth,
                selectable: false, evented: false, opacity: 0.6, strokeDashArray: [6, 4],
              })
              tempLineRef.current = temp
              canvas.add(temp)
            } else {
              const start = lineStartRef.current
              if (tempLineRef.current) canvas.remove(tempLineRef.current)
              tempLineRef.current = null
              lineStartRef.current = null

              const line = new fabric.Line([start.x, start.y, p.x, p.y], {
                stroke: activeTool.color, strokeWidth: activeTool.strokeWidth,
                selectable: false, evented: false, opacity: activeTool.opacity,
              })
              canvas.add(line)
              canvas.renderAll()
              userObjectsRef.current.push(line)

              if (t) {
                const imgStart = canvasToImage(start.x, start.y, t)
                const imgEnd = canvasToImage(p.x, p.y, t)
                onAnnotationCreated({
                  type: "edge_line",
                  data: { x1: imgStart.x, y1: imgStart.y, x2: imgEnd.x, y2: imgEnd.y, color: activeTool.color },
                  depthHint: activeTool.depthHint,
                  vertebraLevel: activeTool.vertebraLevel,
                })
              }
            }
          })
        }

        // ── Polygon ──────────────────────────────────────────────────────
        if (activeTool.type === "polygon") {
          canvas.defaultCursor = "crosshair"

          canvas.on("mouse:move", (opt) => {
            const p = scenePoint(canvas, opt.e)
            const pts = polyPointsRef.current

            // Update dashed preview line (last point → cursor)
            if (polyPreviewLineRef.current && pts.length > 0) {
              polyPreviewLineRef.current.set({ x2: p.x, y2: p.y })
            }

            // Live fill preview after ≥ 2 vertices
            if (pts.length >= 2) {
              const allPts = [...pts, p]
              const pathStr = allPts.map((q, i) => `${i === 0 ? "M" : "L"} ${q.x} ${q.y}`).join(" ") + " Z"
              removeFillPreview(canvas)
              const fp = new fabric.Path(pathStr, {
                fill: activeTool.color + "30",
                stroke: activeTool.color,
                strokeWidth: 1,
                strokeDashArray: [6, 3],
                selectable: false, evented: false,
              })
              // Place just above the background image (index 1)
              canvas.add(fp)
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              ;(canvas as any).moveObjectTo?.(fp, 1)
              polyFillPreviewRef.current = fp
            }

            // Notify mask preview (image coordinates)
            if (t && pts.length >= 1) {
              const imgPts = [...pts, p].map((q) => canvasToImage(q.x, q.y, t))
              onPolygonProgressRef.current?.(imgPts)
            }

            canvas.renderAll()
          })

          canvas.on("mouse:down", (opt) => {
            const e = opt.e as MouseEvent
            if (e.detail >= 2) return // handled by dblclick

            const p = scenePoint(canvas, opt.e)
            const pts = polyPointsRef.current

            // Snap-close when near first vertex
            if (pts.length >= 3) {
              const first = pts[0]
              if (Math.hypot(p.x - first.x, p.y - first.y) < 16) {
                closePolygon(canvas)
                return
              }
            }

            // Vertex dot
            const dot = new fabric.Circle({
              left: p.x - 5, top: p.y - 5,
              radius: 5, fill: activeTool.color,
              stroke: "#000", strokeWidth: 1,
              selectable: false, evented: false,
            })
            canvas.add(dot)

            // Connecting line to previous vertex
            let connectingLine: import("fabric").Line | undefined
            if (pts.length > 0) {
              const prev = pts[pts.length - 1]
              connectingLine = new fabric.Line([prev.x, prev.y, p.x, p.y], {
                stroke: activeTool.color, strokeWidth: activeTool.strokeWidth,
                selectable: false, evented: false, opacity: 0.9,
              })
              canvas.add(connectingLine)
            }
            polyGroupsRef.current.push({ dot, line: connectingLine })
            pts.push({ x: p.x, y: p.y })

            // Update dashed preview line
            if (polyPreviewLineRef.current) canvas.remove(polyPreviewLineRef.current)
            const preview = new fabric.Line([p.x, p.y, p.x, p.y], {
              stroke: activeTool.color, strokeWidth: activeTool.strokeWidth,
              selectable: false, evented: false, opacity: 0.5, strokeDashArray: [6, 4],
            })
            polyPreviewLineRef.current = preview
            canvas.add(preview)
            canvas.renderAll()
          })

          canvas.on("mouse:dblclick", () => {
            const c = fabricRef.current
            if (!c) return
            // Remove the extra point added by the first click of the double-click
            undoLastPolyPoint(c)
            closePolygon(c)
          })
        }

        // Scroll-to-zoom always active
        canvas.on("mouse:wheel", (opt) => {
          const delta = opt.e.deltaY
          let zoom = canvas.getZoom()
          zoom *= 0.999 ** delta
          zoom = Math.max(0.1, Math.min(zoom, 20))
          canvas.zoomToPoint(new fabric.Point(opt.e.offsetX, opt.e.offsetY), zoom)
          opt.e.preventDefault()
        })
      },
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [activeTool, onAnnotationCreated],
    )

    // Stable refs so initCanvas only depends on imageUrl
    const applyToolRef = useRef(applyTool)
    const renderAnnotationsRef = useRef(renderAnnotations)
    useEffect(() => { applyToolRef.current = applyTool }, [applyTool])
    useEffect(() => { renderAnnotationsRef.current = renderAnnotations }, [renderAnnotations])

    // ── Canvas init (only re-runs when imageUrl changes) ─────────────────
    const initCanvas = useCallback(async () => {
      if (!canvasElRef.current || !containerRef.current) return
      const fabric = await getFabric()

      if (fabricRef.current) { fabricRef.current.dispose(); fabricRef.current = null }
      userObjectsRef.current = []
      imgTransformRef.current = null

      const container = containerRef.current
      const width = container.clientWidth
      const height = container.clientHeight

      const canvas = new fabric.Canvas(canvasElRef.current, {
        selection: false, backgroundColor: "#0a0a0a", width, height,
      })
      fabricRef.current = canvas

      const img = await fabric.FabricImage.fromURL(imageUrl, { crossOrigin: "anonymous" })
      if (fabricRef.current !== canvas) return // disposed mid-flight

      const scale = Math.min((width * 0.95) / img.width!, (height * 0.95) / img.height!)
      const left = (width - img.width! * scale) / 2
      const top = (height - img.height! * scale) / 2
      img.set({ left, top, scaleX: scale, scaleY: scale, selectable: false, evented: false })
      canvas.add(img)
      imgTransformRef.current = { left, top, scaleX: scale, scaleY: scale }

      await renderAnnotationsRef.current(canvas)
      if (fabricRef.current !== canvas) return

      await applyToolRef.current(canvas)
      if (fabricRef.current !== canvas) return

      canvas.renderAll()
    }, [imageUrl])

    // Re-apply tool on tool change (no canvas re-init)
    useEffect(() => {
      if (fabricRef.current) applyTool(fabricRef.current)
    }, [applyTool])

    // Init when image URL changes
    useEffect(() => {
      initCanvas()
      return () => { fabricRef.current?.dispose(); fabricRef.current = null }
    }, [initCanvas])

    // Middle-mouse pan — works with every tool including brush drawing mode
    useEffect(() => {
      const container = containerRef.current
      if (!container) return

      let midDown = false
      let lastX = 0, lastY = 0

      function onMouseDown(e: MouseEvent) {
        if (e.button !== 1) return
        midDown = true
        lastX = e.clientX
        lastY = e.clientY
        e.preventDefault() // suppress browser auto-scroll cursor
      }
      function onMouseMove(e: MouseEvent) {
        if (!midDown) return
        const canvas = fabricRef.current
        if (!canvas) return
        const vpt = canvas.viewportTransform as number[]
        vpt[4] += e.clientX - lastX
        vpt[5] += e.clientY - lastY
        lastX = e.clientX
        lastY = e.clientY
        canvas.requestRenderAll()
      }
      function onMouseUp(e: MouseEvent) {
        if (e.button !== 1) return
        midDown = false
      }

      container.addEventListener("mousedown", onMouseDown)
      // Move/up on document so panning continues when cursor leaves the canvas
      document.addEventListener("mousemove", onMouseMove)
      document.addEventListener("mouseup", onMouseUp)
      return () => {
        container.removeEventListener("mousedown", onMouseDown)
        document.removeEventListener("mousemove", onMouseMove)
        document.removeEventListener("mouseup", onMouseUp)
      }
    }, [])

    // Ctrl+Z / Escape keyboard shortcuts
    useEffect(() => {
      function onKey(e: KeyboardEvent) {
        if ((e.ctrlKey || e.metaKey) && e.key === "z") {
          const canvas = fabricRef.current
          if (!canvas) return
          if (polyPointsRef.current.length > 0) { undoLastPolyPoint(canvas); return }
          const last = userObjectsRef.current.pop()
          if (last) { canvas.remove(last); canvas.renderAll() }
        }
        if (e.key === "Escape") {
          const canvas = fabricRef.current
          if (canvas && polyPointsRef.current.length > 0) cancelPolygon(canvas)
        }
      }
      window.addEventListener("keydown", onKey)
      return () => window.removeEventListener("keydown", onKey)
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    // Resize observer
    useEffect(() => {
      if (!containerRef.current) return
      const observer = new ResizeObserver(() => {
        const c = fabricRef.current
        const container = containerRef.current
        if (!c || !container) return
        c.setDimensions({ width: container.clientWidth, height: container.clientHeight })
        c.renderAll()
      })
      observer.observe(containerRef.current)
      return () => observer.disconnect()
    }, [])

    void imageWidth; void imageHeight

    return (
      <div ref={containerRef} className="w-full h-full">
        <canvas ref={canvasElRef} />
      </div>
    )
  },
)
