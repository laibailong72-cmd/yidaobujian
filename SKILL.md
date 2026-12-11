---
name: yidaobujian
description: Repository entry for installing and using the 一刀不剪 Windows video workbench and browser extension. For a standalone Agent skill, copy the skills/yidaobujian folder.
---

# 一刀不剪安装入口

This file is the repository entry. Read [the install skill](skills/yidaobujian/SKILL.md) for the full workflow and constraints.

When working in this checkout, inspect and run `scripts/install.ps1`, then `desktop/runtime/node.exe scripts/doctor.cjs`. Use `start.cmd` to open the desktop. The first install needs network access, Windows 10/11 x64 and Microsoft Edge. The community edition needs no activation.

For an agent's own skills directory, copy **the entire `skills/yidaobujian` folder**, including its scripts, or unpack `一刀不剪-Agent技能.zip` there. Do not copy this root entry alone. The standalone skill can download and install the project from GitHub. No global AGENTS.md modification is needed.

Platform login and uploading/publishing remain separate user actions; installation does not authorize them. Browser extension installation still needs the user's browser settings step.
