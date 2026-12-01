import React, { useEffect, useRef, useState } from 'react';
import {
  BookmarkCheck,
  Camera,
  CheckCircle2,
  FileImage,
  Layers,
  Loader2,
  Sparkles,
  Upload,
  Volume2,
  AlertCircle,
} from 'lucide-react';
import { apiRequest, getLocalizedError } from '../../api';
import { DashboardSnapshot, Language, SubjectItem } from '../../types';
import { playAiVoice, playSfx } from '../../utils/soundEngine';

interface SnapSolveTabProps {
  lang: Language;
  subjects: SubjectItem[];
  onRefreshSnapshot: (next: DashboardSnapshot) => void;
}

interface SnapResult {
  id: number;
  subjectId: number | null;
  mode: string;
  title: string;
  extractedText: string;
  explanation: string;
  steps: string[];
  flashcards: Array<{ front: string; back: string }>;
  keyTakeaway: string;
  savedToLibrary: boolean;
  createdAt: string;
}

async function compressImageFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file'));
      img.onload = () => {
        const maxDim = 1280;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const scale = maxDim / Math.max(width, height);
          width = Math.round(width * scale);
          height = Math.round(height * scale);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.84));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export const SnapSolveTab: React.FC<SnapSolveTabProps> = ({
  lang,
  subjects,
  onRefreshSnapshot,
}) => {
  const isAr = lang === 'ar';
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [imagePreview, setImagePreview] = useState<string>('');
  const [mode, setMode] = useState<'solve' | 'summarize' | 'diagram'>('solve');
  const [subjectId, setSubjectId] = useState<string>('');
  const [promptText, setPromptText] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<SnapResult | null>(null);
  const [history, setHistory] = useState<SnapResult[]>([]);

  useEffect(() => {
    apiRequest<{ scans: SnapResult[] }>('/api/creative/snap-solve')
      .then((res) => setHistory(res.scans || []))
      .catch(() => {});
  }, []);

  const handleFilePicked = async (file?: File | null) => {
    if (!file) return;
    setErrorMsg(null);
    playSfx('upload');
    try {
      const dataUrl = await compressImageFile(file);
      setImagePreview(dataUrl);
    } catch {
      setErrorMsg(isAr ? 'تعذّر قراءة الصورة المختارة.' : 'Could not load selected image.');
    }
  };

  const handleAnalyze = async () => {
    if (!imagePreview && promptText.trim().length < 4) {
      setErrorMsg(
        isAr
          ? 'ارفع صورة مسألة أو صفحة كراسة، أو اكتب السؤال بالأسفل.'
          : 'Upload a photo of your problem/notes or type a question below.'
      );
      return;
    }
    setErrorMsg(null);
    setLoading(true);
    playSfx('aiSend');
    try {
      const res = await apiRequest<{
        scan: SnapResult;
        snapshot: DashboardSnapshot;
      }>('/api/creative/snap-solve', {
        method: 'POST',
        body: JSON.stringify({
          imageDataUrl: imagePreview || undefined,
          promptText: promptText.trim(),
          mode,
          subjectId: subjectId ? Number(subjectId) : null,
          lang,
        }),
      });
      setResult(res.scan);
      setHistory((prev) => [res.scan, ...prev.slice(0, 11)]);
      onRefreshSnapshot(res.snapshot);
      playSfx('xp');
    } catch (err) {
      setErrorMsg(getLocalizedError(err, lang));
      playSfx('error');
    } finally {
      setLoading(false);
    }
  };

  const handleSaveToLibrary = async () => {
    if (!result || result.savedToLibrary) return;
    setSaving(true);
    try {
      const res = await apiRequest<{ ok: boolean; cardsSaved: number; snapshot: DashboardSnapshot }>(
        `/api/creative/snap-solve/${result.id}/save`,
        { method: 'POST' }
      );
      setResult({ ...result, savedToLibrary: true });
      setHistory((prev) => prev.map((s) => (s.id === result.id ? { ...s, savedToLibrary: true } : s)));
      onRefreshSnapshot(res.snapshot);
      playSfx('success');
    } catch (err) {
      setErrorMsg(getLocalizedError(err, lang));
      playSfx('error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Main Scanner & Solution Panel (8 cols) */}
      <div className="lg:col-span-8 space-y-4">
        <div className="rounded-3xl bg-[#16113D] border border-violet-300/25 p-5 sm:p-6 space-y-4 shadow-xl">
          <div>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-cyan-500/20 border border-cyan-300/35 text-[11px] font-extrabold text-cyan-200 mb-2">
              <Camera className="w-3.5 h-3.5" />
              <span>{isAr ? 'ماسح الكراسة والمسائل بالذكاء الاصطناعي' : 'AI Snap & Solve Vision Scanner'}</span>
            </span>
            <h2 className="font-display text-lg sm:text-xl font-black text-white">
              {isAr
                ? 'صوّر أي مسألة أو صفحة كراسة ← احصل على الحل والملخص والبطاقات فوراً'
                : 'Snap Any Homework, Handwritten Page, or Diagram → Instant Solution & Flashcards'}
            </h2>
          </div>

          {/* Mode Selection */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {[
              { id: 'solve' as const, ar: 'حل مسألة خطوة بخطوة', en: 'Step-by-Step Solver' },
              { id: 'summarize' as const, ar: 'تحويل صفحة لملخص منظم', en: 'Handwritten Notes → Summary' },
              { id: 'diagram' as const, ar: 'شرح رسمة أو جدول علمي', en: 'Diagram & Chart Explainer' },
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  setMode(m.id);
                  playSfx('select');
                }}
                className={`px-3.5 py-2.5 rounded-2xl border text-xs font-extrabold cursor-pointer transition-all ${
                  mode === m.id
                    ? 'bg-gradient-to-r from-[#7C3AED] to-[#06B6D4] border-cyan-200/60 text-white shadow-md'
                    : 'bg-white/5 hover:bg-white/10 border-white/15 text-indigo-100'
                }`}
              >
                {isAr ? m.ar : m.en}
              </button>
            ))}
          </div>

          {/* Upload / Camera Dropzone */}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            capture="environment"
            className="hidden"
            onChange={(e) => handleFilePicked(e.target.files?.[0])}
          />

          <div
            onClick={() => fileInputRef.current?.click()}
            className="rounded-2xl border-2 border-dashed border-violet-300/40 bg-[#0F0C2E] hover:border-cyan-400 p-4 text-center cursor-pointer transition-colors"
          >
            {imagePreview ? (
              <div className="space-y-2">
                <img
                  src={imagePreview}
                  alt="Scanned page preview"
                  className="max-h-56 mx-auto rounded-xl object-contain border border-white/20"
                />
                <div className="text-[11px] font-bold text-cyan-300">
                  {isAr ? 'اضغط لتغيير الصورة أو التقاط صورة جديدة' : 'Click to replace or capture another photo'}
                </div>
              </div>
            ) : (
              <div className="py-5 space-y-2">
                <div className="w-12 h-12 mx-auto rounded-2xl bg-violet-500/25 border border-violet-300/35 flex items-center justify-center text-cyan-300">
                  <Upload className="w-6 h-6" />
                </div>
                <div className="text-xs sm:text-sm font-extrabold text-white">
                  {isAr ? 'اضغط لرفع صورة مسألة، كراسة، أو فتح الكاميرا' : 'Tap to upload a problem photo, notes page, or open camera'}
                </div>
                <div className="text-[11px] text-indigo-200/75">PNG, JPG, WEBP</div>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
            <input
              type="text"
              value={promptText}
              onChange={(e) => setPromptText(e.target.value)}
              placeholder={
                isAr
                  ? 'أضف سؤالاً أو اكتب المسألة هنا لو مش معاك صورة (اختياري)...'
                  : 'Add a question or paste problem text if no photo (optional)...'
              }
              className="sm:col-span-6 rounded-xl bg-[#0D0A2B] border border-white/15 px-3.5 py-2.5 text-xs text-white placeholder:text-indigo-200/50 focus:outline-none focus:border-cyan-400"
            />
            <select
              value={subjectId}
              onChange={(e) => setSubjectId(e.target.value)}
              className="sm:col-span-3 rounded-xl bg-[#0D0A2B] border border-white/15 px-3 py-2.5 text-xs text-white focus:outline-none focus:border-cyan-400"
            >
              <option value="">{isAr ? 'اختر المادة (اختياري)' : 'Subject (Optional)'}</option>
              {subjects.map((s) => (
                <option key={s.id} value={String(s.id)}>
                  {isAr ? s.name_ar : s.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleAnalyze}
              disabled={loading}
              className="sm:col-span-3 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-[#1E1B4B] text-xs font-extrabold shadow cursor-pointer disabled:opacity-60"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              <span>{isAr ? 'حلّل واشرح الآن' : 'Scan & Solve'}</span>
            </button>
          </div>

          {errorMsg && (
            <div className="rounded-xl bg-rose-500/20 border border-rose-400/40 px-3.5 py-2.5 text-xs text-rose-100 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>

        {/* Result Stage */}
        {result && (
          <div className="rounded-3xl bg-gradient-to-br from-[#1C1652] to-[#120E36] border border-cyan-300/35 p-5 sm:p-6 space-y-4 shadow-xl">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-base sm:text-lg font-black text-white">{result.title}</h3>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    playAiVoice(`${result.title}. ${result.explanation}. ${result.steps.join('. ')}`, lang, {
                      id: `snap-voice-${result.id}`,
                      force: true,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/15 hover:bg-white/25 text-xs font-bold text-white cursor-pointer"
                >
                  <Volume2 className="w-3.5 h-3.5 text-cyan-300" />
                  <span>{isAr ? 'اسمع الشرح' : 'Read Aloud'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleSaveToLibrary}
                  disabled={saving || result.savedToLibrary}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-extrabold cursor-pointer transition-colors ${
                    result.savedToLibrary
                      ? 'bg-emerald-500/25 border border-emerald-300/50 text-emerald-200'
                      : 'bg-emerald-400 hover:bg-emerald-300 text-[#0F0B2D]'
                  }`}
                >
                  {result.savedToLibrary ? <CheckCircle2 className="w-3.5 h-3.5" /> : <BookmarkCheck className="w-3.5 h-3.5" />}
                  <span>
                    {result.savedToLibrary
                      ? isAr
                        ? 'تم الحفظ في الملاحظات والبطاقات ✓'
                        : 'Saved to Notes & Flashcards ✓'
                      : isAr
                      ? 'احفظ في ملاحظاتي + بطاقات المراجعة'
                      : 'Save to Notes & Flashcards'}
                  </span>
                </button>
              </div>
            </div>

            <p className="text-xs sm:text-sm text-indigo-50 leading-relaxed bg-white/10 rounded-2xl p-3.5">
              {result.explanation}
            </p>

            <div className="space-y-2">
              <div className="text-xs font-extrabold text-cyan-300">
                {isAr ? 'الخطوات بالتفصيل:' : 'Step-by-Step Breakdown:'}
              </div>
              {result.steps.map((step, i) => (
                <div key={i} className="rounded-xl bg-white/5 border border-white/10 px-3.5 py-2.5 text-xs text-white">
                  {step}
                </div>
              ))}
            </div>

            {result.flashcards.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-extrabold text-amber-300 flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5" />
                  <span>{isAr ? 'بطاقات مراجعة مستخرجة تلقائياً:' : 'Auto-Extracted Study Flashcards:'}</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {result.flashcards.map((fc, i) => (
                    <div key={i} className="rounded-2xl bg-violet-500/15 border border-violet-300/30 p-3 space-y-1">
                      <div className="text-xs font-extrabold text-white">{fc.front}</div>
                      <div className="text-[11px] text-indigo-100/90">{fc.back}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Scan History Sidebar (4 cols) */}
      <div className="lg:col-span-4">
        <div className="rounded-3xl bg-[#16113D] border border-violet-300/25 p-4 space-y-3">
          <h3 className="font-display text-sm font-extrabold text-white flex items-center gap-2">
            <FileImage className="w-4 h-4 text-cyan-300" />
            <span>{isAr ? 'سجل المسح والحلول' : 'Recent Visual Scans'}</span>
          </h3>
          {history.length === 0 ? (
            <p className="text-xs text-indigo-200/70 py-4 text-center">
              {isAr
                ? 'ارفع أول صورة لمسألة أو كراسة وسيتم حفظ الشرح والبطاقات هنا.'
                : 'Scan your first problem or notebook page to view saved solutions here.'}
            </p>
          ) : (
            <div className="space-y-2 max-h-[460px] overflow-y-auto pr-1">
              {history.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setResult(item);
                    playSfx('tap');
                  }}
                  className="w-full text-start rounded-2xl bg-white/5 hover:bg-white/10 border border-white/10 p-3 space-y-1 cursor-pointer transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-white truncate">{item.title}</span>
                    {item.savedToLibrary && (
                      <span className="text-[10px] font-bold text-emerald-300 shrink-0">✓</span>
                    )}
                  </div>
                  <p className="text-[11px] text-indigo-200/75 line-clamp-2">{item.explanation}</p>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
