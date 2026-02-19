# 集成 HBuilder 小程序（DCloud 云开发）检查清单

## 场景：扫码登录成功后，集成微信公众号登录功能到 DCloud 云开发小程序

---

## 一、网络与跨域问题

- [ ] **小程序域名白名单限制**  
  当前 Deno 服务代理微信接口，小程序需要把你的服务地址加入合法域名。  
  检查项：DCloud 云开发控制台 → 安全域名配置中是否已添加你的 Deno 服务部署地址

- [ ] **HTTPS 强制要求**  
  小程序只支持 HTTPS 请求。Deno Deploy 默认 HTTPS，但本地测试时需启用 SSL 或用代理。  
  检查项：当前 `server.ts` 运行在 HTTP（localhost:8001），小程序正式环境必须部署到 HTTPS

- [ ] **请求分包大小限制**  
  小程序单个请求包体大小有限制（通常 ≤6MB）。二维码图片响应需确保不超限。  
  检查项：测试 `/api/login/getqrcode` 返回的二维码图片大小是否始终 < 6MB

- [ ] **DNS 解析缓存差异**  
  小程序环境的 DNS 解析与浏览器不同。微信接口 mp.weixin.qq.com 可能在小程序端出现解析延迟。  
  检查项：添加 DNS 错误重试机制，recommend 3 次重试，间隔 500ms

---

## 二、Cookie 与会话管理

- [ ] **Cookie 自动传递中断**  
  当前 `server.ts` 用内存 `cookieStore` 保存 SET-COOKIE。小程序端没有浏览器自动管理 cookie 的机制，需手动转发。  
  检查项：确认小程序 `wx.request` 是否已设置 `enableCookie: true`（若支持）；否则需在客户端逻辑中手动维护 `mp_proxy_sid`

- [ ] **HttpOnly Cookie 无法访问**  
  当前 `/api/login/session/:id` 返回的 `mp_proxy_sid` 设置了 `HttpOnly` flag。小程序端无法通过 JS 读取此 cookie。  
  检查项：改为非 HttpOnly 的 cookie 或改用请求头/body 传递会话 ID（安全考虑需权衡）

- [ ] **多设备/多会话冲突**  
  内存 `cookieStore` 是全局的，多用户同时登录时会互相覆盖会话。  
  检查项：替换为基于 sessionId 隔离的存储（Redis、数据库或本地文件），或使用 UUID 代替时间戳作 sessionId

- [ ] **会话过期策略缺失**  
  内存存储无过期机制，长期运行会泄漏内存。  
  检查项：添加 TTL（Time-To-Live），如 30 分钟无活动则清除该会话的 cookie

---

## 三、小程序 API 与 Nuxt 代码兼容性

- [ ] **不支持浏览器全局对象**  
  当前 `pages/login.vue` 使用了 `window.localStorage`、`window.setTimeout`、`window.location` 等浏览器 API。  
  检查项：在小程序中替换为 `uni.setStorage()`、`uni.setTimeout()`、重定向用 `uni.navigateTo()` 等

- [ ] **不支持 URL 对象**  
  代码段 `new URL(...).searchParams` 在某些小程序环境可能不可用。  
  检查项：改用字符串分割或正则解析 URL 参数

- [ ] **不支持 Fetch API**  
  小程序用 `wx.request` 或 `uni.request`，不是原生 Fetch。  
  检查项：确认小程序框架已正确配置 Fetch polyfill 或改用框架原生请求 API

- [ ] **console 输出限制**  
  小程序 console 日志有字符限制且不支持复杂对象序列化。  
  检查项：避免直接 `console.log(largeObject)`；改用 `console.log(JSON.stringify(obj, null, 2))`

---

## 四、微信接口与重定向

- [ ] **redirect_url 形式不兼容**  
  登录成功后 `/api/login/bizlogin` 返回的 `redirect_url` 形如 `/cgi-bin/home?t=home/index&lang=zh_CN&token=XXX`。  
  检查项：确认是否需要改为完整 URL；小程序内部导航不支持跳转到微信官网，需改做本地 token 保存后跳页面

