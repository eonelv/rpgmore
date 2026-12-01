export enum EvtModule {
    CoreEvent = 1,

    Battle,  // 战斗模块
    Item,    // 物品模块
    SystemEvent, // 系统事件
    Skill,   // 技能模块
    Skin,    // 皮肤模块
    Relic,   // 圣遗物模块
    Player,  // 玩家培养模块
    ShopingMall, // 商城模块
    Guide,   // 新手引导模块
    LevelReward, // 关卡通关奖励模块
    BountyTask, // 悬赏任务模块
    PatrolReward, // 巡游奖励模块
    SevenDaySignIn, // 七日签到模块
    OnlineReward, // 在线奖励模块
    DailyGift, // 每日礼包模块
    Treasure, // 寻宝模块
    RelicLottery, // 圣遗物祭坛模块
    MonsterIdent, // 怪物图鉴模块
    Invite, // 邀请奖励模块
    RankList, // 排行榜模块
    Mail, // 邮件模块
    Duplicate, // 副本模块
    BattleSpeedup, // 战斗加速
    Vip, // VIP模块
    SidebarReward, // 抖音侧边栏复访奖励
    StaminaBuy, // 购买体力
    CoinPush, // 推币机模块（局内玩法 ↔ UI，事件见 CoinPushEvent）
}
