#!/usr/bin/env python3
"""
Blender 4.0.2 Headless Asset Forge Pipeline v3.0 for 《万界军团：纪元对推》.
- Replaces all KayKit chibi toddlers with tall adult-proportioned sci-fi-fantasy rigs,
  cyberpunk drones/troopers, and 4 animated heavy mechs (George/Leela/Mike/Stan).
- Retargets cyberpunk_pack/Character.glb animations onto modular_men/modular_women rigs
  using quaternion basis conjugation so every adult character animates cleanly.
- Builds high-detail procedural Astral Sci-Fi-Fantasy citadels (zero Draco dependency).
- Forges crisp PBR metallic/roughness materials + high-HDR emissive trims for UnrealBloomPass.
- Prunes bloat animations to 4 combat slots (idle/move/attack/death), deletes stale GLBs,
  and emits public/models/manifest.json.
"""
import json
import math
import os
import re
import sys
import bpy
from mathutils import Quaternion, Vector

RAW_DIR = "/home/antigravity/wanjie-juntuan/.cache/raw_cc0"
OUT_DIR = "/home/antigravity/wanjie-juntuan/public/models"
DONOR_CHAR = os.path.join(RAW_DIR, "cyberpunk_pack/Character.glb")
os.makedirs(OUT_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def srgb_to_linear_rgba(rgba):
    if rgba is None:
        return None
    def ch(c):
        c = max(0.0, min(1.0, float(c)))
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    a = float(rgba[3]) if len(rgba) > 3 else 1.0
    return (ch(rgba[0]), ch(rgba[1]), ch(rgba[2]), a)


def set_bsdf_input(bsdf, name, value):
    if name in bsdf.inputs:
        bsdf.inputs[name].default_value = value


def get_bsdf(mat):
    if not mat:
        return None
    if not mat.use_nodes:
        mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if not bsdf:
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    return bsdf


def set_emission(bsdf, emit_rgba=None, emit_strength=None):
    if emit_rgba is not None:
        lin_emit = srgb_to_linear_rgba(emit_rgba)
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = lin_emit
        elif "Emission" in bsdf.inputs:
            bsdf.inputs["Emission"].default_value = lin_emit
    if emit_strength is not None:
        set_bsdf_input(bsdf, "Emission Strength", emit_strength)


def tint_material(mat, base_rgba=None, metallic=None, roughness=None, emit_rgba=None, emit_strength=None):
    bsdf = get_bsdf(mat)
    if not bsdf:
        return
    if base_rgba is not None:
        inp = bsdf.inputs.get("Base Color")
        if inp and not inp.is_linked:
            inp.default_value = srgb_to_linear_rgba(base_rgba)
    if metallic is not None:
        set_bsdf_input(bsdf, "Metallic", metallic)
    if roughness is not None:
        set_bsdf_input(bsdf, "Roughness", roughness)
    set_emission(bsdf, emit_rgba, emit_strength)


def force_color_material(mat, base_rgba, metallic=0.35, roughness=0.32, emit_rgba=None, emit_strength=0.0):
    bsdf = get_bsdf(mat)
    if not bsdf:
        return
    nt = mat.node_tree
    inp = bsdf.inputs.get("Base Color")
    if inp:
        for link in list(inp.links):
            nt.links.remove(link)
        inp.default_value = srgb_to_linear_rgba(base_rgba)
    set_bsdf_input(bsdf, "Metallic", metallic)
    set_bsdf_input(bsdf, "Roughness", roughness)
    if emit_rgba is not None:
        set_emission(bsdf, emit_rgba, emit_strength)
    else:
        set_emission(bsdf, (0.0, 0.0, 0.0, 1.0), emit_strength)


def add_material(name, rgba, metallic=0.5, roughness=0.28, emit_rgba=None, emit_strength=0.0):
    m = bpy.data.materials.new(name=name)
    force_color_material(m, rgba, metallic=metallic, roughness=roughness, emit_rgba=emit_rgba, emit_strength=emit_strength)
    return m


def pack_missing_textures(src_dir):
    for img in bpy.data.images:
        if img.packed_file:
            continue
        fp = bpy.path.abspath(img.filepath)
        if not fp or not os.path.exists(fp):
            cand = os.path.join(src_dir, os.path.basename(img.filepath or img.name))
            if os.path.exists(cand):
                img.filepath = cand
                img.reload()
    try:
        bpy.ops.file.pack_all()
    except Exception:
        pass


def remove_helper_meshes():
    for obj in list(bpy.data.objects):
        if obj.type == "MESH":
            low = obj.name.lower()
            if low.startswith("icosphere") and len(obj.data.materials) == 0:
                bpy.data.objects.remove(obj, do_unlink=True)


def pick_action(actions, patterns):
    for pat in patterns:
        rx = re.compile(pat, re.IGNORECASE)
        for act in actions:
            if rx.search(act.name):
                return act
    return None


def bind_actions_to_armature(arm, keep):
    for act in list(bpy.data.actions):
        if act not in keep.values():
            act.use_fake_user = False
            bpy.data.actions.remove(act)
    for slot, act in keep.items():
        act.name = slot
        act.use_fake_user = True
    if not arm:
        return []
    if not arm.animation_data:
        arm.animation_data_create()
    for trk in list(arm.animation_data.nla_tracks):
        arm.animation_data.nla_tracks.remove(trk)
    for slot in ("idle", "move", "attack", "death"):
        if slot in keep:
            act = keep[slot]
            trk = arm.animation_data.nla_tracks.new()
            trk.name = slot
            f_start = max(1, int(act.frame_range[0]))
            trk.strips.new(slot, f_start, act)
    arm.animation_data.action = keep.get("idle") or next(iter(keep.values()))
    return [s for s in ("idle", "move", "attack", "death") if s in keep]


def prune_and_rename_actions(slots_override=None):
    all_actions = list(bpy.data.actions)
    if not all_actions:
        return []

    patterns = slots_override or {
        "idle": [
            r"idle_swordright",
            r"idle_sword",
            r"idle_neutral",
            r"idle_robotarmature",
            r"idle_humanarmature",
            r"idle_characterarmature",
            r"^idle(_|$)",
            r"\|idle_2?_",
            r"^idle_dragon",
            r"^idle_bat",
            r"^idle_armature",
            r"trex_idle",
            r"velociraptor_idle",
            r"spider_idle",
            r"wasp_flying",
            r"idle",
        ],
        "move": [
            r"run_swordright",
            r"^run_robotarmature",
            r"^walk_robotarmature",
            r"\|run_characterarmature",
            r"\|walk_characterarmature",
            r"run_humanarmature",
            r"walking_humanarmature",
            r"running_a",
            r"running_b",
            r"gallop_animal",
            r"trex_run",
            r"velociraptor_run",
            r"spider_walk",
            r"wasp_flying",
            r"walk_animal",
            r"gallop",
            r"run",
            r"walk",
            r"flying",
        ],
        "attack": [
            r"run_swordattack",
            r"swordslash_robotarmature",
            r"shoot_robotarmature",
            r"punch_robotarmature",
            r"sword_slash_characterarmature",
            r"gun_shoot_characterarmature",
            r"attack_characterarmature",
            r"attack_headbutt",
            r"attack_animal",
            r"dragon_attack2",
            r"bat_attack2",
            r"trex_attack",
            r"velociraptor_attack",
            r"spider_attack",
            r"wasp_attack",
            r"melee_attack",
            r"spellcast",
            r"shoot",
            r"attack",
        ],
        "death": [
            r"^death_robotarmature",
            r"death_characterarmature",
            r"dead_characterarmature",
            r"death_humanarmature",
            r"^death_a",
            r"death_animal",
            r"trex_death",
            r"velociraptor_death",
            r"spider_death",
            r"wasp_death",
            r"death",
            r"dead",
        ],
    }

    keep = {}
    used_ids = set()
    for slot, pats in patterns.items():
        act = pick_action([a for a in all_actions if a.name not in used_ids], pats)
        if not act and slot in ("idle", "move"):
            act = pick_action(all_actions, pats)
        if act:
            if act.name in used_ids:
                dup = act.copy()
                dup.name = slot
                keep[slot] = dup
            else:
                keep[slot] = act
                used_ids.add(act.name)

    armatures = [o for o in bpy.data.objects if o.type == "ARMATURE"]
    if armatures:
        return bind_actions_to_armature(armatures[0], keep)
    return []


def transfer_character_animations(slot_patterns):
    """
    Transfers actions from cyberpunk_pack/Character.glb onto the currently loaded
    Quaternius modular_men/modular_women armature via quaternion basis conjugation:
        q_target = delta @ q_donor @ delta.inverted()
    where delta = t_rest[bn].inverted() @ c_rest[bn].
    """
    t_arms = [o for o in bpy.data.objects if o.type == "ARMATURE"]
    if not t_arms:
        return []
    t_arm = t_arms[0]
    t_objs = set(bpy.data.objects)
    t_acts_before = set(bpy.data.actions)
    t_rest = {b.name: b.matrix_local.to_quaternion() for b in t_arm.data.bones}

    bpy.ops.import_scene.gltf(filepath=DONOR_CHAR)
    donor_objs = [o for o in bpy.data.objects if o not in t_objs]
    donor_arms = [o for o in donor_objs if o.type == "ARMATURE"]
    donor_acts = [a for a in bpy.data.actions if a not in t_acts_before]
    c_rest = {b.name: b.matrix_local.to_quaternion() for b in donor_arms[0].data.bones} if donor_arms else {}

    keep = {}
    used_names = set()
    for slot, pats in slot_patterns.items():
        src = pick_action([a for a in donor_acts if a.name not in used_names], pats)
        if not src:
            src = pick_action(donor_acts, pats)
        if not src:
            continue
        used_names.add(src.name)
        act = src.copy()
        by_bone = {}
        for fc in list(act.fcurves):
            dp = fc.data_path
            if not dp.startswith('pose.bones["') or not dp.endswith("rotation_quaternion"):
                act.fcurves.remove(fc)
                continue
            bn = dp.split('"')[1]
            if bn not in t_rest or bn not in c_rest:
                act.fcurves.remove(fc)
                continue
            by_bone.setdefault(bn, {})[fc.array_index] = fc

        for bn, fcs in by_bone.items():
            if len(fcs) != 4:
                continue
            delta = t_rest[bn].inverted() @ c_rest[bn]
            delta_inv = delta.inverted()
            xs_k = sorted(set(kp.co[0] for fc in fcs.values() for kp in fc.keyframe_points))
            vals = []
            for x in xs_k:
                q_c = Quaternion((
                    fcs[0].evaluate(x),
                    fcs[1].evaluate(x),
                    fcs[2].evaluate(x),
                    fcs[3].evaluate(x),
                )).normalized()
                q_t = (delta @ q_c @ delta_inv).normalized()
                vals.append((x, q_t))
            for idx in range(4):
                fc = fcs[idx]
                while len(fc.keyframe_points) > 0:
                    fc.keyframe_points.remove(fc.keyframe_points[-1])
                for x, q_t in vals:
                    fc.keyframe_points.insert(x, q_t[idx], options={"FAST"})
                fc.update()
        keep[slot] = act

    # Remove donor objects and donor actions
    for o in donor_objs:
        bpy.data.objects.remove(o, do_unlink=True)
    # Remove any orphan donor materials/images/meshes
    for m in list(bpy.data.meshes):
        if m.users == 0:
            bpy.data.meshes.remove(m)
    return bind_actions_to_armature(t_arm, keep)


def measure_mesh_bounds():
    remove_helper_meshes()
    armatures = [o for o in bpy.data.objects if o.type == "ARMATURE"]
    if armatures and armatures[0].animation_data:
        idle_act = next((a for a in bpy.data.actions if a.name.lower() == "idle" or "idle" in a.name.lower()), None)
        if idle_act:
            armatures[0].animation_data.action = idle_act
            bpy.context.scene.frame_set(max(1, int(idle_act.frame_range[0])))
    depsgraph = bpy.context.evaluated_depsgraph_get()
    xs, ys, zs = [], [], []
    tris = 0
    for obj in bpy.data.objects:
        if obj.type != "MESH":
            continue
        eval_obj = obj.evaluated_get(depsgraph)
        mesh = eval_obj.to_mesh()
        if mesh:
            tris += sum(max(0, len(p.vertices) - 2) for p in mesh.polygons)
            mat = obj.matrix_world
            if len(mesh.vertices) > 0:
                step = max(1, len(mesh.vertices) // 600)
                for i in range(0, len(mesh.vertices), step):
                    v = mat @ mesh.vertices[i].co
                    xs.append(v.x)
                    ys.append(v.y)
                    zs.append(v.z)
            eval_obj.to_mesh_clear()
    if not xs:
        return {"minZ": 0.0, "height": 1.0, "width": 1.0, "depth": 1.0, "tris": tris}
    return {
        "minZ": round(float(min(zs)), 4),
        "height": round(float(max(zs) - min(zs)), 4),
        "width": round(float(max(xs) - min(xs)), 4),
        "depth": round(float(max(ys) - min(ys)), 4),
        "tris": int(tris),
    }


def make_bevel_obj(obj, width=0.05, segments=2):
    mod = obj.modifiers.new("Bevel", "BEVEL")
    mod.width = width
    mod.segments = segments
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=mod.name)


# ============================================================
# MATERIAL FORGE FUNCTIONS (PBR Metallic + High-HDR Emissive)
# ============================================================

def forge_iron_infantry():
    # Pearl-silver brushed titanium sci-fi guard with electric-cyan visor & reactor strips
    for mat in bpy.data.materials:
        n = mat.name.lower()
        if "light_accent" in n or "accent" in n:
            force_color_material(mat, (0.20, 0.90, 1.0, 1.0), metallic=0.1, roughness=0.14,
                                 emit_rgba=(0.15, 0.88, 1.0, 1.0), emit_strength=1.2)
        elif "scifi_light" in n:
            force_color_material(mat, (0.68, 0.78, 0.90, 1.0), metallic=0.68, roughness=0.28, emit_strength=0.0)
        elif "maindark" in n:
            force_color_material(mat, (0.14, 0.22, 0.36, 1.0), metallic=0.76, roughness=0.28, emit_strength=0.0)
        elif "scifi_main" in n:
            force_color_material(mat, (0.26, 0.50, 0.86, 1.0), metallic=0.72, roughness=0.28, emit_strength=0.0)
        elif "grey" in n:
            force_color_material(mat, (0.32, 0.40, 0.52, 1.0), metallic=0.72, roughness=0.32, emit_strength=0.0)


def forge_ranger():
    # Sleek Astral Elf Cyber-Archer: emerald-pearl armor + luminous cyan-mint energy trims
    for mat in bpy.data.materials:
        n = mat.name.lower()
        if "lightblue" in n:
            force_color_material(mat, (0.18, 1.0, 0.88, 1.0), metallic=0.15, roughness=0.14,
                                 emit_rgba=(0.12, 0.96, 0.82, 1.0), emit_strength=1.2)
        elif "blue" in n:
            force_color_material(mat, (0.12, 0.62, 0.58, 1.0), metallic=0.62, roughness=0.28, emit_strength=0.0)
        elif "metal" in n:
            force_color_material(mat, (0.74, 0.84, 0.88, 1.0), metallic=0.82, roughness=0.28, emit_strength=0.0)
        elif "black" in n:
            force_color_material(mat, (0.12, 0.18, 0.26, 1.0), metallic=0.58, roughness=0.32, emit_strength=0.0)
        elif "hair" in n:
            force_color_material(mat, (0.80, 0.88, 0.96, 1.0), metallic=0.20, roughness=0.36, emit_strength=0.0)
        elif "brown" in n:
            force_color_material(mat, (0.72, 0.56, 0.28, 1.0), metallic=0.72, roughness=0.28, emit_strength=0.0)
        elif "skin" in n:
            force_color_material(mat, (0.88, 0.72, 0.60, 1.0), metallic=0.05, roughness=0.54, emit_strength=0.0)


def forge_paladin():
    # Tall heroic Ivory-Gold Radiant Paladin Knight
    for mat in bpy.data.materials:
        n = mat.name.lower()
        if "armor" in n:
            force_color_material(mat, (0.66, 0.76, 0.90, 1.0), metallic=0.72, roughness=0.30, emit_strength=0.0)
        elif "boot" in n:
            force_color_material(mat, (0.88, 0.64, 0.16, 1.0), metallic=0.80, roughness=0.28, emit_strength=0.0)
        elif "skin" in n:
            force_color_material(mat, (0.88, 0.72, 0.60, 1.0), metallic=0.05, roughness=0.52, emit_strength=0.0)


def forge_archmage():
    # Celestial Astral Mage: sapphire-platinum robe + glowing starlight cyan accents
    for mat in bpy.data.materials:
        n = mat.name.lower()
        if "purple" in n:
            force_color_material(mat, (0.18, 0.38, 0.88, 1.0), metallic=0.45, roughness=0.32, emit_strength=0.0)
        elif "gold" in n:
            force_color_material(mat, (0.28, 0.94, 1.0, 1.0), metallic=0.42, roughness=0.16,
                                 emit_rgba=(0.24, 0.92, 1.0, 1.0), emit_strength=1.2)
        elif "brown2" in n:
            force_color_material(mat, (0.72, 0.80, 0.90, 1.0), metallic=0.62, roughness=0.28, emit_strength=0.0)
        elif "brown" in n:
            force_color_material(mat, (0.88, 0.68, 0.22, 1.0), metallic=0.78, roughness=0.26, emit_strength=0.0)
        elif "hair" in n:
            force_color_material(mat, (0.76, 0.84, 0.96, 1.0), metallic=0.18, roughness=0.36, emit_strength=0.0)
        elif "skin" in n:
            force_color_material(mat, (0.88, 0.72, 0.62, 1.0), metallic=0.05, roughness=0.52, emit_strength=0.0)


def forge_cyber_barbarian():
    # Sleek carbon-titanium cyber warrior with blazing neon-orange blade & visor
    for mat in bpy.data.materials:
        n = mat.name.lower()
        if "blade_edge" in n:
            force_color_material(mat, (1.0, 0.46, 0.12, 1.0), metallic=0.2, roughness=0.14,
                                 emit_rgba=(1.0, 0.40, 0.08, 1.0), emit_strength=1.8)
        elif "blade" in n:
            force_color_material(mat, (0.78, 0.86, 0.96, 1.0), metallic=0.88, roughness=0.22, emit_strength=0.0)
        elif "accent_dark" in n:
            force_color_material(mat, (0.58, 0.14, 0.18, 1.0), metallic=0.68, roughness=0.30, emit_strength=0.0)
        elif "accent" in n:
            force_color_material(mat, (1.0, 0.34, 0.16, 1.0), metallic=0.35, roughness=0.20,
                                 emit_rgba=(1.0, 0.30, 0.08, 1.0), emit_strength=1.2)
        elif "black" in n:
            force_color_material(mat, (0.16, 0.18, 0.24, 1.0), metallic=0.62, roughness=0.34, emit_strength=0.0)
        else:
            force_color_material(mat, (0.34, 0.38, 0.46, 1.0), metallic=0.68, roughness=0.30, emit_strength=0.0)


def forge_cyber_guard():
    # Obsidian-violet mechanized Abyss trooper with neon magenta-crimson visor
    for mat in bpy.data.materials:
        n = mat.name.lower()
        if "eye" in n:
            force_color_material(mat, (1.0, 0.18, 0.56, 1.0), metallic=0.0, roughness=0.14,
                                 emit_rgba=(1.0, 0.14, 0.55, 1.0), emit_strength=1.8)
        elif "edge" in n:
            force_color_material(mat, (0.76, 0.28, 1.0, 1.0), metallic=0.35, roughness=0.20,
                                 emit_rgba=(0.72, 0.22, 1.0, 1.0), emit_strength=1.1)
        elif "main2" in n:
            force_color_material(mat, (0.38, 0.28, 0.54, 1.0), metallic=0.72, roughness=0.30, emit_strength=0.0)
        elif "main" in n:
            force_color_material(mat, (0.24, 0.20, 0.34, 1.0), metallic=0.72, roughness=0.30, emit_strength=0.0)
        elif "dark" in n:
            force_color_material(mat, (0.14, 0.14, 0.20, 1.0), metallic=0.68, roughness=0.34, emit_strength=0.0)
        else:
            force_color_material(mat, (0.48, 0.52, 0.64, 1.0), metallic=0.72, roughness=0.28, emit_strength=0.0)


def forge_flying_drone():
    # Hovering cyber-sniper drone with electric violet laser optics
    for mat in bpy.data.materials:
        n = mat.name.lower()
        if "edge" in n or "material.001" in n or "material.002" in n:
            force_color_material(mat, (0.78, 0.28, 1.0, 1.0), metallic=0.2, roughness=0.14,
                                 emit_rgba=(0.76, 0.24, 1.0, 1.0), emit_strength=1.5)
        elif "material.003" in n or "material.004" in n:
            force_color_material(mat, (1.0, 0.22, 0.42, 1.0), metallic=0.15, roughness=0.14,
                                 emit_rgba=(1.0, 0.20, 0.38, 1.0), emit_strength=1.4)
        elif "main2" in n:
            force_color_material(mat, (0.44, 0.34, 0.62, 1.0), metallic=0.72, roughness=0.28, emit_strength=0.0)
        elif "main" in n:
            force_color_material(mat, (0.58, 0.64, 0.78, 1.0), metallic=0.76, roughness=0.26, emit_strength=0.0)
        else:
            force_color_material(mat, (0.32, 0.36, 0.48, 1.0), metallic=0.68, roughness=0.30, emit_strength=0.0)


def forge_necromancer():
    # Abyss Sovereign King: dark-chrome violet-gold robes + neon violet crown & gauntlets
    for mat in bpy.data.materials:
        n = mat.name.lower()
        if "gold" in n:
            force_color_material(mat, (0.86, 0.32, 1.0, 1.0), metallic=0.45, roughness=0.18,
                                 emit_rgba=(0.82, 0.24, 1.0, 1.0), emit_strength=1.2)
        elif "blue" in n:
            force_color_material(mat, (0.26, 0.14, 0.48, 1.0), metallic=0.52, roughness=0.30, emit_strength=0.0)
        elif "metal" in n:
            force_color_material(mat, (0.62, 0.68, 0.82, 1.0), metallic=0.82, roughness=0.26, emit_strength=0.0)
        elif "eye" in n:
            force_color_material(mat, (1.0, 0.22, 0.72, 1.0), metallic=0.0, roughness=0.12,
                                 emit_rgba=(1.0, 0.18, 0.68, 1.0), emit_strength=1.8)
        elif "hair" in n:
            force_color_material(mat, (0.66, 0.56, 0.86, 1.0), metallic=0.18, roughness=0.36, emit_strength=0.0)
        elif "skin" in n:
            force_color_material(mat, (0.72, 0.70, 0.82, 1.0), metallic=0.10, roughness=0.46, emit_strength=0.0)
        else:
            force_color_material(mat, (0.24, 0.20, 0.32, 1.0), metallic=0.58, roughness=0.32, emit_strength=0.0)


def forge_cyber_minion():
    for mat in bpy.data.materials:
        n = mat.name.lower()
        if "eye" in n:
            force_color_material(mat, (1.0, 0.24, 0.24, 1.0), metallic=0.0, roughness=0.14,
                                 emit_rgba=(1.0, 0.20, 0.16, 1.0), emit_strength=1.6)
        elif "edge" in n:
            force_color_material(mat, (0.95, 0.30, 0.72, 1.0), metallic=0.35, roughness=0.20,
                                 emit_rgba=(0.90, 0.22, 0.68, 1.0), emit_strength=1.0)
        else:
            force_color_material(mat, (0.34, 0.30, 0.46, 1.0), metallic=0.68, roughness=0.32, emit_strength=0.0)


def make_mech_forger(emit_rgb, emit_strength=0.06, metallic=0.66, roughness=0.28):
    def _fn():
        for mat in bpy.data.materials:
            tint_material(
                mat,
                metallic=metallic,
                roughness=roughness,
                emit_rgba=(emit_rgb[0], emit_rgb[1], emit_rgb[2], 1.0),
                emit_strength=emit_strength,
            )
    return _fn


def forge_war_bull():
    # Rich burnished bronze-copper war bull with subtle amber horns & bright eyes
    for mat in bpy.data.materials:
        n = mat.name.lower()
        if "horn" in n:
            force_color_material(mat, (0.98, 0.78, 0.28, 1.0), metallic=0.58, roughness=0.24,
                                 emit_rgba=(1.0, 0.74, 0.18, 1.0), emit_strength=0.5)
        elif "eye" in n and "white" not in n:
            force_color_material(mat, (1.0, 0.90, 0.32, 1.0), metallic=0.0, roughness=0.12,
                                 emit_rgba=(1.0, 0.84, 0.20, 1.0), emit_strength=2.0)
        elif "hoof" in n or "hooves" in n:
            force_color_material(mat, (0.76, 0.58, 0.28, 1.0), metallic=0.78, roughness=0.28, emit_strength=0.0)
        else:
            force_color_material(mat, (0.62, 0.34, 0.14, 1.0), metallic=0.45, roughness=0.36, emit_strength=0.0)


def forge_demon_bull():
    # Deep metallic crimson-obsidian molten bull
    for mat in bpy.data.materials:
        n = mat.name.lower()
        if "horn" in n:
            force_color_material(mat, (1.0, 0.46, 0.10, 1.0), metallic=0.25, roughness=0.22,
                                 emit_rgba=(1.0, 0.40, 0.06, 1.0), emit_strength=1.2)
        elif "eye" in n and "white" not in n:
            force_color_material(mat, (1.0, 0.22, 0.06, 1.0), metallic=0.0, roughness=0.12,
                                 emit_rgba=(1.0, 0.22, 0.04, 1.0), emit_strength=2.2)
        elif "hoof" in n or "hooves" in n:
            force_color_material(mat, (1.0, 0.48, 0.12, 1.0), metallic=0.55, roughness=0.26,
                                 emit_rgba=(1.0, 0.38, 0.06, 1.0), emit_strength=0.8)
        else:
            force_color_material(mat, (0.36, 0.12, 0.16, 1.0), metallic=0.55, roughness=0.32, emit_strength=0.0)


def forge_horse_white():
    for mat in bpy.data.materials:
        n = mat.name.lower()
        if "hair" in n:
            force_color_material(mat, (0.76, 0.86, 0.96, 1.0), metallic=0.25, roughness=0.34, emit_strength=0.0)
        elif "hoof" in n or "hooves" in n:
            force_color_material(mat, (0.92, 0.72, 0.24, 1.0), metallic=0.82, roughness=0.26,
                                 emit_rgba=(1.0, 0.74, 0.20, 1.0), emit_strength=0.3)
        elif "eye" in n and "white" not in n:
            force_color_material(mat, (0.28, 0.92, 1.0, 1.0), metallic=0.0, roughness=0.12,
                                 emit_rgba=(0.24, 0.88, 1.0, 1.0), emit_strength=1.8)
        else:
            force_color_material(mat, (0.84, 0.88, 0.94, 1.0), metallic=0.40, roughness=0.32, emit_strength=0.0)


def forge_dark_horse():
    for mat in bpy.data.materials:
        n = mat.name.lower()
        if "hair" in n:
            force_color_material(mat, (0.92, 0.22, 0.38, 1.0), metallic=0.15, roughness=0.28,
                                 emit_rgba=(1.0, 0.20, 0.36, 1.0), emit_strength=0.9)
        elif "hoof" in n or "hooves" in n:
            force_color_material(mat, (0.96, 0.46, 0.10, 1.0), metallic=0.50, roughness=0.26,
                                 emit_rgba=(1.0, 0.42, 0.08, 1.0), emit_strength=0.9)
        elif "eye" in n and "white" not in n:
            force_color_material(mat, (1.0, 0.22, 0.10, 1.0), metallic=0.0, roughness=0.12,
                                 emit_rgba=(1.0, 0.20, 0.08, 1.0), emit_strength=2.0)
        else:
            force_color_material(mat, (0.22, 0.18, 0.30, 1.0), metallic=0.58, roughness=0.32, emit_strength=0.0)


def forge_wolf():
    for mat in bpy.data.materials:
        n = mat.name.lower()
        if "eye" in n and "white" not in n:
            force_color_material(mat, (1.0, 0.72, 0.18, 1.0), metallic=0.0, roughness=0.12,
                                 emit_rgba=(1.0, 0.68, 0.12, 1.0), emit_strength=1.9)
        elif "claw" in n or "tooth" in n or "teeth" in n:
            force_color_material(mat, (0.88, 0.90, 0.96, 1.0), metallic=0.76, roughness=0.26, emit_strength=0.0)
        else:
            force_color_material(mat, (0.52, 0.58, 0.68, 1.0), metallic=0.36, roughness=0.38, emit_strength=0.0)


def forge_behemoth():
    # Armored Cyber-Tyrant Behemoth T-Rex with glowing molten eyes & crisp ridges
    for mat in bpy.data.materials:
        n = mat.name.lower()
        if "eye" in n and "white" not in n:
            force_color_material(mat, (1.0, 0.32, 0.08, 1.0), metallic=0.0, roughness=0.12,
                                 emit_rgba=(1.0, 0.28, 0.06, 1.0), emit_strength=2.0)
        elif "belly" in n or "light" in n or "stripe" in n:
            force_color_material(mat, (0.82, 0.44, 0.16, 1.0), metallic=0.40, roughness=0.32, emit_strength=0.0)
        elif "claw" in n or "teeth" in n or "tooth" in n:
            force_color_material(mat, (0.88, 0.84, 0.72, 1.0), metallic=0.70, roughness=0.26, emit_strength=0.0)
        else:
            force_color_material(mat, (0.32, 0.26, 0.38, 1.0), metallic=0.55, roughness=0.34, emit_strength=0.0)


def forge_spider():
    for mat in bpy.data.materials:
        n = mat.name.lower()
        if "eye" in n or "glow" in n or "green" in n:
            force_color_material(mat, (0.22, 1.0, 0.58, 1.0), metallic=0.15, roughness=0.14,
                                 emit_rgba=(0.18, 1.0, 0.52, 1.0), emit_strength=1.8)
        else:
            force_color_material(mat, (0.24, 0.20, 0.34, 1.0), metallic=0.62, roughness=0.30, emit_strength=0.0)


def forge_holy_dragon():
    for mat in bpy.data.materials:
        n = mat.name.lower()
        if "wing" in n:
            force_color_material(mat, (0.96, 0.74, 0.22, 1.0), metallic=0.48, roughness=0.28,
                                 emit_rgba=(1.0, 0.80, 0.22, 1.0), emit_strength=0.35)
        elif "belly" in n:
            force_color_material(mat, (0.90, 0.80, 0.56, 1.0), metallic=0.42, roughness=0.32, emit_strength=0.0)
        elif "claw" in n:
            force_color_material(mat, (0.94, 0.72, 0.20, 1.0), metallic=0.86, roughness=0.24, emit_strength=0.0)
        elif "eye" in n:
            force_color_material(mat, (0.30, 0.96, 1.0, 1.0), metallic=0.0, roughness=0.12,
                                 emit_rgba=(0.24, 0.94, 1.0, 1.0), emit_strength=2.2)
        else:
            force_color_material(mat, (0.86, 0.82, 0.70, 1.0), metallic=0.52, roughness=0.30, emit_strength=0.0)


def forge_abyss_dragon():
    for mat in bpy.data.materials:
        n = mat.name.lower()
        if "wing" in n:
            force_color_material(mat, (0.76, 0.12, 0.28, 1.0), metallic=0.36, roughness=0.28,
                                 emit_rgba=(0.88, 0.12, 0.26, 1.0), emit_strength=0.45)
        elif "belly" in n:
            force_color_material(mat, (0.44, 0.12, 0.22, 1.0), metallic=0.42, roughness=0.32, emit_strength=0.0)
        elif "claw" in n:
            force_color_material(mat, (0.68, 0.64, 0.80, 1.0), metallic=0.82, roughness=0.24, emit_strength=0.0)
        elif "eye" in n:
            force_color_material(mat, (1.0, 0.30, 0.08, 1.0), metallic=0.0, roughness=0.12,
                                 emit_rgba=(1.0, 0.26, 0.05, 1.0), emit_strength=2.2)
        else:
            force_color_material(mat, (0.20, 0.12, 0.30, 1.0), metallic=0.60, roughness=0.30, emit_strength=0.0)


def forge_calamity_dragon():
    for mat in bpy.data.materials:
        n = mat.name.lower()
        if "wing" in n:
            force_color_material(mat, (0.14, 0.78, 0.96, 1.0), metallic=0.45, roughness=0.24,
                                 emit_rgba=(0.14, 0.84, 1.0, 1.0), emit_strength=0.75)
        elif "belly" in n:
            force_color_material(mat, (0.86, 0.36, 0.12, 1.0), metallic=0.42, roughness=0.28,
                                 emit_rgba=(1.0, 0.38, 0.10, 1.0), emit_strength=0.45)
        elif "claw" in n:
            force_color_material(mat, (0.96, 0.80, 0.32, 1.0), metallic=0.88, roughness=0.22, emit_strength=0.0)
        elif "eye" in n:
            force_color_material(mat, (1.0, 0.96, 0.52, 1.0), metallic=0.0, roughness=0.12,
                                 emit_rgba=(1.0, 0.92, 0.36, 1.0), emit_strength=2.4)
        else:
            force_color_material(mat, (0.16, 0.26, 0.52, 1.0), metallic=0.64, roughness=0.28, emit_strength=0.0)


def forge_horned_triceratops():
    # Armored bronze-iron horned Triceratops with warm amber horn crest
    # Quaternius Triceratops.glb stores a constant non-identity root pose quaternion
    # (0.6035, 0.3685, -0.6035, -0.3685) outside keyframes; Blender glTF export resets
    # unkeyed pose transforms to rest, pitching the dinosaur vertically. Key it into every action.
    arm = next((o for o in bpy.data.objects if o.type == "ARMATURE"), None)
    if arm and "root" in arm.pose.bones:
        pb = arm.pose.bones["root"]
        root_q = pb.rotation_quaternion.copy()
        if abs(root_q.w - 1.0) > 0.01 or abs(root_q.x) > 0.01 or abs(root_q.y) > 0.01 or abs(root_q.z) > 0.01:
            for act in bpy.data.actions:
                f0 = int(act.frame_range[0])
                f1 = max(f0 + 1, int(act.frame_range[1]))
                for idx in range(4):
                    dp = 'pose.bones["root"].rotation_quaternion'
                    fc = act.fcurves.find(dp, index=idx) or act.fcurves.new(dp, index=idx)
                    fc.keyframe_points.insert(f0, root_q[idx], options={"FAST"})
                    fc.keyframe_points.insert(f1, root_q[idx], options={"FAST"})
                    for kp in fc.keyframe_points:
                        kp.interpolation = "CONSTANT"
            bpy.context.view_layer.update()

    for mat in bpy.data.materials:
        n = mat.name.lower()
        if "light" in n:
            force_color_material(mat, (0.86, 0.68, 0.36, 1.0), metallic=0.58, roughness=0.28,
                                 emit_rgba=(0.98, 0.72, 0.24, 1.0), emit_strength=0.35)
        elif "purple" in n:
            force_color_material(mat, (0.56, 0.24, 0.14, 1.0), metallic=0.52, roughness=0.34, emit_strength=0.0)
        else:
            force_color_material(mat, (0.34, 0.28, 0.22, 1.0), metallic=0.56, roughness=0.36, emit_strength=0.0)


def forge_velociraptor():
    # Crimson-amber predator Velociraptor with obsidian dorsal stripes
    for mat in bpy.data.materials:
        n = mat.name.lower()
        if "light" in n:
            force_color_material(mat, (0.94, 0.58, 0.22, 1.0), metallic=0.34, roughness=0.32,
                                 emit_rgba=(1.0, 0.48, 0.12, 1.0), emit_strength=0.28)
        elif "black" in n:
            force_color_material(mat, (0.16, 0.12, 0.16, 1.0), metallic=0.62, roughness=0.28, emit_strength=0.0)
        else:
            force_color_material(mat, (0.58, 0.16, 0.14, 1.0), metallic=0.38, roughness=0.34, emit_strength=0.0)


def forge_giant_wasp():
    # Obsidian-emerald giant venom wasp with glowing toxic stinger & translucent wings
    for mat in bpy.data.materials:
        n = mat.name.lower()
        if "blue" in n:
            force_color_material(mat, (0.32, 0.96, 0.78, 1.0), metallic=0.28, roughness=0.18,
                                 emit_rgba=(0.18, 0.95, 0.68, 1.0), emit_strength=0.65)
        elif "yellow" in n:
            force_color_material(mat, (0.48, 1.0, 0.26, 1.0), metallic=0.35, roughness=0.24,
                                 emit_rgba=(0.42, 0.96, 0.18, 1.0), emit_strength=0.95)
        elif "orange" in n:
            force_color_material(mat, (0.92, 0.68, 0.14, 1.0), metallic=0.52, roughness=0.28, emit_strength=0.0)
        else:
            force_color_material(mat, (0.12, 0.16, 0.18, 1.0), metallic=0.72, roughness=0.26, emit_strength=0.0)


def forge_dread_bat():
    # Dark crimson-violet shadow gargoyle bat with glowing magenta eyes
    for mat in bpy.data.materials:
        n = mat.name.lower()
        if "eye" in n:
            force_color_material(mat, (1.0, 0.18, 0.48, 1.0), metallic=0.0, roughness=0.12,
                                 emit_rgba=(1.0, 0.14, 0.46, 1.0), emit_strength=2.2)
        elif "belly" in n:
            force_color_material(mat, (0.46, 0.16, 0.34, 1.0), metallic=0.36, roughness=0.36, emit_strength=0.0)
        elif "nose" in n:
            force_color_material(mat, (0.82, 0.24, 0.40, 1.0), metallic=0.22, roughness=0.30, emit_strength=0.0)
        elif "black" in n:
            force_color_material(mat, (0.14, 0.10, 0.22, 1.0), metallic=0.55, roughness=0.34, emit_strength=0.0)
        else:
            force_color_material(mat, (0.28, 0.16, 0.38, 1.0), metallic=0.44, roughness=0.32, emit_strength=0.0)


def forge_plague_slime():
    # Glossy toxic emerald plague slime with glowing lime eyes
    for mat in bpy.data.materials:
        n = mat.name.lower()
        if "eye" in n:
            force_color_material(mat, (0.98, 1.0, 0.32, 1.0), metallic=0.0, roughness=0.10,
                                 emit_rgba=(0.92, 1.0, 0.20, 1.0), emit_strength=2.2)
        else:
            force_color_material(mat, (0.14, 0.72, 0.34, 1.0), metallic=0.18, roughness=0.18,
                                 emit_rgba=(0.12, 0.68, 0.28, 1.0), emit_strength=0.42)


def forge_artillery_walker():
    # Imperial gunmetal-gold heavy bipedal siege artillery walker
    for mat in bpy.data.materials:
        n = mat.name.lower()
        if "eye" in n or "green" in n:
            force_color_material(mat, (0.24, 0.94, 1.0, 1.0), metallic=0.12, roughness=0.14,
                                 emit_rgba=(0.20, 0.90, 1.0, 1.0), emit_strength=1.8)
        elif "orange" in n or "edge" in n:
            force_color_material(mat, (0.96, 0.74, 0.20, 1.0), metallic=0.82, roughness=0.24,
                                 emit_rgba=(1.0, 0.68, 0.14, 1.0), emit_strength=0.45)
        elif "dark" in n:
            force_color_material(mat, (0.18, 0.22, 0.28, 1.0), metallic=0.76, roughness=0.30, emit_strength=0.0)
        elif "light" in n:
            force_color_material(mat, (0.76, 0.80, 0.88, 1.0), metallic=0.78, roughness=0.26, emit_strength=0.0)
        else:
            force_color_material(mat, (0.36, 0.44, 0.56, 1.0), metallic=0.74, roughness=0.28, emit_strength=0.0)


def forge_frost_dragon():
    # Glacial sapphire-ice crystal Frost Dragon with luminous cyan wings & eyes
    for mat in bpy.data.materials:
        n = mat.name.lower()
        if "wing" in n:
            force_color_material(mat, (0.48, 0.90, 1.0, 1.0), metallic=0.40, roughness=0.20,
                                 emit_rgba=(0.36, 0.88, 1.0, 1.0), emit_strength=0.65)
        elif "belly" in n:
            force_color_material(mat, (0.76, 0.90, 0.98, 1.0), metallic=0.38, roughness=0.28, emit_strength=0.0)
        elif "claw" in n:
            force_color_material(mat, (0.88, 0.96, 1.0, 1.0), metallic=0.88, roughness=0.20, emit_strength=0.0)
        elif "eye" in n:
            force_color_material(mat, (0.72, 1.0, 1.0, 1.0), metallic=0.0, roughness=0.10,
                                 emit_rgba=(0.56, 0.98, 1.0, 1.0), emit_strength=2.5)
        else:
            force_color_material(mat, (0.28, 0.56, 0.86, 1.0), metallic=0.58, roughness=0.26, emit_strength=0.0)


# ============================================================
# PROCEDURAL NEXT-GEN SCI-FI-FANTASY CITADELS (ZERO DRACO!)
# ============================================================

def build_ally_fortress():
    clear_scene()
    pearl_mat = add_material("AllyPearlTitanium", (0.82, 0.88, 0.96, 1.0), metallic=0.72, roughness=0.26)
    steel_mat = add_material("AllySlateSteel", (0.30, 0.42, 0.62, 1.0), metallic=0.78, roughness=0.28)
    gold_mat = add_material("AllyRadiantGold", (0.96, 0.74, 0.22, 1.0), metallic=0.86, roughness=0.24,
                            emit_rgba=(1.0, 0.72, 0.18, 1.0), emit_strength=0.25)
    cyan_mat = add_material("AllyCyanCore", (0.18, 0.92, 1.0, 1.0), metallic=0.12, roughness=0.14,
                            emit_rgba=(0.16, 0.88, 1.0, 1.0), emit_strength=1.6)

    # Multi-tier octagonal titanium plinth
    bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=2.55, depth=0.65, location=(0, 0, 0.325))
    o = bpy.context.active_object; o.name = "AllyBase1"; o.data.materials.append(steel_mat); make_bevel_obj(o, 0.06, 2)

    bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=2.05, depth=0.85, location=(0, 0, 1.05))
    o = bpy.context.active_object; o.name = "AllyBase2"; o.data.materials.append(pearl_mat); make_bevel_obj(o, 0.06, 2)

    # Glowing base conduit ring
    bpy.ops.mesh.primitive_torus_add(major_radius=2.15, minor_radius=0.075, location=(0, 0, 0.72))
    o = bpy.context.active_object; o.name = "AllyRingLow"; o.data.materials.append(cyan_mat)

    # Central sanctuary tower shaft
    bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=1.28, depth=2.15, location=(0, 0, 2.35))
    o = bpy.context.active_object; o.name = "AllyKeep"; o.data.materials.append(pearl_mat); make_bevel_obj(o, 0.05, 2)

    # Four angled sci-fi buttress wing fins
    for ang in (45, 135, 225, 315):
        rad = math.radians(ang)
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(math.cos(rad) * 1.65, math.sin(rad) * 1.65, 2.05))
        b = bpy.context.active_object
        b.name = f"AllyFin_{ang}"
        b.scale = (0.36, 0.92, 2.2)
        b.rotation_euler = (0.0, 0.0, rad + math.pi * 0.5)
        b.data.materials.append(pearl_mat)
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
        make_bevel_obj(b, 0.04, 1)

        # Gold energy strip on each fin
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(math.cos(rad) * 1.88, math.sin(rad) * 1.88, 2.05))
        st = bpy.context.active_object
        st.name = f"AllyFinStrip_{ang}"
        st.scale = (0.10, 0.14, 1.9)
        st.rotation_euler = (0.0, 0.0, rad + math.pi * 0.5)
        st.data.materials.append(cyan_mat)

    # Glowing geodesic astral dome (named AstralDome, never Icosphere)
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=1.08, location=(0, 0, 3.65))
    dome = bpy.context.active_object; dome.name = "AstralDome"; dome.data.materials.append(cyan_mat)

    # Gold crown collar around dome base
    bpy.ops.mesh.primitive_torus_add(major_radius=1.18, minor_radius=0.11, location=(0, 0, 3.45))
    col = bpy.context.active_object; col.name = "AllyCrownCollar"; col.data.materials.append(gold_mat)

    # Radiant beacon spire rising from dome
    bpy.ops.mesh.primitive_cone_add(vertices=8, radius1=0.38, radius2=0.05, depth=1.55, location=(0, 0, 5.05))
    sp = bpy.context.active_object; sp.name = "AllySpire"; sp.data.materials.append(gold_mat)

    # Floating beacon halo near spire tip
    bpy.ops.mesh.primitive_torus_add(major_radius=0.58, minor_radius=0.06, location=(0, 0, 4.95))
    hl = bpy.context.active_object; hl.name = "AllySpireHalo"; hl.data.materials.append(cyan_mat)

    # Front grand gate arch facing +Y (rotated by BattleScene)
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0, 1.55, 1.45))
    gate = bpy.context.active_object; gate.name = "AllyGate"; gate.scale = (1.15, 0.35, 1.55); gate.data.materials.append(cyan_mat)


