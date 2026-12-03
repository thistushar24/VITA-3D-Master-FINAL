"""Stateless compute API for serverless hosting (Vercel): no sessions, no server-side files that must outlive a request.

The browser keeps the session; each endpoint is a pure function of its request:
  POST /api/v1/stateless/analyse    multipart photo A  -> tooth region + estimated canines (pixels needed only here)
  POST /api/v1/stateless/match      JSON annotations   -> ranked catalogue, selected model, auto-placed registration
  POST /api/v1/stateless/place      JSON + model_id    -> registration for a user-chosen model
  POST /api/v1/stateless/transform  JSON registration  -> same registration with a manual pose/tooth offsets + metrics
Registration objects have the same shape as the stateful /api/registrations responses (minus server ids/state).
"""
from __future__ import annotations

import uuid

import numpy as np
from fastapi import APIRouter, File, UploadFile

from . import core, library, match, vision
from .core import InputError, Pose, RegConfig

MAX_DIM = 6000


def make_router(*, load_arch, load_match_arch=None, lib_dir, read_limited, max_image_bytes, get_cases=None) -> APIRouter:
    r = APIRouter(prefix="/api/v1/stateless")
    match_loader = load_match_arch or load_arch

    def dims(body):
        try:
            w, h = int(body["width"]), int(body["height"])
        except (KeyError, TypeError, ValueError) as e:
            raise InputError("width and height (pixels of Photo A) are required") from e
        if not (16 <= w <= MAX_DIM and 16 <= h <= MAX_DIM):
            raise InputError(f"image size must be between 16 and {MAX_DIM}px")
        return w, h

    def annotations(body, w, h, jaw: str = "upper"):
        can_key = "canines_lower" if jaw == "lower" else "canines"
        poly_key = "mask_polygons_lower" if jaw == "lower" else "mask_polygons"
        canines = body.get(can_key) if body.get(can_key) is not None else body.get("canines")
        if canines is not None:
            canines = core.validate_points(canines, w, h, can_key).tolist()
            if len(canines) != 2:
                raise InputError("exactly two canine points are required (patient's right = image left, then patient's left)")
        polys = body.get(poly_key) if body.get(poly_key) is not None else (body.get("mask_polygons") or [])
        for p in polys:
            core.validate_points(p, w, h, "mask polygon")
        return canines, polys

    def build(model_id, w, h, canines, polys, fov, auto=True):
        arch = load_arch(model_id)
        K = core.intrinsics(w, h, fov)
        pose, report = core.initial_pose(arch, w, h, K), None
        fdi_r, fdi_l = (43, 33) if arch.jaw == "lower" else (13, 23)
        lm = []
        if canines and len(canines) == 2:
            if fdi_r in arch.teeth:
                lm.append((fdi_r, tuple(canines[0])))
            if fdi_l in arch.teeth:
                lm.append((fdi_l, tuple(canines[1])))
        if auto:
            mask = core.mask_from_polygons(polys, w, h) if polys else None
            try:
                pose, report = core.register(arch, (h, w), K, landmarks=lm, mask=mask, cfg=RegConfig())
            except InputError as e:  # nothing to fit with: keep the initial pose and say so
                report = {"method": "initial", "status": "initial", "metrics": {}, "notes": [f"automatic placement skipped: {e}"]}
        return {"id": uuid.uuid4().hex[:12], "status": (report or {}).get("status", "created"), "mode": "auto" if auto else "initial",
                "image": {"width": w, "height": h},
                "model": {"id": model_id, "name": arch.name, "jaw": arch.jaw, "units": "mm", "teeth": sorted(arch.teeth)},
                "camera": {"K": K.tolist(), "width": w, "height": h, "calibrated": False, "projection": "perspective", "fov_deg": fov},
                "annotations": {"markers": [], "landmarks": [{"fdi": fdi, "image_xy": list(pt)} for fdi, pt in lm],
                                "mask_polygons": polys},
                "pose": pose.to_json(), "tooth_offsets": {}, "report": report}

    def fov_of(body):
        try:
            return float(body.get("fov_deg", 40.0))
        except (TypeError, ValueError) as e:
            raise InputError("fov_deg must be a number") from e

    @r.post("/analyse")
    async def analyse(file: UploadFile = File(...)):
        data = await read_limited(file, max_image_bytes)
        import cv2
        img = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR)
        if img is None:
            raise InputError("Photograph could not be decoded; use PNG or JPEG")
        h, w = img.shape[:2]
        if max(h, w) > MAX_DIM:
            raise InputError(f"image too large ({w}x{h}); downscale below {MAX_DIM}px")
        out = {"ok": True, "width": w, "height": h, "name": file.filename}
        try:
            seg = vision.segment_teeth(img)
            out["analysis"] = {
                "mask_polygons": vision.contours_from_mask(seg["mask_upper"]),
                "canines": seg["canines"],
                "mask_polygons_lower": vision.contours_from_mask(seg["mask_lower"]),
                "canines_lower": seg["canines_lower"],
                "notes": seg["notes"], "confidence": seg["confidence"], "source": "automatic",
            }
        except InputError as e:
            out["analysis"] = {"mask_polygons": [], "canines": None, "mask_polygons_lower": [], "canines_lower": None,
                               "notes": [str(e)], "confidence": "none"}
        return out

    @r.post("/match")
    def run_match(body: dict):
        w, h = dims(body)
        fov = fov_of(body)
        top_k = int(body.get("top_k", 4))
        jaw = str(body.get("jaw", "upper")).lower()

        def _run_one(target_jaw: str):
            canines, polys = annotations(body, w, h, jaw=target_jaw)
            if not canines:
                raise InputError(f"Canine reference points are needed for {target_jaw} arch: drag the two points onto the canines")
            if not polys:
                raise InputError(f"No {target_jaw} tooth region: run analysis or draw an outline")
            cands = get_cases(target_jaw) if get_cases else []
            if not cands:
                raise InputError(f"No real {target_jaw} dental cases available for matching")
            res = match.rank_models(core.mask_from_polygons(polys, w, h), canines, cands, lib_dir(), (h, w, 3), fov_deg=fov,
                                    top_k=top_k, jaw=target_jaw,
                                    loader=lambda e: match_loader(e["id"]))
            reg = build(res["selected"], w, h, canines, polys, fov)
            return res, reg

        if jaw == "both":
            res_up, reg_up = _run_one("upper")
            res_lo, reg_lo = _run_one("lower")
            return {"ok": True, "match": res_up, "model_id": res_up["selected"], "registration": reg_up,
                    "match_lower": res_lo, "model_id_lower": res_lo["selected"], "registration_lower": reg_lo,
                    "fov_deg": fov}
        if jaw == "lower":
            res_lo, reg_lo = _run_one("lower")
            return {"ok": True, "match": res_lo, "match_lower": res_lo,
                    "model_id": res_lo["selected"], "model_id_lower": res_lo["selected"],
                    "fov_deg": fov, "registration": reg_lo, "registration_lower": reg_lo}

        res_up, reg_up = _run_one("upper")
        return {"ok": True, "match": res_up, "model_id": res_up["selected"], "fov_deg": fov, "registration": reg_up}

    @r.post("/place")
    def place(body: dict):
        w, h = dims(body)
        mid = body.get("model_id", "")
        if mid.startswith("case:") or mid.startswith("upload:"):
            try:
                arch = load_arch(mid)
            except Exception as e:
                raise InputError(f"model {mid!r} could not be loaded: {e}")
            jaw = str(body.get("jaw") or (arch.jaw if arch.jaw in ("upper", "lower") else "upper")).lower()
            canines, polys = annotations(body, w, h, jaw=jaw)
            return {"ok": True, "model_id": mid,
                    "registration": build(mid, w, h, canines, polys, fov_of(body))}
        clean_id = mid.removeprefix("lib:")
        ids = {e["id"] for e in library.load_catalogue(lib_dir())}
        if clean_id not in ids:
            raise InputError(f"model {mid!r} is not in the catalogue or cases")
        arch = load_arch(f"lib:{clean_id}")
        jaw = str(body.get("jaw") or (arch.jaw if arch.jaw in ("upper", "lower") else "upper")).lower()
        canines, polys = annotations(body, w, h, jaw=jaw)
        return {"ok": True, "model_id": f"lib:{clean_id}",
                "registration": build(f"lib:{clean_id}", w, h, canines, polys, fov_of(body))}

    @r.post("/transform")
    def transform(body: dict):
        reg = body.get("registration")
        if not isinstance(reg, dict):
            raise InputError("registration object required")
        try:
            w, h = int(reg["image"]["width"]), int(reg["image"]["height"])
            K = np.array(reg["camera"]["K"], float)
            mid = reg["model"]["id"]
        except (KeyError, TypeError, ValueError) as e:
            raise InputError(f"malformed registration: {e}") from e
        arch = load_arch(mid)
        pose = Pose.from_json(body["pose"]) if "pose" in body else Pose.from_json(reg["pose"])
        offsets = body.get("tooth_offsets", reg.get("tooth_offsets")) or {}
        V = core.apply_tooth_offsets(arch, offsets)  # validates tooth ids / single-mesh
        ann = reg.get("annotations") or {}
        metrics = {}
        lm = [x for x in ann.get("landmarks", []) if int(x["fdi"]) in arch.teeth]
        if lm:
            uv, _, ok = core.project(np.array([arch.teeth[int(x["fdi"])] for x in lm]), pose, K)
            d = np.linalg.norm(uv - np.array([x["image_xy"] for x in lm], float), axis=1)
            metrics["landmark_rmse_px"] = float(np.sqrt(np.mean(d ** 2))) if ok.all() else None
        if ann.get("mask_polygons"):
            mask = core.mask_from_polygons(ann["mask_polygons"], w, h)
            metrics["silhouette_iou"] = core.iou(core.silhouette(V, arch.faces, pose, K, w, h, arch.face_tooth), mask)
        out = dict(reg) | {"pose": pose.to_json(), "tooth_offsets": offsets, "mode": "manual", "status": "manual",
                           "report": {"method": "manual", "status": "manual", "metrics": metrics,
                                      "notes": ["Manually adjusted alignment; metrics are measured against your annotations only."]}}
        return {"ok": True, "registration": out}

    return r
