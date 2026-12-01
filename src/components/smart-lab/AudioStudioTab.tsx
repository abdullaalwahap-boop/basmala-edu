import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpenText,
  Headphones,
  Loader2,
  Music2,
  Pause,
  Play,
  Radio,
  Sparkles,
  Trash2,
  Volume2,
} from 'lucide-react';
import { apiRequest, getLocalizedError } from '../../api';
import { DashboardSnapshot, Language, SubjectItem } from '../../types';
import {
  cancelPodcastDialogue,
  playAiVoice,
  playPodcastDialogue,
  playSfx,
  stopAiVoice,
} from '../../utils/soundEngine';

interface AudioStudioTabProps {
  lang: Language;
  subjects: SubjectItem[];
  onRefreshSnapshot: (next: DashboardSnapshot) => void;
}

interface AudioEpisode {
  id: number;
  subjectId: number | null;
  topic: string;
  style: 'podcast' | 'story' | 'rhythm';
  lang: Language;
  title: string;
  lines: Array<{ speaker: string; text: string }>;
  createdAt?: string;
}

export const AudioStudioTab: React.FC<AudioStudioTabProps> = ({
  lang,
  subjects,
  onRefreshSnapshot,
}) => {
  const isAr = lang === 'ar';
  const [topic, setTopic] = useState('');
  const [subjectId, setSubjectId] = useState<string>('');
  const [style, setStyle] = useState<'podcast' | 'story' | 'rhythm'>('podcast');
  const [generating, setGenerating] = useState(false);
  const [episodes, setEpisodes] = useState<AudioEpisode[]>([]);
  const [activeEpisode, setActiveEpisode] = useState<AudioEpisode | null>(null);
  const [playingLineIdx, setPlayingLineIdx] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const playingAllRef = useRef<boolean>(false);

  useEffect(() => {
    apiRequest<{ episodes: AudioEpisode[] }>('/api/creative/audio-studio')
      .then((res) => {
        const list = res.episodes || [];
        setEpisodes(list);
        if (list.length > 0) setActiveEpisode(list[0]);
      })
      .catch((err) => {
        setErrorMsg(getLocalizedError(err, lang));
      });
    return () => {
      playingAllRef.current = false;
      cancelPodcastDialogue();
    };
  }, [lang]);

  const handleGenerate = async () => {
    if (topic.trim().length < 2) return;
    playingAllRef.current = false;
    stopAiVoice();
    setPlayingLineIdx(null);
    setErrorMsg(null);
    setGenerating(true);
    playSfx('aiSend');
    try {
      const res = await apiRequest<{
        episode: AudioEpisode;
        snapshot: DashboardSnapshot;
      }>('/api/creative/audio-studio/generate', {
        method: 'POST',
        body: JSON.stringify({
          topic: topic.trim(),
          subjectId: subjectId ? Number(subjectId) : null,
          style,
          lang,
        }),
      });
      setEpisodes((prev) => [res.episode, ...prev]);
      setActiveEpisode(res.episode);
      onRefreshSnapshot(res.snapshot);
      playSfx('xp');
    } catch (err) {
      setErrorMsg(getLocalizedError(err, lang));
      playSfx('error');
    } finally {
      setGenerating(false);
    }
  };

  const handlePlayEpisode = async (ep: AudioEpisode) => {
    if (playingAllRef.current && activeEpisode?.id === ep.id) {
      playingAllRef.current = false;
      cancelPodcastDialogue();
      setPlayingLineIdx(null);
      playSfx('tap');
      return;
    }

    setActiveEpisode(ep);
    setErrorMsg(null);
    playingAllRef.current = true;
    playSfx('success');

    try {
      if (ep.style === 'podcast' && ep.lines.length >= 2) {
        await playPodcastDialogue(ep.lines, ep.lang || lang, {
          id: `podcast-ep-${ep.id}`,
          onLineChange: (idx) => setPlayingLineIdx(idx),
        });
      } else {
        for (let i = 0; i < ep.lines.length; i++) {
          if (!playingAllRef.current) break;
          setPlayingLineIdx(i);
          const line = ep.lines[i];
          await playAiVoice(line.text, ep.lang || lang, {
            id: `podcast-ep-${ep.id}-line-${i}`,
            force: true,
            waitForEnd: true,
          }).catch(() => {});
          await new Promise((r) => window.setTimeout(r, 150));
        }
      }
    } finally {
      playingAllRef.current = false;
      setPlayingLineIdx(null);
    }
  };

  const handleDelete = async (id: number) => {
    setErrorMsg(null);
    playSfx('delete');
    try {
      await apiRequest(`/api/creative/audio-studio/${id}`, { method: 'DELETE' });
      setEpisodes((prev) => prev.filter((e) => e.id !== id));
      if (activeEpisode?.id === id) {
        playingAllRef.current = false;
        cancelPodcastDialogue();
        setPlayingLineIdx(null);
        setActiveEpisode(null);
      }
    } catch (err) {
      setErrorMsg(getLocalizedError(err, lang));
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Studio Creator + Player (8 cols) */}
      <div className="lg:col-span-8 space-y-4">
        <div className="rounded-3xl bg-[#16113D] border border-violet-300/25 p-5 sm:p-6 space-y-4 shadow-xl">
          <div>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-cyan-500/20 border border-cyan-300/35 text-[11px] font-extrabold text-cyan-200 mb-2">
              <Headphones className="w-3.5 h-3.5" />
              <span>{isAr ? 'استوديو الإبداع الصوتي' : 'Creative Audio & Story Studio'}</span>
            </span>
            <h2 className="font-display text-lg sm:text-xl font-black text-white">
              {isAr ? 'حوّل أي درس إلى بودكاست أو حكاية لا تُنسى' : 'Turn Any Lesson into a Podcast, Story, or Recall Rhythm'}
            </h2>
            <p className="text-xs text-indigo-200/85 mt-1">
              {isAr
                ? 'اختَر صيغة إبداعية، واسمع الشرح كحوار مشوق بين مذيعين أو قصة خيالية أو إيقاع سريع للمراجعة قبل الامتحان.'
                : 'Pick a creative format and listen to a 2-host podcast, vivid story metaphor, or rapid memory chant.'}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {[
              {
                id: 'podcast' as const,
                icon: Radio,
                labelAr: 'بودكاست ثنائي شيّق',
                labelEn: '2-Host Student Podcast',
                subAr: 'حوار بين سارة وآدم',
                subEn: 'Lively Sara & Adam talk',
              },
              {
                id: 'story' as const,
                icon: BookOpenText,
                labelAr: 'حكاية تشبيهية مبتكرة',
                labelEn: 'Memorable Story Metaphor',
                subAr: 'مشهد خيالي يثبّت الفهم',
                subEn: 'Turn theory into story',
              },
              {
                id: 'rhythm' as const,
                icon: Music2,
                labelAr: 'إيقاع سريع للحفظ',
                labelEn: 'Rapid Recall Rhythm',
                subAr: 'أسطر قصيرة للتركيز السريع',
                subEn: 'Catchy 30-sec memory hooks',
              },
            ].map((item) => {
              const Icon = item.icon;
              const selected = style === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setStyle(item.id);
                    playSfx('select');
                  }}
                  className={`text-start rounded-2xl p-3 border transition-all cursor-pointer ${
                    selected
                      ? 'bg-gradient-to-br from-violet-600/85 to-indigo-600/85 border-cyan-300/60 shadow-lg'
                      : 'bg-white/5 hover:bg-white/10 border-white/15'
                  }`}
                >
                  <Icon className={`w-4 h-4 mb-1.5 ${selected ? 'text-amber-300' : 'text-cyan-300'}`} />
                  <div className="text-xs font-extrabold text-white">{isAr ? item.labelAr : item.labelEn}</div>
                  <div className="text-[11px] text-indigo-200/80">{isAr ? item.subAr : item.subEn}</div>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
            <input
              type="text"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder={isAr ? 'اكتب موضوع الدرس (مثلاً: الثقوب السوداء / دورة الماء)...' : 'Enter lesson topic (e.g., Black Holes / Water Cycle)...'}
              className="sm:col-span-6 rounded-xl bg-[#0D0A2B] border border-white/15 px-3.5 py-2.5 text-xs text-white placeholder:text-indigo-200/50 focus:outline-none focus:border-cyan-400"
            />
            <select
              value={subjectId}
              onChange={(e) => setSubjectId(e.target.value)}
              className="sm:col-span-3 rounded-xl bg-[#0D0A2B] border border-white/15 px-3 py-2.5 text-xs text-white focus:outline-none focus:border-cyan-400"
            >
              <option value="">{isAr ? 'كل المواد' : 'Any Subject'}</option>
              {subjects.map((s) => (
                <option key={s.id} value={String(s.id)}>
                  {isAr ? s.name_ar : s.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleGenerate}
              disabled={generating || topic.trim().length < 2}
              className="sm:col-span-3 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#EC4899] to-[#8B5CF6] hover:brightness-110 text-xs font-extrabold text-white shadow cursor-pointer disabled:opacity-50"
            >
              {generating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              <span>{isAr ? 'أنشئ الحلقة (+20 XP)' : 'Create Episode (+20 XP)'}</span>
            </button>
          </div>
          {errorMsg && (
            <div className="rounded-xl bg-rose-500/20 border border-rose-400/40 px-3.5 py-2.5 text-xs text-rose-100">
              {errorMsg}
            </div>
          )}
        </div>

        {/* Active Episode Player */}
        {activeEpisode && (
          <div className="rounded-3xl bg-gradient-to-br from-[#1C1652] to-[#110D33] border border-cyan-300/35 p-5 space-y-4 shadow-xl">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-[11px] font-bold text-cyan-300 uppercase">
                  {activeEpisode.style === 'podcast'
                    ? isAr
                      ? 'بودكاست ثنائي'
                      : '2-Host Podcast'
                    : activeEpisode.style === 'story'
                    ? isAr
                      ? 'حكاية تعليمية'
                      : 'Story Metaphor'
                    : isAr
                    ? 'إيقاع الحفظ'
                    : 'Memory Rhythm'}
                </div>
                <h3 className="font-display text-base sm:text-lg font-black text-white">{activeEpisode.title}</h3>
              </div>

              <button
                type="button"
                onClick={() => handlePlayEpisode(activeEpisode)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-amber-400 hover:bg-amber-300 text-[#1E1B4B] text-xs font-extrabold shadow cursor-pointer"
              >
                {playingLineIdx !== null ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                <span>
                  {playingLineIdx !== null
                    ? isAr
                      ? 'إيقاف التشغيل'
                      : 'Stop Audio'
                    : isAr
                    ? 'شغّل الحلقة بالصوت كاملة'
                    : 'Play Full Episode'}
                </span>
              </button>
            </div>

            <div className="space-y-2.5">
              {activeEpisode.lines.map((line, idx) => {
                const active = playingLineIdx === idx;
                return (
                  <div
                    key={idx}
                    className={`rounded-2xl p-3.5 border transition-all flex items-start justify-between gap-3 ${
                      active
                        ? 'bg-violet-600/40 border-amber-300/70 shadow-md scale-[1.01]'
                        : 'bg-white/5 border-white/10'
                    }`}
                  >
                    <div className="space-y-1 flex-1">
                      <span className="inline-block px-2 py-0.5 rounded-full bg-cyan-400/20 text-cyan-200 text-[10px] font-extrabold">
                        {line.speaker}
                      </span>
                      <p className="text-xs sm:text-sm text-white leading-relaxed">{line.text}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        playingAllRef.current = false;
                        cancelPodcastDialogue();
                        setPlayingLineIdx(idx);
                        const isAdam = /adam|آدم/i.test(line.speaker);
                        playAiVoice(line.text, activeEpisode.lang || lang, {
                          id: `podcast-line-${activeEpisode.id}-${idx}`,
                          force: true,
                          waitForEnd: true,
                          voiceName: activeEpisode.style === 'podcast' ? (isAdam ? 'Puck' : 'Kore') : undefined,
                        }).finally(() => setPlayingLineIdx(null));
                      }}
                      className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-indigo-100 cursor-pointer shrink-0"
                      aria-label={isAr ? 'تشغيل السطر' : 'Play line'}
                    >
                      <Volume2 className="w-4 h-4" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Saved Episodes Library (4 cols) */}
      <div className="lg:col-span-4">
        <div className="rounded-3xl bg-[#16113D] border border-violet-300/25 p-4 space-y-3">
          <h3 className="font-display text-sm font-extrabold text-white flex items-center gap-2">
            <Radio className="w-4 h-4 text-cyan-300" />
            <span>{isAr ? 'مكتبتك الصوتية' : 'Saved Audio Library'}</span>
          </h3>
          {episodes.length === 0 ? (
            <p className="text-xs text-indigo-200/70 py-4 text-center">
              {isAr
                ? 'أنشئ أول بودكاست أو حكاية تعليمية الآن وستُحفظ هنا للرجوع إليها في أي وقت.'
                : 'Generate your first study podcast or story to listen anytime.'}
            </p>
          ) : (
            <div className="space-y-2 max-h-[460px] overflow-y-auto pr-1">
              {episodes.map((ep) => (
                <div
                  key={ep.id}
                  className={`rounded-2xl p-3 border flex items-center justify-between gap-2 transition-colors ${
                    activeEpisode?.id === ep.id
                      ? 'bg-violet-600/35 border-cyan-300/50'
                      : 'bg-white/5 border-white/10 hover:bg-white/10'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setActiveEpisode(ep);
                      playSfx('tap');
                    }}
                    className="text-start min-w-0 flex-1 cursor-pointer"
                  >
                    <div className="text-xs font-extrabold text-white truncate">{ep.title}</div>
                    <div className="text-[11px] text-indigo-200/75 truncate">
                      {ep.topic} · {ep.lines.length} {isAr ? 'مقاطع' : 'parts'}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(ep.id)}
                    className="p-1.5 rounded-lg text-rose-300/80 hover:text-rose-200 hover:bg-rose-500/20 cursor-pointer shrink-0"
                    aria-label="Delete"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
