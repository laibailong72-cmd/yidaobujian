# 一刀不剪

免费的本地视频工作台 + 浏览器插件。支持本地视频处理、素材管理，以及适配页面的商品视频查看、复制和下载。

**不需要注册一刀不剪账号，也不需要激活码。** 平台账号登录和平台查看额度仍由对应平台管理。

## Windows 用户：下载后双击启动

需要 **Windows 10/11 64 位、Microsoft Edge 和首次安装时的网络连接**，不需要预先安装 Node.js、FFmpeg 或 Python。

1. 点击上方 **Code → Download ZIP**，或 [直接下载项目](https://github.com/laibailong72-cmd/yidaobujian/archive/refs/heads/main.zip)。
2. **先解压**到一个固定文件夹，例如 `D:\Apps\一刀不剪`。不要在 ZIP 内直接运行。
3. 双击根目录的 **`start.cmd`**。第一次会下载和校验所需依赖，完成后打开工作台，首次下载需要等待几分钟。
4. 后续直接双击 `start.cmd`，已安装依赖不会重复下载。

也可以先双击 `install.cmd` 只安装依赖，稍后再启动。默认无须管理员权限，不会永久修改 PowerShell 执行策略；依赖、任务记录、临时文件和成品保存在项目目录。请不要在系统目录或没有写权限的位置安装。

如果启动失败，窗口会显示具体原因。检查网络、磁盘空间和 Edge 是否安装；不要关闭防护或绕过浏览器安全警告。企业策略可能阻止脚本运行，此时请联系设备管理员。

## 只用浏览器插件

下载 [一刀不剪-浏览器插件.zip](https://github.com/laibailong72-cmd/yidaobujian/blob/main/一刀不剪-浏览器插件.zip)（打开后点下载按钮），解压；也可使用完整项目里的 `browser-extension` 文件夹。

1. Chrome 地址栏输入 `chrome://extensions`，Edge 输入 `edge://extensions`。
2. 打开 **开发者模式 → 加载已解压的扩展程序**。
3. 选择**直接包含 `manifest.json` 的文件夹**。
4. 刷新目标网页，看到「一刀不剪」悬浮框即可操作。安装后保留该文件夹。

插件需要浏览器手动确认安装，Agent 下载文件不等于浏览器已安装插件。macOS/Linux 用户可按上述方法试装插件，桌面工作台目前仅支持 Windows；其他系统未做完整验证。

## 交给自己的 Agent 安装

直接把下面这段话发给你的 Agent：

> 请安装并使用这个项目：https://github.com/laibailong72-cmd/yidaobujian 。先阅读仓库的 SKILL.md，按实际系统执行安装和自检。安装完成后告诉我项目位置；如果安装浏览器插件，指导我完成浏览器确认。不要修改我的全局 AGENTS.md。

如果你的 Agent 支持文件夹式 Skill：

1. 下载 [一刀不剪-Agent技能.zip](https://github.com/laibailong72-cmd/yidaobujian/blob/main/一刀不剪-Agent技能.zip)。
2. 解压，把其中的 **整个 `yidaobujian` 文件夹**放进该 Agent 的 skills 目录，保留 `SKILL.md` 和 `scripts`。
3. 按该 Agent 的要求刷新或重启技能列表，再说“使用一刀不剪，帮我安装工作台”。

也可以从完整项目复制 `skills/yidaobujian/`。不要只复制一个 `SKILL.md`；不同 Agent 的 skills 目录不同，以你的 Agent 文档为准。安装脚本可指定目录，默认有 D 盘时优先放到 D 盘。

## 可以做什么？

| 使用位置 | 主要功能 |
| --- | --- |
| 桌面工作台 | 素材管理、视频转换与变体处理、黄金 3 秒、混剪、预览、缓存管理、ROI 计算等 |
| 浏览器插件 | 商品 ID、商品视频列表、分页、链接复制、原视频跳转、实际指标与 CSV、可用媒体地址的普通下载 |
| 千川上传 | 本地视频预检、授权账户内的上传和结果核对；需要登录平台，并开通或加入组织、拥有目标账户权限 |

打开平台页面后，按界面选择商品或视频。原视频跳转支持 Ctrl 连续后台打开；数据查询受账号权限和平台实际返回影响。插件主要围绕抖音电商罗盘商品榜单等页面开发，并非所有平台所有页面通用。

罗盘入口现在只使用本仓库的独立插件，不包含第三方隐藏类目解锁组件。若独立罗盘窗口没有显示插件，请按上面的手动加载步骤安装。

## 更新和常见问题

**没有界面？** 先运行 `install.cmd`，看错误提示。请确认解压完整，Edge 已安装，首次联网下载成功。

**数据为空、下载失败或达到上限？** 确认网页本身能查看对应内容，再刷新重试。平台配额不会被本项目解除；网页改版、权限不足或地址失效时，部分在线功能可能不可用。

**更新会删除成品吗？** Agent 安装器只更新项目文件，保留 `desktop/outputs`、`desktop/work`、`desktop/cache` 和运行依赖。手动更新前先关闭工作台，备份后用新源码覆盖同一项目目录，再运行 `install.cmd`。不要删除数据目录。

**能保证所有功能都适用吗？** 本次验证了全新依赖安装、重复安装、后台启动和退出、页面资源、免激活账户、真实视频转换。平台真实登录、上传、在线下载和所有 Windows 版本未做全面回归，不承诺平台审核或处理效果。

## 开发和自检

安装后，在项目根目录使用本地 Node：

    desktop\runtime\node.exe scripts\doctor.cjs
    desktop\runtime\node.exe scripts\check-source.cjs
    desktop\runtime\node.exe --test tests\core.test.cjs tests\community.test.cjs
    desktop\runtime\node.exe scripts\smoke.cjs

运行 `smoke.cjs` 前先关闭此目录的工作台：它会启动和退出后台，并创建小段合成视频验证真实转换，不操作真实平台账户。

目录：`desktop` 是工作台，`browser-extension` 是插件，`skills/yidaobujian` 是 Agent 技能，`scripts` 是安装与检查脚本。详细依赖见 [运行依赖](docs/运行依赖.md)，验证范围见 [验证记录](docs/发布审核清单.md)。

## 许可和反馈

项目代码采用 [MIT License](LICENSE)，允许使用、修改与分发，并保留许可声明。下载的 Node、FFmpeg、Playwright 依赖各自遵循原许可证；本仓库不附带第三方二进制。平台内容和账号权限不因本项目许可改变。

遇到问题请到 [Issues](https://github.com/laibailong72-cmd/yidaobujian/issues) 提供系统、版本、操作步骤和错误提示。不要公开 Cookie、令牌、平台账号资料或客户视频。
