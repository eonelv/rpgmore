/**
 * 锁点外圈提示：主角走到锁点印章（水、密灌木、藤蔓墙、裂岩墙）旁边时，说明为什么过不去、要什么能力、能力在哪里拿。
 *
 * - update(dt, x, z) 每帧调用，帧 dt 累计到 SEAL_CHECK_INTERVAL 检查一次。
 * - 主角离锁点中心的水平距离在 (内圈半径, 外半径 + SEAL_NEAR] 之间时算"在外圈旁边"（外半径 = 内圈 + 厚度 × 格宽，见 world/LockStamps）。
 * - 同一个锁点提示一次后，主角要走远（离开外半径 + SEAL_LEAVE）才会再提示，免得在圈边来回走时一直刷。
 * - 已经到达过的锁点、没有印章的锁点不提示；水圈在有游泳时能直接游过去，也不提示。
 * - 有能力时仍然提示：火箭烧格子、破岩碎石还没接到箭和技能上（docs/玩法说明.md 第 7 节），带上 SEAL_NOT_READY。
 *   接上以后把对应印章从 SEAL_ACTION_PENDING 里去掉。
 *
 * 文字由 onHint 回调交给组装根（toast.event）。不依赖 Laya，可在 Node 里测试。
 */
import { ABILITIES, ABILITY_BITS, AbilityId } from "../../data/Abilities";
import { LOCK_STAMP_OPENS, LockStampKind, LockStampShape } from "../../data/World";
import { outerRadius } from "../../world/LockStamps";

/** 检查间隔（秒） */
export const SEAL_CHECK_INTERVAL = 0.5;
/** 离外圈多近算"在旁边"（米）：外圈外面再走几步就会被挡住 */
export const SEAL_NEAR = 4;
/** 提示过以后，离外圈多远才重新计（米） */
export const SEAL_LEAVE = 20;

/** 每种印章是什么、怎么打开 */
const SEAL_TEXT: Readonly<Record<LockStampShape, { what: string; how: string }>> = {
    moat: { what: "这圈水太深", how: "学会游泳才能游过去" },
    bush: { what: "这圈密灌木砍不动", how: "要用火箭烧开" },
    vineWall: { what: "这道藤蔓墙砍不动", how: "要用火箭烧开" },
    crackedRock: { what: "这道岩石有裂纹", how: "要用破岩击碎" },
    // 5.18
    spiritGate: { what: "这里有一道看不见的门", how: "开着灵视才能穿过去" },
    vineGate: { what: "藤蔓墙后面还有一道看不见的门", how: "要用火箭烧开藤蔓，再开着灵视穿过去" },
    chasm: { what: "这道深谷跳不过去，也爬不下去", how: "要从高处滑翔过去" },
    chasmMoat: { what: "深谷那边是一片深水", how: "要从高处滑翔过去，再游到岛上" },
    moatGate: { what: "深水中间有一道看不见的门", how: "要游过去，再开着灵视穿过去" },
    gorge: { what: "这道深谷跳不过去，也爬不下去", how: "开着灵视才看得见、走得上谷上的灵桥" },
    // 5.18 机关锁
    thunderGate: { what: "岩石把这里围住了，只有一道石门", how: "要用雷箭激活门外的雷石，或在雷暴天用雷箭引雷" },
    rapidsGate: { what: "唯一的入口是一道急流，逆流游不上去", how: "要用冰箭把急流冻住再走过去" },
};

/** 打开动作还没实装的印章（火箭烧格子、破岩碎石还没接上）；藤门圈的外层是藤蔓墙，跟着藤蔓墙 */
export const SEAL_ACTION_PENDING: ReadonlySet<LockStampShape> = new Set<LockStampShape>(["bush", "vineWall", "crackedRock", "vineGate"]);
/** 有能力但动作没实装时补的一句 */
export const SEAL_NOT_READY = "（这个功能还没做好，暂时进不去）";

/**
 * 提示文字。mask = 主角当前的能力；返回 null = 不提示（没有印章，或有游泳时的水圈）
 */
export function sealHintText(stamp: LockStampKind, mask: number): string | null {
    if (stamp === "none") return null;
    const t = SEAL_TEXT[stamp];
    // 5.18：一种印章可以要几项能力（藤门圈 火箭 + 灵视、深谷水圈 滑翔 + 游泳），只提还缺的
    const missing: AbilityId[] = LOCK_STAMP_OPENS[stamp].filter(n => (mask & ABILITY_BITS[n]) === 0);
    if (missing.length === 0) {
        if (!SEAL_ACTION_PENDING.has(stamp)) return null;
        return `${t.what}，${t.how}${SEAL_NOT_READY}`;
    }
    const info = missing.map(need => {
        const def = ABILITIES.find(a => a.id === need);
        return { name: def ? def.name : need, where: def ? def.where : "" };
    });
    if (info.length === 1) {
        const { name, where } = info[0];
        return `${t.what}，${t.how}。你还没有${name}${where ? `，${name}在${where}获得` : ""}`;
    }
    return `${t.what}，${t.how}。你还没有${info.map(i => i.where ? `${i.name}（在${i.where}获得）` : i.name).join("、")}`;
}

/** 锁点（LockSpotInfo 的子集） */
export interface SealSpot {
    readonly id: string;
    readonly x: number;
    readonly z: number;
    readonly stamp: LockStampKind;
    readonly inner: number;
    readonly thickness: number;
}

export interface SealHintOptions {
    spots: readonly SealSpot[];
    /** 当前能力位掩码 */
    mask: () => number;
    /** 到达过的锁点不提示 */
    reached: (id: string) => boolean;
}

export class SealHint {
    /** 有提示时调用（组装根：toast.event） */
    onHint: ((text: string, spotId: string) => void) | null = null;

    private acc = SEAL_CHECK_INTERVAL;   // 第一帧就检查
    /** 提示过、主角还没走远的锁点 */
    private shown = new Set<string>();

    constructor(private opts: SealHintOptions) { }

    update(dt: number, x: number, z: number) {
        if (dt > 0) this.acc += dt;
        if (this.acc < SEAL_CHECK_INTERVAL) return;
        this.acc = 0;
        this.check(x, z);
    }

    /** 检查一次（update 按间隔调；测试直接调） */
    check(x: number, z: number) {
        let mask = -1;
        for (const s of this.opts.spots) {
            if (s.stamp === "none") continue;
            const outer = outerRadius(s);
            const d = Math.hypot(x - s.x, z - s.z);
            if (this.shown.has(s.id)) {
                if (d > outer + SEAL_LEAVE) this.shown.delete(s.id);
                continue;
            }
            if (d <= s.inner || d > outer + SEAL_NEAR) continue;
            if (this.opts.reached(s.id)) continue;
            if (mask < 0) mask = this.opts.mask();
            const text = sealHintText(s.stamp, mask);
            if (!text) continue;
            this.shown.add(s.id);
            if (this.onHint) this.onHint(text, s.id);
        }
    }
}
