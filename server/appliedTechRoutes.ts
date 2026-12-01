import { Router } from 'express';
import type { Response } from 'express';
import { db } from './db.ts';
import { rateLimit, requireAuth } from './auth.ts';
import type { AuthenticatedRequest } from './auth.ts';
import { awardPoints, getDashboardSnapshot, todayIso, touchStudyStreak } from './engine.ts';
import { AINotConfiguredError, generateAiContent, isAiConfigured, sendAiRouteError, Type } from './aiProvider.ts';
import { sanitizeText } from './validation.ts';
import { asyncHandler } from './http.ts';

export const appliedTechRouter = Router();

interface StarterCompetency {
  unitCode: string;
  titleEn: string;
  titleAr: string;
  category: 'hardware' | 'software' | 'safety' | 'diagnostic';
}

const SPECIALTY_COMPETENCIES: Record<string, StarterCompetency[]> = {
  programming_ai: [
    {
      unitCode: 'SW-101',
      titleEn: 'Build modular Python & REST API services with clean error handling',
      titleAr: 'بناء برامج Python وواجهات API منظمة ومعالجة الأخطاء عملياً',
      category: 'software',
    },
    {
      unitCode: 'DB-102',
      titleEn: 'Design relational SQL schemas & write multi-table queries',
      titleAr: 'تصميم جداول قواعد البيانات SQL وكتابة استعلامات الربط',
      category: 'software',
    },
    {
      unitCode: 'AI-103',
      titleEn: 'Train, evaluate, and debug a clean ML classification pipeline',
      titleAr: 'تدريب وتقييم نموذج تعلم آلي واكتشاف أخطاء البيانات',
      category: 'diagnostic',
    },
    {
      unitCode: 'SEC-104',
      titleEn: 'Apply Git workflow & basic application security hygiene',
      titleAr: 'إدارة الكود بـ Git وتطبيق أساسيات الأمان وحماية البيانات',
      category: 'safety',
    },
  ],
  plc_electrical: [
    {
      unitCode: 'PLC-201',
      titleEn: 'Wire & program 3-phase motor start/stop Ladder Logic with interlocks',
      titleAr: 'توصيل وبرمجة دائرة تشغيل وإيقاف محرك Ladder Logic مع الحماية',
      category: 'hardware',
    },
    {
      unitCode: 'EL-202',
      titleEn: 'Measure voltage, current & continuity safely with digital multimeter',
      titleAr: 'القياس الآمن للجهد والتيار والاستمرارية باستخدام الملتيميتر الرقمي',
      category: 'diagnostic',
    },
    {
      unitCode: 'SAF-203',
      titleEn: 'Apply Lockout/Tagout (LOTO) & PPE panel safety checklist',
      titleAr: 'تطبيق إجراءات السلامة المهنية وعزل الطاقة LOTO قبل فحص اللوحات',
      category: 'safety',
    },
    {
      unitCode: 'PLC-204',
      titleEn: 'Configure industrial timers, counters & sensor inputs on PLC trainer',
      titleAr: 'برمجة المؤقتات والعدادات وحساسات القرب على وحدة الـ PLC',
      category: 'software',
    },
  ],
  mechatronics: [
    {
      unitCode: 'MEC-301',
      titleEn: 'Interface ultrasonic/IR sensors & servo actuators on Arduino/ESP32',
      titleAr: 'ربط الحساسات والمحركات السيرفو مع متحكم Arduino أو ESP32',
      category: 'hardware',
    },
    {
      unitCode: 'PNE-302',
      titleEn: 'Assemble & troubleshoot electro-pneumatic cylinder sequences',
      titleAr: 'تجميع وفحص دوائر النيوماتيك الكهربي واكتشاف تسريب الصمامات',
      category: 'diagnostic',
    },
    {
      unitCode: 'CAD-303',
      titleEn: 'Read technical assembly blueprints & tolerance specifications',
      titleAr: 'قراءة الرسومات الهندسية التنفيذية وتحديد التفاوتات المسموحة',
      category: 'hardware',
    },
    {
      unitCode: 'SAF-304',
      titleEn: 'Workshop emergency stop & robotic arm safe-zone calibration',
      titleAr: 'معايرة زر الطوارئ وحدود الأمان للذراع الروبوتي بالورشة',
      category: 'safety',
    },
  ],
  networks_telecom: [
    {
      unitCode: 'NET-401',
      titleEn: 'Crimp RJ45 Cat6 cables & test physical link continuity',
      titleAr: 'تركيب وكبس موصلات RJ45 لكابلات الشبكة Cat6 وفحص جودة الاتصال',
      category: 'hardware',
    },
    {
      unitCode: 'NET-402',
      titleEn: 'Configure VLANs, subnetting & DHCP on managed switches/routers',
      titleAr: 'تقسيم الشبكات Subnetting وإعداد VLAN و DHCP عملياً',
      category: 'software',
    },
    {
      unitCode: 'NET-403',
      titleEn: 'Diagnose packet loss & DNS/routing faults using ping/traceroute',
      titleAr: 'تشخيص أعطال فقدان الحزم ومشاكل التوجيه باستخدام أدوات الفحص',
      category: 'diagnostic',
    },
    {
      unitCode: 'SAF-404',
      titleEn: 'Fiber optic handling safety & rack grounding standards',
      titleAr: 'معايير السلامة عند التعامل مع كابلات الفايبر وتأريض الراكات',
      category: 'safety',
    },
  ],
  renewable_energy: [
    {
      unitCode: 'SOL-501',
      titleEn: 'Wire solar PV panels in series/parallel & measure open-circuit voltage',
      titleAr: 'توصيل ألواح الطاقة الشمسية توالي وتوازي وقياس جهد الدائرة المفتوحة',
      category: 'hardware',
    },
    {
      unitCode: 'SOL-502',
      titleEn: 'Configure MPPT charge controller, inverter & battery bank sizing',
      titleAr: 'ضبط منظم الشحن MPPT والإنفرتر وحساب سعة البطاريات عملياً',
      category: 'diagnostic',
    },
    {
      unitCode: 'SAF-503',
      titleEn: 'Apply DC arc-fault protection & rooftop work safety standards',
      titleAr: 'تطبيق حماية التيار المستمر DC وإجراءات الأمان أثناء التركيب',
      category: 'safety',
    },
    {
      unitCode: 'IOT-504',
      titleEn: 'Monitor real-time panel yield & efficiency telemetry',
      titleAr: 'متابعة كفاءة وإنتاجية الألواح وتحليل فاقد الطاقة',
      category: 'software',
    },
  ],
};



