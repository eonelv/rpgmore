## 代码基础框架(必须理解，强制执行)

### Logic

所有业务 Logic 应继承 `LogicBase`，并在 `LogicMgr.init()` 中通过 `LogicMgr.register()` 注册。`LogicMgr` 使用注册顺序依次驱动各 Logic 的初始化、登录、地图切换、跨天和登出生命周期。

#### 生命周期总览

```text
应用启动
  LogicMgr.init()
    -> register(logic)
    -> logic.init()

首次收到角色信息 EVT_MSG_USERINFO
  logic.onRoleInfo()
    -> initLogin()
    -> 标记 isReady = true
    -> 延迟 50ms 调用 initReady()

收到登录完成 EVT_LOGIN_OK
  第一轮：所有 logic.onLoginOK() -> loginOK() / loginOKReconnect()
  第二轮：所有 logic.onAfterLoginOK() -> afterLoginOK()

再次收到角色信息
  logic.onRoleInfo()
    -> initReconnect()

地图切换
  EVT_BEFORE_LEAVE_MAP -> onChangeMap()
  EVT_MAP_CHANGED      -> onMapChanged()

跨天检测
  onDayChange(openServerDays)

登出 EVT_LOGOUT
  logic.logout()
    -> 重置登录状态
    -> onLogout()
```

注意：

- `init()` 只在应用初始化阶段调用一次，不会因为重新登录而再次调用。
- `initReady()` 是首次收到角色信息后由 50ms 定时器触发；`isReady` 在定时器触发前就已经为 `true`，因此不要把 `isReady` 理解成“`initReady()` 已执行完成”。
- `afterLoginOK()` 在所有 Logic 的 `loginOK()` 或 `loginOKReconnect()` 都执行完后，才按注册顺序统一执行，适合依赖其他模块登录完成状态的逻辑。
- `LogicBase.logout()` 会重置 `_bLoginOK` 和 `_bReconnectReady`，但不会重置 `_bReady`。登出后再次收到角色信息时会走 `initReconnect()`；之后的登录完成因为 `_bLoginOK` 已重置，会走 `loginOK()`。

#### 继承类应实现的生命周期函数

##### `public init(): void`

调用时机：Logic 注册完成后，应用启动阶段调用一次。

应放置：

- UI、Render、对象池等全局注册。
- 不依赖账号和服务器数据的本地对象初始化。
- 应用整个生命周期只需绑定一次的事件监听。
- 属性模块注册及属性缓存创建，例如 `UserAttrib.Ins.registerModule(this)`、`this.createAttribCache()`。

不应放置：

- 登录后才能发送的服务器查询。
- 依赖玩家、角色或账号数据的初始化。
- 每次重连或切换账号都必须重新执行的逻辑。

##### `protected initLogin(): void`

调用时机：首次收到角色信息时调用一次，早于 `loginOK()`。

应放置：

- 首次登录时向服务器查询模块数据。
- 建立当前角色首次登录所需的数据请求。
- 必须在登录完成前发起的初始化请求。

不应放置：

- UI 注册等应用级一次性初始化，此类逻辑应放在 `init()`。
- 仅用于重连恢复的数据查询，此类逻辑应放在 `initReconnect()`。
- 假定其他模块的登录数据已经全部就绪的处理。

##### `protected initReady(): void`

调用时机：首次 `initLogin()` 后延迟 50ms 调用，重连时不会调用。

应放置：

- 首次登录中需要稍后执行、用于避开登录关键路径的初始化。
- 需要等待其他模块首批消息开始下发后再进行的查询或校验。
- 与服务器消息弱相关、可以延迟执行的首次登录逻辑。

不要依赖固定 50ms 保证某条服务器消息一定到达；如果存在严格依赖，应监听对应消息或事件。

##### `protected initReconnect(): void`

调用时机：`_bReady` 已经为 `true` 后再次收到角色信息时调用。

应放置：

- 重连后重新查询可能失效或变化的服务器数据。
- 恢复当前角色的临时状态、倒计时和服务端同步状态。
- 补发重连期间必须重新发起的请求。

不应重复绑定 `init()` 中已经存在的永久监听；需要重绑的监听必须先取消或确保不会重复注册。

##### `protected loginOK(): void`

调用时机：收到登录完成事件，且当前 `_bLoginOK` 为 `false` 时调用；调用前基类会将 `_bLoginOK` 设为 `true`。

应放置：

