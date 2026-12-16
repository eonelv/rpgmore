const main = document.querySelector("main"),
  nav = document.querySelector("nav");
const names =
  "探索 战斗 触屏 竖屏探索 大地图 背包装备 装备对比 素材 竖屏背包 角色装备 属性 世界能力 对话 选项 制作 营火料理 药炉 家园建筑 营火休息 仓库装备 仓库素材 操作 当前建议 消息记录 钓鱼 驯马 传送 区域与引导 重要事件 控件状态 饰品选择 筛选为空 卸下失败 交谈提示 调试面板".split(
    " ",
  );
const each = (xs, fn) => xs.map(fn).join("");
const pos = (x, y, s, w = "", extra = "") =>
  `<div class="pos" style="left:${x}px;top:${y}px;${w ? "width:" + w + "px;" : ""}${extra}">${s}</div>`;
const artNames =
  "icon_bow_02 icon_armor_02 icon_trinket_02 icon_trinket_01 icon_bow_01 icon_armor_01 icon_mat_oak icon_mat_plantain icon_mat_copper icon_mat_wolfHide icon_mat_crucian icon_mat_windbell hud_potion hud_bag hud_map hud_gold hud_scatter hud_leap hud_lock hud_speed hud_horse hud_wind hud_fire hud_quest hud_mill hud_house hud_workshop hud_chest icon_mat_daisy icon_mat_maple hud_boar hud_grill".split(
    " ",
  );
const links = {
  hud_bow: 0,
  hud_oak: 6,
  icon_mat_creekFish: 10,
  icon_mat_mapleHeart: 29,
  icon_mat_boarBristle: 30,
  dlg_badge: 25,
  dlg_mark_quest: 23,
  dlg_mark_talk: 14,
  dlg_mark_bye: 28,
  ab_wind: 21,
  ab_fire: 22,
};
function img(id, n = 44, p = "MainHud") {
  if (id === "hero") return '<img class="hero" src="src/hero.png">';
  if (id === "hud_person") return face(n);
  const index = links[id] ?? artNames.indexOf(id);
  if (index < 0)
    return `<img width="${n}" height="${n}" src="../../../FGUIProject/assets/${p}/img/${id}.png">`;
  return `<i class="sprite" data-item="${id}" style="width:${n}px;height:${n}px;background-image:url(src/${index < 16 ? "loot" : "actions"}.png);background-position:${((index % 4) * 100) / 3}% ${(Math.floor((index % 16) / 4) * 100) / 3}%"></i>`;
}
function face(n) {
  return `<span class="face" style="width:${n}px;height:${n}px"></span>`;
}
const icon = (id, n) => img("hud_" + id, n);
const key = (k) => `<kbd>${k}</kbd>`;
const row = (a, b) => `<div class="spread">${a}${b}</div>`;
const btn = (t, c = "") => `<div class="action ${c}">${t}</div>`;
const bar = (v, c = "#83deca", h = 9) =>
  `<div class="track" style="height:${h}px"><div style="width:${v}%;background:${c}"></div></div>`;
const grid = (cols, s) =>
  `<div class="grid" style="grid-template-columns:repeat(${cols},1fr)">${s}</div>`;
const money = '<div class="row">' + icon("gold", 28) + "<b>12,860</b></div>";
const panel = (title, tabs, i, body, right = money) =>
  `<section class="panel"><header><div class="row"><h1>${icon({ 背包: "bag", 角色: "person", 制作: "workshop", 家园: "house", 说明: "quest", 大地图: "map", 控件状态: "mill" }[title], 58)}${title}</h1><div class="tabs">${each(tabs.split(" "), (t, j) => `<div class="tab ${i === j ? "on" : ""}">${t}</div>`)}</div></div><div class="row">${right}<span class="close">×</span></div></header>${body}</section>`;
