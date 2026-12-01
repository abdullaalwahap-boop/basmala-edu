> ## Required server settings (put them in `.env` or in your host's environment variables, never in the code)
>
> | Variable | What it is |
> |---|---|
> | `GEMINI_API_KEY` | Your own Gemini API key (AI chat with web search, summaries, quizzes). If it is missing, the AI screens show a clear message and the rest of the site works. |
> | `OWNER_EMAIL` | Your email. Only this account gets Owner access. |
> | `OWNER_PASSWORD` | Your owner password (8+ characters). The owner account is created from it at startup. |
> | `SESSION_SECRET` | Any long random text. |
>
> Run with `npm install`, `npm run build`, then `npm start` (the Express server must run: a static-only host cannot serve `/api`, which causes "unexpected server response" errors).
> Restart the server after changing any variable.

# SmartEdu — Full-Stack Educational Platform

منصة تعليمية تفاعلية متكاملة (عربي / إنجليزي) تعمل ببنية **Full-Stack** مستقلة تماماً عن أي بيئة تطوير خارجية:
- **Frontend:** React 19 + TypeScript + Vite + Tailwind CSS + PWA
- **Backend:** Node.js + Express + WebSockets (`ws`)
- **Database:** SQLite (`node:sqlite` المدمج في Node، بدون تثبيت ملفات native) مع تخزين محلي للملفات المرفوعة
- **AI Engine:** استدعاءات آمنة من الخادم فقط (`server/aiProvider.ts`) عبر **Gemini API** باستخدام مفتاحك الشخصي (`GEMINI_API_KEY`)، مع دعم التبديل إلى مزود متوافق مع OpenAI أو الوضع المحلي (`local_offline`).

---

## 1. المتطلبات المسبقة (Prerequisites)

- **Node.js 20+** (يُفضّل **Node 22 LTS**)
- **npm** (يأتي مع Node.js)
- **مفتاح Gemini API شخصي مجاني** من Google AI Studio (`https://aistudio.google.com/apikey`) لتفعيل ميزات الذكاء الاصطناعي (الشرح الذكي، التلخيص، توليد الاختبارات، البطاقات، والمحادثة التعليمية).

---

## 2. تشغيل المشروع محلياً (Local Development)

### الخطوة 1: تثبيت المكتبات
مطلوب Node.js إصدار 22.13 أو أحدث (يشمل 24). قاعدة البيانات تستخدم `node:sqlite` المدمج في Node، فمفيش أي حاجة بتتعمل لها compile على ويندوز. ممكن يظهر تحذير "SQLite is an experimental feature" وده عادي.
```bash
npm install
```

### الخطوة 2: إعداد متغيرات البيئة (`.env`)
انسخ ملف `.env.example` إلى `.env` ثم أضف قيمك الخاصة:
```bash
cp .env.example .env
```
افتح `.env` وعدّل على الأقل:
```env
GEMINI_API_KEY="ضع_مفتاح_GEMINI_الخاص_بك_هنا"
AI_PROVIDER="gemini"
OWNER_EMAIL="your-email@example.com"
SESSION_SECRET="ضع_نص_عشوائي_طويل_هنا"
APP_URL="http://localhost:3000"
DATABASE_PATH="./data/smart_edu.db"
```

> **ملاحظة الملكية (Ownership):**
> - عند ترك `OWNER_EMAIL` فارغاً على قاعدة بيانات جديدة، أول حساب حقيقي يقوم بالتسجيل (`Sign Up`) يصبح تلقائياً هو **المالك والمدير الوحيد (Owner / Admin)** للمنصة.
> - يمكنك أيضاً تحديد بريدك في `OWNER_EMAIL` لضمان منح الصلاحية لبريدك أنت فقط.
> - من داخل **لوحة المالك (Owner Portal > Access & Email Setup)** يمكنك تخصيص اسم المنصة، اسمك، وصفك، وعنوان ووصف رابط المشاركة (`OpenGraph`) مباشرة.

### الخطوة 3: تشغيل الخادم والواجهة معاً
```bash
npm run dev
```
سيعمل التطبيق بالكامل (Frontend + Backend API + SQLite + WebSocket) على:
`http://localhost:3000`

---

## 3. التشغيل في وضع الإنتاج (Production Build & Start)

لبناء ملفات الواجهة وتشغيل الخادم بوضع الإنتاج (`--prod`):
```bash
npm run build
npm start
```
أو باستخدام Docker:
```bash
docker build -t smartedu .
docker run -d -p 3000:3000 -v smartedu_data:/app/data --env-file .env smartedu
```

---

## 4. النشر على GitHub واستضافة حقيقية (Deployment Guide)

