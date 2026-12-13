import { test } from "node:test";
import assert from "node:assert/strict";
import { message } from "../lib/weekly-message";

test("weekly Telegram message: deltas, movers, warnings, group rules", () => {
  const m = message(
    "استیو",
    { clicks: 150, impressions: 9000, critical: 2, fixed_week: 4, done_fixes: 3, tasks_open: 5, uptime: 97.5, mobile_speed: 80 },
    { clicks: 100, impressions: 9000 },
    { up: [{ key: "گلس آیفون", from: 12, to: 6 }], down: [{ key: "قاب سامسونگ", from: 4, to: 11 }] },
    { outreach: 2, roadmap: { done: 8, total: 26, day: 9 } },
  );
  const lines = m.split("\n");
  assert.ok(lines.length <= 8);
  assert.match(m, /کلیک از گوگل: ۱۵۰ \(\+۵۰٪ نسبت به هفته قبل\)، نمایش: ۹٬۰۰۰ \(بدون تغییر\)/);
  assert.match(m, /بالا رفتند: «گلس آیفون» ۱۲←۶/);
  assert.match(m, /افت کردند \(بررسی شود\): «قاب سامسونگ» ۴←۱۱/);
  assert.match(m, /۲ لینک تازه از سایت‌های دیگر/);
  assert.match(m, /نیاز به رسیدگی: ۲ مشکل بحرانی باز، آپتایم ۹۷٫۵٪/);
  assert.match(m, /برنامه ۳۰ روزه: روز ۹، ۸ از ۲۶ قدم/);
  assert.doesNotMatch(m, /[?؟]|تومان|ریال|data\/|\.md\b|\*\*|#/);

  const first = message("s", { clicks: 0, impressions: 0 }, {}, { up: [], down: [] }, { outreach: 0 });
  assert.doesNotMatch(first, /هفته قبل|بالا رفتند|نیاز به رسیدگی|لینک تازه/);
});