const chips = (s, i = 0) =>
  '<div class="row">' +
  each(
    s.split(" "),
    (t, j) => `<div class="chip ${i === j ? "on" : ""}">${t}</div>`,
  ) +
  "</div>";
const gear = "bow_02 armor_02 trinket_02 trinket_01 bow_01 armor_01".split(" ");
const colors = ["#907960", "#4f993e", "#207abb", "#9a4ac2", "#de7016"];
function slots(count, used, cols = 10, sel = 0) {
  return `<div class="grid" style="grid-template-columns:repeat(${cols},60px)">${each(
    Array.from({ length: count }),
    (_, i) => {
      const q = Math.max(0, 3 - Math.floor(i / 6)),
        c = colors[q];
      return i < used
        ? `<div class="slot ${i === sel ? "sel" : ""}" style="border-color:${c};background:linear-gradient(150deg,#fffdf7,color-mix(in srgb,${c} 22%,white))">${img("icon_" + gear[(i + Math.floor(i / 5)) % 6], 46, "Common")}<span class="rank" style="color:${c}">${"◆".repeat(q)}</span></div>`
        : '<div class="slot"></div>';
    },
  )}</div>`;
}
const mats =
  "oak plantain copper wolfHide crucian windbell maple daisy boarBristle creekFish mapleHeart".split(
    " ",
  );
const matNames =
  "橡木 车前草 铜矿 狼皮 鲫鱼 风铃草 枫木 野菊 猪鬃 溪鱼 枫心木".split(" ");
const mat = (i, n = 52) => img("icon_mat_" + mats[i], n, "Common");
const matRow = (i, num) =>
  row(
    '<div class="row">' + mat(i) + matNames[i] + "</div>",
    "<b>× " + num + "</b>",
  );
const stats = (items) =>
  each(
    items,
    ([a, b]) =>
      `<div class="spread stat"><span>${a}</span><strong>${b}</strong></div>`,
  );