- 必须等角色登录完成后才能执行的业务。
- 根据已同步数据建立运行态对象、刷新初始状态。
- 当前登录会话内使用的事件监听；如果监听会在下一次登录时重新绑定，必须在 `onLogout()` 中取消。

不要在这里重复执行已由 `init()` 完成的全局注册。

##### `protected loginOKReconnect(): void`

调用时机：未经过 `logout()`、且 `_bLoginOK` 已经为 `true` 时再次收到登录完成事件。网络断开之后，重连成功调用。

应放置：

- 网络重连完成后的二次恢复。
- 只需要在重复登录完成事件中执行、而首次登录不需要执行的逻辑。

当前项目暂无继承类实现该函数。新增实现前应确认连接流程确实会在不触发 `EVT_LOGOUT` 的情况下再次派发 `EVT_LOGIN_OK`。

##### `protected afterLoginOK(): void`

调用时机：每次登录完成事件中，所有 Logic 的 `onLoginOK()` 第一轮执行完后调用。

应放置：

- 依赖多个模块均已完成 `loginOK()` 的跨模块初始化。
- 汇总状态、红点计算、开放状态计算。
- 需要避免受 Logic 注册顺序影响的登录收尾逻辑。

##### `protected onLogout(): void`

调用时机：收到登出事件时，由 `LogicBase.logout()` 重置登录标记后调用。

必须处理：

- 清理当前账号、角色的服务器数据缓存和临时状态。
- 清除 Timer、Tween、请求等待状态和业务队列。
- 取消在 `initLogin()`、`loginOK()` 等登录生命周期中绑定的事件。
- 关闭或重置只能属于当前角色的对象和状态。
- 属性模块数据变化后按需设置 `this.dirty = true`。

一般不要清理由 `init()` 创建且整个应用生命周期共用的注册和永久监听，否则重新登录时不会自动执行 `init()` 来恢复它们。

##### `public onChangeMap(mapID, originMapID, lastMapId, lastOriMapId): void`

调用时机：收到 `EVT_BEFORE_LEAVE_MAP`，地图正式切换完成前调用。
参数含义：
- mapID 地图ID，如果是副本则为动态创建。正常地图与originMapID一致
- originMapID 原始地图ID，如果是副本则是根据原始地图创建的动态地图。与xmap.json配置的ID一致。
- lastMapId 前一张图的ID
- lastOriMapId 前一张图的原始ID
- 可以根据lastOriMapId判断从哪个地图出来

应放置：

- 清理旧地图中的实体、特效、计时器和临时引用。
- 关闭只属于旧地图的 UI。
- 保存离开旧地图前必须记录的状态。

该函数在基类中为空，继承类覆盖时通常不需要调用 `super.onChangeMap()`。

##### `public onMapChanged(mapID, originMapID, lastMapId, lastOriMapId, bEnterMap): void`

调用时机：收到 `EVT_MAP_CHANGED` 后调用。在此之前框架已经派发 `EVT_MAP_LOADING_COMPLETE` 并结束 Loading 表现。

应放置：

- 根据新地图创建场景相关对象或恢复表现。
- 刷新地图相关 UI、玩法状态和控制逻辑。
- 处理首次进入地图与普通切图差异；`bEnterMap` 表示是否为进入地图流程。

该函数在基类中为空，继承类覆盖时通常不需要调用 `super.onMapChanged()`。

##### `public onDayChange(daysCrossed: number): void`

调用时机：全部 Logic 进入 Ready 状态后，框架每秒检查服务器日期；检测到日期值变化时调用。

应放置：

- 重置每日次数、每日缓存和本地跨天标记。
- 重新查询或刷新每日活动、商店、红点等状态。

参数名虽然是 `daysCrossed`，当前实际传入的是 `ServerTime.ins.getOpenServerDays()`，即开服天数，不是“本次跨过了几天”。此外 `_oldDay` 登录时会被设置为 `0`，所以登录后的第一次检查通常也会调用该函数，不能只按午夜场景设计。

##### `public debugAward(): void`

调用时机：DEBUG 构建收到 `EVT_DEBUG_AWARD` 时调用；非 DEBUG 构建不会调用。

应放置：仅供开发环境使用的奖励、数据或表现调试逻辑，禁止承载正式业务。

#### 属性计算相关函数

`LogicBase` 同时实现了 `IAttrib`。只有参与角色属性汇总的 Logic 才需要使用以下函数。

##### `protected createAttribCache(): void`

