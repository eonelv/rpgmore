/**
 * 组装根（实现计划 §2.2、§4.1）：创建各系统、注入依赖、接线，并按固定顺序每帧调用各系统的 update。
 * 这里只做接线，不写游戏规则；每个功能在各自的类里。由 0.3 从 Main.ts 拆出。
 *
 * 操作（键位表见 data/Input，鼠标分工见 game/actors/PlayerInput；0.6 按设计 19 §2.1 迁移）：
 *   鼠标右键点击地面 → 主角自动寻路；右键点击树 → 走过去砍掉；左键或右键点击小地图/大地图 → 寻路到地图上对应的位置；
 *   左键点 3D 世界 / J 射箭（按住连射，自动瞄准附近最近的怪物）；K 蓄力；按住 E 砍面前的树（靠近 NPC 时改为交谈，3.7）；
 *   空格翻滚；Shift 冲刺；F 喝药；Q 切换元素（无 → 风 → 火 → 无，3.4）；
 *   WASD 直接移动；滚轮缩放；
 *   G 键自动前往 1~2 公里外的随机地点（测试长距离分段寻路和流式加载）；H 键沿山路去最近的山顶（在山顶再按去下一座）；
 *   M 键切换小地图/大地图。
 * 手机：左手边摇杆移动，其他区域拖动旋转镜头、双指缩放、轻点同鼠标右键（地图、树、地面寻路，0.6 之前的左键行为）；右下角攻击 / 翻滚 / 药 / 砍树 / 坐骑 / 技能按钮。
 * 主界面（FGUI MainHudUI，eone/game/module/mainhud）：状态区、小地图金环、任务栏、技能盘。电脑上小地图左边一列地图 / 背包 / 角色 / 说明，
 *   右下技能盘（攻击、技能、翻滚、喝药、坐骑、元素点）；点按钮走 InputMap.trigger，和按快捷键一样。手机上只画触屏按钮，手指由 ui/TouchControls 判定。
 * 说明面板（ui/HelpPanel）：操作、当前建议（game/quest/Advice）、消息记录（ui/kit/MessageLog）三页，只从"说明"按钮打开。
 * 刷怪点：在场景里任意位置放挂了 SpawnPoint 组件的节点，启动时自动收集。
 */
import { AudioSystem } from "./core/Audio";
import { registerReadout, registerToggle } from "./core/Debug";
import { GameClock, PHASE_NAMES } from "./core/GameClock";
import { events } from "./core/GameEvents";
import { InputMap } from "./core/InputMap";
import { quality } from "./core/Quality";
import { TimeScale } from "./core/TimeScale";
import { MUSIC_LIST, SFX_LIST, SFX_FILE_DIR } from "./data/Audio";
import { Music } from "./core/Music";
import { MusicRouter } from "./game/MusicRouter";
import { INPUT_BINDINGS, TouchButtonId } from "./data/Input";
import { ABILITIES } from "./data/Abilities";
import { BOSSES } from "./data/Bosses";
import { ELEMENTS, ElementId } from "./data/Elements";
import { GOLD_ID } from "./data/Drops";
import { QUESTS, QUEST_ITEM_SOURCE } from "./data/Quests";
import { DIALOGS } from "./data/Dialogs";
import { materialDef } from "./data/Materials";
import { createSaveBackend } from "./core/MiniGameBackend";
import { ACCOUNT, LEGACY_ACCOUNT } from "./data/Account";
import { SaveManager } from "./core/Save";
import { SpawnCollector } from "./editor/SpawnCollector";
import { BossCollector } from "./editor/BossCollector";
import { LockSpotCollector } from "./editor/LockSpotCollector";
import { WaystoneCollector } from "./editor/WaystoneCollector";
import { PlaceDiscovery } from "./game/explore/Discovery";
import { ExploreFog } from "./world/ExploreFog";
import { SpotSight } from "./game/explore/SpotSight";
import { SealHint } from "./game/explore/SealHint";
import { Waystones, teleportBlockText, waystoneActivatedText } from "./game/explore/Waystones";
import { Windmill } from "./game/explore/Windmill";
import { WINDMILL_REWARD, WINDMILL_REWARD_SALT, WINDMILL_SPOT_ID } from "./data/Explore";
import { ITEM_LEVEL_MAX, ITEM_LEVEL_MIN, ItemSlot, QUALITIES, SLOTS } from "./data/Items";
import { SeededRng } from "./core/Rng";
import { generateItem } from "./game/items/ItemGen";
import { itemName } from "./ui/panels/PanelData";
import { BossController } from "./game/actors/BossController";
import { TownCollector } from "./editor/TownCollector";
import { DeathMarkerView } from "./game/actors/DeathMarker";
import { MonsterManager } from "./game/actors/MonsterManager";
import { NpcManager } from "./game/actors/NpcManager";
import { Player } from "./game/actors/Player";
import { PlayerInput } from "./game/actors/PlayerInput";
import { PlayerLife } from "./game/actors/PlayerLife";
import { PlayerMovement } from "./game/actors/PlayerMovement";
import { PlayerNavigator } from "./game/actors/PlayerNavigator";
import { CombatRules } from "./game/combat/CombatRules";
import { ElementStatus } from "./game/combat/Status";
import { HitFeedback } from "./game/combat/HitFeedback";
import { PlayerCombat } from "./game/combat/PlayerCombat";
import { Progression } from "./game/combat/Progression";
import { XpRewards } from "./game/combat/XpRewards";
import { recalc, applyTalentBonus } from "./game/combat/Stats";
import { Talents, talentStatBonus } from "./game/combat/Talents";
import { TalentHost } from "./eone/game/module/talent/TalentHost";
import { Inventory } from "./game/items/Inventory";
import { ItemInstance, affixEffectiveValue, itemMainStat, parseItem, serializeItem } from "./game/items/Item";
import { Loot, LootBeams } from "./game/items/Loot";
import { Wallet } from "./game/items/Wallet";
import { AutoSave } from "./game/AutoSave";
import { SaveNotices } from "./game/SaveNotices";
import { SfxRouter } from "./game/SfxRouter";
import { SeenDialogs } from "./game/quest/SeenDialogs";
import { QuestManager } from "./game/quest/QuestManager";
import { QuestGuide } from "./game/quest/QuestGuide";
import { TutorialManager, questsStarted } from "./game/quest/Tutorial";
import { AdviceState, GearLike, hasBetterGear, trackedTargets } from "./game/quest/Advice";
import { TUTORIAL_INTRO_BACK, TUTORIAL_INTRO_HEIGHT, TUTORIAL_INTRO_PEAK, TUTORIAL_INTRO_SECONDS } from "./data/Tutorial";
import { Hint } from "./ui/kit/Hint";
import { MajorBanner, rectsOverlap } from "./ui/kit/MajorBanner";
import { CastBar } from "./ui/CastBar";
import { castBarLayout, hintLayout, majorLayout } from "./ui/TutorialLayout";
import { CamPoint, introStart } from "./world/CameraRig";
import { Abilities } from "./game/world/Abilities";
import { LockSpots } from "./game/world/LockSpots";
import { CellEdits } from "./game/world/CellEdits";
import { areaLevelAt, clearBossLairs, describeAreaLevel, setBossLair } from "./game/world/AreaLevel";
import { ChopController } from "./game/world/ChopController";
import { WorldEdits } from "./game/world/WorldEdits";
import { DebugTravel } from "./game/world/DebugTravel";
import { AreaBanner } from "./ui/AreaBanner";
import { DamageText } from "./ui/DamageText";
import { HitDirection } from "./ui/HitDirection";
import { Hud } from "./ui/Hud";
import { HurtFlash } from "./ui/HurtFlash";
import { UI_Z, destroyUiLayers, uiLayer } from "./ui/Layers";
import { Minimap } from "./ui/Minimap";
import { questToastText, trackerEventArea } from "./ui/QuestTracker";
import { HudModel } from "./ui/HudModel";
import { BossBar } from "./ui/BossBar";
import { wheelVisible } from "./ui/HudData";
import { RenderDebugPanel } from "./ui/RenderDebugPanel";
import { TouchControls } from "./ui/TouchControls";
import { UiAssets } from "./ui/kit/Assets";
import { Toast } from "./ui/kit/Toast";
import { MessageLog } from "./ui/kit/MessageLog";
import { HelpPanel } from "./ui/HelpPanel";
import { Panel } from "./ui/kit/Panel";
import { DialogHost } from "./eone/game/module/dialog/DialogHost";
import { UIMgr } from "./eone/core/ui/UIMgr";
import { LogicMgr } from "./eone/framework/logic/LogicMgr";
import { FunID } from "./eone/game/module/FunID";
import { PanelHost } from "./eone/game/module/common/PanelHost";
import { HudHost } from "./eone/game/module/mainhud/HudHost";
import { BagUI } from "./eone/game/module/bag/BagUI";
import { CharacterUI } from "./eone/game/module/character/CharacterUI";
import { TalentUI } from "./eone/game/module/talent/TalentUI";
import { MountUI } from "./eone/game/module/mount/MountUI";
import { MountHost } from "./eone/game/module/mount/MountHost";
import { WorldMapHost } from "./eone/game/module/worldmap/WorldMapHost";
import { ItemRules } from "./ui/panels/PanelData";
import { CameraRig } from "./world/CameraRig";
import { ChunkManager } from "./world/ChunkManager";
import { NavGrid } from "./world/NavGrid";
import { PathDebugDraw } from "./world/PathDebugDraw";
import { PathService } from "./world/PathFinder";
import { ArrowManager, ParticlePool, RockManager } from "./world/Projectiles";
import { SpawnRegistry } from "./world/Spawns";
import { loadWaterShader } from "./world/WaterShader";
import { Weather } from "./world/Weather";
import { DayNight } from "./world/DayNight";
import { WeatherState, nearestStone } from "./world/WeatherState";
import { WEATHER_IDS, WeatherId, weatherChangeText, weatherDef } from "./data/Weather";
import { WeatherStoneCollector } from "./editor/WeatherStoneCollector";
import { ResourceCollector } from "./editor/ResourceCollector";
import { Resources, interactPriority } from "./game/world/Resources";
import { ResourceRender } from "./world/ResourceRender";
import { WaystoneRender } from "./world/WaystoneRender";
import { WindmillRender } from "./world/WindmillRender";
import { Fishing } from "./game/world/Fishing";
import { FishingHud, fishingLayout } from "./ui/FishingHud";
import { fishDef } from "./data/Fish";
import { Home, withHome } from "./game/home/Home";
import { HOME_NAME, HOME_OPENED_TEXT, HOME_TOWN_ID, homeBuilding, homeTeleportText, inHomeArea } from "./data/Home";
import { InteractPromptInput, interactButtonLabel, interactPromptText } from "./ui/panels/TalkPrompt";
import { HomeRender } from "./world/HomeRender";
import { HomePanel } from "./ui/panels/HomePanel";
import { Crafting } from "./game/items/Crafting";
import { recipe, recipeName } from "./data/Recipes";
import { GmGrants } from "./game/GmGrants";
import { ChopWood } from "./game/world/ChopWood";
import { CraftPanel } from "./ui/panels/CraftPanel";
import { Mount, snowAtCell, mountAbilityMask } from "./game/actors/Mount";
import { isEastOuterSea } from "./game/actors/MountFlight";
import { Taming } from "./game/actors/Taming";
import { MountRender } from "./world/MountRender";
import { TamingHud, tamingLayout } from "./ui/TamingHud";
import {
    HORSE, DEER, WOLF, CRANE, MOUNT_AGGRO_MUL, MOUNT_RIDE_HEIGHT,
    dismountText, mountToggleText, mountSpecialText, tameEndText, tameStartText,
} from "./data/Mounts";
import { PLAYER_SPEED } from "./data/Player";
import { CELL, Cell, SEED } from "./world/WorldConfig";
import { ABILITY_BITS } from "./data/Abilities";
import { SpiritSight } from "./game/world/SpiritSight";
import { Ultimate } from "./game/combat/Ultimate";
import { UltimateEffects } from "./game/combat/UltimateEffects";
import { EnvElements } from "./game/combat/EnvElements";
import { Runes } from "./game/combat/Runes";
import { CellActions } from "./game/world/CellActions";
import { FOG_ZONES, MECHANISMS, STORM_BOLT_MUL } from "./data/Mechanisms";
import { FogZones } from "./game/world/FogZones";
import { Shrines, shrineActivatedText } from "./game/explore/Shrines";
import { SpotRewards, spotRewardText } from "./game/explore/SpotRewards";
import { LOOT_SALT, newDropResult, rollSourceDrop } from "./data/Drops";
import { SPOT_REWARD_SALT } from "./data/Explore";
import { bossKey } from "./data/Bosses";
import { Mechanisms, stormBoltRoll } from "./game/world/Mechanisms";
import { ARROW_BURN_RADIUS, ARROW_FREEZE_RADIUS, ARROW_SMASH_RADIUS } from "./data/World";
import type { SkillFxKind } from "./game/combat/Skills";
import { runeDef } from "./data/Runes";
import { areaAt } from "./world/Areas";
import { SkillPanelHost } from "./eone/game/module/skill/SkillPanelHost";
import { SkillUI } from "./eone/game/module/skill/SkillUI";
import { ultimateDef } from "./data/Ultimates";
import type { Monster } from "./game/actors/Monster";
import { groundY, setChunkStamp, setHeightHook, spawnWorldPoint } from "./world/WorldGen";
import { IsletRegistry, SpiritBridgeRegistry, TerraceRegistry, ThunderPassRegistry } from "./world/TerrainStamps";
import { BRIDGE_LAYOUT, ISLET_LAYOUT, TERRACE_LAYOUT, THUNDER_PASS_LAYOUT } from "./data/Terrain";
import { setSpiritBridgeNight } from "./world/ChunkRenderer";
import { TownRegistry } from "./world/Towns";
import { LockStampRegistry, outerRadius } from "./world/LockStamps";

/** 每帧 dt 的上限（秒）：卡顿或切后台回来时不让单位一步跨太远 */
const MAX_DT = 0.05;
/** 寻路每帧的时间预算（毫秒） */
const PATH_BUDGET_MS = 3;