export function syncAppliedTechStarterDataOnSpecialtyChange(
  userId: number,
  prevSpecialty: string | null | undefined,
  nextSpecialty: string
): void {
  const prevSpec = prevSpecialty && SPECIALTY_COMPETENCIES[prevSpecialty] ? prevSpecialty : '';
  const nextSpec = SPECIALTY_COMPETENCIES[nextSpecialty] ? nextSpecialty : 'programming_ai';

  const tx = db.transaction(() => {
    if (prevSpec && prevSpec !== nextSpec) {
      const prevCodes = SPECIALTY_COMPETENCIES[prevSpec].map((c) => c.unitCode);
      if (prevCodes.length > 0) {
        const placeholders = prevCodes.map(() => '?').join(',');
        db.prepare(
          `DELETE FROM applied_competencies
           WHERE user_id = ? AND specialty = ? AND status = 'not_started' AND COALESCE(evidence_note, '') = '' AND unit_code IN (${placeholders})`
        ).run(userId, prevSpec, ...prevCodes);
      }
    }

    const existingUnitCodes = new Set(
      (db.prepare('SELECT unit_code FROM applied_competencies WHERE user_id = ?').all(userId) as Array<{ unit_code: string }>).map(
        (r) => r.unit_code
      )
    );
    const items = SPECIALTY_COMPETENCIES[nextSpec];
    const insComp = db.prepare(
      `INSERT INTO applied_competencies (user_id, specialty, unit_code, title_en, title_ar, category, status)
       VALUES (?, ?, ?, ?, ?, ?, 'not_started')`
    );
    for (const item of items) {
      if (!existingUnitCodes.has(item.unitCode)) {
        insComp.run(userId, nextSpec, item.unitCode, item.titleEn, item.titleAr, item.category);
      }
    }

  });
  tx();
}

