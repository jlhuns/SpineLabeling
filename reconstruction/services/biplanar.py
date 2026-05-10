"""
Bi-planar 3D reconstruction from exactly 2 projection images.

Uses the orthogonal geometry of two views (e.g. AP at 0° and LA at 90°) to
back-project each image into a 3D voxel volume, then multiplies the two
back-projections. Where both images project density, the product is high —
localising anatomy to the intersection of the two beams.

This is a geometric approximation (not true CT). Quality is sufficient for
rendering a recognisable 3D spine shape from two X-ray views.
"""
import numpy as np


def biplanar_reconstruct(projections: list[dict]) -> np.ndarray:
    """
    projections: list of exactly 2 dicts with keys:
        pixels   – 2D float32 array normalised 0-1 (H, W)
        angle    – projection_angle_deg (0=AP, 90=LA)
        spacing  – pixel_spacing_mm
    Returns a 3D float32 volume (Z, Y, X) normalised 0-1.
    """
    assert len(projections) == 2, "biplanar requires exactly 2 projections"

    p0, p1 = projections[0], projections[1]
    img0 = p0["pixels"]   # (H, W)
    img1 = p1["pixels"]

    # Normalise both images to same height (Y axis = superior-inferior)
    h = max(img0.shape[0], img1.shape[0])
    w = max(img0.shape[1], img1.shape[1])

    img0 = _resize(img0, h, w)
    img1 = _resize(img1, h, w)

    # Invert: bright bone → high density
    img0 = 1.0 - img0
    img1 = 1.0 - img1

    angle0 = np.radians(p0["angle"])
    angle1 = np.radians(p1["angle"])

    # Build 3D volume: back-project each image along its projection axis
    depth = w   # voxels along depth (anterior-posterior)
    vol0 = _back_project(img0, angle0, depth)
    vol1 = _back_project(img1, angle1, depth)

    # Multiply: only voxels lit by BOTH projections survive
    volume = vol0 * vol1
    volume = volume / (volume.max() + 1e-9)
    return volume.astype(np.float32)


def _resize(img: np.ndarray, h: int, w: int) -> np.ndarray:
    from skimage.transform import resize
    return resize(img, (h, w), anti_aliasing=True).astype(np.float32)


def _back_project(img: np.ndarray, angle_rad: float, depth: int) -> np.ndarray:
    """
    Extrude a 2D projection into a 3D volume along the projection direction.
    img  – (H, W) float32 — the X-ray projection
    Returns volume (H, W, depth) where each depth slice is the same img column
    rotated to align with the projection angle.
    """
    H, W = img.shape
    vol = np.zeros((H, W, W), dtype=np.float32)

    cos_a = np.cos(angle_rad)
    sin_a = np.sin(angle_rad)

    xs = np.arange(W, dtype=np.float32) - W / 2
    zs = np.arange(W, dtype=np.float32) - W / 2

    for zi, z in enumerate(zs):
        # For each depth plane, find which column of the projection it maps to
        proj_x = xs * cos_a + z * sin_a + W / 2
        proj_x_idx = np.clip(proj_x.astype(int), 0, W - 1)
        vol[:, :, zi] = img[:, proj_x_idx]

    return vol
