"""v1 demo API: Photo A/B session -> automatic model match -> align -> confirm -> edit versions -> Photo B placement.

Mounted by app.py under /api/v1. Pose/offsets/metrics/export reuse the existing /api/registrations machinery.
State: in-memory + a session.json under STORAGE (best effort; restart loses in-memory sessions).
"""
from __future__ import annotations

import json
import shutil
import time
import uuid

import numpy as np
from fastapi import APIRouter

from . import core, library, match, vision
from .core import InputError

SESSIONS: dict[str, dict] = {}


def make_router(*, images, storage, lib_dir, create_reg, auto_align, set_transform, get_reg, load_arch=None, load_match_arch=None, get_cases=None) -> APIRouter:
    r = APIRouter(prefix="/api/v1")
    match_loader = load_match_arch or load_arch

    def sess(i):
        if i not in SESSIONS and isinstance(i, str) and i.isalnum():  # reload after a restart
            f = storage() / f"session_{i}" / "session.json"
            if f.is_file():
                SESSIONS[i] = json.loads(f.read_text())
        if i not in SESSIONS:
            raise KeyError(i)
        return SESSIONS[i]

    def persist(s):
        d = storage() / f"session_{s['id']}"
        d.mkdir(parents=True, exist_ok=True)
        (d / "session.json").write_text(json.dumps({k: v for k, v in s.items() if k != "_masks"}, indent=1, default=str))

    def img(i):
        if i not in images:
            raise InputError(f"unknown image id {i!r}")
        return core.load_image(images[i]["path"])

    def view(s):
        return {"ok": True, **{k: v for k, v in s.items() if k != "_masks"}}

    def _mask_from(s, polys_key: str):
        a = s["photo_a"]
        polys = s["analysis"].get(polys_key) or s["analysis"].get("mask_polygons") or []
        if not polys:
            raise InputError("No tooth region yet: run analysis or draw an outline")
        return core.mask_from_polygons(polys, a["width"], a["height"])

    @r.get("/catalogue")
    def catalogue():
        cat = library.load_catalogue(lib_dir())
        return {"ok": True, "models": cat, "count": len(cat), "library_dir": str(lib_dir())}

    @r.post("/sessions")
    def create_session(body: dict):
        """body: {photo_a_id, photo_b_id?}. Runs automatic tooth-region segmentation on Photo A (editable result)."""
        ia = img(body.get("photo_a_id"))
        h, w = ia.shape[:2]
        s = {"id": uuid.uuid4().hex[:12], "created": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
             "photo_a": {"id": body["photo_a_id"], "width": w, "height": h},
             "photo_b": None,
             "jaw_mode": "both",
             "analysis": {"mask_polygons": [], "canines": None,
                          "mask_polygons_lower": [], "canines_lower": None,
                          "notes": [], "confidence": "none"},
             "match": None, "match_lower": None,
             "registration_id": None, "registration_id_lower": None,
             "model_id": None, "model_id_lower": None,
             "alignment_a": None, "alignment_a_lower": None,
             "versions": [], "photo_b_placement": None, "photo_b_placement_lower": None, "stage": "uploaded"}
        if body.get("photo_b_id"):
            ib = img(body["photo_b_id"])
            s["photo_b"] = {"id": body["photo_b_id"], "width": ib.shape[1], "height": ib.shape[0]}
        try:
            seg = vision.segment_teeth(ia)
            s["analysis"] = {
                "mask_polygons": vision.contours_from_mask(seg["mask_upper"]),
                "canines": seg["canines"],
                "mask_polygons_lower": vision.contours_from_mask(seg["mask_lower"]),
                "canines_lower": seg["canines_lower"],
                "notes": seg["notes"], "confidence": seg["confidence"], "source": "automatic",
            }
        except InputError as e:
            s["analysis"]["notes"] = [str(e)]
        SESSIONS[s["id"]] = s
        persist(s)
        return view(s)

    @r.get("/sessions/{i}")
    def get_session(i: str):
        return view(sess(i))

    @r.put("/sessions/{i}/annotations")
    def set_annotations(i: str, body: dict):
        """User-edited upper/lower canine points and/or tooth outline polygons."""
        s = sess(i)
        w, h = s["photo_a"]["width"], s["photo_a"]["height"]
        if body.get("canines") is not None:
            s["analysis"]["canines"] = core.validate_points(body["canines"], w, h, "canines").tolist()
            if len(s["analysis"]["canines"]) != 2:
                raise InputError("exactly two canine points are required (patient's right = image left, then patient's left)")
        if body.get("canines_lower") is not None:
            s["analysis"]["canines_lower"] = core.validate_points(body["canines_lower"], w, h, "canines_lower").tolist()
            if len(s["analysis"]["canines_lower"]) != 2:
                raise InputError("exactly two lower canine points are required (patient's right = image left [43], then patient's left [33])")
        if body.get("mask_polygons") is not None:
            for p in body["mask_polygons"]:
                core.validate_points(p, w, h, "mask polygon")
            s["analysis"]["mask_polygons"] = body["mask_polygons"]
        if body.get("mask_polygons_lower") is not None:
            for p in body["mask_polygons_lower"]:
                core.validate_points(p, w, h, "lower mask polygon")
            s["analysis"]["mask_polygons_lower"] = body["mask_polygons_lower"]
        s["analysis"]["source"] = "user-edited"
        persist(s)
        return view(s)

    def _register(s, model_id, fov, jaw_slot: str | None = None):
        a = s["analysis"]
        arch = load_arch(model_id) if load_arch else None
        jaw = jaw_slot or (arch.jaw if arch is not None and arch.jaw in ("upper", "lower") else "upper")
        if jaw == "lower":
            can_pts = a.get("canines_lower") or a.get("canines")
            polys = a.get("mask_polygons_lower") or a.get("mask_polygons") or []
            fdi_r, fdi_l = 43, 33
        else:
            can_pts = a.get("canines")
            polys = a.get("mask_polygons") or []
            fdi_r, fdi_l = 13, 23
        landmarks = []
        if can_pts and len(can_pts) == 2:
            if arch is None or fdi_r in arch.teeth:
                landmarks.append({"fdi": fdi_r, "image_xy": can_pts[0]})
            if arch is None or fdi_l in arch.teeth:
                landmarks.append({"fdi": fdi_l, "image_xy": can_pts[1]})
        ann = {"landmarks": landmarks, "mask_polygons": polys}
        reg = create_reg({"image_id": s["photo_a"]["id"], "model_id": model_id, "camera": {"fov_deg": fov}, "annotations": ann})
        try:
            reg = auto_align(reg["id"], {})
        except InputError as e:  # nothing to fit with: keep the initial pose, tell the user
            s["analysis"]["notes"].append(f"automatic placement skipped ({jaw}): {e}")
        if jaw == "lower":
            s["registration_id_lower"], s["model_id_lower"] = reg["id"], model_id
        else:
            s["registration_id"], s["model_id"] = reg["id"], model_id
        s["fov_deg"] = fov
        s["stage"] = "matched"
        return reg

    @r.post("/sessions/{i}/match")
    def run_match(i: str, body: dict | None = None):
        """Automatically rank real dental cases for upper, lower, or both arches."""
        s, body = sess(i), body or {}
        a = s["analysis"]
        fov = float(body.get("fov_deg", 40.0))
        top_k = int(body.get("top_k", 4))
        jaw = str(body.get("jaw", "upper")).lower()
        s["jaw_mode"] = jaw

        def _match_jaw(target_jaw: str):
            if target_jaw == "lower":
                can_pts = a.get("canines_lower") or a.get("canines")
                mask = _mask_from(s, "mask_polygons_lower")
            else:
                can_pts = a.get("canines")
                mask = _mask_from(s, "mask_polygons")
            if not can_pts:
                raise InputError(f"Canine reference points are needed for {target_jaw} arch: drag the two points onto the canines")
            cands = get_cases(target_jaw) if get_cases else []
            if not cands:
                raise InputError(f"No real {target_jaw} dental cases available for matching")
            res = match.rank_models(mask, can_pts, cands, lib_dir(),
                                    (s["photo_a"]["height"], s["photo_a"]["width"], 3), fov_deg=fov,
                                    top_k=top_k, jaw=target_jaw,
                                    loader=lambda e: match_loader(e["id"]))
            reg = _register(s, res["selected"], fov, jaw_slot=target_jaw)
            return res, reg

        if jaw == "both":
            res_up, reg_up = _match_jaw("upper")
            res_lo, reg_lo = _match_jaw("lower")
            s["match"], s["match_lower"] = res_up, res_lo
            persist(s)
            return {**view(s), "registration": reg_up, "registration_lower": reg_lo}
        if jaw == "lower":
            res_lo, reg_lo = _match_jaw("lower")
            s["match_lower"] = res_lo
            persist(s)
            return {**view(s), "registration": reg_lo, "registration_lower": reg_lo}

        res_up, reg_up = _match_jaw("upper")
        s["match"] = res_up
        persist(s)
        return {**view(s), "registration": reg_up}

    @r.post("/sessions/{i}/replace_model")
    def replace_model(i: str, body: dict):
        s = sess(i)
        mid = body.get("model_id", "")
        if mid.startswith("case:") or mid.startswith("upload:"):
            resolved_id = mid
        else:
            clean_id = mid.replace("lib:", "")
            ids = {e["id"] for e in library.load_catalogue(lib_dir())}
            if clean_id not in ids:
                raise InputError(f"model {mid!r} is not in the catalogue or cases")
            resolved_id = f"lib:{clean_id}"
        arch = load_arch(resolved_id) if load_arch else None
        jaw = str(body.get("jaw") or (arch.jaw if arch is not None and arch.jaw in ("upper", "lower") else "upper")).lower()
        reg = _register(s, resolved_id, s.get("fov_deg", 40.0), jaw_slot=jaw)
        if jaw == "lower" and s.get("match_lower"):
            s["match_lower"]["user_replaced"] = resolved_id
        elif jaw == "upper" and s.get("match"):
            s["match"]["user_replaced"] = resolved_id
        persist(s)
        out = {**view(s), "registration": reg}
        if jaw == "lower":
            out["registration_lower"] = reg
        return out

    def _copy_working_model(model_id: str, dest: Path):
        if model_id.startswith("lib:"):
            clean_id = model_id[4:]
            entry = next(e for e in library.load_catalogue(lib_dir()) if e["id"] == clean_id)
            shutil.copyfile(lib_dir() / entry["file"], dest)
        elif load_arch:
            arch = load_arch(model_id)
            if arch is not None:
                library.save_arch_npz(arch, dest, centroids=arch.teeth)

    @r.post("/sessions/{i}/confirm_alignment")
    def confirm(i: str, body: dict):
        """Save Photo A alignment(s) and create editable working copy/copies (version 1). Original assets untouched."""
        s = sess(i)
        if not s.get("registration_id") and not s.get("registration_id_lower"):
            raise InputError("Run model matching first")
        d = storage() / f"session_{s['id']}"
        d.mkdir(parents=True, exist_ok=True)
        if s.get("registration_id"):
            reg = set_transform(s["registration_id"], {"pose": body["pose"]}) if body.get("pose") else get_reg(s["registration_id"])
            s["alignment_a"] = {"pose": reg["pose"], "camera": reg["camera"], "model_id": s["model_id"], "report": reg.get("report")}
            _copy_working_model(s["model_id"], d / "working_model.npz")
        if s.get("registration_id_lower"):
            reg_l = set_transform(s["registration_id_lower"], {"pose": body["pose_lower"]}) if body.get("pose_lower") else get_reg(s["registration_id_lower"])
            s["alignment_a_lower"] = {"pose": reg_l["pose"], "camera": reg_l["camera"], "model_id": s["model_id_lower"], "report": reg_l.get("report")}
            _copy_working_model(s["model_id_lower"], d / "working_model_lower.npz")
        s["versions"] = [{"n": 1, "note": "confirmed alignment (unedited working copy)", "tooth_offsets": {},
                          "time": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}]
        s["stage"] = "editing"
        persist(s)
        return view(s)

    @r.post("/sessions/{i}/versions")
    def save_version(i: str, body: dict):
        s = sess(i)
        if s["stage"] not in ("editing", "simulating"):
            raise InputError("Confirm the Photo A alignment first")
        d = storage() / f"session_{s['id']}"
        up_path, lo_path = d / "working_model.npz", d / "working_model_lower.npz"
        arch_up = library.load_arch_npz(up_path) if up_path.is_file() else None
        arch_lo = library.load_arch_npz(lo_path) if lo_path.is_file() else None
        offsets = body.get("tooth_offsets") or {}
        if offsets:
            up_off, lo_off = {}, {}
            for k, val in offsets.items():
                try:
                    fdi_i = int(k)
                except (TypeError, ValueError) as e:
                    raise InputError(f"Unknown tooth {k}") from e
                if arch_up and fdi_i in arch_up.teeth:
                    up_off[k] = val
                elif arch_lo and fdi_i in arch_lo.teeth:
                    lo_off[k] = val
                else:
                    raise InputError(f"Unknown tooth {k}")
            if up_off and arch_up:
                core.apply_tooth_offsets(arch_up, up_off)
            if lo_off and arch_lo:
                core.apply_tooth_offsets(arch_lo, lo_off)
        v = {"n": len(s["versions"]) + 1, "note": str(body.get("note", ""))[:200],
             "tooth_offsets": offsets, "time": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}
        s["versions"].append(v)
        persist(s)
        return view(s)

    @r.post("/sessions/{i}/versions/{n}/restore")
    def restore(i: str, n: int):
        s = sess(i)
        v = next((x for x in s["versions"] if x["n"] == n), None)
        if v is None:
            raise KeyError(f"version {n}")
        s["versions"].append({**v, "n": len(s["versions"]) + 1, "note": f"restored from v{n}"})
        persist(s)
        return view(s)

    @r.put("/sessions/{i}/photo_b")
    def photo_b(i: str, body: dict):
        """Photo B: cropped mouth region + independent pose(s) (separate from the Photo A alignment)."""
        s = sess(i)
        if s["stage"] not in ("editing", "simulating"):
            raise InputError("Confirm the Photo A alignment and save the edited model first")
        if not s["photo_b"]:
            raise InputError("Upload Photo B first")
        pb = s["photo_b"]
        if body.get("crop"):
            x, y, w, h = [float(v) for v in body["crop"]]
            if not (0 <= x and 0 <= y and w > 10 and h > 10 and x + w <= pb["width"] + 1 and y + h <= pb["height"] + 1):
                raise InputError("crop outside Photo B")
        if body.get("pose"):
            core.Pose.from_json(body["pose"])
        if body.get("pose_lower"):
            core.Pose.from_json(body["pose_lower"])
        s["photo_b_placement"] = {k: body.get(k) for k in ("crop", "pose", "fov_deg", "opacity", "layer", "mask_polygons", "version")}
        if body.get("pose_lower") is not None or body.get("delta_lower") is not None:
            s["photo_b_placement_lower"] = {
                "pose": body.get("pose_lower"),
                "delta": body.get("delta_lower"),
            }
        s["stage"] = "simulating"
        persist(s)
        return view(s)

    return r
