// FGUI 界面的独立预览：真引擎 + 已发布的 .fui + 测试数据，不跑 3D 游戏。只用于开发时截图验证。
import { UIMgr } from "../../src/eone/core/ui/UIMgr";
import { LogicMgr } from "../../src/eone/framework/logic/LogicMgr";
import { FunID } from "../../src/eone/game/module/FunID";
import { PanelHost } from "../../src/eone/game/module/common/PanelHost";
import { Inventory } from "../../src/game/items/Inventory";
import { ItemInstance, affixEffectiveValue, itemMainStat } from "../../src/game/items/Item";
import { recalc } from "../../src/game/combat/Stats";
import { ABILITIES } from "../../src/data/Abilities";
import { DialogHost } from "../../src/eone/game/module/dialog/DialogHost";
import { DIALOGS } from "../../src/data/Dialogs";
import { NPCS } from "../../src/data/Npcs";
import { HudHost } from "../../src/eone/game/module/mainhud/HudHost";
import { HudModel } from "../../src/ui/HudModel";

const q = new URLSearchParams(location.search);
const W = +(q.get("w") || 1334), H = +(q.get("h") || 750);
await Laya.init(W, H);
Laya.stage.scaleMode = Laya.Stage.SCALE_NOSCALE;
Laya.stage.bgColor = "#3d5a48";

const inv = new Inventory();
inv.deserialize(undefined);
let uid = 100;
const mk = (p: Partial<ItemInstance>): ItemInstance => ({ uid: uid++, templateId: "bow_hunter", slot: "bow", level: 3, quality: "green",
    mainOption: "atk", affixes: [], playAffixes: [], enhance: 0, rerolls: 0, ...p });
