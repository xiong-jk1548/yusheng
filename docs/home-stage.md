# 在本地家园接入小代理

`web/home-stage.js` 是无依赖 ES 模块。它把单个意图转为宿主已有的动作请求，宿主继续负责素材、房间、寻路和交互。模块不请求网络、不读档案、不发布内容。调用者只需提供公开伙伴 ID 和受限的舞台能力，不要传入管理令牌、档案、原始消息或模型回复。

## 本地试跑

在项目根目录用 Node 24 运行。示例用三个合成伙伴模拟宿主，依次得到同房挥手请求、重复事件拒绝、镜头不匹配跳过、手势归属。

```bash
node --test test/home-stage.test.mjs
node --input-type=module <<'JS'
import { createHomeBridge } from './web/home-stage.js'
const people = [{id:'ash'}, {id:'birch'}, {id:'cedar'}]
const world = {
  current: 0,
  available: i => i >= 0 && i < people.length,
  locate: i => ['客厅','观星露台','客厅'][i],
  greet: i => console.log('挥手请求', i)
}
const bridge = createHomeBridge({people, world})
const intent = {id:1, agent:'ash', action:'visit', room:'lounge', target:'cedar'}
console.log(bridge.dispatch(intent))
console.log(bridge.dispatch(intent))
console.log(bridge.dispatch({id:2, agent:'birch', action:'stars', room:'terrace', target:null}))
console.log(bridge.gesture(2, 'pet'))
JS
```

## 接驳顺序

1. 用宿主建场时同一顺序的 `people` 数组初始化 `createHomeBridge({people, world, allowInvite, walker, route})`。按 `people[i].id` 精确绑定舞台索引，大小写敏感，ID 必须符合 `^[a-z][a-z0-9_-]{0,31}$`，不可重复。禁止从昵称、模型名、页面选中项或列表排序猜测身份。不合规 ID 需在本地建立一一对应的稳定别名。初始冲突抛错，每次投递与手势都会重新检查名单。宿主若整体替换数组，必须同步停用旧桥、重新核对舞台顺序并重建桥。
2. 只从受信的本地引擎顺序投递新事件。传给 `dispatch` 的 JSON 对象恰有 `id, agent, action, room, target` 五个字段。ID 为所有伙伴共用的单调递增非负安全整数。`visit` 的目标是另一位伙伴 ID，其余目标为 `null`。`rest` 只用 `rest`，`stars` 只用 `terrace`，其余用 `lounge` 或 `terrace`。消息、模型生成文本和任意页面事件都无权调用这个入口。
3. 每个桥在内存保存最高已受理序号，重复或乱序会返回 `stale`。已跳过和宿主调用异常的事件也不自动重试。刷新、重建名单或重启后，调用者应按实验实例持久化投递水位，从下一条开始。回放、快照回退和页面重绘仅展示历史，不要再向舞台发送旧意图。若恢复后引擎重用事件号，为新运行分配隔离的实例和队列，先停用旧桥。模块不能保证跨崩溃恰好执行一次。
4. 将同步回执 `{id, status, reason}` 与后续真实宿主结果分开记录。无效格式的 `id` 为 `null`。宿主调用抛错只返回 `host-error`，可能已经有副作用，需在本地核实。

| status | 含义 |
| --- | --- |
| requested | 已向宿主发出请求。即使有入队确认，仍需另行核实完成。 |
| observed | 看到伙伴已在休息队列，或接收宿主已处理的手势记录。桥无法从意图本身验证手势真实性。 |
| skipped | 当前无法处理，如素材缺失、镜头不匹配、目标不在场、无对应能力或宿主拒绝。 |
| rejected | 格式、身份、名单或序号错误，或宿主发生异常。 |

## 三种宿主能力

`world.available(i)` 表示有素材，不代表伙伴在当前房间。`world.current` 的 0 和 1 分别对应客厅与观星露台。`world.locate(i)` 返回客厅、观星露台、休息中或场景素材暂缺。缺少自身或拜访目标的素材时，桥跳过并记录 `asset`。

- **基础接入。** 默认不切换镜头、不邀请。场内拜访降级为 `world.greet(i)` 挥手请求，无法证明双方交流成功。散步和观星无寻路回调时记录 `walker-unavailable`。休息只能查到已在休息队列的状态。不会用仅选中角色的 `move(i)` 伪装寻路，也不用 `perform(i)` 假装观星。只有在本地明确传入 `allowInvite: true`，且镜头对应意图、拜访目标已在场、`canInvite(i)` 允许时，才会尝试 `invite(i)` 把发起者请入当前房间。邀请可能置换其他伙伴，当次只记录邀请请求，不能算原动作成功。
- **同房寻路。** 可传同步函数 `walker({index, action, room, targetIndex, id})`。仅在当前房间接管散步、观星和拜访。把索引交给宿主已有寻路，宿主复核暂停、忙碌、目标位置、可行路径和动作素材。只有明确返回 `true` 才认定入队。拒绝后不再发起挥手等替代请求。
- **完整调度。** 可单独授权同步函数 `route({index, action, room, targetIndex, id})`。它优先于上述两种路径，接管散步、观星、休息、拜访，适用于跨房间或后台活动。它独立于 `allowInvite`，必须自行处理占用、忙碌、暂停、素材降级、目标与房间复核等保护。客厅容量 4，观星露台容量 3。不要默认移动用户镜头或挤走其他伙伴。`true` 记录 `requested/route`，其他返回值记录 `skipped/route-declined`，无二次投递。

两个回调仅接收有界动作、房间、整数索引和事件号，无目标时 `targetIndex` 为 `null`。不要传异步函数。宿主可同步入队，再在完成、取消或超时时以实例、事件号和伙伴索引核对结果。仅完成回调或独立观测可作动作反馈。无法观测时保留未知结果，切勿从挥手、入队、模拟奖励或跳过推断真实家园的收益。

## 手势从宿主传回

原有全局手势通知没有角色参数。应在宿主实际处理摸头、抱起、放下且仍持有角色索引的分支中，先调用 `bridge.gesture(index, action)`，再把非空结果交给本地引擎的受信交互入口。调用时角色应仍在对应房间。没有明确索引时丢弃，不要推断当前选中者就是受影响者。

```js
function onActorGesture(index, action) {
  const event = bridge.gesture(index, action) // pet / carry / land
  if (event) recordLocalInteraction(event.agent, event.action)
}
```

`recordLocalInteraction` 由接入方提供。这个入口返回的只有 `{agent, action}` 或 `null`。同一手势只记一次，不向多个来源重复订阅。引擎回显的手势意图只核对在场情况，不会再次触发动画。对于无法指出角色的旧插件，保留宿主原有交互即可。
