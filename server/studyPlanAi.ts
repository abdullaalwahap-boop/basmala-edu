import { db } from './db.ts';
import {
  addDaysIso,
  dayOfWeekSatToFri,
  findFreeSlotForUser,
  getSatToFriWeekStart,
  parseAllowedStudyDays,
  todayIso,
} from './engine.ts';
import { AINotConfiguredError, Type, generateAiContent, isAiConfigured, isAiExplicitlyDisabled } from './aiProvider.ts';
import { sanitizeText } from './validation.ts';

function getStudentPlanContext(userId: number) {
  const today = todayIso();
  const weekStart = getSatToFriWeekStart(today, 0);
  const weekEnd = addDaysIso(weekStart, 6);

  const profile = db
    .prepare(
      `SELECT sp.daily_available_minutes, sp.available_windows_json, sp.unavailable_windows_json, sp.allowed_study_days_json,
              sp.personal_activities_json, sp.upcoming_exams_json, sp.specialty, sp.day_mode, sp.thanawiya_stream,
              es.code as system_code, es.name_en as system_name_en, es.name_ar as system_name_ar,
              g.name_en as grade_name_en, g.name_ar as grade_name_ar
       FROM student_profiles sp
       LEFT JOIN educational_systems es ON es.id = sp.educational_system_id
       LEFT JOIN grades g ON g.id = sp.grade_id
       WHERE sp.user_id = ?`
    )
    .get(userId) as Record<string, unknown> | undefined;

  const subjects = db
    .prepare('SELECT id, name, name_ar FROM subjects WHERE user_id = ?')
    .all(userId) as Array<{ id: number; name: string; name_ar: string }>;

  const materials = db
    .prepare('SELECT id, title, type FROM materials WHERE user_id = ? ORDER BY id DESC LIMIT 10')
    .all(userId);

  const quizzes = db
    .prepare('SELECT id, title, topic_name FROM quizzes WHERE user_id = ? ORDER BY id DESC LIMIT 10')
    .all(userId);

  const weekTasks = db
    .prepare(
      'SELECT id, title, scheduled_date, start_time, end_time, duration_minutes, task_type, status, is_fixed, priority, deadline FROM tasks WHERE user_id = ? AND scheduled_date >= ? AND scheduled_date <= ? ORDER BY scheduled_date ASC, start_time ASC'
    )
    .all(userId, weekStart, weekEnd);

  const commitments = db
    .prepare('SELECT day_of_week, title, category, start_time, end_time, is_fixed FROM weekly_commitments WHERE user_id = ?')
    .all(userId);

  const projects = db
    .prepare("SELECT id, title, project_type, deadline, priority, status FROM study_projects WHERE user_id = ? AND status != 'completed'")
    .all(userId);

  return {
    today,
    weekStart,
    weekEnd,
    profile,
    subjects,
    materials,
    quizzes,
    weekTasks,
    commitments,
    projects,
  };
}