const raw = inv.serialize() as any;
const items: ItemInstance[] = [
    mk({ templateId: "bow_longwind", quality: "purple", level: 6, affixes: [{ id: "critRate", value: 0.042, boosts: 0 }, { id: "windDmg", value: 0.12, boosts: 0 }] }),
    mk({ templateId: "armor_leather", slot: "armor", mainOption: "hpDef", quality: "blue", level: 5, affixes: [{ id: "hpPct", value: 0.07, boosts: 0 }] }),
    mk({ templateId: "trinket_ring", slot: "trinket", mainOption: "critRate", quality: "orange", level: 6 }),
    mk({ templateId: "trinket_charm", slot: "trinket", mainOption: "critDmg", quality: "blue", level: 4 }),
    mk({ quality: "white", level: 1 }), mk({ templateId: "armor_cloth", slot: "armor", mainOption: "hpDef", quality: "green", level: 2 }),
    mk({ templateId: "trinket_charm", slot: "trinket", mainOption: "critDmg", quality: "purple", level: 6 }),
    mk({ templateId: "bow_longwind", quality: "blue", level: 5 }), mk({ templateId: "trinket_ring", slot: "trinket", mainOption: "critRate", quality: "green", level: 3 }),
    mk({ templateId: "armor_leather", slot: "armor", mainOption: "hpDef", quality: "white", level: 1 }),
];
raw.items = raw.items.concat(items);
raw.nextUid = uid;
raw.mats = { oak: 24, plantain: 7, copper: 12, wolfHide: 9, windbell: 2, maple: 999 };
inv.deserialize(raw);
inv.equip(items[2].uid, "trinket1");
const level = 5;
const owned = new Set(["wind", "fire"]);
PanelHost.deps = {
    inv: inv as any, gold: { gold: 3480 }, level: () => level, touch: false,
    rules: { mainStat: it => itemMainStat(it as ItemInstance), affixValue: a => affixEffectiveValue(a), stats: eq => recalc(level, eq as ItemInstance[]) },
    stats: () => recalc(level, inv.equippedItems() as ItemInstance[]),
    abilities: { entries: ABILITIES.map(a => ({ id: a.id, name: a.name, obtained: owned.has(a.id), where: a.where })) },
};
inv.onEquipChanged = () => { (UIMgr.ins.getUI(FunID.BAG) as any)?.refresh(); (UIMgr.ins.getUI(FunID.CHARACTER) as any)?.refresh(); };
// 主界面：?ui=hud&touch=1（手机画面）&big=1（大地图开着）
const hudTouch = q.get("touch") === "1";
const quests = [
    { id: "main1", name: "驱赶狼群", kind: "main", step: 1, stepCount: 4, text: "击败灰狼", progress: 4, need: 6 },
    { id: "side1", name: "牧场主的委托", kind: "area", step: 0, stepCount: 2, text: "采集车前草", progress: 2, need: 5 },
];
const model = new HudModel({ tracked: () => quests }, hudTouch, +(q.get("inset") || 0), W, H);
model.refresh(true);
model.setAdvice("风车岗的首领裂风狼王出现了，Lv5 以上可以去试试");
HudHost.deps = {
    model, player: { hp: 1632, maxHp: 2400, stamina: { value: 60, max: 100 }, dead: false },
    progress: { level: 5, xp: 63, xpNeeded: 100, realm: 0, maxed: false }, wallet: { gold: 3480 }, energy: { value: 45, max: 100 },
    life: { potions: 3, maxPotions: 3 },
    skills: { slotCount: 3, slotName: i => ["散射", "后跃射击", null][i], slotUnlocked: i => i < 2, slotUnlockLevel: i => [1, 5, 10][i],
        cooldownLeft: i => i === 0 ? 4 : 0, cooldownTotal: () => 6 },
    skillId: i => ["scatter", "backleap", null][i], element: () => "wind", unlocked: () => owned,
    distances: { distanceOf: id => id === "main1" ? 86 : 240 }, place: () => "牧歌坪", weather: () => "晴 · 白天",
    bigMap: () => q.get("big") === "1", trigger: a => console.log("trigger", a), onHelp: () => console.log("help"), onAdviceClick: () => console.log("advice"),
};
HudHost.setLabel("chop", "砍树");
if (q.get("hi")) HudHost.highlight(q.get("hi")!, true);
setInterval(() => HudHost.update(1 / 60), 16);
UIMgr.ins.initLoadingUI();
LogicMgr.ins.init();
(window as any).UIMgr = UIMgr; (window as any).FunID = FunID; (window as any).inv = inv;
const open = q.get("ui") || "bag";
const funOf = (o: string) => o === "char" ? FunID.CHARACTER : o === "hud" ? FunID.MAIN_HUD : o === "dialog" ? FunID.DIALOG : FunID.BAG;
if (open === "dialog") {
    // ?ui=dialog&npc=postmaster&line=1（翻到第几句；超过最后一句就停在最后，有选项时出选项）&seen=1（追问算看过）&taken=quest.main1.accept（这些动作的任务已接）
    const host = new DialogHost({ dialogs: DIALOGS, touch: q.get("touch") === "1", seen: () => q.get("seen") === "1",
        offered: a => (q.get("taken") || "").split(",").indexOf(a) < 0 });
    host.onAction = id => console.log("action", id);
    (window as any).dlg = host;
    host.openWith(NPCS[q.get("npc") || "postmaster"]);
    for (let i = +(q.get("line") || 0); i > 0; i--) host.dialog.next();
} else {
    UIMgr.ins.openUI(funOf(open));
}
const tab = +(q.get("tab") || 0);
const sel = q.get("sel");
const hook = setInterval(() => {
    const ui: any = UIMgr.ins.getUI(funOf(open));
    const v = ui && ui.isOpenning() ? ui.displayObject : null;
    if (!v) return;
    clearInterval(hook);
    if (v && v.getController("tab")) v.getController("tab").selectedIndex = tab;
    if (v && sel != null && open === "bag") { const list = v.getChild("itemList"); const r = list.getChildAt(+sel); r && ui.onItemClick(r); }
    if (v && sel != null && open === "char") { const r = v.getChild(sel); r && ui.onSlotClick({ currentTarget: r.displayObject }); }
    if (v && q.get("hover") != null && open === "bag") ui.showTip(+q.get("hover")!);
    if (open === "dialog") ui.refresh();
    (window as any).__ready = true;
    document.title = "ready";
}, 50);
