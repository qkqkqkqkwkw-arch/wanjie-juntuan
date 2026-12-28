#!/usr/bin/env bash
set -euo pipefail

RAW_DIR="/home/antigravity/wanjie-juntuan/.cache/raw_cc0"
mkdir -p "$RAW_DIR/kaykit_adventurers" "$RAW_DIR/kaykit_skeletons" "$RAW_DIR/quaternius_monsters" \
         "$RAW_DIR/animals_pack" "$RAW_DIR/dinosaurs_pack" "$RAW_DIR/easy_enemies_pack" \
         "$RAW_DIR/single_knight_pack" "$RAW_DIR/medieval_weapons_pack" \
         "$RAW_DIR/real_time_strategy_pack" "$RAW_DIR/rpg_items_pack" \
         "$RAW_DIR/modular_women" "$RAW_DIR/modular_men" "$RAW_DIR/mech_pack" \
         "$RAW_DIR/cyberpunk_pack" "$RAW_DIR/modular_sci_fi_guns_pack"

BASE_CAIRNFALL="https://raw.githubusercontent.com/euuuuuuan/cairnfall-public/main/assets/vendor"
BASE_QUAT="https://raw.githubusercontent.com/trebeljahr/quaternius-showcase/main/public/glb"

FAILED=0
OK=0

fetch_file() {
  local url="$1"
  local out="$2"
  if [[ -s "$out" ]]; then
    echo "[SKIP] $out (exists)"
    OK=$((OK + 1))
    return 0
  fi
  if curl -fsSL --retry 2 --connect-timeout 15 --max-time 60 -o "$out" "$url"; then
    local sz
    sz=$(wc -c < "$out")
    echo "[OK]   $out (${sz}B)"
    OK=$((OK + 1))
  else
    echo "[FAIL] $url" >&2
    rm -f "$out"
    FAILED=$((FAILED + 1))
  fi
}

# KayKit Adventurers (CC0-1.0)
for f in Knight.glb Barbarian.glb Mage.glb Rogue.glb \
         knight_texture.png barbarian_texture.png mage_texture.png rogue_texture.png LICENSE.txt; do
  fetch_file "$BASE_CAIRNFALL/kaykit_adventurers/$f" "$RAW_DIR/kaykit_adventurers/$f"
done

# KayKit Skeletons (CC0-1.0)
for f in Skeleton_Warrior.glb Skeleton_Mage.glb Skeleton_Rogue.glb Skeleton_Minion.glb \
         skeleton_texture.png LICENSE.txt; do
  fetch_file "$BASE_CAIRNFALL/kaykit_skeletons/$f" "$RAW_DIR/kaykit_skeletons/$f"
done

# Quaternius Monsters (CC0-1.0)
for f in Dragon.glb Bat.glb Slime.glb LICENSE.txt; do
  fetch_file "$BASE_CAIRNFALL/quaternius_monsters/$f" "$RAW_DIR/quaternius_monsters/$f"
done

# Quaternius Animals Pack (CC0-1.0)
for f in Bull.glb Horse.glb Horse_White.glb Wolf.glb; do
  fetch_file "$BASE_QUAT/animals_pack/$f" "$RAW_DIR/animals_pack/$f"
done

# Quaternius Dinosaurs Pack (CC0-1.0)
for f in Trex.glb Triceratops.glb Velociraptor.glb; do
  fetch_file "$BASE_QUAT/dinosaurs_pack/$f" "$RAW_DIR/dinosaurs_pack/$f"
done

# Quaternius Easy Enemies Pack (CC0-1.0)
for f in Spider.glb Wasp.glb; do
  fetch_file "$BASE_QUAT/easy_enemies_pack/$f" "$RAW_DIR/easy_enemies_pack/$f"
done

# Quaternius Single Knight Pack (CC0-1.0)
for f in KnightCharacter.glb Helmet1.glb Helmet2.glb Helmet3.glb ShoulderPads.glb Sword.glb Katana.glb; do
  fetch_file "$BASE_QUAT/single_knight_pack/$f" "$RAW_DIR/single_knight_pack/$f"
done

# Quaternius Modular Women (CC0-1.0)
for f in SciFi.glb Adventurer.glb Witch.glb Soldier.glb; do
  fetch_file "$BASE_QUAT/modular_women/$f" "$RAW_DIR/modular_women/$f"
done

# Quaternius Modular Men (CC0-1.0)
for f in Spacesuit.glb Swat.glb King.glb Adventurer.glb; do
  fetch_file "$BASE_QUAT/modular_men/$f" "$RAW_DIR/modular_men/$f"
done

# Quaternius Animated Mech Pack (CC0-1.0)
for f in George.glb Leela.glb Mike.glb Stan.glb; do
  fetch_file "$BASE_QUAT/mech_pack/$f" "$RAW_DIR/mech_pack/$f"
done

# Quaternius Cyberpunk Pack (CC0-1.0)
for f in Character.glb Enemy_2Legs.glb Enemy_2Legs_Gun.glb Enemy_Flying_Gun.glb Enemy_Large_Gun.glb; do
  fetch_file "$BASE_QUAT/cyberpunk_pack/$f" "$RAW_DIR/cyberpunk_pack/$f"
done

# Quaternius Medieval Weapons Pack (CC0-1.0)
for f in Sword_Golden.glb Shield_Celtic_Golden.glb Spear.glb Axe_Double.glb Bow_Golden.glb Bow_Evil.glb Claymore.glb Scythe.glb; do
  fetch_file "$BASE_QUAT/medieval_weapons_pack/$f" "$RAW_DIR/medieval_weapons_pack/$f"
done

# Quaternius Modular Sci-Fi Guns Pack (CC0-1.0)
fetch_file "$BASE_QUAT/modular_sci_fi_guns_pack/Crossbow_1.glb" "$RAW_DIR/modular_sci_fi_guns_pack/Crossbow_1.glb"

# Quaternius RTS Pack (CC0-1.0)
for f in TownCenter_SecondAge_Level3.glb WatchTower_SecondAge_Level3.glb WallTowers_DoorClosed_SecondAge.glb \
         MountainLarge_Single.glb Resource_PineTree_Group.glb Rock_Group.glb; do
  fetch_file "$BASE_QUAT/real_time_strategy_pack/$f" "$RAW_DIR/real_time_strategy_pack/$f"
done

# Quaternius RPG Items Pack (CC0-1.0)
for f in Coin_Star.glb Crystal1.glb Crystal3.glb Scroll.glb Chest_Closed.glb; do
  fetch_file "$BASE_QUAT/rpg_items_pack/$f" "$RAW_DIR/rpg_items_pack/$f"
done

echo "=== SUMMARY: OK=$OK FAILED=$FAILED ==="
if [[ "$FAILED" -gt 3 ]]; then
  exit 1
fi
