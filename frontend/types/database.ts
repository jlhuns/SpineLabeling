export type WorkflowStatus =
  | "Labeling"
  | "Labeling Done"
  | "QASO"
  | "Needs Work"
  | "Fixing"
  | "Fixing Done"
  | "Approved"

export type AnnotationType = "free_paint" | "edge_line" | "point" | "text" | "polygon"
export type DepthHint = "through" | "surface" | "posterior" | "internal"
export type FileType = "jpg" | "png" | "dcm"
export type ReconMethod = "biplanar" | "sart" | "fbp"

export interface Case {
  id: string
  patient_ref: string
  dataset: string
  status: WorkflowStatus
  metadata: {
    gender?: string
    age?: number
    disorders?: string[]
    [key: string]: unknown
  }
  created_at: string
  updated_at: string
}

export interface CaseImage {
  id: string
  case_id: string
  storage_path: string
  filename: string
  projection_angle_deg: number
  tilt_angle_deg: number
  pixel_spacing_mm: number
  width_px: number | null
  height_px: number | null
  file_type: FileType
  imported_annotations: unknown | null
  created_at: string
}

export interface Annotation {
  id: string
  image_id: string
  type: AnnotationType
  data: FreePaintData | EdgeLineData | PointData | TextData | PolygonData
  vertebra_level: string | null
  depth_hint: DepthHint
  source: "import" | "user"
  diagnosis_code: number | null
  created_by: string | null
  created_at: string
}

export interface FreePaintData {
  path: { x: number; y: number }[]
  color: string
  strokeWidth: number
  opacity: number
}

export interface EdgeLineData {
  x1: number; y1: number
  x2: number; y2: number
  edge?: "upper" | "lower"
  color: string
}

export interface PointData {
  x: number; y: number
  color: string
  radius: number
}

export interface TextData {
  x: number; y: number
  text: string
  color: string
  fontSize: number
}

export interface PolygonData {
  points: { x: number; y: number }[]
  strokeColor: string
  strokeWidth: number
  opacity: number
}

export interface CaseMesh {
  id: string
  case_id: string
  storage_path: string
  method: ReconMethod
  image_count: number
  generated_at: string
}

export interface WorkflowEvent {
  id: string
  case_id: string
  from_status: WorkflowStatus | null
  to_status: WorkflowStatus
  actor_id: string | null
  notes: string | null
  created_at: string
}

// Supabase Database type map
export interface Database {
  public: {
    Tables: {
      cases: { Row: Case; Insert: Omit<Case, "id" | "created_at" | "updated_at">; Update: Partial<Case> }
      case_images: { Row: CaseImage; Insert: Omit<CaseImage, "id" | "created_at">; Update: Partial<CaseImage> }
      annotations: { Row: Annotation; Insert: Omit<Annotation, "id" | "created_at">; Update: Partial<Annotation> }
      case_meshes: { Row: CaseMesh; Insert: Omit<CaseMesh, "id">; Update: Partial<CaseMesh> }
      workflow_events: { Row: WorkflowEvent; Insert: Omit<WorkflowEvent, "id" | "created_at">; Update: never }
    }
  }
}
