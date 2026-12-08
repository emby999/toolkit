# rules 规则集合库

- `custom.txt`：我自己的规则，一行一条，有需要就加。保存后自动合并进下面的规则集（AI 的进 AI 集、直连的进国内集、代理的进国外集），同步不会覆盖。格式、说明和自建规则集例子都在文件头。
- `loon/`、`quantumultx/`、`shadowrocket/`、`surge/`、`clash/`：各平台规则集（国内、国外常用），每周一自动从上游同步更新并清洗推广；6 份配置引用的是这里的地址，配置文件本身保持原版不注入。
- 自己加规则集：按 `custom-ai` / `custom-direct` / `custom-proxy` / `custom-reject` 命名放对应平台文件夹（Clash 用 .yaml，其余 .list），`custom.txt` 里对应策略的规则会自动合并进去。
