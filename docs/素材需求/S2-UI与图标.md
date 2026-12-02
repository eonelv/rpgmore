# S2 UI 与图标素材需求单

- 批次：S2（实现计划 §7.1，阶段 2 需要）。来源：设计/22-美术与音频.md §2、§3、§5；设计/03-装备与词条.md §2、§3；设计/19-操作与界面.md §3、§4；设计/10-采集与制作.md §3.1、§3.2；src/data/Materials.ts。
- 编写：任务 2.8（2026-11-27）。本机没有图像生成工具（只有 Python 3.12 + Pillow 12.3），按计划 §7.2 只出需求单，**没有生成任何正式美术**。现在 `assets/gen/` 下的同名文件是 `tools/gen/ui_placeholder.py` 画的**程序化占位**（几何图形 + 文字/编号，UI 框四角有洋红三角标记），供阶段 2 面板运行。正式素材交付后直接覆盖同名文件。
- 交付后：agent 负责后处理（裁切到规定尺寸、去背景、重新打图集、压缩）和接入，并把 `assets/LICENSES.md` 里对应行的来源改成实际工具或作者。**没有许可记录的素材不接入**（计划 §7.2）。
- 交付后校验：`C:/Python312/python tools/gen/check_assets.py`。它按本单的表检查每个文件存在、尺寸正确、是 RGBA PNG，以及 LICENSES.md 覆盖了每个文件。**本单表格里的文件路径和尺寸就是校验依据，改表要保持格式**（文件列用反引号包住，尺寸写 `宽×高`）。

## 1. 统一规格

| 项 | 要求 |
|---|---|
| 格式 | PNG，RGBA 32 位，sRGB。除面板等不透明底板外，背景全透明 |
| 尺寸 | 严格按下表像素尺寸交付。可以先按 2 倍或 4 倍出图，由 agent 缩小（Lanczos） |
| 文件位置 | 下表"文件"列是相对 `assets/` 的路径 |
| 风格 | 低多边形 3D + 平滑着色，东方幻想，柔和光照；饱和度中等，避免纯黑纯白（设计 22 §2.1）。UI 框架以深石青灰为底、浅金/米白描边，不跟随区域主色（区域色只用在横幅） |
| 文字 | 所有图片**不含文字**（文字由代码绘制） |
| 品质色 | 白 #E6E6E6、绿 #5CCB5F、蓝 #4AA3FF、紫 #B36BFF、橙 #FF9A2E（设计 22 §2.4） |
| 禁止 | 不使用已有游戏的美术，不出现可识别的角色形象或商标（设计 22 §5） |
| 许可 | 可商用、允许修改。AI 工具要确认输出可商用；记录工具名 + 版本或作者 |
| 总量 | 本批压缩后合计目标 ≤ 1.5 MB（设计 22 §3：全部图片 ≤ 8 MB） |

提示词按计划 §7.3 的图标模板写成英文（多数图像工具对英文效果更好），风格描述用中文给外包或人工挑选。表里的提示词已经带上统一后缀：

- UI 框架：`, low poly 3D game UI, eastern chinese fantasy, soft lighting, flat front view, transparent background, no text`
- 图标：`, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border`

> 和 §7.3 图标模板的差别：模板里有"{品质}品质边框颜色 {品质色}"，本批**图标不画边框**。品质由单独的品质框（§3）叠在图标上显示，同一个图标可以用于 5 种品质，不用出 5 份。需要规划者在计划修订里登记。

## 2. UI 框架

9 宫格边距的顺序是 **左, 上, 右, 下**（像素）。边距以内的四角不拉伸，四条边单向拉伸，中间双向拉伸；所以花纹只能画在角上，边和中间要能拉伸不变形。

