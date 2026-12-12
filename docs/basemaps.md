# 地图底图

地图右侧的图层按钮可在 **OpenFreeMap、Google Maps、高德地图和腾讯地图**之间切换，无需 API Key。OpenFreeMap 是默认底图，站点会在本地记住选择。MD Atlas 和 `bannergress-map-selector` 使用相同的第三方街道瓦片地址；不加载第三方地图脚本，也不代理瓦片。切换只替换 MapLibre 的底图图层，保留活动和任务、当前视野以及路线开关。

- **覆盖范围**：高德、腾讯在视图中心位于大致的中国大陆覆盖区时启用；移出范围时显示 OpenFreeMap，移回时自动恢复选择。Google Maps 为全球街道图。
- **坐标**：活动、Portal 和路线原始数据仍是 WGS84；三种街道底图均在中国大陆覆盖区内做 GCJ‑02 显示转换。覆盖判断使用 [Natural Earth 1:110m 公共领域数据](https://www.naturalearthdata.com/downloads/110m-cultural-vectors/110m-admin-0-countries/)的 CHN 要素，不代表精确的服务覆盖或行政边界。沿海、边境及离岛可能有偏差，不用于导航。
- **可用性**：这些直连地址不是稳定、有 SLA 的公开 SDK 接口。浏览器必须能访问相应域名，并且服务商须允许跨域。加载失败可切回 OpenFreeMap；若没有任何瓦片成功加载，站点会自动切回。部署或分发前，请确认服务条款和使用授权。

验证时可打开 `/map/md-shanghai-09d6`，切换三种底图，检查署名、图标、路径和当前任务选择；在境外城市验证高德、腾讯的覆盖回退。
