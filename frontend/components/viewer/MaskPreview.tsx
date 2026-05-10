"use client"

import { useEffect, useRef } from "react"

interface MaskPreviewProps {
  progressRef: React.RefObject<{ x: number; y: number }[]>
  imageWidth: number | null
  imageHeight: number | null
}

export function MaskPreview({ progressRef, imageWidth, imageHeight }: MaskPreviewProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!imageWidth || !imageHeight) return
    const imgW = imageWidth
    const imgH = imageHeight

    let rafId: number

    function draw() {
      const canvas = canvasRef.current
      const container = containerRef.current
      if (!canvas || !container) { rafId = requestAnimationFrame(draw); return }

      const pts = progressRef.current ?? []

      // Size canvas to container
      const cw = container.clientWidth
      const ch = container.clientHeight
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw
        canvas.height = ch
      }

      const ctx = canvas.getContext("2d")
      if (!ctx) { rafId = requestAnimationFrame(draw); return }

      // Letterbox scale
      const scale = Math.min(cw / imgW, ch / imgH)
      const offX = (cw - imgW * scale) / 2
      const offY = (ch - imgH * scale) / 2

      // Background
      ctx.fillStyle = "#111"
      ctx.fillRect(0, 0, cw, ch)

      // Image bounding box outline
      ctx.strokeStyle = "#333"
      ctx.lineWidth = 1
      ctx.strokeRect(offX, offY, imgW * scale, imgH * scale)

      if (pts.length >= 2) {
        const toScreen = (p: { x: number; y: number }) => ({
          x: p.x * scale + offX,
          y: p.y * scale + offY,
        })

        // Filled polygon
        ctx.beginPath()
        pts.forEach((p, i) => {
          const { x, y } = toScreen(p)
          i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)
        })
        ctx.closePath()
        ctx.fillStyle = "rgba(255,255,255,0.85)"
        ctx.fill()

        // Outline + vertices
        ctx.strokeStyle = "#fff"
        ctx.lineWidth = 1.5
        ctx.stroke()

        pts.forEach((p) => {
          const { x, y } = toScreen(p)
          ctx.beginPath()
          ctx.arc(x, y, 3, 0, Math.PI * 2)
          ctx.fillStyle = "#fff"
          ctx.fill()
        })
      } else if (pts.length === 1) {
        const { x, y } = { x: pts[0].x * scale + offX, y: pts[0].y * scale + offY }
        ctx.beginPath()
        ctx.arc(x, y, 4, 0, Math.PI * 2)
        ctx.fillStyle = "#fff"
        ctx.fill()
      }

      rafId = requestAnimationFrame(draw)
    }

    rafId = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(rafId)
  }, [progressRef, imageWidth, imageHeight])

  return (
    <div ref={containerRef} className="w-full h-full bg-zinc-950">
      {(!imageWidth || !imageHeight) ? (
        <div className="flex items-center justify-center h-full text-zinc-700 text-xs">
          Select polygon tool and start drawing
        </div>
      ) : (
        <canvas ref={canvasRef} className="block w-full h-full" />
      )}
    </div>
  )
}
