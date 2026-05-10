# SpineLabeling Platform — Project Plan

## Dataset

**BUU-LSPINE_400** (`backend/data/External/BUU-LSPINE_400/`)

| Property | Value |
|---|---|
| Patients | 400 |
| Images | 800 JPG (400 AP @ 0° + 400 LA @ 90° pairs) |
| Annotations | CSV per image — vertebra edge lines (L1–L5) |
| Format | JPG + CSV (platform will also support DICOM) |
| Disorders | Anterolisthesis, Retrolisthesis, Left/Right Laterolisthesis |

**CSV format:** `x1, y1, x2, y2, diagnosis_code` per row
- 5 lumbar vertebrae × 2 edge lines (upper + lower) = 10 rows (AP), 11 rows (LA)
- Diagnosis code on the lower-edge row of affected vertebra
- Codes: 0=Normal, 1=Anterolisthesis, 2=Retrolisthesis, 3=Left, 4=Right Laterolisthesis

---

## Architecture

```
┌──────────────────────────────────────────────────────┐
│                     FRONTEND                          │
│  Next.js 14 + TypeScript                              │
│  ┌──────────────┐  ┌─────────────────┐  ┌─────────┐  │
│  │ Case Browser │  │  Multi-View     │  │  3D     │  │
│  │ (Dashboard)  │  │  Viewer+Painter │  │  Model  │  │
│  └──────────────┘  └─────────────────┘  └─────────┘  │
│  Tailwind CSS + shadcn/ui + Zustand                   │
└──────────┬───────────────────────┬────────────────────┘
           │ supabase-js (direct)  │ REST (reconstruction only)
┌──────────▼──────────┐   ┌────────▼──────────────────┐
│      SUPABASE        │   │   FastAPI (Python)         │
│  ┌───────────────┐  │   │  3D reconstruction service │
│  │  PostgreSQL   │  │   │  - multi-angle FBP/SART    │
│  │  (cases,      │  │   │  - marching cubes → mesh   │
│  │  annotations, │  │   │  - scikit-image / astra    │
│  │  workflow)    │  │   └────────────────────────────┘
│  └───────────────┘  │
│  ┌───────────────┐  │
│  │   Storage     │  │
│  │  (images,     │  │
│  │   meshes)     │  │
│  └───────────────┘  │
│  ┌───────────────┐  │
│  │   Realtime    │  │
│  │  (annotation  │  │
│  │   sync)       │  │
│  └───────────────┘  │
│  ┌───────────────┐  │
│  │     Auth      │  │
│  │  (low priority│  │
│  │   — built in) │  │
│  └───────────────┘  │
└─────────────────────┘
```

### Tech Stack

| Layer | Technology | Notes |
|---|---|---|
| Frontend | Next.js 14 + TypeScript | App Router |
| Styling | Tailwind CSS + shadcn/ui | |
| State | Zustand | |
| 2D annotation | Fabric.js | free-form paint, lines, transforms |
| 3D viewer | Three.js | OrbitControls, custom shaders |
| Database | Supabase (PostgreSQL) | hosted, RLS ready |
| Storage | Supabase Storage | images, exported meshes |
| Realtime | Supabase Realtime | annotation sync across users |
| Auth | Supabase Auth | low priority, built-in when needed |
| Reconstruction API | FastAPI + Python | only for 3D compute |
| 3D math | scikit-image + astra-toolbox | back projection, marching cubes |

**Frontend talks directly to Supabase for all data/storage operations.**
**FastAPI is called only for the reconstruction compute endpoint.**

---

## 3D Reconstruction — Multi-Angle Approach

The platform accepts **any number of images** of the same spine, each tagged with its **projection angle in degrees** (0° = AP front, 90° = lateral, any value in between or beyond).

### How it works