export async function runStudyPlanInterviewTurn(params: {
  userId: number;
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  coveredTopics: string[];
  language: 'ar' | 'en';
  image?: { base64: string; mimeType: string };
}) {
  const ctx = getStudentPlanContext(params.userId);
  const isAr = params.language !== 'en';

  if (isAiExplicitlyDisabled()) {
    throw new AINotConfiguredError();
  }

  const systemInstruction = isAr
    ? `إنت مساعد التخطيط الدراسي الذكي في SmartEdu.
قاعدة صارمة جداً في اللغة: لازم تتكلم 100% بالعامية المصرية الطبيعية الودودة المحترمة (ممنوع تماماً استخدام كلمات إنجليزية أو ردود بالإنجليزي ما عدا لو رمز مادة علمي ضروري). كل الأسئلة، الردود، والاقتراحات السريعة (quickSuggestions) لازم تكون بالعربي المصري الواضح.

مهمتك تجمع تفاصيل يوم الطالب وأسبوعه **بالتدريج** (سؤال واحد أو اتنين بساط في كل مرة، من غير استمارة طويلة).
ولو الطالب بعت صورة لجدوله الأسبوعي أو جدول المدرسة أو الدروس:
- اقرأ الصورة بدقة واستخرج كل الأيام، الحصص، الدروس، والمواعيد (من الساعة كذا للساعة كذا).
- اكتب ملخص واضح ومرتب لكل المواعيد والمواد اللي قريتها من الصورة في "extractedScheduleSummary" عشان نستخدمها في بناء الجدول.
- اشرح للطالب في "reply" بالعامية المصرية إيه اللي فهمته من الصورة، وعلّم المواضيع اللي اتغطت من الصورة في "newlyCoveredTopics" (مثل school_hours, private_lessons, subjects, availability).

الموضوعات الـ 11 اللي محتاج تعرفها بالتدريج:
1. school_hours: مواعيد المدرسة أو الجامعة وساعات اليوم الدراسي
2. private_lessons: الدروس الخصوصية أو الكورسات الثابتة وأيامها وساعاتها
3. availability: الأوقات الفاضية والمشغولة في اليوم
4. subjects: المواد الدراسية والدروس اللي بيذاكرها حالياً
5. daily_lessons: الدروس الجديدة اللي بياخدها يومياً في المدرسة
6. homework: الواجبات والمهام اليومية
7. projects: الأبحاث والمشاريع والتكليفات الطويلة
8. deadlines: مواعيد تسليم المشاريع والواجبات
9. exams: الامتحانات الجاية والحاجات اللي محتاجة مراجعة
10. personal_life: مواعيد العيلة والترفيه والهوايات والخروجات
11. study_prefs: أوقات المذاكرة المفضلة ليه وفترات الراحة

بيانات الطالب الموجودة في حسابه:
- النظام والمسار: ${String(ctx.profile?.system_name_ar || ctx.profile?.system_name_en || 'عام')} (${ctx.profile?.system_code === 'applied_tech' ? `تخصص: ${ctx.profile?.specialty || 'programming_ai'} | نمط اليوم: ${ctx.profile?.day_mode || 'school_day'}` : ctx.profile?.system_code === 'thanawiya' ? `الشعبة: ${ctx.profile?.thanawiya_stream || 'general'}` : String(ctx.profile?.grade_name_ar || '')})
- أوقات عدم التفرغ المسجلة: ${String(ctx.profile?.unavailable_windows_json || '[]')}
- المواد: ${JSON.stringify(ctx.subjects.map((s) => s.name_ar || s.name))}
- الملفات المرفوعة: ${JSON.stringify(ctx.materials)}
- الاختبارات: ${JSON.stringify(ctx.quizzes)}
- المواضيع اللي تم تغطيتها لحد دلوقتي: ${JSON.stringify(params.coveredTopics)}

قدم دائماً 3 اختيارات سريعة (quickSuggestions) بالعربي المصري تساعد الطالب يرد بضغطة.
لو جمعت معلومات كافية تعمل بيها جدول أسبوعي واقعي من السبت للجمعة، خلي readyToGenerate = true وقوله بالعامية المصرية إنه يقدر يشوف مسودة الجدول دلوقتي ويراجعها.`
    : `You are SmartEdu AI Study Planner. Speak 100% in clear, warm English ONLY.
Ask ONLY 1-2 simple questions per turn to gradually collect: school_hours, private_lessons, availability, subjects, daily_lessons, homework, projects, deadlines, exams, personal_life, and study_prefs.
If the student uploads an image of their weekly/school schedule: read every day, subject, class, and time slot accurately, summarize them into extractedScheduleSummary, confirm what you read from the image in reply, and mark covered topics (school_hours, private_lessons, subjects, availability).
Student context: Track=${String(ctx.profile?.system_name_en || 'General')} (${ctx.profile?.system_code === 'applied_tech' ? `specialty=${ctx.profile?.specialty || 'programming_ai'}, dayMode=${ctx.profile?.day_mode || 'school_day'}` : `stream=${ctx.profile?.thanawiya_stream || 'general'}`}), Grade=${String(ctx.profile?.grade_name_en || '')}, UnavailableWindows=${String(ctx.profile?.unavailable_windows_json || '[]')}, Subjects=${JSON.stringify(ctx.subjects.map((s) => s.name))}. Set readyToGenerate=true once enough details are collected for a realistic Saturday-Friday weekly plan.`;

  const safeMessages = params.messages.filter((m) => typeof m?.content === 'string' && m.content.trim().length > 0);
  const lastIdx = safeMessages.length - 1;
  const contents = safeMessages.map((m, idx) => {
    const parts: Array<Record<string, unknown>> = [{ text: m.content }];
    if (idx === lastIdx && m.role === 'user' && params.image) {
      parts.push({
        inlineData: {
          mimeType: params.image.mimeType,
          data: params.image.base64,
        },
      });
    }
    return {
      role: m.role === 'assistant' ? 'model' : 'user',
      parts,
    };
  });

  if (contents.length === 0 || contents[0].role === 'model') {
    const seedParts: Array<Record<string, unknown>> = [
      {
        text: isAr
          ? 'أهلاً، عايز أبدأ أعمل خطة مذاكرة أسبوعية.'
          : 'Hi, I would like to start building my weekly study plan.',
      },
    ];
    if (contents.length === 0 && params.image) {
      seedParts.push({
        inlineData: {
          mimeType: params.image.mimeType,
          data: params.image.base64,
        },
      });
    }
    contents.unshift({ role: 'user', parts: seedParts });
  }

  const response = await generateAiContent({
    contents,
    systemInstruction,
    responseMimeType: 'application/json',
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        reply: { type: Type.STRING },
        extractedScheduleSummary: { type: Type.STRING },
        newlyCoveredTopics: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
        quickSuggestions: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
        readyToGenerate: { type: Type.BOOLEAN },
      },
      required: ['reply', 'newlyCoveredTopics', 'quickSuggestions', 'readyToGenerate'],
    },
  });

  const parsed = JSON.parse((response.text || '{}').trim()) as {
    reply?: string;
    extractedScheduleSummary?: string;
    newlyCoveredTopics?: string[];
    quickSuggestions?: string[];
    readyToGenerate?: boolean;
  };

  const mergedCovered = Array.from(
    new Set([...(params.coveredTopics || []), ...(parsed.newlyCoveredTopics || [])])
  );

  return {
    reply:
      sanitizeText(parsed.reply, 2000) ||
      (isAr
        ? 'ممكن تحكيلي مواعيد مدرستك ودروسك الأسبوع ده أو تبعتلي صورة جدولك؟'
        : 'Could you share your school and lesson hours or upload a photo of your weekly schedule?'),
    extractedScheduleSummary: sanitizeText(parsed.extractedScheduleSummary, 2500) || '',
    coveredTopics: mergedCovered,
    quickSuggestions: (parsed.quickSuggestions || []).slice(0, 4),
    readyToGenerate: Boolean(parsed.readyToGenerate) || mergedCovered.length >= 6,
  };
}

