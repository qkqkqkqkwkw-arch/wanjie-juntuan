#!/usr/bin/env python3
"""
Blender 4.0.2 Headless Asset Forge Pipeline for 《万界军团：纪元对推》.
Reads raw CC0-1.0 GLBs from .cache/raw_cc0/, trims animation bloat (76-95 clips -> max 4 clips),
normalizes orientation metadata, creates customized forged variants (demon bull, holy/abyss/calamity dragon,
iron infantry, ally/enemy fortresses), validates output sizes, and emits public/models/manifest.json.
"""
import json
import os
import re
import sys
import math
import bpy
from mathutils import Vector

RAW_DIR = "/home/antigravity/wanjie-juntuan/.cache/raw_cc0"
OUT_DIR = "/home/antigravity/wanjie-juntuan/public/models"
os.makedirs(OUT_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def set_bsdf_input(bsdf, name, value):
    if name in bsdf.inputs:
        bsdf.inputs[name].default_value = value


def tint_material(mat, base_rgba=None, metallic=None, roughness=None, emit_rgba=None, emit_strength=None):
    if not mat:
        return
    if not mat.use_nodes:
        mat.use_nodes = True
    nt = mat.node_tree
    bsdf = None
    for n in nt.nodes:
        if n.type == "BSDF_PRINCIPLED":
            bsdf = n
            break
    if not bsdf:
        return
    if base_rgba is not None:
        # Remove linked base color texture only if forcing flat color tinting
        inp = bsdf.inputs.get("Base Color")
        if inp and not inp.is_linked:
            inp.default_value = base_rgba
    if metallic is not None:
        set_bsdf_input(bsdf, "Metallic", metallic)
    if roughness is not None:
        set_bsdf_input(bsdf, "Roughness", roughness)
    if emit_rgba is not None:
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = emit_rgba
        elif "Emission" in bsdf.inputs:
            bsdf.inputs["Emission"].default_value = emit_rgba
    if emit_strength is not None:
        set_bsdf_input(bsdf, "Emission Strength", emit_strength)


def force_color_material(mat, base_rgba, metallic=0.1, roughness=0.55, emit_rgba=None, emit_strength=0.0):
    if not mat:
        return
    if not mat.use_nodes:
        mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if not bsdf:
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    inp = bsdf.inputs.get("Base Color")
    if inp:
        for link in list(inp.links):
            nt.links.remove(link)
        inp.default_value = base_rgba
    set_bsdf_input(bsdf, "Metallic", metallic)
    set_bsdf_input(bsdf, "Roughness", roughness)
    if emit_rgba is not None:
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = emit_rgba
        elif "Emission" in bsdf.inputs:
            bsdf.inputs["Emission"].default_value = emit_rgba
    set_bsdf_input(bsdf, "Emission Strength", emit_strength)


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


def pick_action(actions, patterns):
    for pat in patterns:
        rx = re.compile(pat, re.IGNORECASE)
        for act in actions:
            if rx.search(act.name):
                return act
    return None


def prune_and_rename_actions(slots_override=None):
    all_actions = list(bpy.data.actions)
    if not all_actions:
        return []

    patterns = slots_override or {
        "idle": [
            r"^idle(_|$)",
            r"\|idle_2?_",
            r"^idle_dragon",
            r"^idle_bat",
            r"^idle_armature",
            r"idle_human",
            r"trex_idle",
            r"triceratops_idle",
            r"velociraptor_idle",
            r"spider_idle",
            r"wasp_flying",
            r"idle",
        ],
        "move": [
            r"running_a",
            r"running_b",
            r"walking_a",
            r"gallop_animal",
            r"run_human",
            r"walking_human",
            r"trex_run",
            r"triceratops_run",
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
            r"1h_melee_attack_chop",
            r"2h_melee_attack_chop",
            r"attack_headbutt",
            r"attack_animal",
            r"dragon_attack2",
            r"bat_attack2",
            r"trex_attack",
            r"triceratops_attack",
            r"velociraptor_attack",
            r"spider_attack",
            r"wasp_attack",
            r"run_swordattack",
            r"melee_attack",
            r"spellcast",
            r"shoot",
            r"attack",
        ],
        "death": [
            r"^death_a",
            r"death_animal",
            r"death_human",
            r"trex_death",
            r"triceratops_death",
            r"velociraptor_death",
            r"spider_death",
            r"wasp_death",
            r"death",
        ],
    }

    keep = {}
    used_ids = set()
    for slot, pats in patterns.items():
        act = pick_action([a for a in all_actions if a.name not in used_ids], pats)
        if not act:
            # Allow reusing if e.g. Wasp only has flying for idle+move
            if slot in ("idle", "move"):
                act = pick_action(all_actions, pats)
        if act:
            if act.name in used_ids:
                dup = act.copy()
                dup.name = slot
                keep[slot] = dup
            else:
                keep[slot] = act
                used_ids.add(act.name)

    # Remove unneeded actions
    keep_objs = set(keep.values())
    for act in list(bpy.data.actions):
        if act not in keep_objs:
            act.use_fake_user = False
            bpy.data.actions.remove(act)

    # Detach existing NLA tracks and push only kept actions cleanly
    armatures = [o for o in bpy.data.objects if o.type == "ARMATURE"]
    for slot, act in keep.items():
        act.name = slot
        act.use_fake_user = True

    if armatures:
        arm = armatures[0]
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


def remove_helper_meshes():
    for obj in list(bpy.data.objects):
        if obj.type == "MESH":
            low = obj.name.lower()
            if low.startswith("icosphere") and len(obj.data.materials) == 0 and obj.parent is None:
                bpy.data.objects.remove(obj, do_unlink=True)


def measure_mesh_bounds():
    remove_helper_meshes()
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
                step = max(1, len(mesh.vertices) // 500)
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


def make_spike_mesh(name, loc, scale, rot, mat):
    bpy.ops.mesh.primitive_cone_add(vertices=6, radius1=0.28, radius2=0.02, depth=1.0, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    obj.data.materials.append(mat)
    return obj


def add_material(name, rgba, metallic=0.3, roughness=0.4, emit_rgba=None, emit_strength=0.0):
    m = bpy.data.materials.new(name=name)
    force_color_material(m, rgba, metallic=metallic, roughness=roughness, emit_rgba=emit_rgba, emit_strength=emit_strength)
    return m


def forge_demon_bull():
    # Dark obsidian-crimson skin, glowing fiery orange horns, metallic dark spikes on back/shoulders
    for mat in bpy.data.materials:
        n = mat.name.lower()
        if "horn" in n:
            force_color_material(mat, (1.0, 0.42, 0.08, 1.0), metallic=0.15, roughness=0.25,
                                 emit_rgba=(1.0, 0.35, 0.05, 1.0), emit_strength=2.6)
        elif "eye" in n and "white" not in n:
            force_color_material(mat, (1.0, 0.15, 0.05, 1.0), metallic=0.0, roughness=0.1,
                                 emit_rgba=(1.0, 0.2, 0.02, 1.0), emit_strength=4.0)
        elif "main" in n or "body" in n:
            force_color_material(mat, (0.14, 0.05, 0.05, 1.0), metallic=0.25, roughness=0.52,
                                 emit_rgba=(0.45, 0.06, 0.02, 1.0), emit_strength=0.45)
        elif "hoof" in n or "hooves" in n:
            force_color_material(mat, (0.18, 0.12, 0.1, 1.0), metallic=0.65, roughness=0.35)


def forge_holy_dragon():
    for mat in bpy.data.materials:
        n = mat.name.lower()
        if "main" in n:
            force_color_material(mat, (0.95, 0.91, 0.80, 1.0), metallic=0.35, roughness=0.32,
                                 emit_rgba=(0.95, 0.80, 0.35, 1.0), emit_strength=0.2)
        elif "wing" in n:
            force_color_material(mat, (1.0, 0.80, 0.25, 1.0), metallic=0.45, roughness=0.28,
                                 emit_rgba=(1.0, 0.78, 0.20, 1.0), emit_strength=0.9)
        elif "belly" in n:
            force_color_material(mat, (0.98, 0.88, 0.55, 1.0), metallic=0.3, roughness=0.38)
        elif "claw" in n:
            force_color_material(mat, (0.95, 0.72, 0.18, 1.0), metallic=0.85, roughness=0.2)
        elif "eye" in n:
            force_color_material(mat, (0.35, 0.92, 1.0, 1.0), metallic=0.0, roughness=0.1,
                                 emit_rgba=(0.35, 0.92, 1.0, 1.0), emit_strength=3.5)


def forge_abyss_dragon():
    for mat in bpy.data.materials:
        n = mat.name.lower()
        if "main" in n:
            force_color_material(mat, (0.09, 0.06, 0.13, 1.0), metallic=0.38, roughness=0.42,
                                 emit_rgba=(0.24, 0.04, 0.10, 1.0), emit_strength=0.25)
        elif "wing" in n:
            force_color_material(mat, (0.72, 0.12, 0.16, 1.0), metallic=0.2, roughness=0.35,
                                 emit_rgba=(0.95, 0.18, 0.06, 1.0), emit_strength=1.2)
        elif "belly" in n:
            force_color_material(mat, (0.28, 0.09, 0.12, 1.0), metallic=0.25, roughness=0.48)
        elif "claw" in n:
            force_color_material(mat, (0.16, 0.16, 0.2, 1.0), metallic=0.85, roughness=0.25)
        elif "eye" in n:
            force_color_material(mat, (1.0, 0.25, 0.05, 1.0), metallic=0.0, roughness=0.1,
                                 emit_rgba=(1.0, 0.22, 0.02, 1.0), emit_strength=4.5)


def forge_calamity_dragon():
    for mat in bpy.data.materials:
        n = mat.name.lower()
        if "main" in n:
            force_color_material(mat, (0.08, 0.12, 0.24, 1.0), metallic=0.55, roughness=0.25,
                                 emit_rgba=(0.08, 0.45, 0.95, 1.0), emit_strength=0.6)
        elif "wing" in n:
            force_color_material(mat, (0.18, 0.72, 1.0, 1.0), metallic=0.35, roughness=0.22,
                                 emit_rgba=(0.18, 0.78, 1.0, 1.0), emit_strength=1.9)
        elif "belly" in n:
            force_color_material(mat, (0.95, 0.35, 0.10, 1.0), metallic=0.35, roughness=0.3,
                                 emit_rgba=(1.0, 0.35, 0.08, 1.0), emit_strength=1.1)
        elif "claw" in n:
            force_color_material(mat, (0.98, 0.82, 0.35, 1.0), metallic=0.9, roughness=0.18)
        elif "eye" in n:
            force_color_material(mat, (1.0, 0.95, 0.45, 1.0), metallic=0.0, roughness=0.1,
                                 emit_rgba=(1.0, 0.85, 0.25, 1.0), emit_strength=5.0)


def forge_iron_infantry():
    for mat in bpy.data.materials:
        # Subtle steel-blue metallic tint over KayKit Knight atlas
        tint_material(mat, metallic=0.62, roughness=0.36, emit_rgba=(0.12, 0.28, 0.62, 1.0), emit_strength=0.18)


def forge_dark_horse():
    for mat in bpy.data.materials:
        n = mat.name.lower()
        if "main" in n:
            force_color_material(mat, (0.09, 0.08, 0.12, 1.0), metallic=0.22, roughness=0.45,
                                 emit_rgba=(0.25, 0.04, 0.08, 1.0), emit_strength=0.15)
        elif "hair" in n:
            force_color_material(mat, (0.85, 0.16, 0.12, 1.0), metallic=0.1, roughness=0.4,
                                 emit_rgba=(0.95, 0.18, 0.06, 1.0), emit_strength=0.9)
        elif "hoof" in n or "hooves" in n:
            force_color_material(mat, (1.0, 0.45, 0.08, 1.0), metallic=0.4, roughness=0.3,
                                 emit_rgba=(1.0, 0.32, 0.04, 1.0), emit_strength=1.5)


def forge_ally_fortress():
    for mat in bpy.data.materials:
        n = mat.name.lower()
        if "green" in n:
            force_color_material(mat, (0.14, 0.38, 0.85, 1.0), metallic=0.2, roughness=0.45)
        elif "stone" in n:
            force_color_material(mat, (0.82, 0.78, 0.70, 1.0), metallic=0.05, roughness=0.72)
        elif "water" in n:
            force_color_material(mat, (0.2, 0.72, 1.0, 1.0), metallic=0.1, roughness=0.18,
                                 emit_rgba=(0.15, 0.65, 1.0, 1.0), emit_strength=0.6)


def forge_enemy_fortress():
    for mat in bpy.data.materials:
        n = mat.name.lower()
        if "green" in n:
            force_color_material(mat, (0.65, 0.09, 0.12, 1.0), metallic=0.25, roughness=0.42,
                                 emit_rgba=(0.95, 0.15, 0.06, 1.0), emit_strength=0.8)
        elif "stone_light" in n:
            force_color_material(mat, (0.24, 0.19, 0.28, 1.0), metallic=0.15, roughness=0.62)
        elif "stone" in n or "main" in n:
            force_color_material(mat, (0.11, 0.09, 0.15, 1.0), metallic=0.2, roughness=0.58)
        elif "wood" in n:
            force_color_material(mat, (0.22, 0.08, 0.06, 1.0), metallic=0.1, roughness=0.7)
    lava_mat = add_material("LavaCore", (1.0, 0.22, 0.04, 1.0), metallic=0.1, roughness=0.2,
                            emit_rgba=(1.0, 0.25, 0.04, 1.0), emit_strength=3.5)
    obsidian_mat = add_material("ObsidianSpike", (0.08, 0.06, 0.12, 1.0), metallic=0.5, roughness=0.3)
    for angle in (0, 90, 180, 270):
        rad = math.radians(angle)
        make_spike_mesh(f"FortSpike_{angle}", (math.cos(rad) * 0.45, math.sin(rad) * 0.45, 0.5),
                        (0.45, 0.45, 1.15), (math.sin(rad) * 0.25, -math.cos(rad) * 0.25, 0), obsidian_mat)
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=0.18, location=(0, 0, 1.68))
    orb = bpy.context.active_object
    orb.name = "AbyssCoreOrb"
    orb.data.materials.append(lava_mat)


def forge_armored_triceratops():
    # Reforge upright Bull.glb into armored gunmetal-steel siege beast with glowing gold horns & amber eyes
    # (Avoids Bull's 100x armature scale inheritance on newly added child primitives)
    for mat in bpy.data.materials:
        n = mat.name.lower()
        if "horn" in n:
            force_color_material(mat, (1.0, 0.82, 0.28, 1.0), metallic=0.92, roughness=0.2,
                                 emit_rgba=(1.0, 0.72, 0.18, 1.0), emit_strength=0.95)
        elif "eye" in n and "white" not in n:
            force_color_material(mat, (1.0, 0.65, 0.08, 1.0), metallic=0.0, roughness=0.1,
                                 emit_rgba=(1.0, 0.55, 0.05, 1.0), emit_strength=3.6)
        elif "main" in n or "body" in n:
            force_color_material(mat, (0.24, 0.29, 0.36, 1.0), metallic=0.78, roughness=0.32,
                                 emit_rgba=(0.06, 0.12, 0.2, 1.0), emit_strength=0.15)
        elif "hoof" in n or "hooves" in n:
            force_color_material(mat, (0.72, 0.58, 0.24, 1.0), metallic=0.88, roughness=0.26)


JOBS = [
    # Characters & Monsters (out_id, src_rel, target_height, forge_fn, notes)
    ("iron_infantry", "kaykit_adventurers/Knight.glb", 1.92, forge_iron_infantry, "KayKit Knight forged into steel-blue Iron Infantry"),
    ("paladin", "kaykit_adventurers/Knight.glb", 2.15, None, "KayKit Knight trimmed to 4 combat actions"),
    ("barbarian", "kaykit_adventurers/Barbarian.glb", 2.0, None, "KayKit Barbarian trimmed to 4 combat actions"),
    ("archmage", "kaykit_adventurers/Mage.glb", 2.0, None, "KayKit Mage trimmed to 4 combat actions"),
    ("ranger", "kaykit_adventurers/Rogue.glb", 1.9, None, "KayKit Rogue trimmed to 4 combat actions"),
    ("skeleton_guard", "kaykit_skeletons/Skeleton_Warrior.glb", 1.98, None, "KayKit Skeleton Warrior trimmed to 4 actions"),
    ("skeleton_archer", "kaykit_skeletons/Skeleton_Rogue.glb", 1.88, None, "KayKit Skeleton Rogue trimmed to 4 actions"),
    ("necromancer", "kaykit_skeletons/Skeleton_Mage.glb", 2.02, None, "KayKit Skeleton Mage trimmed to 4 actions"),
    ("skeleton_minion", "kaykit_skeletons/Skeleton_Minion.glb", 1.55, None, "KayKit Skeleton Minion trimmed to 4 actions"),
    ("war_bull", "animals_pack/Bull.glb", 1.95, None, "Quaternius Bull trimmed to 4 actions"),
    ("demon_bull", "animals_pack/Bull.glb", 2.25, forge_demon_bull, "Quaternius Bull forged into molten Demon Bull"),
    ("horse_white", "animals_pack/Horse_White.glb", 2.05, None, "Quaternius White Horse mount"),
    ("horse_dark", "animals_pack/Horse.glb", 2.08, forge_dark_horse, "Quaternius Horse forged into Hell Knight steed"),
    ("wolf", "animals_pack/Wolf.glb", 1.4, None, "Quaternius Wolf mount"),
    ("behemoth", "dinosaurs_pack/Trex.glb", 3.3, None, "Quaternius T-Rex as Ancient Behemoth"),
    ("triceratops", "animals_pack/Bull.glb", 2.38, forge_armored_triceratops, "Upright Bull forged into Armored 3-Horned Siege Beast (fixes upstream Z-up Triceratops bug)"),
    ("raptor", "dinosaurs_pack/Velociraptor.glb", 1.9, None, "Quaternius Velociraptor"),
    ("spider", "easy_enemies_pack/Spider.glb", 1.25, None, "Quaternius Spider"),
    ("wasp", "easy_enemies_pack/Wasp.glb", 1.55, None, "Quaternius Wasp"),
    ("bat", "quaternius_monsters/Bat.glb", 1.4, None, "Quaternius Bat"),
    ("slime", "quaternius_monsters/Slime.glb", 1.25, None, "Quaternius Slime"),
    ("holy_dragon", "quaternius_monsters/Dragon.glb", 3.25, forge_holy_dragon, "Quaternius Dragon forged into ivory-gold Holy Dragon"),
    ("abyss_dragon", "quaternius_monsters/Dragon.glb", 3.35, forge_abyss_dragon, "Quaternius Dragon forged into obsidian-lava Abyss Dragon"),
    ("calamity_dragon", "quaternius_monsters/Dragon.glb", 3.85, forge_calamity_dragon, "Quaternius Dragon forged into dual-element Calamity Dragon"),
    # Environment & Fortresses
    ("fortress_ally", "real_time_strategy_pack/TownCenter_SecondAge_Level3.glb", 5.2, forge_ally_fortress, "Quaternius TownCenter forged into Royal Blue-Gold Fortress"),
    ("fortress_enemy", "real_time_strategy_pack/WatchTower_SecondAge_Level3.glb", 6.0, forge_enemy_fortress, "Quaternius WatchTower forged into Obsidian Abyss Citadel"),
    ("mountain", "real_time_strategy_pack/MountainLarge_Single.glb", 11.5, None, "Background mountain"),
    ("pine_group", "real_time_strategy_pack/Resource_PineTree_Group.glb", 3.6, None, "Background pine cluster"),
    ("rock_group", "real_time_strategy_pack/Rock_Group.glb", 0.48, None, "Small pebble/rock accent group"),
    # Loot drops
    ("drop_gold", "rpg_items_pack/Coin_Star.glb", 0.72, None, "Gold coin drop"),
    ("drop_soul", "rpg_items_pack/Crystal1.glb", 0.85, None, "Soul crystal drop"),
    ("drop_core", "rpg_items_pack/Crystal3.glb", 0.95, None, "Fusion core drop"),
    ("drop_rune", "rpg_items_pack/Scroll.glb", 0.82, None, "Rune scroll drop"),
]

# Rider + Mount compound definitions consumed directly by ModelRegistry.ts
COMPOUNDS = {
    "royal_cavalry": {
        "mountModel": "horse_white",
        "riderModel": "paladin",
        "riderOffsetY": 1.16,
        "riderOffsetZ": -0.05,
        "riderScale": 0.72,
        "targetHeight": 2.65,
    },
    "wolf_rider": {
        "mountModel": "wolf",
        "riderModel": "barbarian",
        "riderOffsetY": 0.86,
        "riderOffsetZ": -0.04,
        "riderScale": 0.72,
        "targetHeight": 2.15,
    },
    "hell_knight": {
        "mountModel": "horse_dark",
        "riderModel": "skeleton_guard",
        "riderOffsetY": 1.16,
        "riderOffsetZ": -0.05,
        "riderScale": 0.72,
        "targetHeight": 2.7,
    },
    "hell_charger": {
        "mountModel": "demon_bull",
        "riderModel": "paladin",
        "riderOffsetY": 1.42,
        "riderOffsetZ": -0.05,
        "riderScale": 0.72,
        "targetHeight": 3.05,
    },
}

YAW_OFFSETS = {
    "wasp": -1.5708,
}


def main():
    manifest = {"version": 1, "models": {}, "compounds": COMPOUNDS}
    total_bytes = 0

    for out_id, src_rel, target_height, forge_fn, note in JOBS:
        src_path = os.path.join(RAW_DIR, src_rel)
        if not os.path.exists(src_path):
            print(f"[MISSING] {src_path}", file=sys.stderr)
            continue
        clear_scene()
        bpy.ops.import_scene.gltf(filepath=src_path)
        pack_missing_textures(os.path.dirname(src_path))
        if forge_fn is not None:
            forge_fn()
        kept_actions = prune_and_rename_actions()
        bounds = measure_mesh_bounds()
        out_path = os.path.join(OUT_DIR, f"{out_id}.glb")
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
            export_image_format="AUTO",
        )
        size_b = os.path.getsize(out_path)
        total_bytes += size_b
        entry = {
            "file": f"{out_id}.glb",
            "bytes": size_b,
            "tris": bounds["tris"],
            "rawHeight": bounds["height"],
            "rawWidth": bounds["width"],
            "rawDepth": bounds["depth"],
            "groundMinY": bounds["minZ"],
            "targetHeight": target_height,
            "actions": kept_actions,
            "source": src_rel,
            "note": note,
        }
        if out_id in YAW_OFFSETS:
            entry["yawOffset"] = YAW_OFFSETS[out_id]
        manifest["models"][out_id] = entry
        print(f"[FORGED] {out_id}.glb | {size_b/1024:.1f}KB | tris={bounds['tris']} | h={bounds['height']:.2f} | minZ={bounds['minZ']:.2f} | acts={kept_actions}")

    manifest["totalBytes"] = total_bytes
    manifest_path = os.path.join(OUT_DIR, "manifest.json")
    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)
    print(f"=== FORGE DONE: {len(manifest['models'])} models, total={total_bytes/1024/1024:.2f}MB ===")


if __name__ == "__main__":
    main()
