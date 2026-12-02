/**
 * 精英词缀的效果逻辑（任务 5.4，设计 09 §4）。数值在 data/EliteAffixes.ts，接线在 game/actors/MonsterManager.ts。
 *
 * - 确定性抽取 pickAffixes：按刷怪点 id + 序号 + 刷出次数，用 core/Rng 的 SeededRng（不用 Math.random，实现计划 §3.1 第 1 条）。
 *   同一只怪每次刷新词缀相同（刷出次数由 MonsterManager 记，和精英替换用的是同一个 generation）。
 * - 静态效果 applyStatic（迅捷、坚韧、元素护体）：生成时写一次 mods，之后不变。
 * - 周期效果 EliteController.update（狂暴、护盾、再生、闪现、召唤）：MonsterManager 每帧（敌人 dt）调用，
 *   直接改 host.hp 和 host.mods，并返回这一帧要 MonsterManager 做的动作（召唤几只、是否闪现）。
 * - 结算用的纯函数 absorbShield（护盾 + 雷伤 ×2）、elementPassesImmunity（元素护体免疫）、
 *   blinkTarget（闪现落点）：在 MonsterManager 的伤害、闪现处调用，也单独被测试。
 *   坚韧免控不在这里判断：Monster.knockback 自己读 mods.controlImmune（5.4 复核退回，见 Monster.ts）。
 *
 * 纯逻辑，不依赖 Laya（实现计划 §3.4），tools/test/elite.test.ts 直接测试。
 */
import { SeededRng } from "../../core/Rng";
import {
    AFFIX_DRAW_STRIDE, AFFIX_IDS, AFFIX_MAX, AFFIX_MIN, AFFIX_ROLL_SALT, AffixId,
    BERSERK_ATK_MUL, BERSERK_HP_FRAC, BLINK_DIST, BLINK_INTERVAL, REGEN_HP_FRAC, REGEN_INTERVAL,
    SHIELD_HP_FRAC, SHIELD_INTERVAL, SUMMON_COUNT, SUMMON_INTERVAL, SWIFT_MUL, THUNDER_SHIELD_MUL, WARD_ELEMENT,
} from "../../data/EliteAffixes";
import { SEED } from "../../world/WorldConfig";

/** mods 里被词缀用到的字段（Monster.mods 结构上满足；不 import Monster，纯逻辑可单测） */
export interface AffixMods {
    speedMul: number;
    atkSpeedMul: number;
    atkMul: number;
    shield: number;
    elementImmune: string;
    controlImmune: boolean;
}

/** 周期效果操作的宿主（Monster 结构上满足；测试用普通对象） */
export interface EliteHost {
    /** 当前生命（再生、狂暴阈值读写） */
    hp: number;
    /** 战斗属性：最大生命（护盾值、再生量、狂暴阈值按它算）。Monster.stats 满足 */
    readonly stats: { readonly maxHp: number };
    readonly mods: AffixMods;
}

/** update 这一帧要 MonsterManager 处理的动作（周期效果里只有召唤和闪现要 MonsterManager 动手） */
export interface EliteEffects {
    /** 这一帧要召唤几只同种普通怪（0 = 不召唤） */
    summon: number;
    /** 这一帧要闪现到玩家身后 */
    blink: boolean;
}

/** 坐标哈希：刷怪点 id（节点名）→ 32 位整数（FNV-1a）。和 world/Spawns 的 idHash 同一算法，抽取和替换互相独立靠不同 salt */
function idHash(id: string): number {
    let h = 0x811c9dc5;
    for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193);
    return h | 0;
}

/**
 * 抽取这只精英的词缀（1~2 个，设计 09 §4）：按 (刷怪点 id, 序号, 刷出次数) 确定性抽取。
 * 同一刷怪点同一序号同一次刷出永远得到相同结果（块卸载再加载不变）；被杀复活（generation + 1）后重新抽。
 * 野外随机怪不会是精英，所以 spawnId 一定有值；传空串也能跑（退化成只按序号和次数）。
 */