function detail(worn = false) {
  return `<div class="row">${img("icon_bow_02", 94, "Common")}<div><h2 style="color:#823c9d">长风弓</h2><small>史诗　·　弓　 /　等级 18</small></div></div><hr>${stats(
    [
      ["攻击力", "128"],
      ["暴击率", "+ 4.0%"],
      ["风元素伤害", "+ 8.0%"],
    ],
  )}<hr><b>◆　伺机</b><p style="margin:10px 0 20px">翻滚后 2 秒内下一箭必定暴击。</p>${worn ? "<small>已装备　·　弓</small>" : '<em>↑ 攻击力 +16</em>　 <span style="color:#bc3e2c">↓ 暴击率 −2%</span>'}`;
}
function bag(i) {
  const mobile = i === 8;
  let body =
    '<div class="spread">' +
    chips("全部 弓 衣服 饰品") +
    '<small>23 / 60</small></div><div style="height:10px"></div>' +
    chips("全部 优秀+ 精良+ 史诗+ 传说") +
    '<div style="height:16px"></div>' +
    slots(60, 23, 10, i === 30 ? 2 : 0);
  const info =
    '<div class="inset detail" style="height:510px;position:relative">' +
    detail() +
    pos(24, 435, btn("装 备"), 345) +
    "</div>";
  body = mobile
    ? body +
      '<hr><div class="inset">' +
      detail() +
      "<br>" +
      btn("装 备") +
      "</div>"
    : '<div style="display:grid;grid-template-columns:676px 1fr;gap:28px"><div>' +
      body +
      "</div>" +
      info +
      "</div>";
  if (i === 30)
    body = body
      .replace(
        detail(),
        detail()
          .replace(img("icon_bow_02", 94), img("icon_trinket_02", 94))
          .replace("长风弓", "护身符")
          .replace("·　弓", "·　饰品")
          .replace("攻击力", "精通")
          .replace("↑ 攻击力 +16", "↑ 精通 +16"),
      )
      .replace(btn("装 备"), row(btn("装到饰品 1"), btn("装到饰品 2")));
  if (i === 6)
    body += pos(
      112,
      254,
      '<div class="box" style="padding:22px"><small>当前装备　 /　弓</small><hr><div class="row">' +
        img("icon_bow_01", 60, "Common") +
        "<h2>猎弓</h2>　精良</div><hr>" +
        stats([
          ["攻击力", "112"],
          ["暴击率", "+ 6.0%"],
          ["风元素伤害", "+ 8.0%"],
        ]) +
        "</div>",
      356,
    );
  if (i === 7)
    body =
      "<h2>素材袋　<small>11 种　 ·　按来源区域排列</small></h2><br>" +
      grid(
        3,
        each(
          mats,
          (_, j) =>
            '<div class="inset" style="padding:17px 24px">' +
            matRow(j, [42, 22, 16, 8, 3, 2, 7, 5, 12, 3, 1][j]) +
            "</div>",
        ),
      );
  return panel("背包", "装备 素材", i === 7 ? 1 : 0, body);
}
function character(i) {
  const power = '<div class="center"><small>战 力</small><h1>2,486</h1></div>';
  let body =
    pos(
      40,
      146,
      each(
        ["弓", "衣服", "饰品 1", "饰品 2"],
        (t, j) =>
          `<div class="line row ${j ? "" : "on"}" style="height:96px">${img("icon_" + gear[j], 58, "Common")}<div><small>${t}</small><h3>${["长风弓", "皮甲", "护身符", "铜戒"][j]}</h3></div></div>`,
      ),
      230,
    ) +
    pos(
      286,
      116,
      '<div class="art showcase" style="height:490px">' +
        img("hero", 342, "Character") +
        "</div>",
      390,
    ) +
    pos(
      696,
      116,
      '<div class="inset">' +
        detail(true) +
        "<br><br>" +
        btn("卸 下", "warm") +
        "</div>",
      430,
    );
  if (i === 10)
    body = grid(
      2,
      each(
        ["基础属性", "战斗与元素"],
        (t, j) =>
          '<div class="inset" style="height:488px"><h2>' +
          t +
          "</h2><hr>" +
          each(
            (j
              ? "attackSpeed cdr mastery windDmg fireDmg iceDmg thunderDmg"
              : "maxHp maxStamina atk def critRate critDmg moveSpeed"
            ).split(" "),
            (id, k) =>
              `<div class="spread stat" style="height:52px;padding:0 14px"><div class="row">${img("st_" + id, 30, "Character")}${(j ? "攻击速度 冷却缩减 精通 风元素伤害 火元素伤害 冰元素伤害 雷元素伤害" : "生命上限 灵息上限 攻击力 防御力 暴击率 暴击伤害 移动速度").split(" ")[k]}</div><em>${(j ? "1.20 8% 42 18% 6% 0% 0%" : "1860 120 328 96 18% 150% 6.5").split(" ")[k]}</em></div>`,
          ) +
          "</div>",
      ),
    );
  if (i === 11)
    body =
      "<h2>已获得　2 / 13　 <small>击败首领或探索锁点，解锁新的能力。</small></h2><br>" +
      grid(
        4,
        each(
          "wind fire swim ice climb spiritSight glide thunder heatResist breakRock poisonResist coldResist seafaring".split(
            " ",
          ),
          (id, k) =>
            `<div class="ability row line ${k < 2 ? "on" : ""}" style="height:96px;margin:0">${img("ab_" + id + (k < 2 ? "" : "_off"), 54, "Character")}<div>${"风箭 火箭 游泳 冰箭 攀爬 灵视 滑翔 雷箭 耐热 破岩 避毒 御寒 渡海".split(" ")[k]}<br><small>${k < 2 ? "✓ 已获得" : "未解锁 · " + "原 丘 明月湖 湖心岛 迷雾林 栖霞谷 苍龙岭 苍龙岭 落日原 乱石林 落星泽 家园 家园".split(" ")[k]}</small></div></div>`,
        ),
      );
  return panel("角色", "装备 属性 世界能力", i - 9, body, power);
}
function terrain(big) {
  return (
    '<div class="terrain">' +
    (big
      ? pos(517, 54, "<b>◆ 风车岗</b>") +
        pos(112, 383, "<b>● 十里亭驿</b>") +
        pos(437, 252, "<b>牧歌坪</b>")
      : "") +
    "<span>➤</span></div>"
  );
}
function mapPage() {
  return panel(
    "大地图",
    "长风原",
    0,
    '<div style="display:grid;grid-template-columns:820px 1fr;gap:22px"><div class="inset" style="height:494px;overflow:hidden;padding:0">' +
      terrain(true) +
      '</div><div class="inset"><h2>图例</h2><hr>' +
      stats([
        ["▲　我的位置", ""],
        ["<b>◆</b>　任务目标", ""],
        ["<em>●</em>　已激活风铃石", ""],
        ["▧　未探索区域", ""],
      ]) +
      "<hr><p>点选目的地自动前往。</p><br><p>点亮风铃石后，点击图标即可传送。</p></div></div>",
    key("M"),
  );
}
const circle = (id, d, k = "") =>
  `<div class="circle ${id}" style="width:${d}px;height:${d}px">${icon(id, Math.round(d * 0.72))}${k ? key(k) : ""}</div>`;
