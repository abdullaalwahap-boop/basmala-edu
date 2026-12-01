import React, { useState } from 'react';
import { Atom, Camera, Cpu, FlaskConical, GitBranch, Globe, Headphones, Menu, Mic, ShieldAlert, Sparkles } from 'lucide-react';
import { DashboardSnapshot, Language, NavSection } from '../types';
import { FeynmanStudioTab } from './smart-lab/FeynmanStudioTab';
import { StemSimulationsTab } from './smart-lab/StemSimulationsTab';
import { OralExaminerTab } from './smart-lab/OralExaminerTab';
import { AudioStudioTab } from './smart-lab/AudioStudioTab';
import { SnapSolveTab } from './smart-lab/SnapSolveTab';
import { ExamRescueTab } from './smart-lab/ExamRescueTab';
import { InteractiveMindMapPanel } from './creative/InteractiveMindMapPanel';
import { AppliedTechLabPanel } from './applied-tech/AppliedTechLabPanel';
import { LAB_HEADLINE } from './applied-tech/SpecialtyLabs';
import { SoundControlsPill } from './SoundControlsPill';
import { playSfx } from '../utils/soundEngine';

interface SmartLabViewProps {
  lang: Language;
  snapshot: DashboardSnapshot;
  onToggleLang: () => void;
  onOpenMobileMenu: () => void;
  onNavigate: (nav: NavSection) => void;
  onRefreshSnapshot: (next: DashboardSnapshot) => void;
}