export class Game {
    private nav = new NavGrid();
    private paths = new PathService(this.nav, PATH_BUDGET_MS);
    private spawns = new SpawnRegistry();
    private clock = new GameClock();
    /** 全局时间缩放（顿帧、子弹时间）。三种 dt 的分工见实现计划 §3.1 第 11 条 */
    private timeScale = new TimeScale();
    private progression = new Progression();
    private xpRewards: XpRewards;
    /** 战斗规则接线（批次 B）：箭伤、无敌判断、即将命中、升级后的主角属性、射箭事件 */
    private rules: CombatRules;
    /** 背包和装备栏（2.2）：装备、素材袋 */
    private inventory = new Inventory();
    /** 金币（素材在 inventory） */
    private wallet = new Wallet();
    /**
     * 天赋（5.5，存档 "talents"）：加点、重置、静态属性加成。在字段里就创建（不等 bosses）：
     * CombatRules 构造时就会调 playerStatsNow，那时 talents 必须已经有值。首杀查询用闭包，用的时候 bosses 已建好
     */
    private talents = new Talents(this.progression, id => this.bosses.records.defeated(id));
    /** 主角当前属性：按等级和身上的装备现算，再叠加天赋的静态加成（2.2、5.5；读档后、升级、换装、加点时各系统 refresh 都调它） */
    private playerStatsNow = () => applyTalentBonus(
        recalc(this.progression.level, this.inventory.equippedItems()),
        talentStatBonus(this.talents));
    /** 砍树等世界改动的存档和过期（2.5） */
    private worldEdits: WorldEdits;
    /** 元素箭和首领改格子（3.2 的 CellActions，批次 C 接线）：带 WorldEdits，烧灌木 30 分钟长回、藤蔓墙永久 */
    private cellActions: CellActions;
    /** 首领临时藤蔓墙（5.9 古藤之母）：格子 "gx,gz" → 原类型。烧掉、收回时恢复，不进存档 */
    private bossWalls = new Map<string, { gx: number; gz: number; before: number }>();
    /** 局部浓雾（5.11）：风箭吹散、首领后散去 */
    private fogZones: FogZones;
    /** 机关（5.11）：风车气流、上升气流、雷石、避雷针、冰封急流 */
    private mechanisms: Mechanisms;
    /** 急流冲力（复用，不 new） */
    private tmpFlow = { x: 0, z: 0 };
    private unregisterFog: (() => void) | null = null;
    /** 神龛（5.12）：激活后灵息上限 +20 */
    private shrines: Shrines;
    /** 锁点奖励（5.12）：宝箱、紫装、剧情碎片、符文 */
    private spotRewards: SpotRewards;
    /** 生存循环（1.7）：生命上限随等级、脱战回血、药瓶、死亡和复活、遗落标记 */
    private life: PlayerLife;
    private deathMarkerView: DeathMarkerView;
    /** 音频（1.9）和事件 → 音效（批次 C） */
    private audio: AudioSystem;
    private sfx: SfxRouter;
    /** 音乐（4.10）：流式播放、交叉淡入、战斗层、夜晚效果；路由决定现在放什么 */
    private music: Music;
    private musicRouter: MusicRouter;
    /** 受击方向（1.8）。状态区、技能盘在 FGUI 主界面（eone/game/module/mainhud/MainHudUI） */
    private hitDir: HitDirection;
    private loot: Loot;
    private lootView: LootBeams;
    private hitFeedback: HitFeedback;
    private damageText: DamageText;
    private saves = new SaveManager(SEED);
    private autoSave: AutoSave;
    /** 存档状态 → 玩家提示（2.4 集成说明第 3 条） */
    private saveNotices: SaveNotices;
    private weather: Weather;
    /** 昼夜（4.1）：时段光照、太阳和月光、夜晚柔光、夜晚怪物 +15%、黄昏暴击 +5% */
    private dayNight: DayNight;
    /** 天气状态（4.2）：按区域 + 时间段确定性抽取，不存档 */
    private weatherState: WeatherState;
    /** 资源点（4.3，存档 "resources"）：草药、矿脉、宝箱、稀有素材点；画面由 ResourceRender 画 */
    private resources: Resources;
    private resourceRender: ResourceRender;
    /** 钓鱼（4.4）：抛竿、上钩、拉力条，单键完成；界面占操作提示的位置 */
    private fishing: Fishing;
    private fishingHud: FishingHud | null = null;
    /** 家园（4.5，存档 "home"）：建筑、营火休息、仓库、药瓶架、回家传送；画面和面板 */
    private home: Home<ItemInstance>;
    private homeRender: HomeRender;
    private homePanel: HomePanel;
    private homeCast: CastBar;
    /** 制作（4.6，存档 "crafting"）：工坊、营火配方；消耗品袋 */
    private crafting: Crafting;
    private craftPanel: CraftPanel;
    /** GM 面板的获取资源按钮（金币、素材、经验、装备等） */
    private gmGrants: GmGrants | null = null;
    /** 砍树得木材（阶段 4 补） */
    private chopWood: ChopWood | null = null;
    /** 坐骑（4.7，存档 "mounts"；5.13 加灵鹿、雪狼、灵鹤）：召唤、骑乘、下马；野生群和驯服；画面和驯服界面 */
    private mount: Mount;
    /** 野生群（5.13）：草原马、灵鹿、雪狼、灵鹤各一个，同一时间最多一个在驯服 */
    private tamings: Taming[] = [];
    private mountRenders: MountRender[] = [];
    private mountCast: CastBar;
    private tamingHud: TamingHud;
    private readonly tameMove = { x: 0, z: 0, k: 1 };
    /** 读档后同步天气时为 true：这次变化不出提示 */
    private weatherSilent = false;
    private chunks: ChunkManager;
    private monsters: MonsterManager;
    private particles: ParticlePool;
    private arrows: ArrowManager;
    private rocks: RockManager;
    /** 元素状态（3.4）：风蚀、燃烧。箭命中叠层，每帧按玩法时间结算 */
    private status: ElementStatus;
    private minimap: Minimap;
    private banner: AreaBanner;
    /** 提示（2.7a）：右上"事件"卡片、左侧"拾取"列表；替换了 AreaBanner.hint */
    private toast: Toast;
    /** UI 图片预加载（2.7a）；没加载完或缺图时面板画纯色块 */
    private uiAssets: UiAssets;
    /** 背包面板、角色面板（2.7b）。打开时暂停玩法、屏蔽游戏输入 */
    /** FGUI 界面（背包、角色）开着的个数；和旧面板的 Panel.anyOpen 一起决定暂停、挡输入 */
    private fguiOpen = 0;
    /** 说明面板：操作、当前建议、消息记录；只从主界面"说明"按钮打开 */
    private helpPanel: HelpPanel;
    /** 消息记录：事件卡片、操作提示、重大横幅、地名横幅都记进来（不存档） */
    private messageLog = new MessageLog();
    /** 游戏启动后的真实秒数（消息记录的时间） */
    private uptime = 0;
    /** 当前建议（任务以外该去哪、干什么）：每秒重算一次 */
    private advice: AdviceState | null = null;
    /** 对话面板（3.7）：靠近 NPC 按 E 打开，打开时暂停玩法 */
    private dlg: DialogHost;
    /** 看过的对话（3.7，存档键 "dialogs"） */
    private seenDialogs = new SeenDialogs();
    /** NPC（3.7）：场景里 NpcPoint 摆的 */
    private npcs: NpcManager;
    /** 世界能力和元素（3.3，存档键 "abilities"）：首领首杀授予；主角的移动、寻路、元素切换用的时候现读 */
    private abilities: Abilities;
    /** 灵视（5.2）：V 键开关，开着时每秒 5 灵息，灵桥和灵门可走。不存档，读档默认关 */
    private spiritSight = new SpiritSight();
    /** 符文（5.6b）：获得和装备；SkillSystem.runes 读它 */
    private runes = new Runes();
    /** 台地（5.10）：高度钩子和小地图共用；5.18 摆进场景后才有内容 */
    private terraces!: TerraceRegistry;
    /** 铺了灵桥的块坐标（5.10），成对存放；昼夜切换时重建 */
    private bridgeChunks: readonly number[] = [];
    /** 大招（5.7）：能量满、10 级以上才能放。效果落地（冲刺、落雷、冻结）等 5.3 的状态系统接 */
    private ultimate: Ultimate;
    /** 大招效果（5.7 接线）：箭雨、落雷、冲刺、冻结按时间推进 */
    private ultEffects: UltimateEffects;
    /** 环境元素的调用点（5.3 接线）：水里湿 */
    private envElements: EnvElements;
    /** 花粉致盲剩余秒数（5.8）：> 0 时 weather.sightMul 是缩小后的视野 */
    private blindLeft = 0;
    /** 锁点（3.3，存档键 "lockSpots"）：第一次走到时发 reachSpot */
    private lockSpots: LockSpots;
    /** 首领（3.6，存档键 "bosses"）：巢穴、阶段、技能、首杀和复活计时 */
    private bosses: BossController;
    /** 任务（3.8，存档键 "quests"）：只听事件推进 */
    private quests: QuestManager;
    /** 主界面的任务栏状态和点击挡板（3.14，ui/HudModel）；画面在 FGUI 主界面 */
    private hudModel: HudModel | null = null;
    /** 任务指引（3.16）：追踪任务的目标位置和距离、NPC 头顶感叹号。不做一键前往（计划修订 #105） */
    private guide: QuestGuide;
    /** 首领血条（3.14）：顶部中间，打首领时出现 */
    private bossBar: BossBar;
    /** 探索（3.9a）：小地名点亮（存档 "explore"）、锁点看见和问号（存档 "lockSeen"） */
    private discovery: PlaceDiscovery;
    private spotSight: SpotSight;
    /** 锁点外圈提示：走到水圈、密灌木圈等旁边时说明为什么过不去 */
    private sealHint: SealHint;
    /** 风铃石（3.9b，存档 "waystones"）：激活、传送读条、复活点、补药瓶 */
    private waystones: Waystones;
    /** 风铃石的模型（石柱 + 晶石，激活后发青光） */
    private waystoneRender: WaystoneRender;
    /** 风车顶的宝箱（存档 "windmill"）：风箭射风车放下吊篮，按 E 开箱拿蓝色饰品；场景里没有这个锁点时为 null */
    private windmill: Windmill | null = null;
    private windmillRender: WindmillRender | null = null;
    /** 场景迷雾：没点亮的小地名格子在 3D 场景里有雾（电脑后期处理，手机雾墙） */
    private exploreFog: ExploreFog | null = null;
    /** 新手引导（3.10，存档 "tutorial"）和它的三种提示界面：操作提示、重大横幅、传送读条 */
    private tutorial: TutorialManager;
    private hint: Hint;
    private major: MajorBanner;
    private castBar: CastBar;
    /** 当前对话的 NPC id（dialogAction 事件用） */
    private dlgNpcId = "";
    private player: Player;
    private pathDraw: PathDebugDraw;
    private navigator: PlayerNavigator;
    private hud: Hud;
    private hurtFlash: HurtFlash;
    private touch: TouchControls | null = null;
    private input: InputMap;
    private debugPanel: RenderDebugPanel | null = null;
    private cameraRig: CameraRig;
    private chop: ChopController;
    private combat: PlayerCombat;
    private travel: DebugTravel;
    private movement: PlayerMovement;
    private playerInput: PlayerInput;
    private cellEdits: CellEdits;
    private unregisterTime: () => void = () => { };
    private unregisterSkip: () => void = () => { };
    private unregisterAccount: () => void = () => { };
    private unregisterArea: () => void = () => { };
    private unregisterDayNight: () => void = () => { };
    private unregisterWindmill: () => void = () => { };
    /** 交互键现在会做什么（start 里建好；每帧的靠近提示也读它） */
    private interactNow: () => string = () => "none";
    /** 靠近提示的输入（复用对象） */
    private promptIn: InteractPromptInput = { action: "none" };
    /** 跳过时间开关是否开着（计划修订 #93 ④） */
    private skipTimeOn: () => boolean = () => false;
    private unregisterQuality: () => void = () => { };
    /** start 完成前为 false（还在等 shader 加载） */
    private ready = false;
    /** 已经 destroy：start 里每个 await 之后检查，加载期间被销毁时不再创建系统、注册监听和定时器 */
    private destroyed = false;

    constructor(private scene3D: Laya.Scene3D, private camera: Laya.Camera) { }