> **تنبيه مهم بخصوص GitHub Pages:**
> لا يمكن تشغيل المشروع على **GitHub Pages** لأن GitHub Pages يستضيف صفحات Frontend ساكنة فقط، بينما يحتوي هذا المشروع على خادم Express وقاعدة بيانات SQLite ومسارات API ومفتاح AI سري على الخادم ورفع ملفات وWebSocket.

للنشر على رابط حقيقي خاص بك من حسابك على GitHub، استخدم منصة تدعم Node.js أو Docker مع **Persistent Disk / Volume** لحفظ قاعدة البيانات والملفات المرفوعة:
- **Railway** / **Render** / **Fly.io** / **VPS (Ubuntu + PM2 / Docker)**

### خطوات النشر:
1. ارفع المشروع إلى مستودع خاص أو عام على حسابك في GitHub (تأكد أن `.env` غير مرفوع — ملف `.gitignore` يستبعده تلقائياً).
2. اربط المستودع بمنصة الاستضافة (سيتم التعرف تلقائياً على `Dockerfile` أو أوامر `npm install` ثم `npm run build` و `npm start`).
3. أضف **Persistent Volume** على المسار `/app/data` واضبط `DATABASE_PATH=/app/data/smart_edu.db` حتى لا تضيع بيانات المستخدمين أو الملفات عند إعادة النشر.
4. أضف متغيرات البيئة في لوحة تحكم الاستضافة:
   - `NODE_ENV=production`
   - `GEMINI_API_KEY=...`
   - `SESSION_SECRET=...` (نص عشوائي طويل)
   - `APP_URL=https://your-domain.com`
   - `OWNER_EMAIL=your-email@example.com`

---

## 5. قائمة متغيرات البيئة (Environment Variables)

| المتغير | مطلوب؟ | الوظيفة |
|---|---|---|
| `GEMINI_API_KEY` | لتشغيل Gemini AI | مفتاح Gemini API (يبقى على الخادم فقط ولا يظهر في المتصفح أبداً). |
| `AI_PROVIDER` | اختياري (الافتراضي `gemini`) | `gemini` أو `openai_compatible` (مثل Ollama) أو `local_offline` أو `disabled`. |
| `GEMINI_MODEL` | اختياري (الافتراضي `gemini-4-hydrogen`) | اسم موديل Gemini (يمكن ضبطه مثلاً `gemini-4-hydrogen` أو `gemini-2.5-flash` حسب المتاح في مفتاحك، والباك إند يكتشف الموديلات الفعالة تلقائياً). |
| `AI_BASE_URL` | عند اختيار `openai_compatible` فقط | يُترك فارغاً عند استخدام `AI_PROVIDER="gemini"`، أو يُضبط مثلاً على `http://127.0.0.1:11434/v1` عند استخدام Ollama. |
| `AI_MODEL` | عند اختيار `openai_compatible` فقط | اسم الموديل على الخادم المتوافق مع OpenAI (مثل `llama3.2`). |
| `OWNER_EMAIL` | اختياري | بريد المالك/الأدمن الرئيسي. إذا تُرك فارغاً فأول حساب حقيقي يسجل يصبح المالك. |
| `SESSION_SECRET` | موصى به للإنتاج | مفتاح توقيع الجلسات والتوكنات. |
| `DATABASE_PATH` | اختياري | مسار ملف SQLite (الافتراضي `./data/smart_edu.db`). |
| `APP_URL` | موصى به للإنتاج | رابط الموقع الفعلي لتحسين OpenGraph والـ CORS. |
| `ALLOWED_ORIGINS` | اختياري | نطاقات إضافية مسموح لها بالاتصال بالخادم مفصولة بفاصلة. |
| `PORT` | اختياري (الافتراضي `3000`) | المنفذ الذي يعمل عليه الخادم. |
| `SMTP_*` / `RESEND_API_KEY` | اختياري | لإرسال رسائل تأكيد البريد واستعادة كلمة المرور. |

---

## 6. الاختبارات والتحقق (Verification)

```bash
npm run typecheck
npm run test:unit
npm run build
```
ولتشغيل الاختبارات الشاملة (`unit + E2E`):
```bash
npm test
```


## Where data is stored, backups and hosting

- Database: SQLite, one file at `data/smart_edu.db` (change the location with `DATABASE_PATH`). Student accounts, sessions, plans, quizzes and progress are all in this file.
- Uploads: student files are in `data/uploads`, next to the database file.
- Sessions are stored in the same database. If the database is lost, everybody is logged out and the accounts are gone.
- Back up the whole `data/` folder (database + uploads) regularly. Stop the app or copy while it is idle, then keep the copy somewhere else (another machine or cloud storage). The Owner dashboard can also export a full backup.
- Hosting: the app writes to the local disk. Use a host with a persistent disk or volume (a VPS, or Render/Railway/Fly with a volume) and point `DATABASE_PATH` at it. Run ONE instance only: SQLite does not support several instances sharing one file.
- Containers with a temporary disk (Cloud Run, Google AI Studio deploys, Heroku-style hosts) delete `data/` on every redeploy or restart. Do not use them without a mounted persistent volume.
- Legal pages: `/privacy` and `/terms` (Arabic). The contact email shown there is `CONTACT_EMAIL` (falls back to `OWNER_EMAIL`).


