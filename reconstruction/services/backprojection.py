"""
Multi-angle reconstruction for 3+ projection images.

Methods:
  'sart'  – Simultaneous Algebraic Reconstruction Technique  (3-15 images)
  'fbp'   – Filtered Back Projection                         (15+ images)

Both work on a per-row basis (2D radon slices stacked into 3D) since
X-ray projections are treated as parallel-beam.
"""
import numpy as np
from skimage.transform import radon, iradon


def reconstruct_volume(projections: list[dict], method: str = "sart") -> np.ndarray:
    """
    projections: list of dicts with keys:
        pixels  – 2D float32 array (H, W)
        angle   – projection_angle_deg
    Returns 3D float32 volume (H, side, side) normalised 0-1.
    """
    angles = np.array([p["angle"] for p in projections], dtype=np.float64)

    # Normalise all projections to the same width (W becomes the sinogram width)
    max_w = max(p["pixels"].shape[1] for p in projections)
    max_h = max(p["pixels"].shape[0] for p in projections)
    imgs = [_resize_proj(p["pixels"], max_h, max_w) for p in projections]

    # Invert: bright bone → high density
    imgs = [1.0 - img for img in imgs]

    # Build 3D volume row by row (each horizontal slice = one radon problem)
    slices = []
    for row in range(max_h):
        sinogram = np.stack([img[row, :] for img in imgs], axis=1)  # (W, N_angles)
        if method == "fbp":
            recon = iradon(sinogram, theta=angles, filter_name="ramp", circle=True)
        else:
            recon = _sart(sinogram, angles, iterations=5)
        recon = np.clip(recon, 0, None)
        slices.append(recon)

    volume = np.stack(slices, axis=0).astype(np.float32)
    volume = volume / (volume.max() + 1e-9)
    return volume


def _resize_proj(img: np.ndarray, h: int, w: int) -> np.ndarray:
    from skimage.transform import resize
    return resize(img, (h, w), anti_aliasing=True).astype(np.float32)


def _sart(sinogram: np.ndarray, angles: np.ndarray, iterations: int = 5) -> np.ndarray:
    """
    Simple SART using scikit-image iradon as the back-projector.
    sinogram – (W, N_angles)
    Returns 2D reconstruction (W, W).
    """
    W = sinogram.shape[0]
    recon = np.zeros((W, W), dtype=np.float64)

    for _ in range(iterations):
        # Forward project current estimate
        fp = radon(recon, theta=angles, circle=True)  # (W, N_angles)
        residual = sinogram - fp
        # Back-project residual and update
        correction = iradon(residual, theta=angles, filter_name=None, circle=True)
        recon += correction / (len(angles) + 1e-9)
        recon = np.clip(recon, 0, None)

    return recon
