// Where the shop should be listed outside its own site (price comparison, marketplaces, maps,
// video, trust), each with a step-by-step guide the team can follow in the panel, a status
// that the team updates, and automatic readiness checks the panel runs itself.
// Links point only to the services' own home/registration pages; steps describe what to do
// there without promising anything the service doesn't publish.
import { catalogRows } from "../catalog";
import { getSetting, now as dbNow, one, setSetting } from "../db";
import { fetchUrl } from "../crawl";
import { keyInfo } from "../google-auth";
import { bingKey } from "../indexing-auto";
import type { ProjectRow } from "../projects";
import { hasEnamad, hasOrgSchema } from "./analyze";

export type CheckId = "product_data" | "enamad" | "org_schema" | "contact" | "gsc" | "bing";
export type Channel = {
  id: string; name: string; group: string; impact: "زیاد" | "متوسط" | "کم"; why: string; url: string;
  steps: string[]; needs: CheckId[]; optional?: string;
};

export const CHANNELS: Channel[] = [
  {
    id: "torob", name: "ترب", group: "مقایسه قیمت", impact: "زیاد", url: "https://torob.com",
    why: "بیشتر خریداران موبایل و لوازم جانبی قبل از خرید قیمت را در ترب مقایسه می‌کنند؛ لیست شدن یعنی دیده شدن کنار رقبا برای خریدار آماده.",
    steps: [
      "در torob.com پایین صفحه گزینه «ثبت فروشگاه» را بزنید و فرم را با دامنه و اطلاعات تماس فروشگاه پر کنید.",
      "مالکیت سایت را به روشی که ترب می‌خواهد تأیید کنید (معمولاً اینماد و شماره تماس فروشگاه بررسی می‌شود).",
      "ترب صفحه‌های محصول را خودش می‌خزد؛ قیمت، موجودی و عکس را از داده ساخت‌یافته صفحه می‌خواند. بررسی «داده محصول» همین صفحه باید سبز باشد.",
      "بعد از فعال شدن، چند محصول پرفروش را در ترب جستجو کنید و ببینید فروشگاه کنارشان آمده باشد.",
      "قیمت رقبا در ترب را از بخش «قیمت رقبا در ترب» پنل پایش کنید.",
    ],
    needs: ["product_data", "enamad", "contact"],
  },
  {
    id: "emalls", name: "ایمالز", group: "مقایسه قیمت", impact: "متوسط", url: "https://emalls.ir/ShopRequest/",
    why: "دومین موتور مقایسه قیمت بزرگ ایران؛ مسیر دیگری برای خریداری که دنبال ارزان‌ترین فروشنده است.",
    steps: [
      "فرم «ثبت وب سایت شما در ایمالز» را در همین لینک پر کنید.",
      "ایمالز برای دریافت محصولات با فروشگاه هماهنگ می‌کند؛ اگر وب‌سرویس خواستند، صفحه‌های محصول با داده ساخت‌یافته قیمت و موجودی کافی است.",
      "پس از فعال شدن، چند محصول را در emalls.ir جستجو و نمایش فروشگاه را بررسی کنید.",
    ],
    needs: ["product_data", "enamad"],
  },
  {
    id: "digikala", name: "فروشنده شدن در دیجی‌کالا", group: "بازارهای آنلاین", impact: "زیاد", url: "https://seller.digikala.com",
    why: "بزرگ‌ترین بازار آنلاین ایران؛ برای جذب مشتری تازه و شناخته شدن برند، فروش چند محصول پرفروش آنجا اثر مستقیم دارد.",
    steps: [
      "در seller.digikala.com ثبت‌نام فروشنده را با مدارک کسب‌وکار انجام دهید.",
      "چند محصول پرفروش و موجود (از تب فروش پنل) را برای شروع انتخاب کنید؛ همه کاتالوگ لازم نیست.",
      "در توضیح فروشنده نام برند فروشگاه را یکسان با سایت بنویسید تا جستجوی برند به سایت هم برسد.",
    ],
    needs: [],
  },
  {
    id: "divar", name: "دیوار (آگهی کسب‌وکار)", group: "بازارهای آنلاین", impact: "متوسط", url: "https://divar.ir",
    why: "خریداران محلی لوازم جانبی و گوشی در دیوار جستجو می‌کنند؛ آگهی منظم محصولات پرفروش مشتری تازه می‌آورد.",
    steps: [
      "حساب کسب‌وکار در دیوار بسازید و اطلاعات فروشگاه را کامل کنید.",
      "برای چند محصول پرفروش آگهی با عکس واقعی و توضیح کامل بگذارید و در متن نام فروشگاه را بیاورید.",
      "آگهی‌ها را طبق قوانین دیوار به‌روز نگه دارید.",
    ],
    needs: [],
    optional: "اگر فروش حضوری یا ارسال درون‌شهری دارید",
  },
  {
    id: "neshan", name: "نقشه نشان", group: "نقشه و جستجوی محلی", impact: "متوسط", url: "https://neshan.org",
    why: "جستجوی «فروشگاه موبایل نزدیک من» در نقشه‌ها؛ کسب‌وکار ثبت‌شده با ساعت کاری و تلفن اعتماد می‌سازد.",
    steps: [
      "در اپ نشان روی محل فروشگاه گزینه افزودن یا ویرایش مکان را بزنید و کسب‌وکار را ثبت کنید.",
      "نام دقیقاً مثل سایت، تلفن، ساعت کاری، آدرس سایت و چند عکس واقعی از فروشگاه اضافه کنید.",
    ],
    needs: ["contact"],
    optional: "فقط اگر فروشگاه حضوری دارید",
  },
  {
    id: "balad", name: "نقشه بلد", group: "نقشه و جستجوی محلی", impact: "متوسط", url: "https://balad.ir",
    why: "همان اثر نشان برای کاربران بلد؛ نظرهای مشتری در بلد هم دیده می‌شود.",
    steps: [
      "در اپ بلد گزینه ثبت کسب‌وکار را بزنید و فروشگاه را با همان نام و اطلاعات سایت ثبت کنید.",
      "از مشتری‌های حضوری بخواهید در بلد نظر بنویسند.",
    ],
    needs: ["contact"],
    optional: "فقط اگر فروشگاه حضوری دارید",
  },
  {
    id: "google_maps", name: "Google Maps", group: "نقشه و جستجوی محلی", impact: "کم", url: "https://www.google.com/maps",
    why: "نمایش فروشگاه در جستجوی محلی گوگل و نقشه.",
    steps: [
      "در Google Maps روی محل فروشگاه «Add a missing place» را بزنید و اطلاعات را با همان نام سایت ثبت کنید.",
      "آدرس سایت و تلفن را اضافه کنید؛ تأیید مالکیت کسب‌وکار ممکن است برای ایران در دسترس نباشد.",
    ],
    needs: ["contact"],
    optional: "فقط اگر فروشگاه حضوری دارید",
  },
  {
    id: "enamad", name: "اینماد", group: "اعتماد", impact: "زیاد", url: "https://enamad.ir",
    why: "خریدار ایرانی قبل از پرداخت دنبال اینماد می‌گردد؛ نبودش هم فروش را کم می‌کند و هم لیست شدن در موتورهای قیمت را سخت.",
    steps: [
      "در enamad.ir با اطلاعات کسب‌وکار درخواست نماد بدهید.",
      "کد نماد را در فوتر همه صفحه‌های سایت قرار دهید (کار تیم فرانت).",
      "بعد از قرار دادن، دکمه «بررسی دوباره» همین صفحه باید این مورد را سبز کند.",
    ],
    needs: ["enamad"],
  },
  {
    id: "search_engines", name: "گوگل و بینگ", group: "موتور جستجو", impact: "زیاد", url: "",
    why: "پایه همه چیز: ایندکس شدن صفحه‌ها و دیدن کلمه‌ها. در پنل وصل می‌شود.",
    steps: [
      "در «اتصال‌ها» Search Console و Bing را وصل کنید (کارت‌ها باید سبز باشند).",
      "sitemap هر روز خودکار برای گوگل ثبت می‌شود و آدرس‌های تازه برای بینگ فرستاده می‌شود.",
    ],
    needs: ["gsc", "bing"],
  },
  {
    id: "aparat", name: "آپارات", group: "ویدیو", impact: "متوسط", url: "https://www.aparat.com",
    why: "جستجوی ویدیویی «نصب گلس»، «معرفی قاب» و «مقایسه» زیاد است؛ ویدیوی کوتاه محصول با لینک سایت، بازدید و اعتماد می‌آورد.",
    steps: [
      "کانال آپارات به نام فروشگاه بسازید و لینک سایت را در توضیح کانال بگذارید.",
      "همان ریلزهای اینستاگرام را با عنوان جستجوپذیر (مثلاً «نصب محافظ لنز آیفون 16») آپلود کنید.",
      "در توضیح هر ویدیو لینک صفحه همان محصول را بگذارید.",
    ],
    needs: [],
  },
  {
    id: "youtube", name: "یوتیوب", group: "ویدیو", impact: "کم", url: "https://www.youtube.com",
    why: "ویدیوهای یوتیوب در نتایج گوگل و پاسخ‌های هوش مصنوعی دیده می‌شوند.",
    steps: [
      "همان ویدیوهای آپارات را با عنوان و توضیح فارسی و لینک محصول در یوتیوب هم بگذارید.",
    ],
    needs: [],
  },
];