    /** 创建全部系统。创建顺序和拆分前的 Main.onStart 一致（场景节点、舞台节点、舞台事件的先后都不变） */
    async start() {
        const scene = this.scene3D, camera = this.camera;
        // 音频越早越好：构造时只挂手势监听（第一次触摸 / 点击时解锁），不出声（1.9 集成说明）
        // 没有 WebAudio（LayaNative 的 Android APK）时用 audio 元素播放预先导出的 MP3（tools/gen/sfx_mp3.py）
        this.audio = new AudioSystem(SFX_LIST, {
            fallback: { url: d => d.source.kind === "synth" ? Laya.URL.formatURL(`${SFX_FILE_DIR}${d.id}.mp3`) : null },
        });
        // 画质档位（1.10a）：各同屏上限按档位取值；这里立即检测并注册 DEBUG 读数
        this.unregisterQuality = quality.init();
        this.sfx = new SfxRouter(this.audio);
        // 音乐（4.10）：自己监听手势解锁；文件缺失时每首只警告一次
        this.music = new Music(MUSIC_LIST, this.audio, { resolveUrl: p => Laya.URL.formatURL(p) });
        // 雾和背景同色，远处的块在雾中淡入，看不到加载边界。
        // 雾色、雾距离、环境光每帧由 Weather 按主角所在的地貌设置
        camera.clearFlag = Laya.CameraClearFlags.SolidColor;
        this.weather = new Weather(scene, camera);
        // 昼夜（4.1）：光照系数乘在天气的地貌目标值上；平行光改由时钟驱动（东升西落、夜晚月光）
        this.dayNight = new DayNight(this.clock);
        this.weather.lighting = this.dayNight.lighting;
        const sunNode = scene.getChildByName("Direction Light") as Laya.Sprite3D;
        const sun = sunNode ? sunNode.getComponent(Laya.DirectionLightCom) : null;
        if (sunNode && sun) this.dayNight.attachSun(sunNode, sun);
        else console.warn("DayNight: 找不到 Direction Light，没有太阳旋转和月光");
        this.dayNight.attachGlow(scene);
        this.dayNight.onPeriodChanged = (period, prev) => {
            // 灵桥白天残段、夜晚完整（5.10）：进出夜晚时重建铺了灵桥的块（没加载的块 rebuild 直接跳过）
            // 读档后的第一次回调 prev 是 null：块是按读档前的 7:00（白天）预热的，现在是夜晚就也要重建（复核建议 6）
            if (prev === null ? period === "night" : (period === "night") !== (prev === "night"))
                for (let i = 0; i < this.bridgeChunks.length; i += 2) this.chunks.rebuild(this.bridgeChunks[i], this.bridgeChunks[i + 1]);
            events.emit("timeOfDay", { period, prev });
        };
        // 天气状态（4.2）：粒子、能见度、环境光按当前天气；切换 20 秒过渡
        this.weatherState = new WeatherState(this.clock);
        this.weather.state = this.weatherState;
        this.weatherState.onWeatherChanged = (id, prev, areaKey) => events.emit("weatherChanged", { id, prev, areaKey });
        camera.farPlane = 200;
        // 多重采样抗锯齿：不开的话模型边缘和小细节是一格格的锯齿。
        // 手机上关掉：多一个全屏的多重采样缓冲和一次解析，叶子的 alpha 裁切在多重采样下也更费
        camera.msaa = !Laya.Browser.onMobile;

        // 水面 shader 是资源文件，要先加载，否则水面材质会退回默认 shader
        await loadWaterShader();
        if (this.destroyed) return;

        const worldRoot = new Laya.Sprite3D("World");
        scene.addChild(worldRoot);
        // 聚落印章（3.7）：要在生成任何块之前注入。钩子只读 registry，之后不要再改它，否则同一块两次生成结果会不同
        const towns = new TownRegistry();
        TownCollector.collectTowns(scene, towns);
        // 锁点印章（3.3）：先聚落后锁点，同样要在生成任何块之前注入
        const locks = new LockStampRegistry();
        LockSpotCollector.collect(scene, locks);
        // 台地和灵桥（5.10）：高度钩子和印章都要在生成任何块之前注入。
        // 5.18 集成：读 data/Terrain 的 TERRACE_LAYOUT、BRIDGE_LAYOUT 登记（和 tools/lockAudit 的 buildTerrain 同一顺序）：
        // 1. 台地（登记时按原地面判定，不合格的不登记）；2. 高度钩子 [台地, 锁点深谷]（深谷圈、深谷水圈压低地面，滑翔锁）；
        // 3. 灵桥要按铺桥前的格子和地面高度判定：用一份临时 NavGrid（印章 [聚落, 锁点, 台地坡环]）读格子，
        //    不用 this.nav（会缓存没铺灵桥的块）；4. 换成完整的印章 [聚落, 锁点, 台地坡环, 灵桥]
        const terraces = new TerraceRegistry();
        for (const t of TERRACE_LAYOUT) {
            const r = terraces.add(t);
            if (!r.ok) console.warn(`[Game] 台地 ${t.id} 不合格，没有登记：${r.errors.join("；")}`);
        }
        // 小岛（5.18 任务 3，月光灵桥分段）：在台地之后、灵桥之前，灵桥登记时要看到小岛
        const islets = new IsletRegistry();
        for (const t of ISLET_LAYOUT) islets.add(t);
        // 雷门通道（5.18 断云崖捷径）：在小岛之后、灵桥之前；门由机关表的雷石打开
        const passes = new ThunderPassRegistry();
        for (const t of THUNDER_PASS_LAYOUT) passes.add(t);
        const bridges = new SpiritBridgeRegistry();
        setHeightHook([terraces.hook, islets.hook, passes.hook, locks.heightHook]);
        setChunkStamp([towns.stamp, locks.stamp, terraces.stamp, islets.stamp, passes.stamp]);
        {
            const probe = new NavGrid();
            for (const b of BRIDGE_LAYOUT) {
                const r = bridges.add(b, (gx, gz) => probe.kind(gx, gz), groundY);
                if (!r.ok) console.warn(`[Game] 灵桥 ${b.id} 不合格，没有登记：${r.errors.join("；")}`);
            }
        }
        setChunkStamp([towns.stamp, locks.stamp, terraces.stamp, islets.stamp, passes.stamp, bridges.stamp]);
        // 灵桥白天只露两端残段、夜晚完整（5.10，只影响画面；可走只看灵视开关）
        setSpiritBridgeNight(() => this.clock.phase === "night");
        this.terraces = terraces;
        this.bridgeChunks = bridges.chunks;
        this.chunks = new ChunkManager(worldRoot, this.nav);
        SpawnCollector.collect(scene, this.spawns);
        // 首领巢穴（3.6）：巢穴附近的怪物等级取区域上限，要在创建 MonsterManager 和块预热之前登记
        const lairs = BossCollector.collect(scene);
        for (const l of lairs) setBossLair(l.x, l.z);
        // 能力（3.3）：要在第一次发 bossKilled 之前创建。首杀奖励查 data/Bosses
        this.abilities = new Abilities(bossId => BOSSES[bossId]?.reward ?? null);
        this.lockSpots = new LockSpots(locks.all);
        // 怪物等级按刷怪点所在区域（3.1）；精英不加等级，掉落读到的 level 就是区域等级
        this.monsters = new MonsterManager(scene, this.nav, this.paths, this.spawns, undefined, areaLevelAt);
        this.monsters.randomExclude = inHomeArea;   // 家园圈里不刷野外随机怪（4.5，设计 13 §9）
        // 新怪物行为（5.8）：灵视、白天、定身和拖拽主角由组装根注入；夜晚和雷暴决定水鬼、雷鸟刷不刷
        this.monsters.behaviorEnv = {
            spiritSightOn: () => this.spiritSight.active,
            isDay: () => this.clock.phase !== "night",
            rootPlayer: t => this.player.root(t),
            pullPlayer: (dx, dz) => this.player.pull(dx, dz),
            playerPos: () => this.player.pos,
            // 水蛙吐水（5.8）：主角湿 seconds 秒，到时由 envElements 去掉（以前 applyEnv 之后没人 clearEnv，会一直湿）
            markWet: (_mark, seconds) => this.envElements.wetPlayer(seconds),
            // 花妖花粉（5.8）：视野（雾）缩到 fovMul 倍 seconds 秒；不叠加，取更长的剩余时间
            narrowVision: (fovMul, seconds) => {
                if (seconds > this.blindLeft) this.blindLeft = seconds;
                this.weather.sightMul = fovMul;
            },
        };
        this.monsters.nightNow = () => this.clock.phase === "night";
        this.monsters.stormNow = () => this.weatherState.id === "storm";
        this.particles = new ParticlePool(scene, camera);
        // 元素状态（3.4）：箭命中时叠层。用 wrap 包一层，扣血仍由 MonsterManager 做，不要在 damage 里再调 onHit（会叠两次）
        this.status = new ElementStatus(this.monsters);
        // 雷暴天雷箭命中 20% 引落雷，额外 300% 雷伤（设计 07 §4.1，5.11 接线）。只对怪物、只对箭本身的命中（附带伤害 elementStacks = 0 不算）
        const arrowHits = this.status.wrap(this.monsters);
        const boltRng = new SeededRng(SEED + 5111);
        this.arrows = new ArrowManager(scene, this.nav, {
            get targets() { return arrowHits.targets; },
            damage: (t, amount, hit) => {
                arrowHits.damage(t as Monster, amount, hit);
                if (!hit || hit.element !== "thunder" || !(hit.elementStacks! > 0) || t.dead) return;
                if ((t as { stats?: unknown }).stats === undefined) return;   // 矿脉、机关这类只给箭的目标不引雷
                if (!stormBoltRoll(this.weatherState.id, hit.element, boltRng.next())) return;
                this.status.strike(t as Monster, STORM_BOLT_MUL, "thunder");
                this.boltFx(t.pos.x, t.pos.z);
            },
        }, this.particles);
        // 冰雷元素和反应（5.3）：雷弹射的随机数、雷暴天（雷云 10 秒）、火旋前进方向（主角朝向）、雷箭射水面导电
        const statusRng = new SeededRng(SEED + 5303);
        this.status.rng = () => statusRng.next();
        this.status.storm = () => this.weatherState.id === "storm";
        const facing = { x: 0, z: 1 };
        this.status.facing = () => { const h = this.player.heading; facing.x = Math.sin(h); facing.z = Math.cos(h); return facing; };
        this.arrows.onWaterConduct = (x, z) => this.status.conduct(x, z);
        this.rocks = new RockManager(scene, this.nav, this.particles);
        // 怪物扔石头（1.4）：伤害和落点预警圈交给石头
        this.monsters.rocks = this.rocks;
        this.minimap = new Minimap(this.nav, this.spawns.all);
        this.minimap.terraces = this.terraces;   // 台地平顶在小地图上的颜色（5.10）
        this.banner = new AreaBanner();
        this.toast = new Toast();
        this.uiAssets = new UiAssets();
        this.uiAssets.preload();
        // 块加载、卸载：刷怪；资源点（4.3，在块预热之前创建）
        this.chunks.onChunkLoaded = (cx, cz) => { this.monsters.spawnForChunk(cx, cz); if (this.resources) this.resources.loadChunk(cx, cz); };
        this.chunks.onChunkUnloaded = (cx, cz) => { this.monsters.despawnForChunk(cx, cz); if (this.resources) this.resources.unloadChunk(cx, cz); };

        // 出生在大区 (0,0) 的主干道交汇处
        const spawn = spawnWorldPoint();
        this.player = new Player(scene, { x: spawn.x, z: spawn.z }, this.nav);
        // 环境元素"湿"（5.3 集成说明）：怪物站在水格上、主角在水里或被水蛙吐中时湿（雷伤 +30%、火伤 −50%）
        this.envElements = new EnvElements(this.status, () => this.monsters.targets,
            (x, z) => this.nav.kind(Math.floor(x / CELL), Math.floor(z / CELL)) === Cell.Water,
            this.player, () => this.player.inWater);
        // 主角的 WASD 移动和寻路带能力（游泳等，计划修订 #98 ③）；怪物不带。
        // 灵视（5.2）：能力位里的 spiritSight 表示"已获得"，可走只看开关（批次 B 复核退回 1）：
        // 先去掉已获得的那一位，开着灵视时再加上。没获得时 V 键打不开（见 spiritSight 的 bind）
        // 5.13：骑灵鹤时加游泳位（没有游泳能力也能掠水），其他坐骑和步行原样
        const baseAbilities = () => (this.abilities.mask() & ~ABILITY_BITS.spiritSight) | (this.spiritSight.active ? ABILITY_BITS.spiritSight : 0);
        this.player.abilities = () => mountAbilityMask(this.mount.ridingDef, baseAbilities(), false);
        this.spiritSight.setStamina(this.player.stamina);
        // 5.1：下雨时攀爬灵息消耗 ×1.5。和音乐用同一个下雨判定（雨、雷暴都算雨）
        this.player.raining = () => this.weatherState.id === "rain" || this.weatherState.id === "storm";
        // 资源点（4.3）：要在块预热之前创建（预热时 onChunkLoaded 会加载资源点）；掉落用闭包延迟取 this.loot
        this.resources = new Resources({
            clock: this.clock, materials: this.inventory, weatherAt: (x, z) => this.weatherState.current(x, z),
            arrows: this.monsters, drop: (r, x, z) => { this.loot.dropResult(r, x, z); },
            playerLevel: () => this.progression.level, rarePoints: ResourceCollector.collect(scene),
            // 聚落圈和锁点印章的外圈（再留 4 米）里不出资源点（4.3 复核必须修改 2）
            exclude: (x, z) => towns.all.some(t => (t.x - x) ** 2 + (t.z - z) ** 2 <= t.radius * t.radius)
                || locks.all.some(l => { const r = outerRadius(l) + 4; return (l.x - x) ** 2 + (l.z - z) ** 2 <= r * r; }),
        });
        this.resourceRender = new ResourceRender(scene);
        // 钓鱼（4.4）：战斗中、对话或面板开着、暂停时不能钓（闭包运行时才取 life、dlg）
        this.fishing = new Fishing({
            pos: this.player.pos, kindAt: (gx, gz) => this.nav.kind(gx, gz), clock: this.clock, materials: this.inventory,
            seed: SEED + 4404, weatherAt: (x, z) => this.weatherState.current(x, z),
            inCombat: () => !this.life.outOfCombat,
            blocked: () => (!!this.dlg && this.dlg.open) || this.anyPanelOpen || this.timeScale.paused,
        });
        // 坐骑（4.7；5.13 加灵鹿、雪狼、灵鹤）：战斗、倒地、钓鱼、驯服用闭包现读（life、taming 后面才建）
        this.mount = new Mount({
            pos: this.player.pos, kindAt: (gx, gz) => this.nav.kind(gx, gz), inCombat: () => !this.life.outOfCombat,
            busy: () => this.player.dead || this.life.downed || this.fishing.active || !!this.taming,
            // 5.13：雪地、地面高度、灵息、东域外海。雪下宝物的位置还没有数据源（见 docs/进度/5.D-接线.md）
            snowAt: snowAtCell, groundAt: groundY, stamina: this.player.stamina,
            outerSea: (x, z) => isEastOuterSea(x, z, this.nav.kind(Math.floor(x / CELL), Math.floor(z / CELL))),
            treasures: () => [],
        });
        // 5.1：骑乘时状态机走 ride 分支（不进水、不攀爬、不坠落）；和 PlayerCombat.riding 同源
        this.player.riding = () => this.mount.riding || !!this.taming;
        // 5.13：四种坐骑各一群（位置在 data/Mounts 的 def.herd，5.18 挪进场景时改数据）。
        // 草原马是第一只，1 级马厩就能养，full 不影响它
        for (const def of [HORSE, DEER, WOLF, CRANE]) {
            const d = def;
            this.tamings.push(new Taming({
                pos: this.player.pos, center: d.herd, def: d,
                walkable: (x, z) => this.nav.walkableWorld(x, z), stamina: this.player.stamina, inCombat: () => !this.life.outOfCombat,
                unlocked: () => this.bosses.records.defeated(d.boss), hasStable: () => this.home.level("stable") > 0,
                owned: () => this.mount.has(d.id),
                full: () => !this.mount.canOwnMore(this.home.level("stable")),
                busy: () => this.mount.riding || this.mount.summoning || this.player.dead || this.life.downed || this.fishing.active || this.anyPanelOpen,
                seed: SEED + 5130 + this.tamings.length,
            }));
            this.mountRenders.push(new MountRender(scene, d));
        }
        this.chunks.warmUp(this.player.pos.x, this.player.pos.z);
        // 先按出生点的地貌和时段设好雾和环境光（不做时间过渡）
        this.dayNight.update(this.player.pos.x, this.player.centerY, this.player.pos.z);
        this.weatherState.update(this.player.pos.x, this.player.pos.z);
        this.weather.update(0, this.player.pos.x, this.player.pos.z);
        this.exploreFog?.update(0, this.player.pos.x, this.player.pos.z);

        this.pathDraw = new PathDebugDraw(scene);
        this.navigator = new PlayerNavigator(scene, this.player, this.paths);
        // 5.13：点地寻路按坐骑规划（灵鹤加游泳位，其他坐骑去掉游泳、攀爬位，不往会下马的地方规划）。
        // 格子代价（mountPathCost）要 PathFinder 支持才能接，见 docs/进度/5.D-接线.md
        this.navigator.pathAbilities = () => mountAbilityMask(this.mount.ridingDef, baseAbilities(), true);
        // 砍树不创建任何节点，提前创建是因为 HUD 要读砍树计数
        this.chop = new ChopController(this.nav, this.player, this.navigator);
        this.hud = new Hud({
            player: this.player, banner: this.banner, weather: this.weather, chunks: this.chunks, nav: this.nav,
            chop: this.chop, spawns: this.spawns, monsters: this.monsters, arrows: this.arrows, rocks: this.rocks,
            particles: this.particles, paths: this.paths,
        });
        this.hurtFlash = new HurtFlash();
        // 命中反馈（1.3）：顿帧、震屏、伤害数字。CameraRig 构造不建节点，提前创建没有副作用。
        // 伤害数字的图层在闪红之后、触屏按钮和 DEBUG 面板之前创建：数字盖住闪红，按钮盖住数字
        this.cameraRig = new CameraRig(camera);
        this.hitFeedback = new HitFeedback({ time: this.timeScale, camera: this.cameraRig, playerPos: this.player.pos });
        this.damageText = new DamageText(camera, this.hitFeedback);
        // 受击闪白和击退（1.4 的 HitReactor）
        this.hitFeedback.findReactor = e => this.monsters.reactorFor(e);

        // 输入：手机上先建触屏控件（摇杆停在 DEBUG 面板上面，面板区域不响应）；电脑上 InputMap 监听鼠标左右键。键位表在 data/Input
        // 点 DEBUG 面板、主界面的任务栏和按钮时不寻路、不射击（这些创建得晚，闭包运行时才取）
        // 大地图界面（WorldMapUI）带遮罩盖在主界面上面：点在地图上交给地图（不被下面的主界面按钮挡住），其他地方不寻路
        const blocked = (x: number, y: number) => {
            if (this.debugPanel && this.debugPanel.hitTestPoint(x, y)) return true;
            if (this.minimap.bigContains(x, y)) return false;
            if (this.minimap.isBig) return true;   // 大地图开着：遮罩盖住了世界和主界面
            return (!!this.hudModel && this.hudModel.hitTest(x, y))
                || (!!this.dlg && this.dlg.promptHit(x, y));   // 靠近提示框（手机上可点，点它不寻路）
        };
        // 触屏按钮的画面由 FGUI 主界面画，TouchControls 只管手指（showButtons = false）
        if (Laya.Browser.onMobile) this.touch = new TouchControls(blocked, RenderDebugPanel.reservedHeight(), false);
        // 大地图开着（遮罩盖住整个屏幕）：手机按钮和摇杆不响应，轻点照常交给地图寻路
        if (this.touch) this.touch.covered = () => this.minimap.isBig;
        // 事件卡片的位置由任务栏决定（3.14b：排在任务栏下面，任务栏自己监听 RESIZE 并回调 onEventArea）
        this.input = new InputMap(INPUT_BINDINGS, this.touch);
        // 触屏笔记本（1.11，规则 A）：第一次手指触摸时提示操作方式
        this.input.onFirstTouch = () => this.toast.event("检测到触屏：轻点地面寻路、点树砍树");
        this.debugPanel = RenderDebugPanel.create(this.chunks, camera, this.weather, this.input);

        // 玩法控制器
        this.combat = new PlayerCombat(this.player, this.monsters, this.arrows, this.navigator);
        // 大招（5.7）：复用 PlayerCombat 里的能量累计器（命中、受击、极限闪避已经在那里加能量）
        this.ultimate = new Ultimate(this.combat.energy, this.progression);
        // 骑乘普攻 ×0.7，不能蓄力、技能、翻滚（4.7）；驯服中同样不能翻滚、放技能（普攻在帧循环里整个跳过）
        this.combat.riding = () => this.mount.riding || !!this.taming;
        this.travel = new DebugTravel(this.player, this.navigator);
        this.movement = new PlayerMovement(this.player, this.input, this.cameraRig, this.navigator);
        // 暴风雪移速（4.2）× 风行（5.6a）
        // 天气倍数只在 p.speed 那一处乘（带雪狼暴风雪免疫），这里只乘技能倍数（3dd4949 复核退回 1）
        this.movement.speedMul = () => this.combat.skills.moveSpeedMul;
        this.movement.sprintParams = () => this.mount.sprint();   // 骑马冲刺 ×1.4、每秒 8 灵息（4.7）
        this.playerInput = new PlayerInput(this.input, this.cameraRig, this.navigator, this.chop, this.combat,
            this.travel, this.minimap, blocked);
        // 砍树目标在另外寻路、直接移动、开始拉弓时清空（和原来的清空时机一样）
        this.navigator.onWalk = () => this.chop.cancel();
        this.movement.onManualMove = () => this.chop.cancel();
        this.combat.onAttack = () => this.chop.cancel();
        // 子弹时间（1.2 的极限闪避）
        this.combat.time = this.timeScale;
        // 技能（3.5）：槽位按等级开放，冷却受冷却缩减影响，两者都在用的时候现读。冷却在 combat.update(gdt) 里推进
        this.combat.level = () => this.progression.level;
        this.combat.cdr = () => this.playerStatsNow().cdr;
        this.input.bind("skill1", this, () => this.combat.castSkill(0));
        this.input.bind("skill2", this, () => this.combat.castSkill(1));
        this.input.bind("skill3", this, () => this.combat.castSkill(2));
        // 散射一次射 5 支，音效按释放算一次，不接每支箭的 onArrowFired
        this.combat.skills.onCast = () => this.audio.play("arrowRelease");
        // 技能（5.6a 接线）：脱战才能换，换完刷新面板并存档；风行翻滚不耗灵息；散射的多元素符文按已获得的元素
        this.combat.skills.inCombat = () => !this.life.outOfCombat;
        this.combat.skills.onLoadoutChanged = () => { this.refreshFguiPanels(); events.emit("saveRequested", { reason: "skill" }); };
        this.combat.skills.elementsOwned = () => this.abilities.list();
        this.player.setDodgeCostFree(() => this.combat.skills.dodgeFree);
        // 主角倒地时追击的怪全部放弃（1.10a）
        this.monsters.playerState = this.player;
        // 影分身吸引仇恨（5.6a 接线）
        this.monsters.lure = () => this.combat.skills.decoyPos;
        // 5.6b 符文接线：双影的第二个分身、绊索陷阱「诱饵」也吸引仇恨；后跃「迷雾」的烟雾里怪物看不见主角；
        // 鹰眼「洞察」显示 30 米内的隐身怪（隐藏宝箱在 SpotRewards 的 revealed）；风行「乘风」滑翔不耗灵息
        this.monsters.lures = add => {
            const s = this.combat.skills;
            const twin = s.decoyPosAt(1);
            if (twin) add(twin.x, twin.z, this.monsters.decoyLureRadius);
            const r = s.lureRadius;
            if (r > 0) for (let i = 0; i < s.trapSlots; i++) { const t = s.trapAt(i); if (t) add(t.x, t.z, r); }
        };
        this.monsters.playerHidden = () => this.combat.skills.inSmoke(this.player.pos.x, this.player.pos.z);
        this.monsters.revealRadius = () => this.combat.skills.insightRadius;
        this.player.glideFree = () => this.combat.skills.glideFree;
        // 战斗规则（批次 B）：箭伤 resolver、扑咬和石头的无敌判断、怪物前摇提醒主角、升级后更新怪物看到的主角属性
        this.rules = new CombatRules(this.player, this.monsters, this.combat, this.playerStatsNow);
        // 元素（3.4）：燃烧和火旋的伤害走同一套公式；风蚀的增伤算进箭伤
        this.status.resolver = this.rules.resolveElemental;
        this.rules.status = this.status;
        this.arrows.resolver = this.rules.resolveArrow;
        this.monsters.onWindup = t => this.rules.warnIncoming(t);
        // 昼夜对战斗（4.1）：夜晚普通怪攻击 +15%，黄昏主角暴击率 +5%（都现读时钟）
        this.monsters.monsterAtkMul = this.dayNight.monsterAtkMul;
        // 黄昏暴击（4.1）+ 鹰眼（5.6a）
        this.rules.critBonus = () => this.dayNight.critBonus() + this.combat.skills.critBonus;
        // 天气对战斗（4.2）：元素增伤加进增伤合计、雾天仇恨距离 ×0.6、雨天燃烧减半；暴风雪移速 −15%
        this.rules.weatherBonus = this.weatherState.weatherBonus;
        // 骑乘时仇恨距离再 ×0.7（4.7，设计 06 §4）
        this.monsters.aggroMul = () => this.weatherState.aggroMul() * (this.mount.riding ? MOUNT_AGGRO_MUL : 1);
        this.status.burnDurationMul = this.weatherState.burnDurationMul;
        // 大招效果（5.7 接线）：伤害走箭的公式（resolveArrow）和 status.wrap 过的 damage（叠层、反应、monsterHit 和箭一样）
        {
            const hitTarget = this.status.wrap(this.monsters);
            const muzzle = new Laya.Vector3();
            const hitShot = { charge: 0, perfect: false, pierce: 0, skillMul: 1, heavy: false, charged: false, crit: false, element: "none", elementStacks: 1 };
            const hitInfo = { amount: 0, crit: false, heavy: true, charged: false, dir: { x: 0, z: 0 }, element: "none", elementStacks: 0 };
            const ultRng = new SeededRng(SEED + 5707);
            const player = this.player, monsters = this.monsters;
            this.ultEffects = new UltimateEffects({
                get targets() { return monsters.targets; },
                get playerPos() { return player.pos; },
                get playerHeading() { return player.heading; },
                element: () => this.combat.element,
                storm: () => this.weatherState.id === "storm",
                fireArrow: (x, z, shot) => {
                    player.muzzle(muzzle);
                    this.arrows.fire(muzzle, x, groundY(x, z) + 0.3, z, null, shot);
                },
                hit: (t, mul, element, stacks, dx, dz) => {
                    const m = t as Monster;
                    hitShot.skillMul = mul; hitShot.element = element;
                    const r = this.rules.resolveArrow(m, hitShot);
                    hitInfo.amount = r.amount; hitInfo.crit = r.crit;
                    hitInfo.dir.x = dx; hitInfo.dir.z = dz;
                    hitInfo.element = element; hitInfo.elementStacks = stacks;
                    hitTarget.damage(m, r.amount, hitInfo);
                },
                canDash: () => player.canDash,
                dash: (dx, dz, dist, time, invuln) => player.requestLeap(dx, dz, dist, time, invuln, false),
                burn: t => this.status.applyBurn(t as Monster, "fire"),
                freeze: (t, d) => this.status.freeze(t as Monster, d),
                slow: (t, mul, d) => this.status.slowFor(t as Monster, mul, d),
                boltFx: (x, z) => {
                    const y = groundY(x, z);
                    this.particles.emit("glow", x, y + 1, z, 0, 0, 0, 0.25, 2.5);
                    for (let i = 0; i < 10; i++) this.particles.burst("spark", x, y + 0.5, z, 6, 0.35, 0.3, 3, 8);
                },
                pauseEnergy: on => { this.combat.energy.paused = on; },
            }, () => ultRng.next());
            // 技能的范围伤害（5.6a 接线）：和大招同一写法，但不算重击（不吃 3 米击退和重顿帧）；用自己的临时对象，不和大招共用
            const skillShot = { ...hitShot };
            const skillInfo = { ...hitInfo, heavy: false, dir: { x: 0, z: 0 } };
            const stamina = player.stamina;
            this.combat.skills.host = {
                get targets() { return monsters.targets; },
                hit: (t, mul, element, stacks, dx, dz) => {
                    const m = t as Monster;
                    skillShot.skillMul = mul; skillShot.element = element; skillShot.elementStacks = stacks;
                    const r = this.rules.resolveArrow(m, skillShot);
                    skillInfo.amount = r.amount; skillInfo.crit = r.crit;
                    skillInfo.dir.x = dx; skillInfo.dir.z = dz;
                    skillInfo.element = element; skillInfo.elementStacks = stacks;
                    hitTarget.damage(m, r.amount, skillInfo);
                },
                elementState: t => this.status.stateOf(t as Monster),
                consumeElement: t => this.status.consume(t as Monster),
                applyElement: (t, element, stacks) => this.status.onElementHit(t as Monster, element, stacks),
                restoreStamina: n => { stamina.value = Math.min(stamina.max, stamina.value + n); },
                fx: (kind, x, z) => this.skillFx(kind, x, z),
            };
        }
        // 5.4：再生词缀被燃烧阻止。按怪物 id 查燃烧剩余时间
        this.monsters.burning = id => {
            const s = this.status.stateOf({ id });
            return !!s && s.burnLeft > 0;
        };
        // 首领（3.6）：本体和召唤物通过 registerTarget 进 monsters.targets，箭、元素、命中反馈不用另接
        this.bosses = new BossController({
            scene, nav: this.nav, paths: this.paths, host: this.monsters, player: this.player, lairs,
            defender: () => this.monsters.defender,
        });
        this.bosses.hurtPlayer = (dmg, from) => this.rules.takeHit(dmg, from);   // 翻滚无敌时不扣血
        this.bosses.onWindup = t => this.rules.warnIncoming(t);                  // 极限闪避
        // 天赋（5.5）：实例在字段里创建（见 talents 字段注释）；这里给天赋面板接数据
        TalentHost.deps = {
            talents: this.talents,
            level: () => this.progression.level,
            realm: () => this.progression.realm,
            // 营火旁才能免费重置：野外篝火未实现，用家园营火（和制作台口径一致，见 craft 的 stationLevel）
            atCampfire: () => this.home.atHome(this.player.pos.x, this.player.pos.z) && this.home.level("campfire") >= 1,
        };
        // 符文（5.6b 接线）：首领首杀固定给、精英 5%（区域按死亡位置，rng 确定性）、锁点奖励（5.12 接线时接 grant）
        {
            const runes = this.runes;
            this.combat.skills.runes = runes;
            runes.inCombat = () => !this.life.outOfCombat;
            runes.onGranted = id => {
                const d = runeDef(id);
                this.toast.event(`获得符文：${d ? d.name : id}（按 U 装备）`);
                events.emit("saveRequested", { reason: "rune" });
            };
            runes.onChanged = () => { this.refreshFguiPanels(); events.emit("saveRequested", { reason: "rune" }); };
            events.on("bossKilled", this, e => { if (e.first) runes.grantBoss(e.bossId); });
            const runeRng = new SeededRng(SEED + 5606);
            events.on("monsterKilled", this, e => { if (e.elite) runes.rollElite(areaAt(e.pos.x, e.pos.z), runeRng.next()); });
            SkillPanelHost.deps = {
                skills: this.combat.skills, level: () => this.progression.level, inCombat: () => !this.life.outOfCombat, runes,
            };
            // 升级：新技能解锁、第 3 槽开放，面板要刷新
            events.on("levelUp", this, () => this.refreshFguiPanels());
        }
        // 加点、重置后：天赋改了静态属性。CombatRules 缓存了主角属性（暴击、精通等），要重算；再刷新面板、请求保存
        events.on("talentChanged", this, () => {
            this.rules.refresh();
            this.refreshFguiPanels();
            events.emit("saveRequested", { reason: "talent" });
        });
        // 元素解锁按能力存档（设计 05：风箭、火箭由首领首杀授予）。获得能力时和读档后各刷新一次
        const syncElements = () => { this.combat.unlocked = new Set<string>(this.abilities.list()); this.combat.refreshElement(); };
        syncElements();
        events.on("abilityGained", this, e => {
            syncElements();
            const def = ABILITIES.find(a => a.id === e.ability);
            this.toast.event(`获得能力：${def ? def.name : e.ability}`);
        });
        // 掉落物（1.6）
        this.lootView = new LootBeams(scene);
        // 掉落（2.3）：金币进钱包，素材和装备进背包；背包满时装备留在地上并提示（Loot 已节流）
        this.loot = new Loot({
            player: this.player, gold: this.wallet, mats: this.inventory, items: this.inventory,
            allocUid: () => this.inventory.allocUid(), playerLevel: () => this.progression.level, view: this.lootView,
        });
        this.loot.onPickup = (id, count, source) => events.emit("itemGained", { id, count, source });
        // 风车顶的宝箱：风车立在锁点中心，箭靶挂在 MonsterManager（自动瞄准不选，要朝风车射）
        const millSpot = locks.all.find(l => l.id === WINDMILL_SPOT_ID);
        if (millSpot) {
            this.windmill = new Windmill({
                x: millSpot.x, z: millSpot.z, arrows: this.monsters,
                grant: () => {
                    if (this.inventory.full) { this.toast.pickupText("背包已满，先腾出位置再开宝箱"); return false; }
                    const level = Math.max(ITEM_LEVEL_MIN, Math.min(ITEM_LEVEL_MAX, this.progression.level));
                    const item = generateItem(new SeededRng(SEED + WINDMILL_REWARD_SALT), {
                        uid: this.inventory.allocUid(), level, quality: WINDMILL_REWARD.quality, slot: WINDMILL_REWARD.slot,
                    });
                    if (!this.inventory.addItem(item)) return false;
                    this.toast.pickup(item.templateId, itemName(item), 1);
                    this.toast.event(`宝箱打开了：得到 ${level} 级${QUALITIES[item.quality].name}${SLOTS[item.slot].name}「${itemName(item)}」，在背包里`);
                    events.emit("itemGained", { id: item.templateId, count: 1, source: "chest" });
                    return true;
                },
            });
            this.windmill.onStart = () => { this.toast.event("风车转起来了，吊篮正在放下"); events.emit("saveRequested", { reason: "windmill" }); };
            this.windmill.onLowered = () => this.toast.event("吊篮落地了：走过去按 E 打开宝箱");
            this.windmill.onHint = () => this.toast.event("风车纹丝不动：按 Q 切换到风箭再射");
            this.windmill.onOpened = () => events.emit("saveRequested", { reason: "windmill" });
            this.windmillRender = new WindmillRender(scene, this.windmill);
            // DEBUG 读数：风车状态、离宝箱多远、背包装备数（排查"开了宝箱背包里没有"）
            const mill = this.windmill;
            this.unregisterWindmill = registerReadout("风车宝箱", () => {
                const p = this.player.pos, d = Math.hypot(p.x - mill.chestX, p.z - mill.chestZ);
                return `${mill.state} 离宝箱 ${d.toFixed(1)} 米 能开 ${mill.canOpen(p.x, p.z)} 背包 ${this.inventory.count}/${this.inventory.capacity}`;
            });
        }
        this.loot.onInventoryFull = () => this.toast.pickupText("背包已满，装备留在地上");
        this.loot.onMaterialFull = id => this.toast.pickupText(`${materialDef(id)?.name ?? id}已满（上限 999），多出的已丢弃`);
        this.resources.onGathered = (id, n, lost) => {
            const name = materialDef(id)?.name ?? id;
            if (n > 0) { this.toast.pickup(id, name, n); events.emit("itemGained", { id, count: n, source: "gather" }); }
            if (lost > 0) this.toast.pickupText(`${name}已满（上限 999），多出的已丢弃`);
        };
        // 砍树得木材（设计 10 §2）：和采集一样进背包、出拾取提示、发 itemGained（收集任务计数）
        this.chopWood = new ChopWood({
            give: (id, n) => {
                const lost = this.inventory.addMaterial(id, n);
                const p = this.player.pos;
                if (this.resources.onGathered) this.resources.onGathered(id, n - lost, lost, "herb", p.x, p.z);   // 和采集同一套提示、itemGained（组装根的 onGathered 不看 kind）
            },
        });
        // 首领掉落（计划修订 #99）：控制器掷好结果，Loot 只负责生成掉落物
        this.bosses.onDrop = (_id, r, x, z) => { this.loot.dropResult(r, x, z); };
        // 生存循环（1.7）：死亡时取消寻路和砍树目标；复活在出生点，先同步建好周围的块（复活点可能离死亡地点很远）
        this.deathMarkerView = new DeathMarkerView(scene);
        // 风铃石（3.9b）：要在 PlayerLife 之前创建（复活点 respawnAt 用它）；战斗、倒地、补药用闭包延迟取 this.life
        this.waystones = new Waystones(WaystoneCollector.collect(scene), {
            pos: this.player.pos, inCombat: () => !this.life.outOfCombat,
            dead: () => this.player.dead || this.life.downed, refill: () => this.life.refillPotions(),
        });
        this.waystoneRender = new WaystoneRender(scene, this.waystones.markers);
        // 家园（4.5）：要在 PlayerLife 之前创建（药瓶上限、复活点）；补药、战斗、倒地、首领记录用闭包现读
        this.home = new Home<ItemInstance>({
            pos: this.player.pos, bag: this.inventory, wallet: this.wallet, clock: this.clock,
            refill: () => this.life.refillPotions(), inCombat: () => !this.life.outOfCombat,
            dead: () => this.player.dead || this.life.downed, bossDefeated: id => this.bosses.records.defeated(id),
            parseItem: raw => parseItem(raw).item, saveItem: serializeItem,
        });
        this.homeRender = new HomeRender(scene, this.home);
        this.life = new PlayerLife({
            player: this.player, wallet: this.wallet, spawn, view: this.deathMarkerView, stats: this.playerStatsNow,
            // 复活点：最近的已激活风铃石和家园里离死亡位置近的（计划修订 #66、4.5），都没有时出生点
            respawnAt: (x, z) => this.home.respawnAt(x, z, this.waystones.respawnAt(x, z)),
            potionBonus: () => this.home.potionBonus,   // 药瓶架：3 → 4 → 5 格
        });
        // 换装后重算属性（2.2）：攻击、怪物看到的防御、生命上限（按比例保留当前生命）
        // 背包、角色面板（2.7b）：ui 只认结构接口，物品规则和属性计算从这里注入
        const abilities = this.abilities;
        const itemRules: ItemRules = {
            mainStat: it => itemMainStat(it as ItemInstance),
            affixValue: a => affixEffectiveValue(a),
            stats: eq => recalc(this.progression.level, eq as ItemInstance[]),
        };
        // 背包、角色（FGUI 第一版，eone/game/module）：数据走 PanelHost.deps，和旧面板同一套结构接口
        PanelHost.deps = {
            inv: this.inventory, rules: itemRules, gold: this.wallet, stats: this.playerStatsNow,
            level: () => this.progression.level, touch: !!this.touch,
            // 能力墙（3.3）：每次刷新时现读
            abilities: { get entries() { return ABILITIES.map(a => ({ id: a.id, name: a.name, obtained: abilities.has(a.id), where: a.where })); } },
        };
        UIMgr.ins.initLoadingUI();
        // FGUI 根节点和旧面板同一层（ui/Layers：盖住 HUD 和触屏按钮）；initLoadingUI 加到舞台时 zOrder 是 0，会被 HUD 盖住
        fgui.GRoot.inst.displayObject.zOrder = UI_Z.panel;
        LogicMgr.ins.init();
        // 打开时：取消蓄力（不放箭）、寻路、砍树目标和点击缓冲，再暂停玩法、屏蔽游戏输入；关闭时恢复（同一时间只开一个面板）
        const syncPanels = () => { const open = this.anyPanelOpen; this.input.blocked = open; if (this.touch) this.touch.suspended = open; };
        const onPanelOpen = (key: string) => {
            this.combat.cancelCharge();
            this.navigator.cancel();
            this.chop.cancel();
            this.playerInput.reset();
            this.timeScale.pause(key);
            syncPanels();
        };
        PanelHost.onOpen = key => { Panel.closeAll(); this.fguiOpen++; onPanelOpen(key); };
        PanelHost.onClose = key => { this.fguiOpen = Math.max(0, this.fguiOpen - 1); this.timeScale.resume(key); syncPanels(); };
        // 制作（4.6）：制作台等级 = 家园建筑等级，只在家园范围内有效；药炉阶段 4 没有
        this.crafting = new Crafting({
            bag: this.inventory, wallet: this.wallet, playerLevel: () => this.progression.level,
            stationLevel: s => s === "furnace" || !this.home.atHome(this.player.pos.x, this.player.pos.z) ? 0 : this.home.level(s),
        });
        this.craftPanel = new CraftPanel({ assets: this.uiAssets, craft: this.crafting, gold: this.wallet });
        this.homePanel = new HomePanel({
            assets: this.uiAssets, home: this.home, bag: this.inventory, gold: this.wallet,
            cook: () => this.craftPanel.openFor("campfire"),
        });
        // 说明面板：当前建议和消息记录用闭包现读（advice 后面才建）
        this.helpPanel = new HelpPanel({
            assets: this.uiAssets, touch: !!this.touch, log: this.messageLog, now: () => this.uptime,
            advice: () => this.advice ? this.advice.list : [], adviceRevision: () => this.advice ? this.advice.revision : 0,
        });
        for (const panel of [this.homePanel.panel, this.craftPanel.panel, this.helpPanel.panel]) {
            // 旧面板打开时先关掉 FGUI 界面（同一时间只开一个面板）
            panel.onOpen = () => { this.closeFguiPanels(); onPanelOpen(panel.key); };
            panel.onClose = () => { this.timeScale.resume(panel.key); syncPanels(); };
        }
        this.input.bind("bag", this, () => this.toggleUI(FunID.BAG));
        this.input.bind("character", this, () => this.toggleUI(FunID.CHARACTER));
        this.input.bind("talent", this, () => this.toggleUI(FunID.TALENT));
        this.input.bind("skills", this, () => this.toggleUI(FunID.SKILL));
        // 坐骑面板（5.13）：N 键；选当前坐骑、看马厩容量
        MountHost.deps = { mount: this.mount, stableLevel: () => this.home.level("stable") };
        this.input.bind("mountPanel", this, () => this.toggleUI(FunID.MOUNT));
        // Esc：先关 FGUI 界面，再关最上层的旧面板；都没有时什么都不做
        this.input.bind("menu", this, () => { if (!this.closeFguiPanels()) Panel.closeTop(); });
        // M：先关旧面板（FGUI 界面由 UIMgr 在打开大地图时关掉），PlayerInput 调 minimap.toggle → 开关大地图界面
        this.input.bind("map", this, () => Panel.closeAll());
        WorldMapHost.deps = { map: this.minimap };
        this.minimap.onToggle = () => this.toggleUI(FunID.WORLD_MAP);
        if (this.touch) this.touch.panelHit = (x, y) => Panel.hitBody(x, y) || this.fguiHit(x, y);
        // 对话（FGUI，eone/game/module/dialog）：DialogUI 打开关闭走 PanelHost.onOpen / onClose（和背包、角色一样暂停、挡输入）
        // 已经接过或完成的任务，它的接取选项不再出现（quests 后面才建，闭包运行时才读）
        this.dlg = new DialogHost({
            dialogs: DIALOGS, touch: !!this.touch, seen: id => this.seenDialogs.has(id),
            offered: action => {
                const ids = Object.keys(QUESTS).filter(id => QUESTS[id].acceptActions.indexOf(action) >= 0);
                return ids.length === 0 || !this.quests || ids.some(id => this.quests.status(id) === "none");
            },
        });
        this.dlg.onSeen = id => this.seenDialogs.mark(id);
        // 元素切换（3.4）：Q 键，无 → 风 → 火 → 无。面板开着时 InputMap 已屏蔽
        this.input.bind("element", this, () => this.combat.cycleElement());
        // 灵视（5.2）：V 键开关。开关时寻路缓存失效（NavGrid.version，已算好的路径按旧掩码走）
        this.input.bind("spiritSight", this, () => {
            // 没获得灵视能力（栖霞谷首领之后）不能开；已经开着的（理论上不会）照常能关
            if (!this.spiritSight.active && !this.abilities.has("spiritSight")) { this.toast.event("还没有获得灵视"); return; }
            this.spiritSight.toggle();
            if (this.spiritSight.active) this.toast.event("灵视开启：灵桥和灵门可以通行");
        });
        // 冷色调（5.2，设计 05 §4.4）：Weather 的雾色和环境光偏蓝
        events.on("spiritSightToggled", this, e => { this.nav.version++; this.weather.coolTint = e.active; });
        // 大招（5.7）：R 键。cast 扣能量、发 ultimateCast，效果交给 ultEffects 按时间推进
        this.input.bind("ultimate", this, () => {
            // 死亡、倒地、骑乘、驯服、钓鱼中不能放（批次 B 复核退回 5）；凤翔在滑翔、攀爬中冲不出去，也不扣能量
            if (this.player.dead || this.life.downed || this.combat.riding() || this.fishing.active) return;
            const id = this.ultimate.id;
            if (id && this.ultimate.check() === "ok" && !this.ultEffects.canStart(id)) { this.toast.event("现在冲不出去"); return; }
            const r = this.ultimate.cast(this.player.pos);
            if (r === "ok") {
                const def = id ? ultimateDef(id) : undefined;
                if (id) this.ultEffects.start(id);
                this.toast.event(`释放大招：${def ? def.name : id}`);
            } else if (r === "slotLocked") this.toast.event("大招槽 10 级开放");
            else if (r === "locked") this.toast.event("当前大招还没解锁");
        });
        // 元素名读 data/Elements（原来只分风、火两种，冰、雷都写成"火元素"）
        this.combat.onElementChanged = id => this.toast.event(id === "none" ? "无元素" : `${ELEMENTS[id as ElementId]?.name ?? id}元素`);
        // NPC（3.7）：场景里摆的。interact 靠近 NPC 时交谈，否则砍树（PlayerInput 每帧问 talk）
        const npcSpawns = TownCollector.collectNpcs(scene);
        this.npcs = new NpcManager(scene, npcSpawns);
        // 交谈（3.8 集成说明第 4 条）：先读任务对话再发 talk，否则这一步已经完成，dialogFor 会返回下一步的对话
        // 观天石（4.2）：场景里摆的，靠近按 E 看本区域接下来 3 段天气
        const weatherStones = WeatherStoneCollector.collect(scene);
        this.input.bind("interact", this, () => {
            if (this.taming) return;   // 驯服中交互键不做任何事（坐骑可能跑到资源点、水边）
            const p = this.player.pos, what = interactNow();
            if (what === "windmill") { this.windmill!.open(); return; }
            if (what === "tame") {
                const tg = this.tameTarget(p.x, p.z);
                if (!tg) return;
                const r = tg.start();
                const t = tameStartText(r, tg.mountDef, tg.cooldown);
                if (t) this.toast.event(t);
                if (r === "ok") { this.navigator.cancel(); this.chop.cancel(); this.combat.cancelCharge(); this.playerInput.reset(); }
            }
            else if (what === "weatherStone") this.toast.event(this.weatherState.stoneForecast(p.x, p.z).text);
            else if (what === "resource") this.resources.interact(p.x, p.z);
            else if (what === "fish") this.fishing.press(p.x, p.z);
            else if (what === "home") {
                // 工坊建好后靠近工坊直接开制作面板（4.6），其他建筑开家园面板
                const b = this.home.nearestBuilding(p.x, p.z);
                if (b === "workshop" && this.home.level("workshop") > 0) this.craftPanel.openFor("workshop");
                else this.homePanel.openFor(b);
            }
        });
        // 交互键优先级（3.9b、4.2、4.3）：NPC > 风铃石 > 观天石 > 资源点 > 砍树（Resources.interactPriority）
        // 驯马（4.7）：野马在交互范围内、没在钓鱼和对话、旁边没有 NPC 时，交互键给驯马（野马群附近没有 NPC 和建筑）。
        // 已经有马、骑着马、召唤中（check 返回 owned / busy / far）时让给后面的动作（采集、钓鱼、砍树），不占键
        const interactNow = this.interactNow = () => {
            const p = this.player.pos;
            if (!this.dlg.open && !this.fishing.active && !this.npcs.nearest && this.tameUsable(p.x, p.z)) return "tame" as const;
            // 风车顶的宝箱：吊篮落地后站在宝箱旁边（附近没有 NPC 和其他交互物）
            if (!this.dlg.open && !this.fishing.active && !this.npcs.nearest && this.windmill && this.windmill.canOpen(p.x, p.z)) return "windmill" as const;
            return withHome(interactPriority({
                dialogOpen: this.dlg.open, nearNpc: !!this.npcs.nearest,
                nearWaystone: this.waystones.nearestInRange(p.x, p.z) >= 0,
                nearWeatherStone: !!nearestStone(weatherStones, p.x, p.z),
                nearResource: this.resources.canInteract(p.x, p.z),
                nearWater: this.fishing.canStart(p.x, p.z), fishing: this.fishing.active,
            }), {
                dialogOpen: this.dlg.open, fishing: this.fishing.active, nearNpc: !!this.npcs.nearest,
                nearHome: !!this.home.nearestBuilding(p.x, p.z),
            });
        };
        // PlayerInput 按住交互键时每帧问 talk：返回 true 就不砍树
        this.playerInput.talk = () => {
            const n = this.npcs.nearest;
            const what = interactNow();
            if (what === "waystone") { this.waystones.interact(); return true; }
            // 观天石、资源点：按住时占住交互键（不砍树），动作只在按下的那一下做（见下面 bind("interact")），
            // 否则按住 E 会每帧采一株、把附近的草药一扫而空。采完 0.4 秒内（holding）也占住，免得紧接着砍旁边的树
            if (what === "weatherStone" || what === "resource" || what === "fish" || what === "home" || what === "tame" || what === "windmill") return true;
            // 采完 0.4 秒内也占住（不砍旁边的树），但旁边有 NPC 时照常交谈（第 2 次复核建议 3）
            if (what !== "talk" || !n) return this.resources.holding;
            const override = this.quests.dialogFor(n.def.id);
            this.dlgNpcId = n.def.id;
            this.dlg.openWith(override ? { ...n.def, dialog: override } : n.def);
            if (this.dlg.open) events.emit("talk", { npcId: n.def.id });
            return true;
        };
        // 手机点靠近提示框 = 按一下交互键：按下那一下的动作（采集、钓鱼、驯马、家园……）走 bind("interact")，
        // 交谈、风铃石在 PlayerInput 按住轮询的 talk 里，这里补调一次（bind 里不处理 talk / waystone，不会做两遍）
        this.dlg.onPromptTap = () => {
            if (this.input.blocked) return;
            this.input.trigger("interact");
            this.playerInput.talk?.();
        };
        this.dlg.onAction = id => {
            events.emit("dialogAction", { id, npcId: this.dlgNpcId });
            // 5.15/5.5：道士传授元素系 → 打开天赋面板（是否开放由 Talents 按首领首杀判断）；道士重置 → 免费重置
            if (id === "talent.element.open") { Panel.closeAll(); this.toggleUI(FunID.TALENT); }
            else if (id === "talent.reset") {
                if (this.talents.reset(true)) this.toast.event("天赋点已归还");
                else this.toast.event("没有点过天赋");
            }
        };
        // 任务（3.8）：经验和物品奖励。读档（deserialize）时新存档自动接主线第 1 章
        this.quests = new QuestManager({
            rewards: {
                xp: n => {
                    const r = this.progression.gain(n);
                    if (r.levelsGained > 0) events.emit("levelUp", { level: this.progression.level });
                },
                item: (id, n) => {
                    if (id === GOLD_ID) this.wallet.addGold(n);
                    else this.inventory.addMaterial(id, n);
                    events.emit("itemGained", { id, count: n, source: QUEST_ITEM_SOURCE });
                },
                // 5.15：任务完成授予世界能力（main3 游泳、main6 滑翔）。grant 重复授予自会忽略、自己请求保存
                ability: id => { this.abilities.grant(id); },
                // 5.20：任务完成教会配方（cross6 → 御寒裘）。提示和存档在 crafting.onLearned
                recipe: id => { this.crafting.learn(id); },
            },
        });
        // 换装后重算属性（2.2）并刷新面板
        // GM 面板：获取资源（测试用）。给完出提示、刷新背包和角色面板、请求保存；升级时发 levelUp（生存、引导、HUD 照常响应）
        this.gmGrants = new GmGrants({
            bag: this.inventory, wallet: this.wallet, consumables: this.crafting, progression: this.progression,
            refillPotions: () => this.life.refillPotions(),
            onMaterial: (id, n) => events.emit("itemGained", { id, count: n, source: "gm" }),   // 收集任务照常计数
            onGranted: (text, levelUp) => {
                if (levelUp) events.emit("levelUp", { level: this.progression.level });
                this.toast.event(text);
                this.refreshFguiPanels();
                events.emit("saveRequested", { reason: "gm" });
            },
        });
        this.inventory.onEquipChanged = () => { this.rules.refresh(); this.life.refresh(); this.refreshFguiPanels(); };
        this.playerInput.potions = this.life;
        this.life.onItemGained = (id, count, source) => events.emit("itemGained", { id, count, source });
        this.life.onDeath = (x, z, goldLost) => {
            this.navigator.cancel();
            this.chop.cancel();
            events.emit("playerDeath", { pos: { x, z }, goldLost });
        };
        this.life.onRevive = () => {
            this.navigator.cancel();
            this.combat.skills.clearEffects();   // 陷阱、箭雨、分身等不留在死亡地点（5.6a 集成说明，5.C 复核 S4）
            this.chunks.warmUp(this.player.pos.x, this.player.pos.z);
            // 镜头直接对准复活点，不从死亡地点插值过去（1.10b，计划修订 #68）
            this.cameraRig.snap(this.player.pos);
        };
        // 受击方向读镜头 yaw。图层顺序由 ui/Layers 的 zOrder 决定
        this.hitDir = new HitDirection(this.player, this.cameraRig);
        // 格子改动：NavGrid.onCellChanged → cellChanged 事件 → 重建画面、小地图、重新寻路
        this.cellEdits = new CellEdits(this.nav, this.chunks, this.minimap, this.navigator, this.monsters);
        // 世界改动存档和过期长回（2.5）：要在 CellEdits 之后创建（CellEdits 先把 nav.onCellChanged 转成事件）
        this.worldEdits = new WorldEdits(this.nav, this.clock, { player: this.player, monsters: this.monsters.monsters });
        // 元素箭改地形（设计 05 §4.8，批次 C 接线补上 3.2 以来缺的调用点）：火烧灌木和藤蔓墙、冰冻水面、满蓄破岩
        this.cellActions = new CellActions(this.nav, this.worldEdits);
        this.cellActions.iceMul = this.weatherState.iceMul;   // 雪天冰面 ×2（4.2）
        // 雾区和机关（5.11 接线）
        {
            const bossDefeated = (id: string) => this.bosses.records.defeated(id);
            for (const e of FogZones.check(FOG_ZONES)) console.warn("[雾区] " + e);
            for (const e of Mechanisms.check(MECHANISMS)) console.warn("[机关] " + e);
            this.fogZones = new FogZones(FOG_ZONES, { weather: () => this.weatherState.id, bossDefeated });
            this.mechanisms = new Mechanisms({
                defs: MECHANISMS,
                env: { weather: () => this.weatherState.id, hour: () => this.clock.hour, bossDefeated },
                arrows: this.monsters, cells: this.nav, freezer: this.cellActions, fog: this.fogZones,
            });
            const m = this.mechanisms;
            m.onHint = (_def, need) => this.toast.event(need === "thunder" ? "没有反应：要用雷箭" : "没有反应：要用风箭");
            m.onUpdraft = () => this.toast.event("一股气流升了起来：滑翔进去能升高");
            // 机关完成的锁点算到达（5.11 集成说明第 4 条；5.C 复核 M2）：SpotRewards 按 hasReached 发奖
            m.onActivated = def => {
                this.toast.event("机关打开了");
                if (def.spot) this.lockSpots.markReached(def.spot);
                events.emit("saveRequested", { reason: "mechanism" });
            };
            m.onRodStruck = (def, first) => {
                this.boltFx(def.x, def.z);
                if (!first) return;
                if (def.spot) this.lockSpots.markReached(def.spot);
                events.emit("saveRequested", { reason: "mechanism" });
            };
            m.onRapidsFrozen = () => this.toast.event("急流冻住了");
            this.unregisterFog = registerReadout("雾区", () => this.fogZones.describe(this.player.pos.x, this.player.pos.z));
        }
        this.arrows.onImpact = (x, z, element, heavy) => this.arrowTerrain(x, z, element, heavy);
        // 首领机制要的世界入口（5.9 接线）
        this.bosses.bossEnv = {
            rootPlayer: t => this.player.root(t),
            playerRooted: () => this.player.rooted,
            isStorm: () => this.weatherState.id === "storm",
            spiritSightActive: () => this.spiritSight.active,
            grantSpiritSight: sec => this.spiritSight.grant(sec),
            freezeLake: (x, z, r) => this.forCells(x, z, r, (gx, gz) => { this.cellActions.apply("freeze", gx, gz); }),
            shatterLake: (x, z, r) => this.forCells(x, z, r, (gx, gz) => { this.cellActions.apply("melt", gx, gz); }),
            playerOnIce: () => this.nav.kind(Math.floor(this.player.pos.x / CELL), Math.floor(this.player.pos.z / CELL)) === Cell.Ice,
            raiseVineWall: cells => {
                for (const c of cells) {
                    const k = c.gx + "," + c.gz, from = this.nav.kind(c.gx, c.gz);
                    if (from === Cell.VineWall || this.bossWalls.has(k)) continue;   // 场景里本来就是墙的不动
                    this.bossWalls.set(k, { gx: c.gx, gz: c.gz, before: from });
                    this.nav.setCellTemp(c.gx, c.gz, Cell.VineWall);
                }
            },
            lowerVineWall: cells => { for (const c of cells) this.restoreBossWall(c.gx + "," + c.gz); },
        };

        // 时间和存档
        this.saves.register(this.clock);
        this.saves.register(this.progression);
        this.saves.register(this.inventory);
        this.saves.register(this.wallet);
        this.saves.register(this.life);
        this.saves.register(this.loot);
        this.saves.register(this.worldEdits);
        this.saves.register(this.monsters.timers);
        this.saves.register(this.seenDialogs);
        this.saves.register(this.abilities);
        this.saves.register(this.lockSpots);
        this.saves.register(this.bosses.records);
        this.saves.register(this.talents);
        this.saves.register(this.quests);
        this.saves.register(this.waystones);
        if (this.windmill) this.saves.register(this.windmill);
        this.saves.register(this.resources);
        this.saves.register(this.home);
        this.saves.register(this.crafting);
        this.saves.register(this.mount);
        this.saves.register(this.ultimate);   // 大招（5.7）：当前装备的大招和能量
        this.saves.register(this.combat.skills.bar);   // 技能槽（5.6a，saveKey "skills"）
        this.saves.register(this.runes);               // 符文（5.6b，saveKey "runes"）
        this.saves.register(this.mechanisms);          // 机关（5.11，saveKey "mechanisms"）：激活的雷石、引过雷的避雷针
        // 神龛、锁点奖励（5.12）在下面创建后再注册（这里还是 undefined）
        // 任务栏、首领血条（3.14）：要在 toast、touch、quests、bosses 之后创建
        const inset = RenderDebugPanel.reservedHeight();
        const hudModel = new HudModel(this.quests, !!this.touch, inset, Laya.stage.width, Laya.stage.height);
        this.hudModel = hudModel;
        // 提示卡片区（3.14b）：顶边、右边、宽度和同屏张数都由任务栏按屏幕算
        hudModel.onEventArea = a => this.toast.setEventArea(a);
        this.toast.setEventArea(trackerEventArea(hudModel.place));
        Laya.stage.on(Laya.Event.RESIZE, this, this.onHudResize);
        // 首领血条（5.17）：包一层把灵视开关传进去（镜像首领时状态字写"灵视中"）；active 必须一直是本体
        {
            const bosses = this.bosses, sight = this.spiritSight;
            this.bossBar = new BossBar({
                get active() { return bosses.active; },
                get spiritSight() { return sight.active; },
            }, !!this.touch, inset);
        }
        // 任务指引（3.16）：目标位置只在任务变化、读档后重算，距离每帧算
        this.guide = new QuestGuide({
            quests: this.quests, npcs: npcSpawns, lairs, spot: id => locks.byId(id), spawns: this.spawns.all,
            spawnCleared: id => this.monsters.timers.cleared(id),   // 杀光的刷怪点不再指（main1"赶走狼群"打完一群后指向下一群）
        });
        this.minimap.quests = this.guide;
        this.minimap.setLandmarks(
            towns.all.map(t => ({ x: t.x, z: t.z, label: t.id === HOME_TOWN_ID ? HOME_NAME : t.name })),
            lairs.map(l => ({ x: l.x, z: l.z, label: BOSSES[l.bossId]?.name })),
        );
        // 主界面（FGUI，eone/game/module/mainhud）：数据每帧现读。点按钮 = 按快捷键（InputMap.trigger 走同一个 fire）
        // 头顶投影（5.17 灵息圈）：同 Npc.place，Vector3 / Vector4 建一次复用；头顶 = 地面 + 离地高度 + 2 米
        const sight = this.spiritSight;   // abilities 用上面背包那段已声明的同一个
        const headWp = new Laya.Vector3(), headSp = new Laya.Vector4(), HEAD_RISE = 2;
        HudHost.deps = {
            model: hudModel, player: this.player, progress: this.progression, wallet: this.wallet, energy: this.combat.energy, life: this.life,
            skills: this.combat.skills, skillId: i => this.combat.skills.bar.skill(i),
            element: () => this.combat.element, unlocked: () => this.combat.unlocked,
            distances: this.guide, place: () => this.banner.placeName,
            weather: () => `${weatherDef(this.weatherState.id)?.name ?? ""} · ${PHASE_NAMES[this.clock.phase]}`,
            bigMap: () => this.minimap.isBig,
            trigger: a => this.input.trigger(a),
            onHelp: () => this.helpPanel.toggle(),
            // 点任务栏下面的建议行：打开说明面板的"当前建议"页（手机上没有"说明"按钮，这是手机的入口）
            onAdviceClick: () => this.helpPanel.openTab(1),
            // 5.17：大招键、灵视键、灵息圈、滑翔攀爬操作提示
            ultimate: this.ultimate,
            spiritSight: { get active() { return sight.active; }, owned: () => abilities.has("spiritSight") },
            loco: this.player,
            canGlide: () => abilities.has("glide"),
            headScreen: out => {
                const p = this.player.pos;
                headWp.setValue(p.x, groundY(p.x, p.z) + this.player.airHeight + HEAD_RISE, p.z);
                this.camera.worldToViewportPoint(headWp, headSp);
                if (headSp.w <= 0) return false;
                out.x = headSp.x; out.y = headSp.y;
                return true;
            },
        };
        // 手机按钮显隐（5.17）：灵视键获得灵视后才出现
        if (this.touch) this.touch.shown = id => wheelVisible(id, abilities.has("spiritSight"));
        UIMgr.ins.openUI(FunID.MAIN_HUD);
        this.npcs.attachLabels(camera, uiLayer("damage"));   // 和伤害数字同层：被 HUD 盖住，鼠标穿透
        // 探索（3.9a）：点亮小地名和首次到达锁点给经验；SpotSight 要在 Abilities 之后创建（"获得能力"提示先出）
        const xpGain = (n: number) => {
            const r = this.progression.gain(n);
            if (r.levelsGained > 0) events.emit("levelUp", { level: this.progression.level });
        };
        this.discovery = new PlaceDiscovery({ home: spawn, areaLevel: areaLevelAt, gainXp: xpGain });
        this.spotSight = new SpotSight({
            locks: this.lockSpots, mask: () => this.abilities.mask(), areaLevel: areaLevelAt, gainXp: xpGain,
            fogEnd: () => this.weather.fogEnd,   // 可见距离跟当前天气的雾（3.9 复核建议 4，4.2）
        });
        this.spotSight.onUnlockHint = text => this.toast.event(text);
        // 神龛和锁点奖励（5.12 接线）：走到已到达的锁点中心附近发奖；背包满、回调失败下次走进来重试
        {
            const reached = (id: string) => this.lockSpots.hasReached(id);
            this.shrines = new Shrines({ spots: locks.all, reached, stamina: this.player.stamina });
            this.shrines.onActivated = (_id, max) => { this.toast.event(shrineActivatedText(max)); events.emit("saveRequested", { reason: "shrine" }); };
            const drop = newDropResult();
            this.spotRewards = new SpotRewards({
                spots: locks.all, reached, sightActive: () => this.spiritSight.active,
                // 鹰眼「洞察」（5.6b）：主角 30 米内的隐藏宝箱也显示、能打开
                revealed: (x, z) => { const r = this.combat.skills.insightRadius, p = this.player.pos; return r > 0 && (x - p.x) * (x - p.x) + (z - p.z) * (z - p.z) <= r * r; },
                sink: {
                    chest: (spot, source) => {
                        rollSourceDrop(source, areaLevelAt(spot.x, spot.z), bossKey(spot.id), 0, SEED + LOOT_SALT, drop);
                        this.loot.dropResult(drop, spot.x, spot.z);   // 掉在地上：背包满也能领
                        this.toast.event("宝箱打开了");
                        return true;
                    },
                    gear: (spot, quality) => {
                        if (this.inventory.full) { this.toast.pickupText("背包已满，先腾出位置再开宝箱"); return false; }
                        const level = Math.max(ITEM_LEVEL_MIN, Math.min(ITEM_LEVEL_MAX, this.progression.level));
                        const item = generateItem(new SeededRng(SEED + SPOT_REWARD_SALT + bossKey(spot.id)), {
                            uid: this.inventory.allocUid(), level, quality,
                        });
                        if (!this.inventory.addItem(item)) return false;
                        this.toast.pickup(item.templateId, itemName(item), 1);
                        this.toast.event(`宝箱打开了：得到 ${level} 级${QUALITIES[item.quality].name}${SLOTS[item.slot].name}「${itemName(item)}」，在背包里`);
                        events.emit("itemGained", { id: item.templateId, count: 1, source: "chest" });
                        return true;
                    },
                    lore: () => true,   // 提示在 onClaimed 里出
                    rune: runeId => this.runes.grant(runeId),   // 提示在 runes.onGranted 里出
                    // 世界能力（5.18 偏差 4，摘星峰顶给滑翔）：grant 第一次授予时发 abilityGained（演示横幅、自动保存），
                    // 已经有了（main6 老人先给过）什么都不做，也算领过
                    ability: abilityId => { this.abilities.grant(abilityId); return true; },
                    // 传说词条图纸：没有图纸系统，不给（领了就没了，等系统做好再发）
                },
            });
            this.spotRewards.onClaimed = (_id, r) => {
                if (r.type === "lore") this.toast.event(spotRewardText(r));
                events.emit("saveRequested", { reason: "spotReward" });
            };
            this.saves.register(this.shrines);             // 神龛（5.12，saveKey "shrines"）
            this.saves.register(this.spotRewards);         // 锁点奖励（5.12，saveKey "spotRewards"）
        }
        this.sealHint = new SealHint({ spots: locks.all, mask: () => this.abilities.mask(), reached: id => this.lockSpots.hasReached(id) });
        this.sealHint.onHint = text => this.toast.event(text);
        // 当前建议：条件都现读，每秒算一次；结果变了改任务栏下面那一行（说明面板自己读 list）
        const equippedFor = (slot: string): GearLike[] => {
            const it = this.inventory.equippedIn(slot as ItemSlot);
            return it ? [it] : [];
        };
        this.advice = new AdviceState({
            hasAbility: id => this.abilities.has(id),
            reached: id => this.lockSpots.hasReached(id),
            homeOpen: () => this.home.isOpen,
            buildingLevel: id => this.home.level(id),
            bossDefeated: id => this.bosses.records.defeated(id),
            hasMount: id => this.mount.has(id),
            questStatus: id => this.quests.status(id),
            betterGear: () => hasBetterGear(this.inventory.items, equippedFor),
            openSpots: () => this.spotSight.markers.filter(m => m.state === "open").map(m => m.id),
            trackedTargets: () => trackedTargets(this.quests.tracked(), (id, step) => QUESTS[id]?.steps[step]?.goal ?? null),
        }, !!this.touch);
        this.minimap.fog = this.discovery;
        this.exploreFog = new ExploreFog({
            scene, camera, fog: this.discovery, groundAt: groundY,
            fogColor: () => this.weather.currentFogColor,
        });
        // 雾里的 NPC：头顶名字和感叹号是 2D 文字，后期处理盖不到，跟着雾一起藏
        this.npcs.labelHidden = (x, z) => !!this.exploreFog && this.exploreFog.fogged(x, z);
        this.minimap.spots = this.spotSight;
        this.minimap.waystones = this.waystones;
        // 风铃石：激活提示并保存；大地图点击传送（读条 2 秒）；落地后清动作、预热块、镜头对准
        this.waystones.onActivated = (_id, name) => {
            this.toast.event(waystoneActivatedText(name));
            events.emit("saveRequested", { reason: "waystone" });
        };
        // 读条由 CastBar 显示（#109 ⑤），不再出"传送中…"卡片
        this.waystones.onCastCancel = r => this.toast.event(teleportBlockText(r));
        this.waystones.onTeleport = (x, z) => {
            this.navigator.cancel();
            this.combat.skills.clearEffects();   // 5.C 复核 S4：分身不在原地继续吸引仇恨
            this.chop.cancel();
            this.player.teleport(x, z);
            this.chunks.warmUp(x, z);
            this.cameraRig.snap(this.player.pos);
            this.weatherState.update(x, z);
            this.weather.update(0, x, z);
            this.exploreFog?.update(0, x, z);
        };
        // 家园（4.5）：开放、建成、休息、回家读条
        const landAt = (x: number, z: number) => {
            this.navigator.cancel();
            this.combat.skills.clearEffects();   // 5.C 复核 S4
            this.chop.cancel();
            this.player.teleport(x, z);
            this.chunks.warmUp(x, z);
            this.cameraRig.snap(this.player.pos);
            this.weatherState.update(x, z);
            this.weather.update(0, x, z);
            this.exploreFog?.update(0, x, z);
        };
        this.home.onOpened = () => { this.toast.event(HOME_OPENED_TEXT); events.emit("saveRequested", { reason: "homeOpened" }); };
        this.home.onBuilt = (id, level) => {
            events.emit("homeBuilt", { id, level });
            if (id === "potionRack") this.life.refillPotions();   // 新上限补满
            events.emit("saveRequested", { reason: "homeBuilt" });
        };
        // 5.20：第一次学会配方时提示并存档；制作面板开着就重画，锁定行变成可做
        this.crafting.onLearned = id => {
            const def = recipe(id);
            this.toast.event(`学会配方：${def ? recipeName(def) : id}`);
            this.craftPanel.refresh();
            events.emit("saveRequested", { reason: "recipeLearned" });
        };
        this.crafting.onCrafted = id => {
            events.emit("crafted", { id });
            // 5.14：配方的 grants 字段（御寒裘 → coldResist）做出后授予能力。grant 重复授予自会忽略，并自己请求保存
            const g = recipe(id)?.grants;
            if (g) this.abilities.grant(g);
            events.emit("saveRequested", { reason: "crafted" });
        };
        this.home.onRested = () => {   // 跳过时间后天气、昼夜按新时间直接生效
            this.weatherState.update(this.player.pos.x, this.player.pos.z);
            this.weather.update(0, this.player.pos.x, this.player.pos.z);
            this.exploreFog?.update(0, this.player.pos.x, this.player.pos.z);
            events.emit("saveRequested", { reason: "rest" });
        };
        this.home.onCastCancel = r => this.toast.event(homeTeleportText(r));
        this.home.onTeleportBlocked = (r, left) => this.toast.event(homeTeleportText(r, left));
        this.home.onTeleport = (x, z) => landAt(x, z);
        this.playerInput.onWaystoneClick = i => {
            const r = this.waystones.requestTeleport(i);
            if (r) this.toast.event(teleportBlockText(r));
        };
        // 顺序：guide.refresh → npcs.refreshMarks → hudModel.refresh
        const refreshGuide = () => {
            this.guide.refresh(this.player.pos.x, this.player.pos.z);
            this.npcs.refreshMarks(this.guide);
        };
        refreshGuide();
        hudModel.refresh(true);
        // 任务推进、完成：刷新指引和任务栏并出提示（不每帧刷新）
        events.on("questUpdated", this, () => {
            if (!this.hudModel) return;
            refreshGuide();
            for (const c of this.hudModel.refresh()) this.toast.event(questToastText(c));
        });
        this.saves.register(this.discovery);
        this.saves.register(this.spotSight);
        // 新手引导（3.10）：读档之前创建并注册；各种"第一次"的查询都现读
        const W = () => Laya.stage.width, H = () => Laya.stage.height, touch = !!this.touch;
        this.hint = new Hint(() => hintLayout(W(), H(), touch, inset));
        // 手机上高亮对应按钮：id 来自 data/Tutorial 的表，先按触屏按钮表核对（表外的 id 忽略）
        const isButton = (id: string): id is TouchButtonId => INPUT_BINDINGS.touch.some(b => b.id === id);
        // 主界面上的按钮跟着高亮（电脑的技能盘、手机的触屏按钮画面都在 FGUI 主界面）
        this.hint.model.onButton = (id, on) => {
            HudHost.highlight(id, on);
            if (this.touch && isButton(id)) this.touch.highlight(id, on);
        };
        this.major = new MajorBanner(() => majorLayout(W(), H(), touch, inset));
        // 消息记录：事件卡片、操作提示、重大横幅、地名横幅（拾取不记）
        const log = (kind: "event" | "hint" | "major" | "place") => (text: string) => this.messageLog.add(kind, text, this.uptime);
        this.toast.model.onEvent = log("event");
        this.hint.model.onShown = log("hint");
        this.major.model.onShown = log("major");
        this.banner.onShow = log("place");
        this.castBar = new CastBar(this.waystones, () => castBarLayout(W(), H(), touch, inset));
        this.homeCast = new CastBar(this.home, () => castBarLayout(W(), H(), touch, inset));
        // 坐骑（4.7；5.13 加灵鹿、雪狼、灵鹤）：召唤读条、驯服界面；X 键 / 坐骑按钮召唤或下马。
        // 驯服界面绑"正在驯服的那一群"（同一时间最多一个），没在驯服时用第一群，界面不显示
        this.mountCast = new CastBar(this.mount, () => castBarLayout(W(), H(), touch, inset), "召唤坐骑…");
        // 5.13：代理 view，总是转发给正在驯服的那一群（没在驯服时转发第一群，active 为 false，界面不显示）
        const curTaming = () => this.taming ?? this.tamings[0];
        const tamingView = {
            get active() { return curTaming().active; },
            get progress() { return curTaming().progress; },
            get slips() { return curTaming().slips; },
            get prompt() { return curTaming().prompt; },
            get miss() { return curTaming().miss; },
        };
        this.tamingHud = new TamingHud(tamingView, () => tamingLayout(W(), H(), touch, inset), touch);
        this.input.bind("mount", this, () => {
            // 5.1：游泳、攀爬中不能召唤坐骑（下马、取消召唤不受限）
            if (!this.mount.riding && !this.mount.summoning && !this.player.canSummonMount) {
                this.toast.event("现在不能召唤坐骑");
                return;
            }
            const r = this.mount.toggle();
            if (r === "summon") { this.navigator.cancel(); this.chop.cancel(); this.combat.cancelCharge(); }
            if (r !== "summon" && r !== "dismount") this.toast.event(mountToggleText(r, r === "knocked" ? this.mount.knockLock : this.mount.cooldown));
        });
        // 5.13：下马提示带坐骑（第二个参数是 5.13 新加的，马的文案和原来一样）
        this.mount.onDismounted = (reason, def) => {
            const t = dismountText(reason, def ?? HORSE);
            if (t && reason !== "key") this.toast.event(t);
        };
        this.mount.onBlown = () => this.toast.event("海风太大，灵鹤被吹回了岸边");
        // 坐骑动作键（5.13）：骑着时空格 = 坐骑动作（灵鹿跳跃、雪狼嗅迹、灵鹤起飞）；PlayerCombat 骑乘时本来就不翻滚
        this.input.bind("dodge", this, () => {
            if (!this.mount.riding) return;
            const p = this.player;
            let dx = p.moveDirX, dz = p.moveDirZ;
            if (!dx && !dz) { dx = Math.sin(p.heading); dz = Math.cos(p.heading); }
            const r = this.mount.special(dx, dz);
            const t = mountSpecialText(r, this.mount.scentCooldown, this.mount.scentMarks.length);
            if (t) this.toast.event(t);
        });
        this.mount.onTamed = () => events.emit("saveRequested", { reason: "tamed" });
        // 5.13：四群各绑自己的回调（def 用局部变量，不串群）
        for (const t of this.tamings) {
            const def = t.mountDef;
            t.onTamed = (id, coat) => {
                this.mount.tame(id, coat);
                this.mount.ride(id);   // 驯服成功直接骑着
                this.toast.event(tameEndText("ok", def, def.coats[coat]?.name ?? ""));
                this.tutorial.notify("tamed");
                (UIMgr.ins.getUI(FunID.MOUNT) as MountUI | undefined)?.refresh();
            };
            // 驯服结束：取消驯服中点地图、DEBUG 传送设下的路径（不然结束后主角会自己走开）
            t.onEnded = r => { this.navigator.cancel(); if (r !== "ok") this.toast.event(tameEndText(r, def)); };
        }
        // 受伤：召唤中打断、骑着时一次超过上限 10% 撞下、驯服中被甩下
        events.on("playerHurt", this, e => {
            this.mount.onHurt(e.dmg, this.player.maxHp);
            if (e.dmg > 0) { const tg = this.taming; if (tg) tg.interrupt("hurt"); }
        });
        this.fishingHud = new FishingHud({ view: this.fishing, layout: () => fishingLayout(W(), H(), touch, inset), touch, assets: this.uiAssets });
        this.fishing.onCaught = (id, got, lost) => {
            const name = materialDef(id)?.name ?? fishDef(id)?.name ?? id;
            if (got > 0) { this.toast.pickup(id, name, got); events.emit("itemGained", { id, count: got, source: "fish" }); }
            if (lost > 0) this.toast.pickupText(`${name}已满（上限 999），多出的已丢弃`);
        };
        this.tutorial = new TutorialManager({
            pos: this.player.pos, touch, level: () => this.progression.level,
            questProgress: () => questsStarted(this.quests.serialize()),
            monsters: this.monsters.monsters, telegraphs: () => this.monsters.telegraphCount,
            hpFrac: () => this.player.hp / this.player.maxHp, dead: () => this.life.downed, potions: () => this.life.potions,
            towns: towns.all.filter(t => t.id !== HOME_TOWN_ID), waystones: this.waystones.markers, bossFight: () => this.bosses.active !== null,
            locks: this.lockSpots, mask: () => this.abilities.mask(), introPlaying: () => this.cameraRig.introActive,
            // 4.11：宝箱、草药（交互范围内能采的那个）、家园圈
            resourceNear: () => { const n = this.resources.nearestInteractable(this.player.pos.x, this.player.pos.z); return n ? n.kind : null; },
            atHome: () => this.home.atHome(this.player.pos.x, this.player.pos.z),
            // 5.16：第一次获得天赋点、大招能量第一次满（槽没开时不算）、第一次获得符文
            talentPoints: () => this.talents.available(),
            ultimateFull: () => this.ultimate.slotOpen() && this.ultimate.full,
            runeCount: () => this.runes.ownedCount,
        });
        this.tutorial.onShow = t => {
            if (t.level === "op") this.hint.show(t.id, t.text, t.button, t.action);
            else if (t.level === "major") this.major.show(t.text);
            else this.toast.event(t.text);
        };
        this.tutorial.onAction = a => this.hint.done(a);
        this.tutorial.onClear = () => { this.hint.clear(); this.major.clear(); };
        // 开场镜头：从主角身后高处朝苍龙岭雪顶看，3 秒拉回；任意键或点击跳过，按键照常生效
        this.tutorial.onIntro = () => {
            const p = this.player.pos, peak = TUTORIAL_INTRO_PEAK;
            const from: CamPoint = { x: 0, y: 0, z: 0 };
            introStart(p.x, p.z, peak, TUTORIAL_INTRO_BACK, TUTORIAL_INTRO_HEIGHT, groundY, from);
            this.cameraRig.startIntro(TUTORIAL_INTRO_SECONDS, from, { x: peak.x, y: groundY(peak.x, peak.z), z: peak.z });
        };
        const skipIntro = () => { if (this.cameraRig.introActive) this.cameraRig.skipIntro(); };
        Laya.stage.on(Laya.Event.KEY_DOWN, this, skipIntro);
        Laya.stage.on(Laya.Event.MOUSE_DOWN, this, skipIntro);
        // 没有事件的触发转给 notify（原有回调保留）
        const onSeen = this.spotSight.onSeen;
        this.spotSight.onSeen = id => { if (onSeen) onSeen(id); this.tutorial.notify("spotSeen"); };
        const onLit = this.discovery.onLit;
        // 点亮新地点：屏幕上方的地名横幅换成"新地点 · 探索经验 +N"（顶替正在显示的），引导的 placeLit 卡片只在第一次出
        this.discovery.onLit = info => {
            if (onLit) onLit(info);
            this.banner.lit(info.placeName, info.areaName, info.xp);
            this.tutorial.notify("placeLit");
        };
        const onLair = this.bosses.onLair;
        this.bosses.onLair = (id, closed, lair) => { if (onLair) onLair(id, closed, lair); if (closed) this.tutorial.notify("enterLair"); };
        // 做了对应操作：操作提示消失（attack、charge 由事件自动报，move 按位置判断）
        for (const a of ["dodge", "interact", "bag", "character", "potion", "skill2", "element", "mount"] as const) {
            this.input.bind(a, this, () => this.tutorial.action(a));
        }
        // 4.11：马厩第一次建成 → 去驯马；驯服成功 → 召唤坐骑（原有回调保留）
        const onBuilt = this.home.onBuilt;
        this.home.onBuilt = (id, level) => {
            if (onBuilt) onBuilt(id, level);
            if (id === "stable" && level === 1) this.tutorial.notify("stableBuilt");
            // 5.13：马厩建成 / 升级改了容量，坐骑面板开着时刷新
            if (id === "stable") (UIMgr.ins.getUI(FunID.MOUNT) as MountUI | undefined)?.refresh();
        };
        this.saves.register(this.tutorial);
        this.fishing.onNearWater = () => this.tutorial.notify("nearWater");
        // 冰面融化、砍树等改了岸边：钓鱼的水边判断马上重算（4.4 复核建议）
        events.on("cellChanged", this, () => this.fishing.invalidate());
        const isWeatherId = (id: string): id is WeatherId => (WEATHER_IDS as readonly string[]).indexOf(id) >= 0;
        // 出生时 weatherState 已经 update 过（那次 prev 为 null 的事件在这个监听之前），从它的当前区域开始比
        let weatherArea = this.weatherState.areaKey;
        events.on("weatherChanged", this, e => {
            const sameArea = e.areaKey === weatherArea;
            weatherArea = e.areaKey;
            if (e.prev === null || !sameArea || this.weatherSilent) return;
            this.tutorial.notify("weatherChanged");
            if (isWeatherId(e.id)) this.toast.event(weatherChangeText(e.id));
        });
        // 音乐路由（4.10）：要在 bosses、life 之后创建。DayNight 开局那次 timeOfDay 已经发过，这里按当前时段手动设一次
        this.musicRouter = new MusicRouter({
            music: this.music, pos: this.player.pos,
            bossActive: () => !!this.bosses.active,
            inCombat: () => !this.life.outOfCombat,
            raining: () => this.weatherState.id === "rain" || this.weatherState.id === "storm",
            atHome: () => this.home.atHome(this.player.pos.x, this.player.pos.z),
        });
        this.musicRouter.setNight(this.clock.phase === "night");
        // 击杀经验、升级事件（1.1）
        this.xpRewards = new XpRewards(this.progression);
        this.unregisterTime = registerReadout("时间", () => this.clock.describe());
        this.unregisterDayNight = registerReadout("昼夜", () => this.dayNight.describe());
        this.unregisterArea = registerReadout("区域等级", () => describeAreaLevel(this.player.pos.x, this.player.pos.z));
        // 跳过时间（计划修订 #93 ④）：开着时每帧再推进 60 倍真实 dt，现实 1 秒 = 游戏 1 分钟。只影响游戏时钟，不影响玩法 dt
        let skipTime = false;
        this.unregisterSkip = registerToggle("跳过时间", () => skipTime, v => { skipTime = v; });
        this.skipTimeOn = () => skipTime;
        // 后端：浏览器 / IDE 用 localStorage，微信、抖音小游戏用平台存储（2.4）。存档按账号分开（data/Account 的 ACCOUNT，改它就是新账号）
        const backend = createSaveBackend(ACCOUNT);
        if (ACCOUNT === LEGACY_ACCOUNT) backend.migrateLegacySaves();   // 加账号之前的旧存档归到 default
        this.unregisterAccount = registerReadout("账号", () => ACCOUNT);
        this.autoSave = new AutoSave(this.saves, backend);
        this.saveNotices = new SaveNotices(this.autoSave, text => this.toast.event(text));
        await this.autoSave.start();
        if (this.destroyed) return;
        // 读档恢复了等级和装备，但不会发 levelUp：按读档后的状态重算属性（§3.1 第 12 条）
        this.rules.refresh();
        this.life.refresh();
        // 读档恢复了能力但不发 abilityGained：元素解锁按读档后的状态重算
        syncElements();
        // 家园（4.5）：已经打完第 1 章的旧存档读档后也开放（读档不发 questUpdated）
        this.home.syncOpen(this.quests.status("main1") === "done");
        // 读档恢复了时钟但 DayNight 的第一次 timeOfDay 在读档之前：音乐按读档后的时段重设
        this.musicRouter.setNight(this.clock.phase === "night");
        // 读档恢复了游戏时钟：天气按读档后的时间同步一次，直接生效、不出"天气变了"的提示（4.2 复核建议）
        this.weatherSilent = true;
        this.weatherState.update(this.player.pos.x, this.player.pos.z);
        this.weatherSilent = false;
        this.weather.update(0, this.player.pos.x, this.player.pos.z);
        this.exploreFog?.update(0, this.player.pos.x, this.player.pos.z);
        // 读档恢复了任务但不发 questUpdated：指引和任务栏按读档后的状态重画（不出提示）
        refreshGuide();
        this.hudModel.refresh(true);
        // 当前建议按读档后的状态马上算一次（不等 1 秒）
        this.advice.refresh();
        this.hudModel.setAdvice(this.advice.top ? this.advice.top.text : "");
        // 读档前块预热刷出的、存档里还在复活计时的怪，立即收回（2.6）
        this.monsters.purgeAfterLoad();
        // 读档后技能效果从零开始（5.6a 集成说明，5.C 复核 S4）
        this.combat.skills.clearEffects();

        this.ready = true;
    }

