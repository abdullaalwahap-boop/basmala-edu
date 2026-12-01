import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Award,
  BarChart3,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  FileText,
  Globe,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { Language, NavSection } from '../types';
import { playSfx, playAiVoice, stopAiVoice } from '../utils/soundEngine';

interface StoryDemoWalkthroughProps {
  initialLang: Language;
  onTrySection?: (nav: NavSection) => void;
}

interface StoryAct {
  id: number;
  startSec: number;
  endSec: number;
  targetNav?: NavSection;
  badgeEn: string;
  badgeAr: string;
  titleEn: string;
  titleAr: string;
  storyEn: string;
  storyAr: string;
  scriptEn: string;
  scriptAr: string;
  highlightsEn: string[];
  highlightsAr: string[];
  accentGrad: string;
  icon: React.ComponentType<{ className?: string }>;
}

const STORY_ACTS: StoryAct[] = [
  {
    id: 0,
    startSec: 0,
    endSec: 15,
    badgeEn: 'Act 1 · 00:00 – 00:15 · The Problem',
    badgeAr: 'المشهد ١ · ٠٠:٠٠ – ٠٠:١٥ · المشكلة',
    titleEn: 'Scattered Files, Overwhelm & Random Studying',
    titleAr: 'تشتّت الطالب والمذاكرة العشوائية قبل الامتحان',
    storyEn:
      'Before exams, students drown in messy PDFs, notes, and deadlines—studying randomly without knowing what actually matters or whether they are truly ready.',
    storyAr:
      'قبل الامتحانات، الطالب بيغرق وسط ملفات PDF متفرقة وملاحظات عشوائية، وبيذاكر بدون خطة واضحة أو معرفة حقيقية بمستوى جاهزيته.',
    scriptEn:
      '"Every student knows this panic: dozens of scattered PDFs, zero structure, and hours wasted studying the wrong topics."',
    scriptAr:
      '«كل طالب مرّ باللحظة دي: ملفات محاضرات متفرقة، توتر قبل الامتحان، وساعات مذاكرة ضايعة من غير ترتيب ولا تركيز.»',
    highlightsEn: ['Dozens of unsorted slides', 'No adaptive priority', 'Zero feedback on weak areas'],
    highlightsAr: ['ملفات ومحاضرات مبعثرة', 'غياب الأولويات والجدولة', 'عدم معرفة نقاط الضعف'],
    accentGrad: 'from-rose-500 to-amber-500',
    icon: AlertTriangle,
  },
  {
    id: 1,
    startSec: 15,
    endSec: 35,
    targetNav: 'materials',
    badgeEn: 'Act 2 · 00:15 – 00:35 · Add Material',
    badgeAr: 'المشهد ٢ · ٠٠:١٥ – ٠٠:٣٥ · إضافة المادة',
    titleEn: 'Upload Once — Instant AI Summary & Key Concepts',
    titleAr: 'ارفع مادتك في ثانية — ملخص ذكي ومفاهيم جاهزة فوراً',
    storyEn:
      'Drop any lecture, PDF, or study note into SmartEdu. Within seconds it builds structured summaries, key terms, and flashcards ready to study.',
    storyAr:
      'ارفع أي ملف محاضرة أو ملخص على SmartEdu، وفوراً الذكاء الاصطناعي بينظّمه في ملخص مركز، مفاهيم أساسية، وبطاقات مراجعة جاهزة.',
    scriptEn:
      '"Watch: one click to add a study material, and SmartEdu turns raw pages into clear, structured concepts."',
    scriptAr:
      '«شوفوا هنا: برفع مادة واحدة بس، المنصة بتحول الصفحات الطويلة لملخص منظم ومفاهيم أساسية في ثواني.»',
    highlightsEn: ['PDF, notes & text support', 'Auto bilingual summaries', '1-click flashcards & quiz prep'],
    highlightsAr: ['دعم الملفات والملخصات', 'تلخيص فوري بالعربي والإنجليزي', 'تحويل مباشر لبطاقات واختبار'],
    accentGrad: 'from-violet-600 to-indigo-600',
    icon: BookOpen,
  },
  {
    id: 2,
    startSec: 35,
    endSec: 55,
    targetNav: 'study-plan',
    badgeEn: 'Act 3 · 00:35 – 00:55 · Plan & Quiz',
    badgeAr: 'المشهد ٣ · ٠٠:٣٥ – ٠٠:٥٥ · خطة مذاكرة أو كويز',
    titleEn: 'Adaptive Study Plan + Instant Practice Quiz',
    titleAr: 'خطة مذاكرة متكيفة + كويز فوري على نقاط ضعفك',
    storyEn:
      'SmartEdu schedules realistic daily tasks around your exams and generates targeted quizzes that immediately spot mistakes and reinforce mastery.',
    storyAr:
      'المنصة بتبني جدول مذاكرة يومي واقعي حسب مواعيد امتحاناتك، وبتولّد اختبارات تفاعلية تقيس فهمك وتصحّح أخطاءك لحظياً.',
    scriptEn:
      '"Instead of guessing what to do next, the student gets an adaptive plan and an instant quiz from their own material."',
    scriptAr:
      '«بدل العشوائية، الطالب بيستلم خطة يومية واضحة وكويز ذكي مبني على مادته الفعلية عشان يثبّت المعلومة.»',
    highlightsEn: ['Daily time-blocked tasks', 'Calendar (.ics) sync', 'Targeted practice quizzes'],
    highlightsAr: ['مهام يومية مرنة وواقعية', 'تصدير للتقويم بضغطة واحدة', 'اختبارات مركّزة وتصحيح فوري'],
    accentGrad: 'from-cyan-500 to-blue-600',
    icon: CalendarClock,
  },
  {
    id: 3,
    startSec: 55,
    endSec: 75,
    targetNav: 'smart-lab',
    badgeEn: 'Act 4 · 00:55 – 01:15 · Interactive Voice',
    badgeAr: 'المشهد ٤ · ٠٠:٥٥ – ٠١:١٥ · التفاعل الصوتي',
    titleEn: 'AI Voice Explanation & Interactive Tactile Sound',
    titleAr: 'صوت الذكاء الاصطناعي والتفاعل الصوتي التحفيزي',
    storyEn:
      'Every explanation, notification, and achievement comes alive with clear Arabic & English AI voice narration and crisp responsive sound cues.',
    storyAr:
      'كل شرح من المساعد الذكي، وكل إشعار أو إنجاز بينبض بالحياة مع نطق صوتي واضح بالعربي والإنجليزي وتأثيرات صوتية تفاعلية محفّزة.',
    scriptEn:
      '"Studying stops feeling silent and lonely—the AI speaks explanations aloud and responds with rewarding audio feedback."',
    scriptAr:
      '«المذاكرة مابقتش صامتة ومملة: الذكاء الاصطناعي بيشرح بالصوت بالعربي والإنجليزي، وكل خطوة ناجحة ليها تفاعل صوتي يحمسك.»',
    highlightsEn: ['Bilingual AI voice readout', 'Interactive click & reward SFX', 'Ambient focus soundscapes'],
    highlightsAr: ['نطق ذكي للشرح والإشعارات', 'أصوات تفاعلية لكل خطوة وإنجاز', 'أصوات تركيز محيطية'],
    accentGrad: 'from-fuchsia-600 to-violet-600',
    icon: Volume2,
  },
  {
    id: 4,
    startSec: 75,
    endSec: 90,
    targetNav: 'reports',
    badgeEn: 'Act 5 · 01:15 – 01:30 · Achievements & Reports',
    badgeAr: 'المشهد ٥ · ٠١:١٥ – ٠١:٣٠ · الإنجاز والتقارير',
    titleEn: 'Real Progress, Mastery XP & Exam Readiness Proof',
    titleAr: 'شاشة الإنجاز والتقارير: مؤشر جاهزيتك بالأرقام',
    storyEn:
      'Students finish with visible proof: weekly accuracy charts, XP streaks, Quest milestones, and an Exam Readiness Coach that confirms they are ready.',
    storyAr:
      'وفي النهاية، الطالب بيشوف نتايجه بعينه: رسوم بيانية لتطور الدرجات، نقاط الخبرة والسلسلة اليومية، ومؤشر جاهزية واضح قبل اللجنة والامتحان.',
    scriptEn:
      '"From scattered chaos to measurable mastery in 90 seconds—ready for exams, and ready to win."',
    scriptAr:
      '«من تشتّت كامل إلى جاهزية مقاسة بالأرقام في ٩٠ ثانية — الطالب مستعد للامتحان، والمنصة جاهزة للمنافسة.»',
    highlightsEn: ['Accuracy & progress charts', 'XP levels & daily streak', 'Exam readiness readiness score'],
    highlightsAr: ['تقارير دقة وتقدم أسبوعية', 'نقاط خبرة وسلسلة إنجاز يومية', 'مؤشر جاهزية للامتحان'],
    accentGrad: 'from-emerald-500 to-teal-600',
    icon: BarChart3,
  },
];