- [ ] **二维码失效与重新生成**  
  当前实现在 `refreshQrcode()` 时限制 <= 5 次。小程序网络波动可能触发更多刷新。  
  检查项：根据小程序网络稳定性调整刷新次数限制（建议 >= 10 次）

- [ ] **微信 API 速率限制**  
  连续扫码、检查状态请求频率过高会被微信限流（429 Too Many Requests）。  
  检查项：在 `startCheckQrcode()` 的 1500ms 间隔基础上，添加指数退避重试；建议 >= 2000ms

- [ ] **Set-Cookie 安全属性冲突**  
  微信返回的 Set-Cookie 通常带 `Secure; HttpOnly; SameSite=Lax` 等。小程序端可能无法设置或会被浏览器强制移除。  
  检查项：在代理服务器层面剥离不兼容的属性（Secure 需移除用于本地测试；HttpOnly 需移除供小程序 JS 访问）

---

## 五、DCloud 云开发特定问题

- [ ] **云开发的 HTTP 请求是否已配置**  
  DCloud 云开发中，云函数和客户端的请求配置不同。  
  检查项：确认是在云函数调用（后端-后端）还是客户端调用（小程序端接口）；若无云函数中转，则微信接口访问可能受限

- [ ] **与第三方 API 的网络隔离**  
  某些 DCloud 云可能有内网隔离，对外部 API（mp.weixin.qq.com）的访问不畅。  
  检查项：在 DCloud 云开发控制台测试一个简单的 HTTP 请求到微信；若失败，需改用云函数中转

- [ ] **上传大文件限制**  
  若后续需要上传登录后的媒体文件，DCloud 云有文件大小限制。  
  检查项：获取当前账号的文件大小限制；超限需分片上传或升级服务

- [ ] **访问频率与并发限制**  
  DCloud 云开发对并发请求有限制（免费版通常 100 并发）。  
  检查项：多用户并发登录时是否会触发限流；建议添加队列或限流中间件

---

## 六、数据存储与会话持久化

- [ ] **本地缓存与版本兼容**  
  当前项目用 `localStorage.setItem('token', token)` 保存 token。小程序平台与 Web 版本的 token 可能不兼容。  
  检查项：确认 token 格式是否只能被微信公众号使用；若小程序需要用同一 token，需验证微信 API 是否支持

- [ ] **会话在服务重启后丢失**  
  内存 `cookieStore` 在 Deno 服务重启时会清空。正式环境需持久化存储。  
  检查项：替换为 Redis/DB；考虑 Deno Deploy 的无状态设计，应改用外部存储

- [ ] **多地域部署的会话同步**  
  若 Deno Deploy 部署在多个地域，内存存储无法同步。  
  检查项：改用全局分布式存储（Redis、Firestore 等）确保会话一致性

---

## 七、错误处理与日志

- [ ] **错误日志无法访问**  
  当前 `server.ts` 的 `catch` 仅返回 500，无详细日志。小程序端无法诊断。  
  检查项：添加结构化日志（JSON 格式）且在响应中附加 `error_id` 便于追溯；考虑接入日志收集平台

- [ ] **网络超时处理不完善**  
  `fetch()` 默认无超时。小程序在弱网环境下可能长期挂起。  
  检查项：为所有 fetch 添加 3~10 秒超时；小程序端也需设置 timeout

- [ ] **用户友好的错误提示缺失**  
  当前代码返回原始错误信息。小程序需要国际化、易读的提示。  
  检查项：添加错误码映射表，返回中文提示；考虑使用 i18n 库

---

## 八、性能与优化

- [ ] **二维码刷新加载慢**  
  每次刷新需重新从微信获取，1.5 秒轮询间隔可能不够及时。  
  检查项：考虑改用 WebSocket 推送或长轮询以减少延迟；或缓存二维码 30 秒内复用

- [ ] **开发/测试环境网络延迟**  
  当前本地 localhost:8001，若测试小程序需跨域，延迟会加倍。  
  检查项：部署测试版本到真实服务器（Deno Deploy、云服务），用实际网络测试

