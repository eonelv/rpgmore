/**
 * 配置表检查（计划 §3.2）。提交前必须通过：cd tools && npm run check
 *
 * 后续每张配置表（src/data/ 下的 Units、Items、Drops、Quests……）的检查项都加在这里：
 * ID 唯一、引用存在（掉落表引用的素材 ID、任务引用的 NPC 和刷怪点）、数值在合理范围、
 * 设计文档里写明的规则（例如"每件橙装 ≥ 3 个区域素材"）。
 *
 * 加检查项：调用 register(name, fn)，fn 返回错误信息列表，空列表表示通过。
 * 任何检查有错误、或检查函数自身抛异常，进程退出码为 1。
 */
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { RANDOM_KIND, UNIT_DEFS } from "../src/data/Units.ts";
import { CHEST_MAT_COUNT, CHEST_TABLE, DROP_TABLES, MAX_ITEM_ENTRIES, MAX_MAT_ENTRIES } from "../src/data/Drops.ts";
import { MATERIALS } from "../src/data/Materials.ts";
import { ENHANCE_MAX, ITEM_TEMPLATES, MAIN_OPTIONS, QUALITIES, QUALITY_ORDER, SLOTS, SLOT_IDS, STARTER_TEMPLATES } from "../src/data/Items.ts";
import { AFFIX_STATS, PLAY_AFFIXES, STAT_AFFIXES, playAffixPool, statAffixPool } from "../src/data/Affixes.ts";
import { NPCS, NPC_ROLES, TOWNS, TOWN_NPC_MAX, TOWN_NPC_MIN } from "../src/data/Npcs.ts";
import { DIALOGS, MAX_CHOICES, MAX_LINES_PER_DIALOG, SPEAKER_NARRATOR, SPEAKER_PLAYER, isValidSpeaker } from "../src/data/Dialogs.ts";
import { ABILITY_BITS } from "../src/data/Abilities.ts";
import {
  CELL_ACTIONS, CELL_ACTION_NEEDS, CellAction, EDIT_EXPIRE_SECONDS, LOCK_STAMP_CELL, LOCK_STAMP_GATED, LOCK_STAMP_KINDS, LOCK_STAMP_LAYERS, LOCK_STAMP_MIN_CELLS, LOCK_STAMP_OPENS,
  LockStampShape, PERMANENT_FROM, RESOURCE_AREAS,
} from "../src/data/World.ts";
import { CELL, isWalkableFor } from "../src/world/WorldConfig.ts";
import { FOG_ZONES, MECHANISMS, MECH_LOCK_GEOMS, MECH_SPOT_MAX_DIST } from "../src/data/Mechanisms.ts";
import { THUNDER_PASS_LAYOUT, thunderPassCells } from "../src/data/Terrain.ts";
import { Mechanisms } from "../src/game/world/Mechanisms.ts";
import { FogZones } from "../src/game/world/FogZones.ts";
import { bossDef } from "../src/data/Bosses.ts";
import { LockSpotInfo, LockSpotProps, lockSpotFromProps } from "../src/world/LockStamps.ts";
import { lockGateCells, lockGateRect } from "../src/data/World.ts";
import { LOCK_LAYOUT as LOCK_LAYOUT_311 } from "./scene/layout311.ts";
import { LOCK_LAYOUT as LOCK_LAYOUT_5 } from "./scene/layout5.ts";
import { AREA_STORY_STEPS_MAX, AREA_STORY_STEPS_MIN, QUESTS } from "../src/data/Quests.ts";

/** 一个检查项 */
export interface CheckItem {
  /** 检查名，输出时显示 */
  name: string;
  /** 返回错误列表，空表示通过 */
  run: () => string[] | Promise<string[]>;
}

const items: CheckItem[] = [];

/** 注册检查项 */
export function register(name: string, run: CheckItem["run"]): void {
  items.push({ name, run });
}

/** tools/ 目录 */
const TOOLS_DIR = dirname(fileURLToPath(import.meta.url));

// ───────────────────────── 检查项 ─────────────────────────

// 占位：tools/ 自身的目录结构完整。等 src/data/ 建好后换成真正的配置表检查。
register("tools 目录结构", () => {
  const required = ["package.json", "tsconfig.json", "balanceSim.ts", "configCheck.ts", "test/run.ts"];
  return required.filter((f) => !existsSync(join(TOOLS_DIR, f))).map((f) => `缺少 tools/${f}`);
});

