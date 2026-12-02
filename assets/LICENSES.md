# 素材来源和许可

所有外部素材（图像、音乐、音效、字体等）接入前必须在这里登记一行（设计 22 §5、实现计划 §7.2）。没有许可记录的素材不允许接入。

格式：

| 文件 | 来源（工具名 + 版本，或作者 / 素材库） | 许可 | 日期 |
|---|---|---|---|

- 文件：相对 `assets/` 的路径；同一批次、同一来源的可以用通配符，例如 `audio/sfx/*.ogg`。
- 来源：AI 工具写名称和版本；素材库写库名、作者和原始链接；外包写作者。
- 许可：许可名称（例如 CC0、CC BY 4.0、商用授权合同编号），需要署名的写清署名文字。
- 日期：接入日期（YYYY-MM-DD）。

## 登记

| 文件 | 来源 | 许可 | 日期 |
|---|---|---|---|
| （无文件）第一批音效 12 种：`src/data/Audio.ts` 的 `SFX_LIST` | 运行时由 `src/core/SynthSfx.ts` 按参数合成，项目自有代码，无外部素材 | 项目自有 | 2026-11-27 |
| `gen/ui/*.png` | 任务 2.8 程序生成占位：`tools/gen/ui_placeholder.py`（Python 3.12 + Pillow 12.3），几何图形，非最终美术；正式素材见 `docs/素材需求/S2-UI与图标.md`，替换后改本行 | 项目自有 | 2026-11-27 |
| `gen/icons/equip/*.png` | 任务 2.8 程序生成占位：同上。序号文字用系统字体 Microsoft YaHei 渲染成位图（未分发字体文件） | 项目自有 | 2026-11-27 |
| `gen/icons/mat/*.png` | 任务 2.8 程序生成占位：同上。汉字用系统字体 Microsoft YaHei 渲染成位图（未分发字体文件） | 项目自有 | 2026-11-27 |
| `gen/icons/icons_*.png`、`gen/icons/icons_*.json` | 任务 2.8 由 `tools/gen/ui_placeholder.py` 从上面的单图合成的图集和坐标 | 项目自有（随单图来源） | 2026-11-27 |
| `gen/portraits/*.png` | 任务 3.12 程序生成占位：`tools/gen/s3_placeholder.py`（Python 3.12 + Pillow 12.3），圆形底色 + 名字首字，非最终美术。汉字用系统字体 Microsoft YaHei 渲染成位图（未分发字体文件）；正式素材见 `docs/素材需求/S3-第一章.md` §3、§4，替换后改本行 | 项目自有 | 2026-11-28 |
| `gen/banners/*.png` | 任务 3.12 程序生成占位：同上，渐变底 + 区域名；正式素材见 `docs/素材需求/S3-第一章.md` §5，替换后改本行 | 项目自有 | 2026-11-28 |
| `gen/icons/consumable/*.png`、`gen/icons/home/*.png`、`gen/icons/weather/*.png`、`gen/icons/time/*.png` | 任务 4.12 程序生成占位：`tools/gen/s4_placeholder.py`（Python 3.12 + Pillow 12.3），几何图形 + 名字，非最终美术。汉字用系统字体 Microsoft YaHei 渲染成位图（未分发字体文件）；正式素材见 `docs/素材需求/S4-世界会变.md` §3–§6，替换后改本行 | 项目自有 | 2026-11-29 |
| `gen/ui/icon_mount.png`、`gen/ui/tame_*.png`、`gen/ui/bar_fill_tame.png` | 任务 4.12 程序生成占位：同上；正式素材见 `docs/素材需求/S4-世界会变.md` §7，替换后改本行（`gen/ui/*.png` 那行也覆盖这些文件，本行写明来源） | 项目自有 | 2026-11-29 |
| `gen/icons/skill/*.png`、`gen/icons/rune/*.png`、`gen/icons/talent/*.png`、`gen/icons/mount/*.png` | 任务 5.19 程序生成占位：`tools/gen/s5_placeholder.py`（Python 3.12 + Pillow 12.3），几何图形 + 名字，非最终美术。汉字用系统字体 Microsoft YaHei 渲染成位图（未分发字体文件）；正式素材见 `docs/素材需求/S5-素材S5.md` §4–§8，替换后改本行 | 项目自有 | 2026-12-02 |
| `resources/audio/music/*.mp3` | 程序合成占位：`tools/gen/music_placeholder.py`（Python 3.12 + numpy 2.5 + lameenc），加法合成的拨弦、笛子、胡琴、唢呐、编钟和鼓，五声音阶旋律（固定种子），非最终音乐；正式音乐见 `docs/素材需求/S4-世界会变.md` §8（5 首，2026-12-01）和 `docs/素材需求/S5-素材S5.md` §3（`bgm_mingyue`、`bgm_miwu`、`bgm_qixia`、`bgm_canglong`，任务 5.19，2026-12-02），替换后改本行 | 项目自有 | 2026-12-01、2026-12-02 |
| `resources/audio/sfx/*.mp3` | 程序合成：`src/data/Audio.ts` 的 SFX_LIST 合成参数，由 `tools/gen/sfx_mp3.py`（lameenc）导出，只给没有 WebAudio 的 Android APK 用；合成参数改了要重新导出 | 项目自有 | 2026-12-02 |