    /**
     * 每帧调用。rawDt 是这一帧的真实间隔（秒），限制在 [0, MAX_DT]。
     * 顺序和拆分前的 Main.onUpdate 逐行一致：
     *  0. 时间缩放                                      TimeScale.tick（真实 dt）
     *  1. 移动（WASD / 摇杆 / 沿路径走、分段寻路续接）  PlayerMovement               gdt
     *  2. 砍树（冷却、走到树旁边后砍）                  ChopController               gdt
     *  3. 按键轮询（按住砍树、按住射箭 / 左键连射）      PlayerInput                  —（只读按键）
     *  4. 寻路队列                                      PathService                  —（按毫秒预算）
 *  4b. 锁点（3.3，第一次走到发 reachSpot）、小地名点亮和锁点看见（3.9a）  LockSpots、PlaceDiscovery、SpotSight  —/dt
 *  5. 怪物、首领（3.6）                            MonsterManager、BossController  edt
     *  6. 主角动作 / 放箭                               PlayerCombat（Player.animate） gdt
     *  7. 箭                                            ArrowManager                 gdt
     *  7b. 元素状态（3.4，燃烧结算；这一帧命中的箭已经叠层） ElementStatus             gdt
     *  8. 石头 / 受伤（→ playerHurt → HurtFlash 闪红）  RockManager → CombatRules.takeHit（翻滚无敌时不扣血）  edt
     *  8b. 回血、倒地、复活、遗落标记（1.7）；传送读条、补药瓶（3.9b）  PlayerLife（同一帧的致命伤先结算）、Waystones  gdt
     *  9. 粒子；掉落物；资源点（4.3）                  ParticlePool、Loot、Resources、ResourceRender   gdt
     * 10. 闪红淡出                                      HurtFlash                    dt
     * 11. 块加载                                        ChunkManager                 —
     * 12. 镜头                                          CameraRig                    dt
     * 12b. 伤害数字（1.3，要在镜头之后）                DamageText                   dt
     * 13. 寻路线                                        PathDebugDraw
     * 14. 小地图                                        Minimap
     * 15. 横幅、提示（2.7a）、任务（3.8）、任务指引和距离（3.16）  AreaBanner、Toast、QuestManager、QuestGuide  dt
     * 15b. NPC（3.7，转身用真实 dt）、对话提示、手机砍树按钮改"交谈"  NpcManager、DialogHost
     * 16. 昼夜光照（4.1）、天气、音乐（4.10）             DayNight、Weather、MusicRouter、Music   dt
     * 17. HUD、状态条、受击方向（1.8）、技能栏、首领血条（3.14）、引导和提示（3.10）  Hud、MainHudUI（HudHost.update）、HitDirection、BossBar、TutorialManager（gdt）、Hint、MajorBanner、CastBar   dt
     * 18. 游戏时间、游玩时间（0.3 新增，放在最后，不影响前面的任何系统）；存档计时 AutoSave.tick（2.4）、刷怪点和首领复活计时   dt
     * 1.3 新增：帧开头 TimeScale.tick；伤害数字放在镜头之后（投影要用这一帧镜头的最终位置，含震动）。
     * dt 分工（实现计划 §3.1 第 11 条）：gdt = 玩法（只受顿帧）、edt = 敌人（顿帧 + 子弹时间）、dt = 真实时间
     */
    update(rawDt: number) {
        if (!this.ready) return;   // start 还在等 shader 加载
        // 限制在 [0, MAX_DT]：卡顿时不一步跨太远；系统时间往回调的那一帧 rawDt 是负数（计划修订 #83）
        const dt = Math.max(0, Math.min(rawDt, MAX_DT));
        const ts = this.timeScale;
        ts.tick(dt);
        const gdt = ts.scaled(dt), edt = ts.scaledEnemy(dt);
        const p = this.player;
        // 坐骑（4.7）：速度 = 坐骑速度 × 地形系数（没骑时步行）；驯服中主角跟着马走，不读移动
        // 5.13：再乘天气倍数（暴风雪 0.85；骑雪狼不受影响）。天气只在这里乘一次：手动移动和沿路径走（advance）都读 p.speed
        p.speed = this.mount.moveSpeed(PLAYER_SPEED) * this.mount.weatherSpeedMul(this.weatherState.id);
        // 5.13：正在驯服的那一群读移动，其他群照常游荡
        const taming = this.taming;
        // 坐骑接管（灵鹿跳跃、灵鹤飞行、被海风吹回）：位置由 Mount 改，不调 movement；移动输入换成世界方向传给它转向
        const takeover = !taming && this.mount.takeover;
        let mdx = 0, mdz = 0;
        if (taming) {
            if (this.anyPanelOpen || this.dlg.open) taming.interrupt("blocked");
            this.input.readMove(this.tameMove);
            taming.update(gdt, this.tameMove.x, this.tameMove.z);
            const h = taming.horse;
            if (h) p.heading = h.heading;   // 主角朝向跟着坐骑
            p.syncNode();
            p.moveDirX = 0; p.moveDirZ = 0;
            this.movement.sprinting = false;
        } else if (takeover) {
            const mv = this.tameMove;
            this.input.readMove(mv);
            if (mv.x || mv.z) {
                // 同 PlayerMovement：方向相对镜头
                const yaw = this.cameraRig.yaw, c = Math.cos(yaw), s = Math.sin(yaw);
                mdx = mv.x * c + mv.z * s; mdz = -mv.x * s + mv.z * c;
            }
            p.moveDirX = 0; p.moveDirZ = 0;
            this.movement.sprinting = false;
        } else {
            this.movement.update(gdt);
            mdx = p.moveDirX; mdz = p.moveDirZ;
        }
        for (const t of this.tamings) if (t !== taming) t.update(gdt, 0, 0);
        this.mount.update(gdt, mdx, mdz);
        if (this.mount.flight.active) p.heading = Math.atan2(this.mount.flight.headingX, this.mount.flight.headingZ);
        if (takeover || this.mount.takeover) p.syncNode();
        // 机关（5.11）：滑翔进上升气流升高；游泳时急流冲着走（目标格还是水才冲，不会被冲上岩石）
        this.fogZones.update(gdt);
        this.mechanisms.update(gdt);
        {
            const up = this.mechanisms.updraftLift(gdt, p.pos.x, p.pos.z, p.locomotion === "glide", p.airHeight <= 0);
            if (up > 0) p.liftGlide(up);
            const f = this.tmpFlow;
            if (p.locomotion === "swim" && this.mechanisms.currentAt(p.pos.x, p.pos.z, f)) {
                const nx = p.pos.x + f.x * gdt, nz = p.pos.z + f.z * gdt;
                if (this.nav.kind(Math.floor(nx / CELL), Math.floor(nz / CELL)) === Cell.Water) p.pull(nx - p.pos.x, nz - p.pos.z);
            }
        }
        // 5.13：跳跃、飞行时额外抬高（extraLift）
        const lift = this.mount.riding || !!this.taming ? MOUNT_RIDE_HEIGHT + this.mount.extraLift : 0;
        if (p.rideLift !== lift) { p.rideLift = lift; p.syncNode(); }
        // 驯服中不砍树、不射箭（攻击键、点地寻路的结果都不处理）
        if (!this.taming) {
            this.chop.update(gdt);
            this.playerInput.update();
        }
        this.fishing.update(gdt, this.input.held("interact"));   // 钓鱼（4.4）：按住 = 收线
        this.home.update(gdt, dt);                              // 家园（4.5）：营火补药、回家读条和冷却（现实时间）
        this.paths.update();
        this.lockSpots.update(p.pos, this.abilities.mask());   // 能力不够时走到也不算到达（#102）
        this.shrines.update();                                 // 神龛（5.12）：到达过的激活、灵息上限
        this.spotRewards.update(p.pos.x, p.pos.z);             // 锁点奖励（5.12）
        this.discovery.update(p.pos.x, p.pos.z);
        this.spotSight.update(dt, p.pos.x, p.pos.z);
        this.sealHint.update(dt, p.pos.x, p.pos.z);
        this.monsters.update(edt, p.pos);
        this.bosses.update(edt);
        p.tickIncoming(edt);
        this.combat.update(gdt);
        this.ultEffects.update(gdt);
        this.arrows.update(gdt);
        this.envElements.update(gdt);
        if (this.blindLeft > 0) {
            this.blindLeft -= gdt;
            if (this.blindLeft <= 0) { this.blindLeft = 0; this.weather.sightMul = 1; }
        }
        this.status.update(gdt);
        this.rules.takeHit(this.rocks.update(edt, p.pos.x, p.centerY, p.pos.z), this.rocks.lastHitFrom);
        this.life.update(gdt);
        this.spiritSight.update(gdt);   // 灵视（5.2）：开着时每秒 5 灵息，耗尽自动关闭。放在 life 之后，同一帧先结算死亡再扣
        this.waystones.update(gdt);   // 传送读条、补药瓶（3.9b）
        this.waystoneRender.update(dt);
        if (this.windmill) { this.windmill.update(gdt); this.windmillRender!.update(gdt); }
        this.particles.update(gdt);
        this.loot.update(gdt);
        this.resources.tier = quality.tier;
        this.resources.update(gdt, p.pos.x, p.pos.z);
        this.resourceRender.update(dt, this.resources.views, this.resources.viewCount);
        this.hurtFlash.update(dt);
        this.chunks.update(p.pos.x, p.pos.z);
        if (!this.cameraRig.updateIntro(dt, p.pos)) this.cameraRig.update(dt, p.pos);   // 开场镜头（3.10）放完后照常跟随
        this.damageText.update(dt);
        this.pathDraw.update(p, this.monsters.monsters);
        this.minimap.update(p.pos, p.heading, this.monsters.monsters, this.navigator.markerTarget);
        this.banner.update(dt, p.pos.x, p.pos.z);
        this.toast.update(dt);
        this.quests.update(dt, p.pos);
        this.guide.update(p.pos.x, p.pos.z);
        this.npcs.update(dt, p.pos);
        // 靠近提示框（"按 E 交谈"那个框）：和交互键同一套优先级，按下 E 做的就是框里写的
        {
            const n = this.promptIn, x = p.pos.x, z = p.pos.z;
            n.action = this.interactNow();
            n.fishing = this.fishing.active;
            n.waystoneActive = false;
            n.resourceKind = "";
            n.name = "";
            if (n.action === "waystone") {
                const i = this.waystones.nearestInRange(x, z);
                n.waystoneActive = i >= 0 && this.waystones.markers[i].active;
            } else if (n.action === "resource") {
                // 刚采完的 0.4 秒里 canInteract 仍为 true（holding，占住交互键免得砍树），但旁边已经没有能采的了：不提示
                const r = this.resources.nearestInteractable(x, z);
                if (!r) n.action = "none";
                else {
                    n.resourceKind = r.kind;
                    const mat = r.node ? r.node.materialId : r.rare ? r.rare.materialId : "";
                    n.name = mat ? materialDef(mat)?.name ?? "" : "";
                }
            } else if (n.action === "home") {
                const b = this.home.nearestBuilding(x, z);
                n.name = b ? homeBuilding(b)?.name ?? "" : "";
            }
            this.dlg.setPrompt(interactPromptText(n, !!this.touch));
            if (this.touch) {
                const label = interactButtonLabel(n.action);
                this.touch.setLabel("chop", label);
                HudHost.setLabel("chop", label);
            }
        }
        this.dayNight.update(p.pos.x, p.centerY, p.pos.z);   // 用上一帧推进后的时钟，晚一帧无所谓
        this.weatherState.update(p.pos.x, p.pos.z);
        this.fogZones.apply(this.weather, p.pos.x, p.pos.z);   // 局部雾（5.11）要在 weather.update 之前写
        this.weather.update(dt, p.pos.x, p.pos.z);
        if (this.exploreFog) this.exploreFog.update(dt, p.pos.x, p.pos.z);   // 雾色用这一帧天气的
        this.musicRouter.update();   // 音乐（4.10）：区域、首领、战斗层、夜晚
        this.music.update(dt);
        this.hud.update(dt);
        this.touch?.update(dt);   // 摇杆不操作时渐变成半透明
        this.hitDir.update(dt);
        // 主界面（状态区、技能盘、任务栏距离；显示内容变了才改）、当前建议（每秒算一次）、说明面板
        HudHost.update(dt);
        this.uptime += dt;
        if (this.advice && this.advice.update(dt) && this.hudModel) this.hudModel.setAdvice(this.advice.top ? this.advice.top.text : "");
        this.helpPanel.update(dt);
        // 引导提示（3.10）：判断用玩法 dt（暂停时不触发），界面用真实 dt；读条或重大横幅压住时操作提示让开
        this.tutorial.update(gdt);
        this.castBar.update();
        this.homeCast.update();
        this.homeRender.update(p.pos.x, p.pos.z);
        // 驯服中画的是马群里那匹马本身（主角在它背上），骑乘节点只在骑着时显示
        // 5.13：每群各画各的；骑乘节点只在骑着的正是这种坐骑时显示
        for (let i = 0; i < this.mountRenders.length; i++) {
            const def = this.tamings[i].mountDef;
            const ridingThis = this.mount.riding && this.mount.ridingDef?.id === def.id;
            this.mountRenders[i].update(dt, this.tamings[i].horses, ridingThis, Math.max(0, this.mount.coatOf(def.id)), p.pos.x, p.pos.z, p.heading);
        }
        this.mountCast.update();
        this.tamingHud.update();
        if (this.fishingHud) this.fishingHud.update();
        this.major.update(dt);
        this.hint.setCovered(this.castBar.showing || this.homeCast.showing || this.mountCast.showing || this.tamingHud.showing || (!!this.fishingHud && this.fishingHud.showing) || (this.major.showing && rectsOverlap(this.hint.place, this.major.place)));
        this.hint.update(dt);
        this.bossBar.update(dt);
        this.clock.advance(dt);
        // 跳过时间：现实 1 秒再推进游戏 60 秒（1 分钟）。只动游戏时钟，玩法 dt 不变
        if (this.skipTimeOn()) this.clock.advance(60 * dt);
        this.worldEdits.update(dt);
        this.cellActions.update(dt);   // 临时冰面到时融化（真实 dt，CellActions 注释）
        // 这一帧的阻挡通知（砍树后格子不会变成阻挡，长回树会）合并成一次（#88 ①）
        this.cellEdits.flush();
        this.saves.addPlayTime(dt);
        // 定时保存和节流补存按帧计时（必接：漏接时不会定时保存，2.4 集成说明 2a）
        this.autoSave.tick(dt);
        // 刷怪点复活计时（2.6），真实 dt
        this.monsters.timers.tick(dt);
        this.bosses.records.tick(dt);   // 首领复活计时（3.6），真实 dt
    }