// 怪物种类表（data/Units.ts，计划修订 #34）：野外随机种类存在；倍数、速度、距离、体型为正数；放弃追击距离不小于仇恨距离
register("怪物种类表 UNIT_DEFS", () => {
  const errs: string[] = [];
  if (!UNIT_DEFS[RANDOM_KIND]) errs.push(`RANDOM_KIND "${RANDOM_KIND}" 不在表中`);
  const positive = ["hpMul", "atkMul", "xpMul", "speed", "aggro", "leash", "size", "throwRange", "throwCd"] as const;
  for (const [id, d] of Object.entries(UNIT_DEFS)) {
    if (!d.name) errs.push(`${id}：缺少 name`);
    for (const k of positive) {
      const v = (d as unknown as Record<string, number>)[k];
      if (!(typeof v === "number" && isFinite(v) && v > 0)) errs.push(`${id}.${k} 应为正数，现为 ${v}`);
    }
    if (d.leash < d.aggro) errs.push(`${id}：leash(${d.leash}) 小于 aggro(${d.aggro})`);
    for (const c of [d.color, d.chaseColor]) {
      if (!Array.isArray(c) || c.length !== 3 || c.some((x) => !(x >= 0 && x <= 1))) errs.push(`${id}：颜色应为 3 个 0~1 的数`);
    }
  }
  return errs;
});

// 掉落表（data/Drops.ts，任务 1.6）：每个怪物种类都有掉落表、引用的素材存在、概率在 0~1、
// 金币和数量范围 min ≤ max 且非负；素材表的 id 和键一致
register("掉落表 DROP_TABLES", () => {
  const errs: string[] = [];
  const range = (where: string, r: readonly number[], int: boolean) => {
    if (!Array.isArray(r) || r.length !== 2 || r.some((x) => !(typeof x === "number" && isFinite(x) && x >= 0)))
      errs.push(`${where} 应为两个非负数，现为 ${JSON.stringify(r)}`);
    else if (r[0] > r[1]) errs.push(`${where}：min(${r[0]}) > max(${r[1]})`);
    else if (int && r.some((x) => x !== Math.floor(x))) errs.push(`${where} 应为整数，现为 ${JSON.stringify(r)}`);
  };
  for (const [id, m] of Object.entries(MATERIALS)) {
    if (m.id !== id) errs.push(`素材 ${id}：id 字段是 "${m.id}"，应和键相同`);
    if (!m.name) errs.push(`素材 ${id}：缺少 name`);
  }
  for (const kind of Object.keys(UNIT_DEFS)) if (!DROP_TABLES[kind]) errs.push(`怪物 ${kind} 没有掉落表`);
  for (const [kind, t] of Object.entries(DROP_TABLES)) {
    if (!UNIT_DEFS[kind]) errs.push(`掉落表 ${kind}：不是已有的怪物种类`);
    range(`${kind}.gold`, t.gold, false);
    t.mats.forEach((m, i) => {
      if (!MATERIALS[m.id]) errs.push(`${kind}.mats[${i}]：素材 "${m.id}" 不在素材表里`);
      if (!(typeof m.chance === "number" && m.chance >= 0 && m.chance <= 1)) errs.push(`${kind}.mats[${i}].chance 应在 0~1，现为 ${m.chance}`);
      range(`${kind}.mats[${i}].count`, m.count, true);
    });
    if (t.mats.length > MAX_MAT_ENTRIES) errs.push(`${kind}：素材条目 ${t.mats.length} 个，超过 MAX_MAT_ENTRIES(${MAX_MAT_ENTRIES})`);
  }
  return errs;
});

