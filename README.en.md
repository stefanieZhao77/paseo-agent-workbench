# Paseo Agent Workbench

[简体中文](README.md) · English

A Paseo plugin for creating tasks, picking up existing agent conversations, tracking progress, and marking results complete after review, all from one board.

## Install

1. Extract the source on the computer running your Paseo daemon. Plugins are installed on that host, not just in your browser.
2. In **Settings → Plugins**, enable plugins. Use the absolute path of the extracted directory as the plugin source, then install. Or run this on the daemon host:

   ```sh
   paseo plugin install "/absolute/path/to/paseo-agent-workbench"
   paseo plugin ls handoff-lab
   ```

3. Once the plugin is ready, open **Agent Workbench / Agent 工作台** in the sidebar for that host. Try a test workspace before using this plugin with day-to-day work.

This installs the source directly; it does not require a marketplace listing. Paseo supplies the plugin runtime. Developer test tools do not need to be installed into the plugin. [Official Paseo installation guide](https://github.com/getpaseo/paseo/blob/main/public-docs/plugins/index.md)

## What you can do

- **Create a task:** describe the goal and choose a host and workspace. Save it, start it now, or schedule a one-time start.
- **Keep the original conversation:** link a session to the board and reply from the task card. Review the result before marking it done.
- **Schedule progress checks:** check in periodically within the same linked conversation. A check does not create a new agent. Checks stop after the task ends, is archived, or the schedule is canceled.
- **Hand off work:** record dependencies while retaining human review. Do not treat the workbench as an unattended production scheduler.

## Local data and permissions

Paseo plugins run with the daemon's permissions; they are not sandboxed. Install only from sources you trust. The workbench stores task settings in Paseo and may cache recent conversation previews in browser local storage. Expiry does not guarantee physical deletion. To clear previews, remove local storage for the relevant Paseo site; clearing all site data can also reset other preferences. The daemon user can also have plugin files under `~/.paseo/handoff-lab-run-tracking` (run records) and `~/.paseo/handoff-lab-conversation-images` (prepared conversation images). Disable the plugin first, then back up or remove those two plugin directories if needed; don't delete the entire `~/.paseo` directory.

## Make it yours

- `client/`: board, tasks, and session UI. `shared/`: task states, review, schedules, and translations.
- `server/`: run tracking. `tests/`: regression tests.
- See [verification and compatibility](VERIFY.md).

## License

The source is provided under [PolyForm Noncommercial 1.0.0](LICENSE). Noncommercial use, modification, and distribution are allowed subject to its terms. Commercial use requires separate permission. The license text controls. Paseo and its dependencies remain under their respective licenses.
