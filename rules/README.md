# rules 规则集合库

## custom.txt 我的规则

一行一条，在这个文件里加。保存后自动同步：合并进规则集，不会被上游更新覆盖，配置文件不注入。

格式：`类型,域名,策略组`

- 类型：DOMAIN 精确域名 / DOMAIN-SUFFIX 域名后缀 / DOMAIN-KEYWORD 关键词 / IP-CIDR IP段 / IP-CIDR6 IPv6段
- 策略组：DIRECT 直连（并进国内集）/ 人工智能 AI组（并进AI集）/ REJECT 拦截
- 策略组也可以直接写规则集名字（如 YouTube、Telegram、Netflix）：自动合并进各平台同名规则集，跟随那个集挂的策略组；大小写不敏感，找不到同名集会跳过并警告
- PROXY 是兜底：没命中国内集的域名默认走代理，一般不用写；写了只合并进 Shadowrocket/Surge/Clash 的国外集，Loon/QuantumultX/Egern 没有国外集、靠兜底策略
- 写法随便：DOMAIN-SUFFIX 和 host-suffix 都认，大小写、全角逗号都行；策略组写直连、代理、AI、AIGC 也认
- 合并时按各工具语法自动转换（QuantumultX 的 HOST-SUFFIX 带集名、Clash 国内集的 +.域名、Surge/Loon 的 DOMAIN-SUFFIX）
- 认不出的行会跳过，不会让同步失败；已经在规则集里的域名自动去重，不重复加

例：

```
DOMAIN-SUFFIX,newsite.ai,人工智能
host-suffix, example.cn, 直连
DOMAIN-SUFFIX,example.com,YouTube
```

## 规则集文件夹

`loon/`、`quantumultx/`、`shadowrocket/`、`surge/`、`clash/`：各平台规则集（国内、国外常用），每周一自动从上游同步更新并清洗推广；6 份配置引用的是这里的地址，配置文件本身保持原版不注入。

不要直接改同步来的规则集文件，每周会被上游覆盖；改动都写在 `custom.txt` 里，或自己的 custom 集里。同步不会删你的文件。

另外每周同步两个推荐集并自动接进配置：Loyalsoldier 直连/代理/拦截（Clash）、秋风广告拦截轻量版 Only.Ads（QuantumultX/Loon/Surge/Shadowrocket/Clash，REJECT）。

## 自己加规则集

命名（同步靠文件名认策略，`custom.txt` 里对应策略的规则自动合并进去）：

- `custom-ai` -> AI，txt 策略组写「人工智能」
- `custom-direct` -> 直连，txt 策略组写「DIRECT」
- `custom-proxy` -> 代理，txt 策略组写「PROXY」
- `custom-reject` -> 拦截，txt 策略组写「REJECT」

位置：`rules/loon/`、`rules/surge/`、`rules/shadowrocket/`、`rules/quantumultx/` 文件夹用 `.list`；`rules/clash/` 文件夹用 `.yaml`。

例子一：`rules/loon/custom-ai.list`（Loon / Surge / Shadowrocket 通用），自己加规则一行一条：

```
# 我的 AI 规则集
DOMAIN-SUFFIX,example-ai.com
DOMAIN,api.example-ai.com
```

txt 合并进来的在文件最下面，带「custom.txt 合并」标记行，不要手动改那段。生效：App 配置里引用一次，之后内容自动更新。

- Loon `[Remote Rule]`：`https://raw.githubusercontent.com/emby999/toolkit/main/rules/loon/custom-ai.list, policy=人工智能, tag=我的AI, enabled=true`
- Surge `[Rule]`：`RULE-SET,https://raw.githubusercontent.com/emby999/toolkit/main/rules/loon/custom-ai.list,📟 智能助理`
- Shadowrocket `[Rule]`：`RULE-SET,https://raw.githubusercontent.com/emby999/toolkit/main/rules/loon/custom-ai.list,人工智能`

例子二：`rules/clash/custom-ai.yaml`（Clash / Mihomo），自己加规则往 payload 下面写：

```yaml
payload:
  - DOMAIN-SUFFIX,example-ai.com
  - DOMAIN,api.example-ai.com
```

生效：Clash 配置 `rule-providers` 里加：

```yaml
    MyAI:
      type: http
      behavior: classical
      url: 'https://raw.githubusercontent.com/emby999/toolkit/main/rules/clash/custom-ai.yaml'
      path: './RuleSet/MyAI.yaml'
      interval: 86400
```

`rules` 里加一行（放靠前位置）：`- RULE-SET,MyAI,AIGC`

## 加新规则集自动接配置

往 `rules/<平台>/` 文件夹加一个新规则集文件，保存后自动同步时：

- 对应平台配置里自动加策略组（组名 = 文件名，图标从奶思图标库按名字匹配，没有就用默认图）
- 自动加规则引用行，指向你这个集，排在规则最前面
- `custom-ai` / `custom-direct` / `custom-proxy` / `custom-reject` 走现有组（人工智能 / 直连 / 代理 / 拦截），只加引用不新建组
- 配置每周同步上游后自动重新注入，不会被覆盖；删掉集文件，下次同步引用和组一起消失
- 平台文件夹对应配置：loon -> Loon、quantumultx -> QuantumultX、shadowrocket -> Shadowrocket、surge -> Surge、clash -> Clash、egern -> Egern
