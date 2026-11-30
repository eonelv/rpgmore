/**
 * 对话表（来源：设计/11-任务与剧情.md §8：头像 + 名字 + 最多 4 句，点击翻页，任务选项不超过 2 个；§2 语气东方志怪；§4、§5 剧情）。
 *
 * 一段对话 = 若干"句"（每句一个说话人 + 一段文字），翻完后可以有最多 2 个选项。
 * 选项要么跳到另一段对话（goto），要么触发一个动作 id（action）交给 3.8 的任务系统，这里只发事件/回调，不执行动作。
 * 阶段 3 没有任务系统，所以选项的 action 只是约定好的字符串，由 game/quest/Dialog 的 onAction 回调转出去。
 *
 * 规则（configCheck 校验）：每段对话 1~4 句（§8"最多 4 句"）、选项不超过 2 个、goto 指向的对话存在、
 * 说话人要么是 NPC id（NPCS 里有）要么是 "player"（主角）或 "narrator"（旁白）。
 *
 * 纯数据，不依赖 Laya。
 */
import { NPCS } from "./Npcs";

/** 主角、旁白的说话人 id（其余说话人是 NPC id） */
export const SPEAKER_PLAYER = "player";
export const SPEAKER_NARRATOR = "narrator";

/** 每段对话最多几句（设计 11 §8） */
export const MAX_LINES_PER_DIALOG = 4;
/** 每段对话最多几个选项（设计 11 §8：任务选项不超过 2 个） */
export const MAX_CHOICES = 2;

/** 一句话 */
export interface DialogLine {
    /** 说话人：NPC id，或 SPEAKER_PLAYER / SPEAKER_NARRATOR */
    readonly who: string;
    readonly text: string;
}

/** 一个选项：翻完句子后显示。goto 和 action 至少有一个；end 为 true 表示选它直接结束 */
export interface DialogChoice {
    readonly text: string;
    /** 跳到另一段对话 */
    readonly goto?: string;
    /** 触发一个动作 id（交给 3.8，Dialog.onAction 发出） */
    readonly action?: string;
    /** 选它直接关闭对话（例如"再见"） */
    readonly end?: boolean;
}

/** 一段对话 */
export interface DialogDef {
    readonly id: string;
    readonly lines: readonly DialogLine[];
    /** 翻完句子后的选项（0~2 个）。没有选项时翻完最后一句就结束 */
    readonly choices?: readonly DialogChoice[];
}

/** 对话表：对话 id → 对话。game/quest/Dialog 和 ui/panels/DialogPanel 都按它接收注入的表 */
export type DialogTable = Readonly<Record<string, DialogDef>>;

