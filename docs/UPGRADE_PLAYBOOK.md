# 后续升级、换模与持续维护手册

本项目专为“**未来换更强 AI 模型 / 更精致 3D 资产时零重写升级**”设计。

## 1. 无痛替换任意兵种的 3D 模型（0 行游戏代码改动）

只要保持 `public/models/manifest.json` 约定不变（动画剪辑名 `idle` / `move` / `attack` / `death`，且 `export_yup=True`）：

1. 将新模型放入 `.cache/raw_cc0/` 或直接覆盖 `public/models/<modelId>.glb`（例如 `public/models/abyss_dragon.glb`）；
2. 若需使用 Blender 批处理裁剪动画与材质改色，修改 `scripts/forge_assets.py` 中对应 `JOBS` 条目后运行：
   ```bash
   blender --background --python scripts/forge_assets.py
   ```
3. 运行校验门禁确认体积与 GLB 魔数正常：
   ```bash
   npm run check
   ```
4. 推送至 `main` 分支，GitHub Actions 自动构建并上线 GitHub Pages。

## 2. 新增一个全新兵种 / 词条 / 神话合成配方

- **新增兵种**：在 `src/data/units.ts` 的 `UNIT_LIST` 中追加 1 条记录，并在 `src/data/races.ts` 加入对应种族 `starterUnits` 或 `reserveUnits`。
- **新增词条**：
  1. 在 `src/core/types.ts` 的 `TraitId` 联合类型追加 ID；
  2. 在 `src/data/traits.ts` 添加中文说明、颜色与公式文本；
  3. 在 `src/core/traits.ts` 与 `src/core/battleEngine.ts` 实现真实效果；
  4. 在 `src/core/__tests__/battleEngine.test.ts` 添加断言单测。
- **新增神话合成**：在 `src/data/fusions.ts` 追加 1 条 `FusionRecipe`，并在 `src/data/units.ts` 配好对应神话兵种即可。

## 3. 二期接入云存档 / 全球无尽排行榜（Google Cloud Starter Tier）

1. 在 `src/services/` 下新增 `firestoreSaveAdapter.ts` 实现 `SaveAdapter` 接口；
2. 仅替换 `src/services/saveAdapter.ts` 的导出实例，所有战斗逻辑与界面组件无需改动；
3. 将 `endlessBestWave` 与 `endlessBestKills` 写入 Firestore 排行榜集合即可。

## 4. 常见避坑红线

- **严禁直接 `.clone(true)` 克隆带骨骼 GLB**：必须继续使用 `SkeletonUtils.clone`；
- **严禁负缩放翻转敌方模型**：统一通过 `rotation.y` 旋转 `±Math.PI / 2`；
- **严禁写死 `/models/...` 绝对路径**：一律使用 `${import.meta.env.BASE_URL}models/...` 以兼容 GitHub Pages 子路径。
