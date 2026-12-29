# deployvera-collector

海外资讯采集器（给梗脉海外源），零依赖 Node 服务，DeployVera 免费档。

- `GET /` 健康检查
- `GET /collect?token=<COLLECTOR_TOKEN>` 返回 JSON：各源状态/条数/标题链接，失败源标注不编数据，结果缓存 10 分钟
- 源：Know Your Meme popular、Google Trends US RSS、Reddit r/memes RSS（常被机房 IP 挡，失败会标注）、Hacker News frontpage
- 环境变量：`COLLECTOR_TOKEN`（必填，值存飞牛 `~/.secrets/deployvera-collector-token.txt`，不进仓库）、`PORT`（平台注入）
- 本地跑：`COLLECTOR_TOKEN=xxx node server.js`
- 部署：DeployVera 面板选 Git 仓库（公开 HTTPS 仓或连 GitHub 私有仓），Railpack 自动构建，端口 3000，Advanced settings 填环境变量。免费档每 24 小时 10 次部署，攒批再推。