def build_enemy_fortress():
    clear_scene()
    obs_mat = add_material("EnemyObsidianChrome", (0.20, 0.16, 0.30, 1.0), metallic=0.76, roughness=0.28)
    violet_mat = add_material("EnemyVioletArmor", (0.36, 0.20, 0.56, 1.0), metallic=0.70, roughness=0.28)
    magenta_mat = add_material("EnemyMagentaConduit", (0.96, 0.18, 0.72, 1.0), metallic=0.15, roughness=0.14,
                               emit_rgba=(0.98, 0.16, 0.68, 1.0), emit_strength=1.8)
    lava_mat = add_material("LavaCore", (1.0, 0.26, 0.08, 1.0), metallic=0.1, roughness=0.14,
                            emit_rgba=(1.0, 0.24, 0.06, 1.0), emit_strength=2.4)

    # Hexagonal armored reactor base
    bpy.ops.mesh.primitive_cylinder_add(vertices=6, radius=2.6, depth=0.8, location=(0, 0, 0.4))
    o = bpy.context.active_object; o.name = "EnemyBase1"; o.data.materials.append(obs_mat); make_bevel_obj(o, 0.06, 2)

    bpy.ops.mesh.primitive_cylinder_add(vertices=6, radius=1.95, depth=1.1, location=(0, 0, 1.25))
    o = bpy.context.active_object; o.name = "EnemyBase2"; o.data.materials.append(violet_mat); make_bevel_obj(o, 0.05, 2)

    bpy.ops.mesh.primitive_torus_add(major_radius=2.12, minor_radius=0.08, location=(0, 0, 0.86))
    o = bpy.context.active_object; o.name = "EnemyRingLow"; o.data.materials.append(magenta_mat)

    # Central dark reactor column
    bpy.ops.mesh.primitive_cylinder_add(vertices=6, radius=1.1, depth=3.2, location=(0, 0, 2.9))
    o = bpy.context.active_object; o.name = "EnemyCoreShaft"; o.data.materials.append(obs_mat); make_bevel_obj(o, 0.04, 2)

    # Four angled obsidian cyber-pylons framing the suspended core
    for ang in (45, 135, 225, 315):
        rad = math.radians(ang)
        bpy.ops.mesh.primitive_cone_add(
            vertices=4,
            radius1=0.46,
            radius2=0.08,
            depth=4.4,
            location=(math.cos(rad) * 1.55, math.sin(rad) * 1.55, 2.8),
            rotation=(math.sin(rad) * 0.24, -math.cos(rad) * 0.24, rad),
        )
        p = bpy.context.active_object; p.name = f"EnemyPylon_{ang}"; p.data.materials.append(obs_mat)

        # Glowing plasma vein on each pylon
        bpy.ops.mesh.primitive_cube_add(
            size=1.0,
            location=(math.cos(rad) * 1.72, math.sin(rad) * 1.72, 2.6),
            rotation=(math.sin(rad) * 0.24, -math.cos(rad) * 0.24, rad),
        )
        v = bpy.context.active_object; v.name = f"EnemyVein_{ang}"; v.scale = (0.12, 0.12, 2.8); v.data.materials.append(magenta_mat)

    # Reactor energy rings encircling column
    bpy.ops.mesh.primitive_torus_add(major_radius=1.32, minor_radius=0.085, location=(0, 0, 3.2))
    r = bpy.context.active_object; r.name = "EnemyMidRing"; r.data.materials.append(magenta_mat)

    # Suspended blazing LavaCore orb at apex (matched by BattleScene orbCenter check)
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=0.72, location=(0, 0, 5.45))
    orb = bpy.context.active_object; orb.name = "AbyssCoreOrb"; orb.data.materials.append(lava_mat)


