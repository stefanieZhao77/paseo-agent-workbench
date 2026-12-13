# Paseo Agent 工作台

简体中文 · [English](README.en.md)

一个 Paseo 插件。用同一张看板新建任务、接回已经开始的 Agent 会话、看进展，并在你确认结果后标记完成。

## 安装

1. 在运行 Paseo daemon 的电脑上解压源码。插件安装在 daemon 所在的主机，不是只装到浏览器。
2. 在 Paseo 中打开 **设置 → 插件**，启用插件。在插件来源填入解压目录的绝对路径，点击安装。也可以在 daemon 主机上运行：

   ```sh
   paseo plugin install "/absolute/path/to/paseo-agent-workbench"
   paseo plugin ls handoff-lab
   ```

3. 看到插件就绪后，在对应主机的侧栏打开 **Agent 工作台 / Agent Workbench**。先用测试项目试一遍，再用在日常项目里。

这是直接安装源码的方式，不需要从市场下载。Paseo 提供插件运行时；下面的开发测试依赖不需要装到日常插件里。[Paseo 官方安装说明](https://github.com/getpaseo/paseo/blob/main/public-docs/plugins/index.md)

## 怎么用

- **新建任务**：写目标、选主机和工作区。可以先保存、立即启动，或设为到点启动一次。
- **接着原对话**：把已有会话关联到看板，遇到问题从卡片内继续回复。Agent 回完，先看结果，再标完成。
- **定时检查**：在已经关联的原会话中按间隔检查进度，不是循环新开 Agent。结束、归档或撤销定时后不继续。
- **任务交接**：可记上游与下游的关系，保留人工验收；不要把它当作无人值守的生产调度器。

## 本地数据与权限

Paseo 插件使用 daemon 的权限，不是隔离沙箱。请只在你信任的主机上安装。工作台把任务设置保存在 Paseo；浏览器可在本地存储中缓存最近的会话预览，不应把缓存过期当成物理擦除。要清掉预览，在对应浏览器中清理该 Paseo 站点的本地存储（清除整站也会影响同站其他设置）。daemon 用户目录中，`~/.paseo/handoff-lab-run-tracking` 保存运行跟踪记录，`~/.paseo/handoff-lab-conversation-images` 用于已准备好的会话图片。需要清理时，先停用插件，再按需备份并移除这两个插件目录；不要删除整个 `~/.paseo`。

## 自己改

- `client/`：看板、任务、会话表单与界面；`shared/`：状态、审批、定时及中英文。
- `server/`：运行跟踪；`tests/`：回归测试。
- 运行和版本范围见 [验证说明](VERIFY.md)。

## 许可证

源码按 [PolyForm Noncommercial 1.0.0](LICENSE) 提供。可按条款用于非商业目的、修改及再分发；商业使用须另行许可。许可证原文为准。Paseo 及其依赖适用各自许可。
