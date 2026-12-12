# MD Atlas

**简体中文** · [English](README_EN.md) · [日本語](README_JA.md)

**Ingress Mission Day 活动历史与任务数据档案**

## 项目简介

MD Atlas 记录世界各地的 Ingress Mission Day 活动，整理活动日期、举办地点和任务数据，让散落在不同年份、不同城市的活动记录更容易查找和回顾。档案页另收录经过审核的 GORUCK、Intel Ops、品牌与动画联动、特别活动任务组，并以独立类别标识。

无论是寻找曾经参加过的活动、探索其他城市的任务，还是了解 Mission Day 历年的分布与变化，都可以从这里开始。

**浏览档案：[md-atlas.reiinoki.dpdns.org](https://md-atlas.reiinoki.dpdns.org/)**

## 可以查看什么

- **活动历史**：活动名称、日期、举办城市、国家或地区。
- **任务档案**：任务名称、发布者及阵营、评分、完成次数、路线距离和用时信息。
- **活动状态**：档案中记录的在线、部分离线、离线或已公布状态。
- **活动标签**：经过来源确认的“拼图 MD”等独立标签，显示于档案行与详情；可在筛选器的“活动标签”中选择“拼图 MD”，与主类型、年份、国家或地区等条件组合，也可搜索“拼图”或“Mosaic MD”。标签不替代 Standard／Anomaly／Lite 主类型，未标注不代表不是拼图。
- **XM Anomaly 日历**：按正式系列、日期、举办地点与站点角色浏览历史 Anomaly。
- **来源入口**：通过活动和任务链接查看相应来源页面。

部分活动或任务的信息尚不完整，页面会保留缺失状态，不以推测补全历史记录。

## 浏览方式

- **地图**：从地理位置探索各地的 Mission Day 活动。默认使用 OpenFreeMap，也可切换 Google Maps、高德地图和腾讯地图。
- **档案**：搜索城市、国家或地区及任务标题，按年份、地区、活动类别和状态筛选，查看 Mission Day 与补充活动的任务详情。
- **日历**：按年月浏览 Mission Day 与 XM Anomaly，并可单独筛选两类活动。默认打开浏览者当地的今天，青色框固定标识今天，琥珀黄框标识当前筛选范围内今天之后最近的 MD 日期（不把独立 XM Anomaly 当成下一场 MD）；点击日期仅改变选中背景与右侧日程。空白日期也可选择，本地跨日或重新激活页面时刷新日期标记。
- **数据**：查看年份、地域和发布者分布，以及完成次数排行、活动与单任务的最高和最低评分 Top 10。

界面支持中文、英文和日文，并适配桌面与移动设备。

活动标签筛选可通过地址分享，例如 `/archive?tag=mosaic-md`；`/archive?type=md-xma&tag=mosaic-md` 表示同时满足 Anomaly MD 与拼图标签。标签筛选在四视图间保留，日历中的独立 XM Anomaly 不会混入“拼图 MD”结果。筛选针对已审核写入的标签，不代表对未标注活动作否定判断。

## 数据来源与说明

Mission Day 与档案中的补充任务数据主要来自 [Bannergress](https://bannergress.com/) 和 [Ingress Intel Map](https://intel.ingress.com/)；XM Anomaly 日程优先根据 Ingress 官方资料整理，并以历史成绩和活动资料交叉核对。日历中的 Anomaly 标志为 [Ingress Plus](https://ingress.plus/badges) 收录的历史徽章或赛季图稿之本地优化版本。

- **MDTrace 补充统计**：`MD 2026: Zhuhai` 和 `MD 2026: Shanghai` 的任务完成数、好评率和 Intel 平均用时，改编自 [MDTrace (szres)](https://github.com/szres/MDtrace-Data) 的公开快照，按 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 使用。按任务 GUID 选取最新有效读数，保留原排序，换算评分单位；这部分来源数据不改授予 MIT。固定版本、采集时间、变换与统计语义见[任务统计来源说明](https://md-atlas.reiinoki.dpdns.org/data-source-credits.html)。
- **档案不是实时数据**：页面展示采集时的数据快照，任务状态、评分与完成次数可能已经发生变化。
- **历史记录可能存在缺失**：未收录的活动不代表未曾举办，缺少某项任务数据也不代表该任务不存在。
- **距离与用时仅供参考**：它们不等于实际步行路线长度或每位玩家的完成时间。
- **评分榜单**：按当前筛选范围计算。活动评分取其纳入统计的任务评分的算术平均值；单任务按自身评分排序。目前榜单仅纳入大于 0 的评分，空值和 0 值不参与排名。同分时优先排列完成次数更多的条目。
- **榜单并非推荐结论**：未设置最低完成次数门槛；完成次数也不等于评价人数。评分应结合数据规模与任务实际情况理解。

原始活动和任务名称尽量保留来源文本，中文地名用于辅助浏览和搜索。

## 补充与纠错

如果发现遗漏活动、错误日期、地点或任务信息，欢迎通过 [GitHub Issues](https://github.com/ReiiNoki/md-atlas/issues) 提交补充与纠错。

请尽量提供：

- 活动或任务名称，以及本站对应条目。
- 需要补充或修正的内容。
- 可核对的来源链接，例如活动公告、Bannergress 页面或 Intel 任务链接。

## 相关项目与资源

- **[Ingress](https://ingress.com/)**：游戏官方网站与活动公告。
- **[Bannergress](https://bannergress.com/)**：Mission 拼图与路线浏览，也是本站的数据来源之一。
- **[Ingress Intel Map](https://intel.ingress.com/)**：官方地图与任务信息入口。
- **[IITC-CE](https://iitc.app/)**：社区维护的 Intel Map 增强工具，辅助本站任务数据采集。
- **[Fev Games](https://fevgames.net/)**：Ingress 社区资料、活动介绍和历史文章。
- **[OpenFreeMap](https://openfreemap.org/)** / **[OpenStreetMap](https://www.openstreetmap.org/)**：本站使用的地图服务与地图数据。

## 声明与许可

MD Atlas 是爱好者维护的非官方网站，与 Niantic Inc. 无官方关联。Ingress 是 Niantic Inc. 的注册商标。

## 前端开发

[地图底图说明](docs/basemaps.md)记录瓦片来源、使用限制和坐标验证方式。

架构、状态生命周期、静态数据流及本地验收命令见 [前端架构说明](docs/FRONTEND_ARCHITECTURE.md)。前端构建不调用数据维护工具；重构与本地测试不会部署网站。