- [ ] **内存泄漏风险**  
  `cookieStore` 持续增长，无过期清理。  
  检查项：实现定时清理（如每小时清理过期会话）；或改用 LRU Cache

---

## 九、安全性考虑

- [ ] **Token 在网络上的暴露**  
  当前 localStorage 保存 token，若小程序被破解可泄漏。  
  检查项：考虑改用 HttpOnly Cookie（服务端设置）；或实现双因认证

- [ ] **CSRF 攻击防护**  
  代理服务无 CSRF token 验证。  
  检查项：添加 `X-CSRF-Token` 头检查；使用 SameSite Cookie

- [ ] **会话劫持风险**  
  内存 `cookieStore` 的会话 ID 简单递增（时间戳），容易被猜测。  
  检查项：改用加密的 UUID；添加会话加密与签名

- [ ] **敏感信息日志外泄**  
  token、cookie 可能在错误日志中暴露。  
  检查项：实现日志脱敏（mask token、cookie 的中间部分）

---

## 十、测试环境准备

- [ ] **小程序开发者工具配置**  
  需在 HBuilder 中创建小程序项目并配置请求域名。  
  检查项：`manifest.json` 或 `app.json` 中是否已配置合法域名白名单

- [ ] **真机测试的网络要求**  
  本地 localhost 无法在真机上访问。  
  检查项：部署到有公网 IP 或通过内网穿透（如 ngrok）暴露本地服务

- [ ] **模拟器与真机行为差异**  
  HBuilder 模拟器与真机的 HTTP、时间戳、User-Agent 不同。  
  检查项：必须在真机环境测试登录流程（模拟器可能假通过）

---

## 十一、针对当前代码的具体改动清单

### 后端（server.ts）
- [ ] 为 `cookieStore` 添加过期清理机制（TTL）
- [ ] 将会话存储从内存改为 Redis / 数据库
- [ ] 为 fetch 添加 3~10 秒超时配置
- [ ] 修改 Set-Cookie 响应：移除 HttpOnly（小程序需要访问），或改用响应 body 返回会话 ID
- [ ] 添加结构化日志和错误码映射
- [ ] 增加速率限制和去重逻辑
- [ ] 处理微信 API 的 redirect_url，改为返回完整 URL 或本地路由

### 前端（pages/login.vue）
- [ ] 替换所有 `window.*` 为 `uni.*` API（`uni.setStorage`, `uni.navigateTo` 等）
- [ ] 替换 `new URL()` 为字符串分割或正则解析
- [ ] 增加网络错误重试和友好提示
- [ ] 改进 token 保存后的跳转逻辑（改用 `uni.navigateTo` 而非改写 URL）
- [ ] 增加日志脱敏，避免暴露 token/cookie

### DCloud 云开发
- [ ] 若需要中转，创建云函数代理所有 API 请求
- [ ] 配置云开发的合法域名和安全策略
- [ ] 测试云开发与微信 API 的连通性

---

## 十二、快速排查流程

当小程序端出现登录失败时，按顺序检查：

1. **网络连接** → 确认小程序可以请求到你的 Deno 服务（可用 `console.log` + 云开发日志）
2. **域名白名单** → 检查合法域名配置是否包含你的服务地址
3. **HTTPS** → 确认服务地址是 HTTPS（测试环境可临时用 HTTP）
4. **Cookie 传递** → 检查 `mp_proxy_sid` 是否在后续请求中被转发
5. **微信接口** → 手工测试 curl 是否能从微信获取响应
6. **错误日志** → 查看 Deno 服务的控制台输出和 DCloud 云开发的日志
7. **会话存储** → 确认会话 ID 是否被正确保存（若用 Redis，检查是否有过期清理）

---

## 总结

**最关键的三个问题：**
1. **小程序 API 与浏览器 API 不兼容** → 需完全改写前端（window → uni）
2. **Cookie 与会话管理差异** → 需服务端适配小程序的无状态特性（改用 UUID session，外部存储）
3. **网络与域名配置** → 需部署到真实 HTTPS 服务并配置DCloud白名单

建议优先完成以上三项，再进行其他优化。