# ============================================================
# JOB REGISTRY
# ============================================================

RETARGET_MELEE = {
    "idle": [r"idle_sword", r"idle_neutral", r"idle"],
    "move": [r"\|run_characterarmature", r"run_characterarmature", r"run"],
    "attack": [r"sword_slash", r"punch_right", r"attack"],
    "death": [r"death_characterarmature", r"death"],
}
RETARGET_RANGED = {
    "idle": [r"idle_gun_pointing", r"idle_neutral", r"idle"],
    "move": [r"run_shoot", r"\|run_characterarmature", r"run"],
    "attack": [r"gun_shoot", r"idle_gun_shoot", r"shoot"],
    "death": [r"death_characterarmature", r"death"],
}
RETARGET_CASTER = {
    "idle": [r"idle_neutral", r"idle"],
    "move": [r"\|run_characterarmature", r"run"],
    "attack": [r"gun_shoot", r"punch_right", r"interact"],
    "death": [r"death_characterarmature", r"death"],
}

JOBS = [
    # (out_id, src_rel_or_none, target_height, forge_fn, retarget_map, proc_builder, note)
    ("iron_infantry", "modular_men/Spacesuit.glb", 2.02, forge_iron_infantry, RETARGET_MELEE, None, "Adult sci-fi Spacesuit guard with retargeted animations"),
    ("ranger", "modular_women/SciFi.glb", 1.98, forge_ranger, RETARGET_RANGED, None, "Adult cyber-elf SciFi archer with retargeted animations"),
    ("paladin", "single_knight_pack/KnightCharacter.glb", 2.18, forge_paladin, None, None, "Tall adult heroic KnightCharacter in radiant ivory-gold"),
    ("archmage", "modular_women/Witch.glb", 2.08, forge_archmage, RETARGET_CASTER, None, "Adult Astral Mage Witch with retargeted animations"),
    ("barbarian", "cyberpunk_pack/Character.glb", 2.05, forge_cyber_barbarian, None, None, "Sleek cyberpunk melee warrior with glowing blade"),
    ("skeleton_guard", "cyberpunk_pack/Enemy_2Legs_Gun.glb", 1.98, forge_cyber_guard, None, None, "Abyss cyber bipedal gun trooper"),
    ("skeleton_archer", "cyberpunk_pack/Enemy_Flying_Gun.glb", 1.85, forge_flying_drone, None, None, "Hovering abyss laser sniper drone"),
    ("necromancer", "modular_men/King.glb", 2.14, forge_necromancer, RETARGET_CASTER, None, "Abyss Sovereign King caster with retargeted animations"),
    ("skeleton_minion", "cyberpunk_pack/Enemy_2Legs.glb", 1.55, forge_cyber_minion, None, None, "Light abyss cyber drone minion"),
    ("war_bull", "animals_pack/Bull.glb", 2.05, forge_war_bull, None, None, "Bright bronze-gold war bull with glowing amber horns"),
    ("demon_bull", "animals_pack/Bull.glb", 2.32, forge_demon_bull, None, None, "Metallic crimson-obsidian molten demon bull"),
    ("horse_white", "animals_pack/Horse_White.glb", 2.08, forge_horse_white, None, None, "Pearl-metallic celestial horse mount"),
    ("horse_dark", "animals_pack/Horse.glb", 2.12, forge_dark_horse, None, None, "Dark chrome hell steed with glowing mane & hooves"),
    ("wolf", "animals_pack/Wolf.glb", 1.45, forge_wolf, None, None, "Silver-chrome cyber wolf mount"),
    ("behemoth", "dinosaurs_pack/Trex.glb", 3.40, forge_behemoth, None, None, "Armored molten-ridged T-Rex Behemoth"),
    ("triceratops", "mech_pack/Mike.glb", 2.55, make_mech_forger((1.0, 0.56, 0.16), 0.06, 0.64, 0.28), None, None, "Heavy siege mech Mike in burnished titanium-amber"),
    ("mech_holy", "mech_pack/George.glb", 3.10, make_mech_forger((0.96, 0.80, 0.28), 0.06, 0.68, 0.28), None, None, "Mythic Holy Arbiter mech George in ivory-gold"),
    ("mech_astral", "mech_pack/Leela.glb", 2.95, make_mech_forger((0.20, 0.86, 1.0), 0.06, 0.64, 0.28), None, None, "Mythic Astral Archmage mech Leela in sapphire-cyan"),
    ("mech_lich", "mech_pack/Stan.glb", 3.15, make_mech_forger((0.88, 0.24, 1.0), 0.06, 0.68, 0.28), None, None, "Mythic Eternal Lich King mech Stan in obsidian-magenta"),
    ("spider", "easy_enemies_pack/Spider.glb", 1.32, forge_spider, None, None, "Bio-cyber venom spider with glowing emerald eyes"),
    ("holy_dragon", "quaternius_monsters/Dragon.glb", 3.35, forge_holy_dragon, None, None, "Ivory-gold luminous Holy Dragon"),
    ("abyss_dragon", "quaternius_monsters/Dragon.glb", 3.45, forge_abyss_dragon, None, None, "Obsidian-crimson luminous Abyss Dragon"),
    ("calamity_dragon", "quaternius_monsters/Dragon.glb", 3.95, forge_calamity_dragon, None, None, "Azure-flame mythic Calamity Dragon"),
    ("horned_triceratops", "dinosaurs_pack/Triceratops.glb", 2.38, forge_horned_triceratops, None, None, "Armored bronze-horn Triceratops"),
    ("velociraptor", "dinosaurs_pack/Velociraptor.glb", 1.64, forge_velociraptor, None, None, "Crimson-amber armored Velociraptor"),
    ("giant_wasp", "easy_enemies_pack/Wasp.glb", 1.78, forge_giant_wasp, None, None, "Obsidian-emerald giant venom Wasp"),
    ("dread_bat", "quaternius_monsters/Bat.glb", 1.96, forge_dread_bat, None, None, "Abyss crimson-violet Gargoyle Bat"),
    ("plague_slime", "quaternius_monsters/Slime.glb", 1.62, forge_plague_slime, None, None, "Toxic emerald Plague Slime"),
    ("artillery_walker", "cyberpunk_pack/Enemy_Large_Gun.glb", 2.88, forge_artillery_walker, None, None, "Heavy bipedal siege artillery walker"),
    ("frost_dragon", "quaternius_monsters/Dragon.glb", 3.72, forge_frost_dragon, None, None, "Glacial sapphire-ice Frost Dragon"),
    # Procedural Next-Gen Fortresses (zero Draco)
    ("fortress_ally", None, 5.8, None, None, build_ally_fortress, "Procedural Astral Titanium Citadel with geodesic dome"),
    ("fortress_enemy", None, 6.4, None, None, build_enemy_fortress, "Procedural Obsidian Abyss Reactor Citadel"),
    # Loot drops
    ("drop_gold", "rpg_items_pack/Coin_Star.glb", 0.76, None, None, None, "Gold coin drop"),
    ("drop_soul", "rpg_items_pack/Crystal1.glb", 0.88, None, None, None, "Soul crystal drop"),
    ("drop_core", "rpg_items_pack/Crystal3.glb", 0.98, None, None, None, "Fusion core drop"),
    ("drop_rune", "rpg_items_pack/Scroll.glb", 0.18, None, None, None, "Rune scroll drop"),
]

