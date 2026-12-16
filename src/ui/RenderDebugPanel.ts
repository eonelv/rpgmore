/**
 * 排查帧率和测试用的 DEBUG 面板（GM 面板）：屏幕左下角只有一个"GM"入口按钮，点一下在它上方展开，再点一下收起。
 * 展开后：顶部是读数（core/Debug 的 readouts()：昼夜、天气、坐骑、家园等，每 0.5 秒刷新，收起时不读），
 * 下面是全部开关（toggles()，按屏幕宽度排成多行，亮绿 = 开，灰 = 关）。
 * 电脑上也可以按小键盘 1~6（渲染层）、小键盘 0（MSAA），收起时照样生效。3.5 起数字键 1~3 给了技能，键位见 data/Input.ts。
 * 由 0.3 从 Main.ts 拆出（createDebugPanel、refreshDebugPanel、debugRenderKey、DEBUG_LAYERS）。
 *
 * 本面板自己注册 6 个渲染层、MSAA、天气粒子共 8 个开关，销毁时注销；其他系统注册的开关排在后面，
 * 开关列表变了时下一次刷新重建按钮。只比较开关列表（不用 debugRevision）：注册读数也会让 revision 变化，
 * 那样会在按钮自己的点击回调里销毁按钮。
 * 4.11 之后：原来一整排按钮铺在底部，挡住画面和技能键，改成入口按钮 + 展开面板；底部占的高度（reservedHeight）不变。
 */
import { DebugToggle, readouts, registerToggle, toggles } from "../core/Debug";
import { InputAction, InputMap } from "../core/InputMap";
import { ChunkManager } from "../world/ChunkManager";
import { TerrainLayer } from "../world/ChunkRenderer";
import { Weather } from "../world/Weather";
import { UI_Z } from "./Layers";

/** 是否显示面板、响应 DEBUG 快捷键（小键盘）。改成 false 去掉 */
export const DEBUG_RENDER_KEYS = true;

/** 6 个渲染层开关：快捷键动作、对应的地形层、按钮文字 */
const DEBUG_LAYERS: [InputAction, TerrainLayer[], string][] = [
    ["debugLayer1", ["leafcard"], "叶簇面片"],
    ["debugLayer2", ["pine"], "松枝"],
    ["debugLayer3", ["foliage"], "蕨叶"],
    ["debugLayer4", ["bark"], "树干"],
    ["debugLayer5", ["ground"], "地面"],
    ["debugLayer6", ["granite", "strata", "base"], "石头其他"],
];
/** 按钮宽、高、间距（像素） */
const W = 96, H = 44, GAP = 8;
/** 面板离屏幕左边、下边的距离（像素） */
const MARGIN = 10;
/** 入口按钮宽（像素） */
const ENTRY_W = 56;
/** 展开面板的内边距（像素） */
const PAD = 8;
/** 读数刷新间隔（毫秒） */
const READ_MS = 500;
/** 读数字号、行距 */
const READ_FONT = 16;
const READ_LEADING = 6;
/** 读数区最小宽度（像素）：开关少、按钮区窄时也不挤成一列字 */
const READ_MIN_W = 520;

/** 读数文字（纯函数，测试用）：每条一行"名字：值"（太长时自动换行）。读数抛异常时写"出错"，不影响别的 */
export function gmReadoutText(list: readonly { name: string; read: () => string }[]): string {
    return list.map(r => {
        let v: string;
        try { v = r.read(); } catch { v = "出错"; }
        return `${r.name}：${v}`;
    }).join("\n");
}

/**
 * 展开面板里按钮的排法（纯函数，测试用）：从左到右排，一行放不下换行；返回每个按钮相对面板左上角的位置和面板大小。
 * maxWidth = 面板最多多宽（舞台宽 − 两边边距）
 */
export function gmGrid(count: number, maxWidth: number): { cols: number; rows: number; w: number; h: number; at: (i: number) => { x: number; y: number } } {
    const cols = Math.max(1, Math.min(count, Math.floor((maxWidth - 2 * PAD + GAP) / (W + GAP))));
    const rows = Math.max(1, Math.ceil(count / cols));
    return {
        cols, rows,
        w: 2 * PAD + cols * (W + GAP) - GAP,
        h: 2 * PAD + rows * (H + GAP) - GAP,
        at: i => ({ x: PAD + (i % cols) * (W + GAP), y: PAD + Math.floor(i / cols) * (H + GAP) }),
    };
}