## دليل النشر على Render (الأسهل، والبيانات محفوظة)

الفكرة: نشغّل الموقع كنسخة واحدة ونربطه بقرص دائم (Disk) علشان الحسابات والملفات ما تضيعش عند إعادة النشر.

1. ارفع المشروع على GitHub (من غير ملف .env).
2. ادخل render.com وسجّل، واضغط New ثم Blueprint، واختار المستودع. Render هيقرا ملف `render.yaml` لوحده.
3. هتظهر لك المتغيرات: اكتب `OWNER_EMAIL` (بريدك كمالك) و`OWNER_PASSWORD` (كلمة سر قوية) و`GEMINI_API_KEY` (من aistudio.google.com/apikey) و`CONTACT_EMAIL` (البريد اللي يظهر في صفحة الخصوصية). `SESSION_SECRET` بيتولد تلقائياً.
4. القرص الدائم (5GB) مضبوط على `/data` والقاعدة على `/data/smart_edu.db`. القرص الدائم محتاج خطة مدفوعة (Starter أو أعلى). النسخة المجانية بتمسح البيانات عند كل نشر، فما تستخدمهاش للطلاب.
5. اضغط Apply وانتظر البناء. اللينك اللي بيظهر هو موقعك. ادخل بحساب المالك وهتلاقي في لوحة المالك كارت «النسخ الاحتياطي التلقائي».
6. لازم تفضل نسخة واحدة فقط (numInstances: 1). لا تزوّد عدد النسخ لأن SQLite مش بيشتغل مع أكتر من نسخة.

### النسخ الاحتياطي (تلقائي)
- كل يوم السيرفر بيعمل نسخة آمنة من القاعدة (SQLite backup) جوه `/data/backups` وبيحتفظ بآخر 7 نسخ (غيّر العدد بـ `BACKUP_KEEP`).
- من لوحة المالك: «نسخة احتياطية الآن» و«تحميل نسخة قاعدة البيانات (.db)». حمّل نسخة كل أسبوع واحفظها عندك. القرص نفسه ممكن يتعطل، فالنسخة اللي على جهازك هي الأمان الحقيقي.
- لو القاعدة على قرص مؤقت، لوحة المالك بتعرض تحذير أحمر. لو إنت متأكد إن القرص دائم وبيظهر التحذير غلط، اضبط `DATA_IS_PERSISTENT=1`.
- الاسترجاع: وقّف الموقع، وانسخ ملف النسخة مكان `/data/smart_edu.db` باسم `smart_edu.db`، وشغّله تاني.

### بدائل
- Railway: أنشئ Service من المستودع (هيستخدم Dockerfile)، وأضف Volume مربوط على `/data`، واضبط `DATABASE_PATH=/data/smart_edu.db` و`DATA_IS_PERSISTENT=1` وباقي المتغيرات، وخلّي Replicas = 1.
- Fly.io: استخدم `fly.toml` الموجود، وأنشئ Volume اسمه `smart_edu_data` قبل أول نشر (الأمر مكتوب في أول الملف).
- Google Cloud Run أو أي حاوية بقرص مؤقت: ما تستخدمهاش إلا لو ركّبت Volume دائم على `/data`، ونسخة واحدة بس.


---

## فحص مشكلة "المساعد مشغول" (Gemini)
1. شغّلي: `npm run check-ai` (من فولدر smart-edu). بيجرب كل مفتاح مع Google ويكتب النتيجة بالإنجليزي البسيط: مفتاح غلط / حد الدقيقة / الحد اليومي / اسم الموديل / مفيش إنترنت.
2. بصي كمان على نافذة الـ terminal اللي شغّال فيها `npm start`: كل فشل بيتسجل في سطر `[ai] ...` بيقول السبب.
3. ملحوظات: الحصة المجانية لكل مشروع Google ولكل موديل (مش لكل مفتاح)، فمفاتيح من نفس المشروع مبتزودش الحد. موديلات Flash-Lite ليها ~500 طلب في اليوم و10 في الدقيقة، وموديلات Flash/Hydrogen ~20 في اليوم فقط. الحد اليومي بيتجدد حوالي 10-11 صباحاً بتوقيت القاهرة.
