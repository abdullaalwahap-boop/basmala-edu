import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bot,
  CalendarPlus,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FolderKanban,
  ImagePlus,
  Lightbulb,
  Plus,
  Send,
  Sparkles,
  Trash2,
  AlertTriangle,
  X,
} from 'lucide-react';
import aiRobotScholar from '../../assets/images/ai_robot_scholar_1794604338351.jpg';
import { apiRequest, getLocalizedError } from '../../api';
import { DashboardSnapshot, Language, StudyPlanOverview, SubjectItem } from '../../types';
import {
  AI_INTERVIEW_TOPICS,
  compressScheduleImage,
  DAY_NAMES_SAT_FRI,
  getCategoryMeta,
  STUDY_CATEGORIES,
} from './studyPlanHelpers';

interface InitialPlanScreenProps {
  lang: Language;
  isAppliedTech?: boolean;
  overview: StudyPlanOverview;
  onPlanActivated: (overview: StudyPlanOverview, snapshot: DashboardSnapshot) => void;
  onBuddyEvent: (en: string, ar: string) => void;
}

interface DraftCommitment {
  dayOfWeek: number;
  title: string;
  category: string;
  startTime: string;
  endTime: string;
  isFixed: boolean;
}

interface DraftTask {
  title: string;
  description?: string;
  subjectName?: string;
  scheduledDate: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  category: string;
  priority: string;
  deadline?: string;
  isFixed?: boolean;
}

interface DraftProject {
  title: string;
  projectType: string;
  subjectName?: string;
  description?: string;
  deadline: string;
  priority: string;
  estimatedMinutes?: number;
}

interface GeneratedDraftData {
  draftId: number;
  summaryAr: string;
  summaryEn: string;
  workloadWarningAr: string | null;
  availableWindows: string[];
  dailyAvailableMinutes: number;
  subjects: Array<{ name: string; nameAr: string }>;
  commitments: DraftCommitment[];
  projects: DraftProject[];
  tasks: DraftTask[];
}