| # | 文件 | 尺寸 | 9 宫格边距 | 用途 | 风格描述 | 提示词 |
|---|---|---|---|---|---|---|
| 1 | `gen/ui/panel_large.png` | 256×256 | 24,24,24,24 | 背包、角色、技能等大面板底板（设计 19 §4） | 深石青灰半透明底，浅金细描边，四角云纹角花 | `large game UI panel frame, dark slate blue-grey semi-transparent fill, thin pale gold border, cloud pattern corner ornaments, low poly 3D game UI, eastern chinese fantasy, soft lighting, flat front view, transparent background, no text` |
| 2 | `gen/ui/panel_medium.png` | 128×128 | 16,16,16,16 | 弹窗、装备对比框 | 同大面板，角花简化 | `medium game UI panel frame, dark slate fill, thin pale gold border, simple cloud corner ornaments, low poly 3D game UI, eastern chinese fantasy, soft lighting, flat front view, transparent background, no text` |
| 3 | `gen/ui/panel_small.png` | 64×64 | 12,12,12,12 | 小信息框、属性分组底板 | 同大面板，不要角花，只留细边 | `small game UI panel, dark slate fill, thin pale gold border, minimal, low poly 3D game UI, eastern chinese fantasy, soft lighting, flat front view, transparent background, no text` |
| 4 | `gen/ui/title_bar.png` | 256×48 | 24,16,24,16 | 面板标题栏 | 深木褐色横条，金色描边，两端卷草纹 | `game UI title bar, dark wooden brown horizontal plaque, gold trim, scroll ornaments on both ends, low poly 3D game UI, eastern chinese fantasy, soft lighting, flat front view, transparent background, no text` |
| 5 | `gen/ui/btn_normal.png` | 128×48 | 16,16,16,16 | 通用按钮（普通） | 青蓝色圆角玉牌，顶部高光 | `rounded game button, teal blue jade plate, soft top highlight, pale gold rim, low poly 3D game UI, eastern chinese fantasy, soft lighting, flat front view, transparent background, no text` |
| 6 | `gen/ui/btn_pressed.png` | 128×48 | 16,16,16,16 | 通用按钮（按下） | 同普通，整体压暗，高光换成顶部内凹阴影 | `rounded game button pressed state, darker teal blue jade plate, inner shadow at top, pale gold rim, low poly 3D game UI, eastern chinese fantasy, soft lighting, flat front view, transparent background, no text` |
| 7 | `gen/ui/btn_disabled.png` | 128×48 | 16,16,16,16 | 通用按钮（禁用） | 同普通，去饱和成灰色 | `rounded game button disabled state, desaturated grey stone plate, dull rim, low poly 3D game UI, eastern chinese fantasy, soft lighting, flat front view, transparent background, no text` |
| 8 | `gen/ui/btn_close.png` | 48×48 | 无（整图） | 面板右上角关闭 | 暗红圆形玉扣，中间白色叉 | `round close button, dark red jade disc with white cross mark, low poly 3D game UI, eastern chinese fantasy, soft lighting, flat front view, transparent background, no text` |
| 9 | `gen/ui/tab_normal.png` | 96×40 | 12,12,12,8 | 面板页签（未选中） | 深灰蓝，上两角圆，下边平直 | `game UI tab, dark grey blue, rounded top corners, flat bottom edge, low poly 3D game UI, eastern chinese fantasy, soft lighting, flat front view, transparent background, no text` |
| 10 | `gen/ui/tab_selected.png` | 96×40 | 12,12,12,8 | 面板页签（选中） | 青蓝，顶边一道金线 | `game UI tab selected, teal blue, rounded top corners, gold line on top edge, flat bottom, low poly 3D game UI, eastern chinese fantasy, soft lighting, flat front view, transparent background, no text` |
| 11 | `gen/ui/scroll_track.png` | 16×64 | 4,8,4,8 | 滚动条轨道（竖向；横向时代码旋转） | 深色细槽，两端圆 | `thin vertical scrollbar track, dark recessed groove, rounded ends, low poly 3D game UI, eastern chinese fantasy, soft lighting, flat front view, transparent background, no text` |
| 12 | `gen/ui/scroll_thumb.png` | 16×32 | 4,8,4,8 | 滚动条滑块 | 浅银色胶囊，中间三道防滑纹 | `vertical scrollbar thumb, light silver capsule, three grip lines in the middle, low poly 3D game UI, eastern chinese fantasy, soft lighting, flat front view, transparent background, no text` |
| 13 | `gen/ui/slot_bg.png` | 64×64 | 10,10,10,10 | 背包格、装备栏格背景（图标叠在上面） | 深色内凹方格，细灰边 | `inventory slot background, dark recessed square, thin grey border, low poly 3D game UI, eastern chinese fantasy, soft lighting, flat front view, transparent background, no text` |
| 14 | `gen/ui/tooltip_bg.png` | 64×64 | 12,12,12,12 | 悬停/长按提示框底板（装备比较） | 近黑深蓝底，暖白细边 | `tooltip background, near-black navy fill, thin warm white border, low poly 3D game UI, eastern chinese fantasy, soft lighting, flat front view, transparent background, no text` |
| 15 | `gen/ui/bar_bg.png` | 128×16 | 8,6,8,6 | 生命、灵息、首领血条的底槽（设计 19 §3） | 深色圆角长槽 | `horizontal progress bar background, dark rounded groove, low poly 3D game UI, eastern chinese fantasy, soft lighting, flat front view, transparent background, no text` |
| 16 | `gen/ui/bar_fill_hp.png` | 128×16 | 8,6,8,6 | 生命条填充 | 红色，顶部一道高光 | `horizontal health bar fill, red, soft top highlight, low poly 3D game UI, eastern chinese fantasy, soft lighting, flat front view, transparent background, no text` |
| 17 | `gen/ui/bar_fill_spirit.png` | 128×16 | 8,6,8,6 | 灵息条填充 | 青色，顶部一道高光 | `horizontal energy bar fill, cyan, soft top highlight, low poly 3D game UI, eastern chinese fantasy, soft lighting, flat front view, transparent background, no text` |
| 18 | `gen/ui/bar_fill_boss.png` | 128×16 | 8,6,8,6 | 首领血条填充（阶段刻度由代码画） | 紫红色，顶部一道高光 | `horizontal boss health bar fill, magenta crimson, soft top highlight, low poly 3D game UI, eastern chinese fantasy, soft lighting, flat front view, transparent background, no text` |
| 19 | `gen/ui/skill_frame.png` | 96×96 | 无（整图） | 技能栏按钮外框；中心放技能图标，冷却扇形由代码画（设计 19 §3） | 圆形银边框，中间透明，顶部一个小菱形饰 | `round skill button frame, silver ring, transparent center, small diamond ornament on top, low poly 3D game UI, eastern chinese fantasy, soft lighting, flat front view, transparent background, no text` |

