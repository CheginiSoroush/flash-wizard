<div dir="rtl">

# دیپلوی فلش ویزارد

[🇬🇧 English](DEPLOY.md)

**دیپلوی دستی است.** این ریپازیتوری هیچ pipeline ساخت CI/CD ندارد (پوشه‌ی `.github/workflows` وجود ندارد)، پس مرج شدن به `main` به‌خودی‌خود چیزی را منتشر نمی‌کند — نسخه‌ی میزبانی‌شده فقط وقتی به‌روز می‌شود که اپراتور `wrangler deploy` را اجرا کند. این صفحه قدم‌های دقیق دیپلوی نسخه‌ی فعلی را مستند می‌کند.

## راه‌اندازی اولیه

پیش‌نیازها: یک اکانت Cloudflare و Node.js نسخه‌ی ۲۰ به بالا. برای دیپلوی نیازی به `npm install` نیست (ویزارد هیچ وابستگی‌ای ندارد)؛ البته اجرای آن هم ضرری ندارد.

۱. **کلون ریپازیتوری**

   ```bash
   git clone https://github.com/CheginiSoroush/flash-wizard.git
   cd flash-wizard
   ```

۲. **احراز هویت wrangler** — یا به‌صورت تعاملی (OAuth در مرورگر):

   ```bash
   npx wrangler login
   ```

   …یا بدون مرورگر با توکن API (از
   [dash.cloudflare.com/profile/api-tokens](https://dash.cloudflare.com/profile/api-tokens)
   با قالب **Edit Cloudflare Workers** بسازید):

   ```bash
   export CLOUDFLARE_API_TOKEN=…   # این مقدار را هرگز کامیت یا لاگ نکنید
   ```

۳. **(پیشنهادشده) شناسه‌ی اکانت را ثبت کنید** — در `wrangler.jsonc`:

   ```jsonc
   {
       "name": "flash-wizard",
       "account_id": "<شناسه‌ی اکانت Cloudflare شما>",
       …
   }
   ```

   بدون این، wrangler هنگام هر دیپلوی به‌صورت تعاملی می‌پرسد کدام اکانت.
   شناسه‌ی اکانت را می‌توانید در داشبورد (بخش **Overview → API** هر زون) یا با `npx wrangler whoami` ببینید.

## دیپلوی / به‌روزرسانی ویزارد میزبانی‌شده

```bash
git pull            # مطمئن شوید روی نسخه‌ای هستید که می‌خواهید منتشر شود
npx wrangler deploy
```

`wrangler deploy` سورس `src/worker.js` را آپلود می‌کند و فایل‌های استاتیک `public/` را به‌عنوان assets منتشر می‌کند (طبق `wrangler.jsonc`). نسخه‌ی قبلی جایگزین می‌شود — ویزارد state ندارد (هیچ توکن یا داده‌ی کاربر ذخیره نمی‌کند)، پس چیزی برای migration نیست. به‌روزرسانی ویزارد میزبانی‌شده بعد از هر مرج = فقط `git pull` روی `main` و سپس همین یک دستور.

## راستی‌آزمایی دیپلوی

- **بررسی نسخه:** `npx wrangler deployments list` — دیپلوی فعال و زمان آپلودش را نشان می‌دهد.
- **بررسی رابط کاربری:** URL ویزارد را باز کنید — رابط فارسی گام ۱ باید بارگذاری شود و توکن API کلادفلر بپرسد.
- **راستی‌آزمایی رفتاری** نسخه‌ی فعلی (همه باید برقرار باشند):

  | پروب | نتیجه‌ی مورد انتظار |
  |---|---|
  | `GET /api/user` | `403` — «this Cloudflare API path is not used by the wizard» (allowlist پروکسی فعال است) |
  | ۶۱ درخواست سریع از یک IP | `429` — «too many requests…» (محدودیت نرخ per-IP فعال است) |
  | `GET /api/user/tokens/verify` با توکن الکی | `400` با کد خطای `10000` کلادفلر (خطاها دست‌نخورده پاس داده می‌شوند) |
  | `GET /release` | آخرین `worker.js` [فلش پنل](https://github.com/CheginiSoroush/flash-panel) (پروکسی ریلیز فعال است) |

## قبل از هر دیپلوی

تست‌ها را اجرا کنید (بدون وابستگی، Node ≥ ۲۰ — با `node:test` داخلی):

```bash
node --test test/identity-entropy.test.mjs test/worker-routing.test.mjs test/wizard-flow.test.mjs
```

هر ۱۵ تست باید قبل از انتشار نسخه‌ی جدید پاس شوند.

## نکته‌ها

- `index.html` ریشه‌ی ریپو یک صفحه‌ی redirect قدیمی است؛ **بخشی از دیپلوی نیست** (`wrangler.jsonc` پوشه‌ی `public/` را به‌عنوان assets سرو می‌کند).
- میزبانی ویزارد روی دامنه‌ی شخصی (به‌جای `*.workers.dev`) از داشبورد انجام می‌شود: **Workers → flash-wizard → Settings → Domains & Routes**.
- بهداشت سکرت‌ها: طراحی ویزارد طوری است که توکن کاربران را هرگز ذخیره یا لاگ نمی‌کند؛ اگر توکن OAuth یا API توکنِ اپراتور هر روزنه افشا شده باشد، همان صفحه‌ی داشبورد آن را rotate کنید.

</div>
