import { create } from "zustand"
import { supabase } from "@/lib/supabase"
import type { Case, CaseImage, Annotation, WorkflowStatus } from "@/types/database"

interface CaseStore {
  // Active case
  activeCase: Case | null
  images: CaseImage[]
  activeImageId: string | null
  annotations: Record<string, Annotation[]>  // keyed by image_id

  // Actions
  loadCase: (caseId: string) => Promise<void>
  setActiveImage: (imageId: string) => void
  addAnnotation: (annotation: Omit<Annotation, "id" | "created_at">) => Promise<void>
  updateStatus: (caseId: string, toStatus: WorkflowStatus, notes?: string) => Promise<void>

  // Realtime
  subscribeToAnnotations: (caseId: string) => () => void
}

export const useCaseStore = create<CaseStore>((set, get) => ({
  activeCase: null,
  images: [],
  activeImageId: null,
  annotations: {},

  loadCase: async (caseId) => {
    const [caseRes, imagesRes] = await Promise.all([
      supabase.from("cases").select("*").eq("id", caseId).single(),
      supabase.from("case_images").select("*").eq("case_id", caseId).order("projection_angle_deg"),
    ])
    if (caseRes.error || imagesRes.error) return

    const images = (imagesRes.data ?? []) as CaseImage[]
    const firstImageId = images[0]?.id ?? null

    const annResults = await Promise.all(
      images.map((img) =>
        supabase.from("annotations").select("*").eq("image_id", img.id)
      )
    )
    const annotations: Record<string, Annotation[]> = {}
    images.forEach((img, i) => {
      annotations[img.id] = (annResults[i].data ?? []) as Annotation[]
    })

    set({
      activeCase: caseRes.data as Case,
      images,
      activeImageId: firstImageId,
      annotations,
    })
  },

  setActiveImage: (imageId) => set({ activeImageId: imageId }),

  addAnnotation: async (annotation) => {
    const { data, error } = await supabase
      .from("annotations")
      .insert(annotation as never)
      .select()
      .single()
    if (error || !data) return

    set((state) => ({
      annotations: {
        ...state.annotations,
        [annotation.image_id]: [
          ...(state.annotations[annotation.image_id] ?? []),
          data as Annotation,
        ],
      },
    }))
  },

  updateStatus: async (caseId, toStatus, notes) => {
    const currentStatus = get().activeCase?.status ?? null

    await Promise.all([
      supabase.from("cases").update({ status: toStatus } as never).eq("id", caseId),
      supabase.from("workflow_events").insert({
        case_id: caseId,
        from_status: currentStatus,
        to_status: toStatus,
        notes: notes ?? null,
        actor_id: null,
      } as never),
    ])

    set((state) => ({
      activeCase: state.activeCase
        ? { ...state.activeCase, status: toStatus }
        : null,
    }))
  },

  subscribeToAnnotations: (caseId) => {
    const channel = supabase
      .channel(`annotations:${caseId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "annotations",
        },
        (payload) => {
          const ann = payload.new as Annotation
          set((state) => ({
            annotations: {
              ...state.annotations,
              [ann.image_id]: [
                ...(state.annotations[ann.image_id] ?? []),
                ann,
              ],
            },
          }))
        }
      )
      .subscribe()

    return () => { supabase.removeChannel(channel) }
  },
}))
