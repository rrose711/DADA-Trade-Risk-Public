# 项目四 · 评阅与附件索引

本次评阅以 DADA-v2.0 和 2026 年 12 月 28 日发布批次为准。[互动演示](https://rrose711.github.io/dada/)提供固定快照，访客填写的数据仅在本页计算。

## 老师可以复核什么

| 评阅内容 | 材料位置 | 核查方式 |
|---|---|---|
| 更新机制 | [运行摘要](UPDATE_EVIDENCE.md)、[回执摘录](data/update-receipts.json)、[后端与依赖](BACKEND_REVIEW.md) | 查看 10 次日检查及 4 次周检查或手动复验，区分定时采集与静态展示 |
| 数据和来源 | [指标与数据源](MODEL.md)、[署名与使用范围](THIRD_PARTY_NOTICES.txt)、[公开快照](data/public-snapshot.json) | 20 个市场，每个市场 35 个月，4 类商品。月度截至 2026 年 11 月，WTO 截至 12 月 27 日 |
| 量化与验证 | [风险计算内核](src/core/engine.js)、[公开测试](tests/public-review.test.cjs)、[后端测试](tests/backend-review.test.cjs) | 核对暴露区间、缺证上界、通报归并、损坏版本回退 |
| 地图、交互与报告 | [看板](src/ui/board.js)、[报告](src/report/document.js)、[离线网页](index.html) | 在浏览器中打开首页。载入海尔模拟业务，调整市场并重新生成报告 |
| 过程与协作 | [Prompt 节选及迭代](PROMPT_LOG.md)、[AI 使用说明](AI_USAGE.md) | 对照任务、工具产出、修改理由和验证边界 |

## 建议复核顺序

在 Node.js 24 环境进入仓库根目录，无需密钥或安装依赖。先运行 `npm run verify` 校验随包网页，再运行 `npm run build` 和 `npm test`，最后再次运行 `npm run verify`。预期通过 12 项测试，重建网页与随包网页具有同一摘要。验收脚本只读本地文件，不触发采集或上传。

在模拟企业中将埃及的两行业务分别改为日本，其他输入保持不变。海尔基准为 43.80–50.05，日本对照为 47.96。区间反映规则下的证据不确定性，不表示损失概率。行业通报的分发日期不能直接当作生效日。

## 材料边界

浏览器展示和公开测试使用脱敏派生数据。原始运行日志、访问凭据、授权历史库、个人资料及带成员信息的课程报告不属于公开包。运行回执摘录可以和快照相互核对，不能单独证明调度服务当前在线。课程报告、完整决策记录、六份导出样例及课堂演示材料如需查阅，由团队通过课程渠道单独提供。

[课程提交规定](https://elysium4eva.github.io/final-project/index.html) · [项目四要求](https://elysium4eva.github.io/final-project/p4.html)