```
User uploads N images, each with an angle θ
         │
         ▼
Images treated as X-ray projections of a 3D volume
Each image = a 2D "shadow" of the spine from angle θ
         │
         ▼
Reconstruction pipeline (FastAPI):
  ┌─────────────────────────────────────────────┐
  │  2 images (AP+LA):  Bi-planar geometric      │
  │                     reconstruction           │
  │                                              │
  │  3–15 images:       SART iterative           │
  │                     reconstruction           │
  │                                              │
  │  15+ images:        Filtered Back            │
  │                     Projection (FBP)         │
  └─────────────────────────────────────────────┘
         │
         ▼
3D voxel volume (numpy array)
         │
         ▼
Marching cubes → triangle mesh (STL/glTF)
         │
         ▼
Frontend: Three.js renders mesh + volume overlay
```

### Image metadata per case

Each uploaded image stores:
- `projection_angle_deg` — rotation around vertical axis (0=front, 90=left side)
- `tilt_angle_deg` — cranial/caudal tilt (0 = straight, optional)
- `source_detector_distance_mm` — for fan/cone beam geometry (optional, defaults to parallel beam)
- `pixel_spacing_mm` — real-world size per pixel (from DICOM or user input)

### Reconstruction quality vs. image count

| Images | Angles | Quality | Method |
|---|---|---|---|
| 2 | 0°, 90° | Rough but usable | Bi-planar geometry |
| 3–5 | Mixed | Moderate | SART (iterative) |
| 8–15 | Even spread | Good | SART or FBP |
| 15+ | ~12° spacing | CT-like | FBP (filtered back projection) |

### Annotation → 3D sync — Back-Projection

Free-form paint strokes are back-projected into 3D using a ray cast from each 2D pixel through the reconstructed volume at the image's projection angle. This produces a colored "beam" through the volume.

**The core challenge: annotations exist at different depths**

An AP X-ray overlays all structures from front to back onto one plane. A single annotated point could correspond to:

| Anatomy | Depth | Example |
|---|---|---|
| Anterior cortex | Near surface (front) | Anterior vertebral body edge |
| Pedicle | Inside the vertebra | Oval "headlight" shadows on AP view |
| Lamina / spinous process | Far surface (back) | Posterior element annotation |
| Spinal canal | Hollow interior | Canal stenosis marking |

**Strategy: full-depth beam by default, with per-annotation depth hint**

1. **Default — full beam:** Every annotation back-projects as a semi-transparent colored beam through the full depth of the volume at that (x,y) pixel column. The beam is always visible regardless of which side of the spine you're looking at. Rotation of the 3D model reveals the geometry naturally.

2. **Depth hints (optional, per annotation):** User can tag an annotation with a depth context:
   - `surface` — clips beam to nearest reconstructed surface (anterior)
   - `posterior` — clips beam to far surface (spinous process, lamina)
   - `internal` — volumetric beam shown inside the mesh (pedicle, canal)
   - `through` — full beam, both sides (default)

3. **Pedicle special case:** Pedicles annotated on an AP view appear as oval projections but sit inside/posterior to the vertebral body. Annotations tagged `internal` render as volumetric glowing markers within the mesh rather than surface intersections.

4. **Multi-view disambiguation:** When the same anatomy is annotated on two views (e.g., AP and LA), the intersection of the two beams localizes the annotation precisely in 3D — no depth ambiguity. The system detects overlapping beams from different angles and highlights the intersection point.

**Pixel spacing:** Default `0.2mm/px` applied uniformly. Stored on `case_images` so it can be corrected per-image if known.

---

## Data Model (Supabase PostgreSQL)