export function pickAffixes(spawnId: string, slot: number, generation: number): AffixId[] {
    const rng = new SeededRng(SEED + AFFIX_ROLL_SALT, idHash(spawnId) ^ Math.imul(slot + 1, 0x9e3779b1));
    // 每次刷出占用序列里固定一段，generation 之间不重叠（和精英替换一样的做法，world/Spawns）
    rng.state = generation * AFFIX_DRAW_STRIDE;
    const count = AFFIX_MIN + rng.int(AFFIX_MAX - AFFIX_MIN + 1);
    const out: AffixId[] = [];
    // 不重复抽：抽到已有的就顺延取下一个候选（候选池远大于 2，循环必然在少数几步内选满）。
    // 元素护体最多一个（5.4 复核退回建议）：抽到第二个元素护体时换别的词缀，
    // 否则"免疫哪个元素、攻击带哪个元素"会互相覆盖（mods.elementImmune 只能记一个）
    let guard = 0;
    while (out.length < count && guard < AFFIX_IDS.length * 4) {
        guard++;
        let i = rng.int(AFFIX_IDS.length);
        let tries = 0;
        while (out.indexOf(AFFIX_IDS[i]) >= 0 && tries < AFFIX_IDS.length) { i = (i + 1) % AFFIX_IDS.length; tries++; }
        const id = AFFIX_IDS[i];
        if (out.indexOf(id) < 0 && !wardClash(out, id)) out.push(id);
    }
    return out;
}

/** 第二个元素护体：已有一个元素护体时再抽到元素护体算冲突（最多一个，5.4 复核退回建议） */
function wardClash(out: readonly AffixId[], id: AffixId): boolean {
    return WARD_ELEMENT[id] !== undefined && out.some(a => WARD_ELEMENT[a] !== undefined);
}

/** 写一次性的静态词缀效果到 mods（生成时调用）：迅捷、坚韧、元素护体。其余词缀不改静态 mods */
export function applyStatic(affixes: readonly AffixId[], mods: AffixMods): void {
    for (const a of affixes) {
        if (a === "swift") { mods.speedMul = SWIFT_MUL; mods.atkSpeedMul = SWIFT_MUL; }
        else if (a === "tough") { mods.controlImmune = true; }
        else {
            const el = WARD_ELEMENT[a];
            if (el) mods.elementImmune = el;
        }
    }
}

/**
 * 护盾吸收（mods.shield）：返回扣掉护盾后还要打到生命上的伤害（设计 09 §4"先扣护盾"）。
 * 雷伤对护盾 ×2：一点雷伤消耗两点护盾，所以同样的护盾只能挡一半的雷伤。没有护盾时原样返回。
 */
export function absorbShield(mods: AffixMods, amount: number, element: string | undefined): number {
    if (!(mods.shield > 0) || !(amount > 0)) return amount;
    const mul = element === "thunder" ? THUNDER_SHIELD_MUL : 1;
    const demand = amount * mul;          // 这一下伤害要消耗多少护盾
    if (demand <= mods.shield) { mods.shield -= demand; return 0; }
    const leftover = demand - mods.shield;
    mods.shield = 0;
    return leftover / mul;                // 换算回打到生命上的伤害
}

/** 元素护体：这一下伤害的元素被免疫时返回 false（不扣血），否则 true（设计 09 §4"免疫该元素"） */
export function elementPassesImmunity(mods: AffixMods, element: string | undefined): boolean {
    return !(mods.elementImmune !== "" && element === mods.elementImmune);
}

/**
 * 闪现落点（设计 09 §4"闪到玩家身后 2 米；身后不可走就闪到身前"）。
 * 没有玩家朝向数据，用"怪 → 玩家"的方向近似：身后 = 玩家再往前 BLINK_DIST（远离怪的一侧），身前 = 玩家朝怪的一侧。
 * 身后不可走（walkable 返回 false）就落到身前；身前也不可走就返回 null（这一帧不闪）。
 */
export function blinkTarget(
    from: { x: number; z: number }, player: { x: number; z: number },
    walkable: (x: number, z: number) => boolean,
): { x: number; z: number } | null {
    let dx = player.x - from.x, dz = player.z - from.z;
    const d = Math.sqrt(dx * dx + dz * dz);
    if (d < 1e-4) { dx = 0; dz = 1; } else { dx /= d; dz /= d; }
    const behind = { x: player.x + dx * BLINK_DIST, z: player.z + dz * BLINK_DIST };
    if (walkable(behind.x, behind.z)) return behind;
    const front = { x: player.x - dx * BLINK_DIST, z: player.z - dz * BLINK_DIST };
    if (walkable(front.x, front.z)) return front;
    return null;
}

