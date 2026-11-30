/**
 * GM 面板（DEBUG 开关收进入口按钮后展开）：展开面板的按钮排法 gmGrid。
 * 检查：一行放不下就换行，面板不超过给定宽度，按钮不重叠。
 */
import { test, assert } from "./run.ts";
import { gmGrid } from "../../src/ui/RenderDebugPanel.ts";

test("gmGrid：按宽度换行，面板不超宽，按钮两两不重叠", () => {
    for (const [count, maxW] of [[20, 1314], [20, 401], [20, 355], [8, 1314], [1, 100]] as const) {
        const g = gmGrid(count, maxW);
        assert.ok(g.cols >= 1 && g.cols * g.rows >= count, `${count} 个、宽 ${maxW}`);
        if (g.cols > 1) assert.ok(g.w <= maxW, `宽 ${g.w} ≤ ${maxW}`);
        const ps = Array.from({ length: count }, (_, i) => g.at(i));
        for (let i = 0; i < count; i++) for (let j = i + 1; j < count; j++) {
            const a = ps[i], b = ps[j];
            assert.ok(Math.abs(a.x - b.x) >= 96 || Math.abs(a.y - b.y) >= 44, `${i} 和 ${j} 重叠`);
        }
        for (const p of ps) assert.ok(p.x + 96 <= g.w && p.y + 44 <= g.h, "在面板里");
    }
    assert.equal(gmGrid(8, 1314).rows, 1, "宽屏 8 个一行");
    assert.ok(gmGrid(20, 401).rows >= 5, "竖屏多行");
});

test("gmReadoutText：名字：值，用竖线隔开；某条读数抛异常时写出错，其余照常", async () => {
    const { gmReadoutText } = await import("../../src/ui/RenderDebugPanel.ts");
    assert.equal(gmReadoutText([]), "");
    const t = gmReadoutText([
        { name: "昼夜", read: () => "黄昏 18:30" },
        { name: "坏的", read: () => { throw new Error("x"); } },
        { name: "天气", read: () => "大风" },
    ]);
    assert.equal(t, "昼夜：黄昏 18:30　｜　坏的：出错　｜　天气：大风");
});