function ensureStarterAppliedTechData(userId: number, specialty: string): void {
  const existingComp = (
    db.prepare('SELECT COUNT(*) as c FROM applied_competencies WHERE user_id = ?').get(userId) as { c: number }
  ).c;
  if (existingComp === 0) {
    syncAppliedTechStarterDataOnSpecialtyChange(userId, specialty, specialty);
  }
}

function serializeOverview(userId: number) {
  const profile = db
    .prepare(
      `SELECT sp.specialty, sp.day_mode, es.code as system_code, es.name_ar as system_name_ar, es.name_en as system_name_en,
              g.name_ar as grade_name_ar, g.name_en as grade_name_en
       FROM student_profiles sp
       LEFT JOIN educational_systems es ON es.id = sp.educational_system_id
       LEFT JOIN grades g ON g.id = sp.grade_id
       WHERE sp.user_id = ?`
    )
    .get(userId) as Record<string, unknown> | undefined;

  const rawSpec = String(profile?.specialty || 'programming_ai');
  const specialty = SPECIALTY_COMPETENCIES[rawSpec] ? rawSpec : 'programming_ai';
  const dayMode = String(profile?.day_mode || 'school_day');

  ensureStarterAppliedTechData(userId, specialty);

  const competencies = db
    .prepare('SELECT * FROM applied_competencies WHERE user_id = ? ORDER BY id ASC')
    .all(userId) as Array<Record<string, unknown>>;

  const trainingLogs = db
    .prepare('SELECT * FROM applied_training_logs WHERE user_id = ? ORDER BY log_date DESC, id DESC LIMIT 30')
    .all(userId) as Array<Record<string, unknown>>;

  const totalTrainingHoursRow = db
    .prepare('SELECT COALESCE(SUM(hours_logged), 0) as totalHours FROM applied_training_logs WHERE user_id = ?')
    .get(userId) as { totalHours: number };

  const snippets = db
    .prepare('SELECT * FROM applied_code_snippets WHERE user_id = ? ORDER BY id DESC LIMIT 12')
    .all(userId) as Array<Record<string, unknown>>;

  return {
    specialty,
    dayMode,
    systemCode: String(profile?.system_code || 'thanawiya'),
    gradeNameAr: String(profile?.grade_name_ar || ''),
    gradeNameEn: String(profile?.grade_name_en || ''),
    competencies,
    trainingLogs,
    totalTrainingHours: Math.round(Number(totalTrainingHoursRow?.totalHours || 0) * 10) / 10,

    snippets: snippets.map((s) => ({
      ...s,
      diagnosis: (() => {
        try {
          return JSON.parse(String(s.ai_diagnosis || 'null'));
        } catch {
          return null;
        }
      })(),
    })),
  };
}

appliedTechRouter.get('/applied-tech/overview', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json(serializeOverview(req.user!.id));
});

appliedTechRouter.patch('/applied-tech/mode', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const current = db.prepare('SELECT specialty FROM student_profiles WHERE user_id = ?').get(userId) as
    | { specialty?: string }
    | undefined;
  const prevSpecialty = String(current?.specialty || 'programming_ai');
  const dayMode = req.body?.dayMode === 'factory_day' ? 'factory_day' : req.body?.dayMode === 'school_day' ? 'school_day' : null;
  const specialty = sanitizeText(req.body?.specialty, 50);

  if (dayMode) {
    db.prepare('UPDATE student_profiles SET day_mode = ? WHERE user_id = ?').run(dayMode, userId);
  }
  if (specialty && SPECIALTY_COMPETENCIES[specialty]) {
    db.prepare('UPDATE student_profiles SET specialty = ? WHERE user_id = ?').run(specialty, userId);
    if (specialty !== prevSpecialty) {
      syncAppliedTechStarterDataOnSpecialtyChange(userId, prevSpecialty, specialty);
    }
  }

  res.json({
    ok: true,
    ...serializeOverview(userId),
    snapshot: getDashboardSnapshot(userId),
  });
});