/** 周期词缀的状态和每帧结算（狂暴、护盾、再生、闪现、召唤） */
export class EliteController {
    /** 身上的词缀（头顶名字、5.2 标记等用，只读） */
    readonly affixes: readonly AffixId[];
    private hasBerserk: boolean;
    private hasShield: boolean;
    private hasRegen: boolean;
    private hasBlink: boolean;
    private hasSummon: boolean;
    /** 死后留毒云 */
    readonly hasPoison: boolean;
    /** 生成镜像 */
    readonly hasMirror: boolean;

    private shieldTimer = 0;
    private regenTimer = 0;
    private blinkTimer = 0;
    private summonTimer = 0;

    constructor(affixes: readonly AffixId[]) {
        this.affixes = affixes;
        this.hasBerserk = affixes.indexOf("berserk") >= 0;
        this.hasShield = affixes.indexOf("shield") >= 0;
        this.hasRegen = affixes.indexOf("regen") >= 0;
        this.hasBlink = affixes.indexOf("blink") >= 0;
        this.hasSummon = affixes.indexOf("summon") >= 0;
        this.hasPoison = affixes.indexOf("poison") >= 0;
        this.hasMirror = affixes.indexOf("mirror") >= 0;
    }

    /**
     * 每帧结算（敌人 dt）。burning = 这只怪身上有没有燃烧（再生被燃烧阻止，设计 09 §4；燃烧状态读 game/combat/Status）。
     * combatDt = 这一帧里"在战斗中"的时间（5.4 复核退回 12、13）：闪现和召唤只在追击中、主角没倒地时累计，
     * 不在战斗中时传 0，计时不推进（不会攒着进战斗瞬间触发）。不传时按 dt（纯逻辑测试里一直算战斗中）。
     * 直接改 host.hp（再生）和 host.mods（狂暴 atkMul、护盾 shield），返回召唤 / 闪现动作交给 MonsterManager。
     */
    update(host: EliteHost, dt: number, burning: boolean, combatDt: number = dt): EliteEffects {
        const eff: EliteEffects = { summon: 0, blink: false };
        const max = host.stats.maxHp;

        // 狂暴：生命低于阈值时攻击 ×1.8，否则还原为 1（只在有狂暴词缀时才动 atkMul，不影响别的怪）
        if (this.hasBerserk) {
            host.mods.atkMul = host.hp < max * BERSERK_HP_FRAC ? BERSERK_ATK_MUL : 1;
        }

        // 护盾：每 SHIELD_INTERVAL 秒把护盾补满到 20% 最大生命
        if (this.hasShield) {
            this.shieldTimer += dt;
            while (this.shieldTimer >= SHIELD_INTERVAL) {
                this.shieldTimer -= SHIELD_INTERVAL;
                host.mods.shield = Math.max(host.mods.shield, max * SHIELD_HP_FRAC);
            }
        }

        // 再生：每秒回 2% 最大生命；燃烧中这一跳跳过（计时照常消耗，不会攒着烧完一次性回）
        if (this.hasRegen) {
            this.regenTimer += dt;
            while (this.regenTimer >= REGEN_INTERVAL) {
                this.regenTimer -= REGEN_INTERVAL;
                if (!burning) host.hp = Math.min(max, host.hp + max * REGEN_HP_FRAC);
            }
        }

        // 闪现：每 BLINK_INTERVAL 秒闪一次（一帧最多一次，攒下的额度不叠）。只在战斗中累计（combatDt）
        if (this.hasBlink) {
            this.blinkTimer += combatDt;
            if (this.blinkTimer >= BLINK_INTERVAL) {
                this.blinkTimer -= BLINK_INTERVAL;
                if (this.blinkTimer >= BLINK_INTERVAL) this.blinkTimer = 0;
                eff.blink = true;
            }
        }

        // 召唤：每 SUMMON_INTERVAL 秒召唤 SUMMON_COUNT 只（一帧只触发一次）。只在战斗中累计（combatDt）
        if (this.hasSummon) {
            this.summonTimer += combatDt;
            if (this.summonTimer >= SUMMON_INTERVAL) {
                this.summonTimer -= SUMMON_INTERVAL;
                if (this.summonTimer >= SUMMON_INTERVAL) this.summonTimer = 0;
                eff.summon = SUMMON_COUNT;
            }
        }

        return eff;
    }
}