function hud(i) {
  const tall = i === 3,
    touch = tall || i === 2,
    boss = i === 1,
    w = tall ? 750 : 1334,
    h = tall ? 1334 : 750;
  let out = pos(
    24,
    24,
    `<div class="vitals">${face(98)}<div class="level">18</div><div class="player">${row("<strong>行者</strong>", "<small>在线 00:42:16</small>")}<div class="health">${bar(78, "#fc5943", 21)}<b>1,450 / 1,860</b></div>${bar(80, "#45ddd3", 11)}${bar(35, "#ffb81e", 6)}${bar(59, "#a9e158", 4)}</div></div>`,
    354,
  );
  out += pos(
    w - 196,
    24,
    '<div class="circle" style="width:170px;height:170px;overflow:hidden;border:5px solid #ffdda0">' +
      terrain(false) +
      "</div>" +
      pos(72, -6, key("北")) +
      '<div class="center place"><strong>牧歌坪</strong>　晴　08:20</div>',
    170,
  );
  out += each(["map", "bag", "person", "quest"], (id, j) =>
    pos(
      w - 270,
      22 + j * 58,
      circle(id, 48, touch ? "" : ["M", "I", "C", ""][j]) +
        (j === 3
          ? pos(
              -44,
              10,
              '<small class="shadow" style="color:white">说明</small>',
            )
          : ""),
    ),
  );
  if (!boss)
    out += pos(
      tall ? 24 : w - 306,
      tall ? 268 : 264,
      '<div class="quest task"><b>风起长原</b><p>赶走骚扰牧场的狼群　<em>4/6</em></p><small>牧歌坪　·　向东北前进</small></div>',
      282,
    );
  if (i === 0)
    out += pos(
      1028,
      400,
      '<div class="quest advice"><em>建议　·　激活附近的风铃石</em></div>',
      282,
    );
  if (touch) {
    out += pos(
      58,
      h - 220,
      '<div class="circle" style="width:156px;height:156px;background:#142c3455"><div class="circle" style="width:70px;height:70px;background:#efeccc88"></div></div>',
    );
    out += each(
      [
        "bow",
        "scatter",
        "leap",
        "lock",
        "potion",
        "horse",
        "speed",
        "oak",
        "wind",
      ],
      (id, j) =>
        pos(
          w - [170, 178, 258, 334, 96, 216, 292, 368, 414][j],
          h - [180, 285, 237, 165, 267, 80, 108, 80, 164][j],
          circle(id, j ? 64 : 120) +
            (j === 7
              ? pos(-41, 19, '<strong class="shadow">交互</strong>')
              : ""),
        ),
    );
  } else {
    out += pos(
      26,
      h - 94,
      '<div class="row">' +
        circle("potion", 56, "F") +
        circle("horse", 56, "X") +
        circle("wind", 56, "Q") +
        '<span class="shadow">风箭</span></div>',
    );
    out += pos(
      w - 492,
      h - 128,
      '<div class="row" style="gap:18px">' +
        each(["scatter", "leap", "lock", "speed", "bow"], (id, j) =>
          circle(id, [68, 68, 68, 68, 104][j], ["1", "2", "3", "空格", "J"][j]),
        ) +
        "</div>",
    );
  }
  if (boss)
    out +=
      pos(0, 0, "", w, "height:750px;box-shadow:inset 0 0 68px #ba332588") +
      pos(
        402,
        18,
        '<div class="hint boss"><h2>裂风狼王　<small>狂暴</small></h2><div style="position:relative">' +
          bar(21, "#ff8b52", 14) +
          pos(120, 0, "", 3, "height:14px;background:white") +
          pos(289, 0, "", 3, "height:14px;background:white") +
          "</div></div>",
        530,
      ) +
      pos(
        754,
        285,
        '<b class="shadow" style="font: bold italic 48px Georgia">1,286 !</b>',
      ) +
      pos(
        488,
        416,
        '<strong class="shadow" style="color:#ff806c;font-size:40px">◀</strong>',
      ) +
      pos(
        931,
        645,
        '<div class="circle" style="color:white;background:#0c1a21dd;width:58px;height:58px">3.2</div>',
      );
  if (i === 0)
    out +=
      pos(
        354,
        662,
        '<div class="hint">' + key("E") + "　采集　风铃草</div>",
        246,
      ) +
      pos(
        28,
        170,
        '<div class="quest row pickup">' +
          mat(0, 32) +
          "橡木　<em>+ 3</em></div>",
      );
  const msgs = [
    "鲫鱼　·　按住 " +
      key("E") +
      ' 收线，松开放线<div style="background:#071c23;margin:14px 0;height:16px;position:relative">' +
      pos(140, 0, "", 128, "height:16px;background:#3eaa87") +
      pos(190, -5, "", 5, "height:26px;background:#fff6c7") +
      "</div>" +
      bar(56),
    "方向不对！　长按 " +
      key("D") +
      "　向右 →　　还能失衡 2 次" +
      bar(67, "#efbd6e"),
    "正在传送至十里亭驿…" + bar(72),
    key("W") +
      " " +
      key("A") +
      " " +
      key("S") +
      " " +
      key("D") +
      "　移动　　右键点击地面自动前往",
    "",
  ];
  if (i >= 24 && i < 28)
    out += pos(322, 544, '<div class="hint">' + msgs[i - 24] + "</div>", 510);
  if (i === 27 || i === 28)
    out += pos(
      367,
      110,
      '<div class="center shadow" style="background:linear-gradient(90deg,transparent,#102329bb,transparent);padding:12px"><b>◇　' +
        (i === 27 ? "长 风 原" : "世界能力已解锁") +
        '　◇</b><h1 style="font-size:50px;color:white">' +
        (i === 27 ? "牧歌坪" : "风 箭") +
        "</h1></div>",
      600,
    );
  return out;
}
function dialog(choice) {
  return (
    pos(
      68,
      496,
      '<div class="box speech" style="height:216px;padding:26px 44px"><div class="row">' +
        img("dlg_badge", 36, "Dialog") +
        '<h2>驿丞</h2>　<small>十里亭驿</small></div><hr><p style="font-size:22px;line-height:1.8">' +
        (choice
          ? "这阵子狼群总往牧歌坪闯，牧场主快撑不住了。<br>你若肯帮忙，驿站记你的情。"
          : "醒了就好。三天前我们在望乡坡下捡到你，身上只有一枚古怪的箭簇。") +
        "</p></div>",
      1198,
    ) +
    (choice
      ? pos(
          896,
          248,
          each(
            ["我去看看狼群的事", "问问失踪的女儿", "告辞"],
            (s, j) =>
              '<div class="box row choice" style="height:56px;margin-bottom:18px;padding:12px 22px">' +
              img("dlg_mark_" + ["quest", "talk", "bye"][j], 28, "Dialog") +
              s +
              "</div>",
          ),
          370,
        )
      : pos(
          1036,
          647,
          "<small class='continue'>2 / 3　　点击继续　<b>▼</b></small>",
        ))
  );
}
function craft(i) {
  const data =
    i === 14
      ? [
          ["猎弓", "橡木 42/10　狼皮 8/2　金币 200", "bow"],
          ["布衣", "狼皮 8/4　车前草 22/4　金币 200", "person"],
          ["铜戒", "铜矿 16/6　金币 200", "gold"],
          ["长风弓", "橡木 42/20　狼皮 8/6　铜矿 16/4　金币 600", "bow"],
          ["皮甲", "狼皮 8/12　铜矿 16/4　金币 600", "person"],
        ]
      : [
          ["烤鱼", "任意鱼 3/2　·　回复 30% 生命", 4],
          ["草药汤", "车前草 22/3　鲫鱼 3/1　·　脱战回血翻倍，持续 10 分钟", 1],
        ];
  let body =
    i === 16
      ? '<div class="art center" style="height:450px"><div>' +
        icon("lock", 90).replace("<img", '<img style="margin:0 auto 20px"') +
        "<h2>药炉尚未开放</h2><br>等待药师入住家园后解锁。</div></div>"
      : each(
          data,
          ([t, c, id], j) =>
            '<div class="line spread" style="height:78px"><div class="row">' +
            (i === 15
              ? j
                ? mat(id)
                : icon("grill", 54)
              : img("icon_" + gear[[4, 5, 3, 0, 1][j]], 56)) +
            '<div style="width:160px">' +
            t +
            "<br><small>" +
            (i === 15 ? "已有 2 份" : j < 3 ? "普通" : "优秀") +
            "</small></div>" +
            c +
            "</div>" +
            btn(j === 4 ? "缺 4 张狼皮" : "制作", j === 4 ? "off" : "") +
            "</div>",
        ) + (i === 14 ? pager : "");
  return panel("制作", "工坊 营火 药炉", i - 14, body);
}
const pager =
  '<div class="row" style="justify-content:center">' +
  btn("上一页", "off") +
  "　1 / 2　" +
  btn("下一页") +
  "</div>";
