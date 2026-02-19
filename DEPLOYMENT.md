# 部署到 Deno 的步骤

1. 在本地生成静态项目（Node 执行）：

```bash
npm install
npm run generate
```

2. 本地用 Deno 测试静态文件服务：

```bash
deno run --allow-net --allow-read server.ts
```

3. 将生成的静态文件提交到仓库（可选，若在 CI 构建则不必提交）：

```bash
git add .output/public
git commit -m "add build output"
git push
```

4. 在 Deno Deploy 上新建项目并连接 GitHub 仓库，设置入口为 `server.ts`，在仓库 Secrets 中添加 `DENO_DEPLOY_TOKEN`。

5. 已提供 GitHub Actions 工作流 `.github/workflows/deploy.yml`，会在 `push` 到 `main` 时构建并调用 `deno deploy`。