export const SmartLabView: React.FC<SmartLabViewProps> = ({
  lang,
  snapshot,
  onToggleLang,
  onOpenMobileMenu,
  onRefreshSnapshot,
}) => {
  const isAr = lang === 'ar';
  const isAppliedTech = snapshot.profile.system_code === 'applied_tech';
  const [activeTab, setActiveTab] = useState<'snap' | 'rescue' | 'oral' | 'podcast' | 'feynman' | 'simulations' | 'mindmaps' | 'circuits'>(isAppliedTech ? 'circuits' : 'snap');

  return (
    <div
      className="min-h-screen w-full text-white relative overflow-x-clip"
      style={{
        background:
          'radial-gradient(960px 440px at 82% 8%, rgba(6, 182, 212, 0.22), transparent), radial-gradient(660px 440px at 14% 78%, rgba(124, 58, 237, 0.24), transparent), linear-gradient(155deg, #0D0A2B 0%, #191348 48%, #100C33 100%)',
      }}
    >
      <div className="relative z-10 max-w-[1380px] mx-auto px-3.5 sm:px-6 py-4 space-y-5">
        <header className="flex items-center justify-between gap-2 sm:gap-4 pb-3 border-b border-white/10">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
            <button
              type="button"
              onClick={onOpenMobileMenu}
              className="sm:hidden p-2 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl bg-white/10 text-white cursor-pointer shrink-0"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-[#06B6D4] to-[#7C3AED] flex items-center justify-center shadow-[0_0_20px_rgba(6,182,212,0.45)] shrink-0">
              <FlaskConical className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <h1 className="font-display text-lg sm:text-2xl font-extrabold text-white truncate">
                {isAr ? 'المختبر الذكي التفاعلي' : 'Smart Learning Lab'}
              </h1>
              <p className="hidden sm:block text-xs text-indigo-200/85 truncate">
                {isAr
                  ? 'ماسح الصور والحل الفوري + منقذ ليلة الامتحان + المُمتحِن الصوتي + استوديو فاينمان والمحاكاة'
                  : 'Snap & Solve Camera + Exam Night Rescue + AI Oral Examiner + Feynman & STEM Lab'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <SoundControlsPill lang={lang} />
            <button
              type="button"
              onClick={onToggleLang}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 min-h-[40px] rounded-full bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold text-indigo-100 cursor-pointer shrink-0 whitespace-nowrap"
            >
              <Globe className="w-3.5 h-3.5 text-cyan-300" />
              <span className="hidden sm:inline">{isAr ? 'English' : 'العربية'}</span>
              <span className="sm:hidden">{isAr ? 'EN' : 'AR'}</span>
            </button>
          </div>
        </header>

        {/* Quick Start Recommendation Strip */}
        <div className="rounded-2xl bg-[#16113D]/90 border border-cyan-400/25 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-cyan-100">
          <span className="font-bold">
            {isAppliedTech
              ? isAr
                ? LAB_HEADLINE[snapshot.profile.specialty === 'other' || !snapshot.profile.specialty ? 'programming_ai' : snapshot.profile.specialty] || LAB_HEADLINE.programming_ai
                : 'Recommended path: Circuits & Code Lab → Mind Maps → Oral Examiner'
              : isAr
              ? 'ابدأ من هنا (ثانوية عامة): صوّر مسألة ← راجع في منقذ ليلة الامتحان ← اختبر نفسك بالصوت أو فاينمان'
              : 'Recommended path: Snap & Solve → Exam Rescue → AI Oral Examiner / Feynman'}
          </span>
        </div>

        {/* Segmented Lab Switcher */}
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5 p-1.5 rounded-2xl bg-[#16113D] border border-violet-300/20 w-full">
          <button
            type="button"
            onClick={() => {
              playSfx('select');
              setActiveTab('snap');
            }}
            className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] rounded-xl text-xs font-extrabold whitespace-nowrap cursor-pointer transition-all ${
              activeTab === 'snap'
                ? 'bg-gradient-to-r from-[#06B6D4] to-[#3B82F6] text-white shadow-md'
                : 'text-indigo-200 hover:text-white'
            }`}
          >
            <Camera className="w-4 h-4 shrink-0" />
            <span>{isAr ? 'ماسح الصور والحل' : 'Snap & Solve'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              playSfx('select');
              setActiveTab('rescue');
            }}
            className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] rounded-xl text-xs font-extrabold whitespace-nowrap cursor-pointer transition-all ${
              activeTab === 'rescue'
                ? 'bg-gradient-to-r from-[#F59E0B] to-[#EF4444] text-white shadow-md'
                : 'text-indigo-200 hover:text-white'
            }`}
          >
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>{isAr ? 'منقذ ليلة الامتحان' : 'Exam Rescue'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              playSfx('select');
              setActiveTab('oral');
            }}
            className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] rounded-xl text-xs font-extrabold whitespace-nowrap cursor-pointer transition-all ${
              activeTab === 'oral'
                ? 'bg-gradient-to-r from-[#EC4899] to-[#8B5CF6] text-white shadow-md'
                : 'text-indigo-200 hover:text-white'
            }`}
          >
            <Mic className="w-4 h-4 shrink-0" />
            <span>{isAr ? 'المُمتحِن الصوتي المباشر' : 'AI Oral Examiner'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              playSfx('select');
              setActiveTab('podcast');
            }}
            className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] rounded-xl text-xs font-extrabold whitespace-nowrap cursor-pointer transition-all ${
              activeTab === 'podcast'
                ? 'bg-gradient-to-r from-[#06B6D4] to-[#7C3AED] text-white shadow-md'
                : 'text-indigo-200 hover:text-white'
            }`}
          >
            <Headphones className="w-4 h-4 shrink-0" />
            <span>{isAr ? 'بودكاست وحكاية الدرس' : 'Podcast & Story Studio'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              playSfx('select');
              setActiveTab('feynman');
            }}
            className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] rounded-xl text-xs font-extrabold whitespace-nowrap cursor-pointer transition-all ${
              activeTab === 'feynman'
                ? 'bg-gradient-to-r from-[#7C3AED] to-[#6366F1] text-white shadow-md'
                : 'text-indigo-200 hover:text-white'
            }`}
          >
            <Sparkles className="w-4 h-4 shrink-0" />
            <span>{isAr ? 'استوديو فاينمان للشرح' : 'Feynman Explain Studio'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              playSfx('select');
              setActiveTab('mindmaps');
            }}
            className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] rounded-xl text-xs font-extrabold whitespace-nowrap cursor-pointer transition-all ${
              activeTab === 'mindmaps'
                ? 'bg-gradient-to-r from-[#EC4899] to-[#8B5CF6] text-white shadow-md'
                : 'text-indigo-200 hover:text-white'
            }`}
          >
            <GitBranch className="w-4 h-4 shrink-0" />
            <span>{isAr ? 'الخرائط الذهنية التفاعلية' : 'Visual Mind Maps'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              playSfx('select');
              setActiveTab('simulations');
            }}
            className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] rounded-xl text-xs font-extrabold whitespace-nowrap cursor-pointer transition-all ${
              activeTab === 'simulations'
                ? 'bg-gradient-to-r from-[#06B6D4] to-[#6366F1] text-white shadow-md'
                : 'text-indigo-200 hover:text-white'
            }`}
          >
            <Atom className="w-4 h-4 shrink-0" />
            <span>{isAr ? 'مختبر المحاكاة التفاعلي' : 'Interactive STEM Lab'}</span>
          </button>

          {isAppliedTech && (
          <button
            type="button"
            onClick={() => {
              playSfx('select');
              setActiveTab('circuits');
            }}
            className={`order-first flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] rounded-xl text-xs font-extrabold whitespace-nowrap cursor-pointer transition-all ${
              activeTab === 'circuits'
                ? 'bg-gradient-to-r from-[#06B6D4] to-[#10B981] text-white shadow-md'
                : 'text-indigo-200 hover:text-white'
            }`}
          >
            <Cpu className="w-4 h-4 shrink-0" />
            <span>{isAr ? 'مختبر تخصصك' : 'My Specialty Lab'}</span>
          </button>
          )}
        </div>

        {activeTab === 'snap' ? (
          <SnapSolveTab
            lang={lang}
            subjects={snapshot.subjects}
            onRefreshSnapshot={onRefreshSnapshot}
          />
        ) : activeTab === 'rescue' ? (
          <ExamRescueTab
            lang={lang}
            subjects={snapshot.subjects}
            onRefreshSnapshot={onRefreshSnapshot}
          />
        ) : activeTab === 'oral' ? (
          <OralExaminerTab
            lang={lang}
            subjects={snapshot.subjects}
            onRefreshSnapshot={onRefreshSnapshot}
          />
        ) : activeTab === 'podcast' ? (
          <AudioStudioTab
            lang={lang}
            subjects={snapshot.subjects}
            onRefreshSnapshot={onRefreshSnapshot}
          />
        ) : activeTab === 'feynman' ? (
          <FeynmanStudioTab
            lang={lang}
            subjects={snapshot.subjects}
            onRefreshSnapshot={onRefreshSnapshot}
          />
        ) : activeTab === 'mindmaps' ? (
          <InteractiveMindMapPanel
            lang={lang}
            subjects={snapshot.subjects}
            onRefreshSnapshot={onRefreshSnapshot}
          />
        ) : activeTab === 'circuits' ? (
          <AppliedTechLabPanel
            lang={lang}
            group={snapshot.profile.specialty || 'programming_ai'}
            onRefreshSnapshot={onRefreshSnapshot}
          />
        ) : (
          <StemSimulationsTab lang={lang} subjects={snapshot.subjects} />
        )}
      </div>
    </div>
  );
};