function home(i) {
  let body = "";
  if (i === 17)
    body = grid(
      2,
      each(
        ["营火", "仓库", "工坊", "马厩", "药瓶架", "民居"],
        (t, j) =>
          `<div class="inset">${row('<div class="row">' + icon(["fire", "chest", "workshop", "horse", "potion", "house"][j], 78) + "<h2>" + t + "</h2></div>", btn(j ? "建造" : "已满级", j ? "" : "off"))}<br><small>${["休息并补满药瓶", "橡木 30　铜矿 10　金币 2,000", "橡木 40　铜矿 20　金币 3,000", "橡木 30　狼皮 10　金币 2,000", "车前草 20　铜矿 10　金币 1,500", "任意木材 30　金币 1,500"][j]}</small></div>`,
      ),
    );
  if (i === 18)
    body =
      '<div class="art center" style="height:490px"><div>' +
      icon("fire", 112).replace("<img", '<img style="margin:auto"') +
      '<h2>在营火旁休息</h2><p>时间将推进至下一个所选时刻，并补满药瓶。</p><br><br><div class="row">' +
      each(["清晨", "正午", "黄昏", "午夜"], (t) => btn("休息到" + t)) +
      btn("做料理", "warm") +
      "</div></div></div>";
  if (i >= 19)
    body =
      row(
        chips("装备 素材", i - 19),
        "<small>点击左侧存入　 /　 点击右侧取出</small>",
      ) +
      "<br>" +
      grid(
        2,
        each(
          ["背包", "仓库"],
          (t, j) =>
            '<div class="inset"><h2>' +
            t +
            "　<small>" +
            (j ? "取出" : "存入") +
            "</small></h2><hr>" +
            (i === 19
              ? slots(28, j ? 8 : 23, 7, -1)
              : each([0, 1, 2, 3, 4], (k) =>
                  matRow(k, [42, 22, 16, 8, 3][k] + j),
                )) +
            "</div>",
        ),
      );
  return panel("家园", "建筑 营火 仓库", Math.min(2, i - 17), body);
}
function help(i) {
  const rows = [
    [
      ["W A S D", "移动"],
      ["鼠标右键", "点地面自动前往，点树走过去砍"],
      ["J / 鼠标左键", "按住连射，自动瞄准最近的敌人"],
      ["K", "按住蓄力，松开发射"],
      ["空格", "翻滚，躲开地上的红圈"],
      ["Shift", "按住冲刺，消耗灵息"],
      ["E", "交谈、采集、开宝箱、钓鱼、驯马"],
    ],
    [
      ["主线 · 风起长原", "前往牧歌坪，赶走骚扰牧场的狼群。"],
      ["探索", "靠近风铃石并激活，以后可从大地图传送。"],
      ["成长", "打开背包对比装备，查看攻击力变化。"],
    ],
    [
      ["刚刚", "获得　橡木 × 3"],
      ["1 分钟前", "发现　牧歌坪"],
      ["3 分钟前", "任务更新　风起长原"],
      ["6 分钟前", "激活风铃石　十里亭驿"],
    ],
  ][i - 21];
  return panel(
    "说明",
    "操作 当前建议 消息记录",
    i - 21,
    '<div class="inset">' +
      each(
        rows,
        ([l, r]) =>
          '<div class="row stat" style="height:52px;padding:0 24px"><div style="width:222px">' +
          (i === 21 ? key(l) : "<b>" + l + "</b>") +
          "</div>" +
          r +
          "</div>",
      ) +
      "</div><br>" +
      (i === 21 ? pager : ""),
    "",
  );
}
function kit() {
  return panel(
    "控件状态",
    "通用",
    0,
    each(
      [
        [
          "操作",
          btn("装备") +
            btn("卸下", "warm") +
            btn("材料不足", "off") +
            chips("全部 精良+ 史诗+", 1),
        ],
        [
          "品质",
          each(
            colors,
            (c, j) =>
              '<div class="row" style="width:155px"><div class="slot" style="border-color:' +
              c +
              '">' +
              img("icon_bow_02", 44, "Common") +
              '<span class="rank" style="color:' +
              c +
              '">' +
              "◆".repeat(j) +
              "</span></div>" +
              ["普通", "优秀", "精良", "史诗", "传说"][j] +
              "</div>",
          ),
        ],
        [
          "空与选中",
          slots(5, 2, 5) + "<small>没有符合条件的装备，请调整筛选。</small>",
        ],
        [
          "技能",
          circle("scatter", 62, "1") +
            circle("leap", 62, "2") +
            circle("lock", 62, "3") +
            "<small>未解锁　·　保留槽位</small>",
        ],
        [
          "变动",
          '<em>↑ 攻击力 +16</em>　 <span style="color:#bc3e2c">↓ 暴击率 −2%</span>　' +
            key("E") +
            "　交互",
        ],
      ],
      ([l, r]) =>
        '<div class="row line" style="height:88px"><h2 style="width:162px">' +
        l +
        "</h2>" +
        r +
        "</div>",
    ),
    "",
  );
}
function extra(i) {
  if (i === 30) return bag(i);
  if (i === 31)
    return panel(
      "背包",
      "装备 素材",
      0,
      row(chips("全部 弓 衣服 饰品", 3), "<small>23 / 60</small>") +
        "<br>" +
        chips("全部 优秀+ 精良+ 史诗+ 传说", 4) +
        '<div class="art center" style="height:372px"><div><h2>没有传说饰品</h2><br><p>试试其他品质，或清除筛选查看全部装备。</p><br>' +
        btn("清除筛选") +
        "</div></div>",
    );
  if (i === 32)
    return character(9).replace(
      btn("卸 下", "warm"),
      btn("背包已满，不能卸下", "off"),
    );
  if (i === 33)
    return (
      hud(33) +
      pos(
        522,
        564,
        '<div class="hint">' + key("E") + "　交谈　·　驿丞</div>",
        290,
      )
    );
  return (
    hud(34) +
    pos(
      24,
      274,
      '<div class="box" style="padding:22px"><h2>GM　<small>调试模式</small></h2><hr>' +
        stats([
          ["长风原　·　牧歌坪", "晴　08:20"],
          ["坐骑　未骑乘", "家园　已开放"],
        ]) +
        "<hr>" +
        grid(
          4,
          each(
            "叶簇面片 松枝 蕨叶 树干 地面 石头其他 MSAA 天气粒子".split(" "),
            (t, j) =>
              '<div class="chip ' +
              (j === 6 ? "" : "on") +
              '">' +
              (j === 6 ? "○ " : "✓ ") +
              t +
              "</div>",
          ),
        ) +
        "</div>",
      554,
    ) +
    pos(24, 594, btn("GM　收起"))
  );
}
let current = 0;
const proof = location.search.includes("proof");
nav.innerHTML =
  "<button>←</button><select>" +
  each(
    names,
    (t, i) =>
      "<option>" + String(i + 1).padStart(2, "0") + "　" + t + "</option>",
  ) +
  "</select><button>→</button>";