## 3. 品质框（5）

叠在装备图标上，**中间 48×48 以内必须全透明**，框只画在外圈 8 像素以内。颜色按设计 22 §2.4。品质越高花纹越多（白素边，绿加小角饰，蓝双线加角饰，紫加流光，橙加火焰云纹），色弱玩家也能靠花纹区分。

| # | 文件 | 尺寸 | 9 宫格边距 | 用途 | 风格描述 | 提示词 |
|---|---|---|---|---|---|---|
| 20 | `gen/ui/frame_white.png` | 64×64 | 无（整图） | 白（普通）品质框 | #E6E6E6；素边，无装饰 | `square item quality frame, color #E6E6E6, plain thin border, transparent center 48x48, game UI, eastern chinese fantasy, transparent background, no text` |
| 21 | `gen/ui/frame_green.png` | 64×64 | 无（整图） | 绿（优秀）品质框 | #5CCB5F；细边加四角小角饰 | `square item quality frame, color #5CCB5F, thin border with small corner ornaments, transparent center 48x48, game UI, eastern chinese fantasy, transparent background, no text` |
| 22 | `gen/ui/frame_blue.png` | 64×64 | 无（整图） | 蓝（精良）品质框 | #4AA3FF；双线边加四角角饰 | `square item quality frame, color #4AA3FF, double line border with corner ornaments, transparent center 48x48, game UI, eastern chinese fantasy, transparent background, no text` |
| 23 | `gen/ui/frame_purple.png` | 64×64 | 无（整图） | 紫（史诗）品质框 | #B36BFF；双线边、角饰、淡淡流光 | `square item quality frame, color #B36BFF, double line border, corner ornaments, subtle glow, transparent center 48x48, game UI, eastern chinese fantasy, transparent background, no text` |
| 24 | `gen/ui/frame_orange.png` | 64×64 | 无（整图） | 橙（传说）品质框 | #FF9A2E；粗边、火焰云纹角饰、外发光 | `square item quality frame, color #FF9A2E, thick border, flame cloud corner ornaments, outer glow, transparent center 48x48, game UI, eastern chinese fantasy, transparent background, no text` |

