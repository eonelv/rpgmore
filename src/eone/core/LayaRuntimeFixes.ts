export function applyLayaRuntimeFixes(): void {
    patchWebGLPrimitiveRenderElement2DFastPath();
}

function patchWebGLPrimitiveRenderElement2DFastPath(): void {
    const primitiveClass = (Laya as any).WebGLPrimitiveRenderElement2D;
    if (!primitiveClass || primitiveClass.__eoneMaterialAwareFastPath) {
        return;
    }

    // Laya 3.3.11 skips uniform upload when primitive render keys match.
    // Custom material instances can still carry different uniform values.
    // Laya 3.3.11 的 WebGLPrimitiveRenderElement2D 快速路径跳过了不同材质 uniform 上传，导致多条射线共用上一条 u_lineStartEnd。
    // 从而导致类似核能炮塔这种技能无法放出多跟线条
    const oldRender = primitiveClass.prototype._render;
    primitiveClass.prototype._render = function (this: any, context: any): void {
        const entry = this._curCacheEntry;
        const shaderList = entry && entry.shaderInss;
        if (!shaderList) {
            oldRender.call(this, context);
            return;
        }

        const count = shaderList.length;
        if (count !== 1) {
            for (let i = 0; i < count; i++) {
                this.renderByShaderInstance(shaderList[i], context);
            }
            clearPrimitiveFastPathCache(context);
            return;
        }

        const shaderIns = shaderList[0];
        if (!shaderIns || !shaderIns.complete || !this.geometry) {
            clearPrimitiveFastPathCache(context);
            return;
        }

        const clipInfo = this.owner.getClipInfo();
        const globalAlpha = this.owner.globalAlpha;
        const isSameState =
            this.typeKey === context._prevTypeKey &&
            this.textureKey === context._prevTextureKey &&
            clipInfo === context._prevClip &&
            shaderIns === context._prevShaderIns &&
            globalAlpha === context._globalAlpha &&
            this.globalShaderData === context._prevGlobalShaderData &&
            this.value2DShaderData === context._prevValue2DShaderData &&
            this.materialShaderData === context._prevMaterialShaderData &&
            this.primitiveShaderData === context._prevPrimitiveShaderData;

        if (isSameState) {
            const drawContext = (Laya as any).WebGLEngine?.instance?.getDrawContext?.();
            if (drawContext) {
                drawContext.drawGeometryElement(this.geometry);
            } else {
                this.renderByShaderInstance(shaderIns, context);
            }
        } else {
            this.renderByShaderInstance(shaderIns, context);
        }

        context._prevTypeKey = this.typeKey;
        context._prevTextureKey = this.textureKey;
        context._prevClip = clipInfo;
        context._prevShaderIns = shaderIns;
        context._globalAlpha = globalAlpha;
        context._prevGlobalShaderData = this.globalShaderData;
        context._prevValue2DShaderData = this.value2DShaderData;
        context._prevMaterialShaderData = this.materialShaderData;
        context._prevPrimitiveShaderData = this.primitiveShaderData;
    };

    primitiveClass.__eoneMaterialAwareFastPath = true;
}

function clearPrimitiveFastPathCache(context: any): void {
    context._prevTypeKey = -1;
    context._prevTextureKey = -1;
    context._prevClip = null;
    context._prevShaderIns = null;
    context._globalAlpha = -1;
    context._prevGlobalShaderData = null;
    context._prevValue2DShaderData = null;
    context._prevMaterialShaderData = null;
    context._prevPrimitiveShaderData = null;
}
