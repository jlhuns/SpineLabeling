from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel
from typing import Optional
import tempfile, os

from services.backprojection import reconstruct_volume
from services.biplanar import biplanar_reconstruct
from services.mesh import volume_to_mesh

router = APIRouter()


class ProjectionImage(BaseModel):
    url: str                          # Supabase Storage public URL
    projection_angle_deg: float       # 0=AP front, 90=left lateral
    tilt_angle_deg: float = 0.0
    pixel_spacing_mm: float = 0.2
    width_px: int
    height_px: int


class ReconstructRequest(BaseModel):
    case_id: str
    images: list[ProjectionImage]     # 2+ images required
    iso_threshold: Optional[float] = None   # auto-detect if None


class ReconstructResponse(BaseModel):
    method: str
    mesh_url: str                     # caller uploads to Supabase and returns this
    image_count: int


@router.post("/reconstruct", response_model=ReconstructResponse)
async def reconstruct(req: ReconstructRequest):
    if len(req.images) < 2:
        raise HTTPException(400, "At least 2 images required for reconstruction")

    import httpx, numpy as np
    from PIL import Image
    import io

    # Download and decode all projection images
    projections = []
    async with httpx.AsyncClient(timeout=30) as client:
        for img_meta in req.images:
            resp = await client.get(img_meta.url)
            resp.raise_for_status()
            img = Image.open(io.BytesIO(resp.content)).convert("L")  # grayscale
            arr = np.array(img, dtype=np.float32) / 255.0
            projections.append({
                "pixels": arr,
                "angle": img_meta.projection_angle_deg,
                "tilt": img_meta.tilt_angle_deg,
                "spacing": img_meta.pixel_spacing_mm,
                "width": img_meta.width_px,
                "height": img_meta.height_px,
            })

    # Choose reconstruction method based on image count
    n = len(projections)
    if n == 2:
        method = "biplanar"
        volume = biplanar_reconstruct(projections)
    elif n <= 15:
        method = "sart"
        volume = reconstruct_volume(projections, method="sart")
    else:
        method = "fbp"
        volume = reconstruct_volume(projections, method="fbp")

    # Convert volume to mesh
    with tempfile.TemporaryDirectory() as tmpdir:
        mesh_path = os.path.join(tmpdir, "spine.glb")
        volume_to_mesh(volume, mesh_path, iso_threshold=req.iso_threshold)

        # Return the file directly; caller stores in Supabase
        return FileResponse(
            mesh_path,
            media_type="model/gltf-binary",
            filename=f"case_{req.case_id}_mesh.glb",
            headers={"X-Reconstruction-Method": method},
        )


@router.post("/reconstruct/obj")
async def reconstruct_obj(req: ReconstructRequest):
    """Same as /reconstruct but returns OBJ format for export."""
    import httpx, numpy as np
    from PIL import Image
    import io

    projections = []
    async with httpx.AsyncClient(timeout=30) as client:
        for img_meta in req.images:
            resp = await client.get(img_meta.url)
            resp.raise_for_status()
            img = Image.open(io.BytesIO(resp.content)).convert("L")
            arr = np.array(img, dtype=np.float32) / 255.0
            projections.append({
                "pixels": arr,
                "angle": img_meta.projection_angle_deg,
                "tilt": img_meta.tilt_angle_deg,
                "spacing": img_meta.pixel_spacing_mm,
            })

    n = len(projections)
    if n == 2:
        volume = biplanar_reconstruct(projections)
    elif n <= 15:
        volume = reconstruct_volume(projections, method="sart")
    else:
        volume = reconstruct_volume(projections, method="fbp")

    with tempfile.TemporaryDirectory() as tmpdir:
        obj_path = os.path.join(tmpdir, "spine.obj")
        volume_to_mesh(volume, obj_path, iso_threshold=req.iso_threshold, fmt="obj")
        return FileResponse(obj_path, media_type="text/plain", filename="spine.obj")
