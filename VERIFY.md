# Verification / 验证说明

Release candidate / 发布候选：**0.16.76-rc.1**.

## Reproduce the source checks / 重跑源码测试

From the repository root with Node.js 24 and npm / 在仓库根目录使用 Node.js 24 与 npm：

```sh
npm ci
npm test
```

Tests use the version of esbuild pinned in the lockfile. They exercise the workbench against synthetic fixtures; they don't need a model account or live project. The verification run used Node.js 24.24.0 and the same esbuild 0.25.12 version already installed in the test environment.  
测试使用锁定的 esbuild，使用合成数据，不连接模型账号或真实项目。此次测试使用 Node.js 24.24.0 与环境内已有、和锁文件一致的 esbuild 0.25.12。

- 13 test suites passed, including the mocked UI flows, state transitions, existing-session check-ins, two UI languages, and schedule regression cases for Los Angeles, Berlin, and Shanghai. The mocked results are not a native desktop or live-provider acceptance test.  
  13 组测试通过，覆盖模拟界面的任务状态、原会话检查、双语以及洛杉矶、柏林、上海的定时回归；这不等同于原生客户端或真实模型服务验收。
- If an existing schedule in a repeated daylight-saving hour is saved without changing its displayed time, its original instant is kept. For a new ambiguous time, the browser selects the earlier occurrence. Nonexistent spring-forward times are rejected.  
  夏令时秋季重复时段内，重新保存没改动过的现有定时保持原时刻；新建歧义时间使用浏览器解析的较早一次。春季跳时造成的不存在时间会被拒绝。

## Install and web acceptance / 安装与网页版验收

- Paseo **0.18.2** on Linux, Chromium, fresh daemon profile, plugin installed from a local source directory.
- Verified in the browser: Chinese/English UI and persistence; select a host and workspace, create a task and save its future one-time schedule; reply in the original session and see the reply; review and move the card to Done. The test session used a mock model provider and synthetic data.
- The scheduled-time callback and repeated check-ins were covered in the mocked tests, not by waiting for real runs from an external model. Real providers, Git URL installation, native Windows/macOS, and mobile were not verified. The manifest's minimum is a compatibility gate, not a claim that all subsequent versions and platforms are tested.

测试在 Linux 上使用 Paseo **0.18.2**、Chromium 和全新 daemon 配置，从本地源码目录安装。实测了中英文切换与记忆、选择主机和工作区、创建任务并保存未来的一次性定时、在合成测试会话中原会话回复并验收。真实模型、Git URL 安装、原生 Windows/macOS 和移动端未验证；实际到点触发与重复轮询只覆盖于合成测试。清单中的最低版本不代表实测过所有后续版本和平台。
