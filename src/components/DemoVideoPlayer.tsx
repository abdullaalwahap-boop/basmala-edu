import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
  BookOpen,
  CalendarClock,
  Layers,
  Users,
  Mic,
  MicOff,
} from 'lucide-react';
import { Language } from '../types';

interface DemoVideoPlayerProps {
  lang: Language;
  autoPlay?: boolean;
}

interface Chapter {
  id: number;
  start: number;
  end: number;
  icon: React.ComponentType<{ className?: string }>;
  titleEn: string;
  titleAr: string;
  captionEn: string;
  captionAr: string;
  tagEn: string;
  tagAr: string;
}

const CHAPTERS: Chapter[] = [
  {
    id: 0,
    start: 0,
    end: 4.0,
    icon: BookOpen,
    tagEn: '01 · SmartEdu Experience',
    tagAr: '٠١ · تجربة SmartEdu',
    titleEn: 'Your Personalized AI Learning Companion',
    titleAr: 'رفيقك الشخصي للتعلّم بالذكاء الاصطناعي',
    captionEn: 'Explore, learn, and achieve with an intuitive bilingual interface built for clarity.',
    captionAr: 'واجهة ثنائية اللغة مصممة للوضوح والتركيز والتحفيز منذ اللحظة الأولى.',
  },
  {
    id: 1,
    start: 4.0,
    end: 8.0,
    icon: Layers,
    tagEn: '02 · My Materials',
    tagAr: '٠٢ · المواد الدراسية',
    titleEn: 'Organize Lectures, PDFs & Instant Summaries',
    titleAr: 'تنظيم المحاضرات والملفات والتلخيص الفوري',
    captionEn: 'Upload study files and immediately extract summaries, flashcards, and key concepts.',
    captionAr: 'ارفع ملفاتك ومحاضراتك لتحصل فوراً على ملخصات وبطاقات مراجعة ذكية.',
  },
  {
    id: 2,
    start: 8.0,
    end: 12.0,
    icon: CalendarClock,
    tagEn: '03 · My Study Plan',
    tagAr: '٠٣ · خطة المذاكرة',
    titleEn: 'AI Adaptive Study Schedule & Weekly Tasks',
    titleAr: 'جدول مذاكرة ذكي يتكيّف مع امتحاناتك',
    captionEn: 'Turn messy deadlines into realistic daily blocks synced with your calendar.',
    captionAr: 'حوّل مواعيد الامتحانات إلى خطة يومية واقعية ومنظمة.',
  },
  {
    id: 3,
    start: 12.0,
    end: 24.0,
    icon: Users,
    tagEn: '04 · AI, Quests & Reports',
    tagAr: '٠٤ · الذكاء والرحلة والتقارير',
    titleEn: 'Interactive AI Voice, Quests & Readiness Analytics',
    titleAr: 'التفاعل الصوتي، المهام التحفيزية، وتقارير الإنجاز',
    captionEn: 'Combine live AI voice explanations, Smart Quests XP, and exam readiness analytics.',
    captionAr: 'ادمج الشرح الصوتي بالذكاء الاصطناعي مع نقاط الإنجاز ومؤشر الجاهزية للامتحان.',
  },
];