/** 对话表。id 和键相同。阶段 3：十里亭驿、枫林村各 NPC 的默认对话 + 几段主线/区域故事的分支 */
export const DIALOGS: Readonly<Record<string, DialogDef>> = {
    // ── 十里亭驿 ──
    postmaster_greet: {
        id: "postmaster_greet",
        lines: [
            { who: "narrator", text: "一位花白胡须的驿丞迎上来，神色温和里藏着一点愁。" },
            { who: "postmaster", text: "醒了就好。三天前我们在望乡坡下捡到你，身上只有一枚古怪的箭簇。" },
            { who: "postmaster", text: "这阵子狼群总往牧歌坪闯，牧场主快撑不住了。你若肯帮忙，驿站记你的情。" },
        ],
        choices: [
            { text: "我去看看狼群的事", action: "quest.main1.accept" },
            { text: "问问失踪的女儿", goto: "postmaster_daughter" },
        ],
    },
    postmaster_daughter: {
        id: "postmaster_daughter",
        lines: [
            { who: "postmaster", text: "二十年前，我女儿在古井边玩，一转眼就不见了。" },
            { who: "postmaster", text: "老井早就枯了，井底黑得像夜。我老了，下不去。" },
            { who: "player", text: "等我有了办法，替你下去看看。" },
        ],
        choices: [
            { text: "记下这件事", action: "quest.town1.note", end: true },
        ],
    },
    smith_greet: {
        id: "smith_greet",
        lines: [
            { who: "smith", text: "新来的？拿着这张旧弓，总比空手强。" },
            { who: "smith", text: "攒够素材再来找我，+5 以内的强化我都能打。" },
        ],
        choices: [
            { text: "多谢", action: "quest.main1.bow", end: true },
        ],
    },
    grocerShili_greet: {
        id: "grocerShili_greet",
        lines: [
            { who: "grocerShili", text: "药水、绳索、强化石，样样齐全，就是别赊账。" },
            { who: "grocerShili", text: "铺子还没开张，改日再来照顾生意。" },
        ],
    },
    herbalist_greet: {
        id: "herbalist_greet",
        lines: [
            { who: "herbalist", text: "受了伤就喝口灵息药，草原上的风邪最伤人。" },
            { who: "herbalist", text: "我这儿的方子还在配，过些日子再来。" },
        ],
    },
    rancher_greet: {
        id: "rancher_greet",
        lines: [
            { who: "rancher", text: "狼群夜里又来叼走两头羊，风车岗那边怕是有大家伙。" },
            { who: "rancher", text: "你要是能把狼王收拾了，牧场的马任你挑一匹驯。" },
        ],
        choices: [
            { text: "交给我", action: "quest.main1.accept", end: true },
        ],
    },
    // ── 枫林村 ──
    hunter_greet: {
        id: "hunter_greet",
        lines: [
            { who: "hunter", text: "外乡人也敢进枫林？林子深处有会扔火花的枫叶精，当心烧着。" },
            { who: "hunter", text: "晚枫亭那株老树成了精，整座山都要跟着烧起来了。" },
        ],
        choices: [
            { text: "我去会会它", action: "quest.main2.accept" },
            { text: "先问问村子的事", goto: "hunter_village" },
        ],
    },
    hunter_village: {
        id: "hunter_village",
        lines: [
            { who: "hunter", text: "枫林村靠打猎和制弓过活，老人们都念着那株老枫。" },
            { who: "hunter", text: "守枫的婆婆最清楚它的来历，你去问她。" },
        ],
        choices: [
            { text: "去找守枫老人", end: true },
        ],
    },
    bowyer_greet: {
        id: "bowyer_greet",
        lines: [
            { who: "bowyer", text: "弓要会养，弦松了就该换。把你那张弓给我瞧瞧。" },
            { who: "bowyer", text: "等山火的事了结，我能替你把弓强到 +10。" },
        ],
    },
    mapleElder_greet: {
        id: "mapleElder_greet",
        lines: [
            { who: "mapleElder", text: "那株老枫啊，守了枫林村三百年，是全村的念想。" },
            { who: "mapleElder", text: "它如今成了焚枫者，不是它的错，是山里的星蚀作祟。" },
            { who: "player", text: "我会想办法让它安息。" },
            { who: "mapleElder", text: "若你肯，事后带一颗新枫苗回来，种在原处。" },
        ],
        choices: [
            { text: "我记下了", action: "quest.town2.note" },
            { text: "焚枫者怎么打", goto: "mapleElder_tip" },
        ],
    },
    mapleElder_tip: {
        id: "mapleElder_tip",
        lines: [
            { who: "mapleElder", text: "它会点燃脚下的地，站久了必被烧。" },
            { who: "mapleElder", text: "多走动，别贪刀。" },
        ],
        choices: [
            { text: "多谢提点", end: true },
        ],
    },
    grocerFenglin_greet: {
        id: "grocerFenglin_greet",
        lines: [
            { who: "grocerFenglin", text: "尝块枫糖饼不？山里的枫糖，甜得很。" },
            { who: "grocerFenglin", text: "等铺子开张，料理方子都教给常来的客人。" },
        ],
    },
    ranger_greet: {
        id: "ranger_greet",
        lines: [
            { who: "ranger", text: "斜阳岭起火了！我一路跑下来报信，嗓子都哑了。" },
            { who: "ranger", text: "再不把火源除掉，整片枫林都保不住。" },
        ],
        choices: [
            { text: "我这就去", action: "quest.main2.accept", end: true },
        ],
    },
    // ── 任务 3.8 追加：任务步骤进行中时替换 NPC 默认对话（data/Quests 的 talk 目标 dialog 字段，QuestManager.dialogFor） ──
    rancher_main1: {
        id: "rancher_main1",
        lines: [
            { who: "rancher", text: "驿丞让你来的？好，好。" },
            { who: "rancher", text: "狼群就在牧歌坪的草坡上转悠，一到黄昏就扑羊圈。" },
            { who: "rancher", text: "先把那几只赶走，再说别的。" },
        ],
    },
    postmaster_main1_done: {
        id: "postmaster_main1_done",
        lines: [
            { who: "postmaster", text: "风车又转起来了，我在驿站都听得见。" },
            { who: "narrator", text: "箭簇微微发烫，像是收下了什么。" },
            { who: "postmaster", text: "听说赤枫丘那边也不太平。歇够了，就往东南走走吧。" },
            // 4.5：驿丞把望乡坡下的荒地交给主角（设计 13 §2），这段对话结束时 main1 完成、家园开放
            { who: "postmaster", text: "望乡坡下那片荒地，当年就是在那儿捡到你的。往后那里就是你的家，搭个营火，落脚吧。" },
        ],
    },
    postmaster_town1_well: {
        id: "postmaster_town1_well",
        lines: [
            { who: "player", text: "井底有一支褪了色的木簪，刻着一朵霞云。" },
            { who: "postmaster", text: "这是她的……霞云，是栖霞谷的花样。" },
            { who: "postmaster", text: "难道她当年是往那边去了？" },
        ],
    },
    postmaster_town1_end: {
        id: "postmaster_town1_end",
        lines: [
            { who: "player", text: "她在霞隐观出了家，过得很安稳，托我带句平安。" },
            { who: "postmaster", text: "平安就好，平安就好。" },
            { who: "narrator", text: "老驿丞把木簪收进怀里，望了很久西北的山。" },
        ],
    },
    mapleElder_town2_scroll: {
        id: "mapleElder_town2_scroll",
        lines: [
            { who: "player", text: "画卷里，一个孩子在枫树下躲雨，老枫把枝叶垂得很低。" },
            { who: "mapleElder", text: "那孩子就是我。它护了我一辈子，最后却被星蚀烧成那样。" },
            { who: "mapleElder", text: "苗圃里有一棵新苗，帮我给它搭个护栏吧。" },
        ],
    },
    mapleElder_town2_plant: {
        id: "mapleElder_town2_plant",
        lines: [
            { who: "narrator", text: "新苗种在了晚枫亭的旧根旁，护栏围得结结实实。" },
            { who: "mapleElder", text: "等它长大，枫林村又有念想了。" },
        ],
    },
    hunter_main2_done: {
        id: "hunter_main2_done",
        lines: [
            { who: "hunter", text: "火灭了！斜阳岭上下了一夜的灰，今早总算见着太阳。" },
            { who: "hunter", text: "你那支箭现在会冒火星子了吧？金叶岗的灌木丛里，兴许藏着好东西。" },
        ],
    },
};

/** 校验用：合法的说话人（NPC id + 主角 + 旁白） */
export function isValidSpeaker(who: string): boolean {
    return who === SPEAKER_PLAYER || who === SPEAKER_NARRATOR || !!NPCS[who];
}