COMPOUNDS = {
    "royal_cavalry": {
        "mountModel": "horse_white",
        "riderModel": "paladin",
        "riderOffsetY": 1.18,
        "riderOffsetZ": -0.05,
        "riderScale": 0.70,
        "targetHeight": 2.75,
    },
    "wolf_rider": {
        "mountModel": "wolf",
        "riderModel": "barbarian",
        "riderOffsetY": 0.86,
        "riderOffsetZ": -0.04,
        "riderScale": 0.70,
        "targetHeight": 2.22,
    },
    "hell_knight": {
        "mountModel": "horse_dark",
        "riderModel": "skeleton_guard",
        "riderOffsetY": 1.16,
        "riderOffsetZ": -0.05,
        "riderScale": 0.72,
        "targetHeight": 2.72,
    },
    "hell_charger": {
        "mountModel": "demon_bull",
        "riderModel": "paladin",
        "riderOffsetY": 1.44,
        "riderOffsetZ": -0.05,
        "riderScale": 0.72,
        "targetHeight": 3.12,
    },
    "raptor_rider": {
        "mountModel": "velociraptor",
        "riderModel": "barbarian",
        "riderOffsetY": 0.98,
        "riderOffsetZ": -0.05,
        "riderScale": 0.65,
        "targetHeight": 2.26,
    },
    "triceratops_chariot": {
        "mountModel": "horned_triceratops",
        "riderModel": "paladin",
        "riderOffsetY": 1.48,
        "riderOffsetZ": -0.06,
        "riderScale": 0.72,
        "targetHeight": 3.05,
    },
}