    /** 圆 (x, z, r 米) 覆盖的格子（格子中心在圆内；落点所在格总算） */
    private forCells(x: number, z: number, r: number, fn: (gx: number, gz: number) => void) {
        const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
        const g0 = Math.floor((x - r) / CELL), g1 = Math.floor((x + r) / CELL);
        const h0 = Math.floor((z - r) / CELL), h1 = Math.floor((z + r) / CELL);
        for (let gx = g0; gx <= g1; gx++) {
            for (let gz = h0; gz <= h1; gz++) {
                const dx = (gx + 0.5) * CELL - x, dz = (gz + 0.5) * CELL - z;
                if ((gx === cx && gz === cz) || dx * dx + dz * dz <= r * r) fn(gx, gz);
            }
        }
    }

    /** 首领临时藤蔓墙恢复原类型（还是藤蔓墙时；已经被改成别的就只忘掉记录） */
    private restoreBossWall(k: string): boolean {
        const w = this.bossWalls.get(k);
        if (!w) return false;
        this.bossWalls.delete(k);
        if (this.nav.kind(w.gx, w.gz) === Cell.VineWall) this.nav.setCellTemp(w.gx, w.gz, w.before);
        return true;
    }

    /**
     * 箭落地 / 停在目标上（ArrowManager.onImpact）：元素箭对格子的作用（设计 05 §4.8、§4.1、§4.5）。
     * 火：落点 ARROW_BURN_RADIUS 内烧（首领临时墙恢复原样、不写永久改动）；冰：ARROW_FREEZE_RADIUS 内冻水；
     * 满蓄（或完美射击）且已获得破岩：ARROW_SMASH_RADIUS 内碎裂岩。能不能射这种元素由 Q 键的解锁判断，这里不再查
     */
    private arrowTerrain(x: number, z: number, element: string, heavy: boolean) {
        if (element === "fire") {
            this.forCells(x, z, ARROW_BURN_RADIUS, (gx, gz) => {
                if (this.restoreBossWall(gx + "," + gz)) return;
                // 火化冰（设计 05 §4.8；5.C 复核 S7）：冰箭冻出的冰面、首领冻湖都能化开
                if (this.nav.kind(gx, gz) === Cell.Ice) this.cellActions.apply("melt", gx, gz);
                else this.cellActions.apply("burn", gx, gz);
            });
        } else if (element === "ice") {
            // 主角脚下的格子不冻（游泳时被冻在冰里，5.C 复核 S3）
            const pgx = Math.floor(this.player.pos.x / CELL), pgz = Math.floor(this.player.pos.z / CELL);
            this.forCells(x, z, ARROW_FREEZE_RADIUS, (gx, gz) => {
                if (gx === pgx && gz === pgz) return;
                this.cellActions.apply("freeze", gx, gz);
            });
        }
        if (heavy && this.abilities.has("breakRock")) {
            this.forCells(x, z, ARROW_SMASH_RADIUS, (gx, gz) => { this.cellActions.apply("smash", gx, gz); });
        }
        // 机关（5.11）：风箭吹雾、雷暴天雷箭引避雷针、冰箭冻急流
        this.mechanisms.arrowImpact(x, z, element);
    }

