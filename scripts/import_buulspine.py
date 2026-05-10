"""
Import BUU-LSPINE_400 dataset into Supabase.

Usage:
    python scripts/import_buulspine.py [--workers N]

Reads images + CSVs from backend/data/External/BUU-LSPINE_400/
Uploads images to Supabase Storage bucket 'spine-images'
Inserts cases, case_images, and annotations into Supabase DB

Requires .env with:
    NEXT_PUBLIC_SUPABASE_URL=...
    SUPABASE_SERVICE_KEY=...  (service role key, not anon)
"""

import os, csv, re, threading, argparse
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor, as_completed
from dotenv import load_dotenv
from supabase import create_client, Client

load_dotenv()

SUPABASE_URL = os.environ["NEXT_PUBLIC_SUPABASE_URL"]
SUPABASE_KEY = os.environ["SUPABASE_SERVICE_KEY"]
DATA_ROOT = Path(__file__).parent.parent / "backend/data/External/BUU-LSPINE_400"
DEFAULT_PIXEL_SPACING_MM = 0.2

_print_lock = threading.Lock()


def log(msg: str):
    with _print_lock:
        print(msg, flush=True)


def make_client() -> Client:
    # Each thread gets its own client to avoid shared state
    return create_client(SUPABASE_URL, SUPABASE_KEY)


def parse_filename(filename: str) -> dict:
    stem = Path(filename).stem
    m = re.match(r"^(\d{4})-([FM])-(\d{3})Y([01])$", stem)
    if not m:
        raise ValueError(f"Unexpected filename format: {filename}")
    return {
        "patient_id": m.group(1),
        "gender": "Female" if m.group(2) == "F" else "Male",
        "age": int(m.group(3)),
        "view": "AP" if m.group(4) == "0" else "LA",
    }


def load_csv_annotations(csv_path: Path) -> list[dict]:
    annotations = []
    vertebra_levels = ["L1", "L2", "L3", "L4", "L5"]
    with open(csv_path) as f:
        rows = list(csv.reader(f))
    for i, row in enumerate(rows):
        if len(row) < 4:
            continue
        x1, y1, x2, y2 = (float(v) for v in row[:4])
        vertebra_idx = i // 2
        level = vertebra_levels[vertebra_idx] if vertebra_idx < len(vertebra_levels) else None
        annotations.append({
            "type": "edge_line",
            "data": {
                "x1": x1, "y1": y1,
                "x2": x2, "y2": y2,
                "edge": "upper" if i % 2 == 0 else "lower",
                "color": "#00ff88",
            },
            "vertebra_level": level,
            "depth_hint": "surface",
            "source": "import",
        })
    return annotations


def get_image_dimensions(img_path: Path) -> tuple[int | None, int | None]:
    try:
        from PIL import Image
        with Image.open(img_path) as img:
            return img.width, img.height
    except ImportError:
        return None, None


def upload_image(supabase: Client, img_path: Path, storage_path: str) -> None:
    with open(img_path, "rb") as f:
        data = f.read()
    supabase.storage.from_("spine-images").upload(
        path=storage_path,
        file=data,
        file_options={"content-type": "image/jpeg", "upsert": "true"},
    )


def process_image(supabase: Client, case_id: str, img_info: dict) -> None:
    storage_path = f"BUU-LSPINE_400/{img_info['view']}/{img_info['path'].name}"
    w, h = get_image_dimensions(img_info["path"])

    upload_image(supabase, img_info["path"], storage_path)

    img_result = supabase.table("case_images").insert({
        "case_id": case_id,
        "storage_path": storage_path,
        "filename": img_info["path"].name,
        "projection_angle_deg": img_info["angle"],
        "tilt_angle_deg": 0.0,
        "pixel_spacing_mm": DEFAULT_PIXEL_SPACING_MM,
        "width_px": w,
        "height_px": h,
        "file_type": "jpg",
    }).execute()
    image_id = img_result.data[0]["id"]

    if img_info["csv"]:
        anns = load_csv_annotations(img_info["csv"])
        for ann in anns:
            ann["image_id"] = image_id
        # Batch insert all annotations for this image in one request
        supabase.table("annotations").insert(anns).execute()


def process_patient(
    pid: str,
    patient: dict,
    existing_refs: set[str],
    idx: int,
    total: int,
) -> str:
    meta = patient["meta"]
    label = f"[{idx}/{total}] Patient {pid} ({meta['gender']}, age {meta['age']})"

    if pid in existing_refs:
        log(f"  {label} — skipped (already exists)")
        return "skipped"

    supabase = make_client()

    case_result = supabase.table("cases").insert({
        "patient_ref": pid,
        "dataset": "BUU-LSPINE_400",
        "status": "Labeling",
        "metadata": {"gender": meta["gender"], "age": meta["age"]},
    }).execute()
    case_id = case_result.data[0]["id"]

    # Upload AP and LA images in parallel within each patient
    with ThreadPoolExecutor(max_workers=2) as img_pool:
        futures = [
            img_pool.submit(process_image, supabase, case_id, img_info)
            for img_info in patient["images"]
        ]
        for f in as_completed(futures):
            f.result()  # re-raise any exception

    log(f"  {label} ✓")
    return "ok"


def build_patient_index() -> dict[str, dict]:
    patients: dict[str, dict] = {}
    for view_dir, view_label, angle in [
        (DATA_ROOT / "AP", "AP", 0.0),
        (DATA_ROOT / "LA", "LA", 90.0),
    ]:
        for jpg in sorted(view_dir.glob("*.jpg")):
            try:
                meta = parse_filename(jpg.name)
            except ValueError as e:
                log(f"  skip: {e}")
                continue
            pid = meta["patient_id"]
            if pid not in patients:
                patients[pid] = {"meta": meta, "images": []}
            csv_path = jpg.with_suffix(".csv")
            patients[pid]["images"].append({
                "path": jpg,
                "csv": csv_path if csv_path.exists() else None,
                "view": view_label,
                "angle": angle,
            })
    return patients


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--workers", type=int, default=8,
                        help="Parallel patient workers (default: 8)")
    args = parser.parse_args()

    patients = build_patient_index()
    total = len(patients)
    print(f"Importing {total} patients from BUU-LSPINE_400 ({args.workers} workers)...")

    # Fetch all already-imported patient refs in one query
    supabase = make_client()
    existing = supabase.table("cases").select("patient_ref") \
        .eq("dataset", "BUU-LSPINE_400").execute()
    existing_refs = {r["patient_ref"] for r in (existing.data or [])}
    if existing_refs:
        print(f"  {len(existing_refs)} already imported, skipping those.")

    patient_items = list(patients.items())
    done = skipped = errors = 0

    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        futures = {
            pool.submit(process_patient, pid, patient, existing_refs, idx, total): pid
            for idx, (pid, patient) in enumerate(patient_items, 1)
        }
        for future in as_completed(futures):
            pid = futures[future]
            try:
                result = future.result()
                if result == "skipped":
                    skipped += 1
                else:
                    done += 1
            except Exception as exc:
                errors += 1
                log(f"  ERROR patient {pid}: {exc}")

    print(f"\nDone. {done} imported, {skipped} skipped, {errors} errors.")


if __name__ == "__main__":
    main()