export type ChannelState = { status: "todo" | "doing" | "done" | "skip"; profile_url: string; note: string; updated: number };
export type Checks = Partial<Record<CheckId, { ok: boolean; detail: string }>> & { at?: number };

export function states(pid: string): Record<string, ChannelState> {
  return getSetting<Record<string, ChannelState>>(`channels:${pid}`, {});
}

export function setState(pid: string, id: string, b: Partial<ChannelState>): ChannelState {
  if (!CHANNELS.some((c) => c.id === id)) throw new Error("کانال ناشناخته");
  const all = states(pid);
  const cur = all[id] || { status: "todo", profile_url: "", note: "", updated: 0 };
  const status = b.status && ["todo", "doing", "done", "skip"].includes(b.status) ? b.status : cur.status;
  const profile = b.profile_url !== undefined ? String(b.profile_url).trim().slice(0, 300) : cur.profile_url;
  if (profile && !/^https?:\/\//.test(profile)) throw new Error("لینک باید با http شروع شود");
  all[id] = { status, profile_url: profile, note: b.note !== undefined ? String(b.note).slice(0, 500) : cur.note, updated: dbNow() };
  setSetting(`channels:${pid}`, all);
  return all[id];
}

export function checks(pid: string): Checks {
  return getSetting<Checks>(`offsite_checks:${pid}`, {});
}

/** Share of product pages whose price, stock and photo are machine-readable (what Torob/Emalls/Google read). */
export function productDataCoverage(pid: string): { ready: number; total: number } {
  const all = catalogRows(pid, "product");
  return { ready: all.filter((r) => r.price && r.available !== null && r.images?.length).length, total: all.length };
}

export async function runChecks(p: ProjectRow): Promise<Checks> {
  const out: Checks = { at: dbNow() };
  const cov = productDataCoverage(p.id);
  const pct = cov.total ? Math.round((cov.ready / cov.total) * 100) : 0;
  out.product_data = { ok: cov.total > 0 && pct >= 80, detail: cov.total ? `${pct}٪ صفحه‌های محصول (${cov.ready} از ${cov.total}) قیمت، موجودی و عکس خوانا دارند` : "کاتالوگ هنوز خوانده نشده؛ کار «کاتالوگ محصولات» را اجرا کنید" };
  const home = await fetchUrl(`https://${p.domain}/`);
  if (home.status === 200) {
    out.enamad = { ok: hasEnamad(home.body), detail: hasEnamad(home.body) ? "نماد اینماد روی سایت هست" : "کد نماد اینماد در صفحه اصلی پیدا نشد" };
    out.org_schema = { ok: hasOrgSchema(home.body), detail: hasOrgSchema(home.body) ? "داده ساخت‌یافته فروشگاه (Organization) هست" : "صفحه اصلی داده ساخت‌یافته Organization/Store ندارد" };
    const telRe = /href=["']tel:/i;
    const tel = telRe.test(home.body) || telRe.test((await fetchUrl(`https://${p.domain}/contact-us`)).body || "");
    out.contact = { ok: tel, detail: tel ? "شماره تماس قابل کلیک در سایت هست" : "شماره تماس قابل کلیک (tel:) در صفحه اصلی و «تماس با ما» پیدا نشد" };
  } else {
    const d = `صفحه اصلی باز نشد (${home.status || home.error})`;
    out.enamad = { ok: false, detail: d }; out.org_schema = { ok: false, detail: d }; out.contact = { ok: false, detail: d };
  }
  const key = keyInfo();
  const gsc = one<{ status: string }>("SELECT status FROM runs WHERE project_id=? AND kind='gsc' AND finished_at IS NOT NULL ORDER BY id DESC LIMIT 1", p.id);
  out.gsc = { ok: !!key && "client_email" in key && gsc?.status === "ok", detail: gsc?.status === "ok" ? "Search Console داده می‌دهد" : "Search Console هنوز داده نداده (اتصال‌ها)" };
  out.bing = { ok: !!bingKey(p.id), detail: bingKey(p.id) ? "Bing وصل است" : "کلید Bing وارد نشده (اتصال‌ها)" };
  setSetting(`offsite_checks:${p.id}`, out);
  return out;
}

export function overview(pid: string) {
  const st = states(pid);
  const ch = checks(pid);
  const rows = CHANNELS.map((c) => ({
    ...c,
    state: st[c.id] || { status: "todo", profile_url: "", note: "", updated: 0 },
    checks: c.needs.map((n) => ({ id: n, ...(ch[n] || { ok: false, detail: "هنوز بررسی نشده" }) })),
  }));
  return { rows, checked_at: ch.at || null, done: rows.filter((r) => r.state.status === "done").length, total: rows.filter((r) => r.state.status !== "skip").length };
}