export async function generateWeeklyPlanDraft(params: {
  userId: number;
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  manualSummary?: string;
  language: 'ar' | 'en';
  allowedStudyDays?: number[];
}) {
  const ctx = getStudentPlanContext(params.userId);
  const isAr = params.language !== 'en';

  const allowedStudyDays =
    Array.isArray(params.allowedStudyDays) && params.allowedStudyDays.length > 0
      ? parseAllowedStudyDays(params.allowedStudyDays)
      : parseAllowedStudyDays(ctx.profile?.allowed_study_days_json);
  const allowedSet = new Set(allowedStudyDays);

  const weekDates = Array.from({ length: 7 }, (_, i) => {
    const d = addDaysIso(ctx.weekStart, i);
    const names = ['السبت', 'الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة'];
    const namesEn = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
    return { dayOfWeek: i, dayName: isAr ? names[i] : namesEn[i], date: d, allowedForStudy: allowedSet.has(i) };
  });

  const allowedDates = weekDates.filter((w) => w.allowedForStudy);
  const transcript = params.messages
    .map((m) => `${m.role === 'user' ? (isAr ? 'الطالب' : 'Student') : (isAr ? 'المساعد' : 'Assistant')}: ${m.content}`)
    .join('\n');

  const prompt = isAr
    ? `بناءً على محادثة الطالب دي وتفاصيل جدوله (بما فيها أي جدول اتقرا من صورة)، اعمل مسودة جدول أسبوعي واقعي من السبت للجمعة عشان الطالب يراجعها ويوافق عليها الأول.

تواريخ الأسبوع الحالي (السبت = 0 لحد الجمعة = 6):
${JSON.stringify(weekDates)}
أيام المذاكرة المسموحة فقط: ${JSON.stringify(allowedDates.map((d) => `${d.dayName} (${d.date})`))}

تاريخ النهارده: ${ctx.today}
النظام الدراسي والمسار: ${String(ctx.profile?.system_name_ar || 'عام')} | ${ctx.profile?.system_code === 'applied_tech' ? `تكنولوجيا تطبيقية (تخصص: ${ctx.profile?.specialty || 'programming_ai'} · نمط اليوم: ${ctx.profile?.day_mode || 'school_day'})` : ctx.profile?.system_code === 'thanawiya' ? `ثانوية عامة (الشعبة: ${ctx.profile?.thanawiya_stream || 'general'})` : String(ctx.profile?.grade_name_ar || '')}
الأوقات غير المتاحة (مدرسة/مصنع/التزامات): ${String(ctx.profile?.unavailable_windows_json || '[]')}
المواد الموجودة عند الطالب: ${JSON.stringify(ctx.subjects.map((s) => s.name_ar || s.name))}
المحادثة:
${transcript}
${params.manualSummary ? `\nتفاصيل إضافية ومحتوى الجدول المرفوع:\n${params.manualSummary}` : ''}

قواعد مهمة جداً (لازم تلتزم بيها 100%):
1. اللغة عربي 100%: كل عناوين المهام (tasks[].title)، ووصفها، وعناوين الالتزامات (commitments[].title)، وعناوين المشاريع (projects[].title)، والملخصات (summaryAr) لازم تتكتب بالعربي المصري الواضح — ممنوع كتابة أي عناوين بالإنجليزي!
2. التزم بأيام المذاكرة المسموحة فقط! ممنوع تحط أي مهمة مذاكرة أو واجب أو مراجعة في يوم غير مسموح به (${JSON.stringify(allowedDates.map((d) => d.date))}).
3. اجعل كل "title" قصير ومباشر جداً (من 2 إلى 6 كلمات فقط، مثل: "حل واجب الفيزياء" أو "مذاكرة رياضيات").
4. متكدسش المذاكرة في يوم واحد، ووزع الشغل بواقعية على الأيام المسموحة ومعاها فترات راحة ووقت للعيلة والترفيه.
5. الالتزامات الثابتة (مدرسة، حصص من صورة الجدول، دروس خصوصية، مواعيد عيلة) حطها في "commitments" بـ dayOfWeek (0 للسبت .. 6 للجمعة)، startTime, endTime بصيغة HH:MM، و isFixed = true، ومتحطش مهام مذاكرة في نفس وقتها!
6. المهام اليومية حطها في "tasks" بتواريخ حقيقية من الأيام المسموحة فقط وبتوقيتات غير متعارضة.
7. المشاريع والامتحانات حطها في "projects" مع deadline و projectType (واحد من: assignment, project, research, presentation, exam).
8. لو الوقت المتاح قليل على كمية المهام، اكتب تنبيه صريح ومريح في workloadWarningAr واقتراح حل واقعي.`
    : `Based on the student's conversation and details, generate a realistic Saturday–Friday weekly study plan draft for review and approval.
Week dates (Sat=0..Fri=6): ${JSON.stringify(weekDates)}
Allowed study days ONLY: ${JSON.stringify(allowedDates.map((d) => `${d.dayName} (${d.date})`))}
Today: ${ctx.today}
Track: ${String(ctx.profile?.system_name_en || 'General')} (${ctx.profile?.system_code === 'applied_tech' ? `Applied Tech specialty=${ctx.profile?.specialty || 'programming_ai'}, dayMode=${ctx.profile?.day_mode || 'school_day'}` : `stream=${ctx.profile?.thanawiya_stream || 'general'}`}), Grade: ${String(ctx.profile?.grade_name_en || '')}
Unavailable Windows: ${String(ctx.profile?.unavailable_windows_json || '[]')}
Subjects: ${JSON.stringify(ctx.subjects.map((s) => s.name))}
Conversation:
${transcript}
${params.manualSummary ? `\nAdditional schedule details:\n${params.manualSummary}` : ''}
Rules:
1. Write ALL task titles, descriptions, commitment titles, project titles, and summaries 100% in clear English.
2. Strictly schedule study/homework/review tasks ONLY on allowed study dates (${JSON.stringify(allowedDates.map((d) => d.date))}). Do NOT schedule study tasks on disallowed days.
3. Balance study tasks across allowed days without overloading a single day; include rest/family time.
4. Place fixed school hours, classes, tutoring, and personal commitments in "commitments" (isFixed=true) and avoid overlapping study tasks.
5. Keep long-term projects/exams in "projects" and break large projects into smaller tasks across allowed days.`;

  const response = await generateAiContent({
    contents: prompt,
    systemInstruction: isAr
      ? 'أنت مخطط دراسي ذكي تتحدث وتكتب باللغة العربية المصرية فقط 100%. ارجع JSON مطابق تماماً للـ schema.'
      : 'You are SmartEdu Weekly Academic Planner writing strictly in clear English. Return strictly valid JSON matching the schema.',
    responseMimeType: 'application/json',
    responseSchema: {
        type: Type.OBJECT,
        properties: {
          summaryAr: { type: Type.STRING },
          summaryEn: { type: Type.STRING },
          workloadWarningAr: { type: Type.STRING },
          dailyAvailableMinutes: { type: Type.NUMBER },
          availableWindows: { type: Type.ARRAY, items: { type: Type.STRING } },
          subjects: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                name: { type: Type.STRING },
                nameAr: { type: Type.STRING },
              },
              required: ['name', 'nameAr'],
            },
          },
          commitments: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                dayOfWeek: { type: Type.NUMBER },
                title: { type: Type.STRING },
                category: { type: Type.STRING },
                startTime: { type: Type.STRING },
                endTime: { type: Type.STRING },
                isFixed: { type: Type.BOOLEAN },
                notes: { type: Type.STRING },
              },
              required: ['dayOfWeek', 'title', 'category', 'startTime', 'endTime', 'isFixed'],
            },
          },
          projects: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                projectType: { type: Type.STRING },
                subjectName: { type: Type.STRING },
                description: { type: Type.STRING },
                deadline: { type: Type.STRING },
                priority: { type: Type.STRING },
                estimatedMinutes: { type: Type.NUMBER },
              },
              required: ['title', 'projectType', 'deadline', 'priority'],
            },
          },
          tasks: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                description: { type: Type.STRING },
                subjectName: { type: Type.STRING },
                scheduledDate: { type: Type.STRING },
                startTime: { type: Type.STRING },
                endTime: { type: Type.STRING },
                durationMinutes: { type: Type.NUMBER },
                category: { type: Type.STRING },
                priority: { type: Type.STRING },
                deadline: { type: Type.STRING },
                isFixed: { type: Type.BOOLEAN },
              },
              required: ['title', 'scheduledDate', 'startTime', 'endTime', 'durationMinutes', 'category', 'priority'],
            },
          },
        },
        required: ['summaryAr', 'summaryEn', 'availableWindows', 'subjects', 'commitments', 'projects', 'tasks'],
      },
  });

  const draftPayload = JSON.parse((response.text || '{}').trim()) as Record<string, unknown>;
  const nonStudyCategories = new Set(['break', 'family', 'entertainment', 'personal']);
  const allowedDateStrings = allowedDates.map((d) => d.date);
  if (Array.isArray(draftPayload.tasks) && allowedDateStrings.length > 0) {
    const loadByDate = new Map<string, number>();
    for (const ad of allowedDateStrings) loadByDate.set(ad, 0);

    draftPayload.tasks = (draftPayload.tasks as Array<Record<string, unknown>>).map((t) => {
      const cat = String(t.category || 'study');
      const dur = Math.max(15, Number(t.durationMinutes) || 30);
      let sDate = String(t.scheduledDate || '');
      const validDayIdx = /^\d{4}-\d{2}-\d{2}$/.test(sDate) ? dayOfWeekSatToFri(sDate) : -1;
      if (!nonStudyCategories.has(cat) && (validDayIdx < 0 || !allowedSet.has(validDayIdx))) {
        const leastLoaded = [...allowedDateStrings].sort((a, b) => (loadByDate.get(a) || 0) - (loadByDate.get(b) || 0))[0];
        sDate = leastLoaded;
      }
      if (!nonStudyCategories.has(cat) && loadByDate.has(sDate)) {
        loadByDate.set(sDate, (loadByDate.get(sDate) || 0) + dur);
      }
      return { ...t, scheduledDate: sDate };
    });
  }
  draftPayload.allowedStudyDays = allowedStudyDays;

  const summaryAr = sanitizeText(draftPayload.summaryAr, 600) || 'جدولك المقترح جاهز للمراجعة! بص عليه ولو تمام دوس موافقة.';
  const summaryEn = sanitizeText(draftPayload.summaryEn, 600) || 'Your proposed weekly schedule is ready for review.';

  const dRes = db
    .prepare(
      'INSERT INTO study_plan_drafts (user_id, draft_type, prompt_text, summary_ar, summary_en, payload_json, status) VALUES (?, ?, ?, ?, ?, ?, ?)'
    )
    .run(params.userId, 'initial_plan', transcript.slice(0, 1500), summaryAr, summaryEn, JSON.stringify(draftPayload), 'pending_approval');

  return {
    draftId: Number(dRes.lastInsertRowid),
    summaryAr,
    summaryEn,
    workloadWarningAr: sanitizeText(draftPayload.workloadWarningAr, 400) || null,
    draft: draftPayload,
  };
}