    /** 落雷表现（避雷针、雷暴引雷）：和天罚同一套粒子 */
    private boltFx(x: number, z: number) {
        const y = groundY(x, z);
        this.particles.emit("glow", x, y + 1, z, 0, 0, 0, 0.25, 2.5);
        for (let i = 0; i < 10; i++) this.particles.burst("spark", x, y + 0.5, z, 6, 0.35, 0.3, 3, 8);
    }

    /** 技能、符文的表现（5.6a / 5.6b 接线）：先用通用粒子；分身模型、陷阱模型等等美术资源 */
    private skillFx(kind: SkillFxKind, x: number, z: number) {
        const y = groundY(x, z);
        switch (kind) {
            case "quake": case "burst": case "mineExploded": case "decoyBlast": case "skyStrike":
                this.particles.emit("glow", x, y + 1, z, 0, 0, 0, 0.25, 2.5);
                for (let i = 0; i < 6; i++) this.particles.burst("spark", x, y + 0.5, z, 6, 0.35, 0.3, 3, 8);
                break;
            case "trapTriggered": case "rainWave": case "echo":
                this.particles.burst("spark", x, y + 0.3, z, 6, 0.35, 0.3, 3, 8);
                break;
            default:
                this.particles.emit("glow", x, y + 0.5, z, 0, 0, 0, 0.2, 1.2);
        }
    }