// 物品表（data/Items.ts，任务 2.1）：品质系数和词条数随品质不减、主属性系数严格递增；模板 id 和键一致、部位存在、
// 图标按 icon_<部位>_<两位序号> 命名且不重复（计划修订 #116：沿用旧前缀的 trinket_* 图标也放行）；
// 每个部位至少 1 个模板（计划修订 #116：原"至少 2 个"放宽，护身符、戒指各 1 个）；主属性组合存在、基础值为正；开局模板存在
register("物品表 ITEMS", () => {
  const errs: string[] = [];
  let prev: (typeof QUALITIES)[keyof typeof QUALITIES] | undefined;
  for (const q of QUALITY_ORDER) {
    const d = QUALITIES[q];
    if (!d) { errs.push(`品质 ${q} 不在 QUALITIES 里`); continue; }
    if (d.id !== q) errs.push(`品质 ${q}：id 字段是 "${d.id}"`);
    if (!/^#[0-9A-F]{6}$/i.test(d.color)) errs.push(`品质 ${q}：颜色 ${d.color} 不是 #RRGGBB`);
    for (const k of ["statAffixes", "playAffixes"] as const)
      if (!(Number.isInteger(d[k]) && d[k] >= 0)) errs.push(`品质 ${q}.${k} 应为非负整数，现为 ${d[k]}`);
    if (!(d.mainMul > 0)) errs.push(`品质 ${q}.mainMul 应为正数`);
    if (prev) {
      if (!(d.mainMul > prev.mainMul)) errs.push(`品质 ${q}：主属性系数 ${d.mainMul} 不大于 ${prev.id} 的 ${prev.mainMul}`);
      if (d.statAffixes < prev.statAffixes) errs.push(`品质 ${q}：数值词条数少于 ${prev.id}`);
      if (d.playAffixes < prev.playAffixes) errs.push(`品质 ${q}：玩法词条数少于 ${prev.id}`);
    }
    prev = d;
  }
  if (Object.keys(QUALITIES).length !== QUALITY_ORDER.length) errs.push("QUALITY_ORDER 和 QUALITIES 的条目数不一致");
  for (const slot of SLOT_IDS) {
    const sd = SLOTS[slot];
    if (!sd || sd.id !== slot) { errs.push(`部位 ${slot} 不在 SLOTS 里或 id 不一致`); continue; }
    if (!(sd.dropWeight > 0)) errs.push(`部位 ${slot}.dropWeight 应为正数`);
    if (sd.mainOptions.length === 0) errs.push(`部位 ${slot} 没有主属性组合`);
    for (const o of sd.mainOptions) if (!MAIN_OPTIONS[o]) errs.push(`部位 ${slot}：主属性组合 ${o} 不存在`);
    const n = Object.values(ITEM_TEMPLATES).filter((t) => t.slot === slot).length;
    if (n < 1) errs.push(`部位 ${slot} 没有模板`);
  }
  for (const [id, parts] of Object.entries(MAIN_OPTIONS))
    for (const p of parts) if (!(isFinite(p.base) && p.base > 0)) errs.push(`主属性组合 ${id}.${p.stat} 的基础值应为正数`);
  const icons = new Set<string>();
  for (const [id, t] of Object.entries(ITEM_TEMPLATES)) {
    if (t.id !== id) errs.push(`模板 ${id}：id 字段是 "${t.id}"`);
    if (!t.name) errs.push(`模板 ${id}：缺少 name`);
    if (!SLOTS[t.slot]) errs.push(`模板 ${id}：部位 ${t.slot} 不存在`);
    // 计划修订 #116：饰品拆分后铜戒、护身符沿用旧图标 icon_trinket_01/02（模板 id 也沿用，存档里用它），放行
    const iconOk = t.icon.indexOf(`icon_${t.slot}_`) === 0 || (t.icon.indexOf("icon_trinket_") === 0 && (t.slot === "ring" || t.slot === "amulet"));
    if (!(iconOk && /^icon_[a-z]+_\d{2}$/.test(t.icon))) errs.push(`模板 ${id}：图标 ${t.icon} 不符合 icon_${t.slot}_<两位序号>`);
    if (icons.has(t.icon)) errs.push(`模板 ${id}：图标 ${t.icon} 重复`);
    icons.add(t.icon);
  }
  for (const id of STARTER_TEMPLATES) if (!ITEM_TEMPLATES[id]) errs.push(`开局模板 ${id} 不存在`);
  if (!(Number.isInteger(ENHANCE_MAX) && ENHANCE_MAX > 0)) errs.push(`ENHANCE_MAX 应为正整数`);
  return errs;
});

// 词条表（data/Affixes.ts，任务 2.1）：id 和键一致、属性键合法、0 < min ≤ max、权重为正、部位存在；
// 每个部位、每种主属性组合的词条池够最高品质抽（数值词条和玩法词条）
register("词条表 AFFIXES", () => {
  const errs: string[] = [];
  for (const [id, d] of Object.entries(STAT_AFFIXES)) {
    if (d.id !== id) errs.push(`词条 ${id}：id 字段是 "${d.id}"`);
    if (!d.name) errs.push(`词条 ${id}：缺少 name`);
    if (AFFIX_STATS.indexOf(d.stat) < 0) errs.push(`词条 ${id}：属性键 ${d.stat} 不在 AFFIX_STATS 里`);
    if (!(isFinite(d.min) && isFinite(d.max) && d.min > 0)) errs.push(`词条 ${id}：min/max 应为正数`);
    else if (d.min > d.max) errs.push(`词条 ${id}：min(${d.min}) > max(${d.max})`);
    if (!(Number.isInteger(d.decimals) && d.decimals >= 0)) errs.push(`词条 ${id}：decimals 应为非负整数`);
    if (!(d.weight > 0)) errs.push(`词条 ${id}：weight 应为正数`);
    if (d.slots.length === 0 || d.slots.some((s) => !SLOTS[s])) errs.push(`词条 ${id}：部位列表为空或有未知部位`);
  }
  for (const [id, d] of Object.entries(PLAY_AFFIXES)) {
    if (d.id !== id) errs.push(`玩法词条 ${id}：id 字段是 "${d.id}"`);
    if (STAT_AFFIXES[id]) errs.push(`玩法词条 ${id}：和数值词条 id 重复`);
    if (!d.name || !d.desc) errs.push(`玩法词条 ${id}：缺少 name 或 desc`);
    if (!(d.weight > 0)) errs.push(`玩法词条 ${id}：weight 应为正数`);
    if (d.slots.length === 0 || d.slots.some((s) => !SLOTS[s])) errs.push(`玩法词条 ${id}：部位列表为空或有未知部位`);
  }
  let maxStat = 0, maxPlay = 0;
  for (const q of Object.values(QUALITIES)) { maxStat = Math.max(maxStat, q.statAffixes); maxPlay = Math.max(maxPlay, q.playAffixes); }
  for (const slot of SLOT_IDS) {
    for (const o of SLOTS[slot].mainOptions) {
      const n = statAffixPool(slot, MAIN_OPTIONS[o].map((p) => p.stat)).length;
      if (n < maxStat) errs.push(`部位 ${slot}（主属性 ${o}）：数值词条池 ${n} 条，少于品质最多的 ${maxStat} 条`);
    }
    const np = playAffixPool(slot).length;
    if (np < maxPlay) errs.push(`部位 ${slot}：玩法词条池 ${np} 条，少于品质最多的 ${maxPlay} 条`);
  }
  return errs;
});

// NPC 表（data/Npcs.ts，任务 3.7）：id 和键一致、引用的聚落和对话都存在、每个聚落 4~6 个 NPC
register("NPC 表 NPCS", () => {
  const errs: string[] = [];
  const byTown = new Map<string, number>();
  for (const [id, d] of Object.entries(NPCS)) {
    if (d.id !== id) errs.push(`NPC ${id}：id 字段是 "${d.id}"`);
    if (!d.name) errs.push(`NPC ${id}：缺少 name`);
    if (!TOWNS[d.town]) errs.push(`NPC ${id}：聚落 "${d.town}" 不在 TOWNS 里`);
    if (!DIALOGS[d.dialog]) errs.push(`NPC ${id}：默认对话 "${d.dialog}" 不在对话表里`);
    if (NPC_ROLES.indexOf(d.role) < 0) errs.push(`NPC ${id}：功能 "${d.role}" 不合法`);
    if (!d.portrait) errs.push(`NPC ${id}：缺少头像`);
    if (!(d.size > 0)) errs.push(`NPC ${id}：size 应为正数`);
    if (!Array.isArray(d.color) || d.color.length !== 3 || d.color.some((x) => !(x >= 0 && x <= 1))) errs.push(`NPC ${id}：颜色应为 3 个 0~1 的数`);
    if (!d.shop || !Array.isArray(d.shop.goods)) errs.push(`NPC ${id}：缺少 shop.goods`);
    byTown.set(d.town, (byTown.get(d.town) ?? 0) + 1);
  }
  for (const [id, t] of Object.entries(TOWNS)) {
    if (t.id !== id) errs.push(`聚落 ${id}：id 字段是 "${t.id}"`);
    const n = byTown.get(id) ?? 0;
    if (n < TOWN_NPC_MIN || n > TOWN_NPC_MAX) errs.push(`聚落 ${t.name}：NPC ${n} 个，应在 ${TOWN_NPC_MIN}~${TOWN_NPC_MAX} 之间`);
  }
  return errs;
});

// 对话表（data/Dialogs.ts，任务 3.7，设计 11 §8）：每段 1~4 句、选项不超过 2 个、goto 和说话人都能找到
register("对话表 DIALOGS", () => {
  const errs: string[] = [];
  for (const [id, d] of Object.entries(DIALOGS)) {
    if (d.id !== id) errs.push(`对话 ${id}：id 字段是 "${d.id}"`);
    if (d.lines.length < 1 || d.lines.length > MAX_LINES_PER_DIALOG) errs.push(`对话 ${id}：${d.lines.length} 句，应在 1~${MAX_LINES_PER_DIALOG} 之间`);
    for (const line of d.lines) {
      if (!line.text) errs.push(`对话 ${id}：有一句没有文字`);
      if (!isValidSpeaker(line.who)) errs.push(`对话 ${id}：说话人 "${line.who}" 不是 NPC、${SPEAKER_PLAYER} 或 ${SPEAKER_NARRATOR}`);
    }
    const choices = d.choices ?? [];
    if (choices.length > MAX_CHOICES) errs.push(`对话 ${id}：${choices.length} 个选项，最多 ${MAX_CHOICES} 个`);
    for (const c of choices) {
      if (!c.text) errs.push(`对话 ${id}：有个选项没有文字`);
      if (!c.goto && !c.action && !c.end) errs.push(`对话 ${id}：选项"${c.text}"既不跳转、不触发动作、也不结束`);
      if (c.goto && !DIALOGS[c.goto]) errs.push(`对话 ${id}：选项跳到的 "${c.goto}" 不在对话表里`);
    }
  }
  return errs;
});

// 任务表（data/Quests.ts，任务 3.8，设计 11 §3~§5）：id 和键一致、步骤不为空、NPC 和对话都存在、经验和奖励非负、
// 接取动作在对话表里有选项触发（或自动接取）、区域故事 3~5 步、目标参数合法。
// 首领、锁点、刷怪点的 id 暂不检查：3.6、3.3 还没定稿，接线时由规划者核对（见 docs/进度/3.8.md）
register("任务表 QUESTS", () => {
  const errs: string[] = [];
  const actions = new Set<string>();
  for (const d of Object.values(DIALOGS)) for (const c of d.choices ?? []) if (c.action) actions.add(c.action);
  const isCount = (n: unknown) => typeof n === "number" && Number.isInteger(n) && n > 0;
  for (const [id, q] of Object.entries(QUESTS)) {
    if (q.id !== id) errs.push(`任务 ${id}：id 字段是 "${q.id}"`);
    if (!q.name) errs.push(`任务 ${id}：缺少 name`);
    if (!q.steps || q.steps.length === 0) { errs.push(`任务 ${id}：没有步骤`); continue; }
    if (q.kind === "area" && (q.steps.length < AREA_STORY_STEPS_MIN || q.steps.length > AREA_STORY_STEPS_MAX))
      errs.push(`任务 ${id}：区域故事 ${q.steps.length} 步，应在 ${AREA_STORY_STEPS_MIN}~${AREA_STORY_STEPS_MAX} 之间`);
    if (!(typeof q.xp === "number" && isFinite(q.xp) && q.xp >= 0)) errs.push(`任务 ${id}：经验 ${q.xp} 应为非负数`);
    for (const it of q.items) {
      if (!it.id) errs.push(`任务 ${id}：奖励物品缺少 id`);
      if (!(typeof it.count === "number" && isFinite(it.count) && it.count >= 0)) errs.push(`任务 ${id}：奖励 ${it.id} 数量 ${it.count} 应为非负数`);
    }
    if (!q.autoAccept && q.acceptActions.length === 0) errs.push(`任务 ${id}：既不自动接取，也没有接取动作`);
    for (const a of q.acceptActions) if (!actions.has(a)) errs.push(`任务 ${id}：接取动作 "${a}" 没有对话选项触发`);
    q.steps.forEach((st, i) => {
      const g = st.goal, at = `任务 ${id} 第 ${i + 1} 步`;
      if (!st.text) errs.push(`${at}：缺少说明`);
      switch (g.type) {
        case "talk":
          if (!NPCS[g.npc]) errs.push(`${at}：NPC "${g.npc}" 不在 NPC 表里`);
          if (g.dialog !== undefined && !DIALOGS[g.dialog]) errs.push(`${at}：对话 "${g.dialog}" 不在对话表里`);
          break;
        case "kill":
          if (g.kind === undefined && g.spawn === undefined) errs.push(`${at}：kill 要给怪物种类或刷怪点`);
          if (g.kind !== undefined && !UNIT_DEFS[g.kind]) errs.push(`${at}：怪物种类 "${g.kind}" 不在怪物表里`);
          if (!isCount(g.count)) errs.push(`${at}：数量 ${g.count} 应为正整数`);
          break;
        case "collect":
          if (!MATERIALS[g.item] && g.item !== "gold") errs.push(`${at}：素材 "${g.item}" 不在素材表里`);
          if (!isCount(g.count)) errs.push(`${at}：数量 ${g.count} 应为正整数`);
          break;
        case "use":
          if (!g.cause) errs.push(`${at}：use 缺少 cause`);
          if (!isCount(g.count)) errs.push(`${at}：数量 ${g.count} 应为正整数`);
          break;
        case "reach": {
          const n = (g.spot !== undefined ? 1 : 0) + (g.place !== undefined ? 1 : 0) + (g.x !== undefined || g.z !== undefined || g.r !== undefined ? 1 : 0);
          if (n !== 1) errs.push(`${at}：reach 的锁点、小地名、坐标要恰好给一种`);
          if ((g.x !== undefined || g.z !== undefined || g.r !== undefined) && !(g.x !== undefined && g.z !== undefined && g.r > 0))
            errs.push(`${at}：坐标目标要同时给 x、z 和正的半径 r`);
          break;
        }
        case "boss":
          if (!g.boss) errs.push(`${at}：缺少首领 id`);
          break;
        default:
          errs.push(`${at}：未知的目标类型 "${(g as { type: string }).type}"`);
      }
    });
  }
  return errs;
});

// 锁点印章（data/World.ts，任务 3.3，设计 05 §5.2）：每种印章都有最小尺寸、格子类型和打开它的能力；
// 印章格子不带能力不可走，而且只有它对应的能力能打开（砍这种不要能力的动作打不开，否则锁不住）；
// 永久标记的来源格子确实能被那个动作改动
register("锁点印章 LOCK_STAMP_*", () => {
  const errs: string[] = [];
  const shapes = LOCK_STAMP_KINDS.map((k) => k.id).filter((id) => id !== "none") as LockStampShape[];
  // 5.18：一种印章可以有几层（LOCK_STAMP_LAYERS）、要几项能力（LOCK_STAMP_OPENS 是数组）。
  // 每层的格子：不带能力不可走；不要能力的动作打不开；能被 opens 里的某一项打开（走过去、动作改掉；深谷 17 由滑翔跨越）；
  // opens 里的每一项都至少打开一层（否则这项能力是多余的，锁点的 needs 会多要求一项）
  for (const sh of shapes) {
    const min = LOCK_STAMP_MIN_CELLS[sh], cell = LOCK_STAMP_CELL[sh], opens = LOCK_STAMP_OPENS[sh], layers = LOCK_STAMP_LAYERS[sh];
    if (!(Number.isInteger(min) && min >= 1)) errs.push(`印章 ${sh}：最小尺寸应为正整数`);
    if (cell === undefined || !layers || layers.length === 0) { errs.push(`印章 ${sh}：没有格子类型`); continue; }
    if (!opens || opens.length === 0 || opens.some(o => ABILITY_BITS[o] === undefined)) {
      errs.push(`印章 ${sh}：打开它的能力 [${(opens ?? []).join(", ")}] 不在能力表里`); continue;
    }
    const used = new Set<string>();
    for (const layer of layers) {
      const c = layer.cell;
      if (!(Number.isInteger(layer.min) && layer.min >= 1)) errs.push(`印章 ${sh}：格子 ${c} 那层的最小厚度应为正整数`);
      if (isWalkableFor(c, 0)) errs.push(`印章 ${sh}：格子 ${c} 不带能力就能走`);
      const by: string[] = [];
      for (const o of opens) if (isWalkableFor(c, ABILITY_BITS[o])) by.push(o);
      if (c === 17 && opens.indexOf("glide") >= 0) by.push("glide");   // 深谷：滑翔跨越（不是走）
      if (c === 17 && opens.indexOf("spiritSight") >= 0) by.push("spiritSight");   // 峡谷圈：开着灵视走跨深谷的灵桥
      // 5.18 机关锁（雷门圈、急流圈）：环是岩石，门口由机关打开（雷石 / 避雷针改成碎石，急流冻成冰），见 tools/lockAudit 的 mechanismNav
      if (LOCK_STAMP_GATED.has(sh)) for (const o of opens) by.push(o);
      for (const a of Object.keys(CELL_ACTIONS) as CellAction[]) {
        const r = CELL_ACTIONS[a][c];
        if (!r || !isWalkableFor(r.to, 0)) continue;
        const need = CELL_ACTION_NEEDS[a];
        if (need === null) errs.push(`印章 ${sh}：格子 ${c} 用"${a}"不要能力就能打开，锁不住`);
        else if (opens.indexOf(need) >= 0) by.push(need);
      }
      if (by.length === 0) errs.push(`印章 ${sh}：带上 [${opens.join(", ")}] 也打不开格子 ${c}`);
      for (const b of by) used.add(b);
    }
    for (const o of opens) if (!used.has(o)) errs.push(`印章 ${sh}：能力 ${o} 打不开任何一层，不该列在 LOCK_STAMP_OPENS 里`);
  }
  for (const a of Object.keys(CELL_ACTION_NEEDS) as CellAction[]) {
    const need = CELL_ACTION_NEEDS[a];
    if (need !== null && ABILITY_BITS[need] === undefined) errs.push(`动作 ${a}：需要的能力 "${need}" 不在能力表里`);
  }
  for (const [a, froms] of Object.entries(PERMANENT_FROM)) {
    for (const k of froms ?? []) {
      const r = CELL_ACTIONS[a as CellAction][k];
      if (!r) errs.push(`永久标记：动作 ${a} 对格子 ${k} 无效`);
      else if (r.temp) errs.push(`永久标记：动作 ${a} 对格子 ${k} 是临时改动`);
      else if (EDIT_EXPIRE_SECONDS[r.to] === undefined) errs.push(`永久标记：动作 ${a} 把格子 ${k} 改成 ${r.to}，本来就不过期，不用标`);
    }
  }
  return errs;
});

// 资源点和宝箱（任务 4.3）：区域产出的素材存在、草药是 herb、矿石是 ore；宝箱素材是本区域的普通素材；
// 宝箱表的品质只有绿、蓝，抽取次数不超过 MAX_ITEM_ENTRIES；稀有素材有图标；素材都有背包图标
register("资源点 RESOURCE_AREAS / 宝箱 CHEST_TABLE", () => {
  const errs: string[] = [];
  for (const [area, a] of Object.entries(RESOURCE_AREAS)) {
    const herb = MATERIALS[a.herb], ore = MATERIALS[a.ore];
    if (!herb || herb.category !== "herb" || herb.rare) errs.push(`${area}.herb "${a.herb}" 应是普通草药`);
    if (!ore || ore.category !== "ore" || ore.rare) errs.push(`${area}.ore "${a.ore}" 应是普通矿石`);
    if (a.chestMats.length === 0) errs.push(`${area}.chestMats 为空`);
    for (const id of a.chestMats) {
      const m = MATERIALS[id];
      if (!m) errs.push(`${area}.chestMats：素材 "${id}" 不在素材表里`);
      else if (m.rare) errs.push(`${area}.chestMats：${id} 是稀有素材，宝箱不该掉`);
      else if (m.area !== area && id !== a.ore && id !== a.herb) errs.push(`${area}.chestMats：${id} 属于 ${m.area}，不是本区域的素材`);
    }
  }
  if (Math.ceil(CHEST_TABLE.rolls) > MAX_ITEM_ENTRIES) errs.push(`CHEST_TABLE.rolls ${CHEST_TABLE.rolls} 超过 MAX_ITEM_ENTRIES`);
  for (const q of QUALITY_ORDER) {
    const w = CHEST_TABLE.quality[q];
    if (!(w >= 0)) errs.push(`CHEST_TABLE.quality.${q} 应为非负数`);
    if ((q === "green" || q === "blue") !== (w > 0)) errs.push(`CHEST_TABLE.quality.${q} = ${w}：普通宝箱只出绿、蓝（设计 12 §7）`);
  }
  if (CHEST_MAT_COUNT[0] < 1 || CHEST_MAT_COUNT[0] > CHEST_MAT_COUNT[1]) errs.push(`CHEST_MAT_COUNT ${JSON.stringify(CHEST_MAT_COUNT)} 不合法`);
  const icons = join(dirname(fileURLToPath(import.meta.url)), "..", "assets", "gen", "icons", "mat");
  for (const id of Object.keys(MATERIALS)) if (!existsSync(join(icons, `icon_mat_${id}.png`))) errs.push(`素材 ${id} 没有图标 icon_mat_${id}.png`);
  return errs;
});

// 机关和雾区（data/Mechanisms.ts，任务 5.18）：Mechanisms.check、FogZones.check；spot 在锁点摆放表里、离锁点 ≤ MECH_SPOT_MAX_DIST 米；
// needsBoss、clearedBy 是真实首领；雷门圈的 gate、急流圈的 rect 和锁点印章算出的门口一致（data/World 的 lockGateCells）；
// MECH_LOCK_GEOMS 和摆放表的锁点一致；每个雷门圈、急流圈锁点都有机关开门
register("机关和雾区 MECHANISMS / FOG_ZONES", () => {
  const errs = [...Mechanisms.check(MECHANISMS), ...FogZones.check(FOG_ZONES)];
  const spots = new Map<string, LockSpotInfo>();
  for (const e of [...LOCK_LAYOUT_311, ...LOCK_LAYOUT_5]) {
    const s = lockSpotFromProps(e.props as unknown as LockSpotProps, e.x, e.z, e.name);
    spots.set(s.id, s);
  }
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  for (const [id, g] of Object.entries(MECH_LOCK_GEOMS)) {
    const s = spots.get(id);
    if (!s) { errs.push(`MECH_LOCK_GEOMS.${id}：锁点表里没有`); continue; }
    if (s.x !== g.x || s.z !== g.z || s.inner !== g.inner || s.thickness !== g.thickness || (s.gateAngle ?? 0) !== (g.gateAngle ?? 0))
      errs.push(`MECH_LOCK_GEOMS.${id}：和锁点表不一致（表里 ${s.x},${s.z} 内圈 ${s.inner} 厚 ${s.thickness} 门口 ${s.gateAngle}）`);
  }
  for (const m of MECHANISMS) {
    const tag = `机关 ${m.id}`;
    if (m.needsBoss !== undefined && !bossDef(m.needsBoss)) errs.push(`${tag}：needsBoss "${m.needsBoss}" 不是首领 id`);
    if (m.spot === undefined) continue;
    const s = spots.get(m.spot);
    if (!s) { errs.push(`${tag}：锁点 ${m.spot} 不在锁点摆放表里`); continue; }
    let mx = m.x, mz = m.z;
    if (m.kind === "rapids" && m.rect) { mx = (m.rect[0] + m.rect[2] + 1) / 2 * CELL; mz = (m.rect[1] + m.rect[3] + 1) / 2 * CELL; }
    if (mx !== undefined && mz !== undefined) {
      const d = Math.hypot(mx - s.x, mz - s.z);
      if (d > MECH_SPOT_MAX_DIST) errs.push(`${tag}：离锁点 ${m.spot} ${d.toFixed(1)} 米，超过 ${MECH_SPOT_MAX_DIST} 米`);
    }
    if (s.stamp === "thunderGate" && !same(m.gate ?? [], lockGateCells(s))) errs.push(`${tag}：gate 和锁点 ${s.id} 雷门圈的门口不一致`);
    if (s.stamp === "rapidsGate" && (m.kind !== "rapids" || !same(m.rect, lockGateRect(s)))) errs.push(`${tag}：急流 rect 和锁点 ${s.id} 急流圈的门口不一致`);
  }
  for (const s of spots.values()) {
    if (s.stamp === "thunderGate" && !MECHANISMS.some(m => m.spot === s.id && (m.kind === "thunderStone" || m.kind === "lightningRod")))
      errs.push(`锁点 ${s.id}：雷门圈没有雷石或避雷针开门`);
    if (s.stamp === "rapidsGate" && !MECHANISMS.some(m => m.spot === s.id && m.kind === "rapids")) errs.push(`锁点 ${s.id}：急流圈没有急流`);
  }
  // 雷门通道（5.18 断云崖捷径，data/Terrain）：每条都有一块雷石开门，gate 和通道的门格子一致
  for (const t of THUNDER_PASS_LAYOUT) {
    const gate = thunderPassCells(t).gate;
    if (gate.length === 0) errs.push(`雷门通道 ${t.id}：门是空的`);
    if (!MECHANISMS.some(m => m.kind === "thunderStone" && same(m.gate ?? [], gate))) errs.push(`雷门通道 ${t.id}：没有 gate 和门格子一致的雷石`);
  }
  for (const z of FOG_ZONES) if (z.clearedBy !== undefined && !bossDef(z.clearedBy)) errs.push(`雾区 ${z.id}：clearedBy "${z.clearedBy}" 不是首领 id`);
  return errs;
});

// ───────────────────────── 运行 ─────────────────────────

/** 运行全部检查，返回错误总数 */
export async function runAll(list: ReadonlyArray<CheckItem> = items): Promise<number> {
  let total = 0;
  for (const it of list) {
    let errs: string[];
    try {
      errs = await it.run();
    } catch (e) {
      errs = [`检查自身出错：${e instanceof Error ? e.message : String(e)}`];
    }
    total += errs.length;
    if (errs.length === 0) console.log(`✓ ${it.name}`);
    else {
      console.log(`✗ ${it.name}（${errs.length} 个错误）`);
      for (const e of errs) console.log(`    ${e}`);
    }
  }
  console.log(`\n配置检查：${list.length} 项，错误 ${total} 个`);
  return total;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const n = await runAll();
  if (n > 0) process.exitCode = 1;
}