function formatSec(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const DemoVideoPlayer: React.FC<DemoVideoPlayerProps> = ({ lang, autoPlay = true }) => {
  const isAr = lang === 'ar';
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [isPlaying, setIsPlaying] = useState<boolean>(autoPlay);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [voiceNarration, setVoiceNarration] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(24.06);
  const lastSpokenChapterRef = useRef<number>(-1);

  const activeChapter = useMemo(() => {
    const found = CHAPTERS.find((c) => currentTime >= c.start && currentTime < c.end);
    return found || CHAPTERS[CHAPTERS.length - 1];
  }, [currentTime]);

  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return;
    if (autoPlay) {
      vid.play().catch(() => {
        // Browsers may block autoplay with sound; fallback to muted autoplay
        vid.muted = true;
        setIsMuted(true);
        vid.play().catch(() => setIsPlaying(false));
      });
    }
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, [autoPlay]);

  useEffect(() => {
    if (!voiceNarration || !isPlaying) {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      if (!voiceNarration) lastSpokenChapterRef.current = -1;
      return;
    }

    if (lastSpokenChapterRef.current !== activeChapter.id) {
      lastSpokenChapterRef.current = activeChapter.id;
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        const text = isAr
          ? `${activeChapter.titleAr}. ${activeChapter.captionAr}`
          : `${activeChapter.titleEn}. ${activeChapter.captionEn}`;
        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = isAr ? 'ar-EG' : 'en-US';
        utter.rate = 1.02;
        window.speechSynthesis.speak(utter);
      }
    }
  }, [activeChapter, isAr, isPlaying, voiceNarration]);

  const togglePlay = () => {
    const vid = videoRef.current;
    if (!vid) return;
    if (vid.paused) {
      vid.play().then(() => setIsPlaying(true)).catch(() => {});
    } else {
      vid.pause();
      setIsPlaying(false);
    }
  };

  const toggleMute = () => {
    const vid = videoRef.current;
    if (!vid) return;
    vid.muted = !vid.muted;
    setIsMuted(vid.muted);
  };

  const handleRestart = () => {
    const vid = videoRef.current;
    if (!vid) return;
    lastSpokenChapterRef.current = -1;
    vid.currentTime = 0;
    setCurrentTime(0);
    vid.play().then(() => setIsPlaying(true)).catch(() => {});
  };

  const seekTo = (sec: number) => {
    const vid = videoRef.current;
    if (!vid) return;
    lastSpokenChapterRef.current = -1;
    vid.currentTime = sec;
    setCurrentTime(sec);
    if (vid.paused) {
      vid.play().then(() => setIsPlaying(true)).catch(() => {});
    }
  };

  const progressPct = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;

  return (
    <div className="space-y-4">
      {/* Main 16:9 Cosmic Video Stage */}
      <div className="relative rounded-2xl overflow-hidden bg-[#0D0A2B] border border-[#2D2468] shadow-xl group">
        <div className="relative aspect-video w-full bg-[#0D0A2B]">
          <video
            ref={videoRef}
            src="/assets/smartedu-demo.mp4"
            className="w-full h-full object-cover"
            playsInline
            preload="metadata"
            onClick={togglePlay}
            onLoadedMetadata={(e) => {
              const d = e.currentTarget.duration;
              if (Number.isFinite(d) && d > 0) setDuration(d);
            }}
            onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
            onPlay={() => setIsPlaying(true)}
            onPause={() => setIsPlaying(false)}
            onEnded={() => {
              setIsPlaying(false);
              lastSpokenChapterRef.current = -1;
            }}
          />

          {/* Subtle gradient scrim for crisp bilingual subtitle readability */}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-36 bg-gradient-to-t from-[#090720]/95 via-[#090720]/65 to-transparent" />

          {/* Top Chapter Indicator & Voiceover Toggle */}
          <div className="absolute top-3 inset-x-3 flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-[#120E36]/85 backdrop-blur-md border border-white/15 text-[11px] font-semibold text-violet-200">
              <span>{isAr ? activeChapter.tagAr : activeChapter.tagEn}</span>
            </div>

            <button
              type="button"
              onClick={() => setVoiceNarration((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md backdrop-blur-md border text-[11px] font-semibold transition-colors cursor-pointer ${
                voiceNarration
                  ? 'bg-violet-600/90 border-violet-400 text-white'
                  : 'bg-[#120E36]/85 border-white/15 text-slate-200 hover:bg-[#1E1752]'
              }`}
            >
              {voiceNarration ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
              <span>{isAr ? (voiceNarration ? 'تعليق صوتي مفعل' : 'تفعيل التعليق الصوتي') : voiceNarration ? 'Voiceover On' : 'Voiceover'}</span>
            </button>
          </div>

          {/* Center Play Button Overlay when paused */}
          {!isPlaying && (
            <button
              type="button"
              onClick={togglePlay}
              aria-label={isAr ? 'تشغيل الفيديو' : 'Play Demo Video'}
              className="absolute inset-0 m-auto w-14 h-14 rounded-full bg-violet-600/95 hover:bg-violet-500 text-white flex items-center justify-center shadow-2xl shadow-violet-950/60 border border-white/30 transition-transform hover:scale-105 cursor-pointer"
            >
              <Play className="w-6 h-6 fill-current ms-0.5" />
            </button>
          )}

          {/* Live Synchronized Bilingual Subtitle Overlay */}
          <div className="pointer-events-none absolute inset-x-4 bottom-12 text-center sm:text-start">
            <div className="inline-block max-w-2xl rounded-xl bg-[#0D0A2B]/80 backdrop-blur-md border border-white/15 px-3.5 py-2 shadow-lg">
              <div className="text-xs sm:text-sm font-bold text-white leading-snug">
                {isAr ? activeChapter.titleAr : activeChapter.titleEn}
              </div>
              <div className="text-[11px] sm:text-xs text-slate-200 mt-0.5 leading-relaxed">
                {isAr ? activeChapter.captionAr : activeChapter.captionEn}
              </div>
            </div>
          </div>

          {/* Bottom Playback Control Bar */}
          <div className="absolute inset-x-0 bottom-0 px-3 py-2 bg-[#090720]/90 backdrop-blur-md border-t border-white/10 flex items-center gap-3">
            <button
              type="button"
              onClick={togglePlay}
              className="p-1 text-white hover:text-violet-300 cursor-pointer"
              aria-label={isPlaying ? 'Pause' : 'Play'}
            >
              {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 fill-current" />}
            </button>

            <button
              type="button"
              onClick={handleRestart}
              className="p-1 text-slate-300 hover:text-white cursor-pointer"
              aria-label="Restart"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>

            {/* Scrubber Track (always LTR time progression) */}
            <div
              dir="ltr"
              role="slider"
              aria-valuemin={0}
              aria-valuemax={Math.round(duration)}
              aria-valuenow={Math.round(currentTime)}
              tabIndex={0}
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
                seekTo(ratio * duration);
              }}
              className="flex-1 h-2 bg-white/15 rounded-full overflow-hidden cursor-pointer relative"
            >
              <div
                className="h-full bg-gradient-to-r from-violet-500 to-cyan-400 rounded-full transition-[width] duration-100"
                style={{ width: `${progressPct}%` }}
              />
            </div>

            <span dir="ltr" className="text-[11px] font-mono text-slate-300 tabular-nums shrink-0">
              {formatSec(currentTime)} / {formatSec(duration)}
            </span>

            <button
              type="button"
              onClick={toggleMute}
              className="p-1 text-slate-300 hover:text-white cursor-pointer"
              aria-label={isMuted ? 'Unmute' : 'Mute'}
            >
              {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </div>

      {/* Interactive Chapter Switcher Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {CHAPTERS.map((chap) => {
          const Icon = chap.icon;
          const active = activeChapter.id === chap.id;
          return (
            <button
              key={chap.id}
              type="button"
              onClick={() => seekTo(chap.start)}
              className={`text-start p-2.5 rounded-xl border transition-all cursor-pointer ${
                active
                  ? 'bg-[#F5F3FF] border-[#7C3AED] shadow-sm'
                  : 'bg-[#F6F7FB] border-slate-200/80 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center gap-1.5 mb-1">
                <Icon className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-[#7C3AED]' : 'text-slate-500'}`} />
                <span className={`text-[10px] font-bold truncate ${active ? 'text-[#7C3AED]' : 'text-slate-500'}`}>
                  {isAr ? chap.tagAr : chap.tagEn}
                </span>
              </div>
              <div className="text-xs font-semibold text-[#1A1B4B] leading-tight line-clamp-2">
                {isAr ? chap.titleAr : chap.titleEn}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};
