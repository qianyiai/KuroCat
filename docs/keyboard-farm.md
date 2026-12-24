# KuroCat · 键盘农场

每敲一个键，小猫面前对应的地块就得到一点水。等作物成熟，再敲一次就能收获。打开大图可以查看每块地的生长进度，给下一茬选种、建造水井或风车，也可以把收成放进仓库合成。

这份实现基于 [KuroCat v4.7.0](https://github.com/qianyiai/KuroCat/tree/v4.7.0)。尚未适配后续版本及升级流程，桌面端沿用 v4.7.0 的更新逻辑。试用时建议先打开下面的浏览器预览，避免影响已安装的桌宠。

<img src="./keyboard-farm-pet.png" alt="小猫面前的键盘上能看到各键的作物和建筑" width="340">

## 两分钟试玩

用 Node.js 24 和 npm 在仓库根目录运行以下命令。

```sh
npm ci
npm run dev
```

1. 打开 [65% 键盘预览](http://localhost:1420/preview.html) 或 [108 键预览](http://localhost:1420/preview.html?layout=108)。在页面里分别敲几次 A、S 和 D，观察对应键位。
2. 点击猫面前的键盘或右下角的农场按钮。选中地块浇水、收获，或打开「下茬规划」和「建造」。
3. 打开「农场手册」，进入仓库、周订单、图鉴或好友页。默认好友为本地模拟，好友码 `KURO-DEMO`。
4. 在「统计」里导出 JSON 存档。导入会替换当前进度，请先备份。存档保存在当前浏览器或桌面应用的本地存储中，包含各键敲击次数和地块状态。

![展开键盘农场后可查看作物、切换玩法和打开农场手册](./keyboard-farm.png)

## 开发与验证

| 操作 | 命令 |
| --- | --- |
| 农场逻辑、存档迁移、路径和好友测试 | `npm run test:farm` |
| 桌面前端类型检查与构建 | `npm run build` |
| 官网构建 | `npm run build:web` |
| 桌面调试，需要 Rust 和 Tauri 2 开发环境 | `npm run tauri:dev` |

桌面端右键点击桌宠，选择「打开键盘农场」。`src/catEngine.ts` 负责把真实输入转发给 `FarmGame` 并绘制小键盘。`src/farmZoom.ts` 和 `src/farmPanel.ts` 使用同一个农场实例。官网演示动作只用于动画，不应替玩家种植。

`src/farm.ts` 管理游戏进度、存档升级和多窗口写入锁。当前存档键为 `kurocat-farm-v6`。网页请使用本机地址或 HTTPS。桌面端继续使用 KuroCat 原有输入和密码保护机制。

## 可选的联网好友

不配置任何服务即可游玩。`preview.html` 始终使用本地好友。桌面版和官网通过 `src/farmSession.ts` 选择好友服务。

如需联调，使用独立的 Supabase 测试项目，启用匿名登录，依次在 SQL 编辑器执行 `supabase/migrations/20261203_farm_friends.sql` 和 `20261203_farm_friends_reward_fix.sql`。可用 `supabase/tests/farm_social_smoke.sql` 做事务回滚测试。两份脚本有相同的日期前缀，请按上述顺序手动执行。

复制 `.env.example` 为 `.env.local`，填入项目 URL 和客户端可发布密钥后重新启动或构建。`VITE_` 变量会进入客户端，请勿填入管理员密钥。开启联网后会同步昵称与农场快照等游戏数据。
