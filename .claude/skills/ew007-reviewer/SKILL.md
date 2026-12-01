---
name: ew007-reviewer
description: 检查代码是否符合项目规范。当用户请求代码审查或检查代码规范时使用。当用户请求实现需要时使用。
argument-hint: [file|directory|--staged]
---

# 代码规范检查

根据 `$ARGUMENTS` 确定要检查的代码，然后验证以下规则：

## 检查规则

### 1. Render 类继承规范
- 类名包含 `Render` 的 UI 类必须继承自 `RenderBase`
- 错误示例: `class ItemRender extends GComponent`
- 正确示例: `class ItemRender extends RenderBase`

### 2. UI 类继承规范
- 类名以 `UI` 结尾的必须继承自 `CoreUI`
- 错误示例: `class BagUI extends GComponent`
- 正确示例: `class BagUI extends CoreUI`

### 3. CoreUI 初始化规范
- 继承自 `CoreUI` 的类必须在 `onInit` 方法中设置 `uiType` 和 `uiLayer`
- 错误示例: `onInit` 中缺少 `uiType` 或 `uiLayer` 设置
- 正确示例:
  ```typescript
  onInit() {
      this.uiType = UIType.XXX;
      this.uiLayer = UILayer.XXX;
  }
  ```

### 4. Render 回收规范
- Render 类需要实现回收逻辑
- 必须重写 `onRenderRelease()` 方法进行资源释放
- **禁止**重写 `release()` 方法
- 错误示例: `public release() { ... }`
- 正确示例: `public onRenderRelease() { ... }`

### 5. 事件监听回收规范
- UI 中使用 `EvtMgr.ins.listen` 监听事件，必须在 `onRemoved` 中调用 `EvtMgr.ins.cancel` 取消
- 检查每个 `listen` 调用是否有对应的 `cancel` 调用
- 错误示例: 只有 `EvtMgr.ins.listen(EventType.XXX, this, this.onXXX)` 但没有取消
- 正确示例:
  ```typescript
  // 监听
  EvtMgr.ins.listen(EventType.XXX, this, this.onXXX);
  // 在 onRemoved 中取消
  onRemoved() {
      EvtMgr.ins.cancel(EventType.XXX, this, this.onXXX);
  }
  ```

### 6. 函数命名简洁规范
- 函数名应简洁，避免冗余前缀

#### 6.1 避免与类名/模块名重复
- 当函数已在特定模块/类中时，不需要再在函数名中重复模块名
- 错误示例: 在 `ArenaLogic` 类中定义 `SendArenaChallengeLogRedPoint()`
- 正确示例: 在 `ArenaLogic` 类中定义 `SendChallengeLogRedPoint()`

#### 6.2 避免 `isCan` 冗余前缀
- `is` 和 `can` 都表示布尔判断，组合使用是冗余的
- 错误示例: `isCanStudy()`, `isCanCallHelp()`
- 正确示例: `canStudy()`, `canCallHelp()` 或 `studyable()`
- 说明: `can` 本身已表达"是否能够"的含义，无需再加 `is` 前缀

### 7. 中文
- 不允许中文出现在UI代码中，除了注释以外。正确的做法应该是将其放到StringTable类中

### 8. 代码格式规范
- 不要将多个语句放在一行
- `if` 语句的大括号内容必须换行
- 错误示例: `if (type1 != 0 || !typeData) { return; }`
- 正确示例:
  ```typescript
  if (type1 != 0 || !typeData) {
      return;
  }
  ```

### 9. 优先检查不满足条件（守卫子句）
- 在循环和函数中，优先检查条件不满足的情况，提前退出（循环用 `continue`，函数用 `return`）
- 避免用 `if` 包裹大量代码，减少嵌套层级

#### 9.1 循环中使用守卫子句
- 错误示例:
  ```typescript
  for (const id of ids) {
      const upData = getStarData(id);
      if (!!upData) {
          itemtype = upData.item;
          const itemnum = upData.num;
          // 更多代码...
      }
  }
  ```
- 正确示例:
  ```typescript
  for (const id of ids) {
      const upData = getStarData(id);
      if (!upData) {
          continue;
      }
      itemtype = upData.item;
      const itemnum = upData.num;
      // 更多代码...
  }
  ```

#### 9.2 函数中使用守卫子句
- 错误示例:
  ```typescript
  function processData(data: Data) {
      if (data) {
          const result = calculate(data);
          if (result.isValid) {
              // 大量处理逻辑...
          }
      }
  }
  ```
- 正确示例:
  ```typescript
  function processData(data: Data) {
      if (!data) {
          return;
      }
      const result = calculate(data);
      if (!result.isValid) {
          return;
      }
      // 大量处理逻辑...
  }
  ```

### 10. UI事件监听回收规范
- UI 中绑定的 UI 事件监听（如 `onClick`、`on`、`offClick`、`off` 等）必须在 `onRemoved` 中移除
- 检查每个 UI 事件绑定是否有对应的移除调用
- 错误示例: 只有绑定但没有移除
  ```typescript
  onInit() {
      this.btn.onClick(this, this.onBtnClick);
      this.list.on(Laya.Event.CLICK, this, this.onListClick);
  }
  // 缺少 onRemoved 中的移除
  ```
- 正确示例:
  ```typescript
  onInit() {
      this.btn.onClick(this, this.onBtnClick);
      this.list.on(Laya.Event.CLICK, this, this.onListClick);
  }

  onRemoved() {
      this.btn.offClick(this, this.onBtnClick);
      this.list.off(Laya.Event.CLICK, this, this.onListClick);
  }
  ```

## 输出格式

按照 [template.md](assets/template.md) 中的模板格式输出检查报告。
