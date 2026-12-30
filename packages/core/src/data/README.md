# packages/core/src/data — 内置离线数据（vendored）

本目录只放**纯数据**（无运行时依赖），由 `packages/core` 的纯函数读取。
来源与许可见下，任何更新都必须保留出处：

## `cn-holidays.json`

- 来源：npm 包 `chinese-days@2.0.0` 的 `dist/chinese-days.json`（<https://github.com/vsme/chinese-days>）
- 许可：MIT（Copyright © 2024 Yawei sun）
- 内容：中国大陆法定节假日 / 调休补班日（`holidays` / `workdays` / `inLieuDays`），
  逐日 key 为 `YYYY-MM-DD`，值为 `EnglishName,中文名,天数`。
- 覆盖年份：**2004–2027**（2026-11-18 发布）。次年放假安排国务院一般每年 11 月公布，
  上游有 GitHub Action 每日抓官方公告自动提 PR。
- 消费方：`packages/core/src/holiday-calendar.ts`（`dayKind` / `holidaySegments` /
  `isHolidayDataCovered`）。
- 更新方式：重新从 npm 包取同路径 JSON 覆盖本文件，并保留本说明；
  `packages/core/src/holiday-calendar.test.ts` 里的年度不变量断言会兜底校验。
  **未覆盖年份必须显式提示（不静默不响）**——见 `isHolidayDataCovered`。

## 农历年表（在 `lunar-calendar.ts` 内联，不单独成 JSON）

- 来源：`solarlunar@3.1.0`（<https://www.npmjs.com/package/solarlunar>，ISC）
  的 `lunarInfo` 表（1900–2100 闰月大小信息），该表是公开通行的农历压缩表；
  转换算法由本项目自行实现（`lunar-calendar.ts`）。
- 覆盖年份：**1900–2100**。
