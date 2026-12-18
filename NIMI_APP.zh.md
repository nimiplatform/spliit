# Spliit 分账助手

面向旅行、合租与朋友聚会的本地优先群组 AA 分账应用，内置精确到最小货币单位的结算算法，打开即用、无需强制登录。

## 当前可用功能

- **开箱即用**：首次打开即可体验内置示例群组（*Tokyo Weekend Trip*），也可以随时新建群组、添加成员并选择任意 ISO-4217 货币。
- **灵活分账方式**：支持均分（Evenly）、按份额（By Shares）、按百分比（By Percentage）与按金额（By Amount），沿用 Spliit 原生最大余数分摊算法，确保所有账目零误差闭环。
- **极简结算建议**：实时可视化展示每位成员净余额，自动计算最少转账次数的结清方案，点击 **Mark as Paid** 一键记账结清。
- **统计与导出**：查看群组总支出、我的实付/应付、分类与成员维度统计，并随时导出 CSV 明细或 JSON 备份。
- **按需调用 Nimi AI**：
  - **AI 分账助手**：用自然语言描述消费与特殊分摊规则（例如 *"Alice 付了 ¥18,600 居酒屋晚餐，Bob 没喝酒，Alice 和 Carol 平摊 ¥4,200 清酒"*），自动解析为结构化 Spliit 账单并一键入账。
  - **群聊结算文案**：基于精确的结算转账方案，自动生成友好、可直接复制到群聊的 AA 结账通知。
  - **小票识别（可选）**：上传小票图片，通过 Nimi Document OCR 提取文字与金额送入解析器。

## 配置与连接说明

- 创建群组、记账、查看余额/统计及导出 CSV/JSON 均完全本地运行，无需登录或连接 Nimi PC。
- 仅在您主动使用 AI 解析、结算文案、小票识别或 Nimi PC 备份功能时，才会按需连接 Nimi Runtime。模型槽位由 Nimi Center 统一管理（`assistant` 文本模型用于 AI 解析与文案，`ocr` 槽位可选用于小票识别）。

## 数据与存储

- 群组、账单与活动记录默认保存在浏览器本地存储（`localStorage`），离线或刷新页面均不会丢失。
- 如需同步到 Nimi PC，可在群组设置（Settings）中手动点击 **Save to Nimi PC** 或 **Load from Nimi PC**，读写您的私有 Nimi Runtime JSON 存储（`spliit/v1/groups.json`）。
- 不包含任何第三方统计追踪，也无需外部 PostgreSQL 或 S3 服务。

## 使用说明与支持

- 外币消费需手动填写参考汇率以保证离线可用，不会请求外部汇率接口。
- 本应用基于 MIT 许可的开源项目 [Spliit](https://github.com/spliit-app/spliit) 适配。问题反馈与建议请前往 [nimiplatform/spliit](https://github.com/nimiplatform/spliit/issues)。
