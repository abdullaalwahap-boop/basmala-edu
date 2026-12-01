# Smart Edu - what changed in this version

- Thanawy fixes: forgot-password message, onboarding resume, grade-based onboarding, leaderboard anonymity, greetings, language labels, starter pack, friendly AI-off messages, English quest text, hub challenges, study plan dates, "Start here" checklist, upload modal.
- Applied Technology (ATS): 67 school types and 93 specializations (only real study subjects: programming, electrical/PLC, mechatronics, networks, renewable energy; trade specializations were removed). School and specialization choice in onboarding and Settings (with search), same home/materials/quizzes/plan/reports as thanawy.
- ATS specialty space: real labs per specialization (PLC ladder, motor, solar, subnet, Python output practice), competencies with plain explanation, training log, ready weekly plan (school day / factory day), training and competency card in Reports.
- ATS content: starter pack per group (specialty summaries plus Arabic, English, Math, Physics sheets), technical challenges per group plus a Safety challenge, ATS adventure missions verified from real activity.
- The graduation project feature was removed for everyone.
- Gemini: GEMINI_API_KEY (single) still works. Optional GEMINI_API_KEYS (comma separated) rotates keys and fails over on 429; short answer cache; friendly message if all keys are exhausted. Keys are never logged or shown.
- Removed the share-link buttons and cards (they pointed to a localhost URL).
- Privacy Policy and Terms pages (Arabic, simple) at /privacy and /terms, linked from signup and the footer. Contact email = CONTACT_EMAIL, or OWNER_EMAIL if empty. Generic text, not lawyer-reviewed.
- Data safety: automatic SQLite backup every day (keeps the last 7) in <data folder>/backups, owner-panel card with "back up now" and download, and a red warning if the database sits on a disk that is wiped on redeploy. Dockerfile, render.yaml, fly.toml and an Arabic Render deploy guide in README.md (persistent disk at /data, one instance).
- Performance: smaller images (3.3 MB to 1.8 MB), lazy images, pre-built brotli files served for JS/CSS, long caching. Landing page on slow 4G: load 1200 ms to 1070 ms, transfer 388 KB to 348 KB; app home 335 KB to 306 KB.
- Mobile pass at 390x844 (touch): no horizontal overflow on landing, auth, legal pages, home, materials, plan, specialty space, lab, quest, quizzes, reports, study hub, settings.

- Database driver replaced: better-sqlite3 (needed C++ compile, failed on Windows Node 24) is now Node's built-in node:sqlite. No native build. Needs Node 22.13 or newer. Same data format, same backups.
- AI errors: clear `[ai]` terminal lines (bad key vs per-minute limit vs daily quota vs wrong model), key-shape check at startup, `npm run check-ai` test script, free-tier friendly model order (Flash-Lite first), a rejected key is skipped when several keys are set.

Setup: copy .env.example to .env and fill GEMINI_API_KEY, OWNER_EMAIL, OWNER_PASSWORD, SESSION_SECRET. Then `npm install && npm run build && npm start` (Node 22.13+).

Known limits: 66 of 67 ATS school rows are provisional until reviewed in the owner panel. No ready challenges or quizzes yet for Social Studies, Economics and Religion (needs real content). Password-reset email needs RESEND_API_KEY or SMTP settings. Real Gemini answers and real 429 failover were not testable without real keys. 7 original tests fail without a Gemini key or demo video (same as before).