export const InitialPlanScreen: React.FC<InitialPlanScreenProps> = ({
  lang,
  isAppliedTech,
  overview,
  onPlanActivated,
  onBuddyEvent,
}) => {
  const isAr = lang === 'ar';
  const ArrowIcon = isAr ? ArrowLeft : ArrowRight;

  // 'welcome' matches Screen 1 of the reference image strictly
  const [flowMode, setFlowMode] = useState<'welcome' | 'ai_interview' | 'ai_review' | 'manual'>('welcome');

  const getInitialGreeting = (language: Language) =>
    language === 'ar'
      ? 'أهلاً بيك! أنا هنا عشان نعمل مع بعض خطة مذاكرة واقعية ومريحة على قد وقتك. تقدر تحكيلي مواعيد مدرستك ودروسك، أو تبعتلي صورة جدولك الأسبوعي وأنا هقراه فوراً وأظبطهولك!'
      : "Welcome! Let's build a realistic weekly study plan together. Tell me your school and lesson hours, or attach a photo of your weekly schedule and I'll read it right away!";

  const getInitialSuggestions = (language: Language) =>
    language === 'ar'
      ? [
          'المدرسة من 8 الصبح لـ 2 الضهر من الحد للخميس',
          'عندي دروس خصوصية يوم الإثنين والأربعاء بالليل',
          'بكون فاضي للمذاكرة من 4 العصر لـ 9 بالليل',
        ]
      : [
          'School 8:00 AM to 2:00 PM Sun-Thu',
          'Tutoring Mon & Wed evenings',
          'Free to study 4:00 PM - 9:00 PM',
        ];

  // --- AI INTERVIEW STATE ---
  const [messages, setMessages] = useState<Array<{ role: 'user' | 'assistant'; content: string; imagePreview?: string }>>([
    {
      role: 'assistant',
      content: getInitialGreeting(lang),
    },
  ]);
  const [coveredTopics, setCoveredTopics] = useState<string[]>([]);
  const [quickSuggestions, setQuickSuggestions] = useState<string[]>(getInitialSuggestions(lang));
  const [readyToGenerate, setReadyToGenerate] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [pendingImage, setPendingImage] = useState<{ base64: string; mimeType: string; previewUrl: string } | null>(null);
  const [extractedScheduleNotes, setExtractedScheduleNotes] = useState('');
  const [aiThinking, setAiThinking] = useState(false);
  const [generatingDraft, setGeneratingDraft] = useState(false);
  const [generatedDraft, setGeneratedDraft] = useState<GeneratedDraftData | null>(null);
  const [approving, setApproving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const chatBottomRef = useRef<HTMLDivElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setMessages((prev) => {
      if (prev.length === 1 && prev[0].role === 'assistant') {
        return [{ role: 'assistant', content: getInitialGreeting(lang) }];
      }
      return prev;
    });
    setQuickSuggestions((prev) => {
      if (messages.length <= 1) {
        return getInitialSuggestions(lang);
      }
      return prev;
    });
  }, [lang]);

  // --- MANUAL BUILDER STATE ---
  const [manualTab, setManualTab] = useState<'commitments' | 'tasks' | 'projects' | 'review'>('commitments');
  const [manualSubjects, setManualSubjects] = useState<Array<{ name: string; nameAr: string }>>(
    overview.subjects.length > 0
      ? overview.subjects.map((s: SubjectItem) => ({ name: s.name, nameAr: s.name_ar || s.name }))
      : [
          { name: 'Mathematics', nameAr: 'الرياضيات' },
          { name: 'Physics', nameAr: 'الفيزياء' },
          { name: 'Arabic', nameAr: 'اللغة العربية' },
        ]
  );
  const [newSubjInput, setNewSubjInput] = useState('');
  const [manualCommitments, setManualCommitments] = useState<DraftCommitment[]>([
    { dayOfWeek: 1, title: isAr ? 'اليوم الدراسي' : 'School Hours', category: 'school', startTime: '08:00', endTime: '14:00', isFixed: true },
  ]);
  const [commTitle, setCommTitle] = useState('');
  const [commCategory, setCommCategory] = useState('private_lesson');
  const [commDays, setCommDays] = useState<number[]>([0]);
  const [commStart, setCommStart] = useState('16:00');
  const [commEnd, setCommEnd] = useState('17:30');
  const [commFixed, setCommFixed] = useState(true);

  const [manualTasks, setManualTasks] = useState<DraftTask[]>([]);
  const [taskTitle, setTaskTitle] = useState('');
  const [taskSubj, setTaskSubj] = useState((isAr ? manualSubjects[0]?.nameAr : manualSubjects[0]?.name) || '');
  const [taskDate, setTaskDate] = useState(overview.today);
  const [taskStart, setTaskStart] = useState('18:00');
  const [taskDuration, setTaskDuration] = useState(45);
  const [taskCategory, setTaskCategory] = useState('study');
  const [taskPriority, setTaskPriority] = useState('medium');
  const [taskDeadline, setTaskDeadline] = useState('');

  const [manualProjects, setManualProjects] = useState<DraftProject[]>([]);
  const [projTitle, setProjTitle] = useState('');
  const [projType, setProjType] = useState('project');
  const [projSubj, setProjSubj] = useState((isAr ? manualSubjects[0]?.nameAr : manualSubjects[0]?.name) || '');
  const [projDeadline, setProjDeadline] = useState(overview.days[5]?.date || overview.today);
  const [projPriority, setProjPriority] = useState('high');
  const [projMinutes, setProjMinutes] = useState(120);

  const [availWindows, setAvailWindows] = useState<string[]>(overview.availability.availableWindows || ['16:00-18:30', '19:30-21:30']);
  const [allowedStudyDays, setAllowedStudyDays] = useState<number[]>(
    overview.availability.allowedStudyDays && overview.availability.allowedStudyDays.length > 0
      ? overview.availability.allowedStudyDays
      : [0, 1, 2, 3, 4, 5, 6]
  );
  const [newWindowInput, setNewWindowInput] = useState('17:00-20:00');

  const weekDaysMap = useMemo(() => overview.days, [overview.days]);

  const parseClockMins = (t: string) => {
    const [h, m] = t.split(':').map(Number);
    return (h || 0) * 60 + (m || 0);
  };

  const toggleAllowedDay = (dayIdx: number) => {
    setAllowedStudyDays((prev) => {
      if (prev.includes(dayIdx)) {
        return prev.length > 1 ? prev.filter((d) => d !== dayIdx) : prev;
      }
      return [...prev, dayIdx].sort((a, b) => a - b);
    });
  };

  const computeCapacitySummary = (tasksList: DraftTask[], commitmentsList: DraftCommitment[]) => {
    const parsedWins = availWindows
      .map((w) => {
        const [ws, we] = w.split('-');
        if (!ws || !we) return null;
        const s = parseClockMins(ws);
        const e = parseClockMins(we);
        return e > s ? ([s, e] as [number, number]) : null;
      })
      .filter((w): w is [number, number] => w !== null);

    let availableMinutes = 0;
    for (const dayIdx of allowedStudyDays) {
      if (parsedWins.length === 0) {
        availableMinutes += overview.availability.dailyAvailableMinutes || 150;
        continue;
      }
      const fixedComms = commitmentsList
        .filter((c) => c.dayOfWeek === dayIdx && c.isFixed)
        .map((c) => [parseClockMins(c.startTime), parseClockMins(c.endTime)] as [number, number]);
      for (const [ws, we] of parsedWins) {
        let free = we - ws;
        for (const [cs, ce] of fixedComms) {
          free = Math.max(0, free - Math.max(0, Math.min(we, ce) - Math.max(ws, cs)));
        }
        availableMinutes += free;
      }
    }

    const nonStudy = new Set(['break', 'family', 'entertainment', 'personal']);
    const requiredMinutes = tasksList
      .filter((t) => !nonStudy.has(t.category || 'study'))
      .reduce((sum, t) => sum + Number(t.durationMinutes || 0), 0);

    return {
      availableMinutes: Math.round(availableMinutes),
      requiredMinutes: Math.round(requiredMinutes),
      fits: availableMinutes >= requiredMinutes,
    };
  };

  const manualCapacity = useMemo(
    () => computeCapacitySummary(manualTasks, manualCommitments),
    [availWindows, allowedStudyDays, manualTasks, manualCommitments]
  );

  const aiDraftCapacity = useMemo(
    () =>
      generatedDraft
        ? computeCapacitySummary(generatedDraft.tasks, generatedDraft.commitments)
        : null,
    [availWindows, allowedStudyDays, generatedDraft]
  );

  // Helper to add duration to HH:MM
  const calcEndTime = (start: string, mins: number) => {
    const [h, m] = start.split(':').map(Number);
    const total = (h || 16) * 60 + (m || 0) + mins;
    const eh = String(Math.floor(total / 60) % 24).padStart(2, '0');
    const em = String(total % 60).padStart(2, '0');
    return `${eh}:${em}`;
  };

  // --- AI INTERVIEW HANDLERS ---
  const handleScheduleImageSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    try {
      const processed = await compressScheduleImage(file);
      setPendingImage(processed);
    } catch (err) {
      setError(getLocalizedError(err, lang));
    }
  };

  const sendInterviewMessage = async (textToSend?: string) => {
    const typed = (textToSend ?? chatInput).trim();
    const attached = pendingImage;
    if ((!typed && !attached) || aiThinking) return;
    setError(null);

    const content =
      typed ||
      (isAr
        ? 'دي صورة جدولي الأسبوعي، اقراها واستخرج منها المواعيد والحصص.'
        : 'Here is a photo of my weekly schedule. Please read the classes and hours from it.');

    const nextMessages = [
      ...messages,
      { role: 'user' as const, content, ...(attached ? { imagePreview: attached.previewUrl } : {}) },
    ];
    setMessages(nextMessages);
    if (!textToSend) setChatInput('');
    setPendingImage(null);
    setAiThinking(true);

    try {
      const res = await apiRequest<{
        reply: string;
        extractedScheduleSummary?: string;
        coveredTopics: string[];
        quickSuggestions: string[];
        readyToGenerate: boolean;
      }>('/api/study-plan/ai/interview', {
        method: 'POST',
        body: JSON.stringify({
          messages: nextMessages.map((m) => ({ role: m.role, content: m.content })),
          coveredTopics,
          language: lang,
          ...(attached ? { image: { base64: attached.base64, mimeType: attached.mimeType } } : {}),
        }),
      });
      setMessages((prev) => [...prev, { role: 'assistant', content: res.reply }]);
      if (res.extractedScheduleSummary) {
        setExtractedScheduleNotes((prev) =>
          prev ? `${prev}\n${res.extractedScheduleSummary}` : res.extractedScheduleSummary || ''
        );
      }
      setCoveredTopics(res.coveredTopics || []);
      setQuickSuggestions(res.quickSuggestions || []);
      setReadyToGenerate(Boolean(res.readyToGenerate));
      setTimeout(() => chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 80);
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setAiThinking(false);
    }
  };

  const handleGenerateAiDraft = async () => {
    setError(null);
    setGeneratingDraft(true);
    try {
      const res = await apiRequest<{
        draftId: number;
        summaryAr: string;
        summaryEn: string;
        workloadWarningAr: string | null;
        draft: Record<string, unknown>;
      }>('/api/study-plan/ai/generate-draft', {
        method: 'POST',
        body: JSON.stringify({
          messages: messages.map((m) => ({ role: m.role, content: m.content })),
          extractedScheduleNotes,
          allowedStudyDays,
          language: lang,
        }),
      });

      const d = res.draft || {};
      setGeneratedDraft({
        draftId: res.draftId,
        summaryAr: res.summaryAr,
        summaryEn: res.summaryEn,
        workloadWarningAr: res.workloadWarningAr,
        availableWindows: Array.isArray(d.availableWindows) ? (d.availableWindows as string[]) : ['16:00-18:30', '19:30-21:30'],
        dailyAvailableMinutes: Number(d.dailyAvailableMinutes) || 150,
        subjects: Array.isArray(d.subjects) ? (d.subjects as Array<{ name: string; nameAr: string }>) : [],
        commitments: Array.isArray(d.commitments) ? (d.commitments as DraftCommitment[]) : [],
        projects: Array.isArray(d.projects) ? (d.projects as DraftProject[]) : [],
        tasks: Array.isArray(d.tasks) ? (d.tasks as DraftTask[]) : [],
      });
      setFlowMode('ai_review');
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setGeneratingDraft(false);
    }
  };

  const handleApproveAiDraft = async () => {
    if (!generatedDraft) return;
    setError(null);
    setApproving(true);
    try {
      const res = await apiRequest<{
        overview: StudyPlanOverview;
        snapshot: DashboardSnapshot;
        messageAr: string;
        messageEn: string;
      }>('/api/study-plan/approve-plan', {
        method: 'POST',
        body: JSON.stringify({
          mode: 'ai',
          draftId: generatedDraft.draftId,
          availableWindows: generatedDraft.availableWindows,
          allowedStudyDays,
          dailyAvailableMinutes: generatedDraft.dailyAvailableMinutes,
          subjects: generatedDraft.subjects,
          commitments: generatedDraft.commitments,
          projects: generatedDraft.projects,
          tasks: generatedDraft.tasks,
          replaceExistingTasks: true,
        }),
      });
      onBuddyEvent(res.messageEn, res.messageAr);
      onPlanActivated(res.overview, res.snapshot);
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setApproving(false);
    }
  };

  // --- MANUAL BUILDER HANDLERS ---
  const handleAddSubject = () => {
    const clean = newSubjInput.trim();
    if (!clean) return;
    if (!manualSubjects.some((s) => s.nameAr === clean || s.name === clean)) {
      setManualSubjects((prev) => [...prev, { name: clean, nameAr: clean }]);
    }
    setNewSubjInput('');
  };

  const handleAddManualCommitment = () => {
    if (!commTitle.trim() || commDays.length === 0) return;
    const added: DraftCommitment[] = commDays.map((d) => ({
      dayOfWeek: d,
      title: commTitle.trim(),
      category: commCategory,
      startTime: commStart,
      endTime: commEnd,
      isFixed: commFixed,
    }));
    setManualCommitments((prev) => [...prev, ...added]);
    setCommTitle('');
  };


  // Applied Technology: a ready weekly plan for a school day or a factory training day.
  const applyReadyPlan = (kind: 'school' | 'factory') => {
    const subj = (i: number) => manualSubjects[i] ? (isAr ? manualSubjects[i].nameAr : manualSubjects[i].name) : undefined;
    setManualCommitments(
      [1, 2, 3, 4, 5].map((d) => ({
        dayOfWeek: d,
        title: kind === 'school' ? (isAr ? 'يوم مدرسة ومعمل' : 'School & lab day') : (isAr ? 'يوم تدريب في المصنع' : 'Factory training day'),
        category: 'school',
        startTime: kind === 'school' ? '08:00' : '07:00',
        endTime: kind === 'school' ? '14:00' : '15:00',
        isFixed: true,
      }))
    );
    const titles = isAr
      ? ['راجع شرح تخصصك وسجّل نقاط مهمة', 'تمرين عملي أو محاكاة في المختبر', 'مادة ثقافية: لغة عربية أو إنجليزية', 'رياضيات أو فيزياء: حل 5 مسائل', 'راجع جداراتك وسجّل تدريبك']
      : ['Review your specialty and note key points', 'Lab simulation practice', 'Core subject: Arabic or English', 'Maths or Physics: 5 problems', 'Review competencies and log training'];
    const days = (overview.days || []).filter((d) => d.date >= overview.today).slice(0, 5);
    setManualTasks(
      days.map((d, i) => ({
        title: titles[i % titles.length],
        subjectName: i === 2 ? subj(1) : i === 3 ? subj(2) : subj(0),
        scheduledDate: d.date,
        startTime: kind === 'school' ? '17:00' : '18:00',
        endTime: calcEndTime(kind === 'school' ? '17:00' : '18:00', 45),
        durationMinutes: 45,
        category: 'study',
        priority: 'medium',
        isFixed: false,
      }))
    );
    setManualTab('review');
    setFlowMode('manual');
  };

  const handleAddManualTask = () => {
    if (!taskTitle.trim()) return;
    setManualTasks((prev) => [
      ...prev,
      {
        title: taskTitle.trim(),
        subjectName: taskSubj || undefined,
        scheduledDate: taskDate,
        startTime: taskStart,
        endTime: calcEndTime(taskStart, taskDuration),
        durationMinutes: taskDuration,
        category: taskCategory,
        priority: taskPriority,
        deadline: taskDeadline || undefined,
        isFixed: false,
      },
    ]);
    setTaskTitle('');
  };

  const handleAddManualProject = () => {
    if (!projTitle.trim()) return;
    setManualProjects((prev) => [
      ...prev,
      {
        title: projTitle.trim(),
        projectType: projType,
        subjectName: projSubj || undefined,
        deadline: projDeadline,
        priority: projPriority,
        estimatedMinutes: projMinutes,
      },
    ]);
    setProjTitle('');
  };

  const handleOptimizeManualWithAi = async () => {
    setError(null);
    setGeneratingDraft(true);
    try {
      const summaryText = isAr
        ? `
        المواد: ${manualSubjects.map((s) => s.nameAr).join(', ')}
        الالتزامات الثابتة: ${manualCommitments.map((c) => `${DAY_NAMES_SAT_FRI[c.dayOfWeek]?.ar} ${c.startTime}-${c.endTime}: ${c.title}`).join(' | ')}
        المهام المطلوبة: ${manualTasks.map((t) => `${t.title} (${t.durationMinutes} دقيقة)`).join(' | ')}
        المشاريع والامتحانات: ${manualProjects.map((p) => `${p.title} (موعد التسليم ${p.deadline})`).join(' | ')}
      `
        : `
        Subjects: ${manualSubjects.map((s) => s.name).join(', ')}
        Fixed Commitments: ${manualCommitments.map((c) => `${DAY_NAMES_SAT_FRI[c.dayOfWeek]?.en} ${c.startTime}-${c.endTime}: ${c.title}`).join(' | ')}
        Tasks: ${manualTasks.map((t) => `${t.title} (${t.durationMinutes} min)`).join(' | ')}
        Projects & Exams: ${manualProjects.map((p) => `${p.title} (Due ${p.deadline})`).join(' | ')}
      `;
      const res = await apiRequest<{
        draftId: number;
        summaryAr: string;
        summaryEn: string;
        workloadWarningAr: string | null;
        draft: Record<string, unknown>;
      }>('/api/study-plan/ai/generate-draft', {
        method: 'POST',
        body: JSON.stringify({
          messages: [
            {
              role: 'user',
              content: isAr
                ? 'نظّملي المواد والمهام والمشاريع اللي كتبتها في جدول متوازن من السبت للجمعة.'
                : 'Organize the subjects, tasks, and projects I listed into a balanced Saturday-to-Friday schedule.',
            },
          ],
          manualSummary: summaryText,
          allowedStudyDays,
          language: lang,
        }),
      });
      const d = res.draft || {};
      setGeneratedDraft({
        draftId: res.draftId,
        summaryAr: res.summaryAr,
        summaryEn: res.summaryEn,
        workloadWarningAr: res.workloadWarningAr,
        availableWindows: availWindows,
        dailyAvailableMinutes: Number(d.dailyAvailableMinutes) || 150,
        subjects: manualSubjects,
        commitments: manualCommitments.length > 0 ? manualCommitments : ((d.commitments as DraftCommitment[]) || []),
        projects: manualProjects.length > 0 ? manualProjects : ((d.projects as DraftProject[]) || []),
        tasks: Array.isArray(d.tasks) ? (d.tasks as DraftTask[]) : manualTasks,
      });
      setFlowMode('ai_review');
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setGeneratingDraft(false);
    }
  };

  const handleSaveManualPlan = async () => {
    setError(null);
    setApproving(true);
    try {
      const res = await apiRequest<{
        overview: StudyPlanOverview;
        snapshot: DashboardSnapshot;
        messageAr: string;
        messageEn: string;
      }>('/api/study-plan/approve-plan', {
        method: 'POST',
        body: JSON.stringify({
          mode: 'manual',
          availableWindows: availWindows,
          allowedStudyDays,
          subjects: manualSubjects,
          commitments: manualCommitments,
          projects: manualProjects,
          tasks: manualTasks,
          replaceExistingTasks: true,
        }),
      });
      onBuddyEvent(res.messageEn, res.messageAr);
      onPlanActivated(res.overview, res.snapshot);
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setApproving(false);
    }
  };

  // ==================== SCREEN 1: INITIAL WELCOME SCREEN ====================
  if (flowMode === 'welcome') {
    const shareTopics = isAr
      ? ['مواعيد المدرسة', 'المواد والدروس', 'الواجبات', 'المشاريع', 'الامتحانات والأنشطة الشخصية']
      : ['School Schedule', 'Subjects', 'Assignments', 'Projects', 'Exams & Personal Activities'];

    return (
      <div className="max-w-5xl mx-auto space-y-6 pb-8">
        {/* Top Hero Illustration Banner */}
        <div className="relative overflow-hidden rounded-[28px] bg-gradient-to-l from-[#241B63]/95 via-[#2C2073]/90 to-[#1B144A]/95 border border-violet-300/25 shadow-[0_14px_38px_rgba(8,5,28,0.45)] px-6 py-6 sm:px-10 sm:py-7">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-12 -start-12 w-48 h-48 rounded-full bg-purple-500/20 blur-2xl"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-10 end-16 w-40 h-40 rounded-full bg-cyan-500/15 blur-2xl"
          />

          <div className="relative flex flex-col sm:flex-row items-center justify-between gap-6">
            <div className="flex items-center gap-4">
              <div className="w-24 h-28 rounded-2xl bg-gradient-to-br from-[#8B5CF6] to-[#6366F1] p-3 shadow-lg shadow-indigo-500/25 flex flex-col justify-between border border-violet-200/40 shrink-0">
                <div className="w-8 h-2.5 mx-auto rounded-full bg-purple-200/80 -mt-1" />
                <div className="space-y-2 mt-1">
                  {[1, 2, 3].map((row) => (
                    <div key={row} className="flex items-center gap-1.5 bg-white/95 rounded-md px-1.5 py-1">
                      <Check className="w-3 h-3 text-[#7C3AED] shrink-0" />
                      <div className="h-1.5 flex-1 rounded bg-purple-200" />
                    </div>
                  ))}
                </div>
              </div>

              <div className="relative">
                <img
                  src={aiRobotScholar}
                  alt={isAr ? 'مساعد سمارت إيديو الذكي' : 'SmartEdu AI Study Robot'}
                  className="w-24 h-24 sm:w-28 sm:h-28 rounded-2xl object-cover border-2 border-violet-300/45 shadow-md"
                />
                <span className="absolute -top-2 -end-2 w-7 h-7 rounded-full bg-amber-300 text-[#1E1A52] flex items-center justify-center shadow">
                  <Sparkles className="w-4 h-4" />
                </span>
              </div>
            </div>

            <div className="flex-1 text-center sm:text-start space-y-2">
              <div className="inline-block bg-[#100C2E]/90 border border-violet-300/30 rounded-2xl px-6 py-3.5 shadow-[0_6px_22px_rgba(124,58,237,0.2)]">
                <h2 className="font-display text-xl sm:text-2xl font-extrabold text-white">
                  {isAr ? 'يلا نعمل خطة مذاكرتك!' : "Let's create your study plan!"}
                </h2>
              </div>
              <p className="text-sm text-indigo-100/85 max-w-xl leading-relaxed">
                {isAr
                  ? 'هنا هنرتب أسبوعك من السبت للجمعة بمواعيد المدرسة، الدروس، الواجبات، المشاريع، الامتحانات، وكمان وقت راحتك وعيلتك — من غير ضغط أو تكديس.'
                  : 'Organize your week from Saturday to Friday with school hours, lessons, homework, projects, exams, and personal rest time without overload.'}
              </p>
            </div>
          </div>
        </div>

        {/* Section Heading */}
        <div className="text-center">
          <h3 className="font-display text-lg sm:text-xl font-extrabold text-white">
            {isAr ? 'اختار طريقة التخطيط' : 'Choose Your Planning Method'}
          </h3>
        </div>

        {/* Two Exclusive Planning Method Cards */}
        <div className="space-y-4">
          {/* Option 1: Let AI Create My Plan */}
          <div className="bg-[#181343]/95 rounded-[24px] border border-violet-300/30 shadow-[0_12px_32px_rgba(8,5,28,0.4)] p-6 sm:p-7 transition-all hover:border-cyan-400/50">
            <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
              <div className="flex-1 space-y-3">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white text-xs font-bold shadow-sm">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{isAr ? 'الاختيار الأول' : 'Option 1'}</span>
                </span>

                <div>
                  <h4 className="font-display text-xl sm:text-2xl font-extrabold text-white">
                    {isAr ? 'خلي الذكاء الاصطناعي يعملك خطتك' : 'Let AI Create My Plan'}
                  </h4>
                  <p className="text-sm text-indigo-200/85 mt-1.5 leading-relaxed">
                    {isAr
                      ? 'هسألك كام سؤال بسيط خطوة بخطوة عن مواعيدك وموادك ومهامك، وأطلعلك أحسن جدول أسبوعي تراجعه وتوافق عليه قبل ما نبدأ.'
                      : "Tell me about your schedule, subjects, and tasks step-by-step. I'll build a realistic weekly schedule for your review and approval."}
                  </p>
                </div>

                <div>
                  <div className="text-xs font-bold text-cyan-300 mb-2">
                    {isAr ? 'تقدر تشارك معايا:' : 'What you can share:'}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {shareTopics.map((topic) => (
                      <span
                        key={topic}
                        className="px-3 py-1 rounded-full text-xs font-semibold bg-violet-500/20 text-violet-100 border border-violet-400/35"
                      >
                        {topic}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex flex-row md:flex-col items-center gap-4 self-stretch md:self-auto justify-between md:justify-center shrink-0">
                <img
                  src={aiRobotScholar}
                  alt="AI Planner"
                  className="w-20 h-20 rounded-2xl object-cover border-2 border-violet-300/35 shadow-sm"
                />
                <button
                  type="button"
                  onClick={() => setFlowMode('ai_interview')}
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-gradient-to-r from-[#A855F7] via-[#7C3AED] to-[#6366F1] text-white text-sm font-bold shadow-lg shadow-purple-500/30 hover:brightness-105 transition-all cursor-pointer whitespace-nowrap"
                >
                  <span>{isAr ? 'ابدأ مع الذكاء الاصطناعي' : 'Start with AI'}</span>
                  <ArrowIcon className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          {/* Option 2: I'll Create My Own Plan */}
          <div className="bg-[#181343]/95 rounded-[24px] border border-violet-300/25 shadow-[0_10px_28px_rgba(8,5,28,0.4)] p-6 sm:p-7 transition-all hover:border-violet-300/50">
            <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
              <div className="flex-1 space-y-2.5">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-cyan-500/20 border border-cyan-400/35 text-cyan-200 text-xs font-bold">
                  <ClipboardCheck className="w-3.5 h-3.5" />
                  <span>{isAr ? 'الاختيار التاني' : 'Option 2'}</span>
                </span>

                <h4 className="font-display text-xl sm:text-2xl font-extrabold text-white">
                  {isAr ? 'هعمل خطتي بنفسي' : "I'll Create My Own Plan"}
                </h4>
                <p className="text-sm text-indigo-200/85 leading-relaxed">
                  {isAr
                    ? 'ضيف مواعيد مدرستك ودروسك ومهامك ومشاريعك وأنشطتك الشخصية ونظم أسبوعك بإيدك بالكامل.'
                    : 'Add your school/lesson hours, subjects, tasks, assignments, projects, deadlines, and organize your week manually.'}
                </p>
              </div>

              <div className="flex flex-row md:flex-col items-center gap-4 self-stretch md:self-auto justify-between md:justify-center shrink-0">
                <div className="w-20 h-20 rounded-2xl bg-gradient-to-br from-violet-500/25 to-cyan-500/20 border border-violet-300/35 flex items-center justify-center text-cyan-300">
                  <ClipboardCheck className="w-10 h-10" />
                </div>
                <button
                  type="button"
                  onClick={() => setFlowMode('manual')}
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-gradient-to-r from-[#7C3AED] to-[#22D3EE]/80 text-white text-sm font-bold shadow-lg shadow-indigo-500/25 hover:brightness-105 transition-all cursor-pointer whitespace-nowrap"
                >
                  <span>{isAr ? 'ابدأ يدوي' : 'Start Manually'}</span>
                  <ArrowIcon className="w-4 h-4" />
                </button>
                {isAppliedTech && (
                  <div className="flex flex-col gap-2 w-full">
                    <button type="button" onClick={() => applyReadyPlan('school')} className="px-4 py-2 rounded-full bg-white/10 border border-cyan-300/40 text-cyan-100 text-xs font-bold hover:bg-white/15 cursor-pointer whitespace-nowrap">
                      {isAr ? 'خطة جاهزة: يوم مدرسة' : 'Ready plan: school day'}
                    </button>
                    <button type="button" onClick={() => applyReadyPlan('factory')} className="px-4 py-2 rounded-full bg-white/10 border border-cyan-300/40 text-cyan-100 text-xs font-bold hover:bg-white/15 cursor-pointer whitespace-nowrap">
                      {isAr ? 'خطة جاهزة: يوم مصنع' : 'Ready plan: factory day'}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Footer Encouragement Note */}
        <div className="rounded-2xl bg-[#181343]/80 border border-violet-300/25 px-5 py-3.5 flex items-center justify-center gap-3 text-center">
          <span className="w-8 h-8 rounded-full bg-amber-500/20 text-amber-300 flex items-center justify-center shrink-0">
            <Lightbulb className="w-4 h-4" />
          </span>
          <p className="text-xs sm:text-sm font-semibold text-indigo-100">
            {isAr
              ? 'تقدر تغير خطتك في أي وقت! وكمان الذكاء الاصطناعي هيساعدك تظبط جدولك لو حصل أي ظرف.'
              : 'You can change your plan anytime! Our AI will also help you adjust your schedule if needed.'}
          </p>
        </div>
      </div>
    );
  }

  // ==================== FLOW 1: AI GRADUAL INTERVIEW ====================
  if (flowMode === 'ai_interview') {
    const progressRatio = Math.min(100, Math.round((coveredTopics.length / 8) * 100));

    return (
      <div className="max-w-4xl mx-auto space-y-4 pb-8">
        <div className="flex flex-wrap items-center justify-between gap-3 bg-[#181343]/95 rounded-2xl border border-violet-300/25 p-4 shadow-sm">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setFlowMode('welcome')}
              className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-indigo-100 cursor-pointer"
            >
              {isAr ? 'رجوع' : 'Back'}
            </button>
            <div>
              <h2 className="font-display text-lg font-extrabold text-white">
                {isAr ? 'بناء الخطة مع الذكاء الاصطناعي' : 'AI Guided Study Planner'}
              </h2>
              <p className="text-xs text-indigo-200/80">
                {isAr
                  ? 'احكيلي بطبيعتك وأنا هسألك أسئلة بسيطة واحدة بواحدة عشان أطلعلك أنسب جدول.'
                  : 'Answer naturally — I ask 1–2 gentle questions at a time to build your week.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleGenerateAiDraft}
            disabled={generatingDraft || messages.length < 2}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white text-xs font-bold shadow hover:brightness-105 disabled:opacity-50 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>
              {generatingDraft
                ? isAr ? 'بيجهز مسودة جدولك...' : 'Building draft...'
                : isAr ? 'طلّعلي مسودة الجدول دلوقتي' : 'Generate Weekly Draft Now'}
            </span>
          </button>
        </div>

        {/* Gradual 11-topic checklist pills */}
        <div className="bg-[#181343]/95 rounded-2xl border border-violet-300/25 p-4 shadow-sm space-y-2.5">
          <div className="flex items-center justify-between text-xs font-bold text-white">
            <span>{isAr ? 'المعلومات اللي بنجمعها لخطتك:' : 'Topics covered so far:'}</span>
            <span className="text-cyan-300 tabular-nums">{progressRatio}%</span>
          </div>
          <div className="h-2 rounded-full bg-[#100C2E] overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-[#8B5CF6] to-[#22D3EE] transition-all duration-300"
              style={{ width: `${Math.max(8, progressRatio)}%` }}
            />
          </div>
          <div className="flex flex-wrap gap-1.5 pt-1">
            {AI_INTERVIEW_TOPICS.map((tp) => {
              const done = coveredTopics.includes(tp.id);
              return (
                <span
                  key={tp.id}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                    done
                      ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/35'
                      : 'bg-white/5 text-indigo-200/75 border-white/10'
                  }`}
                >
                  {done && <Check className="w-3 h-3" />}
                  <span>{isAr ? tp.ar : tp.en}</span>
                </span>
              );
            })}
          </div>
          <div className="pt-2.5 border-t border-white/10 flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-cyan-200">
              {isAr ? 'أيام المذاكرة المسموحة في الأسبوع:' : 'Allowed study days:'}
            </span>
            <div className="flex flex-wrap gap-1">
              {DAY_NAMES_SAT_FRI.map((d) => {
                const active = allowedStudyDays.includes(d.idx);
                return (
                  <button
                    key={d.idx}
                    type="button"
                    onClick={() => toggleAllowedDay(d.idx)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer transition-colors ${
                      active
                        ? 'bg-[#7C3AED] text-white border-[#7C3AED]'
                        : 'bg-[#100C2E] text-indigo-300/70 border-white/15'
                    }`}
                  >
                    {isAr ? d.ar : d.en}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {error && (
          <div className="p-3.5 rounded-xl bg-rose-500/20 border border-rose-400/40 text-sm text-rose-100 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Chat Container */}
        <div className="bg-[#181343]/95 rounded-[24px] border border-violet-300/25 shadow-sm flex flex-col h-[460px] overflow-hidden">
          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            {messages.map((m, idx) => (
              <div
                key={idx}
                className={`flex items-end gap-2.5 ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                {m.role === 'assistant' && (
                  <img
                    src={aiRobotScholar}
                    alt="AI"
                    className="w-8 h-8 rounded-full object-cover border border-violet-300/40 shrink-0"
                  />
                )}
                <div
                  className={`max-w-[80%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-line ${
                    m.role === 'user'
                      ? 'bg-gradient-to-r from-[#7C3AED] to-[#6366F1] text-white rounded-ee-none'
                      : 'bg-[#100C2E] text-indigo-100 border border-violet-300/25 rounded-es-none'
                  }`}
                >
                  {m.imagePreview && (
                    <img
                      src={m.imagePreview}
                      alt={isAr ? 'صورة الجدول الأسبوعي' : 'Weekly schedule upload'}
                      className="max-h-48 w-auto rounded-xl mb-2 border border-white/20 object-contain"
                    />
                  )}
                  <div>{m.content}</div>
                </div>
              </div>
            ))}
            {aiThinking && (
              <div className="flex items-center gap-2 text-xs text-indigo-200">
                <Bot className="w-4 h-4 text-cyan-300 animate-pulse" />
                <span>{isAr ? 'بيقرا كلامك وجدولك وبيفكر...' : 'Reading and thinking...'}</span>
              </div>
            )}
            <div ref={chatBottomRef} />
          </div>

          {/* Ready Banner + Quick Suggestions + Image Upload */}
          <div className="border-t border-white/10 bg-[#120E36] p-3.5 space-y-2.5">
            {readyToGenerate && (
              <div className="flex flex-wrap items-center justify-between gap-2 bg-emerald-500/20 border border-emerald-400/35 rounded-xl px-3.5 py-2">
                <span className="text-xs font-bold text-emerald-100">
                  {isAr
                    ? 'معانا معلومات كافية نعمل جدولك من السبت للجمعة!'
                    : 'Ready to generate your Saturday-Friday plan draft!'}
                </span>
                <button
                  type="button"
                  onClick={handleGenerateAiDraft}
                  disabled={generatingDraft}
                  className="px-4 py-1.5 rounded-full bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold cursor-pointer"
                >
                  {generatingDraft
                    ? '...'
                    : isAr ? 'اعرض الجدول المقترح للمراجعة ←' : 'Preview Draft Plan'}
                </button>
              </div>
            )}

            {quickSuggestions.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {quickSuggestions.map((qs) => (
                  <button
                    key={qs}
                    type="button"
                    onClick={() => sendInterviewMessage(qs)}
                    disabled={aiThinking}
                    className="px-3 py-1 rounded-full bg-white/10 hover:bg-white/15 border border-violet-300/30 text-xs font-medium text-indigo-100 cursor-pointer transition-colors"
                  >
                    {qs}
                  </button>
                ))}
              </div>
            )}

            {pendingImage && (
              <div className="flex items-center gap-3 p-2 rounded-xl bg-[#181343] border border-violet-300/30">
                <img
                  src={pendingImage.previewUrl}
                  alt={isAr ? 'صورة الجدول المختارة' : 'Selected schedule image'}
                  className="w-12 h-12 rounded-lg object-cover border border-violet-300/25 shrink-0"
                />
                <div className="flex-1 min-w-0 text-xs font-bold text-white">
                  {isAr ? 'صورة الجدول الأسبوعي جاهزة للإرسال للذكاء الاصطناعي' : 'Schedule image ready to send to AI'}
                </div>
                <button
                  type="button"
                  onClick={() => setPendingImage(null)}
                  className="p-1.5 rounded-lg bg-white/10 hover:bg-rose-500/20 text-indigo-200 hover:text-rose-200 cursor-pointer"
                  aria-label="Remove image"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendInterviewMessage();
              }}
              className="flex items-center gap-2"
            >
              <input
                ref={imageInputRef}
                type="file"
                accept="image/*"
                onChange={handleScheduleImageSelect}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => imageInputRef.current?.click()}
                disabled={aiThinking}
                className="px-3 py-2.5 rounded-xl bg-violet-500/20 hover:bg-violet-500/30 border border-violet-300/35 text-violet-100 text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
                title={isAr ? 'ابعت صورة جدولك الأسبوعي' : 'Upload weekly schedule photo'}
              >
                <ImagePlus className="w-4 h-4" />
                <span className="hidden sm:inline">{isAr ? 'صورة الجدول' : 'Schedule Photo'}</span>
              </button>
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder={
                  isAr
                    ? 'اكتب مواعيدك أو موادك أو ابعت صورة جدولك الأسبوعي...'
                    : 'Describe your schedule or attach a photo of your weekly timetable...'
                }
                className="flex-1 px-4 py-2.5 text-sm bg-[#100C2E] border border-white/15 rounded-xl text-white placeholder:text-indigo-300/50 focus:outline-none focus:border-cyan-400/70"
              />
              <button
                type="submit"
                disabled={aiThinking || (!chatInput.trim() && !pendingImage)}
                className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white text-sm font-bold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer shrink-0"
              >
                <Send className="w-4 h-4" />
                <span>{isAr ? 'إرسال' : 'Send'}</span>
              </button>
            </form>
          </div>
        </div>
      </div>
    );
  }

  // ==================== FLOW 1B: AI DRAFT REVIEW & APPROVAL ====================
  if (flowMode === 'ai_review' && generatedDraft) {
    return (
      <div className="max-w-5xl mx-auto space-y-5 pb-8">
        <div className="bg-[#181343]/95 rounded-[24px] border border-violet-300/25 p-5 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <span className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full bg-violet-500/25 text-cyan-200 text-xs font-bold">
              <Sparkles className="w-3.5 h-3.5" />
              <span>{isAr ? 'مراجعة مسودة الخطة قبل الحفظ' : 'Review Proposed Plan Before Activation'}</span>
            </span>
            <h2 className="font-display text-xl font-extrabold text-white">
              {isAr ? generatedDraft.summaryAr : generatedDraft.summaryEn}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setFlowMode('ai_interview')}
              className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-indigo-100 cursor-pointer"
            >
              {isAr ? 'تعديل الإجابات' : 'Back to Chat'}
            </button>
            <button
              type="button"
              onClick={handleApproveAiDraft}
              disabled={approving}
              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-gradient-to-r from-emerald-500 to-teal-600 text-white text-sm font-bold shadow-md hover:brightness-105 cursor-pointer disabled:opacity-50"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{approving ? '...' : isAr ? 'موافق، اعتمد الخطة وابدأ!' : 'Approve & Activate Plan!'}</span>
            </button>
          </div>
        </div>

        {aiDraftCapacity && (
          <div
            className={`p-3.5 rounded-2xl border text-xs flex flex-wrap items-center justify-between gap-2 ${
              aiDraftCapacity.fits
                ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-100'
                : 'bg-amber-500/15 border-amber-400/35 text-amber-100'
            }`}
          >
            <div className="font-bold">
              {isAr
                ? `السعة الأسبوعية المتاحة: ${(aiDraftCapacity.availableMinutes / 60).toFixed(1)} ساعة (${aiDraftCapacity.availableMinutes} د) مقابل ${(aiDraftCapacity.requiredMinutes / 60).toFixed(1)} ساعة (${aiDraftCapacity.requiredMinutes} د) مطلوبة`
                : `Weekly Capacity: ${aiDraftCapacity.availableMinutes} min available vs ${aiDraftCapacity.requiredMinutes} min scheduled`}
            </div>
            <span className="font-bold">
              {aiDraftCapacity.fits
                ? isAr ? '✓ الخطة مناسبة لوقتك المتاح' : '✓ Fits weekly capacity'
                : isAr ? '⚠ المطلوب أكبر من السعة المتاحة' : '⚠ Exceeds weekly capacity'}
            </span>
          </div>
        )}

        {generatedDraft.workloadWarningAr && (
          <div className="p-4 rounded-2xl bg-amber-500/15 border border-amber-400/35 text-sm text-amber-100 flex items-start gap-2.5">
            <AlertTriangle className="w-5 h-5 text-amber-300 shrink-0 mt-0.5" />
            <div>
              <div className="font-bold">{isAr ? 'ملاحظة مهمة عن ضغط الوقت:' : 'Workload Note:'}</div>
              <div>{generatedDraft.workloadWarningAr}</div>
            </div>
          </div>
        )}

        {error && (
          <div className="p-3.5 rounded-xl bg-rose-500/20 border border-rose-400/40 text-sm text-rose-100">{error}</div>
        )}

        {/* Fixed Commitments Preview */}
        {generatedDraft.commitments.length > 0 && (
          <div className="bg-[#181343]/95 rounded-2xl border border-violet-300/25 p-5 space-y-3">
            <h3 className="font-bold text-sm text-white">
              {isAr ? `الالتزامات والمواعيد الثابتة (${generatedDraft.commitments.length})` : `Fixed Commitments (${generatedDraft.commitments.length})`}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {generatedDraft.commitments.map((c, idx) => {
                const meta = getCategoryMeta(c.category);
                return (
                  <div
                    key={idx}
                    className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-xs ${meta.pillBg} ${meta.pillBorder} ${meta.pillText}`}
                  >
                    <div className="min-w-0">
                      <div className="font-bold truncate">{c.title}</div>
                      <div className="opacity-85 tabular-nums">
                        {isAr ? DAY_NAMES_SAT_FRI[c.dayOfWeek]?.ar : DAY_NAMES_SAT_FRI[c.dayOfWeek]?.en} · {c.startTime}–{c.endTime}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setGeneratedDraft((prev) =>
                          prev ? { ...prev, commitments: prev.commitments.filter((_, i) => i !== idx) } : prev
                        )
                      }
                      className="p-1 opacity-75 hover:opacity-100 cursor-pointer"
                      aria-label="Remove"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Projects & Exams Preview */}
        {generatedDraft.projects.length > 0 && (
          <div className="bg-[#181343]/95 rounded-2xl border border-violet-300/25 p-5 space-y-3">
            <h3 className="font-bold text-sm text-white">
              {isAr ? `المشاريع والتكليفات والامتحانات (${generatedDraft.projects.length})` : `Projects & Exams (${generatedDraft.projects.length})`}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {generatedDraft.projects.map((p, idx) => (
                <div key={idx} className="p-3 rounded-xl bg-amber-500/15 border border-amber-400/35 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-bold text-white">{p.title}</div>
                    <div className="text-xs text-amber-200/85 tabular-nums">
                      {isAr ? 'آخر موعد:' : 'Deadline:'} {p.deadline} {p.subjectName ? `· ${p.subjectName}` : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setGeneratedDraft((prev) =>
                        prev ? { ...prev, projects: prev.projects.filter((_, i) => i !== idx) } : prev
                      )
                    }
                    className="p-1.5 text-indigo-200 hover:text-rose-300 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Sat - Fri Proposed Tasks Preview */}
        <div className="bg-[#181343]/95 rounded-2xl border border-violet-300/25 p-5 space-y-4">
          <h3 className="font-bold text-sm text-white">
            {isAr ? `الجدول المقترح من السبت للجمعة (${generatedDraft.tasks.length} نشاط)` : `Proposed Saturday–Friday Tasks (${generatedDraft.tasks.length})`}
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2.5">
            {weekDaysMap.map((day) => {
              const dayTasks = generatedDraft.tasks
                .map((t, globalIdx) => ({ ...t, globalIdx }))
                .filter((t) => t.scheduledDate === day.date);
              return (
                <div key={day.date} className="rounded-xl bg-[#100C2E] border border-white/10 p-2.5 space-y-2">
                  <div className="text-center border-b border-white/10 pb-1.5">
                    <div className="text-xs font-extrabold text-white">{isAr ? day.dayNameAr : day.dayNameEn}</div>
                    <div className="text-[11px] text-indigo-200/75 tabular-nums">
                      {day.dayNum} {isAr ? day.monthAr : ''}
                    </div>
                  </div>
                  {dayTasks.length === 0 ? (
                    <div className="text-[11px] text-indigo-300/60 text-center py-3">
                      {isAr ? 'يوم خفيف' : 'Light day'}
                    </div>
                  ) : (
                    dayTasks.map((dt) => {
                      const meta = getCategoryMeta(dt.category);
                      return (
                        <div key={dt.globalIdx} className={`p-2 rounded-lg border text-[11px] ${meta.pillBg} ${meta.pillBorder} ${meta.pillText}`}>
                          <div className="flex items-start justify-between gap-1">
                            <span className="font-bold leading-snug">{dt.title}</span>
                            <button
                              type="button"
                              onClick={() =>
                                setGeneratedDraft((prev) =>
                                  prev ? { ...prev, tasks: prev.tasks.filter((_, i) => i !== dt.globalIdx) } : prev
                                )
                              }
                              className="opacity-70 hover:opacity-100 cursor-pointer shrink-0"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                          <div className="mt-1 opacity-85 tabular-nums">
                            {dt.startTime}–{dt.endTime}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // ==================== FLOW 2: MANUAL PLAN BUILDER ====================
  const inputCls =
    'px-3.5 py-2.5 text-sm bg-[#100C2E] border border-white/15 rounded-xl text-white placeholder:text-indigo-300/50 focus:outline-none focus:border-cyan-400/70';

  return (
    <div className="max-w-5xl mx-auto space-y-5 pb-10">
      <div className="bg-[#181343]/95 rounded-[24px] border border-violet-300/25 p-5 shadow-sm flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setFlowMode('welcome')}
            className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-indigo-100 cursor-pointer"
          >
            {isAr ? 'رجوع' : 'Back'}
          </button>
          <div>
            <h2 className="font-display text-lg font-extrabold text-white">
              {isAr ? 'ابني خطتك الأسبوعية بنفسك' : 'Build Your Own Weekly Study Plan'}
            </h2>
            <p className="text-xs text-indigo-200/80">
              {isAr
                ? 'رتب مواعيدك الثابتة، موادك، مهامك، ومشاريعك — ولو تحب الذكاء الاصطناعي يوزعهم لك بضغطة واحدة.'
                : 'Add your schedule, subjects, tasks, and projects manually — or let AI auto-balance them.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleOptimizeManualWithAi}
            disabled={generatingDraft}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-violet-500/25 hover:bg-violet-500/35 border border-violet-300/35 text-violet-100 text-xs font-bold cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 text-cyan-300" />
            <span>{generatingDraft ? '...' : isAr ? 'نسّقهملي بالذكاء الاصطناعي (اختياري)' : 'AI Auto-Balance (Optional)'}</span>
          </button>
          <button
            type="button"
            onClick={handleSaveManualPlan}
            disabled={approving}
            className="inline-flex items-center gap-2 px-5 py-2 rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white text-xs font-bold shadow cursor-pointer disabled:opacity-50"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>{approving ? '...' : isAr ? 'احفظ وابدأ خطتي!' : 'Save & Start My Plan!'}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-500/20 border border-rose-400/40 text-sm text-rose-100">{error}</div>
      )}

      {/* Builder Step Tabs */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {[
          { id: 'commitments', label: isAr ? `1. المدرسة والدروس (${manualCommitments.length})` : `1. Fixed Schedule (${manualCommitments.length})`, icon: Clock },
          { id: 'tasks', label: isAr ? `2. المواد والمهام (${manualTasks.length})` : `2. Subjects & Tasks (${manualTasks.length})`, icon: CalendarPlus },
          { id: 'projects', label: isAr ? `3. المشاريع والامتحانات (${manualProjects.length})` : `3. Projects & Exams (${manualProjects.length})`, icon: FolderKanban },
          { id: 'review', label: isAr ? '4. مراجعة الأسبوع' : '4. Review Week', icon: ClipboardCheck },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = manualTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setManualTab(tab.id as typeof manualTab)}
              className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                active
                  ? 'bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white border-transparent shadow-md'
                  : 'bg-[#181343]/90 text-indigo-200 border-violet-300/20 hover:bg-white/10'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab 1: Fixed Commitments & Available Hours */}
      {manualTab === 'commitments' && (
        <div className="bg-[#181343]/95 rounded-2xl border border-violet-300/25 p-5 space-y-5">
          <div>
            <h3 className="font-bold text-base text-white">
              {isAr ? 'مواعيد المدرسة، الدروس، والعيلة الثابتة' : 'School, Private Lessons & Personal Schedule'}
            </h3>
            <p className="text-xs text-indigo-200/80 mt-0.5">
              {isAr ? 'حدد الأيام والساعات عشان الخطة تسيبهم فاضيين ومتحطش فيهم مذاكرة.' : 'Select days and hours so your study plan avoids conflicts.'}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <input
              type="text"
              value={commTitle}
              onChange={(e) => setCommTitle(e.target.value)}
              placeholder={isAr ? 'مثلاً: درس فيزياء أو وقت العيلة' : 'e.g., Physics Lesson or Family Time'}
              className={inputCls}
            />
            <select
              value={commCategory}
              onChange={(e) => setCommCategory(e.target.value)}
              className={inputCls}
            >
              <option value="school" className="bg-[#100C2E]">{isAr ? 'المدرسة / الجامعة' : 'School'}</option>
              <option value="private_lesson" className="bg-[#100C2E]">{isAr ? 'درس خصوصي / كورس' : 'Private Lesson'}</option>
              <option value="family" className="bg-[#100C2E]">{isAr ? 'وقت العيلة' : 'Family Time'}</option>
              <option value="entertainment" className="bg-[#100C2E]">{isAr ? 'ترفيه / خروجة' : 'Entertainment'}</option>
              <option value="hobbies" className="bg-[#100C2E]">{isAr ? 'هواية / رياضة' : 'Hobbies / Sports'}</option>
            </select>
            <div className="flex items-center gap-2">
              <input type="time" value={commStart} onChange={(e) => setCommStart(e.target.value)} className={`flex-1 ${inputCls} tabular-nums`} />
              <span className="text-xs text-indigo-300">–</span>
              <input type="time" value={commEnd} onChange={(e) => setCommEnd(e.target.value)} className={`flex-1 ${inputCls} tabular-nums`} />
            </div>
            <label className="flex items-center gap-2 px-3 py-2 rounded-xl bg-[#100C2E] border border-white/15 text-xs font-semibold text-indigo-100 cursor-pointer">
              <input type="checkbox" checked={commFixed} onChange={(e) => setCommFixed(e.target.checked)} className="accent-[#8B5CF6]" />
              <span>{isAr ? 'موعد ثابت (ميتحركش)' : 'Fixed Commitment'}</span>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5">
              {DAY_NAMES_SAT_FRI.map((d) => {
                const selected = commDays.includes(d.idx);
                return (
                  <button
                    key={d.idx}
                    type="button"
                    onClick={() =>
                      setCommDays((prev) => (prev.includes(d.idx) ? prev.filter((x) => x !== d.idx) : [...prev, d.idx]))
                    }
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer ${
                      selected
                        ? 'bg-[#7C3AED] text-white border-[#7C3AED]'
                        : 'bg-[#100C2E] text-indigo-200 border-white/15'
                    }`}
                  >
                    {isAr ? d.ar : d.en}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={handleAddManualCommitment}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white text-xs font-bold cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{isAr ? 'إضافة للجدول' : 'Add Commitment'}</span>
            </button>
          </div>

          {/* Allowed study days & Available study windows */}
          <div className="pt-3 border-t border-white/10 space-y-3">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold text-cyan-200">
                  {isAr ? 'أيام المذاكرة المسموحة في الأسبوع:' : 'Allowed Study Days:'}
                </div>
                <div
                  className={`text-[11px] font-bold px-2.5 py-1 rounded-lg border tabular-nums ${
                    manualCapacity.fits
                      ? 'bg-emerald-500/15 text-emerald-200 border-emerald-400/30'
                      : 'bg-amber-500/15 text-amber-200 border-amber-400/30'
                  }`}
                >
                  {isAr
                    ? `السعة المتاحة: ${manualCapacity.availableMinutes} د · المهام: ${manualCapacity.requiredMinutes} د`
                    : `Capacity: ${manualCapacity.availableMinutes}m avail · ${manualCapacity.requiredMinutes}m planned`}
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {DAY_NAMES_SAT_FRI.map((d) => {
                  const selected = allowedStudyDays.includes(d.idx);
                  return (
                    <button
                      key={d.idx}
                      type="button"
                      onClick={() => toggleAllowedDay(d.idx)}
                      className={`px-3 py-1 rounded-xl text-xs font-bold border cursor-pointer ${
                        selected
                          ? 'bg-cyan-500/25 text-cyan-100 border-cyan-400/45'
                          : 'bg-[#100C2E] text-indigo-300/65 border-white/15'
                      }`}
                    >
                      {isAr ? d.ar : d.en}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="text-xs font-bold text-cyan-200">{isAr ? 'أوقات المذاكرة الفاضية المناسبة ليك:' : 'Preferred Available Study Windows:'}</div>
            <div className="flex flex-wrap items-center gap-2">
              {availWindows.map((w, i) => (
                <span key={i} className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/20 text-emerald-200 border border-emerald-400/35 text-xs font-semibold tabular-nums">
                  {w}
                  <button type="button" onClick={() => setAvailWindows((prev) => prev.filter((_, idx) => idx !== i))} className="hover:text-rose-300 cursor-pointer">×</button>
                </span>
              ))}
              <input
                type="text"
                value={newWindowInput}
                onChange={(e) => setNewWindowInput(e.target.value)}
                placeholder="16:00-19:00"
                className="w-28 px-2.5 py-1 text-xs bg-[#100C2E] border border-white/15 rounded-lg text-white tabular-nums"
              />
              <button
                type="button"
                onClick={() => {
                  if (/^\d{2}:\d{2}-\d{2}:\d{2}$/.test(newWindowInput.trim())) {
                    setAvailWindows((prev) => [...prev, newWindowInput.trim()]);
                  }
                }}
                className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-bold text-indigo-100 cursor-pointer"
              >
                + {isAr ? 'أضف فترة' : 'Add'}
              </button>
            </div>
          </div>

          {/* Added Commitments List */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-2">
            {manualCommitments.map((c, idx) => {
              const meta = getCategoryMeta(c.category);
              return (
                <div key={idx} className={`flex items-center justify-between p-2.5 rounded-xl border text-xs ${meta.pillBg} ${meta.pillBorder} ${meta.pillText}`}>
                  <div>
                    <div className="font-bold">{c.title}</div>
                    <div className="opacity-85 tabular-nums">
                      {isAr ? DAY_NAMES_SAT_FRI[c.dayOfWeek]?.ar : DAY_NAMES_SAT_FRI[c.dayOfWeek]?.en} · {c.startTime}–{c.endTime} · {c.isFixed ? (isAr ? 'ثابت' : 'Fixed') : (isAr ? 'مرن' : 'Flexible')}
                    </div>
                  </div>
                  <button type="button" onClick={() => setManualCommitments((prev) => prev.filter((_, i) => i !== idx))} className="p-1 cursor-pointer">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Tab 2: Subjects & Study / Homework Tasks */}
      {manualTab === 'tasks' && (
        <div className="bg-[#181343]/95 rounded-2xl border border-violet-300/25 p-5 space-y-5">
          <div>
            <h3 className="font-bold text-base text-white">{isAr ? 'المواد الدراسية' : 'Your Subjects'}</h3>
            <div className="flex flex-wrap items-center gap-2 mt-2">
              {manualSubjects.map((s, idx) => (
                <span key={idx} className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-violet-500/20 text-violet-100 border border-violet-400/35 text-xs font-bold">
                  {isAr ? s.nameAr : s.name}
                  <button type="button" onClick={() => setManualSubjects((prev) => prev.filter((_, i) => i !== idx))} className="hover:text-rose-300 cursor-pointer">×</button>
                </span>
              ))}
              <input
                type="text"
                value={newSubjInput}
                onChange={(e) => setNewSubjInput(e.target.value)}
                placeholder={isAr ? 'ضيف مادة جديدة...' : 'Add subject...'}
                className="px-3 py-1 text-xs bg-[#100C2E] border border-white/15 rounded-lg text-white placeholder:text-indigo-300/50"
              />
              <button type="button" onClick={handleAddSubject} className="px-3 py-1 rounded-lg bg-[#7C3AED] text-white text-xs font-bold cursor-pointer">
                + {isAr ? 'إضافة' : 'Add'}
              </button>
            </div>
          </div>

          <div className="pt-4 border-t border-white/10 space-y-3">
            <h3 className="font-bold text-base text-white">{isAr ? 'أضف مهمة مذاكرة أو واجب يومي' : 'Add Study Task or Homework'}</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <input
                type="text"
                value={taskTitle}
                onChange={(e) => setTaskTitle(e.target.value)}
                placeholder={isAr ? 'مثلاً: حل تمارين الفصل التاني' : 'e.g., Solve Chapter 2 Exercises'}
                className={inputCls}
              />
              <select value={taskSubj} onChange={(e) => setTaskSubj(e.target.value)} className={inputCls}>
                <option value="" className="bg-[#100C2E]">{isAr ? 'بدون مادة محددة' : 'General'}</option>
                {manualSubjects.map((s, idx) => (
                  <option key={idx} value={isAr ? s.nameAr : s.name} className="bg-[#100C2E]">
                    {isAr ? s.nameAr : s.name}
                  </option>
                ))}
              </select>
              <select value={taskCategory} onChange={(e) => setTaskCategory(e.target.value)} className={inputCls}>
                {['study', 'homework', 'review', 'exam_prep', 'family', 'entertainment', 'break'].map((cat) => (
                  <option key={cat} value={cat} className="bg-[#100C2E]">{isAr ? STUDY_CATEGORIES[cat].labelAr : STUDY_CATEGORIES[cat].labelEn}</option>
                ))}
              </select>
              <input type="date" value={taskDate} onChange={(e) => setTaskDate(e.target.value)} className={`${inputCls} tabular-nums`} />
              <div className="flex items-center gap-2">
                <input type="time" value={taskStart} onChange={(e) => setTaskStart(e.target.value)} className={`flex-1 ${inputCls} tabular-nums`} />
                <select value={taskDuration} onChange={(e) => setTaskDuration(Number(e.target.value))} className={`${inputCls} tabular-nums`}>
                  {[20, 30, 45, 60, 90, 120].map((m) => (
                    <option key={m} value={m} className="bg-[#100C2E]">{m} {isAr ? 'دقيقة' : 'min'}</option>
                  ))}
                </select>
              </div>
              <div className="flex items-center gap-2">
                <select value={taskPriority} onChange={(e) => setTaskPriority(e.target.value)} className={`flex-1 ${inputCls}`}>
                  <option value="high" className="bg-[#100C2E]">{isAr ? 'أولوية عالية' : 'High'}</option>
                  <option value="medium" className="bg-[#100C2E]">{isAr ? 'متوسطة' : 'Medium'}</option>
                  <option value="low" className="bg-[#100C2E]">{isAr ? 'عادية' : 'Low'}</option>
                </select>
                <input type="date" value={taskDeadline} onChange={(e) => setTaskDeadline(e.target.value)} title={isAr ? 'آخر موعد' : 'Deadline'} className="flex-1 px-2.5 py-2 text-xs bg-[#100C2E] border border-white/15 rounded-xl text-white tabular-nums" />
              </div>
            </div>
            <button type="button" onClick={handleAddManualTask} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#7C3AED] text-white text-xs font-bold cursor-pointer">
              <Plus className="w-4 h-4" />
              <span>{isAr ? 'إضافة المهمة للقائمة' : 'Add Task'}</span>
            </button>
          </div>

          {manualTasks.length > 0 && (
            <div className="space-y-2 pt-2">
              {manualTasks.map((t, idx) => (
                <div key={idx} className="flex items-center justify-between p-3 rounded-xl bg-[#100C2E] border border-white/10 text-xs">
                  <div>
                    <span className="font-bold text-white">{t.title}</span>
                    {t.subjectName && <span className="text-cyan-300 ms-2">({t.subjectName})</span>}
                    <div className="text-indigo-200/75 mt-0.5 tabular-nums">
                      {t.scheduledDate} · {t.startTime}–{t.endTime} · {t.durationMinutes} {isAr ? 'د' : 'm'}
                    </div>
                  </div>
                  <button type="button" onClick={() => setManualTasks((prev) => prev.filter((_, i) => i !== idx))} className="text-indigo-300 hover:text-rose-300 cursor-pointer">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Tab 3: Projects, Assignments & Exams */}
      {manualTab === 'projects' && (
        <div className="bg-[#181343]/95 rounded-2xl border border-violet-300/25 p-5 space-y-4">
          <div>
            <h3 className="font-bold text-base text-white">{isAr ? 'المشاريع، الأبحاث، والامتحانات الجاية' : 'Projects, Research & Upcoming Exams'}</h3>
            <p className="text-xs text-indigo-200/80">{isAr ? 'سجل كل تكليف أو امتحان بميعاد تسليمه عشان نتابعه منفصل عن المذاكرة اليومية.' : 'Keep long-term projects and exams tracked separately with deadlines.'}</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <input type="text" value={projTitle} onChange={(e) => setProjTitle(e.target.value)} placeholder={isAr ? 'مثلاً: مشروع العلوم أو امتحان الفيزياء' : 'e.g., Science Project or Physics Midterm'} className={inputCls} />
            <select value={projType} onChange={(e) => setProjType(e.target.value)} className={inputCls}>
              <option value="project" className="bg-[#100C2E]">{isAr ? 'مشروع' : 'Project'}</option>
              <option value="assignment" className="bg-[#100C2E]">{isAr ? 'تكليف / واجب كبير' : 'Assignment'}</option>
              <option value="research" className="bg-[#100C2E]">{isAr ? 'بحث' : 'Research'}</option>
              <option value="presentation" className="bg-[#100C2E]">{isAr ? 'عرض تقديمي' : 'Presentation'}</option>
              <option value="exam" className="bg-[#100C2E]">{isAr ? 'امتحان قادم' : 'Upcoming Exam'}</option>
            </select>
            <select value={projSubj} onChange={(e) => setProjSubj(e.target.value)} className={inputCls}>
              <option value="" className="bg-[#100C2E]">{isAr ? 'عام' : 'General'}</option>
              {manualSubjects.map((s, idx) => (
                <option key={idx} value={isAr ? s.nameAr : s.name} className="bg-[#100C2E]">
                  {isAr ? s.nameAr : s.name}
                </option>
              ))}
            </select>
            <input type="date" value={projDeadline} onChange={(e) => setProjDeadline(e.target.value)} className={`${inputCls} tabular-nums`} />
            <select value={projPriority} onChange={(e) => setProjPriority(e.target.value)} className={inputCls}>
              <option value="high" className="bg-[#100C2E]">{isAr ? 'أولوية عالية' : 'High'}</option>
              <option value="medium" className="bg-[#100C2E]">{isAr ? 'متوسطة' : 'Medium'}</option>
              <option value="low" className="bg-[#100C2E]">{isAr ? 'عادية' : 'Low'}</option>
            </select>
            <select value={projMinutes} onChange={(e) => setProjMinutes(Number(e.target.value))} className={inputCls}>
              {[60, 90, 120, 180, 240].map((m) => (
                <option key={m} value={m} className="bg-[#100C2E]">{isAr ? `يحتاج ${m} دقيقة تقريباً` : `Est. ${m} mins`}</option>
              ))}
            </select>
          </div>
          <button type="button" onClick={handleAddManualProject} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#7C3AED] text-white text-xs font-bold cursor-pointer">
            <Plus className="w-4 h-4" />
            <span>{isAr ? 'إضافة المشروع / الامتحان' : 'Add Project / Exam'}</span>
          </button>

          {manualProjects.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
              {manualProjects.map((p, idx) => (
                <div key={idx} className="p-3 rounded-xl bg-amber-500/15 border border-amber-400/35 flex items-center justify-between text-xs">
                  <div>
                    <div className="font-bold text-white">{p.title}</div>
                    <div className="text-amber-200/85 tabular-nums">{isAr ? 'الموعد:' : 'Due:'} {p.deadline} {p.subjectName ? `· ${p.subjectName}` : ''}</div>
                  </div>
                  <button type="button" onClick={() => setManualProjects((prev) => prev.filter((_, i) => i !== idx))} className="text-indigo-200 hover:text-rose-300 cursor-pointer">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Tab 4: Final Weekly Review (Sat - Fri) */}
      {manualTab === 'review' && (
        <div className="bg-[#181343]/95 rounded-2xl border border-violet-300/25 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-bold text-base text-white">
              {isAr ? 'نظرة سريعة على أسبوعك (السبت ← الجمعة)' : 'Weekly Overview (Saturday – Friday)'}
            </h3>
            <span
              className={`text-xs font-bold px-3 py-1 rounded-full border tabular-nums ${
                manualCapacity.fits
                  ? 'bg-emerald-500/15 text-emerald-200 border-emerald-400/35'
                  : 'bg-amber-500/15 text-amber-200 border-amber-400/35'
              }`}
            >
              {isAr
                ? `المتاح: ${manualCapacity.availableMinutes} د (${allowedStudyDays.length} أيام) · المطلوب: ${manualCapacity.requiredMinutes} د`
                : `${manualCapacity.availableMinutes}m avail (${allowedStudyDays.length} days) · ${manualCapacity.requiredMinutes}m planned`}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2.5">
            {weekDaysMap.map((day) => {
              const dayComms = manualCommitments.filter((c) => c.dayOfWeek === day.dayIndex);
              const dayT = manualTasks.filter((t) => t.scheduledDate === day.date);
              return (
                <div key={day.date} className="rounded-xl bg-[#100C2E] border border-white/10 p-2.5 space-y-1.5 min-h-[130px]">
                  <div className="text-center border-b border-white/10 pb-1">
                    <div className="text-xs font-extrabold text-white">{isAr ? day.dayNameAr : day.dayNameEn}</div>
                    <div className="text-[11px] text-indigo-200/75 tabular-nums">{day.dayNum}</div>
                  </div>
                  {dayComms.map((c, idx) => (
                    <div key={`c-${idx}`} className="px-2 py-1 rounded bg-indigo-500/20 border border-indigo-400/35 text-[10px] text-indigo-100">
                      <div className="font-bold truncate">{c.title}</div>
                      <div className="tabular-nums">{c.startTime}–{c.endTime}</div>
                    </div>
                  ))}
                  {dayT.map((t, idx) => (
                    <div key={`t-${idx}`} className="px-2 py-1 rounded bg-violet-500/20 border border-violet-400/35 text-[10px] text-violet-100">
                      <div className="font-bold truncate">{t.title}</div>
                      <div className="tabular-nums">{t.startTime}–{t.endTime}</div>
                    </div>
                  ))}
                  {dayComms.length === 0 && dayT.length === 0 && (
                    <div className="text-[10px] text-indigo-300/60 text-center py-4">{isAr ? 'فاضي' : 'Open'}</div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