appliedTechRouter.post('/applied-tech/competencies', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const titleAr = sanitizeText(req.body?.titleAr || req.body?.title, 180);
  const titleEn = sanitizeText(req.body?.titleEn || req.body?.title, 180) || titleAr;
  const unitCode = sanitizeText(req.body?.unitCode, 24) || 'PRAC';
  const category = ['hardware', 'software', 'safety', 'diagnostic'].includes(String(req.body?.category))
    ? String(req.body.category)
    : 'hardware';

  if (!titleAr || titleAr.length < 3) {
    res.status(400).json({ error: 'Enter competency title.', errorAr: 'اكتب عنوان الجدارة أو المهارة العملية.' });
    return;
  }

  const profile = db.prepare('SELECT specialty FROM student_profiles WHERE user_id = ?').get(userId) as
    | { specialty?: string }
    | undefined;
  const specialty = String(profile?.specialty || 'programming_ai');

  db.prepare(
    `INSERT INTO applied_competencies (user_id, specialty, unit_code, title_en, title_ar, category, status)
     VALUES (?, ?, ?, ?, ?, ?, 'not_started')`
  ).run(userId, specialty, unitCode, titleEn, titleAr, category);

  res.status(201).json({ ok: true, ...serializeOverview(userId) });
});

appliedTechRouter.patch('/applied-tech/competencies/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const compId = Number(req.params.id);
  const existing = db
    .prepare('SELECT * FROM applied_competencies WHERE id = ? AND user_id = ?')
    .get(compId, userId) as Record<string, unknown> | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Competency not found.', errorAr: 'الجدارة غير موجودة.' });
    return;
  }

  const nextStatus = ['not_started', 'practicing', 'mastered'].includes(String(req.body?.status))
    ? String(req.body.status)
    : String(existing.status);
  const evidenceNote =
    req.body?.evidenceNote !== undefined
      ? sanitizeText(req.body.evidenceNote, 400)
      : String(existing.evidence_note || '');

  db.prepare(
    "UPDATE applied_competencies SET status = ?, evidence_note = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?"
  ).run(nextStatus, evidenceNote, compId, userId);

  let xpAwarded = 0;
  if (nextStatus === 'mastered' && String(existing.status) !== 'mastered') {
    awardPoints(
      userId,
      20,
      'applied_competency_mastered',
      compId,
      `Mastered practical competency: ${String(existing.title_en)}`,
      `أتقنت جدارة عملية: ${String(existing.title_ar)}`
    );
    touchStudyStreak(userId);
    xpAwarded = 20;
  }

  res.json({
    ok: true,
    xpAwarded,
    ...serializeOverview(userId),
    snapshot: getDashboardSnapshot(userId),
  });
});