## 4. 装备图标（40）

- 命名 `icon_<部位>_<序号>`：`bow`（武器）14 个、`armor`（衣服）14 个、`trinket`（护身符/戒指）12 个，序号两位。**部位英文名以任务 2.1 的模板 id 为准，规划者接线时核对**；如果 2.1 用了别的名字，改 `tools/gen/ui_placeholder.py` 的 `EQUIP_SLOTS` 和本表，再重跑两个脚本。
- 64×64，透明背景，物体占画面约 80%，不画边框（品质框单独叠加）。
- **占位图用了不透明色块底，正式素材必须是透明底**，验收时不要照着占位图对比。
- 序号大致按等级从低到高：01–05 长风原，06–10 赤枫丘到明月湖，11 以后更高级区域。图标和品质无关。
- 单图放 `gen/icons/equip/`；图集 `gen/icons/icons_equip.png` 由 agent 合成，不用交付。

| # | 文件 | 尺寸 | 用途 | 风格描述 | 提示词 |
|---|---|---|---|---|---|
| 1 | `gen/icons/equip/icon_bow_01.png` | 64×64 | 弓 | 木制短弓 | `simple wooden short bow with hemp string, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 2 | `gen/icons/equip/icon_bow_02.png` | 64×64 | 弓 | 竹弓 | `bamboo bow wrapped with cord, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 3 | `gen/icons/equip/icon_bow_03.png` | 64×64 | 弓 | 猎弓，皮革握把 | `hunting bow with leather grip, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 4 | `gen/icons/equip/icon_bow_04.png` | 64×64 | 弓 | 风纹长弓 | `long bow carved with wind swirl patterns, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 5 | `gen/icons/equip/icon_bow_05.png` | 64×64 | 弓 | 青铜角弓 | `composite horn bow with bronze tips, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 6 | `gen/icons/equip/icon_bow_06.png` | 64×64 | 弓 | 枫木弓，刻红叶 | `maple wood bow with red leaf carvings, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 7 | `gen/icons/equip/icon_bow_07.png` | 64×64 | 弓 | 赤漆弓，金边 | `red lacquered bow with gold trim, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 8 | `gen/icons/equip/icon_bow_08.png` | 64×64 | 弓 | 柳枝弓，银弦 | `slender willow bow with silver string, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 9 | `gen/icons/equip/icon_bow_09.png` | 64×64 | 弓 | 月纹弓，淡银 | `bow decorated with crescent moon motifs, pale silver, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 10 | `gen/icons/equip/icon_bow_10.png` | 64×64 | 弓 | 藤蔓缠绕的弓 | `bow wrapped in living green vines, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 11 | `gen/icons/equip/icon_bow_11.png` | 64×64 | 弓 | 霞光弓，桃花饰 | `pink dawn colored bow with peach blossom ornaments, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 12 | `gen/icons/equip/icon_bow_12.png` | 64×64 | 弓 | 松纹玄弓，雪白弓梢 | `dark pine wood bow with snow white tips, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 13 | `gen/icons/equip/icon_bow_13.png` | 64×64 | 弓 | 雷纹弓，紫色电纹 | `bow with purple lightning engravings, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 14 | `gen/icons/equip/icon_bow_14.png` | 64×64 | 弓 | 凤羽弓，金色华丽 | `ornate golden bow with phoenix feather decorations, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 15 | `gen/icons/equip/icon_armor_01.png` | 64×64 | 衣服 | 粗布短衣 | `plain beige cloth tunic, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 16 | `gen/icons/equip/icon_armor_02.png` | 64×64 | 衣服 | 麻布猎装，带腰带 | `linen hunter outfit with belt, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 17 | `gen/icons/equip/icon_armor_03.png` | 64×64 | 衣服 | 皮甲背心 | `leather vest armor, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 18 | `gen/icons/equip/icon_armor_04.png` | 64×64 | 衣服 | 青衫 | `light blue scholar robe, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 19 | `gen/icons/equip/icon_armor_05.png` | 64×64 | 衣服 | 草绿劲装 | `green fitted martial arts outfit, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 20 | `gen/icons/equip/icon_armor_06.png` | 64×64 | 衣服 | 枫红短披风衣 | `maple red coat with short cape, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 21 | `gen/icons/equip/icon_armor_07.png` | 64×64 | 衣服 | 镶钉皮甲 | `studded leather armor, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 22 | `gen/icons/equip/icon_armor_08.png` | 64×64 | 衣服 | 湖蓝长袍，银边 | `lake blue long robe with silver hem, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 23 | `gen/icons/equip/icon_armor_09.png` | 64×64 | 衣服 | 苇编蓑衣 | `woven reed straw raincoat, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 24 | `gen/icons/equip/icon_armor_10.png` | 64×64 | 衣服 | 雾灰斗篷 | `grey green misty hooded cloak, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 25 | `gen/icons/equip/icon_armor_11.png` | 64×64 | 衣服 | 霞纹道袍 | `pink and white taoist robe, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 26 | `gen/icons/equip/icon_armor_12.png` | 64×64 | 衣服 | 雪狼皮袄 | `white wolf fur coat, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 27 | `gen/icons/equip/icon_armor_13.png` | 64×64 | 衣服 | 暗钢鳞甲 | `lamellar scale armor, dark steel, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 28 | `gen/icons/equip/icon_armor_14.png` | 64×64 | 衣服 | 云锦华服，金饰 | `embroidered cloud brocade robe with gold accents, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 29 | `gen/icons/equip/icon_trinket_01.png` | 64×64 | 饰品 | 铜钱串 | `string of old chinese copper coins, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 30 | `gen/icons/equip/icon_trinket_02.png` | 64×64 | 饰品 | 木珠手串 | `wooden bead bracelet, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 31 | `gen/icons/equip/icon_trinket_03.png` | 64×64 | 饰品 | 狼牙项链 | `wolf fang necklace on cord, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 32 | `gen/icons/equip/icon_trinket_04.png` | 64×64 | 饰品 | 玉佩，带流苏 | `round jade pendant with tassel, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 33 | `gen/icons/equip/icon_trinket_05.png` | 64×64 | 饰品 | 枫叶簪 | `hairpin with red maple leaf, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 34 | `gen/icons/equip/icon_trinket_06.png` | 64×64 | 饰品 | 铜铃挂饰 | `small bronze bell charm, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 35 | `gen/icons/equip/icon_trinket_07.png` | 64×64 | 饰品 | 月牙银坠 | `crescent moon silver pendant, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 36 | `gen/icons/equip/icon_trinket_08.png` | 64×64 | 饰品 | 刺绣香囊 | `embroidered fragrance pouch, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 37 | `gen/icons/equip/icon_trinket_09.png` | 64×64 | 饰品 | 霞光玉环 | `pink jade ring, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 38 | `gen/icons/equip/icon_trinket_10.png` | 64×64 | 饰品 | 雪莲护符 | `snow lotus amulet, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 39 | `gen/icons/equip/icon_trinket_11.png` | 64×64 | 饰品 | 雷晶耳坠 | `purple crystal earring, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 40 | `gen/icons/equip/icon_trinket_12.png` | 64×64 | 饰品 | 龙纹玉璧 | `jade bi disc with dragon carving, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |

