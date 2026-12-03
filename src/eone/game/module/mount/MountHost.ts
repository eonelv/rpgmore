import { MOUNTS, MountDef, MountSelect, stableCapacity } from "../../../../data/Mounts";

/**
 * MountView - 坐骑面板要用的只读视图 + 选当前坐骑（game/actors/Mount 的 Mount 类满足它）。
 * 用结构接口而不是 import 玩法类，和 TalentHost 同理。
 */
export interface MountView {
    /** 已有的坐骑 id（坐骑表顺序） */
    readonly ownedIds: readonly string[];
    has(id: string): boolean;
    /** 毛色下标；没有为 −1 */
    coatOf(id: string): number;
    /** 当前坐骑 id；没有坐骑为 null */
    readonly current: string | null;
    /** 选当前坐骑 */
    select(id: string): MountSelect;
    /** 正骑着（选了新坐骑下次召唤生效） */
    readonly riding: boolean;
}

/** MountDeps - 坐骑面板要读的数据（组装根 Game.ts 注入） */
export interface MountDeps {
    mount: MountView;
    /** 家园马厩等级（0 = 没建） */
    stableLevel: () => number;
}

/** 面板一行（放在 RenderData.data 里） */
export interface MountRowData {
    id: string;
    name: string;
    /** 毛色；没驯服为空 */
    coat: string;
    /** 右上角：当前坐骑 / 已驯服 / 未驯服 */
    tag: string;
    /** 说明（UBB）：速度、特长；没驯服时加获取地点和前置 */
    desc: string;
    owned: boolean;
    current: boolean;
}

/**
 * MountHost - 坐骑面板和组装根的连接（组装根启动时设 deps），以及面板的纯逻辑（行数据、提示文字），
 * 不依赖 fgui，tools/test/mounts5.test.ts 直接测。
 */
export class MountHost {
    public static deps: MountDeps | null = null;
    /** FGUI 包名和列表项 URL（规划者接线时可以照抄到 UIConst） */
    public static readonly PKG = "Mount";
    public static readonly ITEM_URL = "ui://Mount/MountItem";
}

/** 面板的全部行（坐骑表顺序） */
export function mountRows(view: MountView): MountRowData[] {
    const out: MountRowData[] = [];
    const cur = view.current;
    for (const id of Object.keys(MOUNTS)) {
        const def = MOUNTS[id];
        const owned = view.has(id);
        const coat = owned ? def.coats[Math.max(0, Math.min(def.coats.length - 1, view.coatOf(id)))].name : "";
        out.push({
            id, name: def.name, coat: owned ? `毛色：${coat}` : "",
            tag: !owned ? "未驯服" : id === cur ? "当前坐骑" : "已驯服",
            desc: mountDesc(def, owned),
            owned, current: owned && id === cur,
        });
    }
    return out;
}

/** 一只坐骑的说明：速度、特长；没驯服时加获取地点和前置（设计 06 §2、§3） */
export function mountDesc(def: MountDef, owned: boolean): string {
    const line1 = `速度 ${def.speed} 米/秒　${def.desc}`;
    if (owned) return line1;
    const need = `打败${def.area}首领${def.bossName}${def.minSpiritMax > 0 ? `，灵息上限 ≥ ${def.minSpiritMax}` : ""}`;
    return `${line1}\n[color=#ffb347]获取：${def.area}${def.place}的野生群；前置：${need}[/color]`;
}

/** 顶部的马厩说明（设计 06 §5：1 级 1 只，2 级 3 只，3 级全部） */
export function stableInfoText(level: number, ownedCount: number): string {
    if (!(level >= 1)) return "马厩：未建造（在家园建马厩后才能驯服坐骑）";
    const cap = stableCapacity(level), all = Object.keys(MOUNTS).length;
    if (cap >= all) return `马厩 ${level} 级：已养 ${ownedCount} 只（能养全部坐骑）`;
    return `马厩 ${level} 级：已养 ${ownedCount} / ${cap} 只（升级马厩能养更多）`;
}

/** 点一行的结果提示；ok 为 true 时用成功色。notOwnedRow = 点了没驯服的行 */
export function selectText(r: MountSelect | "notOwnedRow", def: MountDef, riding: boolean): { text: string; ok: boolean } {
    switch (r) {
        case "ok": return { text: riding ? `已选${def.name}，下次召唤时换上` : `当前坐骑：${def.name}（按 X 召唤）`, ok: true };
        case "same": return { text: `${def.name}已经是当前坐骑`, ok: true };
        case "notOwned":
        case "notOwnedRow": return { text: `还没有驯服${def.name}`, ok: false };
    }
}