    /** 交互键在 (x, z) 该不该给驯服：有够近的野生坐骑，而且结果不是 owned / busy / far（这几种不占键） */
    private tameUsable(x: number, z: number): boolean {
        return this.tameTarget(x, z) !== null;
    }

    /** 正在驯服的那一群（5.13：四群同一时间最多一个 active） */
    private get taming(): Taming | null {
        for (const t of this.tamings) if (t.active) return t;
        return null;
    }

    /**
     * 交互键该给哪一群（5.13）：第一群返回 owned / busy / far 以外结果的。
     * 已经有、骑着、召唤中的不占键，让给后面的动作（采集、钓鱼、砍树）
     */
    private tameTarget(x: number, z: number): Taming | null {
        for (const t of this.tamings) {
            const r = t.check(x, z);
            if (r !== "far" && r !== "owned" && r !== "busy") return t;
        }
        return null;
    }

    // ── FGUI 界面（背包、角色）──

    /** 舞台变了：主界面任务栏的位置、提示卡片区跟着重算（FGUI 主界面没打开时也要算，点击挡板和提示卡片要用） */
    private onHudResize() {
        if (this.hudModel) this.hudModel.resize(Laya.stage.width, Laya.stage.height);
    }

    /** 还有没有开着的面板（旧面板或 FGUI 界面） */
    private get anyPanelOpen(): boolean {
        return Panel.anyOpen || this.fguiOpen > 0;
    }

