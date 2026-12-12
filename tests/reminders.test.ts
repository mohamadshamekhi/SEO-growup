import { test } from "node:test";
import assert from "node:assert/strict";
import { buildMessages, isInstagram, jalaliStr } from "../lib/reminder-messages";

const today = "1405/09/22";

test("nothing pending -> no message", () => {
  assert.deepEqual(buildMessages({ unpublished: [], review: [], tasks: [] }, today), []);
});

test("one message per category, each within the group's line limit", () => {
  const many = Array.from({ length: 9 }, (_, i) => ({ title: `مقاله ${i}`, slug: `a-${i}`, days: i }));
  const msgs = buildMessages({
    unpublished: many,
    review: [{ title: "بازبینی", slug: "r", days: 0.2 }],
    tasks: [{ title: "اصلاح عنوان صفحه", assignee: "فلاح", due: "1405/09/20", overdue: true }],
  }, today);
  assert.equal(msgs.length, 3);
  for (const m of msgs) assert.ok(m.split("\n").length <= 7, m); // + mention line from tgSend = 8
  assert.match(msgs[0], /و 5 مورد دیگر/);
  assert.match(msgs[0], /slug: a-0\) - امروز/);
  assert.match(msgs[2], /مسئول: فلاح - مهلت: 1405\/09\/20 \(گذشته\)/);
});

test("messages never contain a question or forbidden content for the team group", () => {
  const msgs = buildMessages({
    unpublished: [{ title: "t", slug: "s", days: 2 }],
    review: [{ title: "t", slug: "s", days: 2 }],
    tasks: [{ title: "t", assignee: "", due: "", overdue: false }],
  }, today);
  const FORBIDDEN = /(data\/|\.md\b|\.py\b|python3|\/Users\/|\.env|تأیید می‌کنید|تایید می‌کنید|موافقید|کدام را|\?|؟)/;
  for (const m of msgs) assert.doesNotMatch(m, FORBIDDEN);
});

test("instagram work is excluded", () => {
  for (const t of ["پست اینستاگرام هفته", "ریلز گوشی دانش‌آموزی", "Instagram carousel", "استوری تخفیف", "کپشن پست"]) assert.ok(isInstagram(t), t);
  for (const t of ["انتشار مقاله گوشی دانش‌آموزی", "اصلاح متای صفحه محصول", "عکس کاور مقاله"]) assert.ok(!isInstagram(t), t);
});

test("jalali date is zero-padded like task due dates", () => {
  assert.equal(jalaliStr([1405, 9, 2]), "1405/09/02");
});