```sql
-- One entry per patient / imaging session
cases (
  id uuid PRIMARY KEY,
  patient_ref text,            -- anonymized ID
  dataset text,                -- 'BUU-LSPINE_400' or custom
  status text,                 -- workflow status
  metadata jsonb,              -- age, gender, notes, etc.
  created_at timestamptz,
  updated_at timestamptz
)

-- One row per image in a case (any number, any angle)
case_images (
  id uuid PRIMARY KEY,
  case_id uuid REFERENCES cases,
  storage_path text,           -- Supabase Storage path
  filename text,
  projection_angle_deg float,  -- 0=AP, 90=LA, any value
  tilt_angle_deg float,        -- cranial/caudal tilt, default 0
  pixel_spacing_mm float,      -- real-world mm per pixel
  width_px int,
  height_px int,
  file_type text,              -- 'jpg' | 'png' | 'dcm'
  imported_annotations jsonb,  -- pre-existing CSV data if any
  created_at timestamptz
)

-- All annotation data (paint strokes, lines, points, text)
annotations (
  id uuid PRIMARY KEY,
  image_id uuid REFERENCES case_images,
  type text,                   -- 'free_paint' | 'edge_line' | 'point' | 'text'
  data jsonb,                  -- {points[], color, strokeWidth, opacity, ...}
  vertebra_level text,         -- 'L1'–'L5' | null
  depth_hint text,             -- 'through'(default)|'surface'|'posterior'|'internal'
  source text,                 -- 'import' | 'user'
  diagnosis_code int,          -- 0–4
  created_by uuid,
  created_at timestamptz
)

-- Cached 3D mesh outputs per case (regenerated on annotation change)
case_meshes (
  id uuid PRIMARY KEY,
  case_id uuid REFERENCES cases,
  storage_path text,           -- glTF file in Supabase Storage
  method text,                 -- 'biplanar' | 'sart' | 'fbp'
  image_count int,
  generated_at timestamptz
)

-- Workflow event log
workflow_events (
  id uuid PRIMARY KEY,
  case_id uuid REFERENCES cases,
  from_status text,
  to_status text,
  actor_id uuid,
  notes text,
  created_at timestamptz
)

-- UI layout preferences per user
ui_preferences (
  id uuid PRIMARY KEY,
  user_id uuid,
  preference_key text,         -- e.g. 'case_card_layout'
  value jsonb,
  updated_at timestamptz
)
```

---

## Workflow State Machine

```
                    ┌─────────────┐
                    │  Labeling   │  ← assigned labeler working
                    └──────┬──────┘
                           │ submit
                    ┌──────▼──────┐
                    │  Labeling   │  ← labeler done, awaiting QA
                    │    Done     │
                    └──────┬──────┘
                           │ send to QA
                    ┌──────▼──────┐
                    │    QASO     │  ← reviewer inspects
                    └──────┬──────┘
               ┌───────────┼───────────┐
          pass │                  fail │
        ┌──────▼──────┐      ┌─────────▼───┐
        │  Approved   │      │ Needs Work  │
        └─────────────┘      └──────┬──────┘
                                    │
                             ┌──────▼──────┐
                             │   Fixing    │
                             └──────┬──────┘
                                    │
                             ┌──────▼──────┐
                             │  Fixing     │
                             │    Done     │
                             └──────┬──────┘
                                    │ back to QA
                                  QASO (loop)
```

---

## Feature Breakdown

### 1. Case Browser / Dashboard
- Grid and list view of all cases
- Customizable case cards (user-configurable fields, drag-to-reorder)
- Status badges with color coding
- Filter/sort by: status, disorder type, image count, date
- Thumbnail strip of all images in a case
- Bulk assign, bulk status update

### 2. Multi-View Annotation Workspace
- All images for a case shown as a scrollable/switchable panel
- Active image fills the main canvas; others shown as thumbnails
- **Free-form paint brush** — color, size, opacity
- **Edge line tool** — 2-point lines (matches BUU-LSPINE CSV format)
- **Point / landmark tool**
- **Text annotation tool**
- Reference layer: imported CSV annotations toggle on/off
- Undo/redo stack (per session)
- Annotations auto-save to Supabase on stroke complete

### 3. 3D Reconstruction + Model
- User uploads images with angle metadata (or imports from dataset)
- FastAPI reconstruction endpoint called when case has ≥2 images with annotations
- Returns glTF mesh stored in Supabase Storage
- Three.js viewer:
  - Rotate/zoom/pan (OrbitControls)
  - Surface mesh mode (solid vertebra bodies)
  - Annotation overlay (back-projected paint strokes as colored beams)
  - Vertebra highlight by disorder code
- Regenerates (debounced) when annotations change

### 4. Cross-View Annotation Sync
- Annotating on any view → echoes to 3D model immediately
- If vertebra level is identified (via edge line tool), echo to equivalent position on other views
- All sync via Supabase Realtime subscriptions (multi-user ready)

