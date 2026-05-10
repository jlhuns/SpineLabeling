"""
Convert a 3D voxel volume to a surface mesh using marching cubes.
Exports to glTF (binary .glb) for Three.js, or .obj for external tools.
"""
import numpy as np
import trimesh
from skimage.measure import marching_cubes


def volume_to_mesh(
    volume: np.ndarray,
    output_path: str,
    iso_threshold: float | None = None,
    fmt: str = "glb",
) -> None:
    """
    volume       – 3D float32 array (Z, Y, X) normalised 0-1
    output_path  – file path to write (.glb or .obj)
    iso_threshold– isosurface level; auto-detected from Otsu if None
    fmt          – 'glb' (default, Three.js native) or 'obj' (export)
    """
    if iso_threshold is None:
        iso_threshold = _otsu_threshold(volume)

    verts, faces, normals, _ = marching_cubes(
        volume,
        level=iso_threshold,
        allow_degenerate=False,
    )

    mesh = trimesh.Trimesh(vertices=verts, faces=faces, vertex_normals=normals)
    mesh = _clean_mesh(mesh)

    if fmt == "obj":
        obj_str = trimesh.exchange.obj.export_obj(mesh)
        with open(output_path, "w") as f:
            f.write(obj_str)
    else:
        glb_bytes = mesh.export(file_type="glb")
        with open(output_path, "wb") as f:
            f.write(glb_bytes)


def _otsu_threshold(volume: np.ndarray) -> float:
    from skimage.filters import threshold_otsu
    try:
        return float(threshold_otsu(volume))
    except Exception:
        return 0.3


def _clean_mesh(mesh: trimesh.Trimesh) -> trimesh.Trimesh:
    mesh.remove_duplicate_faces()
    mesh.remove_degenerate_faces()
    mesh.fill_holes()
    trimesh.smoothing.filter_laplacian(mesh, iterations=3)
    return mesh


def annotation_beam_to_geometry(
    stroke_pixels: list[dict],
    image_width: int,
    image_height: int,
    projection_angle_deg: float,
    pixel_spacing_mm: float,
    depth_hint: str,
    volume_shape: tuple[int, int, int],
    color_hex: str = "#ff4444",
) -> trimesh.Trimesh:
    """
    Back-project a 2D annotation stroke into a 3D beam geometry.

    stroke_pixels  – list of {x, y} pixel coords on the 2D image
    depth_hint     – 'through' | 'surface' | 'posterior' | 'internal'

    Returns a trimesh object (cylinder/tube) representing the annotation
    in 3D volume coordinates.  The caller composites this into the scene.
    """
    Z, Y, X = volume_shape
    angle_rad = np.radians(projection_angle_deg)
    cos_a = np.cos(angle_rad)
    sin_a = np.sin(angle_rad)

    # Scale pixel → voxel coords
    scale_x = X / image_width
    scale_y = Y / image_height

    beams = []
    for pt in stroke_pixels:
        vx = pt["x"] * scale_x
        vy = pt["y"] * scale_y

        # Beam start and end depend on depth_hint
        if depth_hint == "surface":
            depth_start, depth_end = 0, X * 0.2
        elif depth_hint == "posterior":
            depth_start, depth_end = X * 0.8, X
        elif depth_hint == "internal":
            depth_start, depth_end = X * 0.3, X * 0.7
        else:  # through (default)
            depth_start, depth_end = 0, X

        # Project along angle axis
        start = np.array([
            vx * cos_a - depth_start * sin_a,
            vy,
            vx * sin_a + depth_start * cos_a,
        ])
        end = np.array([
            vx * cos_a - depth_end * sin_a,
            vy,
            vx * sin_a + depth_end * cos_a,
        ])

        length = np.linalg.norm(end - start)
        if length < 0.5:
            continue

        direction = (end - start) / length
        midpoint = (start + end) / 2

        cylinder = trimesh.creation.cylinder(radius=1.5, height=length, sections=6)
        # Align cylinder to beam direction
        z_axis = np.array([0, 0, 1])
        rot = trimesh.geometry.align_vectors(z_axis, direction)
        cylinder.apply_transform(rot)
        cylinder.apply_translation(midpoint)
        beams.append(cylinder)

    if not beams:
        return trimesh.Trimesh()

    beam_mesh = trimesh.util.concatenate(beams)

    # Apply color
    r = int(color_hex[1:3], 16)
    g = int(color_hex[3:5], 16)
    b = int(color_hex[5:7], 16)
    beam_mesh.visual.face_colors = [r, g, b, 180]

    return beam_mesh