export class RenderDebugPanel {
    /** 根节点：入口按钮 + 展开面板（hitTestPoint 只看看得见的部分） */
    private panel = new Laya.Sprite();
    private entry = new Laya.Text();
    private sheet = new Laya.Sprite();
    /** 展开面板顶部的读数（core/Debug 的 readouts()，展开时每 READ_MS 毫秒刷新） */
    private readText = new Laya.Text();
    /** 开关按钮的容器（在读数下面） */
    private grid = new Laya.Sprite();
    private expanded = false;
    private buttons: { text: Laya.Text; on: () => boolean }[] = [];
    /** 当前按钮对应的开关（toggles() 的快照），用来判断要不要重建 */
    private built: DebugToggle[] = null;
    private unregister: (() => void)[] = [];

    /** DEBUG_RENDER_KEYS = false 时不创建，返回 null */
    static create(chunks: ChunkManager, camera: Laya.Camera, weather: Weather, input: InputMap): RenderDebugPanel | null {
        return DEBUG_RENDER_KEYS ? new RenderDebugPanel(chunks, camera, weather, input) : null;
    }

    /** 屏幕底部给面板留出的高度：触屏摇杆和按钮停在它上面 */
    static reservedHeight(): number {
        return DEBUG_RENDER_KEYS ? H + MARGIN : 0;
    }

    private constructor(chunks: ChunkManager, camera: Laya.Camera, weather: Weather, private input: InputMap) {
        for (const [action, layers, name] of DEBUG_LAYERS) {
            const on = () => !chunks.isLayerHidden(layers[0]);
            const set = (v: boolean) => { for (const l of layers) chunks.setLayerHidden(l, !v); };
            this.unregister.push(registerToggle(name, on, set));
            input.bind(action, this, () => { set(!on()); this.refresh(); });
        }
        const msaaOn = () => camera.msaa;
        const msaaSet = (v: boolean) => { camera.msaa = v; };
        this.unregister.push(registerToggle("MSAA", msaaOn, msaaSet));
        input.bind("debugMsaa", this, () => { msaaSet(!msaaOn()); this.refresh(); });
        this.unregister.push(registerToggle("天气粒子", () => weather.particlesOn, v => { weather.particlesOn = v; }));

        this.panel.mouseEnabled = true;
        const e = this.entry;
        e.text = "GM";
        e.fontSize = 18;
        e.bold = true;
        e.color = "#ffffff";
        e.width = ENTRY_W; e.height = H;
        e.align = "center"; e.valign = "middle";
        e.mouseEnabled = true;
        e.on(Laya.Event.MOUSE_DOWN, this, (ev: Laya.Event) => { ev.stopPropagation(); this.setExpanded(!this.expanded); });
        this.panel.addChild(e);
        this.sheet.mouseEnabled = true;
        this.sheet.visible = false;
        // 面板底色上的点击也吃掉（不寻路、不射击）
        this.sheet.on(Laya.Event.MOUSE_DOWN, this, (ev: Laya.Event) => ev.stopPropagation());
        const rt = this.readText;
        rt.fontSize = READ_FONT;
        rt.color = "#ffffff";
        rt.stroke = 2;
        rt.strokeColor = "#000000";
        rt.wordWrap = true;
        rt.leading = READ_LEADING;
        rt.overflow = "hidden";
        rt.mouseEnabled = false;
        this.sheet.addChild(rt);
        this.sheet.addChild(this.grid);
        this.panel.addChild(this.sheet);
        Laya.stage.addChild(this.panel);
        this.panel.zOrder = UI_Z.debugPanel;   // 1.8：图层顺序见 ui/Layers
        Laya.stage.on(Laya.Event.RESIZE, this, this.onResize);
        this.place();
        this.refresh();
    }

    /** 舞台坐标 (x, y) 是否在面板上（触屏控件和点击寻路用来排除面板区域） */
    hitTestPoint(x: number, y: number): boolean {
        return this.entry.hitTestPoint(x, y) || (this.expanded && this.sheet.hitTestPoint(x, y));
    }