为当前 Logic 创建 `AttribCache`。当模块属性计算复杂、需要缓存时，在 `init()` 中调用，并通过 `UserAttrib.Ins.registerModule(this)` 注册到总属性系统。

##### `public getAttrib(property: number): MyBigInt`

- 已创建属性缓存时：按需从缓存读取；缓存为脏时会先清空缓存并调用 `calcAttirbs()` 重新计算。
- 未创建属性缓存时：基类固定返回 `MyBigInt.ZERO`。
- 简单且不使用缓存的属性模块必须自行覆盖 `getAttrib()`，直接计算并返回属性值。

##### `calcAttirbs(): void`

缓存型属性模块覆盖此函数，把当前模块贡献的全部属性重新写入缓存。函数名是项目现有拼写，覆盖时必须保持为 `calcAttirbs`。

应遵循：

- 使用 `setAttrib(property, value)` 写入确定值。
- 使用 `addAttrib(property, value)` 累加同一属性的多项来源。
- 如果模块需要单独战力，在其他属性计算完成后写入 `ROLE_PROPERTY_FIGHTPOWER`。
- 不要在该函数中发送网络请求、派发业务事件或修改属性来源数据，保证重复计算没有副作用。

##### `public set dirty(value: boolean)`

属性来源发生变化后设置 `this.dirty = true`。它会同时标记本模块缓存和父属性模块为脏，使下一次读取时重新计算。不要直接调用 `calcAttirbs()` 强制刷新，也不要在数据未变化时频繁置脏。

##### `public set parentAttrib(value: IAttrib)`

由属性汇总方建立父子关系。通常通过 `UserAttrib.Ins.registerModule(this)` 自动设置，业务代码不应手工维护；实体从模块中移除时，若曾建立父属性关系，应按现有模块模式解除关联。

##### `protected setAttrib()` / `protected addAttrib()`

仅供缓存型模块在 `calcAttirbs()` 中写缓存：

- `setAttrib`：覆盖指定属性。
- `addAttrib`：在指定属性当前值上累加。

未调用 `createAttribCache()` 时这两个函数不会产生效果。

##### `getModuleName(): string`

属性模块覆盖后返回稳定、可识别的模块名称，主要用于属性模块注册日志和调试。未参与属性系统的 Logic 可以不覆盖。

#### 框架入口：继承类不要覆盖

以下函数负责分发和维护基类状态，业务继承类应实现上面的扩展点，不要覆盖这些入口：

| 函数 | 框架职责 |
|---|---|
| `onRoleInfo()` | 根据 `_bReady` 分派 `initLogin()`、`initReady()` 或 `initReconnect()` |
| `onLoginOK()` | 根据 `_bLoginOK` 分派 `loginOK()` 或 `loginOKReconnect()` |
| `onAfterLoginOK()` | 调用 `afterLoginOK()` |
| `logout()` | 重置登录、重连标记并调用 `onLogout()` |
| `isReady` | 表示该 Logic 是否已经处理过首次角色信息 |

#### 推荐实现模板

```ts
export class ExampleLogic extends LogicBase {
    private static _ins: ExampleLogic;

    public static get ins(): ExampleLogic {
        if (!ExampleLogic._ins) {
            ExampleLogic._ins = new ExampleLogic();
        }
        return ExampleLogic._ins;
    }

    public init(): void {
        // 注册 UI、绑定应用级永久事件、创建本地对象。
    }

    protected initLogin(): void {
        // 首次登录查询模块服务器数据。
    }

    protected initReconnect(): void {
        // 重连时重新查询需要恢复的数据。
    }

    protected loginOK(): void {
        // 使用已经同步完成的数据建立当前登录会话状态。
    }

    protected afterLoginOK(): void {
        // 执行依赖其他 Logic 已完成 loginOK 的收尾逻辑。
    }

    protected onLogout(): void {
        // 清理账号数据、定时器、队列和登录期事件监听。
    }

    public onChangeMap(
        mapID: number,
        originMapID: number,
        lastMapId: number,
        lastOriMapId: number
    ): void {
        // 清理旧地图状态。
    }

    public onMapChanged(
        mapID: number,
        originMapID: number,
        lastMapId: number,
        lastOriMapId: number,
        bEnterMap: boolean = false
    ): void {
        // 初始化新地图状态。
    }

    public onDayChange(daysCrossed: number): void {
        // 刷新每日状态；当前参数实际表示开服天数。
    }
}
```