## 5. 素材图标（30）

- 命名 `icon_mat_<素材 id>`。前 4 个 id（oak、plantain、copper、wolfHide）是 `src/data/Materials.ts` 已有的；其余 id 是本任务提议的，**以后 data/Materials.ts 补条目时请用同样的 id**，或者改本表和脚本后重跑。
- 顺序：长风原、赤枫丘普通素材（设计 10 §3.1；铜矿两区共用，只列一次）→ 两区稀有素材（设计 10 §3.2：风铃草、枫心木）→ 不够 30 个，按设计 10 §3.1 补明月湖、迷雾林、栖霞谷、苍龙岭的普通素材。
- 64×64，透明背景，不画边框。稀有素材带淡金色光晕。
- 单图放 `gen/icons/mat/`；图集 `gen/icons/icons_mat.png` 由 agent 合成。

| # | 文件 | 尺寸 | 用途（区域 / 类别） | 风格描述 | 提示词 |
|---|---|---|---|---|---|
| 1 | `gen/icons/mat/icon_mat_oak.png` | 64×64 | 橡木：长风原 / 木材 | 一段带树皮的橡木原木 | `short oak log with bark, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 2 | `gen/icons/mat/icon_mat_plantain.png` | 64×64 | 车前草：长风原 / 草药 | 一束车前草，宽叶加穗 | `bundle of plantain herb, broad leaves and seed spikes, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 3 | `gen/icons/mat/icon_mat_copper.png` | 64×64 | 铜矿：长风原、赤枫丘 / 矿石 | 带铜绿的矿石块 | `chunk of copper ore with green patina, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 4 | `gen/icons/mat/icon_mat_wolfHide.png` | 64×64 | 狼皮：长风原 / 兽材 | 卷起的灰色狼皮 | `rolled grey wolf pelt, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 5 | `gen/icons/mat/icon_mat_crucian.png` | 64×64 | 鲫鱼：长风原 / 鱼 | 银灰色鲫鱼 | `silver grey crucian carp fish, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 6 | `gen/icons/mat/icon_mat_maple.png` | 64×64 | 枫木：赤枫丘 / 木材 | 红褐色枫木原木，带一片枫叶 | `red brown maple log with a maple leaf, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 7 | `gen/icons/mat/icon_mat_daisy.png` | 64×64 | 野菊：赤枫丘 / 草药 | 一束黄色小野菊 | `bundle of small yellow wild chrysanthemum, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 8 | `gen/icons/mat/icon_mat_boarBristle.png` | 64×64 | 猪鬃：赤枫丘 / 兽材 | 一束扎好的黑褐色硬鬃 | `tied bundle of dark brown boar bristles, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 9 | `gen/icons/mat/icon_mat_creekFish.png` | 64×64 | 溪鱼：赤枫丘 / 鱼 | 细长带斑点的小溪鱼 | `small slender spotted creek fish, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 10 | `gen/icons/mat/icon_mat_windbell.png` | 64×64 | 风铃草：长风原风车岗 / 稀有 | 蓝紫色铃铛状花，淡金光晕 | `blue violet bellflower, faint golden glow, rare, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 11 | `gen/icons/mat/icon_mat_mapleHeart.png` | 64×64 | 枫心木：赤枫丘斜阳岭 / 稀有 | 发红光的枫木芯，淡金光晕 | `glowing red maple heartwood core, faint golden glow, rare, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 12 | `gen/icons/mat/icon_mat_willow.png` | 64×64 | 柳木：明月湖 / 木材 | 浅色柳木段 | `pale willow wood log, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 13 | `gen/icons/mat/icon_mat_reedRoot.png` | 64×64 | 芦根：明月湖 / 草药 | 白色芦苇根茎 | `white reed rhizome roots, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 14 | `gen/icons/mat/icon_mat_frogSkin.png` | 64×64 | 蛙皮：明月湖 / 兽材 | 绿色光滑蛙皮 | `smooth green frog skin, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 15 | `gen/icons/mat/icon_mat_lakeCarp.png` | 64×64 | 湖鲤：明月湖 / 鱼 | 金红色鲤鱼 | `golden red lake carp, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 16 | `gen/icons/mat/icon_mat_silverfish.png` | 64×64 | 银鱼：明月湖 / 鱼 | 几条半透明小银鱼 | `few small translucent silver whitebait fish, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 17 | `gen/icons/mat/icon_mat_ancientWood.png` | 64×64 | 古木：迷雾林 / 木材 | 长满青苔的古老木块 | `ancient mossy wood chunk, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 18 | `gen/icons/mat/icon_mat_mistShroom.png` | 64×64 | 雾菇：迷雾林 / 草药 | 灰白、微微发光的蘑菇 | `pale grey faintly glowing mushroom, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 19 | `gen/icons/mat/icon_mat_mistWolfFur.png` | 64×64 | 雾狼毛：迷雾林 / 兽材 | 一团灰绿色蓬松狼毛 | `tuft of grey green fluffy wolf fur, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 20 | `gen/icons/mat/icon_mat_blindFish.png` | 64×64 | 盲鱼：迷雾林 / 鱼 | 苍白无眼的鱼 | `pale eyeless cave fish, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 21 | `gen/icons/mat/icon_mat_peachWood.png` | 64×64 | 桃木：栖霞谷 / 木材 | 粉褐桃木段，带一朵桃花 | `peach wood log with a peach blossom, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 22 | `gen/icons/mat/icon_mat_glowGrass.png` | 64×64 | 霞草：栖霞谷 / 草药 | 粉橙渐变、微微发光的草 | `pink orange gradient glowing grass, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 23 | `gen/icons/mat/icon_mat_silver.png` | 64×64 | 银矿：栖霞谷、苍龙岭 / 矿石 | 带银色晶脉的矿石 | `ore chunk with silver veins, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 24 | `gen/icons/mat/icon_mat_pollen.png` | 64×64 | 花粉：栖霞谷 / 兽材 | 一小瓶金黄花粉 | `small vial of golden pollen, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 25 | `gen/icons/mat/icon_mat_glowTrout.png` | 64×64 | 霞鳟：栖霞谷 / 鱼 | 粉色斑纹的鳟鱼 | `trout with pink rosy stripes, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 26 | `gen/icons/mat/icon_mat_pine.png` | 64×64 | 松木：苍龙岭 / 木材 | 带松针的松木段 | `pine log with pine needles, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 27 | `gen/icons/mat/icon_mat_snowLotus.png` | 64×64 | 雪莲：苍龙岭 / 草药 | 白色雪莲花 | `white snow lotus flower, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 28 | `gen/icons/mat/icon_mat_iron.png` | 64×64 | 铁矿：苍龙岭、落日原、乱石林 / 矿石 | 深灰带锈红的铁矿石 | `dark grey iron ore with rusty red spots, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 29 | `gen/icons/mat/icon_mat_snowWolfHide.png` | 64×64 | 雪狼皮：苍龙岭 / 兽材 | 卷起的白色狼皮 | `rolled white snow wolf pelt, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |
| 30 | `gen/icons/mat/icon_mat_eagleFeather.png` | 64×64 | 鹰羽：苍龙岭 / 兽材 | 一根褐白相间的鹰羽 | `brown and white eagle feather, low poly 3D style game icon, eastern chinese fantasy, soft lighting, centered, transparent background, no text, no border` |

## 6. 图集（agent 合成，不用交付）

| # | 文件 | 尺寸 | 内容 |
|---|---|---|---|
| 1 | `gen/icons/icons_equip.png` | 530×332 | 40 个装备图标，8 列，每格 64×64，间距 2 像素；坐标见 `gen/icons/icons_equip.json` |
| 2 | `gen/icons/icons_mat.png` | 530×266 | 30 个素材图标，8 列，同上；坐标见 `gen/icons/icons_mat.json`。（已被 S5 §2.1 覆盖：阶段 5 补了 5 张素材图标，实际 530×332） |

注意：`tools/gen/ui_placeholder.py` 会重画并**覆盖**全部单图。正式素材放进来以后不要再跑它；图集改用 `C:/Python312/python tools/gen/ui_placeholder.py --atlas-only`（只读现有单图重新打图集）。

## 7. 本单不包括

- 区域横幅、头像（S3），药水料理和鱼图标（S4），符文和能力图标（S5），套装图标（S6）。
- 装备图标设计 22 §3 共约 120 个，本批 40 个；素材图标约 80 个，本批 30 个。
- UI 字体：现在用系统字体，是否自带字体另议。