    /** 展开 / 收起开关面板 */
    setExpanded(v: boolean) {
        this.expanded = v;
        this.sheet.visible = v;
        Laya.timer.clear(this, this.tickReadouts);
        if (v) {
            this.built = null;   // 读数行数可能变了：重排
            this.refresh();
            Laya.timer.loop(READ_MS, this, this.tickReadouts);
        } else this.paintEntry();
    }

    /** 刷新读数；行数变了（面板高度变了）就重排 */
    private tickReadouts() {
        if (!this.expanded) return;
        const before = this.readText.textHeight;
        this.readText.text = gmReadoutText(readouts());
        if (this.readText.textHeight !== before) this.layoutSheet();
    }

    private paintEntry() {
        this.entry.bgColor = this.expanded ? "#c08a2a" : "#783b24";
    }

    destroy() {
        Laya.timer.clearAll(this);
        Laya.stage.offAllCaller(this);
        this.input.unbindAll(this);
        for (const u of this.unregister) u();
        this.unregister = [];
        this.panel.destroy(true);
    }

    /** 按注册表重建按钮（注册表没变时什么都不做） */
    private build() {
        const items = toggles();
        this.built = items.slice();
        this.grid.destroyChildren();
        this.buttons = [];
        const g = gmGrid(items.length, Laya.stage.width - 2 * MARGIN);
        items.forEach((it, i) => {
            const t = new Laya.Text();
            t.text = it.name;
            t.fontSize = it.name.length > 5 ? 14 : 18;   // "家园：回家冷却清零"之类的长名字缩小字号
            t.wordWrap = true;
            t.color = "#ffffff";
            t.width = W; t.height = H;
            t.align = "center"; t.valign = "middle";
            const p = g.at(i);
            t.pos(p.x, p.y);
            t.mouseEnabled = true;
            t.on(Laya.Event.MOUSE_DOWN, this, (e: Laya.Event) => {
                e.stopPropagation();
                it.set(!it.get());
                this.refresh();
            });
            this.grid.addChild(t);
            this.buttons.push({ text: t, on: it.get });
        });
        this.gridW = Math.max(g.w, Math.min(READ_MIN_W, Laya.stage.width - 2 * MARGIN));
        this.gridH = g.h;
        this.readText.width = this.gridW - 2 * PAD;
        this.readText.text = gmReadoutText(readouts());
        this.layoutSheet();
    }

    private gridW = 0;
    private gridH = 0;

    /**
     * 面板排版：读数在上（PAD 起，高度 = 文字高度，最多占到舞台顶部为止，多出的裁掉），开关在下；面板底边贴在入口按钮上方
     */
    private layoutSheet() {
        const rt = this.readText;
        const maxRead = Math.max(0, Laya.stage.height - H - 2 * MARGIN - GAP - this.gridH - PAD);
        const readH = Math.min(Math.ceil(rt.textHeight), maxRead);
        rt.height = readH;
        rt.pos(PAD, PAD);
        const top = readH > 0 ? PAD + readH + GAP : 0;
        this.grid.pos(0, top);
        const w = this.gridW, h = top + this.gridH;
        this.sheet.size(w, h);
        this.sheet.graphics.clear();
        this.sheet.graphics.drawRect(0, 0, w, h, "rgba(64,37,31,0.94)", "#ca8b45", 2);
        this.place();
    }

    /** 入口按钮在左下角；展开面板贴在入口按钮上方、左对齐 */
    private place() {
        this.panel.pos(MARGIN, Laya.stage.height - H - MARGIN);
        this.sheet.pos(0, -GAP - this.sheet.height);
    }

    /** 屏幕大小变了（转屏）：按新宽度重排按钮 */
    private onResize() {
        this.built = null;
        this.place();
        this.refresh();
    }

    /** 开关列表和上次建按钮时不同（增删或同名替换） */
    private changed(): boolean {
        const cur = toggles(), b = this.built;
        if (!b || b.length !== cur.length) return true;
        for (let i = 0; i < b.length; i++) if (b[i] !== cur[i]) return true;
        return false;
    }

    /** 刷新按钮颜色；开关列表变了先重建 */
    private refresh() {
        this.paintEntry();
        if (!this.expanded) return;   // 收起时不建按钮（小键盘快捷键照样改开关，展开时再刷新颜色）
        if (this.changed()) this.build();
        for (const b of this.buttons) b.text.bgColor = b.on() ? "#08766f" : "#716a63";
    }
}