if (proof) nav.style.display = "none";
function draw(i) {
  current = i;
  nav.children[1].selectedIndex = i;
  const tall = i === 3 || i === 8,
    w = tall ? 750 : 1334,
    h = tall ? 1334 : 750;
  const scale = proof ? 1 : Math.min(innerWidth / w, (innerHeight - 64) / h);
  main.style.cssText = `width:${w}px;height:${h}px;transform:scale(${scale});left:${(innerWidth - w * scale) / 2}px;top:${(innerHeight - (proof ? 0 : 64) - h * scale) / 2}px`;
  main.dataset.page = i + 1;
  main.className =
    ((i >= 4 && i <= 23 && i !== 12 && i !== 13) || (i >= 29 && i <= 32)
      ? "dark "
      : "") + (tall ? "portrait" : "");
  main.innerHTML =
    i < 4 || (i >= 24 && i <= 28)
      ? hud(i)
      : i === 4
        ? mapPage()
        : i <= 8
          ? bag(i)
          : i <= 11
            ? character(i)
            : i <= 13
              ? dialog(i === 13)
              : i <= 16
                ? craft(i)
                : i <= 20
                  ? home(i)
                  : i <= 23
                    ? help(i)
                    : i === 29
                      ? kit()
                      : extra(i);
}
function go(i) {
  location.hash = ((i + names.length) % names.length) + 1;
}
nav.children[0].onclick = () => go(current - 1);
nav.children[2].onclick = () => go(current + 1);
nav.children[1].onchange = (e) => go(e.target.selectedIndex);
onkeydown = (e) => {
  if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
    e.preventDefault();
    go(current + (e.key === "ArrowRight" ? 1 : -1));
  }
};
onhashchange = () =>
  draw(
    Math.max(
      0,
      Math.min(names.length - 1, (Number(location.hash.slice(1)) || 1) - 1),
    ),
  );
if (!proof) onresize = onhashchange;
onhashchange();
