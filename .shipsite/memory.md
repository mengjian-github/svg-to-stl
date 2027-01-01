# Site memory

<!-- site-memory/1 -->

What this site's agents (the engineer, its repairs, the designer and the maker) decided and learned, so a mistake fixed once stays fixed.
Every build, repair and design run reads it first. It is your file: edit, add or delete any line, and add sections of your own.
One line per entry: `- date · what — why: reason (from where)`.
An owner decision that relays your words reads `- date · intent — owner's words: "…" — examples, not rules: … — why: …`: your words kept verbatim, the intent in one sentence, and what you named only as an example.

## Owner decisions
- 2026-12-29 · 页面初次加载不得自动滚动到结果区，保留上传入口；只有访客主动转换成功后才定位到结果。 — owner's words: "保留自动计算的齿轮示例、预览和下载，初次加载不得滚到结果区。仅访客主动转换成功后定位结果。 打开首页时保留上传入口，点击转换成功后再定位到结果。" — why: 操作员要求首屏保持工具可用、访客不被强行带到尚未生成的结果，避免初次加载跳过工具。 (from owner)
- 2026-12-29 · 修复本站手机页头、转换入口与图形预览：手机保留菜单，转换入口直达上传区，参数和结果按实际栏宽排列，Esc 收起菜单并归还焦点，保持样例、输入、清空旧结果与匿名本地导出不变。 — owner's words: "修复手机页头、转换入口和图形预览，保留分组缩放后的实际尺寸。" — examples, not rules: 保留原品牌、语言、页面路径、内链、SEO、无障碍、登录、定价、支付、权益、数据、统计、API、安全头及既有功能; 仅应用随附已验七个文件; 手机保留菜单，转换入口直达上传区 — why: 操作者只要求按指定七个已验文件做本轮小范围修复，不动部署、后台与其余功能。 (from owner)

## Never do
_(none yet)_

## Product decisions
_(none yet)_

## Open issues
_(none yet)_

## Lessons
- 2026-12-31 · SVG to STL 的转换工具用 tool_specs（id svg-extrude）声明，不要再写同 id 的 file-transform capability_binding；工作台节点 capability 与 route_states.tool_id 都指向 svg-extrude。组件规格写在 design_system.components（带 rest/hover/focus_visible/active/disabl — why: 2026-12-29 check_design 两次报 capability_bindings 缺 file-transform 与 components 未指定：tool_specs 的 acceptance 里出现 wait-for/assert-text 这类未文档化的动作步骤会整份作废，顶层 components 不满足组件检查。 (from run_840d95ad-a95-design)