# Enemy_2Legs*, Wasp, and Slime have FWD=(+1, 0, 0); rotate -PI/2 so local +Z is forward.
YAW_OFFSETS = {
    "skeleton_guard": -1.5708,
    "skeleton_minion": -1.5708,
    "giant_wasp": -1.5708,
    "plague_slime": -1.5708,
}


def main():
    manifest = {"version": 3, "models": {}, "compounds": COMPOUNDS}
    total_bytes = 0
    written_files = set()

    for out_id, src_rel, target_height, forge_fn, retarget_map, proc_builder, note in JOBS:
        if proc_builder is not None:
            proc_builder()
            kept_actions = []
        else:
            src_path = os.path.join(RAW_DIR, src_rel)
            if not os.path.exists(src_path):
                print(f"[MISSING] {src_path}", file=sys.stderr)
                continue
            clear_scene()
            bpy.ops.import_scene.gltf(filepath=src_path)
            remove_helper_meshes()
            pack_missing_textures(os.path.dirname(src_path))
            if retarget_map is not None:
                kept_actions = transfer_character_animations(retarget_map)
            else:
                kept_actions = prune_and_rename_actions()
            if forge_fn is not None:
                forge_fn()

        # Shrink oversized embedded textures (>1024px) for fast mobile download
        is_mech = bool(src_rel and src_rel.startswith("mech_pack/"))
        for img in bpy.data.images:
            if img.size[0] > 1024 or img.size[1] > 1024:
                img.scale(min(1024, img.size[0]), min(1024, img.size[1]))
                try:
                    img.pack()
                except Exception:
                    pass

        bounds = measure_mesh_bounds()
        out_name = f"{out_id}.glb"
        out_path = os.path.join(OUT_DIR, out_name)
        bpy.ops.export_scene.gltf(
            filepath=out_path,
            export_format="GLB",
            export_apply=False,
            export_yup=True,
            export_materials="EXPORT",
            export_animations=bool(kept_actions),
            export_nla_strips=bool(kept_actions),
            export_optimize_animation_size=True,
            export_force_sampling=False,
            export_image_format="JPEG" if is_mech else "AUTO",
        )
        size_b = os.path.getsize(out_path)
        total_bytes += size_b
        written_files.add(out_name)
        entry = {
            "file": out_name,
            "bytes": size_b,
            "tris": bounds["tris"],
            "rawHeight": bounds["height"],
            "rawWidth": bounds["width"],
            "rawDepth": bounds["depth"],
            "groundMinY": bounds["minZ"],
            "targetHeight": target_height,
            "actions": kept_actions,
            "source": src_rel or "procedural_blender_v3",
            "note": note,
        }
        if out_id in YAW_OFFSETS:
            entry["yawOffset"] = YAW_OFFSETS[out_id]
        manifest["models"][out_id] = entry
        print(f"[FORGED] {out_name} | {size_b/1024:.1f}KB | tris={bounds['tris']} | h={bounds['height']:.2f} | minZ={bounds['minZ']:.2f} | acts={kept_actions}")

    # Remove stale GLBs (old KayKit/mountain/pine/rock/etc.) no longer in manifest
    removed = []
    for fn in os.listdir(OUT_DIR):
        if fn.endswith(".glb") and fn not in written_files:
            os.remove(os.path.join(OUT_DIR, fn))
            removed.append(fn)
    if removed:
        print(f"[CLEANED] Removed stale GLBs: {removed}")

    manifest["totalBytes"] = total_bytes
    manifest_path = os.path.join(OUT_DIR, "manifest.json")
    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)
    print(f"=== FORGE v3.0 DONE: {len(manifest['models'])} models, total={total_bytes/1024/1024:.2f}MB ===")


if __name__ == "__main__":
    main()
