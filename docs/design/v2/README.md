# 长风原 · 旅行手册 UI 02

[浏览器预览](index.html)　·　[设计规范](设计规范.md)　·　[所有 PNG](screens/)　·　[场景定版](../scene/README.md)

在仓库内打开 index.html，用左右方向键或底部菜单翻页。地址末尾加 #10 直达角色页。游戏按钮用于展示布局和状态。

![主界面](screens/01-探索.png)

从场景中提取三个视觉线索。风车与驿站的暖色木梁做窗口结构，主角的青色衣料标示选中与确认，红围巾的折角做任务旗。不同系统改变标题材质、构图与插画，保留统一的操作位置。

![角色](screens/10-角色装备.png)

![对话](screens/14-选项.png)

## 35 张设计稿

| 模块 | 设计图 | 实现入口 |
|---|---|---|
| 主界面 | [01-探索](screens/01-探索.png)　[02-战斗](screens/02-战斗.png)　[03-触屏](screens/03-触屏.png)　[04-竖屏探索](screens/04-竖屏探索.png) | [MainHud](../../../FGUIProject/assets/MainHud/MainHudUI.xml) · [输入表](../../../src/data/Input.ts) |
| 地图 | [05-大地图](screens/05-大地图.png) | [Minimap](../../../src/ui/Minimap.ts) |
| 背包 | [06-背包装备](screens/06-背包装备.png)　[07-装备对比](screens/07-装备对比.png)　[08-素材](screens/08-素材.png)　[09-竖屏背包](screens/09-竖屏背包.png) | [BagUI](../../../src/eone/game/module/bag/BagUI.ts) |
| 角色 | [10-角色装备](screens/10-角色装备.png)　[11-属性](screens/11-属性.png)　[12-世界能力](screens/12-世界能力.png) | [CharacterUI](../../../src/eone/game/module/character/CharacterUI.ts) |
| 交谈 | [34-交谈提示](screens/34-交谈提示.png)　[13-对话](screens/13-对话.png)　[14-选项](screens/14-选项.png) | [Dialog](../../../FGUIProject/assets/Dialog/DialogUI.xml) |
| 制作 | [15-制作](screens/15-制作.png)　[16-营火料理](screens/16-营火料理.png)　[17-药炉](screens/17-药炉.png) | [CraftPanel](../../../src/ui/panels/CraftPanel.ts) |
| 家园 | [18-家园建筑](screens/18-家园建筑.png)　[19-营火休息](screens/19-营火休息.png)　[20-仓库装备](screens/20-仓库装备.png)　[21-仓库素材](screens/21-仓库素材.png) | [HomePanel](../../../src/ui/panels/HomePanel.ts) |
| 说明 | [22-操作](screens/22-操作.png)　[23-当前建议](screens/23-当前建议.png)　[24-消息记录](screens/24-消息记录.png) | [HelpPanel](../../../src/ui/HelpPanel.ts) |
| 即时操作 | [25-钓鱼](screens/25-钓鱼.png)　[26-驯马](screens/26-驯马.png)　[27-传送](screens/27-传送.png) | [FishingHud](../../../src/ui/FishingHud.ts) · [TamingHud](../../../src/ui/TamingHud.ts) · [CastBar](../../../src/ui/CastBar.ts) |
| 消息 | [28-区域与引导](screens/28-区域与引导.png)　[29-重要事件](screens/29-重要事件.png) | [TutorialLayout](../../../src/ui/TutorialLayout.ts) · [MajorBanner](../../../src/ui/kit/MajorBanner.ts) |
| 状态与异常 | [30-控件状态](screens/30-控件状态.png)　[31-饰品选择](screens/31-饰品选择.png)　[32-筛选为空](screens/32-筛选为空.png)　[33-卸下失败](screens/33-卸下失败.png) | [Common](../../../FGUIProject/assets/Common/) · [PanelData](../../../src/ui/panels/PanelData.ts) |
| 开发工具 | [35-调试面板](screens/35-调试面板.png) | [RenderDebugPanel](../../../src/ui/RenderDebugPanel.ts) |

## 资产和交付边界

[主角立绘](src/hero.png) · [装备与素材原图](src/loot.png) · [动作与建筑原图](src/actions.png) · [微缩地图](../scene/map.png) · [驿丞对话底图](../scene/post.png)

立绘、两张 4 × 4 图集和场景概念图由 AI 生成。网页按格定位，白底图标使用正片叠底模拟透明。部分属性和锁定能力继续用现有 FGUI 图标。枫心木、溪鱼、猪鬃等素材用同类插画代示。图集为设计参考，交付游戏前需拆分透明边缘并补齐专用图标。页面中的数值、位置和进度为示例。

[排版与示例数据](src/pages.js) · [样式](src/ui.css) · [导出脚本](render.cjs)。依赖同仓库的场景图和 FGUI 图标。在安装 Chrome 和 Node.js 的环境中，从仓库根目录执行以下 PowerShell 命令可覆盖导出新版。

```powershell
npm install --prefix "$env:TEMP/rpg-ui-proof" playwright-core
$env:NODE_PATH = "$env:TEMP/rpg-ui-proof/node_modules"
node docs/design/v2/render.cjs
```

