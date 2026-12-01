import { LegalLinks } from './LegalPage';
import React, { useEffect, useState } from 'react';
import { DemoVideoPlayer } from './DemoVideoPlayer';
import { StoryDemoWalkthrough } from './StoryDemoWalkthrough';
import { PWAInstallButton } from './PWAInstallButton';
import { OfflineIndicator } from './OfflineIndicator';
import landingWorldHero from '../assets/images/landing_world_hq_1794604118656.jpg';
import {
  ArrowLeft,
  ArrowRight,
  Bot,
  ChevronDown,
  Gift,
  Globe,
  LogIn,
  Play,
  Rocket,
  Sparkles,
  Star,
  Trophy,
  X,
} from 'lucide-react';
import { Language } from '../types';
import { getTranslations } from '../i18n/translations';
import { SmartEduLogo } from './Logo';

interface LandingPageProps {
  lang: Language;
  onToggleLang: () => void;
  onNavigateAuth: (mode: 'signup' | 'login') => void;
}

export const LandingPage: React.FC<LandingPageProps> = ({
  lang,
  onToggleLang,
  onNavigateAuth,
}) => {
  const t = getTranslations(lang);
  const isAr = lang === 'ar';
  const [demoModalOpen, setDemoModalOpen] = useState(false);
  const [demoMode, setDemoMode] = useState<'story' | 'video'>('story');
  const [videoAvailable, setVideoAvailable] = useState(false);
  useEffect(() => {
    fetch('/assets/smartedu-demo.mp4', { method: 'HEAD' })
      .then((r) => setVideoAvailable(r.ok && (r.headers.get('content-type') || '').startsWith('video')))
      .catch(() => setVideoAvailable(false));
  }, []);
  const [branding, setBranding] = useState<{
    appName: string;
    creatorName: string;
    creatorRole: string;
    shareTitle: string;
  } | null>(null);
  const ArrowIcon = isAr ? ArrowLeft : ArrowRight;

  useEffect(() => {
    let active = true;
    fetch('/api/public/branding')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data?.branding) return;
        setBranding(data.branding);
        if (data.branding.shareTitle) {
          document.title = data.branding.shareTitle;
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const heroPills = isAr
    ? [
        { icon: Star, color: 'text-amber-500 bg-amber-100', title: 'المغامرة الذكية', sub: 'تعلّم ممتع بمراحل' },
        { icon: Bot, color: 'text-violet-600 bg-violet-100', title: 'المساعد الذكي', sub: 'رفيقك في المذاكرة' },
        { icon: Trophy, color: 'text-amber-600 bg-yellow-100', title: 'تابع تقدمك', sub: 'وصل لأعلى مستوى' },
        { icon: Gift, color: 'text-indigo-600 bg-indigo-100', title: 'اكسب مكافآت', sub: 'نقاط وأوسمة حقيقية' },
      ]
    : [
        { icon: Star, color: 'text-amber-500 bg-amber-100', title: 'Smart Quests', sub: 'Fun Learning' },
        { icon: Bot, color: 'text-violet-600 bg-violet-100', title: 'AI Assistant', sub: 'Your Study Buddy' },
        { icon: Trophy, color: 'text-amber-600 bg-yellow-100', title: 'Track Progress', sub: 'Reach Higher' },
        { icon: Gift, color: 'text-indigo-600 bg-indigo-100', title: 'Earn Rewards', sub: '& Achievements' },
      ];

  return (
    <div
      dir={isAr ? 'rtl' : 'ltr'}
      className="min-h-screen flex flex-col bg-[#E7E6FE] text-[#17153B] relative overflow-hidden"
    >
      {/* Full-Viewport Illustrated Hero World */}
      <section className="relative flex-1 min-h-screen flex flex-col justify-between overflow-hidden">
        {/* Background Pixar-style 3D Illustration */}
        <img
          src={landingWorldHero}
          alt={isAr ? 'عالم سمارت إيديو التفاعلي للمذاكرة' : 'SmartEdu magical learning world'}
          decoding="async"
          fetchPriority="high"
          className="absolute inset-0 w-full h-full object-cover object-center rtl:-scale-x-100 select-none pointer-events-none"
        />

        {/* Light Left/Start Soft Scrim for sharp typography without dimming the castle & boy */}
        <div
          aria-hidden="true"
          className={`absolute inset-0 pointer-events-none ${
            isAr
              ? 'bg-gradient-to-l from-[#E7E6FE]/90 via-[#E7E6FE]/38 via-45% to-transparent'
              : 'bg-gradient-to-r from-[#E7E6FE]/90 via-[#E7E6FE]/38 via-45% to-transparent'
          }`}
        />

        {/* Top Header — Logo & Language Switcher Only */}
        <header className="relative z-20 max-w-7xl w-full mx-auto px-4 sm:px-8 pt-5 pb-2 flex items-center justify-between gap-4">
          <div className="shrink-0">
            <SmartEduLogo variant="dark" label={branding?.appName || 'SmartEdu'} />
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton lang={lang} variant="light" />
            <button
              type="button"
              onClick={onToggleLang}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white/85 hover:bg-white border border-white text-xs font-bold text-[#1E1B4B] shadow-sm transition-colors whitespace-nowrap cursor-pointer backdrop-blur-none"
            >
              <Globe className="w-3.5 h-3.5 text-violet-600" />
              <span>{isAr ? 'English' : 'العربية'}</span>
              <ChevronDown className="w-3 h-3 text-slate-400" />
            </button>
          </div>
        </header>

        {/* Hero Foreground Copy */}
        <div className="relative z-10 max-w-7xl w-full mx-auto px-4 sm:px-8 py-6 flex-1 flex flex-col justify-center">
          <div className="max-w-xl space-y-5">
            <h1 className="font-display text-4xl sm:text-5xl lg:text-[56px] font-black text-[#1A164A] leading-[1.12] tracking-tight">
              {isAr ? (
                <>
                  <span className="block">رحلتك التعليمية</span>
                  <span className="relative inline-block text-[#7C3AED]">
                    تبدأ من هنا!
                    <svg
                      className="mt-1 w-full h-3 text-amber-400"
                      viewBox="0 0 220 14"
                      fill="none"
                      aria-hidden="true"
                    >
                      <path
                        d="M3 10C62 2.5 148 2.5 217 8.5"
                        stroke="currentColor"
                        strokeWidth="4.5"
                        strokeLinecap="round"
                      />
                    </svg>
                  </span>
                </>
              ) : (
                <>
                  <span className="block">Your learning</span>
                  <span className="block">
                    journey{' '}
                    <span className="relative inline-block text-[#7C3AED]">
                      starts here!
                      <svg
                        className="mt-0.5 w-full h-3 text-amber-400"
                        viewBox="0 0 220 14"
                        fill="none"
                        aria-hidden="true"
                      >
                        <path
                          d="M3 10C62 2.5 148 2.5 217 8.5"
                          stroke="currentColor"
                          strokeWidth="4.5"
                          strokeLinecap="round"
                        />
                      </svg>
                    </span>
                  </span>
                </>
              )}
            </h1>

            <p className="font-display text-lg sm:text-xl font-extrabold text-[#1E1B4B]">
              {isAr ? 'استكشف. تعلّم. حقق أهدافك.' : 'Explore. Learn. Achieve.'}
            </p>

            <p className="text-sm sm:text-[15px] font-medium text-[#2E266D] leading-relaxed border-s-4 border-[#7C3AED] ps-3.5 max-w-md">
              {t.hero.subheadline}
            </p>

            <div className="inline-flex flex-col items-stretch sm:items-center gap-2.5 pt-1">
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => onNavigateAuth('signup')}
                  className="inline-flex items-center justify-center gap-2 px-6 py-3 min-h-[46px] rounded-full bg-gradient-to-r from-[#7C3AED] to-[#6366F1] hover:brightness-110 text-white text-sm font-extrabold shadow-[0_10px_25px_rgba(124,58,237,0.42)] transition-all cursor-pointer whitespace-nowrap"
                >
                  <Rocket className="w-4 h-4" />
                  <span>{t.hero.primaryCta}</span>
                  <ArrowIcon className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={() => onNavigateAuth('login')}
                  className="inline-flex items-center justify-center gap-2 px-6 py-3 min-h-[46px] rounded-full bg-white/92 hover:bg-white border border-violet-200 text-[#1E1B4B] text-sm font-extrabold shadow-sm transition-all cursor-pointer whitespace-nowrap"
                >
                  <LogIn className="w-4 h-4 text-violet-600" />
                  <span>{t.hero.secondaryCta}</span>
                </button>
              </div>

              <div className="flex items-center justify-center gap-3 text-xs font-bold text-[#524B85]">
                <span className="h-px w-8 bg-violet-300/60" />
                <span>{isAr ? 'أو' : 'or'}</span>
                <span className="h-px w-8 bg-violet-300/60" />
              </div>

              <button
                type="button"
                onClick={() => setDemoModalOpen(true)}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-white/88 hover:bg-white border border-white text-xs sm:text-sm font-bold text-[#2E266D] shadow-sm transition-all cursor-pointer backdrop-blur-none self-center"
              >
                <span className="w-5 h-5 rounded-full bg-violet-600 text-white flex items-center justify-center">
                  <Play className="w-2.5 h-2.5 fill-white ms-0.5" />
                </span>
                <span>{t.hero.demoCta}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Bottom Floating Frosted Highlight Pill Strip */}
        <div className="relative z-10 max-w-4xl w-full mx-auto px-4 sm:px-8 pb-6">
          <div className="rounded-3xl sm:rounded-full bg-white/85 backdrop-blur-none border border-white shadow-[0_14px_35px_rgba(46,38,109,0.14)] px-5 py-3 grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            {heroPills.map((pill) => {
              const Icon = pill.icon;
              return (
                <div key={pill.title} className="flex items-center gap-2.5">
                  <div className={`w-9 h-9 rounded-2xl ${pill.color} flex items-center justify-center shrink-0`}>
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold text-[#1A164A] truncate">{pill.title}</div>
                    <div className="text-[11px] text-[#524B85] truncate">{pill.sub}</div>
                  </div>
                </div>
              );
            })}
          </div>

          {branding?.creatorName && (
            <div className="mt-3 text-center">
              <span className="inline-flex flex-wrap items-center justify-center gap-1.5 px-3.5 py-1 rounded-full bg-white/75 border border-white text-[11px] font-bold text-[#2E266D] shadow-sm">
                <span>{isAr ? `إعداد وتطوير: ${branding.creatorName}` : `Created by ${branding.creatorName}`}</span>
                {branding.creatorRole && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#524B85] font-semibold">{branding.creatorRole}</span>
                  </>
                )}
              </span>
            </div>
          )}
        </div>
      </section>

      {/* Interactive Watch Demo Modal (90s Bilingual Story + 24s Video) */}
      {demoModalOpen && (
        <div className="fixed inset-0 z-50 bg-[#0D0A2B]/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white border border-violet-200 rounded-3xl max-w-4xl w-full p-5 sm:p-6 shadow-2xl my-auto">
            <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
              <div>
                <h3 className="font-display text-lg sm:text-xl font-extrabold text-[#1A164A]">
                  {demoMode === 'story'
                    ? isAr
                      ? 'رحلة SmartEdu في ٩٠ ثانية (عربي وإنجليزي)'
                      : 'SmartEdu 90-Second Guided Story (AR & EN)'
                    : isAr
                    ? 'شاهد شرح SmartEdu في ٢٤ ثانية'
                    : 'Watch How SmartEdu Works in 24 Seconds'}
                </h3>
                <p className="text-xs text-[#524B85] mt-0.5">{t.slogan}</p>
              </div>

              <div className="flex items-center gap-2">
                <div className="inline-flex items-center p-1 rounded-full bg-slate-100 border border-slate-200">
                  <button
                    type="button"
                    onClick={() => setDemoMode('story')}
                    className={`px-3 py-1 rounded-full text-xs font-extrabold cursor-pointer transition-colors ${
                      demoMode === 'story' ? 'bg-violet-600 text-white shadow-sm' : 'text-slate-600 hover:text-[#1E1B4B]'
                    }`}
                  >
                    {isAr ? 'قصة ٩٠ث التفاعلية' : '90s Guided Story'}
                  </button>
                  {videoAvailable && (
                  <button
                    type="button"
                    onClick={() => setDemoMode('video')}
                    className={`px-3 py-1 rounded-full text-xs font-extrabold cursor-pointer transition-colors ${
                      demoMode === 'video' ? 'bg-violet-600 text-white shadow-sm' : 'text-slate-600 hover:text-[#1E1B4B]'
                    }`}
                  >
                    {isAr ? 'فيديو ٢٤ث' : '24s Video'}
                  </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setDemoModalOpen(false)}
                  className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 cursor-pointer"
                  aria-label="Close"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="mb-5">
              {demoMode === 'story' ? (
                <StoryDemoWalkthrough initialLang={lang} />
              ) : (
                <DemoVideoPlayer lang={lang} autoPlay />
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200">
              <span className="text-xs text-slate-500">
                {demoMode === 'story'
                  ? isAr
                    ? 'اضغط على أي خطوة للتنقل أو بدّل اللغة بين العربية والإنجليزية.'
                    : 'Click any act below to jump or toggle Arabic/English narration.'
                  : isAr
                  ? 'اضغط على أي مرحلة أسفل الفيديو للانتقال إليها مباشرة.'
                  : 'Click any chapter card below the player to jump directly to it.'}
              </span>
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setDemoModalOpen(false);
                    onNavigateAuth('login');
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-[#1E1B4B] bg-slate-100 hover:bg-slate-200 rounded-full cursor-pointer"
                >
                  <LogIn className="w-3.5 h-3.5 text-violet-600" />
                  <span>{t.hero.secondaryCta}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDemoModalOpen(false);
                    onNavigateAuth('signup');
                  }}
                  className="inline-flex items-center gap-2 px-5 py-2 text-xs font-extrabold text-white bg-gradient-to-r from-[#7C3AED] to-[#6366F1] rounded-full cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{t.hero.primaryCta}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      <footer className="py-6 text-center text-slate-400">
        <LegalLinks lang={lang === 'ar' ? 'ar' : 'en'} />
      </footer>
      <OfflineIndicator lang={lang} />
    </div>
  );
};
