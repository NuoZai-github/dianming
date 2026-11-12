# 生活操练点名：上线步骤

全部在网页上操作，不用装任何软件。大约 15 分钟。

文件夹里有：
- `index.html`：网站本身
- `config.js`：填 Supabase 网址和 key 的地方
- `supabase.sql`：建资料库和名单，执行一次就好

---

## 第 1 步：建资料库（Supabase）

1. 到 https://supabase.com 注册（可以直接用 GitHub 账号登入）。
2. 点 **New project**：
   - Name：随便取，例如 `dianming`
   - Database Password：设一个密码，记下来
   - Region：选 **Southeast Asia (Singapore)**，速度最快
3. 等项目建好（约 1–2 分钟）。
4. 左边选 **SQL Editor** → **New query**，把 `supabase.sql` 的内容整段贴上，按 **Run**。看到 Success 就好了。
5. 左边选 **Project Settings** → **API**（新版叫 **API Keys**），复制两样东西：
   - **Project URL**（像 `https://abcd1234.supabase.co`）
   - **anon public** key（新版是 **publishable** key，`sb_publishable_` 开头）
6. 用记事本打开 `config.js`，把这两样贴进去，存档。

> anon / publishable key 本来就是给网页用的，放在网站上没有问题。**不要**用 `service_role` 或 `secret` key。

## 第 2 步：放上 GitHub

1. 到 https://github.com 注册或登入。
2. 右上角 **+** → **New repository**，名字例如 `dianming`，选 **Public** 或 **Private** 都可以，按 **Create repository**。
3. 在新页面点 **uploading an existing file**，把 `index.html`、`config.js` 拖进去（另外两个文件也可以一起放），按 **Commit changes**。

## 第 3 步：发布网站（Vercel）

1. 到 https://vercel.com 用 **GitHub** 账号登入。
2. 点 **Add New… → Project**，选刚才的 `dianming`，按 **Import**。
3. 什么设置都不用改（Framework Preset 选 **Other**），按 **Deploy**。
4. 完成后会得到网址，例如 `https://dianming.vercel.app`。这就是你们的点名网站。

### 想换网址名字
Vercel 项目 → **Settings → Domains**，可以把 `xxx.vercel.app` 改成还没被人用的名字，例如 `caolian-dianming.vercel.app`。这个是免费的。

以后如果买了自己的域名（例如 `dianming.com`），也是在 **Settings → Domains** 加上，照画面提示去域名商那里设定就好。

---

## 以后要改东西

- **改名单**：直接在网站上点「编辑名单」。
- **改网站**：在 GitHub 上编辑文件或重新上传，Vercel 会自动更新，约 1 分钟。

## 注意

网站是完全开放的：知道网址的人都能勾选和改名单。请只在你们的群组里分享网址。