export async function askStudyPlanAiForChange(params: {
  userId: number;
  message: string;
  language: 'ar' | 'en';
  image?: { base64: string; mimeType: string };
}) {
  const ctx = getStudentPlanContext(params.userId);
  const isAr = params.language !== 'en';

  const weekDates = Array.from({ length: 7 }, (_, i) => ({
    dayOfWeek: i,
    dayName: (isAr
      ? ['السبت', 'الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة']
      : ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'])[i],
    date: addDaysIso(ctx.weekStart, i),
  }));

  const promptText = isAr
    ? `رسالة الطالب: "${params.message}"

تاريخ النهارده: ${ctx.today}
النظام الدراسي والمسار: ${String(ctx.profile?.system_name_ar || 'عام')} (${ctx.profile?.system_code === 'applied_tech' ? `تخصص: ${ctx.profile?.specialty || 'programming_ai'} · نمط اليوم: ${ctx.profile?.day_mode || 'school_day'}` : `الشعبة: ${ctx.profile?.thanawiya_stream || 'general'}`})
أيام الأسبوع (السبت=0 .. الجمعة=6): ${JSON.stringify(weekDates)}
مواد الطالب: ${JSON.stringify(ctx.subjects.map((s) => s.name_ar || s.name))}
مهام الأسبوع الحالية: ${JSON.stringify(ctx.weekTasks)}
الالتزامات الثابتة: ${JSON.stringify(ctx.commitments)}
المشاريع الحالية: ${JSON.stringify(ctx.projects)}
الأوقات المتاحة: ${String(ctx.profile?.available_windows_json || '["16:00-18:30","19:30-21:30"]')}
الأوقات غير المتاحة: ${String(ctx.profile?.unavailable_windows_json || '[]')}

قواعد مهمة:
1. اتكلم واكتب كل شيء بالعربي المصري الطبيعي 100% (الـ reply وكل humanSummaryAr وكل title لازم يكونوا عربي مصري واضح!).
2. اجعل كل "title" قصير ومباشر جداً (2 إلى 6 كلمات كحد أقصى مثل: "واجب الفيزياء") و "humanSummaryAr" جملة واحدة مختصرة (بدون دعاء أو إطالة).
3. لو الطالب باعت صورة جدول أسبوعي أو جدول مدرسة/دروس: اقرأ كل المواعيد والحصص والأيام والساعات من الصورة وطلع لكل واحد عملية add_commitment (بـ dayOfWeek من 0 للسبت لـ 6 للجمعة، و startTime, endTime, title بالعربي، و isFixed = true) عشان الطالب يراجعهم ويوافق عليهم.
4. لو الطلب كلامي (واجب جديد، مشروع، تأجيل يوم، وقت عيلة، تنظيم باقي الأسبوع): اقترح التغييرات في مصفوفة "operations" للموافقة أولاً.

أنواع الـ opType المسموح بيها:
- "add_task": { opType: "add_task", title, description, subjectName, scheduledDate, startTime, endTime, durationMinutes, category ("homework"|"study"|"review"|"exam_prep"|"family"|"entertainment"), priority ("high"|"medium"|"low"), deadline, humanSummaryAr }
- "add_project": { opType: "add_project", title, projectType ("project"|"assignment"|"research"|"presentation"|"exam"), subjectName, description, deadline, priority, estimatedMinutes, stages: [{ title, description, scheduledDate, durationMinutes }], humanSummaryAr }
- "add_commitment": { opType: "add_commitment", dayOfWeek (0..6), title, category ("school"|"private_lesson"|"family"|"entertainment"|"hobbies"), startTime, endTime, isFixed, humanSummaryAr }
- "postpone_day": { opType: "postpone_day", date, humanSummaryAr }
- "rebalance_week": { opType: "rebalance_week", humanSummaryAr }`
    : `Student request: "${params.message}"

Today: ${ctx.today}
Week days (Sat=0..Fri=6): ${JSON.stringify(weekDates)}
Subjects: ${JSON.stringify(ctx.subjects.map((s) => s.name))}
Current week tasks: ${JSON.stringify(ctx.weekTasks)}
Fixed commitments: ${JSON.stringify(ctx.commitments)}
Active projects: ${JSON.stringify(ctx.projects)}
Available windows: ${String(ctx.profile?.available_windows_json || '["16:00-18:30","19:30-21:30"]')}

Rules:
1. Write reply, titles, and humanSummaryAr 100% in clear English ONLY.
2. If a weekly schedule image is attached, extract every class/lesson day and time slot as "add_commitment" operations so the student can review and approve them.
3. Output proposed changes in "operations" (add_task, add_project, add_commitment, postpone_day, rebalance_week) for approval before applying.`;

  const parts: Array<Record<string, unknown>> = [{ text: promptText }];
  if (params.image) {
    parts.push({
      inlineData: {
        mimeType: params.image.mimeType,
        data: params.image.base64,
      },
    });
  }

  const response = await generateAiContent({
    contents: [{ role: 'user', parts }],
    systemInstruction: isAr
      ? 'أنت مساعد خطة المذاكرة في SmartEdu. تتحدث وتكتب بالعربية المصرية فقط 100%. ارجع JSON صحيح يحتوي على reply و operations.'
      : 'You are SmartEdu Plan Copilot speaking strictly in English. Output valid JSON with reply and proposed operations.',
    responseMimeType: 'application/json',
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        reply: { type: Type.STRING },
        operations: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              opType: { type: Type.STRING },
              humanSummaryAr: { type: Type.STRING },
              title: { type: Type.STRING },
              description: { type: Type.STRING },
              subjectName: { type: Type.STRING },
              projectType: { type: Type.STRING },
              category: { type: Type.STRING },
              scheduledDate: { type: Type.STRING },
              date: { type: Type.STRING },
              deadline: { type: Type.STRING },
              startTime: { type: Type.STRING },
              endTime: { type: Type.STRING },
              durationMinutes: { type: Type.NUMBER },
              estimatedMinutes: { type: Type.NUMBER },
              dayOfWeek: { type: Type.NUMBER },
              priority: { type: Type.STRING },
              isFixed: { type: Type.BOOLEAN },
              stages: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    description: { type: Type.STRING },
                    scheduledDate: { type: Type.STRING },
                    durationMinutes: { type: Type.NUMBER },
                  },
                },
              },
            },
            required: ['opType', 'humanSummaryAr'],
          },
        },
      },
      required: ['reply', 'operations'],
    },
  });

  const parsed = JSON.parse((response.text || '{}').trim()) as {
    reply?: string;
    operations?: Array<Record<string, unknown>>;
  };

  const operations = (parsed.operations || []).map((op) => ({
    ...op,
    ...(op.title ? { title: sanitizeText(op.title, 70) } : {}),
    ...(op.humanSummaryAr ? { humanSummaryAr: sanitizeText(op.humanSummaryAr, 140) } : {}),
  }));
  let draftId: number | null = null;
  if (operations.length > 0) {
    const dRes = db
      .prepare(
        'INSERT INTO study_plan_drafts (user_id, draft_type, prompt_text, summary_ar, summary_en, payload_json, status) VALUES (?, ?, ?, ?, ?, ?, ?)'
      )
      .run(
        params.userId,
        'ask_ai_changes',
        params.message,
        sanitizeText(parsed.reply, 500),
        sanitizeText(parsed.reply, 500) || 'AI suggested schedule updates',
        JSON.stringify({ operations }),
        'pending_approval'
      );
    draftId = Number(dRes.lastInsertRowid);
  }

  return {
    draftId,
    reply:
      sanitizeText(parsed.reply, 1500) ||
      (isAr
        ? 'تمام، بص على التعديلات المقترحة دي وقولي لو تمام أنفذها.'
        : 'Got it! Review these suggested updates and approve to apply them.'),
    operations,
  };
}

