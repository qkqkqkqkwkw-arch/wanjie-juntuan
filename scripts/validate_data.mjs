import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(process.cwd());
const MODELS_DIR = path.join(ROOT, 'public', 'models');
const MANIFEST_PATH = path.join(MODELS_DIR, 'manifest.json');

const errors = [];
const warn = [];

if (!fs.existsSync(MANIFEST_PATH)) {
  errors.push('Missing public/models/manifest.json (run Blender forge_assets.py first)');
} else {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  const models = manifest.models || {};
  const compounds = manifest.compounds || {};
  let totalBytes = 0;

  for (const [id, info] of Object.entries(models)) {
    const fp = path.join(MODELS_DIR, info.file);
    if (!fs.existsSync(fp)) {
      errors.push(`Model file missing for "${id}": ${info.file}`);
      continue;
    }
    const buf = fs.readFileSync(fp);
    totalBytes += buf.length;
    if (buf.length < 100 || buf.toString('ascii', 0, 4) !== 'glTF') {
      errors.push(`Invalid GLB header for "${id}" (${info.file})`);
    }
    if (buf.length > 1.6 * 1024 * 1024) {
      warn.push(`Model "${id}" is large: ${(buf.length / 1024 / 1024).toFixed(2)}MB`);
    }
  }

  for (const [cid, c] of Object.entries(compounds)) {
    if (!models[c.mountModel]) errors.push(`Compound "${cid}" references missing mountModel "${c.mountModel}"`);
    if (!models[c.riderModel]) errors.push(`Compound "${cid}" references missing riderModel "${c.riderModel}"`);
  }

  const totalMB = totalBytes / 1024 / 1024;
  console.log(`[ASSETS] ${Object.keys(models).length} GLBs, ${Object.keys(compounds).length} compounds, total=${totalMB.toFixed(2)}MB`);
  if (totalMB > 22) {
    warn.push(`Total GLB bundle exceeds 22MB mobile target: ${totalMB.toFixed(2)}MB`);
  }

  // Validate units.ts modelId references (GLB manifest + compounds + sculpted GPU-instanced legion archetypes)
  const PROCEDURAL_LEGION_IDS = new Set([
    'pike_infantry',
    'crossbow_corps',
    'hammer_guard',
    'battle_cleric',
    'pegasus_lancer',
    'javelin_hunter',
    'flame_shaman',
    'shadow_assassin',
    'blood_reaper',
    'plague_alchemist',
    'seraph_valkyrie',
    'reaper_sovereign',
  ]);
  const unitsSrc = fs.readFileSync(path.join(ROOT, 'src/data/units.ts'), 'utf8');
  const modelIds = [...unitsSrc.matchAll(/modelId:\s*'([^']+)'/g)].map((m) => m[1]);
  for (const mid of modelIds) {
    if (!models[mid] && !compounds[mid] && !PROCEDURAL_LEGION_IDS.has(mid)) {
      errors.push(`src/data/units.ts references unknown modelId "${mid}"`);
    }
  }

  // Validate traits count and references
  const traitsSrc = fs.readFileSync(path.join(ROOT, 'src/data/traits.ts'), 'utf8');
  const traitDefs = [...traitsSrc.matchAll(/id:\s*'([^']+)'/g)].map((m) => m[1]);
  if (traitDefs.length !== 20) {
    errors.push(`Expected 20 traits in src/data/traits.ts, found ${traitDefs.length}`);
  }
  const traitSet = new Set(traitDefs);
  const usedTraits = [...unitsSrc.matchAll(/traits:\s*\[([^\]]*)\]/g)].flatMap((m) =>
    [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]),
  );
  for (const t of usedTraits) {
    if (!traitSet.has(t)) errors.push(`Unknown trait "${t}" referenced in src/data/units.ts`);
  }

  // Validate unit count (48 playable + 1 aux)
  const unitDefs = [...unitsSrc.matchAll(/\n  \{\n    id:\s*'([^']+)'/g)].map((m) => m[1]);
  if (unitDefs.length !== 48) {
    warn.push(`Expected 48 playable unit definitions, matched ${unitDefs.length}`);
  }

  // Validate fusion recipes
  const fusionsSrc = fs.readFileSync(path.join(ROOT, 'src/data/fusions.ts'), 'utf8');
  const unitSet = new Set(unitDefs);
  const recipeIds = [...fusionsSrc.matchAll(/resultUnitId:\s*'([^']+)'/g)].map((m) => m[1]);
  const ingAs = [...fusionsSrc.matchAll(/ingredientA:\s*'([^']+)'/g)].map((m) => m[1]);
  const ingBs = [...fusionsSrc.matchAll(/ingredientB:\s*'([^']+)'/g)].map((m) => m[1]);
  for (const uid of [...recipeIds, ...ingAs, ...ingBs]) {
    if (!unitSet.has(uid)) errors.push(`src/data/fusions.ts references unknown unit "${uid}"`);
  }

  console.log(`[DATA] ${unitDefs.length} playable units, ${traitDefs.length} traits, ${recipeIds.length} mythic recipes`);
}

for (const w of warn) console.warn(`[WARN] ${w}`);
if (errors.length > 0) {
  for (const e of errors) console.error(`[ERROR] ${e}`);
  process.exit(1);
}
console.log('[OK] All asset & data integrity gates passed.');