### 5. Workflow System
- Status badge on every case card and workspace header
- Role-aware action buttons (Labeler / Reviewer / Admin)
- Notes field on every status transition
- Full event history log per case

### 6. Customizable Case Cards
- Per-user configurable field list on case cards
- Available: patient ref, status, image count, angles, disorder, progress %, thumbnail strip, last updated
- Toggle on/off, drag-to-reorder
- Saved to `ui_preferences` in Supabase

### 7. Auth (low priority)
- Supabase Auth already wired in from day 1
- Initially: single hardcoded user or no-auth dev mode
- Activate when needed: email/password or OAuth (Google, etc.)

---

## Build Phases

| Phase | Scope | Key Deliverable |
|---|---|---|
| **0 — Scaffold** | Next.js + Supabase setup, data import script | 400 cases + images in Supabase, browsable |
| **1 — Viewer** | Multi-image viewer, zoom/pan, angle display | Can view all images in a case |
| **2 — Annotation** | Paint brush + edge tool, save/load via Supabase | Can annotate and persist labels |
| **3 — 3D Model** | FastAPI recon service, Three.js viewer | 3D spine generated from 2 images |
| **4 — Sync** | Annotation back-projection to 3D | Paint on any view → appears on 3D |
| **5 — Multi-angle** | SART/FBP for 3+ images, angle metadata UI | Better 3D with more images |
| **6 — Workflow** | Status machine, action buttons, history | Full Labeling→QASO→Approved flow |
| **7 — Dashboard** | Case browser, filters, thumbnail strip | Navigable case list |
| **8 — Cards UI** | Customizable card layouts | User-configurable fields |
| **9 — Auth** | Supabase Auth activation, RLS policies | Login + role-based access |

---

## File Structure (target)

```
SpineLabeling/
├── frontend/
│   ├── app/
│   │   ├── layout.tsx
│   │   ├── page.tsx                    # → /cases
│   │   └── cases/
│   │       ├── page.tsx                # case browser
│   │       └── [id]/
│   │           └── page.tsx            # annotation workspace
│   ├── components/
│   │   ├── viewer/
│   │   │   ├── ImageCanvas.tsx         # Fabric.js canvas
│   │   │   ├── MultiViewPanel.tsx      # N-image viewer
│   │   │   └── AnnotationToolbar.tsx
│   │   ├── model3d/
│   │   │   ├── SpineViewer3D.tsx       # Three.js scene
│   │   │   └── useReconstruction.ts    # reconstruction hook
│   │   ├── cases/
│   │   │   ├── CaseCard.tsx
│   │   │   ├── CaseBrowser.tsx
│   │   │   └── CardCustomizer.tsx
│   │   └── workflow/
│   │       ├── StatusBadge.tsx
│   │       └── WorkflowActions.tsx
│   ├── store/                          # Zustand stores
│   ├── lib/
│   │   ├── supabase.ts                 # Supabase client
│   │   └── api.ts                      # FastAPI client (recon only)
│   └── types/
│
├── reconstruction/                     # FastAPI service (Python)
│   ├── main.py
│   ├── requirements.txt
│   ├── api/
│   │   └── reconstruct.py             # POST /reconstruct endpoint
│   └── services/
│       ├── backprojection.py          # FBP / SART implementation
│       ├── biplanar.py                # 2-image geometric method
│       └── mesh.py                    # marching cubes → glTF
│
├── scripts/
│   └── import_buulspine.py            # one-time data import script
│
├── supabase/
│   └── migrations/                    # SQL schema migrations
│
└── docker-compose.yml                 # reconstruction service only
```

---

## Resolved Design Decisions

1. **Pixel spacing:** Default `0.2mm/px` (standard spinal X-ray estimate). Stored per image, correctable if known.
2. **Annotation → 3D:** Full-depth beam back-projection with optional `depth_hint` per annotation (`through` / `surface` / `posterior` / `internal`). Pedicle and posterior-element annotations are first-class cases.
3. **Mesh format:** glTF internally for Three.js; OBJ export on demand via `trimesh`.
