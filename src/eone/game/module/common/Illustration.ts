/** 3.1 的装饰层不接收输入。复用面板时沿用已加载的图片。 */
export function illustration(parent: fgui.GComponent, name: string, x: number, y: number, w: number, h: number, index = 0, url = "resources/ui/journey/" + name + ".png"): fgui.GLoader {
    let image = parent.getChild(name) as fgui.GLoader;
    if (!image) {
        image = new fgui.GLoader();
        image.name = name;
        image.touchable = false;
        image.fill = fgui.LoaderFillType.ScaleFree;
        if (url) image.url = url;
        parent.addChildAt(image, index);
    }
    image.setSize(w, h);
    image.setXY(x, y);
    return image;
}

/** 同一套铜边皮革卡片。保留包内的选中、已装备和锁定控制器。 */
export function leatherRow(row: fgui.GComponent): void {
    row.getChild("bg").asGraph.drawRect(1, "#bc814b", "#492419", [8, 8, 8, 8]);
    for (const name of ["desc", "coat", "info"]) {
        const field = row.getChild(name);
        if (field) field.asTextField.color = "#ecd5ad";
    }
}

export function bindFrame(ui: fgui.GComponent): void {
    const frame = ui.getChild("frame").asCom;
    frame.getChild("bg").visible = false;
    for (const name of ["cornerTL", "cornerTR", "cornerBL", "cornerBR"]) frame.getChild(name).visible = false;
    // 裁片顶部有 25 / 471 的透明区，标题牌要压住皮边。
    const height = (ui.height + 16) * 471 / 434;
    illustration(frame, "bound", -12, -8 - height * 25 / 471, ui.width + 24, height);
}
