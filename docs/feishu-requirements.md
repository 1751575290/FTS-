# FTS 提需飞书表格

这套链路把发给 PM Agent 的提需工单转换为 FTS 的飞书多维表格记录。表格沿用已有需求池的字段，并补充 `提需人` 和 `处理人`。事件接收使用飞书应用长连接，表格写入使用 Bitable API。解析、字段映射和幂等写入位于 `scripts/feishu_requirements.py`，监听入口位于 `scripts/feishu_requirements_listener.py`。

## 工单填写格式

用户可以在 PM Agent 私聊或已加入 PM Agent 的提需群里发送以下文本。字段名支持中文冒号和英文冒号。

```text
类型：需求
一级模块：费用管理
二级模块：费用构成
功能点：费用率趋势
需求描述：展示费用率同比和环比
优先级：P1
处理人：待分配
```

`功能点` 和 `需求描述` 是必填项。未填写的字段保留为空，默认值为 `类型=需求`、`优先级=P1`、`需求状态=待评审`、`是否处理=未处理`。未明确填写 `提需人` 时，系统使用飞书事件里的发送人 open_id。没有消息时间时不会编造时间，机器人自身发送的消息和图片等非文本消息会忽略。

## 表格字段

| 字段 | 用途 |
| --- | --- |
| 功能点 | 需求池中的功能点或标题 |
| 类型 | 需求、BUG、优化 |
| 一级模块 / 二级模块 | FTS 模块层级 |
| 需求描述 | 业务背景和验收描述 |
| 原型/截图 | 可选链接 |
| 优先级 | P0 到 P3 |
| 需求状态 | 待评审、待排期、处理中、待验收、已确认、已关闭 |
| 是否处理 | 未处理、处理中、已处理 |
| 定位原因 | 问题定位结论 |
| 处理方案/结果 | 处理记录和验收结果 |
| 提需人 / 处理人 | 需求提出人与当前负责人 |
| 提交时间 | 飞书消息时间 |
| 工单来源 | 可选来源链接 |
| 工单ID | 飞书消息 ID，用于幂等去重 |

## 首次初始化

PM Agent 需要在飞书开放平台开通以下能力并重新发布应用。未开通时，程序会明确报权限错误，不会创建假表或丢弃工单。

- 多维表格应用编辑权限，通常为 `bitable:app` 或对应 Base 编辑权限
- 接收消息事件 `im.message.receive_v1`
- 如果在开放平台用表格 API 创建普通电子表格，还需要 `sheets:spreadsheet:create`。本实现使用多维表格，不依赖该权限

配置应用 ID 和密钥时只使用环境变量，不要提交到 Git。

```powershell
$env:FTS_FEISHU_APP_ID = "<PM Agent App ID>"
$env:FTS_FEISHU_APP_SECRET = "<PM Agent App Secret>"
python scripts/feishu_requirements.py --setup-only
```

命令成功后会输出不含密钥的 JSON，例如 `{"app_token":"...","table_id":"..."}`。把它作为服务环境变量保存，然后启动长连接监听。

```powershell
$env:FTS_FEISHU_REQUIREMENTS_TARGET = '{"app_token":"...","table_id":"..."}'
# 只接收指定会话，多个 chat_id 用英文逗号分隔。建议生产环境配置。
$env:FTS_FEISHU_REQUIREMENTS_CHAT_ID = 'oc_xxx,oc_yyy'
python scripts/feishu_requirements_listener.py
```

监听程序启动时会校验目标表字段。监听器不会在缺少目标配置时自行创建表，避免服务重启产生重复表，必须先完成一次 `--setup-only`。设置 `FTS_FEISHU_REQUIREMENTS_CHAT_ID` 后，只有白名单会话的消息才会入表，避免 PM Agent 在其他群里的聊天被误收。每条消息使用稳定的 `client_token` 写入，服务重启或飞书重投不会产生重复记录。服务应由 systemd、Windows 服务或现有发布进程托管并设置自动重启。

## 本地验证

```powershell
& '.runtime/tools/postgresql-16.11/pgsql/pgAdmin 4/python/python.exe' -m unittest discover -s scripts/tests -p 'test_feishu_requirements.py' -v
```

测试使用合成事件和模拟 Bitable 客户端，不包含真实财务数据、个人信息或飞书密钥。
