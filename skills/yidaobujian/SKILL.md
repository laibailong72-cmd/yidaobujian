---
name: yidaobujian
description: Install, check, launch, or update the 一刀不剪 Windows video workbench and its Chrome/Edge extension when the user asks to use this project. Includes a local installer and health check; platform login remains with the user.
---

# 一刀不剪

Use this skill for installation and operation of https://github.com/laibailong72-cmd/yidaobujian . It is an MIT community edition: no project account, activation key or machine binding is required.

## Install

1. Determine the OS. Desktop requires Windows 10/11 x64 and Microsoft Edge. On other systems, explain that only manual browser-extension loading is supported; do not run Windows scripts.
2. Read `scripts/install.ps1` before executing it. Choose a writable installation location; prefer D:/Apps/yidaobujian when D: exists, otherwise use a location chosen by the user. Do not overwrite an unrelated nonempty directory.
3. Run `powershell.exe -NoProfile -ExecutionPolicy Bypass -File <skill>/scripts/install.ps1 -Destination <path>`. This downloads the public repository and invokes its local dependency installer. First install needs Internet access. Use `-SourceRoot <repo>` for an already downloaded repository. No administrator privileges, persistent execution-policy changes or global AGENTS edits are needed.
4. Verify success with `<path>/desktop/runtime/node.exe <path>/scripts/doctor.cjs`. If installation fails, report the specific dependency/network error. Do not claim installation succeeded just because a script was started.

## Use

- Start the desktop with `<path>/start.cmd`; keep the repository folders together. Outputs and profiles are under `<path>/desktop`.
- For the browser plugin, open chrome://extensions or edge://extensions and let the user load `<path>/browser-extension` in developer mode. Do not claim the extension is installed merely because its files were downloaded. Keep the folder after loading it.
- Logging into third-party platforms is separate. Ask the user to complete interactive login or verification. Installing this project does not authorize uploading videos, advertising spend or publishing; those require the user's corresponding request.
- `doctor.cjs` checks prerequisites. `smoke.cjs` temporarily starts and stops the project and creates a tiny synthetic conversion; run only with this installation closed. It does not validate platform login, download quotas, online metrics or actual upload.

## Update and troubleshoot

Re-run the installer for a directory carrying `.yidaobujian-install.json`; project files update while local outputs, cache, profiles and runtime remain. Do not delete those directories as an update shortcut. When running from a Git checkout, update through Git and rerun `scripts/install.ps1` instead.

Use the installed README for feature instructions and `docs/运行依赖.md` for dependency details. Missing platform data stays missing; do not bypass quotas or invent metrics. Diagnostic logs may contain local paths and session details: inspect locally and redact before sharing.
