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
    // ── 5.15 追加：明月湖 · 渔歌渡（设计 08 §6、11 §4 第 3 章、§5"沉船的主人"、§6 的渡海委托） ──
    fisherman_greet: {
        id: "fisherman_greet",
        lines: [
            { who: "fisherman", text: "外乡人？这湖看着平，底下可不平。" },
            { who: "fisherman", text: "我有张渔网沉在芦花滩外，捞不上来。你若肯下水，我教你怎么在水里待着。" },
        ],
        choices: [
            { text: "我去捞网", action: "quest.main3.accept" },
            { text: "问问湖上的事", goto: "fisherman_lake" },
        ],
    },
    fisherman_lake: {
        id: "fisherman_lake",
        lines: [
            { who: "fisherman", text: "湖心岛四面是水，岛上住着一条喷冰气的蛟，不会水的人过不去。" },
            { who: "fisherman", text: "从芦花滩下水，不远就能上岛，一口气就游得过去。" },
        ],
        // 5.15 复核：main3b 在交网对话里接；选了"再歇歇"的玩家从这里也能接，免得接不到
        choices: [
            { text: "我去湖心岛", action: "quest.main3b.accept" },
            { text: "记下了", end: true },
        ],
    },
    fisherman_main3_net: {
        id: "fisherman_main3_net",
        lines: [
            { who: "player", text: "网捞上来了，上面结着一层薄冰。" },
            { who: "fisherman", text: "冰？这季节不该结冰。湖心岛上的那条蛟，又在作怪了。" },
            { who: "fisherman", text: "你已经会在水里待着了，去湖心岛会会它。" },
        ],
        choices: [
            { text: "我去湖心岛", action: "quest.main3b.accept" },
            { text: "再歇歇", end: true },
        ],
    },
    fisherman_main3_done: {
        id: "fisherman_main3_done",
        lines: [
            { who: "fisherman", text: "湖面不结冰了，网也不会再冻住。" },
            { who: "narrator", text: "箭簇发凉，像是收下了一股水汽。" },
            { who: "fisherman", text: "往北是迷雾林，林子里常年起雾，小心别迷路。" },
        ],
        // 5.15 占位：设计文档没写第 3 章到第 4 章的交接对白，这一句只为把主线链起来
        choices: [
            { text: "我去迷雾林找守林人", action: "quest.main4.accept" },
            { text: "我再看看湖", end: true },
        ],
    },
    boatman_greet: {
        id: "boatman_greet",
        lines: [
            { who: "boatman", text: "我爹的船沉在湖底，我找了半辈子，只找到船板，找不到人。" },
            { who: "boatman", text: "听说井底、洞里藏着看不见的东西。等你能看见了，再帮我找找。" },
        ],
        choices: [
            { text: "我记下了", action: "quest.town3.note", end: true },
            { text: "问问渡口的船", goto: "boatman_ship" },
        ],
    },
    // 5.15 复核第 21 条：cross3 的接取入口，从船工默认对话 goto 过来（原来只在任务进行中的 boatman_cross 里，接不到）。
    // 占位对白：设计 08 §6 只写"船工开始造船，开启渡海的剧情前半段"
    boatman_ship: {
        id: "boatman_ship",
        lines: [
            { who: "boatman", text: "渡口的船还在造，造好之前只能渡到对岸，出不了海。" },
            { who: "boatman", text: "你夜里去望月台替我看看湖面，回来告诉我风向。" },
        ],
        choices: [
            { text: "我去看看", action: "quest.cross3.note", end: true },
        ],
    },
    boatman_town3_wreck: {
        id: "boatman_town3_wreck",
        lines: [
            { who: "player", text: "沉船的舱里有一张海图，画着往东的航线，还有一枚旧铜扣。" },
            { who: "boatman", text: "这扣子是我爹的。海图……他生前总说，东边的海上有岛。" },
            { who: "boatman", text: "图先存在我这儿。等你能出海了，我替你造船。" },
        ],
    },
    boatman_cross: {
        id: "boatman_cross",
        lines: [
            { who: "boatman", text: "夜里湖面平，风往东吹，正好试船。" },
            { who: "boatman", text: "海图的事有了眉目，我再找你。" },
        ],
    },
    grocerYuge_greet: {
        id: "grocerYuge_greet",
        lines: [
            { who: "grocerYuge", text: "干鱼、鱼钩、草绳，要什么自己挑。" },
            { who: "grocerYuge", text: "铺子还没收拾好，改日再来。" },
        ],
    },
    netmender_greet: {
        id: "netmender_greet",
        lines: [
            { who: "netmender", text: "网破了就补，人累了就歇。湖上的事急不得。" },
        ],
    },
    // ── 5.15 追加：迷雾林 · 守林人小屋（设计 08 §7、11 §4 第 4 章、§5"守林人的誓言"） ──
    warden_greet: {
        id: "warden_greet",
        lines: [
            { who: "warden", text: "林子深处雾大，十五米开外就什么都看不见。" },
            { who: "warden", text: "千年树成了精，藤蔓把路都封死了。你若有火，兴许烧得开。" },
        ],
        choices: [
            { text: "我去千年树看看", action: "quest.main4.accept" },
            { text: "问问守林的事", goto: "warden_oath" },
        ],
    },
    warden_oath: {
        id: "warden_oath",
        lines: [
            { who: "warden", text: "我守的不是树，是树里的一个灵。萤火洞深处有它的心。" },
            { who: "warden", text: "洞口有一扇看不见的门，我推不开。" },
        ],
        choices: [
            { text: "我记下了", action: "quest.town4.note", end: true },
        ],
    },
    warden_main4_done: {
        id: "warden_main4_done",
        lines: [
            { who: "warden", text: "雾散了一半，千年树的树冠上露出一条木栈道。" },
            { who: "narrator", text: "箭簇发沉，像是接过了一股往上攀的力。" },
            { who: "warden", text: "栈道往上走，能到苍龙岭。登顶之前，先去栖霞谷的霞隐观问问路。" },
        ],
        // 5.15 占位：设计文档没写第 4 章到第 5 章的交接对白，这一句只为把主线链起来
        choices: [
            { text: "我去霞隐观", action: "quest.main5.accept" },
            { text: "我再看看林子", end: true },
        ],
    },
    warden_town4_heart: {
        id: "warden_town4_heart",
        lines: [
            { who: "player", text: "萤火洞最深处，一扇门后有一颗还在跳的心，发着萤光。" },
            { who: "warden", text: "那就是林灵的心。它还在，我的誓言就还在。" },
            { who: "warden", text: "替我在千年树下点一盏萤火，告诉它我还守着。" },
        ],
    },
    herbalistMist_greet: {
        id: "herbalistMist_greet",
        lines: [
            { who: "herbalistMist", text: "雾里的毒孢子最伤人，中了就喝口解毒药。" },
            { who: "herbalistMist", text: "我的药炉还没支起来，等我在你那儿落了脚，再教你熬药。" },
        ],
    },
    tracker_greet: {
        id: "tracker_greet",
        lines: [
            { who: "tracker", text: "藏鹿径上有灵鹿，跑起来比风还快，寻常绳子套不住。" },
            { who: "tracker", text: "等林心的雾散了，鹿就不怕人了。" },
        ],
    },
    woodcutter_greet: {
        id: "woodcutter_greet",
        lines: [
            { who: "woodcutter", text: "藤蔓把我的柴路封死了，斧子砍不断，得用火。" },
            { who: "woodcutter", text: "千年树那边的雾狼会隐身，别一个人往深处走。" },
        ],
    },
    // ── 5.15 追加：栖霞谷 · 霞隐观（设计 08 §8、11 §4 第 5 章、§5"霞隐观主"、§5"驿站旧事"） ──
    taoist_greet: {
        id: "taoist_greet",
        lines: [
            { who: "taoist", text: "谷里有很多看不见的东西，桥、门、人，都是。" },
            { who: "taoist", text: "听泉潭里住着镜中客，它分得出三个一模一样的影子。" },
        ],
        choices: [
            { text: "我去听泉潭", action: "quest.main5.accept" },
            { text: "问问观里的事", goto: "taoist_temple" },
        ],
    },
    // 5.15 占位：天赋重置没有设计对白。道士在镜中客之后的对话里提供重置（设计 08 §8"道士、天赋重置 NPC"），
    // 这一段从 taoist_temple 跳过来，动作 talent.reset 由规划者接线（见 docs/进度/5.15.md）
    taoist_reset: {
        id: "taoist_reset",
        lines: [
            { who: "taoist", text: "功法可以重学。点过的，我替你抹掉，点数还给你。" },
        ],
        choices: [
            { text: "请道长帮我重学", action: "talent.reset" },
            { text: "先不急", end: true },
        ],
    },
    taoist_temple: {
        id: "taoist_temple",
        lines: [
            { who: "taoist", text: "观主闭关多年，藏经阁里留着他的手记，门锁着，灯也灭了。" },
            { who: "taoist", text: "点得着灯的人，才读得了那本手记。" },
        ],
        choices: [
            { text: "我记下了", action: "quest.town5.note", end: true },
            { text: "我想重学功法", goto: "taoist_reset" },
        ],
    },
    taoist_main5_done: {
        id: "taoist_main5_done",
        lines: [
            { who: "taoist", text: "镜碎了，谷里的灵桥现出来了。夜里走，桥是完整的。" },
            { who: "narrator", text: "箭簇一亮，眼前的雾气像被揭开了一层。" },
            { who: "taoist", text: "你看得见了。观里的功法，元素那一支，现在可以传给你。" },
        ],
        choices: [
            { text: "请道长传授", action: "talent.element.open" },
            // 5.15 占位：设计文档没写第 5 章到第 6 章的交接对白。天赋重置另有入口（见 taoist_reset），这里用这一格把主线链起来
            { text: "我去苍龙岭登顶", action: "quest.main6.accept" },
        ],
    },
    taoist_town5_note: {
        id: "taoist_town5_note",
        lines: [
            { who: "player", text: "手记里写着：观主把半个自己留在了听泉潭的镜子里。" },
            { who: "taoist", text: "原来镜中客就是观主。他是自愿进去的，为了镇住星蚀。" },
            { who: "taoist", text: "手记最后一页是空的。你既看得见，就替他补上吧。" },
        ],
    },
    postmasterDaughter_greet: {
        id: "postmasterDaughter_greet",
        lines: [
            { who: "postmasterDaughter", text: "施主从长风原来？我幼时在那里住过，记不清了。" },
            { who: "postmasterDaughter", text: "观里清静，我已出家多年，过得很安稳。" },
        ],
        choices: [
            { text: "你父亲在找你", goto: "postmasterDaughter_town1" },
        ],
    },
    postmasterDaughter_town1: {
        id: "postmasterDaughter_town1",
        lines: [
            { who: "postmasterDaughter", text: "父亲……他还在十里亭驿？" },
            { who: "postmasterDaughter", text: "请告诉他，我平安，不必再找。这支木簪，是我留下的念想。" },
            { who: "player", text: "我替你带回十里亭。" },
        ],
    },
    grocerXiayin_greet: {
        id: "grocerXiayin_greet",
        lines: [
            { who: "grocerXiayin", text: "观里的香烛、干粮，施主自取，香火钱随缘。" },
            { who: "grocerXiayin", text: "铺面还没备齐，改日再来。" },
        ],
    },
    gardener_greet: {
        id: "gardener_greet",
        lines: [
            { who: "gardener", text: "霞光坡的花只在清晨开，露水干了就谢。" },
            { who: "gardener", text: "晴天的六到八点，花海里能采到霞露。" },
        ],
    },
    // ── 5.15 追加：苍龙岭 · 龙脊驿（设计 08 §9、11 §4 第 6 章、§5"苍鹏与守山人"、§6 的银鱼委托） ──
    peakElder_greet: {
        id: "peakElder_greet",
        lines: [
            { who: "peakElder", text: "想学飞？先登上摘星峰。路自己找，你登顶那天，我上峰顶等你。" },
            { who: "peakElder", text: "盘山路走得慢，会爬的人可以抄近。" },
        ],
        choices: [
            { text: "我去登顶", action: "quest.main6.accept" },
            { text: "问问守山的事", goto: "peakElder_roc" },
        ],
    },
    peakElder_roc: {
        id: "peakElder_roc",
        lines: [
            { who: "peakElder", text: "断云崖上那只鹏，守了这山一千年，是我的旧识。" },
            { who: "peakElder", text: "半山腰有一道云梯，看得见的人才能走上去。" },
        ],
        // 5.15 复核：main6b 在给斗篷的对话里接；没接的玩家从这里也能接
        choices: [
            { text: "我记下了", action: "quest.town6.note", end: true },
            { text: "我去断云崖会会它", action: "quest.main6b.accept" },
        ],
    },
    peakElder_main6_cloak: {
        id: "peakElder_main6_cloak",
        lines: [
            // 5.18 偏差 4：峰顶锁点（canglong_peakTop）也给滑翔，玩家可能已经在峰顶石匣里拿到了斗篷；这句两种情况都说得通。
            // 任务奖励 ability: glide 是保底，Abilities.grant 重复授予什么都不做，abilityGained 只发一次
            { who: "peakElder", text: "登上来了，我就知道你找得到路。峰顶石匣里的斗篷是我留的；没找着的话，这件你拿着。从高处往远处飞，别往下看。" },
            { who: "narrator", text: "斗篷很轻，风一过就自己张开。" },
            { who: "peakElder", text: "断云崖上的雷翼苍鹏还在。雷暴天它最凶，也最好对付。" },
        ],
        // 5.15 占位：设计文档没写拿到斗篷之后去打雷翼苍鹏的交接对白，这一句只为把主线链起来
        choices: [
            { text: "我去断云崖", action: "quest.main6b.accept" },
            { text: "我再歇歇", end: true },
        ],
    },
    peakElder_main6_done: {
        id: "peakElder_main6_done",
        lines: [
            { who: "peakElder", text: "雷不劈山路了。它歇下了，我也安心了。" },
            { who: "narrator", text: "箭簇噼啪一响，像是收下了一道雷。" },
            { who: "peakElder", text: "往西是落日原，那里热，去之前先备好避暑的东西。" },
        ],
    },
    peakElder_town6_end: {
        id: "peakElder_town6_end",
        lines: [
            { who: "player", text: "云梯上看到了：你年轻时和那只鹏一起守过这山。" },
            { who: "peakElder", text: "它忘了，我没忘。谢谢你替我看了一眼。" },
        ],
    },
    tailor_greet: {
        id: "tailor_greet",
        lines: [
            { who: "tailor", text: "山风烈，普通衣裳扛不住。御寒裘要用雪狼皮做。" },
            { who: "tailor", text: "等断云崖上的那只鹏歇下了，我把方子给你，带回家里的工坊做。" },
        ],
        choices: [
            { text: "我记下了", action: "quest.cross6.note", end: true },
        ],
    },
    tailor_cross6_recipe: {
        id: "tailor_cross6_recipe",
        lines: [
            { who: "tailor", text: "鹏歇下了，山路安全了。御寒裘的方子给你。" },
            { who: "tailor", text: "雪狼皮在雪松坳打，雪天掉得多。拿回家，在工坊里做。" },
        ],
    },
    cookLongji_greet: {
        id: "cookLongji_greet",
        lines: [
            { who: "cookLongji", text: "山里没什么新鲜的，我想尝尝明月湖的银鱼。" },
            { who: "cookLongji", text: "你若路过湖边，清早下竿，替我带两条回来。" },
        ],
        choices: [
            { text: "我去看看", action: "quest.cross6b.note", end: true },
        ],
    },
    cookLongji_cross6b_done: {
        id: "cookLongji_cross6b_done",
        lines: [
            { who: "cookLongji", text: "好鱼！今晚加餐。" },
            { who: "cookLongji", text: "这点钱你拿着，算是鱼钱和路费。" },
        ],
    },
    smithLongji_greet: {
        id: "smithLongji_greet",
        lines: [
            { who: "smithLongji", text: "山里的铁硬，打出来的家伙也硬。素材备齐了再来找我。" },
            { who: "smithLongji", text: "铺子还没生火，改日再来。" },
        ],
    },
};

/** 校验用：合法的说话人（NPC id + 主角 + 旁白） */
export function isValidSpeaker(who: string): boolean {
    return who === SPEAKER_PLAYER || who === SPEAKER_NARRATOR || !!NPCS[who];
}