export async function classifyInboxItemWithAI(params: {
  userId: number;
  rawText: string;
}) {
  const ctx = getStudentPlanContext(params.userId);
  const fallbackInbox = {
    title: sanitizeText(params.rawText, 120),
    itemType: 'homework',
    subjectId: ctx.subjects[0]?.id || null,
    deadline: addDaysIso(ctx.today, 2),
    estimatedMinutes: 30,
    priority: 'medium',
    aiClassified: false,
  };

  if (isAiExplicitlyDisabled()) {
    return fallbackInbox;
  }

  try {
    const response = await generateAiContent({
      contents: `صنّف الجملة دي لطالب مصري (تاريخ النهارده ${ctx.today}، مواد الطالب: ${JSON.stringify(ctx.subjects)}):\n"${params.rawText}"\nرجع itemType من: new_lesson, homework, project, exam, personal. واكتب title بنفس لغة الطالب (عربي لو كلامه عربي).`,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          itemType: { type: Type.STRING },
          subjectName: { type: Type.STRING },
          deadline: { type: Type.STRING },
          estimatedMinutes: { type: Type.NUMBER },
          priority: { type: Type.STRING },
        },
        required: ['title', 'itemType', 'estimatedMinutes', 'priority'],
      },
    });

    const parsed = JSON.parse((response.text || '{}').trim()) as Record<string, unknown>;
    const subjQuery = sanitizeText(parsed.subjectName, 60).toLowerCase();
    const matchedSubj = subjQuery
      ? ctx.subjects.find(
          (s) => s.name.toLowerCase().includes(subjQuery) || s.name_ar.toLowerCase().includes(subjQuery)
        )
      : undefined;

    const validTypes = ['new_lesson', 'homework', 'project', 'exam', 'personal'];
    const itemType = validTypes.includes(String(parsed.itemType)) ? String(parsed.itemType) : 'homework';

    return {
      title: sanitizeText(parsed.title, 150) || sanitizeText(params.rawText, 120),
      itemType,
      subjectId: matchedSubj?.id || null,
      deadline: sanitizeText(parsed.deadline, 12) || addDaysIso(ctx.today, 2),
      estimatedMinutes: Math.min(240, Math.max(15, Number(parsed.estimatedMinutes) || 35)),
      priority: ['high', 'medium', 'low'].includes(String(parsed.priority)) ? String(parsed.priority) : 'medium',
      aiClassified: true,
    };
  } catch {
    return fallbackInbox;
  }
}