appliedTechRouter.post('/applied-tech/training-logs', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const siteName = sanitizeText(req.body?.siteName, 140);
  const skillsPracticed = sanitizeText(req.body?.skillsPracticed, 500);
  const mentorFeedback = sanitizeText(req.body?.mentorFeedback, 300);
  const logDate = sanitizeText(req.body?.logDate, 20) || todayIso();
  const hoursLogged = Math.min(14, Math.max(0.5, Number(req.body?.hoursLogged) || 6));
  const dayType = ['factory', 'workshop', 'school'].includes(String(req.body?.dayType))
    ? String(req.body.dayType)
    : 'factory';

  if (!siteName || !skillsPracticed) {
    res.status(400).json({
      error: 'Enter training site/factory and practiced skills.',
      errorAr: 'اكتب مكان التدريب (المصنع/الشركة/الورشة) والمهارات التي تدربت عليها.',
    });
    return;
  }

  const info = db
    .prepare(
      `INSERT INTO applied_training_logs (user_id, log_date, site_name, hours_logged, skills_practiced, mentor_feedback, day_type)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(userId, logDate, siteName, hoursLogged, skillsPracticed, mentorFeedback, dayType);

  awardPoints(
    userId,
    15,
    'applied_training_log',
    Number(info.lastInsertRowid),
    `Logged ${hoursLogged}h practical training at ${siteName}`,
    `سجّلت ${hoursLogged} ساعات تدريب عملي في ${siteName}`
  );
  touchStudyStreak(userId);

  res.status(201).json({
    ok: true,
    xpAwarded: 15,
    ...serializeOverview(userId),
    snapshot: getDashboardSnapshot(userId),
  });
});

appliedTechRouter.delete('/applied-tech/training-logs/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const id = Number(req.params.id);
  db.prepare('DELETE FROM applied_training_logs WHERE id = ? AND user_id = ?').run(id, userId);
  res.json({ ok: true, ...serializeOverview(userId) });
});

appliedTechRouter.post(
  '/applied-tech/diagnose',
  requireAuth,
  rateLimit('applied-tech-diagnose', 20, 60_000),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const userId = req.user!.id;
    const lang = req.body?.lang === 'en' ? 'en' : 'ar';
    const domain = sanitizeText(req.body?.domain, 40) || 'arduino_cpp';
    const title = sanitizeText(req.body?.title, 140) || (lang === 'ar' ? 'تشخيص عطل / مراجعة كود' : 'Fault & Code Diagnostic');
    const codeOrSymptom = sanitizeText(req.body?.codeOrSymptom, 3000);
    const saveToNotes = Boolean(req.body?.saveToNotes);

    if (!codeOrSymptom || codeOrSymptom.length < 5) {
      res.status(400).json({
        error: 'Describe the workshop fault or paste your code snippet first.',
        errorAr: 'اكتب وصف العطل في المعمل أو الصق الكود البرمجي أولاً.',
      });
      return;
    }

    let diagnosis: {
      rootCause: string;
      safetyWarning: string;
      fixSteps: string[];
      correctedSnippet: string;
      practiceQuestion: string;
    };

    try {
      if (!isAiConfigured()) {
        throw new AINotConfiguredError();
      }

      const studentMeta = db
        .prepare(
          `SELECT sp.specialty, sp.day_mode, g.name_ar as grade_ar, g.name_en as grade_en
           FROM student_profiles sp
           LEFT JOIN grades g ON g.id = sp.grade_id
           WHERE sp.user_id = ?`
        )
        .get(userId) as { specialty?: string; day_mode?: string; grade_ar?: string; grade_en?: string } | undefined;

      const prompt =
        lang === 'ar'
          ? `أنت مهندس ومدرب تكنولوجيا تطبيقية خبير. التخصص: ${studentMeta?.specialty || 'applied_tech'} | الصف: ${studentMeta?.grade_ar || 'تكنولوجيا تطبيقية'} | المجال الحالي: ${domain}.
الطالب يواجه هذا الكود أو العطل العملي:
"""
${codeOrSymptom}
"""
قدّم تشخيصاً عملياً دقيقاً بصيغة JSON يحتوي على:
- rootCause: السبب الجذري للعطل أو خطأ الكود بوضوح
- safetyWarning: تنبيه أمان مهم قبل التنفيذ في المعمل/الورشة
- fixSteps: مصفوفة من 3 إلى 4 خطوات عملية للإصلاح
- correctedSnippet: كود مصحح أو مخطط منطقي واضح ومجرب
- practiceQuestion: سؤال تقييم عملي واحد للتحقق من فهم الطالب للجنة التقييم`
          : `You are an expert Applied Technology lab instructor (Specialty: ${studentMeta?.specialty || 'applied_tech'}, Grade: ${studentMeta?.grade_en || 'Applied Tech'}, Lab Domain: ${domain}). Analyze this code or practical hardware/network fault:
"""
${codeOrSymptom}
"""
Return strict JSON: rootCause, safetyWarning, fixSteps (3-4 strings), correctedSnippet, practiceQuestion.`;

      const aiRes = await generateAiContent({
        contents: prompt,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            rootCause: { type: Type.STRING },
            safetyWarning: { type: Type.STRING },
            fixSteps: { type: Type.ARRAY, items: { type: Type.STRING } },
            correctedSnippet: { type: Type.STRING },
            practiceQuestion: { type: Type.STRING },
          },
          required: ['rootCause', 'safetyWarning', 'fixSteps', 'correctedSnippet', 'practiceQuestion'],
        },
        timeoutMs: 20000,
      });

      const parsed = JSON.parse(aiRes.text || '{}') as Partial<typeof diagnosis>;
      const cleanSteps = Array.isArray(parsed.fixSteps)
        ? parsed.fixSteps.slice(0, 5).map((s) => sanitizeText(s, 260)).filter(Boolean)
        : [];
      const cleanRoot = sanitizeText(parsed.rootCause, 900);
      if (!cleanRoot || cleanSteps.length === 0) {
        throw new Error('AI returned an incomplete diagnostic response.');
      }

      diagnosis = {
        rootCause: cleanRoot,
        safetyWarning:
          sanitizeText(parsed.safetyWarning, 400) ||
          (lang === 'ar' ? 'تأكد من فصل التغذية ومراجعة الأمان قبل التطبيق.' : 'Disconnect power and verify safety before testing.'),
        fixSteps: cleanSteps,
        correctedSnippet: sanitizeText(parsed.correctedSnippet, 1800),
        practiceQuestion: sanitizeText(parsed.practiceQuestion, 320),
      };
    } catch (err) {
      sendAiRouteError(res, err);
      return;
    }

    const usedAi = true;

    const ins = db
      .prepare(
        `INSERT INTO applied_code_snippets (user_id, title, language, code_text, ai_diagnosis)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(userId, title, domain, codeOrSymptom, JSON.stringify(diagnosis));

    const snippetId = Number(ins.lastInsertRowid);

    if (saveToNotes) {
      const noteTitle = `[${domain}] ${title}`;
      const noteBody =
        lang === 'ar'
          ? `السبب الجذري:\n${diagnosis.rootCause}\n\nالسلامة المهنية:\n${diagnosis.safetyWarning}\n\nخطوات الإصلاح:\n${diagnosis.fixSteps.map((s, i) => `${i + 1}. ${s}`).join('\n')}\n\nالكود أو المنطق المصحح:\n${diagnosis.correctedSnippet}`
          : `Root Cause:\n${diagnosis.rootCause}\n\nSafety:\n${diagnosis.safetyWarning}\n\nFix Steps:\n${diagnosis.fixSteps.map((s, i) => `${i + 1}. ${s}`).join('\n')}\n\nCode/Logic:\n${diagnosis.correctedSnippet}`;
      const matSummary = diagnosis.rootCause.slice(0, 240);
      const mRes = db
        .prepare(
          `INSERT INTO materials (
             user_id, title, type, content_category, mime_type, file_size,
             summary, raw_text, ai_processed, status, current_version, updated_at
           ) VALUES (?, ?, 'note', 'note', 'text/plain', ?, ?, ?, 1, 'ready', 1, datetime('now'))`
        )
        .run(userId, noteTitle, Buffer.byteLength(noteBody, 'utf8'), matSummary, noteBody);
      const matId = Number(mRes.lastInsertRowid);
      db.prepare('INSERT INTO material_chunks (material_id, user_id, chunk_index, page_number, content) VALUES (?, ?, 0, 1, ?)').run(
        matId,
        userId,
        noteBody
      );
      db.prepare(
        `INSERT INTO material_versions (material_id, user_id, version_number, file_size, mime_type, raw_text, summary, status, notes)
         VALUES (?, ?, 1, ?, 'text/plain', ?, ?, 'ready', ?)`
      ).run(matId, userId, Buffer.byteLength(noteBody, 'utf8'), noteBody, matSummary, 'تشخيص معمل عملي');
      db.prepare(
        'INSERT INTO notes (user_id, material_id, title, content) VALUES (?, ?, ?, ?)'
      ).run(userId, matId, noteTitle, noteBody);
    }

    awardPoints(
      userId,
      20,
      'applied_tech_diagnose',
      snippetId,
      `Solved practical fault/code diagnostic: ${title}`,
      `حلّلت وشخصّت عطل/كود عملي: ${title}`
    );
    touchStudyStreak(userId);

    res.status(201).json({
      ok: true,
      snippetId,
      diagnosis,
      xpAwarded: 20,
      usedAi,
      ...serializeOverview(userId),
      snapshot: getDashboardSnapshot(userId),
    });
  })
);