const TOTAL_SECONDS = 90;

function formatTimer(sec: number): string {
  const s = Math.max(0, Math.min(TOTAL_SECONDS, Math.floor(sec)));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export const StoryDemoWalkthrough: React.FC<StoryDemoWalkthroughProps> = ({
  initialLang,
  onTrySection,
}) => {
  const [demoLang, setDemoLang] = useState<Language>(initialLang);
  const [elapsed, setElapsed] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [voiceOn, setVoiceOn] = useState<boolean>(false);
  const [showScript, setShowScript] = useState<boolean>(true);
  const [quizChoice, setQuizChoice] = useState<'a' | 'b' | null>(null);
  const lastSpokenActRef = useRef<number>(-1);

  const isAr = demoLang === 'ar';

  useEffect(() => {
    setDemoLang(initialLang);
  }, [initialLang]);

  const activeAct = useMemo(() => {
    const found = STORY_ACTS.find((act) => elapsed >= act.startSec && elapsed < act.endSec);
    return found || STORY_ACTS[STORY_ACTS.length - 1];
  }, [elapsed]);

  // 90-second timer tick
  useEffect(() => {
    if (!isPlaying) return;
    const timer = window.setInterval(() => {
      setElapsed((prev) => {
        if (prev + 0.5 >= TOTAL_SECONDS) {
          setIsPlaying(false);
          playSfx('xp');
          return TOTAL_SECONDS;
        }
        return prev + 0.5;
      });
    }, 500);
    return () => window.clearInterval(timer);
  }, [isPlaying]);

  // Voice narration per act when enabled
  useEffect(() => {
    if (!voiceOn) {
      lastSpokenActRef.current = -1;
      stopAiVoice();
      return;
    }
    if (lastSpokenActRef.current === activeAct.id) return;
    lastSpokenActRef.current = activeAct.id;
    const text = isAr
      ? `${activeAct.titleAr}. ${activeAct.storyAr}`
      : `${activeAct.titleEn}. ${activeAct.storyEn}`;
    playAiVoice(text, demoLang, { id: `story-act-${activeAct.id}`, force: true }).catch(() => {});
  }, [activeAct, voiceOn, isAr, demoLang]);

  useEffect(() => {
    return () => {
      stopAiVoice();
    };
  }, []);

  const jumpToAct = (act: StoryAct) => {
    playSfx('tap');
    lastSpokenActRef.current = -1;
    setElapsed(act.startSec + 0.1);
    setIsPlaying(true);
  };

  const togglePlay = () => {
    playSfx('tap');
    if (elapsed >= TOTAL_SECONDS) {
      lastSpokenActRef.current = -1;
      setElapsed(0);
      setIsPlaying(true);
      return;
    }
    setIsPlaying((p) => !p);
  };

  const restartStory = () => {
    playSfx('tap');
    lastSpokenActRef.current = -1;
    setElapsed(0);
    setIsPlaying(true);
  };

  const toggleVoice = () => {
    playSfx('tap');
    setVoiceOn((v) => {
      if (v) stopAiVoice();
      return !v;
    });
  };

  const ActIcon = activeAct.icon;
  const pct = Math.min(100, Math.round((elapsed / TOTAL_SECONDS) * 100));
  const DirArrow = isAr ? ArrowLeft : ArrowRight;

  return (
    <div dir={isAr ? 'rtl' : 'ltr'} className="space-y-4">
      {/* Top Toolbar: Bilingual Switch + Voice + Timer */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#14103B] text-white px-4 py-2.5 border border-violet-300/25">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-violet-500/25 border border-violet-300/35 text-[11px] font-extrabold text-cyan-200">
            <Sparkles className="w-3.5 h-3.5 text-amber-300" />
            <span>{isAr ? 'قصة العرض التفاعلي · ٩٠ ثانية' : '90-Second Guided Story Pitch'}</span>
          </span>
          <span className="font-mono text-xs font-bold text-indigo-200 tabular-nums">
            {formatTimer(elapsed)} / 01:30
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              playSfx('tap');
              lastSpokenActRef.current = -1;
              setDemoLang((prev) => (prev === 'ar' ? 'en' : 'ar'));
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 border border-white/20 text-[11px] font-bold text-white cursor-pointer"
          >
            <Globe className="w-3.5 h-3.5 text-cyan-300" />
            <span>{isAr ? 'Switch to English' : 'التبديل للعربية'}</span>
          </button>

          <button
            type="button"
            onClick={toggleVoice}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-bold border cursor-pointer transition-colors ${
              voiceOn
                ? 'bg-emerald-500/25 border-emerald-300/50 text-emerald-200'
                : 'bg-white/10 hover:bg-white/20 border-white/20 text-indigo-100'
            }`}
          >
            {voiceOn ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            <span>{voiceOn ? (isAr ? 'السرد الصوتي شغال' : 'Voice Narration On') : isAr ? 'تفعيل السرد الصوتي' : 'Voice Narration'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowScript((s) => !s)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 border border-white/20 text-[11px] font-bold text-amber-200 cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>{isAr ? 'نص المذيع' : 'Pitch Script'}</span>
          </button>
        </div>
      </div>

      {/* Main Animated Story Stage */}
      <div className="rounded-3xl bg-gradient-to-br from-[#161142] via-[#211A5E] to-[#110D35] border border-violet-300/25 p-5 sm:p-6 text-white shadow-xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 border border-white/20 text-[11px] font-extrabold text-amber-200">
            <ActIcon className="w-3.5 h-3.5" />
            <span>{isAr ? activeAct.badgeAr : activeAct.badgeEn}</span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={togglePlay}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-gradient-to-r from-[#7C3AED] to-[#6366F1] hover:brightness-110 text-xs font-extrabold text-white cursor-pointer"
            >
              {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span>
                {isPlaying
                  ? isAr
                    ? 'إيقاف مؤقت'
                    : 'Pause'
                  : elapsed >= TOTAL_SECONDS
                  ? isAr
                    ? 'إعادة من البداية'
                    : 'Replay'
                  : isAr
                  ? 'تشغيل'
                  : 'Play'}
              </span>
            </button>
            <button
              type="button"
              onClick={restartStory}
              className="p-2 rounded-full bg-white/10 hover:bg-white/20 text-indigo-100 cursor-pointer"
              aria-label={isAr ? 'إعادة' : 'Restart'}
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Visual Split Card: Story + Interactive Visual Mockup */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
          <div className="md:col-span-7 space-y-3">
            <h4 className="font-display text-lg sm:text-xl font-black text-white leading-snug">
              {isAr ? activeAct.titleAr : activeAct.titleEn}
            </h4>
            <p className="text-xs sm:text-sm text-indigo-100/90 leading-relaxed">
              {isAr ? activeAct.storyAr : activeAct.storyEn}
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
              {(isAr ? activeAct.highlightsAr : activeAct.highlightsEn).map((item, idx) => (
                <div
                  key={idx}
                  className="rounded-xl bg-white/10 border border-white/15 px-3 py-2 text-[11px] font-bold text-indigo-50 flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                  <span>{item}</span>
                </div>
              ))}
            </div>

            {onTrySection && activeAct.targetNav && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => {
                    playSfx('success');
                    onTrySection(activeAct.targetNav!);
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-amber-400 hover:bg-amber-300 text-[#1E1B4B] text-xs font-extrabold shadow cursor-pointer"
                >
                  <span>{isAr ? 'افتح هذه الشاشة لايف أمام اللجنة' : 'Open This Live Screen'}</span>
                  <DirArrow className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          <div className="md:col-span-5">
            <div className={`rounded-2xl bg-gradient-to-br ${activeAct.accentGrad} p-3.5 shadow-lg border border-white/25 space-y-2.5`}>
              {/* Real SmartEdu Screen Preview */}
              <div className="relative aspect-[16/10] w-full rounded-xl overflow-hidden border border-white/30 bg-[#120E36] shadow-inner">
                <img
                  src={
                    activeAct.id === 0
                      ? '/assets/demo/step_1_overview.png'
                      : activeAct.id === 1
                      ? '/assets/demo/step_2_materials.png'
                      : activeAct.id === 2
                      ? '/assets/demo/step_3_planner.png'
                      : activeAct.id === 3
                      ? '/assets/demo/step_4_quizzes.png'
                      : '/assets/demo/step_5_progress.png'
                  }
                  alt={isAr ? activeAct.titleAr : activeAct.titleEn}
                  decoding="async"
                  className="w-full h-full object-cover"
                />
                <span className="absolute top-2 start-2 px-2 py-0.5 rounded-full bg-[#120E36]/85 border border-white/20 text-[10px] font-extrabold text-white">
                  {isAr ? `الخطوة ${activeAct.id + 1} من ٥` : `Step ${activeAct.id + 1} / 5`}
                </span>
              </div>

              <div className="rounded-xl bg-[#120E36]/55 border border-white/20 p-3 space-y-2 text-xs">
                {activeAct.id === 0 && (
                  <>
                    <div className="flex items-center justify-between text-white font-bold">
                      <span>{isAr ? 'قبل SmartEdu: تشتّت' : 'Before SmartEdu: Chaos'}</span>
                      <span className="font-mono text-rose-200">14 PDFs</span>
                    </div>
                    <p className="text-[11px] text-white/90">
                      {isAr ? 'مذاكرة عشوائية ← تتحول لرحلة واضحة في خطوة واحدة' : 'Scattered notes → structured plan in 1 click'}
                    </p>
                  </>
                )}
                {activeAct.id === 1 && (
                  <>
                    <div className="flex items-center justify-between font-bold">
                      <span>Cell_Structure.pdf</span>
                      <span className="px-2 py-0.5 rounded-full bg-emerald-400/30 text-[10px] text-emerald-100">
                        {isAr ? 'تم التلخيص' : 'Summarized'}
                      </span>
                    </div>
                    <p className="text-[11px] text-white/90">
                      {isAr ? '٨ مفاهيم أساسية + ١٢ بطاقة مراجعة جاهزة فوراً' : '8 core concepts + 12 flashcards extracted'}
                    </p>
                  </>
                )}
                {activeAct.id === 2 && (
                  <div className="space-y-1.5">
                    <div className="font-bold text-white">
                      {isAr ? 'جرّب كويز سريع (اضغط للإجابة):' : 'Interactive Mini-Quiz (Click to test):'}
                    </div>
                    <div className="text-[11px] text-indigo-100">
                      {isAr ? 'ما هي وظيفة الميتوكوندريا؟' : 'What is the powerhouse of the cell?'}
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setQuizChoice('a');
                          playSfx('correct');
                        }}
                        className={`px-2 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer border transition-colors ${
                          quizChoice === 'a'
                            ? 'bg-emerald-500 text-white border-emerald-200'
                            : 'bg-white/15 hover:bg-white/25 text-white border-white/20'
                        }`}
                      >
                        {isAr ? 'إنتاج الطاقة ATP ✓' : 'ATP Energy ✓'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setQuizChoice('b');
                          playSfx('wrong');
                        }}
                        className={`px-2 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer border transition-colors ${
                          quizChoice === 'b'
                            ? 'bg-rose-500 text-white border-rose-200'
                            : 'bg-white/15 hover:bg-white/25 text-white border-white/20'
                        }`}
                      >
                        {isAr ? 'تخزين الكلوروفيل' : 'Store Chlorophyll'}
                      </button>
                    </div>
                  </div>
                )}
                {activeAct.id === 3 && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between font-bold">
                      <span>{isAr ? 'اختبر صوت الذكاء الاصطناعي لايف:' : 'Test AI Voice Live:'}</span>
                      <Volume2 className="w-4 h-4 text-cyan-200" />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        playSfx('aiReady');
                        const sample = isAr
                          ? 'أهلاً بك في سمارت إيديو! أنا جاهز أشرح لك أي درس بصوت واضح وممتع.'
                          : 'Welcome to SmartEdu! I am ready to explain any lesson clearly in voice.';
                        playAiVoice(sample, demoLang, { id: 'judge-live-voice-sample', force: true }).catch(() => {});
                      }}
                      className="w-full py-1.5 px-3 rounded-lg bg-white text-[#1E1B4B] hover:bg-amber-200 text-[11px] font-extrabold cursor-pointer flex items-center justify-center gap-1.5"
                    >
                      <Volume2 className="w-3.5 h-3.5 text-violet-700" />
                      <span>{isAr ? 'اضغط لسماع المساعد الصوتي الآن' : 'Click to Hear AI Voice Sample'}</span>
                    </button>
                  </div>
                )}
                {activeAct.id === 4 && (
                  <>
                    <div className="flex items-center justify-between font-bold">
                      <span>{isAr ? 'مؤشر الجاهزية للامتحان' : 'Exam Readiness Score'}</span>
                      <span className="inline-flex items-center gap-1 font-mono text-amber-200">
                        <Award className="w-3.5 h-3.5" /> 92% · +350 XP
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-black/30 overflow-hidden">
                      <div className="h-full w-11/12 bg-emerald-300 rounded-full" />
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* 90-second Progress Track */}
        <div className="space-y-1.5">
          <div className="h-2 w-full rounded-full bg-white/15 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-cyan-400 via-violet-400 to-amber-300 transition-all duration-300"
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>
      </div>

      {/* Presenter Script Box (Bilingual Cue Card) */}
      {showScript && (
        <div className="rounded-2xl bg-amber-50 border border-amber-200 px-4 py-3 text-[#1E1B4B] space-y-1">
          <div className="text-[11px] font-extrabold text-amber-900 uppercase tracking-wide">
            {isAr ? 'ما تقوله للمحكمين في هذا المشهد:' : 'Live Presenter Cue (Say This):'}
          </div>
          <p className="text-xs sm:text-sm font-bold text-[#2E266D]">
            {isAr ? activeAct.scriptAr : activeAct.scriptEn}
          </p>
        </div>
      )}

      {/* 5 Clickable Story Chapters */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
        {STORY_ACTS.map((act) => {
          const isCurrent = act.id === activeAct.id;
          const Icon = act.icon;
          return (
            <button
              key={act.id}
              type="button"
              onClick={() => jumpToAct(act)}
              className={`text-start p-2.5 rounded-2xl border transition-all cursor-pointer ${
                isCurrent
                  ? 'bg-violet-600 text-white border-violet-500 shadow-md'
                  : 'bg-slate-50 hover:bg-violet-50 text-[#1E1B4B] border-slate-200'
              }`}
            >
              <div className="flex items-center justify-between mb-1">
                <Icon className={`w-4 h-4 ${isCurrent ? 'text-amber-300' : 'text-violet-600'}`} />
                <span className={`font-mono text-[10px] font-bold ${isCurrent ? 'text-indigo-100' : 'text-slate-400'}`}>
                  {formatTimer(act.startSec)}
                </span>
              </div>
              <div className="text-[11px] font-extrabold leading-tight line-clamp-2">
                {isAr ? act.titleAr : act.titleEn}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};
