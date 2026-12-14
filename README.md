# split-your-bills

没有自建服务器的分账网页 app(PWA)。数据存在手机本地,并同步到一张 Google 表格。

## 一、先放到网上(约 5 分钟)
1. 在 GitHub 新建仓库,把本文件夹里的全部文件传到仓库根目录。
2. 仓库 Settings → Pages → Deploy from a branch → `main` / `(root)`。
3. 得到网址,例如 `https://你的用户名.github.io/fenzhang/`。发给朋友即可。

此时已经可以本机记账。要同步和共享,继续第二步。

## 二、配置 Google(一次性,只有你需要做)
在 https://console.cloud.google.com 中(菜单名称可能随 Google 改版略有不同):
1. 新建项目,记下**项目编号**(纯数字)→ `APP_ID`。
2. API 和服务 → 库:启用 **Google Sheets API**、**Google Drive API**、**Google Picker API**。
3. OAuth 权限请求页面(Google Auth Platform):用户类型选"外部",添加范围 `.../auth/drive.file`。
   测试状态下只有你列出的"测试用户"能登录;要让朋友都能用,把应用发布为"正式版"。
4. 凭据 → 创建 OAuth 客户端 ID → Web 应用。"已获授权的 JavaScript 来源"填
   `https://你的用户名.github.io`(只填到域名,不带路径)→ `CLIENT_ID`。
5. 凭据 → 创建 API 密钥 → `API_KEY`。限制为"网站",填你的网址,并只允许 Picker API。
6. 把三个值填进 `config.js` 后重新上传。这三个值本来就会出现在网页里,不是密码;
   **不要**把"客户端密钥(client secret)"放进任何文件。

## 三、使用
- **建账本的人**:创建旅程 → 添加成员 → 记账 → 点"同步" → "邀请朋友"(填对方 Gmail)→ 发链接。
- **朋友**:用 Safari / Chrome 打开链接 → 登录 → 第一次需在弹出的文件框里选中账本。
- **没有 Google 账号的朋友**:直接按名字添加为成员,由别人代记。
- **添加到主屏幕**:iPhone 在 Safari 点分享 → 添加到主屏幕;Android 在 Chrome 菜单中添加。
  iPhone 主屏幕版和 Safari 的数据是分开的:在主屏幕版里用"粘贴邀请链接"加入。

## 表格里有什么
- `账目`、`结算`:给人看的,每次同步自动重写,**手工修改会被覆盖**。
- `_data`:原始记录,只追加。请不要手工改。

## 已知限制
- 首次建表需手动点"同步"。之后在登录有效期内(约 1 小时)自动同步:打开账本、记账后、回到前台,以及停留时每 30 秒。
- 登录过期或重新打开 app 后,需点一次"登录 Google,开启自动同步"。关掉 app 后不会在后台同步。
- 两人同时改同一笔账,以时间较晚的为准。
- 拿到编辑权限的朋友可以改表格里的任何内容,只邀请信任的人。
