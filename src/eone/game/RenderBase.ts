import { RenderData } from "./RenderData";

export class RenderBase extends fgui.GButton
{
    private _data:RenderData;

    /**
     * 不要重写该方法。如果需要清理或回收Render，重写onRenderRelease方法
     */
    public onRelease(): void
    {
        if (this._data) {
            RenderData.release(this._data);
            this._data = null;
        }
        this.onRenderRelease?.();
    }

    /**
     * 如果要清理或回收Render，重写此方法。不要直接重写onRelease。避免忘记super导致RenderData没有正确回收
     */
    protected onRenderRelease?(): void;

    public set renderData(data: RenderData)
    {
        if (this._data !== data) {
            RenderData.release(this._data);
            this._data = null;
        }
        this._data = data;
    }

    public get renderData(): RenderData
    {
        return this._data;
    }

}
