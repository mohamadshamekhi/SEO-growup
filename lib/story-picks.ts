// Daily Instagram story picks (schedule key "stories", 10:00 Tehran): which of our own products
// the Instagram team should put on today's stories, each with a data-backed reason and a ready
// story idea, sent to the project's Telegram group with the Instagram mention.
// Picks come only from the real catalog + funnel numbers; out-of-stock or image-less products
// are never picked, and a product isn't repeated within ROTATE_DAYS. No price, discount or
// delivery claim is written — those aren't in the data.

export type StoryInput = {
  url: string; name: string; image: string; available: number | null;
  units: number; views: number | null; carts: number | null; impressions: number; clicks: number; stage: string | null; score: number;
  /** profit weight from the sales tab (high 2, normal 1, low 0.5); missing = 1 */
  weight?: number;
};
export type Role = "best" | "nudge" | "search" | "stock";
export type StoryPick = StoryInput & { role: Role };

export const ROTATE_DAYS = 14;
const NUDGE = new Set(["no_cart", "no_sale", "checkout"]);

/** Up to n distinct products, one per role in priority order, then the best remaining by score. */
export function pick(rows: StoryInput[], shown: Record<string, number>, n: number, now: number): StoryPick[] {
  const fresh = rows.filter((r) => r.available !== 0 && r.image && !(shown[r.url] && now - shown[r.url] < ROTATE_DAYS * 86400));
  const out: StoryPick[] = [];
  const take = (role: Role, list: StoryInput[]) => {
    const r = list.find((x) => !out.some((o) => o.url === x.url));
    if (r && out.length < n) out.push({ ...r, role });
  };
  // Higher-margin products win ties and close calls in every role.
  const w = (r: StoryInput) => r.weight ?? 1;
  take("best", fresh.filter((r) => r.units > 0).sort((a, b) => b.units * w(b) - a.units * w(a)));
  take("nudge", fresh.filter((r) => r.stage && NUDGE.has(r.stage) && (r.views ?? 0) > 0).sort((a, b) => (b.views ?? 0) * w(b) - (a.views ?? 0) * w(a)));
  take("search", fresh.filter((r) => r.impressions > 0).sort((a, b) => b.impressions * w(b) - a.impressions * w(a)));
  take("stock", fresh.filter((r) => (r.available ?? 0) > 0).sort((a, b) => (b.available ?? 0) * w(b) - (a.available ?? 0) * w(a)));
  for (const r of [...fresh].sort((a, b) => b.score * w(b) - a.score * w(a))) {
    if (out.length >= n) break;
    take("stock", [r]);
  }
  return out;
}

const COPY: Record<Role, { why: string; idea: string; overlay: (n: string) => string; sticker: (n: string) => string }> = {
  best: {
    why: "از پرفروش‌های اخیر سایت است؛ دیدن محبوبیت، تصمیم خرید را راحت‌تر می‌کند.",
    idea: "عکس یا ویدیوی کوتاه محصول در دست، با برچسب «پرفروش این هفته».",
    overlay: (n) => `پرفروش این هفته استیو: ${n}`,
    sticker: () => "نظرسنجی «داری؟ / می‌خوامش» + استیکر لینک به صفحه محصول",
  },
  nudge: {
    why: "زیاد دیده می‌شود ولی کمتر خریده می‌شود؛ یک استوری که شک خریدار را برطرف کند کمک می‌کند.",
    idea: "۳ فریم: مشکلی که حل می‌کند ← نمای نزدیک محصول ← جواب یک سؤال رایج.",
    overlay: (n) => `${n}؛ هرچی می‌خوای بدونی بپرس`,
    sticker: (n) => `استیکر سؤال «درباره ${n} چی می‌خوای بدونی؟» + استیکر لینک`,
  },
  search: {
    why: "این روزها در گوگل زیاد جستجو می‌شود؛ مخاطب الان دنبالش است.",
    idea: "ویدیوی ۱۰ ثانیه‌ای از نصب یا استفاده، با متن کوتاه روی تصویر.",
    overlay: (n) => `این روزها همه دنبال ${n} هستن`,
    sticker: () => "استیکر لینک به صفحه محصول + شمارش معکوس اختیاری",
  },
  stock: {
    why: "موجودی خوبی دارد و مدتی در استوری نبوده.",
    idea: "عکس تمیز محصول روی زمینه ساده، با رنگ‌ها یا مدل‌های موجود.",
    overlay: (n) => `${n} موجود در استیو`,
    sticker: () => "استیکر لینک به صفحه محصول",
  },
};

/** One message per pick (header + 6 lines; tgSend adds the mention line). */
export function messages(picks: StoryPick[], today: string): string[] {
  return picks.map((p, i) => {
    const c = COPY[p.role];
    return [
      `استوری امروز ${today} (${i + 1} از ${picks.length}): ${p.name}`,
      `چرا امروز: ${c.why}`,
      `ایده: ${c.idea}`,
      `متن روی استوری: ${c.overlay(p.name)}`,
      `استیکر: ${c.sticker(p.name)}`,
      `لینک محصول: ${p.url}`,
      `عکس: ${p.image}`,
    ].join("\n");
  });
}