    /** 开关一个 FGUI 界面：开着就关，关着就开（UIMgr 会关掉其他 DIALOG） */
    private toggleUI(funID: number) {
        const ui = UIMgr.ins.getUI(funID);
        if (ui && ui.isOpenning()) UIMgr.ins.closeUI(funID);
        else UIMgr.ins.openUI(funID);
    }

    /** 关掉开着的 FGUI 界面；返回有没有关掉 */
    private closeFguiPanels(): boolean {
        let closed = false;
        for (const id of [FunID.BAG, FunID.CHARACTER, FunID.DIALOG, FunID.TALENT, FunID.SKILL, FunID.MOUNT, FunID.WORLD_MAP]) {
            const ui = UIMgr.ins.getUI(id);
            if (!ui || !ui.isOpenning()) continue;
            UIMgr.ins.closeUI(id);
            closed = true;
        }
        return closed;
    }

    /** 装备、金币、等级变化后刷新背包和角色界面（没打开时它们直接返回） */
    private refreshFguiPanels() {
        (UIMgr.ins.getUI(FunID.BAG) as BagUI | undefined)?.refresh();
        (UIMgr.ins.getUI(FunID.CHARACTER) as CharacterUI | undefined)?.refresh();
        (UIMgr.ins.getUI(FunID.TALENT) as TalentUI | undefined)?.refresh();
        (UIMgr.ins.getUI(FunID.SKILL) as SkillUI | undefined)?.refresh();
    }

    /** 舞台坐标 (x, y) 落在开着的 FGUI 界面上（手机：面板开着时点面板外的背包按钮才算切换） */
    private fguiHit(x: number, y: number): boolean {
        for (const id of [FunID.BAG, FunID.CHARACTER, FunID.DIALOG, FunID.TALENT, FunID.SKILL, FunID.MOUNT]) {
            const ui = UIMgr.ins.getUI(id);
            const v = ui && ui.isOpenning() ? ui.displayObject : null;
            if (!v) continue;
            const r = v.localToGlobalRect(0, 0, v.width, v.height);
            if (x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height) return true;
        }
        return false;
    }

    /** 依次销毁各系统（start 没完成时部分系统还没创建，所以都用 ?.） */
    destroy() {
        // 机关撤掉箭靶、注销读数；局部雾归零（5.11）
        if (this.mechanisms) this.mechanisms.destroy();
        if (this.unregisterFog) { this.unregisterFog(); this.unregisterFog = null; }
        if (this.weather) this.weather.localFog = 0;
        this.destroyed = true;
        this.ready = false;
        this.saveNotices?.destroy();
        this.autoSave?.destroy();
        this.unregisterTime();
        this.unregisterSkip();
        this.unregisterAccount();
        this.unregisterArea();
        this.unregisterDayNight();
        this.unregisterWindmill();
        this.dayNight?.destroy();
        this.weatherState?.destroy();
        this.exploreFog?.destroy();
        this.exploreFog = null;
        this.unregisterQuality();
        this.xpRewards?.destroy();
        this.sfx?.destroy();
        this.musicRouter?.destroy();
        this.music?.destroy();
        this.audio?.destroy();
        this.life?.destroy();
        this.deathMarkerView?.destroy();
        this.rules?.destroy();
        this.status?.destroy();
        this.loot?.destroy();
        this.lootView?.destroy();
        Laya.stage.off(Laya.Event.RESIZE, this, this.onHudResize);
        if (this.hudModel) this.hudModel.onEventArea = null;
        this.hudModel = null;
        UIMgr.ins.closeUI(FunID.MAIN_HUD);
        HudHost.reset();
        this.bossBar?.destroy();
        this.combat?.destroy();
        this.bosses?.destroy();   // 要在 monsters 之前：先注销外部目标
        this.resourceRender?.destroy();
        this.fishingHud?.destroy();
        this.homeCast?.destroy();
        this.homePanel?.destroy();
        this.craftPanel?.destroy();
        this.gmGrants?.destroy();
        this.chopWood?.destroy();
        this.mountCast?.destroy();
        this.tamingHud?.destroy();
        for (const r of this.mountRenders) r.destroy();
        for (const t of this.tamings) t.destroy();
        this.mount?.destroy();
        this.homeRender?.destroy();
        this.home?.destroy();
        this.fishing?.destroy();
        this.resources?.destroy();   // 同上：注销矿脉箭靶
        this.monsters?.destroy();
        this.damageText?.destroy();
        this.hitFeedback?.destroy();
        this.worldEdits?.destroy();
        this.cellEdits?.destroy();
        this.playerInput?.destroy();
        this.input?.destroy();
        this.hud?.destroy();
        this.hitDir?.destroy();
        this.hurtFlash?.destroy();
        this.minimap?.destroy();
        this.banner?.destroy();
        this.toast?.destroy();
        UIMgr.ins.closeAll();
        PanelHost.deps = null;
        this.helpPanel?.destroy();
        this.dlg?.destroy();
        this.npcs?.destroy();
        this.quests?.destroy();
        this.spotSight?.destroy();
        this.tutorial?.destroy();
        this.hint?.destroy();
        this.major?.destroy();
        this.castBar?.destroy();
        this.waystoneRender?.destroy();
        this.windmillRender?.destroy();
        this.windmill?.destroy();
        this.waystones?.destroy();
        this.abilities?.destroy();
        events.offAll(this);
        setChunkStamp(null);
        setHeightHook(null);
        setSpiritBridgeNight(() => false);
        clearBossLairs();
        this.uiAssets?.destroy();
        Laya.stage.offAllCaller(this);
        this.debugPanel?.destroy();
        this.touch?.destroy();
        destroyUiLayers();
    }
}

