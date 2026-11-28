/**
 * NPC 管理（任务 3.7）：建 NPC 实体、每帧转身、处理"靠近按 E 交谈"。
 *
 * E 键（interact）现在是砍树（game/actors/PlayerInput 每帧轮询 held("interact") 砍面前的树）。
 * 靠近 NPC 时 interact 优先用于交谈：NpcManager 在 PlayerInput 之前处理，对话开着或刚开时
 * PlayerInput 的砍树轮询被挡住（组装根把 PlayerInput 的 interact 交给 NpcManager 判断，见集成说明）。
 *
 * 这里只认结构接口（PlayerPos、TalkUi、InputGate），不 import ui/ 或具体的 InputMap（实现计划 §3.1 第 3 条：
 * game/ 跨子目录用结构接口）。对话的逻辑状态机在 game/quest/Dialog，面板在 ui/panels/DialogPanel。
 *
 * 时间：NPC 转身用真实 dt（表现，见 Npc.ts）。
 */
import { NPCS, NpcDef, TALK_RANGE } from "../../data/Npcs";
import { Npc } from "./Npc";

/** 主角位置（组装根传 Player.pos） */
export interface PlayerPos { x: number; z: number }

/** 对话面板的接口（ui/panels/DialogPanel 满足它） */
export interface TalkUi {
    /** 打开和某个 NPC 的对话（面板自己读 NPC 的默认对话 id） */
    openWith(npc: NpcDef): void;
    /** 对话是否开着 */
    readonly open: boolean;
}

/** 输入的最小接口（core/InputMap 满足它） */
export interface InputGate {
    /** 动作是否刚按下（bind 的回调由组装根转进来，这里只查按住状态用于提示） */
    held(action: string): boolean;
}

/** 一个可交谈的位置（Npc 满足它） */
export interface TalkPoint { x: number; z: number }

/**
 * 在 range 米内离主角最近的那个的下标；没有返回 -1。
 * 正好在 range 上算在范围内；距离相同取后出现的那个。纯函数，tools/test 直接测。
 */
export function nearestInRange(points: readonly TalkPoint[], px: number, pz: number, range: number): number {
    let best = -1, bestD = range;
    for (let i = 0; i < points.length; i++) {
        const d = Math.hypot(points[i].x - px, points[i].z - pz);
        if (d <= bestD) { bestD = d; best = i; }
    }
    return best;
}

/** 一个 NPC 的摆放（editor/TownCollector 收集的结果） */
export interface NpcSpawn {
    npcId: string;
    x: number;
    z: number;
    heading: number;
}

export class NpcManager {
    readonly npcs: Npc[] = [];
    /** 当前可以交谈的最近 NPC（在 TALK_RANGE 内）；没有时为 null。HUD 提示"按 E 交谈"读它 */
    nearest: Npc | null = null;

    constructor(scene: Laya.Scene3D, spawns: readonly NpcSpawn[]) {
        for (const s of spawns) {
            const def = NPCS[s.npcId];
            if (!def) {
                console.warn(`[NpcManager] npcId "${s.npcId}" 不在 NPC 表里，跳过`);
                continue;
            }
            this.npcs.push(new Npc(scene, def, s.x, s.z, s.heading));
        }
    }

    /** 每帧：更新每个 NPC 的转身，并挑出 TALK_RANGE 内最近的 NPC。dt 是真实秒数 */
    update(dt: number, player: PlayerPos) {
        for (const n of this.npcs) n.update(dt, player.x, player.z);
        const i = nearestInRange(this.npcs, player.x, player.z, TALK_RANGE);
        this.nearest = i < 0 ? null : this.npcs[i];
    }

    /**
     * 尝试交谈（interact 按下时由组装根调用）。
     * 靠近 NPC 且对话没开着时打开对话并返回 true（表示这次 interact 被交谈占用，不要再砍树）；
     * 否则返回 false（交给砍树）。
     */
    tryTalk(ui: TalkUi): boolean {
        const n = this.nearest;
        if (!n || ui.open) return false;
        ui.openWith(n.def);
        return true;
    }

    destroy() {
        for (const n of this.npcs) n.destroy();
        this.npcs.length = 0;
        this.nearest = null;
    }
}

/**
 * interact（E / 砍树按钮）的优先级判定（纯函数，tools/test 测）。
 * 靠近 NPC（nearest 非空）且对话没开着时，interact 用于交谈（返回 "talk"）；否则用于砍树（返回 "chop"）。
 * 对话开着时返回 "none"（面板已暂停并挡住输入，这里再明确一次）。
 */
export function interactAction(nearNpc: boolean, dialogOpen: boolean): "talk" | "chop" | "none" {
    if (dialogOpen) return "none";
    return nearNpc ? "talk" : "chop";
}