export async function proposeProjectStagesWithAI(params: {
  userId: number;
  projectId: number;
}) {
  const project = db
    .prepare(`
      SELECT sp.*, s.name as subject_name, s.name_ar as subject_name_ar
      FROM study_projects sp
      LEFT JOIN subjects s ON s.id = sp.subject_id
      WHERE sp.id = ? AND sp.user_id = ?
    `)
    .get(params.projectId, params.userId) as Record<string, unknown> | undefined;

  if (!project) {
    throw new Error('Project not found.');
  }

  const today = todayIso();
  const deadline = String(project.deadline || addDaysIso(today, 4));
  const title = String(project.title);
  const totalMins = Math.max(45, Number(project.estimated_minutes) || 90);

  if (!isAiConfigured() || isAiExplicitlyDisabled()) {
    throw new AINotConfiguredError();
  }

  const res = await generateAiContent({
    contents: `قسّم المشروع/التكليف ده لمراحل عملية صغيرة تتوزع قبل الديدلاين (${deadline}) وتاريخ النهارده ${today}:
العنوان: ${title}
الوصف: ${String(project.description || '')}
النوع: ${String(project.project_type)}
المدة التقديرية الإجمالية: ${totalMins} دقيقة.
رجع 3 إلى 4 مراحل بالعامية المصرية البسيطة، و dayOffset (0 للنهارده، 1 بكرة، 2 بعد بكرة...) بحيث كل المراحل تخلص قبل أو يوم ${deadline}.`,
    responseMimeType: 'application/json',
    responseSchema: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          description: { type: Type.STRING },
          durationMinutes: { type: Type.NUMBER },
          dayOffset: { type: Type.NUMBER },
        },
        required: ['title', 'description', 'durationMinutes', 'dayOffset'],
      },
    },
  });
  let rawStages = JSON.parse((res.text || '[]').trim()) as Array<{
    title: string;
    description: string;
    durationMinutes: number;
    dayOffset: number;
  }>;

  if (!Array.isArray(rawStages) || rawStages.length === 0) {
    throw new Error('AI did not return valid project stages.');
  }

  const stages = rawStages.map((st, idx) => {
    const preferred = addDaysIso(today, Math.max(0, Math.min(5, Number(st.dayOffset ?? idx))));
    const clampedDate = preferred > deadline ? today : preferred;
    const slot = findFreeSlotForUser(params.userId, clampedDate, Math.max(20, Math.min(90, Number(st.durationMinutes) || 30)));
    return {
      title: st.title,
      description: st.description,
      scheduledDate: slot.date,
      dayNameAr: ['السبت', 'الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة'][dayOfWeekSatToFri(slot.date)],
      startTime: slot.startTime,
      endTime: slot.endTime,
      durationMinutes: Math.max(20, Math.min(90, Number(st.durationMinutes) || 30)),
      deadline,
      priority: String(project.priority || 'high'),
    };
  });

  const payload = {
    projectId: params.projectId,
    subjectId: project.subject_id || null,
    stages,
  };

  const dRes = db
    .prepare(
      'INSERT INTO study_plan_drafts (user_id, draft_type, prompt_text, summary_ar, summary_en, payload_json, status) VALUES (?, ?, ?, ?, ?, ?, ?)'
    )
    .run(
      params.userId,
      'project_stages',
      title,
      `قسّمنا "${title}" على ${stages.length} مراحل قبل موعد التسليم (${deadline}). وافق عشان نضيفهم لجدولك.`,
      `Split "${title}" into ${stages.length} stages before ${deadline}.`,
      JSON.stringify(payload),
      'pending_approval'
    );

  return {
    draftId: Number(dRes.lastInsertRowid),
    projectTitle: title,
    deadline,
    stages,
  };
}
