import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Bot,
  Check,
  CheckCircle2,
  ImagePlus,
  Lock,
  Plus,
  Send,
  Sparkles,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import { apiRequest, getLocalizedError } from '../../api';
import {
  DailyInboxItem,
  DashboardSnapshot,
  Language,
  NavSection,
  RescheduleProposal,
  StudyPlanDay,
  StudyPlanOverview,
  StudyPlanPreferences,
  StudyProjectItem,
  TaskItem,
} from '../../types';
import {
  compressScheduleImage,
  DAY_NAMES_SAT_FRI,
  formatTimeShort,
  getCategoryMeta,
  getPriorityMeta,
  getStatusLabel,
  STUDY_CATEGORIES,
} from './studyPlanHelpers';

interface ModalWrapperProps {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
  maxWidth?: string;
}

const ModalWrapper: React.FC<ModalWrapperProps> = ({
  title,
  subtitle,
  onClose,
  children,
  maxWidth = 'max-w-2xl',
}) => (
  <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
    <div className={`w-full ${maxWidth} bg-[#161240] text-white rounded-[24px] border border-violet-300/30 shadow-2xl overflow-hidden my-auto max-h-[92vh] flex flex-col`}>
      <div className="px-5 py-4 bg-gradient-to-r from-[#221A5B] to-[#1A1448] border-b border-white/10 flex items-start justify-between gap-3 shrink-0">
        <div>
          <h3 className="font-display text-lg font-extrabold text-white">{title}</h3>
          {subtitle && <p className="text-xs text-indigo-200/80 mt-0.5">{subtitle}</p>}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1.5 rounded-xl text-indigo-200 hover:bg-white/10 hover:text-white cursor-pointer"
          aria-label="Close"
        >
          <X className="w-5 h-5" />
        </button>
      </div>
      <div className="p-5 overflow-y-auto space-y-4">{children}</div>
    </div>
  </div>
);

// =========================================================================
// 1. ADD OR EDIT TASK / ACTIVITY MODAL
// =========================================================================
export const AddOrEditTaskModal: React.FC<{
  lang: Language;
  overview: StudyPlanOverview;
  editingTask: TaskItem | null;
  defaultDate?: string;
  onClose: () => void;
  onUpdated: (overview: StudyPlanOverview, snapshot: DashboardSnapshot, toast?: string) => void;
}> = ({ lang, overview, editingTask, defaultDate, onClose, onUpdated }) => {
  const isAr = lang === 'ar';
  const [title, setTitle] = useState(editingTask?.title || '');
  const [subjectId, setSubjectId] = useState<string>(editingTask?.subject_id ? String(editingTask.subject_id) : '');
  const [description, setDescription] = useState(editingTask?.description || '');
  const [scheduledDate, setScheduledDate] = useState(editingTask?.scheduled_date || defaultDate || overview.today);
  const [autoTime, setAutoTime] = useState(!editingTask);
  const [startTime, setStartTime] = useState(editingTask?.start_time || '17:00');
  const [endTime, setEndTime] = useState(editingTask?.end_time || '17:45');
  const [durationMinutes, setDurationMinutes] = useState(editingTask?.duration_minutes || 45);
  const [category, setCategory] = useState(editingTask?.category || editingTask?.task_type || 'study');
  const [priority, setPriority] = useState(editingTask?.priority || 'medium');
  const [deadline, setDeadline] = useState(editingTask?.deadline || '');
  const [materialId, setMaterialId] = useState<string>(editingTask?.material_id ? String(editingTask.material_id) : '');
  const [isFixed, setIsFixed] = useState(Boolean(editingTask?.is_fixed));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError(isAr ? 'اكتب عنوان المهمة الأول.' : 'Please enter a task title.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      if (editingTask) {
        const res = await apiRequest<{ snapshot: DashboardSnapshot }>(`/api/tasks/${editingTask.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            title: title.trim(),
            description: description.trim(),
            subjectId: subjectId ? Number(subjectId) : null,
            materialId: materialId ? Number(materialId) : null,
            scheduledDate,
            startTime,
            endTime,
            priority,
            category,
            deadline: deadline || null,
            isFixed,
          }),
        });
        const nextOv = await apiRequest<StudyPlanOverview>(`/api/study-plan/overview?weekOffset=${overview.weekOffset}`);
        onUpdated(nextOv, res.snapshot, isAr ? 'تم تعديل المهمة بنجاح!' : 'Task updated!');
      } else {
        const res = await apiRequest<{ snapshot: DashboardSnapshot }>('/api/tasks', {
          method: 'POST',
          body: JSON.stringify({
            title: title.trim(),
            description: description.trim(),
            subjectId: subjectId ? Number(subjectId) : null,
            materialId: materialId ? Number(materialId) : null,
            scheduledDate,
            ...(autoTime ? { durationMinutes } : { startTime, endTime }),
            taskType: category,
            category,
            isFixed,
            deadline: deadline || null,
            priority,
          }),
        });
        const nextOv = await apiRequest<StudyPlanOverview>(`/api/study-plan/overview?weekOffset=${overview.weekOffset}`);
        onUpdated(nextOv, res.snapshot, isAr ? 'اتضافت المهمة لجدولك!' : 'Task added to your schedule!');
      }
      onClose();
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!editingTask) return;
    setSaving(true);
    try {
      const res = await apiRequest<{ snapshot: DashboardSnapshot }>(`/api/tasks/${editingTask.id}`, { method: 'DELETE' });
      const nextOv = await apiRequest<StudyPlanOverview>(`/api/study-plan/overview?weekOffset=${overview.weekOffset}`);
      onUpdated(nextOv, res.snapshot, isAr ? 'تم مسح المهمة.' : 'Task removed.');
      onClose();
    } catch (err) {
      setError(getLocalizedError(err, lang));
      setSaving(false);
    }
  };

  return (
    <ModalWrapper
      title={editingTask ? (isAr ? 'تعديل تفاصيل النشاط' : 'Edit Activity') : (isAr ? 'إضافة مهمة جديدة' : 'Add New Task')}
      subtitle={isAr ? 'تقدر تحدد وقت معين أو تسيب النظام يختارلك أنسب وقت فاضي.' : 'Set a specific slot or let SmartEdu place it in an open window.'}
      onClose={onClose}
    >
      {error && <div className="p-3 rounded-xl bg-rose-500/20 border border-rose-400/40 text-xs text-rose-100">{error}</div>}
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="sm:col-span-2">
            <label className="block text-xs font-bold text-indigo-200 mb-1">{isAr ? 'عنوان المهمة' : 'Task Title'}</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={isAr ? 'مثلاً: حل تمارين الرياضيات أو مراجعة الفيزياء' : 'e.g., Math exercises or Physics review'}
              className="w-full px-3.5 py-2.5 text-sm bg-[#100C2E] border border-white/15 rounded-xl text-white placeholder:text-indigo-300/50 focus:outline-none focus:border-cyan-400/70"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-indigo-200 mb-1">{isAr ? 'المادة' : 'Subject'}</label>
            <select value={subjectId} onChange={(e) => setSubjectId(e.target.value)} className="w-full px-3.5 py-2.5 text-sm bg-[#100C2E] border border-white/15 rounded-xl text-white">
              <option value="" className="bg-[#100C2E]">{isAr ? 'عام / بدون مادة' : 'General'}</option>
              {overview.subjects.map((s) => (
                <option key={s.id} value={s.id} className="bg-[#100C2E]">{isAr ? s.name_ar : s.name}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-indigo-200 mb-1">{isAr ? 'التصنيف' : 'Category'}</label>
            <select value={category} onChange={(e) => setCategory(e.target.value)} className="w-full px-3.5 py-2.5 text-sm bg-[#100C2E] border border-white/15 rounded-xl text-white">
              {Object.values(STUDY_CATEGORIES).map((c) => (
                <option key={c.id} value={c.id} className="bg-[#100C2E]">{isAr ? c.labelAr : c.labelEn}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-indigo-200 mb-1">{isAr ? 'اليوم / التاريخ' : 'Scheduled Date'}</label>
            <input type="date" value={scheduledDate} onChange={(e) => setScheduledDate(e.target.value)} className="w-full px-3.5 py-2.5 text-sm bg-[#100C2E] border border-white/15 rounded-xl text-white tabular-nums" />
          </div>

          <div>
            <label className="block text-xs font-bold text-indigo-200 mb-1">{isAr ? 'آخر موعد للتسليم (اختياري)' : 'Deadline (Optional)'}</label>
            <input type="date" value={deadline || ''} onChange={(e) => setDeadline(e.target.value)} className="w-full px-3.5 py-2.5 text-sm bg-[#100C2E] border border-white/15 rounded-xl text-white tabular-nums" />
          </div>

          <div>
            <label className="block text-xs font-bold text-indigo-200 mb-1">{isAr ? 'الأولوية' : 'Priority'}</label>
            <select value={priority} onChange={(e) => setPriority(e.target.value)} className="w-full px-3.5 py-2.5 text-sm bg-[#100C2E] border border-white/15 rounded-xl text-white">
              <option value="high" className="bg-[#100C2E]">{isAr ? 'مهم جداً (عالية)' : 'High'}</option>
              <option value="medium" className="bg-[#100C2E]">{isAr ? 'متوسطة' : 'Medium'}</option>
              <option value="low" className="bg-[#100C2E]">{isAr ? 'عادية' : 'Low'}</option>
            </select>
          </div>

          <div className="flex flex-col justify-end gap-2">
            <label className="flex items-center gap-2 text-xs font-semibold text-indigo-100 cursor-pointer">
              <input type="checkbox" checked={isFixed} onChange={(e) => setIsFixed(e.target.checked)} className="accent-[#8B5CF6]" />
              <span>{isAr ? 'موعد ثابت (ميتحركش تلقائياً)' : 'Fixed Commitment'}</span>
            </label>
            {!editingTask && (
              <label className="flex items-center gap-2 text-xs font-semibold text-cyan-300 cursor-pointer">
                <input type="checkbox" checked={autoTime} onChange={(e) => setAutoTime(e.target.checked)} className="accent-[#22D3EE]" />
                <span>{isAr ? 'اختارلي أنسب وقت فاضي تلقائي' : 'Auto-pick open slot'}</span>
              </label>
            )}
          </div>

          {autoTime && !editingTask ? (
            <div className="sm:col-span-2">
              <label className="block text-xs font-bold text-indigo-200 mb-1">{isAr ? 'المدة التقديرية' : 'Estimated Duration'}</label>
              <select value={durationMinutes} onChange={(e) => setDurationMinutes(Number(e.target.value))} className="w-full px-3.5 py-2.5 text-sm bg-[#100C2E] border border-white/15 rounded-xl text-white">
                {[15, 20, 30, 45, 60, 90, 120].map((m) => (
                  <option key={m} value={m} className="bg-[#100C2E]">{m} {isAr ? 'دقيقة' : 'minutes'}</option>
                ))}
              </select>
            </div>
          ) : (
            <>
              <div>
                <label className="block text-xs font-bold text-indigo-200 mb-1">{isAr ? 'من الساعة' : 'Start Time'}</label>
                <input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} className="w-full px-3.5 py-2.5 text-sm bg-[#100C2E] border border-white/15 rounded-xl text-white tabular-nums" />
              </div>
              <div>
                <label className="block text-xs font-bold text-indigo-200 mb-1">{isAr ? 'لحد الساعة' : 'End Time'}</label>
                <input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} className="w-full px-3.5 py-2.5 text-sm bg-[#100C2E] border border-white/15 rounded-xl text-white tabular-nums" />
              </div>
            </>
          )}

          {overview.materials.length > 0 && (
            <div className="sm:col-span-2">
              <label className="block text-xs font-bold text-indigo-200 mb-1">
                {isAr ? 'ربط بملف من موادي الدراسية (اختياري)' : 'Link Material from My Materials (Optional)'}
              </label>
              <select
                value={materialId}
                onChange={(e) => setMaterialId(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm bg-[#100C2E] border border-white/15 rounded-xl text-white"
              >
                <option value="" className="bg-[#100C2E]">{isAr ? 'بدون ملف مرتبط' : 'No linked material'}</option>
                {overview.materials
                  .filter((m) => !subjectId || m.subject_id === Number(subjectId) || m.subject_id === null)
                  .map((m) => (
                    <option key={m.id} value={m.id} className="bg-[#100C2E]">
                      {m.title}
                    </option>
                  ))}
              </select>
            </div>
          )}

          <div className="sm:col-span-2">
            <label className="block text-xs font-bold text-indigo-200 mb-1">{isAr ? 'تفاصيل إضافية (اختياري)' : 'Description (Optional)'}</label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={isAr ? 'ملاحظات أو أجزاء الدرس...' : 'Optional notes...'}
              className="w-full px-3.5 py-2 text-sm bg-[#100C2E] border border-white/15 rounded-xl text-white placeholder:text-indigo-300/50"
            />
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 pt-2 border-t border-white/10">
          {editingTask ? (
            <button
              type="button"
              onClick={handleDelete}
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/35 text-rose-200 text-xs font-bold cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
              <span>{isAr ? 'مسح النشاط' : 'Delete'}</span>
            </button>
          ) : (
            <span />
          )}

          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-indigo-100 cursor-pointer">
              {isAr ? 'إلغاء' : 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white text-xs font-bold shadow cursor-pointer disabled:opacity-50"
            >
              {saving ? '...' : editingTask ? (isAr ? 'حفظ التعديل' : 'Save Changes') : (isAr ? 'إضافة للخطة' : 'Save Task')}
            </button>
          </div>
        </div>
      </form>
    </ModalWrapper>
  );
};

// =========================================================================
// 2. DAY DETAILS MODAL (CLICKING ANY SAT-FRI COLUMN)
// =========================================================================
export const DayScheduleModal: React.FC<{
  lang: Language;
  day: StudyPlanDay;
  onClose: () => void;
  onAddActivityForDay: (date: string) => void;
  onEditTask: (task: TaskItem) => void;
  onUpdateTaskStatus: (taskId: number, status: 'completed' | 'partial' | 'postponed' | 'in_progress') => void;
  onOpenMaterial?: (materialId: number) => void;
}> = ({ lang, day, onClose, onAddActivityForDay, onEditTask, onUpdateTaskStatus, onOpenMaterial }) => {
  const isAr = lang === 'ar';

  return (
    <ModalWrapper
      title={`${isAr ? day.dayNameAr : day.dayNameEn} - ${isAr ? `${day.dayNum} ${day.monthAr}` : day.shortDateEn}`}
      subtitle={
        isAr
          ? `إجمالي المذاكرة المخططة اليوم: ${Math.round((day.studyMinutes / 60) * 10) / 10} ساعة (${day.tasks.length} نشاط)`
          : `Planned study: ${day.studyMinutes} mins (${day.tasks.length} activities)`
      }
      onClose={onClose}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold text-indigo-200/80 tabular-nums">{day.date}</span>
        <button
          type="button"
          onClick={() => {
            onClose();
            onAddActivityForDay(day.date);
          }}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white text-xs font-bold shadow cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{isAr ? '+ إضافة نشاط لليوم ده' : '+ Add Activity'}</span>
        </button>
      </div>

      {/* Fixed Commitments */}
      {day.commitments.length > 0 && (
        <div className="space-y-2">
          <div className="text-xs font-bold text-white flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5 text-cyan-300" />
            <span>{isAr ? 'مواعيد ثابتة اليوم' : 'Fixed Schedule Today'}</span>
          </div>
          <div className="space-y-1.5">
            {day.commitments.map((c) => {
              const meta = getCategoryMeta(c.category);
              return (
                <div key={c.id} className={`flex items-center justify-between px-3.5 py-2.5 rounded-xl border text-xs ${meta.pillBg} ${meta.pillBorder} ${meta.pillText}`}>
                  <div>
                    <div className="font-bold">{c.title}</div>
                    <div className="opacity-85">{isAr ? meta.labelAr : meta.labelEn}</div>
                  </div>
                  <div className="font-bold tabular-nums">{formatTimeShort(c.start_time)} – {formatTimeShort(c.end_time)}</div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Projects Due Today */}
      {day.projectsDue.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-xs font-bold text-amber-300">{isAr ? 'موعد تسليم اليوم:' : 'Due Today:'}</div>
          {day.projectsDue.map((p) => (
            <div key={p.id} className="px-3.5 py-2 rounded-xl bg-amber-500/20 border border-amber-400/35 text-xs font-bold text-amber-100">
              {p.title}
            </div>
          ))}
        </div>
      )}

      {/* Daily Tasks */}
      <div className="space-y-2">
        <div className="text-xs font-bold text-white flex items-center gap-1.5">
          <Unlock className="w-3.5 h-3.5 text-violet-300" />
          <span>{isAr ? 'الأنشطة ومهام المذاكرة' : 'Planned Tasks & Activities'}</span>
        </div>

        {day.tasks.length === 0 ? (
          <div className="p-6 rounded-2xl bg-[#100C2E] border border-white/10 text-center text-xs text-indigo-300">
            {isAr ? 'جدول اليوم فاضي — تقدر تضيف مهمة أو تسأل المساعد الذكي.' : 'No tasks scheduled for this day yet.'}
          </div>
        ) : (
          <div className="space-y-2">
            {day.tasks.map((task) => {
              const meta = getCategoryMeta(task.category || task.task_type);
              const statusMeta = getStatusLabel(task.status, lang);
              return (
                <div key={task.id} className="p-3.5 rounded-2xl bg-[#181343] border border-white/10 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 mb-1">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${meta.pillBg} ${meta.pillBorder} ${meta.pillText}`}>
                          {isAr ? meta.labelAr : meta.labelEn}
                        </span>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${statusMeta.badge}`}>
                          {statusMeta.label}
                        </span>
                        {task.is_fixed ? (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-500/20 text-indigo-200 border border-indigo-400/35">
                            {isAr ? 'ثابت' : 'Fixed'}
                          </span>
                        ) : null}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onEditTask(task);
                        }}
                        className="text-sm font-bold text-white hover:text-cyan-300 text-start cursor-pointer"
                      >
                        {task.title}
                      </button>
                      <div className="text-xs text-indigo-200/80 mt-0.5 tabular-nums">
                        {formatTimeShort(task.start_time)} – {formatTimeShort(task.end_time)} · {task.duration_minutes} {isAr ? 'دقيقة' : 'min'}
                        {task.subject_name_ar || task.subject_name ? ` · ${isAr ? task.subject_name_ar || task.subject_name : task.subject_name}` : ''}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {task.material_id && onOpenMaterial && (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenMaterial(task.material_id!);
                          }}
                          className="px-2.5 py-1 rounded-lg bg-violet-500/20 hover:bg-violet-500/35 text-[11px] font-bold text-violet-200 cursor-pointer"
                        >
                          {isAr ? 'افتح الملف' : 'Open File'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onEditTask(task);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] font-bold text-indigo-100 cursor-pointer"
                      >
                        {isAr ? 'تعديل' : 'Edit'}
                      </button>
                    </div>
                  </div>

                  {task.status !== 'completed' && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-white/10">
                      <button
                        type="button"
                        onClick={() => onUpdateTaskStatus(task.id, 'completed')}
                        className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white text-[11px] font-bold cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>{isAr ? 'خلصتها' : 'Complete'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onUpdateTaskStatus(task.id, 'partial')}
                        className="px-3 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-400/35 text-[11px] font-bold cursor-pointer"
                      >
                        {isAr ? 'خلصت جزء (50%)' : 'Partial (50%)'}
                      </button>
                      <button
                        type="button"
                        onClick={() => onUpdateTaskStatus(task.id, 'postponed')}
                        className="px-3 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 border border-rose-400/35 text-[11px] font-bold cursor-pointer"
                      >
                        {isAr ? 'تأجيل' : 'Postpone'}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </ModalWrapper>
  );
};

// =========================================================================
// 3. UPDATE SCHEDULE & COMMITMENTS MODAL
// =========================================================================
export const UpdateScheduleModal: React.FC<{
  lang: Language;
  overview: StudyPlanOverview;
  onClose: () => void;
  onUpdated: (overview: StudyPlanOverview, snapshot: DashboardSnapshot | null, toast?: string) => void;
}> = ({ lang, overview, onClose, onUpdated }) => {
  const isAr = lang === 'ar';
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('private_lesson');
  const [days, setDays] = useState<number[]>([0]);
  const [startTime, setStartTime] = useState('16:00');
  const [endTime, setEndTime] = useState('18:00');
  const [isFixed, setIsFixed] = useState(true);
  const [windowsStr, setWindowsStr] = useState(overview.availability.availableWindows.join(', '));
  const [allowedDays, setAllowedDays] = useState<number[]>(
    overview.availability.allowedStudyDays && overview.availability.allowedStudyDays.length > 0
      ? overview.availability.allowedStudyDays
      : [0, 1, 2, 3, 4, 5, 6]
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  const toggleAllowedDay = (dayIdx: number) => {
    setAllowedDays((prev) =>
      prev.includes(dayIdx)
        ? prev.length > 1
          ? prev.filter((x) => x !== dayIdx)
          : prev
        : [...prev, dayIdx].sort((a, b) => a - b)
    );
  };

  const handleSaveAvailabilityOnly = async () => {
    setSaving(true);
    setError(null);
    try {
      const parsedWin = windowsStr
        .split(',')
        .map((s) => s.trim())
        .filter((s) => /^\d{2}:\d{2}-\d{2}:\d{2}$/.test(s));
      const res = await apiRequest<{ overview: StudyPlanOverview; messageAr: string }>('/api/study-plan/availability', {
        method: 'PATCH',
        body: JSON.stringify({
          availableWindows: parsedWin.length > 0 ? parsedWin : undefined,
          allowedStudyDays: allowedDays,
        }),
      });
      onUpdated(res.overview, null, res.messageAr);
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setSaving(false);
    }
  };

  const handleAddCommitment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || days.length === 0) return;
    setSaving(true);
    setError(null);
    try {
      const parsedWin = windowsStr
        .split(',')
        .map((s) => s.trim())
        .filter((s) => /^\d{2}:\d{2}-\d{2}:\d{2}$/.test(s));

      const res = await apiRequest<{ overview: StudyPlanOverview; messageAr: string }>('/api/study-plan/commitments', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          category,
          daysOfWeek: days,
          startTime,
          endTime,
          isFixed,
          availableWindows: parsedWin.length > 0 ? parsedWin : undefined,
          allowedStudyDays: allowedDays,
        }),
      });
      setTitle('');
      onUpdated(res.overview, null, res.messageAr);
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteComm = async (id: number) => {
    try {
      const res = await apiRequest<{ overview: StudyPlanOverview }>(`/api/study-plan/commitments/${id}`, { method: 'DELETE' });
      onUpdated(res.overview, null, isAr ? 'تم حذف الموعد.' : 'Commitment removed.');
    } catch (err) {
      setError(getLocalizedError(err, lang));
    }
  };

  const handleResetPlan = async () => {
    setSaving(true);
    try {
      const res = await apiRequest<{ overview: StudyPlanOverview }>('/api/study-plan/reset-plan', { method: 'POST' });
      onUpdated(res.overview, null);
      onClose();
    } catch (err) {
      setError(getLocalizedError(err, lang));
      setSaving(false);
    }
  };

  return (
    <ModalWrapper
      title={isAr ? 'تعديل الجدول والأوقات المتاحة' : 'Update Weekly Schedule & Availability'}
      subtitle={isAr ? 'عدل ساعات المدرسة، الدروس، وقت العيلة، أو أوقاتك الفاضية وهنكشف أي تعارض فوراً.' : 'Update fixed hours and free study windows with instant conflict checking.'}
      onClose={onClose}
      maxWidth="max-w-3xl"
    >
      {error && <div className="p-3 rounded-xl bg-rose-500/20 border border-rose-400/40 text-xs text-rose-100">{error}</div>}

      {overview.conflictWarnings.length > 0 && (
        <div className="p-3.5 rounded-xl bg-amber-500/15 border border-amber-400/35 text-xs text-amber-100 space-y-1">
          <div className="font-bold flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4 text-amber-300" />
            <span>{isAr ? 'فيه تعارض في المواعيد، محتاجين نراجعه:' : 'Schedule conflict detected:'}</span>
          </div>
          {overview.conflictWarnings.map((cw, idx) => (
            <div key={idx}>
              • {cw.taskTitle} ({cw.scheduledDate} · {cw.taskTime}) ⟷ {cw.commitmentTitle} ({cw.commitmentTime})
            </div>
          ))}
        </div>
      )}

      <form onSubmit={handleAddCommitment} className="p-4 rounded-2xl bg-[#100C2E] border border-white/10 space-y-3">
        <div className="text-xs font-extrabold text-cyan-200">{isAr ? 'إضافة التزام أسبوعي (مدرسة / درس / عيلة / ترفيه)' : 'Add Weekly Commitment'}</div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={isAr ? 'الاسم (مثلاً: درس إنجليزي)' : 'Title'}
            className="px-3 py-2 text-sm bg-[#181343] border border-white/15 rounded-xl text-white placeholder:text-indigo-300/50"
          />
          <select value={category} onChange={(e) => setCategory(e.target.value)} className="px-3 py-2 text-sm bg-[#181343] border border-white/15 rounded-xl text-white">
            <option value="school" className="bg-[#100C2E]">{isAr ? 'المدرسة' : 'School'}</option>
            <option value="private_lesson" className="bg-[#100C2E]">{isAr ? 'درس / كورس' : 'Lesson'}</option>
            <option value="family" className="bg-[#100C2E]">{isAr ? 'وقت العيلة' : 'Family Time'}</option>
            <option value="entertainment" className="bg-[#100C2E]">{isAr ? 'ترفيه وهوايات' : 'Entertainment'}</option>
          </select>
          <div className="flex items-center gap-1.5">
            <input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} className="flex-1 px-2 py-2 text-xs bg-[#181343] border border-white/15 rounded-xl text-white tabular-nums" />
            <span className="text-indigo-300">–</span>
            <input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} className="flex-1 px-2 py-2 text-xs bg-[#181343] border border-white/15 rounded-xl text-white tabular-nums" />
          </div>
          <label className="flex items-center gap-2 px-3 py-2 rounded-xl border border-white/15 bg-[#181343] text-xs font-semibold text-indigo-100 cursor-pointer">
            <input type="checkbox" checked={isFixed} onChange={(e) => setIsFixed(e.target.checked)} className="accent-[#8B5CF6]" />
            <span>{isAr ? 'موعد ثابت' : 'Fixed'}</span>
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1">
            {DAY_NAMES_SAT_FRI.map((d) => (
              <button
                key={d.idx}
                type="button"
                onClick={() => setDays((prev) => (prev.includes(d.idx) ? prev.filter((x) => x !== d.idx) : [...prev, d.idx]))}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold border cursor-pointer ${
                  days.includes(d.idx) ? 'bg-[#7C3AED] text-white border-[#7C3AED]' : 'bg-[#181343] text-indigo-200 border-white/15'
                }`}
              >
                {isAr ? d.ar : d.en}
              </button>
            ))}
          </div>
          <button type="submit" disabled={saving} className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white text-xs font-bold cursor-pointer">
            {saving ? '...' : isAr ? '+ حفظ في الجدول' : '+ Add Commitment'}
          </button>
        </div>

        <div className="space-y-2 pt-2 border-t border-white/10">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-[11px] font-bold text-indigo-200/80">
              {isAr ? 'أيام المذاكرة المسموحة في الأسبوع:' : 'Allowed study days:'}
            </label>
            {overview.availability.weeklyCapacity && (
              <span
                className={`text-[11px] font-bold px-2.5 py-0.5 rounded-lg border tabular-nums ${
                  overview.availability.weeklyCapacity.fits
                    ? 'bg-emerald-500/15 text-emerald-200 border-emerald-400/30'
                    : 'bg-amber-500/15 text-amber-200 border-amber-400/30'
                }`}
              >
                {isAr
                  ? `السعة المتاحة: ${overview.availability.weeklyCapacity.availableMinutes} د · المطلوب: ${overview.availability.weeklyCapacity.requiredMinutes} د`
                  : `Capacity: ${overview.availability.weeklyCapacity.availableMinutes}m avail · ${overview.availability.weeklyCapacity.requiredMinutes}m planned`}
              </span>
            )}
          </div>
          <div className="flex flex-wrap gap-1">
            {DAY_NAMES_SAT_FRI.map((d) => (
              <button
                key={d.idx}
                type="button"
                onClick={() => toggleAllowedDay(d.idx)}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold border cursor-pointer ${
                  allowedDays.includes(d.idx) ? 'bg-cyan-500/25 text-cyan-100 border-cyan-400/45' : 'bg-[#181343] text-indigo-300/60 border-white/15'
                }`}
              >
                {isAr ? d.ar : d.en}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <div className="flex-1 min-w-[200px]">
            <label className="block text-[11px] font-bold text-indigo-200/80 mb-1">
              {isAr ? 'أوقات المذاكرة الفاضية (مفصولة بفاصلة مثل: 16:00-18:30, 19:30-21:30)' : 'Available study windows (HH:MM-HH:MM)'}
            </label>
            <input
              type="text"
              value={windowsStr}
              onChange={(e) => setWindowsStr(e.target.value)}
              className="w-full px-3 py-1.5 text-xs bg-[#181343] border border-white/15 rounded-xl text-white tabular-nums"
            />
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={handleSaveAvailabilityOnly}
            className="px-3.5 py-1.5 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-100 text-xs font-bold cursor-pointer"
          >
            {isAr ? 'حفظ الأيام والأوقات' : 'Save Days & Windows'}
          </button>
        </div>
      </form>

      <div className="space-y-2">
        <div className="text-xs font-extrabold text-white">{isAr ? `الالتزامات الحالية (${overview.commitments.length})` : `Current Commitments (${overview.commitments.length})`}</div>
        {overview.commitments.length === 0 ? (
          <div className="text-xs text-indigo-300 p-4 rounded-xl bg-[#100C2E] border border-white/10 text-center">
            {isAr ? 'مفيش التزامات ثابتة متسجلة لسه.' : 'No weekly commitments recorded yet.'}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {overview.commitments.map((c) => {
              const meta = getCategoryMeta(c.category);
              return (
                <div key={c.id} className={`flex items-center justify-between px-3 py-2 rounded-xl border text-xs ${meta.pillBg} ${meta.pillBorder} ${meta.pillText}`}>
                  <div>
                    <div className="font-bold">{c.title}</div>
                    <div className="opacity-85 tabular-nums">
                      {isAr ? DAY_NAMES_SAT_FRI[c.day_of_week]?.ar : DAY_NAMES_SAT_FRI[c.day_of_week]?.en} · {c.start_time}–{c.end_time}
                    </div>
                  </div>
                  <button type="button" onClick={() => handleDeleteComm(c.id)} className="p-1 opacity-75 hover:opacity-100 cursor-pointer">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Reset Plan Option to revisit Screen 1 cleanly */}
      <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-2">
        {!confirmReset ? (
          <button
            type="button"
            onClick={() => setConfirmReset(true)}
            className="text-xs font-bold text-indigo-300 hover:text-rose-300 cursor-pointer"
          >
            {isAr ? 'عايز أبدأ خطة جديدة من الأول (الرجوع لشاشة الاختيار)' : 'Start a brand new plan from scratch'}
          </button>
        ) : (
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-rose-200">{isAr ? 'متأكد ترجع لشاشة اختيار الخطة؟' : 'Reset active plan view?'}</span>
            <button type="button" onClick={handleResetPlan} className="px-3 py-1 rounded-lg bg-rose-600 text-white text-xs font-bold cursor-pointer">
              {isAr ? 'أيوة، ارجع' : 'Yes, Reset'}
            </button>
            <button type="button" onClick={() => setConfirmReset(false)} className="px-3 py-1 rounded-lg bg-white/10 text-indigo-100 text-xs font-bold cursor-pointer">
              {isAr ? 'لا' : 'Cancel'}
            </button>
          </div>
        )}
        <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-indigo-100 cursor-pointer">
          {isAr ? 'إغلاق' : 'Done'}
        </button>
      </div>
    </ModalWrapper>
  );
};

// =========================================================================
// 4. ASK AI PLAN COPILOT MODAL (ALWAYS REQUIRES STUDENT APPROVAL)
// =========================================================================
export const AskAiModal: React.FC<{
  lang: Language;
  overview: StudyPlanOverview;
  onClose: () => void;
  onUpdated: (overview: StudyPlanOverview, snapshot: DashboardSnapshot, toast?: string) => void;
}> = ({ lang, overview, onClose, onUpdated }) => {
  const isAr = lang === 'ar';
  const [input, setInput] = useState('');
  const [pendingImage, setPendingImage] = useState<{ base64: string; mimeType: string; previewUrl: string } | null>(null);
  const [sentPreviewUrl, setSentPreviewUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [reply, setReply] = useState<string | null>(null);
  const [draftId, setDraftId] = useState<number | null>(null);
  const [operations, setOperations] = useState<Array<Record<string, unknown>>>([]);
  const [error, setError] = useState<string | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);

  const starterChips = isAr
    ? [
        'عندي واجب رياضيات جديد.',
        'عندي مشروع علوم لازم أسلمه الخميس.',
        'مش هقدر أذاكر النهارده.',
        'ممكن تنظملي باقي الأسبوع؟',
        'عايز أضيف وقت للعيلة يوم الجمعة.',
      ]
    : [
        'I have a new Math assignment.',
        'Science project due this Thursday.',
        "I can't study today.",
        'Can you rebalance the rest of my week?',
        'Add family time on Friday evening.',
      ];

  const handleImagePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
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

  const handleAsk = async (promptText?: string) => {
    const msg = (promptText ?? input).trim();
    const attached = pendingImage;
    if ((!msg && !attached) || loading) return;
    setLoading(true);
    setError(null);
    setReply(null);
    setOperations([]);
    setDraftId(null);
    setSentPreviewUrl(attached ? attached.previewUrl : null);
    setPendingImage(null);
    try {
      const res = await apiRequest<{
        draftId: number | null;
        reply: string;
        operations: Array<Record<string, unknown>>;
      }>('/api/study-plan/ai/ask', {
        method: 'POST',
        body: JSON.stringify({
          message: msg,
          language: lang,
          ...(attached ? { image: { base64: attached.base64, mimeType: attached.mimeType } } : {}),
        }),
      });
      setReply(res.reply);
      setDraftId(res.draftId);
      setOperations(res.operations || []);
      if (!promptText) setInput('');
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setLoading(false);
    }
  };

  const handleDecision = async (decision: 'approve' | 'reject') => {
    if (!draftId) return;
    setApplying(true);
    try {
      const res = await apiRequest<{
        messageAr: string;
        messageEn: string;
        overview: StudyPlanOverview;
        snapshot: DashboardSnapshot;
      }>(`/api/study-plan/drafts/${draftId}/decision`, {
        method: 'POST',
        body: JSON.stringify({ decision, weekOffset: overview.weekOffset }),
      });
      onUpdated(res.overview, res.snapshot, isAr ? res.messageAr : res.messageEn);
      if (decision === 'approve') {
        onClose();
      } else {
        setDraftId(null);
        setOperations([]);
      }
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setApplying(false);
    }
  };

  return (
    <ModalWrapper
      title={isAr ? 'اسأل الذكاء الاصطناعي عن جدولك' : 'Ask AI About Your Study Plan'}
      subtitle={
        isAr
          ? 'اكتب اللي حصل بطبيعتك أو ابعت صورة جدولك الأسبوعي، وهقترح عليك التعديل وتوافق عليه الأول.'
          : 'Describe changes naturally or attach your weekly schedule image — nothing applies without your approval.'
      }
      onClose={onClose}
    >
      <div className="flex items-start gap-2.5 p-3.5 rounded-2xl bg-[#100C2E] border border-violet-300/25">
        <Bot className="w-5 h-5 text-cyan-300 shrink-0 mt-0.5" />
        <p className="text-xs sm:text-sm font-semibold text-indigo-100 leading-relaxed">
          {isAr
            ? 'أهلاً بيك! احكيلي لو عندك واجب جديد، امتحان، ظرف النهارده، أو ارفع صورة جدول الحصص/الدروس الأسبوعي وأنا هقراه وأظبطلك التعديل.'
            : 'Hi! Tell me about a new assignment, exam, or schedule change — or upload a photo of your weekly timetable and I will extract the slots for your review.'}
        </p>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {starterChips.map((chip) => (
          <button
            key={chip}
            type="button"
            onClick={() => handleAsk(chip)}
            disabled={loading}
            className="px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/15 border border-violet-300/30 text-xs font-semibold text-indigo-100 cursor-pointer"
          >
            {chip}
          </button>
        ))}
      </div>

      {pendingImage && (
        <div className="flex items-center gap-3 p-2.5 rounded-xl bg-[#181343] border border-violet-300/30">
          <img
            src={pendingImage.previewUrl}
            alt={isAr ? 'صورة الجدول المختارة' : 'Schedule preview'}
            className="w-12 h-12 rounded-lg object-cover border border-white/20 shrink-0"
          />
          <div className="flex-1 min-w-0 text-xs font-bold text-white">
            {isAr ? 'صورة الجدول الأسبوعي جاهزة للإرسال للذكاء الاصطناعي' : 'Schedule image ready to analyze'}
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
          handleAsk();
        }}
        className="flex items-center gap-2"
      >
        <input
          ref={imageInputRef}
          type="file"
          accept="image/*"
          onChange={handleImagePick}
          className="hidden"
        />
        <button
          type="button"
          onClick={() => imageInputRef.current?.click()}
          disabled={loading}
          className="px-3 py-2.5 rounded-xl bg-violet-500/20 hover:bg-violet-500/30 border border-violet-300/35 text-violet-100 text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
          title={isAr ? 'ابعت صورة جدولك الأسبوعي' : 'Upload weekly schedule image'}
        >
          <ImagePlus className="w-4 h-4" />
          <span className="hidden sm:inline">{isAr ? 'صورة الجدول' : 'Schedule Photo'}</span>
        </button>
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={
            isAr
              ? 'اكتب طلبك هنا أو ابعت صورة جدولك الأسبوعي...'
              : 'Type your request or attach a weekly schedule photo...'
          }
          className="flex-1 px-3.5 py-2.5 text-sm bg-[#100C2E] border border-white/15 rounded-xl text-white placeholder:text-indigo-300/50 focus:outline-none focus:border-cyan-400/70"
        />
        <button
          type="submit"
          disabled={loading || (!input.trim() && !pendingImage)}
          className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer shrink-0"
        >
          <Send className="w-3.5 h-3.5" />
          <span>{loading ? '...' : isAr ? 'اسأل' : 'Ask'}</span>
        </button>
      </form>

      {error && <div className="p-3 rounded-xl bg-rose-500/20 border border-rose-400/40 text-xs text-rose-100">{error}</div>}

      {sentPreviewUrl && (
        <div className="flex items-center gap-2.5 p-2 rounded-xl bg-[#100C2E] border border-white/10">
          <img loading="lazy" decoding="async" src={sentPreviewUrl} alt={isAr ? 'الجدول المرسل' : 'Sent schedule'} className="w-12 h-12 rounded-lg object-cover border border-white/20" />
          <span className="text-xs font-semibold text-indigo-100">
            {loading
              ? isAr ? 'جاري قراءة صورة الجدول الأسبوعي بالذكاء الاصطناعي...' : 'Reading your schedule image...'
              : isAr ? 'تم فحص صورة الجدول الأسبوعي بنجاح' : 'Analyzed attached schedule image'}
          </span>
        </div>
      )}

      {reply && (
        <div className="p-4 rounded-2xl bg-[#100C2E] border border-violet-300/30 space-y-3">
          <div className="flex items-start gap-2">
            <Bot className="w-5 h-5 text-cyan-300 shrink-0 mt-0.5" />
            <p className="text-sm font-medium text-indigo-100 leading-relaxed whitespace-pre-line">{reply}</p>
          </div>

          {operations.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-white/10">
              <div className="text-xs font-extrabold text-cyan-200">
                {isAr ? 'التعديلات المقترحة (تحتاج موافقتك):' : 'Proposed Changes (Approval Required):'}
              </div>
              {operations.map((op, i) => (
                <div key={i} className="px-3 py-2 rounded-xl bg-[#181343] border border-white/10 text-xs text-indigo-100 font-semibold">
                  • {String(op.humanSummaryAr || op.title || op.opType)}
                </div>
              ))}

              {draftId && (
                <div className="flex flex-wrap items-center gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => handleDecision('approve')}
                    disabled={applying}
                    className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{applying ? '...' : isAr ? 'موافق، نفذ التعديل' : 'Approve Changes'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDecision('reject')}
                    disabled={applying}
                    className="px-4 py-2 rounded-full bg-white/10 hover:bg-white/15 text-indigo-100 text-xs font-bold cursor-pointer"
                  >
                    {isAr ? 'إلغاء' : 'Cancel'}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </ModalWrapper>
  );
};

// =========================================================================
// 5. SMART RESCHEDULE MODAL
// =========================================================================
export const RescheduleModal: React.FC<{
  lang: Language;
  overview: StudyPlanOverview;
  onClose: () => void;
  onUpdated: (overview: StudyPlanOverview, snapshot: DashboardSnapshot, toast?: string) => void;
}> = ({ lang, overview, onClose, onUpdated }) => {
  const isAr = lang === 'ar';
  const [loading, setLoading] = useState(true);
  const [proposal, setProposal] = useState<RescheduleProposal | null>(null);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const loadPreview = async () => {
      try {
        const res = await apiRequest<RescheduleProposal>('/api/study-plan/reschedule/preview', { method: 'POST' });
        setProposal(res);
      } catch (err) {
        setError(getLocalizedError(err, lang));
      } finally {
        setLoading(false);
      }
    };
    loadPreview();
  }, [lang]);

  const handleDecision = async (decision: 'approve' | 'reject') => {
    if (!proposal?.draftId) {
      onClose();
      return;
    }
    setApplying(true);
    try {
      const res = await apiRequest<{
        messageAr: string;
        messageEn: string;
        overview: StudyPlanOverview;
        snapshot: DashboardSnapshot;
      }>(`/api/study-plan/drafts/${proposal.draftId}/decision`, {
        method: 'POST',
        body: JSON.stringify({ decision, weekOffset: overview.weekOffset }),
      });
      onUpdated(res.overview, res.snapshot, isAr ? res.messageAr : res.messageEn);
      onClose();
    } catch (err) {
      setError(getLocalizedError(err, lang));
      setApplying(false);
    }
  };

  return (
    <ModalWrapper
      title={isAr ? 'إعادة جدولة المهام المتأخرة أو المتأجلة' : 'Smart Reschedule Proposal'}
      subtitle={isAr ? 'راجع المواعيد الجديدة المقترحة (بدون تعارض مع التزاماتك الثابتة) ووافق لو مناسباك.' : 'Review conflict-free slots before updating your plan.'}
      onClose={onClose}
    >
      {loading && <div className="py-10 text-center text-sm text-indigo-200">{isAr ? 'جاري مراجعة الجدول...' : 'Analyzing open slots...'}</div>}
      {error && <div className="p-3 rounded-xl bg-rose-500/20 border border-rose-400/40 text-xs text-rose-100">{error}</div>}

      {proposal && (
        <div className="space-y-4">
          <div className="p-3.5 rounded-2xl bg-[#100C2E] border border-violet-300/30 text-sm font-bold text-white">
            {isAr ? proposal.summaryAr : proposal.summaryEn}
          </div>

          {proposal.insufficientTimeNoteAr && (
            <div className="p-3.5 rounded-xl bg-amber-500/15 border border-amber-400/35 text-xs text-amber-100 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
              <span>{proposal.insufficientTimeNoteAr}</span>
            </div>
          )}

          {proposal.moves.length > 0 && (
            <div className="space-y-2">
              {proposal.moves.map((m) => (
                <div key={m.taskId} className="p-3 rounded-xl bg-[#181343] border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                  <div>
                    <div className="font-bold text-white text-sm">{m.title}</div>
                    <div className="text-indigo-200/80 mt-0.5">{m.reasonAr}</div>
                  </div>
                  <div className="text-end shrink-0 tabular-nums">
                    <div className="line-through text-indigo-300/50">{m.oldDate} ({m.oldTime})</div>
                    <div className="font-bold text-emerald-300">
                      ← {m.newDate} ({m.newStartTime}–{m.newEndTime})
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-white/10">
            <button
              type="button"
              onClick={() => handleDecision('reject')}
              disabled={applying}
              className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-indigo-100 cursor-pointer"
            >
              {proposal.hasChanges ? (isAr ? 'خلي الجدول زي ما هو' : 'Reject') : (isAr ? 'إغلاق' : 'Close')}
            </button>
            {proposal.hasChanges && (
              <button
                type="button"
                onClick={() => handleDecision('approve')}
                disabled={applying}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{applying ? '...' : isAr ? 'تمام، حدث الجدول!' : 'Approve & Update Schedule'}</span>
              </button>
            )}
          </div>
        </div>
      )}
    </ModalWrapper>
  );
};

// =========================================================================
// 6. ALL TASKS & LONG-TERM PROJECTS MODAL
// =========================================================================
export const TasksAndProjectsModal: React.FC<{
  lang: Language;
  initialTab?: 'tasks' | 'projects';
  overview: StudyPlanOverview;
  onClose: () => void;
  onUpdated: (overview: StudyPlanOverview, snapshot: DashboardSnapshot | null, toast?: string) => void;
  onUpdateTaskStatus: (taskId: number, status: 'completed' | 'partial' | 'postponed') => void;
  onNavigate: (nav: NavSection) => void;
  onOpenQuiz: (quizId: number) => void;
}> = ({ lang, initialTab = 'tasks', overview, onClose, onUpdated, onUpdateTaskStatus, onNavigate, onOpenQuiz }) => {
  const isAr = lang === 'ar';
  const [tab, setTab] = useState<'tasks' | 'projects'>(initialTab);
  const [filter, setFilter] = useState<'all' | 'pending' | 'partial' | 'completed' | 'postponed'>('all');

  // Add Project Form
  const [projTitle, setProjTitle] = useState('');
  const [projType, setProjType] = useState('project');
  const [projSubjId, setProjSubjId] = useState('');
  const [projDeadline, setProjDeadline] = useState(overview.days[5]?.date || overview.today);
  const [projPriority, setProjPriority] = useState('high');
  const [projMinutes, setProjMinutes] = useState(90);
  const [savingProj, setSavingProj] = useState(false);

  // AI Project Stages Draft
  const [splittingId, setSplittingId] = useState<number | null>(null);
  const [stageDraft, setStageDraft] = useState<{
    draftId: number;
    projectTitle: string;
    deadline: string;
    stages: Array<{ title: string; description: string; scheduledDate: string; dayNameAr: string; startTime: string; endTime: string; durationMinutes: number }>;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const filteredTasks = overview.tasks.filter((t) => {
    if (filter === 'all') return true;
    if (filter === 'postponed') return t.status === 'postponed' || t.status === 'missed';
    if (filter === 'pending') return t.status === 'pending' || t.status === 'in_progress';
    return t.status === filter;
  });

  const handleAddProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!projTitle.trim()) return;
    setSavingProj(true);
    setError(null);
    try {
      const res = await apiRequest<{ overview: StudyPlanOverview; messageAr: string }>('/api/study-plan/projects', {
        method: 'POST',
        body: JSON.stringify({
          title: projTitle.trim(),
          projectType: projType,
          subjectId: projSubjId ? Number(projSubjId) : null,
          deadline: projDeadline,
          priority: projPriority,
          estimatedMinutes: projMinutes,
        }),
      });
      setProjTitle('');
      onUpdated(res.overview, null, res.messageAr);
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setSavingProj(false);
    }
  };

  const handleSplitStages = async (proj: StudyProjectItem) => {
    setSplittingId(proj.id);
    setError(null);
    try {
      const res = await apiRequest<{
        draftId: number;
        projectTitle: string;
        deadline: string;
        stages: Array<{ title: string; description: string; scheduledDate: string; dayNameAr: string; startTime: string; endTime: string; durationMinutes: number }>;
      }>(`/api/study-plan/projects/${proj.id}/ai-stages`, { method: 'POST' });
      setStageDraft(res);
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setSplittingId(null);
    }
  };

  const handleApproveStages = async (decision: 'approve' | 'reject') => {
    if (!stageDraft) return;
    try {
      const res = await apiRequest<{ overview: StudyPlanOverview; snapshot: DashboardSnapshot; messageAr: string }>(
        `/api/study-plan/drafts/${stageDraft.draftId}/decision`,
        { method: 'POST', body: JSON.stringify({ decision, weekOffset: overview.weekOffset }) }
      );
      onUpdated(res.overview, res.snapshot, res.messageAr);
      setStageDraft(null);
    } catch (err) {
      setError(getLocalizedError(err, lang));
    }
  };

  const handleProjectStatus = async (id: number, status: string) => {
    const res = await apiRequest<{ overview: StudyPlanOverview }>(`/api/study-plan/projects/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    onUpdated(res.overview, null);
  };

  return (
    <ModalWrapper
      title={isAr ? 'مهامي والمشاريع والتكليفات' : 'All Tasks & Long-Term Projects'}
      subtitle={isAr ? 'المشاريع والتكليفات الكبيرة مفصولة عن مهام المذاكرة اليومية وتقدر تقسمها لمراحل بضغطة.' : 'Daily tasks and long-term projects/exams kept cleanly organized.'}
      onClose={onClose}
      maxWidth="max-w-3xl"
    >
      <div className="flex items-center gap-2 border-b border-white/10 pb-3">
        <button
          type="button"
          onClick={() => setTab('tasks')}
          className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer ${
            tab === 'tasks' ? 'bg-[#7C3AED] text-white' : 'bg-white/10 text-indigo-200 hover:bg-white/15'
          }`}
        >
          {isAr ? `كل المهام (${overview.tasks.length})` : `All Tasks (${overview.tasks.length})`}
        </button>
        <button
          type="button"
          onClick={() => setTab('projects')}
          className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer ${
            tab === 'projects' ? 'bg-[#7C3AED] text-white' : 'bg-white/10 text-indigo-200 hover:bg-white/15'
          }`}
        >
          {isAr ? `المشاريع والتكليفات والامتحانات (${overview.projects.length})` : `Projects & Exams (${overview.projects.length})`}
        </button>
      </div>

      {error && <div className="p-3 rounded-xl bg-rose-500/20 border border-rose-400/40 text-xs text-rose-100">{error}</div>}

      {tab === 'tasks' ? (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: 'all', label: isAr ? 'الكل' : 'All' },
              { id: 'pending', label: isAr ? 'لسه معملتهاش' : 'Pending' },
              { id: 'partial', label: isAr ? 'نصها' : 'Partial' },
              { id: 'completed', label: isAr ? 'خلصت' : 'Completed' },
              { id: 'postponed', label: isAr ? 'متأجلة' : 'Postponed' },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id as typeof filter)}
                className={`px-3 py-1 rounded-full text-xs font-bold border cursor-pointer ${
                  filter === f.id ? 'bg-cyan-500/25 text-cyan-100 border-cyan-400/50' : 'bg-[#100C2E] text-indigo-200 border-white/15'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {filteredTasks.length === 0 ? (
            <div className="p-6 text-center text-xs text-indigo-300 bg-[#100C2E] border border-white/10 rounded-xl">
              {isAr ? 'مفيش مهام في التصنيف ده حالياً.' : 'No tasks in this filter.'}
            </div>
          ) : (
            <div className="space-y-2">
              {filteredTasks.map((t) => {
                const pr = getPriorityMeta(t.priority, lang);
                const st = getStatusLabel(t.status, lang);
                return (
                  <div key={t.id} className="p-3 rounded-xl border border-white/10 bg-[#181343] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5 mb-1">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${st.badge}`}>{st.label}</span>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${pr.badge}`}>{pr.label}</span>
                        {t.deadline && (
                          <span className="text-[10px] font-bold text-rose-300 tabular-nums">
                            {isAr ? 'موعد:' : 'Due:'} {t.deadline}
                          </span>
                        )}
                      </div>
                      <div className={`text-sm font-bold ${t.status === 'completed' ? 'line-through text-indigo-300/50' : 'text-white'}`}>
                        {t.title}
                      </div>
                      <div className="text-xs text-indigo-200/80 tabular-nums">
                        {t.scheduled_date} · {formatTimeShort(t.start_time)}–{formatTimeShort(t.end_time)}
                        {t.subject_name_ar || t.subject_name ? ` · ${isAr ? t.subject_name_ar || t.subject_name : t.subject_name}` : ''}
                      </div>
                    </div>

                    {t.status !== 'completed' && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button type="button" onClick={() => onUpdateTaskStatus(t.id, 'completed')} className="px-2.5 py-1 rounded-lg bg-emerald-500 text-white text-[11px] font-bold cursor-pointer">
                          {isAr ? 'خلصت' : 'Done'}
                        </button>
                        <button type="button" onClick={() => onUpdateTaskStatus(t.id, 'partial')} className="px-2.5 py-1 rounded-lg bg-amber-500/20 text-amber-200 border border-amber-400/35 text-[11px] font-bold cursor-pointer">
                          50%
                        </button>
                        <button type="button" onClick={() => onUpdateTaskStatus(t.id, 'postponed')} className="px-2.5 py-1 rounded-lg bg-rose-500/20 text-rose-200 border border-rose-400/35 text-[11px] font-bold cursor-pointer">
                          {isAr ? 'تأجيل' : 'Postpone'}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Cross-Module Integration Strip */}
          {(overview.upcomingQuizzes.length > 0 || overview.materials.length > 0) && (
            <div className="p-3.5 rounded-2xl bg-[#100C2E] border border-white/10 space-y-2">
              <div className="text-xs font-bold text-white">
                {isAr ? 'ربط مباشر بموادك واختباراتك في SmartEdu:' : 'Connected Materials & Quizzes:'}
              </div>
              <div className="flex flex-wrap gap-2">
                {overview.upcomingQuizzes.slice(0, 3).map((q) => (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenQuiz(q.id);
                    }}
                    className="px-3 py-1 rounded-full bg-violet-500/20 border border-violet-400/35 text-xs font-semibold text-violet-100 hover:bg-violet-500/30 cursor-pointer"
                  >
                    {isAr ? `اختبار: ${q.title}` : `Quiz: ${q.title}`}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onNavigate('materials');
                  }}
                  className="px-3 py-1 rounded-full bg-cyan-500/20 border border-cyan-400/35 text-xs font-semibold text-cyan-100 cursor-pointer"
                >
                  {isAr ? `موادي (${overview.materials.length})` : `My Materials (${overview.materials.length})`}
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <form onSubmit={handleAddProject} className="p-4 rounded-2xl bg-[#100C2E] border border-white/10 space-y-3">
            <div className="text-xs font-extrabold text-cyan-200">{isAr ? 'إضافة تكليف، مشروع، بحث، أو امتحان' : 'Add Assignment, Project, or Exam'}</div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input
                type="text"
                value={projTitle}
                onChange={(e) => setProjTitle(e.target.value)}
                placeholder={isAr ? 'مثلاً: مشروع العلوم أو امتحان العربي' : 'Title'}
                className="sm:col-span-2 px-3 py-2 text-sm bg-[#181343] border border-white/15 rounded-xl text-white placeholder:text-indigo-300/50"
              />
              <select value={projType} onChange={(e) => setProjType(e.target.value)} className="px-3 py-2 text-sm bg-[#181343] border border-white/15 rounded-xl text-white">
                <option value="project" className="bg-[#100C2E]">{isAr ? 'مشروع' : 'Project'}</option>
                <option value="assignment" className="bg-[#100C2E]">{isAr ? 'تكليف / واجب كبير' : 'Assignment'}</option>
                <option value="research" className="bg-[#100C2E]">{isAr ? 'بحث' : 'Research'}</option>
                <option value="presentation" className="bg-[#100C2E]">{isAr ? 'عرض تقديمي' : 'Presentation'}</option>
                <option value="exam" className="bg-[#100C2E]">{isAr ? 'امتحان قادم' : 'Exam'}</option>
              </select>
              <select value={projSubjId} onChange={(e) => setProjSubjId(e.target.value)} className="px-3 py-2 text-sm bg-[#181343] border border-white/15 rounded-xl text-white">
                <option value="" className="bg-[#100C2E]">{isAr ? 'عام' : 'General'}</option>
                {overview.subjects.map((s) => (
                  <option key={s.id} value={s.id} className="bg-[#100C2E]">{isAr ? s.name_ar : s.name}</option>
                ))}
              </select>
              <input type="date" value={projDeadline} onChange={(e) => setProjDeadline(e.target.value)} className="px-3 py-2 text-sm bg-[#181343] border border-white/15 rounded-xl text-white tabular-nums" />
              <div className="flex items-center gap-2">
                <select value={projPriority} onChange={(e) => setProjPriority(e.target.value)} className="flex-1 px-2.5 py-2 text-xs bg-[#181343] border border-white/15 rounded-xl text-white">
                  <option value="high" className="bg-[#100C2E]">{isAr ? 'عالية' : 'High'}</option>
                  <option value="medium" className="bg-[#100C2E]">{isAr ? 'متوسطة' : 'Medium'}</option>
                </select>
                <input type="number" min={30} max={360} value={projMinutes} onChange={(e) => setProjMinutes(Number(e.target.value))} className="w-16 px-2 py-2 text-xs bg-[#181343] border border-white/15 rounded-xl text-white tabular-nums" />
              </div>
            </div>
            <button type="submit" disabled={savingProj} className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white text-xs font-bold cursor-pointer">
              {savingProj ? '...' : isAr ? '+ حفظ التكليف' : '+ Save Deliverable'}
            </button>
          </form>

          {stageDraft && (
            <div className="p-4 rounded-2xl bg-emerald-500/15 border border-emerald-400/35 space-y-3">
              <div className="text-sm font-extrabold text-emerald-100">
                {isAr ? `تقسيم مقترح لمشروع "${stageDraft.projectTitle}" قبل ${stageDraft.deadline}:` : `Proposed stages for "${stageDraft.projectTitle}":`}
              </div>
              <div className="space-y-1.5">
                {stageDraft.stages.map((st, idx) => (
                  <div key={idx} className="p-2.5 rounded-xl bg-[#100C2E] border border-emerald-400/25 text-xs">
                    <div className="font-bold text-white">{st.title}</div>
                    <div className="text-indigo-200/80 tabular-nums">
                      {st.dayNameAr} ({st.scheduledDate}) · {st.startTime}–{st.endTime} · {st.durationMinutes} {isAr ? 'دقيقة' : 'm'}
                    </div>
                  </div>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => handleApproveStages('approve')} className="px-4 py-1.5 rounded-full bg-emerald-500 text-white text-xs font-bold cursor-pointer">
                  {isAr ? 'موافق، ضيف المراحل لجدولي' : 'Approve & Add Stages'}
                </button>
                <button type="button" onClick={() => handleApproveStages('reject')} className="px-4 py-1.5 rounded-full bg-white/10 border border-white/20 text-indigo-100 text-xs font-bold cursor-pointer">
                  {isAr ? 'إلغاء' : 'Cancel'}
                </button>
              </div>
            </div>
          )}

          {overview.projects.length === 0 ? (
            <div className="p-6 text-center text-xs text-indigo-300 bg-[#100C2E] border border-white/10 rounded-xl">
              {isAr ? 'لسه مفيش مشاريع أو امتحانات جاية مسجلة.' : 'No pending projects or exams yet.'}
            </div>
          ) : (
            <div className="space-y-2.5">
              {overview.projects.map((p) => (
                <div key={p.id} className="p-3.5 rounded-2xl border border-white/10 bg-[#181343] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 mb-1">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-200 border border-amber-400/35">
                        {p.project_type === 'exam' ? (isAr ? 'امتحان' : 'Exam') : (isAr ? 'مشروع / تكليف' : 'Project')}
                      </span>
                      <span className="text-[11px] font-bold text-rose-300 tabular-nums">
                        {isAr ? 'التسليم:' : 'Due:'} {p.deadline}
                      </span>
                    </div>
                    <div className={`text-sm font-bold ${p.status === 'completed' ? 'line-through text-indigo-300/50' : 'text-white'}`}>{p.title}</div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {p.status !== 'completed' && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleSplitStages(p)}
                          disabled={splittingId === p.id}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-violet-500/20 hover:bg-violet-500/30 text-violet-100 text-[11px] font-bold cursor-pointer"
                        >
                          <Sparkles className="w-3.5 h-3.5 text-cyan-300" />
                          <span>{splittingId === p.id ? '...' : isAr ? 'قسّمه لمراحل بالذكاء الاصطناعي' : 'AI Split Stages'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleProjectStatus(p.id, 'completed')}
                          className="px-3 py-1.5 rounded-xl bg-emerald-500 text-white text-[11px] font-bold cursor-pointer"
                        >
                          {isAr ? 'خلصته' : 'Done'}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </ModalWrapper>
  );
};

// =========================================================================
// 7. DAILY INBOX MODAL
// =========================================================================
export const DailyInboxModal: React.FC<{
  lang: Language;
  overview: StudyPlanOverview;
  onClose: () => void;
  onUpdated: (overview: StudyPlanOverview, snapshot: DashboardSnapshot | null, toast?: string) => void;
}> = ({ lang, overview, onClose, onUpdated }) => {
  const isAr = lang === 'ar';
  const [rawText, setRawText] = useState('');
  const [saving, setSaving] = useState(false);
  const [schedulingId, setSchedulingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleAddInbox = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rawText.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const res = await apiRequest<{ overview: StudyPlanOverview; messageAr: string }>('/api/study-plan/inbox', {
        method: 'POST',
        body: JSON.stringify({ rawText: rawText.trim(), useAi: true }),
      });
      setRawText('');
      onUpdated(res.overview, null, res.messageAr);
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setSaving(false);
    }
  };

  const handleScheduleItem = async (id: number) => {
    setSchedulingId(id);
    setError(null);
    try {
      const res = await apiRequest<{ overview: StudyPlanOverview; snapshot: DashboardSnapshot; messageAr: string }>(
        `/api/study-plan/inbox/${id}/schedule`,
        { method: 'POST', body: JSON.stringify({ scheduledDate: overview.today }) }
      );
      onUpdated(res.overview, res.snapshot, res.messageAr);
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setSchedulingId(null);
    }
  };

  const typeLabel = (t: string) => {
    const map: Record<string, string> = {
      new_lesson: isAr ? 'درس جديد' : 'New Lesson',
      homework: isAr ? 'واجب' : 'Homework',
      project: isAr ? 'مشروع' : 'Project',
      exam: isAr ? 'امتحان' : 'Exam',
      personal: isAr ? 'موعد شخصي' : 'Personal',
    };
    return map[t] || t;
  };

  return (
    <ModalWrapper
      title={isAr ? 'صندوق الإضافات اليومي' : 'Daily Responsibility Inbox'}
      subtitle={isAr ? 'عندك حاجة جديدة محتاج تضيفها؟ اكتبها بسرعة والنظام هيصنفها ويجدولها في أنسب وقت.' : 'Capture new lessons, homework, projects, exams, or personal errands anytime.'}
      onClose={onClose}
    >
      {error && <div className="p-3 rounded-xl bg-rose-500/20 border border-rose-400/40 text-xs text-rose-100">{error}</div>}
      <form onSubmit={handleAddInbox} className="flex flex-col sm:flex-row gap-2">
        <input
          type="text"
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
          placeholder={isAr ? 'مثلاً: المدرس ادانا واجب كيمياء تسليمه بعد بكرة...' : 'e.g., Chemistry homework due Thursday...'}
          className="flex-1 px-3.5 py-2.5 text-sm bg-[#100C2E] border border-white/15 rounded-xl text-white placeholder:text-indigo-300/50"
        />
        <button
          type="submit"
          disabled={saving || !rawText.trim()}
          className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
        >
          {saving ? '...' : isAr ? 'صنّف واحفظ' : 'Classify & Save'}
        </button>
      </form>

      <div className="space-y-2">
        <div className="text-xs font-bold text-white">
          {isAr ? `الحاجات اللي لسه متجدولتش (${overview.inboxItems.length})` : `Unscheduled Inbox (${overview.inboxItems.length})`}
        </div>
        {overview.inboxItems.length === 0 ? (
          <div className="p-6 text-center text-xs text-indigo-300 bg-[#100C2E] rounded-2xl border border-white/10">
            {isAr ? 'الصندوق فاضي دلوقتي — أي حاجة جديدة تظهرلك في يومك ضيفها هنا فوراً.' : 'Your daily inbox is clear.'}
          </div>
        ) : (
          overview.inboxItems.map((item: DailyInboxItem) => (
            <div key={item.id} className="p-3.5 rounded-2xl bg-[#181343] border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-1.5 mb-1">
                  <span className="px-2 py-0.5 rounded-full bg-violet-500/20 text-violet-200 border border-violet-400/35 text-[10px] font-bold">
                    {typeLabel(item.item_type)}
                  </span>
                  {item.deadline && <span className="text-[10px] text-rose-300 font-bold tabular-nums">{item.deadline}</span>}
                </div>
                <div className="text-sm font-bold text-white">{item.title}</div>
                <div className="text-xs text-indigo-200/80 tabular-nums">{item.estimated_minutes} {isAr ? 'دقيقة' : 'min'}</div>
              </div>
              <button
                type="button"
                onClick={() => handleScheduleItem(item.id)}
                disabled={schedulingId === item.id}
                className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold cursor-pointer shrink-0"
              >
                {schedulingId === item.id ? '...' : isAr ? 'جدولها دلوقتي' : 'Schedule Now'}
              </button>
            </div>
          ))
        )}
      </div>
    </ModalWrapper>
  );
};

// =========================================================================
// 8. DAILY FOLLOW-UP & NOTIFICATION PREFERENCES MODALS
// =========================================================================
export const DailyFollowupModal: React.FC<{
  lang: Language;
  overview: StudyPlanOverview;
  onClose: () => void;
  onUpdated: (overview: StudyPlanOverview, snapshot: DashboardSnapshot, toast?: string) => void;
}> = ({ lang, overview, onClose, onUpdated }) => {
  const isAr = lang === 'ar';
  const [statuses, setStatuses] = useState<Record<number, string>>(() => {
    const init: Record<number, string> = {};
    overview.todayTasks.forEach((t) => {
      init[t.id] = t.status === 'completed' ? 'completed' : t.status === 'partial' ? 'partial' : 'completed';
    });
    return init;
  });
  const [saving, setSaving] = useState(false);
  const [proposal, setProposal] = useState<RescheduleProposal | null>(null);

  const handleSave = async () => {
    setSaving(true);
    try {
      const items = overview.todayTasks.map((t) => ({
        taskId: t.id,
        status: statuses[t.id] || t.status,
      }));
      const res = await apiRequest<{
        proposal: RescheduleProposal | null;
        messageAr: string;
        overview: StudyPlanOverview;
        snapshot: DashboardSnapshot;
      }>('/api/study-plan/daily-followup', {
        method: 'POST',
        body: JSON.stringify({ items }),
      });
      onUpdated(res.overview, res.snapshot, res.messageAr);
      if (res.proposal && res.proposal.hasChanges) {
        setProposal(res.proposal);
      } else {
        onClose();
      }
    } finally {
      setSaving(false);
    }
  };

  const handleApproveProposal = async (decision: 'approve' | 'reject') => {
    if (!proposal?.draftId) {
      onClose();
      return;
    }
    const res = await apiRequest<{ overview: StudyPlanOverview; snapshot: DashboardSnapshot; messageAr: string }>(
      `/api/study-plan/drafts/${proposal.draftId}/decision`,
      { method: 'POST', body: JSON.stringify({ decision, weekOffset: overview.weekOffset }) }
    );
    onUpdated(res.overview, res.snapshot, res.messageAr);
    onClose();
  };

  return (
    <ModalWrapper
      title={isAr ? 'تقييم ومتابعة اليوم' : 'End-of-Day Follow-up'}
      subtitle={isAr ? 'علم على الحاجات اللي خلصتها النهارده، ولو في حاجة ملحقتش هنقترح نوزعها على باقي الأسبوع (بما فيهم الجمعة والسبت لو حبيت).' : 'Review today’s tasks and redistribute unfinished items with your approval.'}
      onClose={onClose}
    >
      {proposal ? (
        <div className="space-y-3">
          <div className="p-3.5 rounded-2xl bg-amber-500/15 border border-amber-400/35 text-sm font-bold text-amber-100">
            {isAr ? proposal.summaryAr : proposal.summaryEn}
          </div>
          {proposal.moves.map((m) => (
            <div key={m.taskId} className="p-3 rounded-xl bg-[#181343] border border-white/10 text-xs flex items-center justify-between">
              <span className="font-bold text-white">{m.title}</span>
              <span className="font-bold text-emerald-300 tabular-nums">{m.newDate} ({m.newStartTime}–{m.newEndTime})</span>
            </div>
          ))}
          <div className="flex items-center justify-end gap-2 pt-2">
            <button type="button" onClick={() => handleApproveProposal('reject')} className="px-4 py-2 rounded-xl bg-white/10 text-indigo-100 text-xs font-bold cursor-pointer">
              {isAr ? 'سيبهم محفوظين بس' : 'Keep Unscheduled'}
            </button>
            <button type="button" onClick={() => handleApproveProposal('approve')} className="px-5 py-2 rounded-full bg-emerald-500 text-white text-xs font-bold cursor-pointer">
              {isAr ? 'موافق، وزّعهم في الجدول' : 'Approve Redistribution'}
            </button>
          </div>
        </div>
      ) : overview.todayTasks.length === 0 ? (
        <div className="p-6 text-center text-xs text-indigo-300">
          {isAr ? 'مفيش مهام متسجلة لليوم النهارده.' : 'No tasks scheduled today.'}
        </div>
      ) : (
        <div className="space-y-3">
          {overview.todayTasks.map((t) => (
            <div key={t.id} className="p-3 rounded-xl bg-[#100C2E] border border-white/10 space-y-2">
              <div className="text-sm font-bold text-white">{t.title}</div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {[
                  { id: 'completed', label: isAr ? 'خلصتها' : 'Completed' },
                  { id: 'partial', label: isAr ? 'خلصت جزء' : 'Partial' },
                  { id: 'missed', label: isAr ? 'ملحقتش' : 'Not Done' },
                  { id: 'postponed', label: isAr ? 'أجّلتها' : 'Postponed' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setStatuses((prev) => ({ ...prev, [t.id]: opt.id }))}
                    className={`py-1.5 px-2 rounded-lg text-xs font-bold border cursor-pointer ${
                      statuses[t.id] === opt.id
                        ? 'bg-[#7C3AED] text-white border-[#7C3AED]'
                        : 'bg-[#181343] text-indigo-200 border-white/15'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          ))}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl bg-white/10 text-indigo-100 text-xs font-bold cursor-pointer">
              {isAr ? 'إلغاء' : 'Cancel'}
            </button>
            <button type="button" onClick={handleSave} disabled={saving} className="px-5 py-2 rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white text-xs font-bold cursor-pointer">
              {saving ? '...' : isAr ? 'حفظ متابعة اليوم' : 'Save Daily Follow-up'}
            </button>
          </div>
        </div>
      )}
    </ModalWrapper>
  );
};

export const NotificationPrefsModal: React.FC<{
  lang: Language;
  preferences: StudyPlanPreferences;
  onClose: () => void;
  onSaved: (overview: StudyPlanOverview, toast?: string) => void;
}> = ({ lang, preferences, onClose, onSaved }) => {
  const isAr = lang === 'ar';
  const [prefs, setPrefs] = useState({
    notify_plan_reminders: preferences.notify_plan_reminders ?? 1,
    notify_deadlines: preferences.notify_deadlines ?? 1,
    notify_missed: preferences.notify_missed ?? 1,
    notify_ai: preferences.notify_ai ?? 1,
  });
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await apiRequest<{ overview: StudyPlanOverview; messageAr: string }>('/api/study-plan/preferences', {
        method: 'PATCH',
        body: JSON.stringify({
          notifyPlanReminders: prefs.notify_plan_reminders,
          notifyDeadlines: prefs.notify_deadlines,
          notifyMissed: prefs.notify_missed,
          notifyAi: prefs.notify_ai,
        }),
      });
      onSaved(res.overview, res.messageAr);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const rows = [
    { key: 'notify_plan_reminders' as const, labelAr: 'تذكير بجلسات المذاكرة المجدولة', labelEn: 'Scheduled study session reminders' },
    { key: 'notify_deadlines' as const, labelAr: 'تنبيهات اقتراب مواعيد المشاريع والامتحانات', labelEn: 'Upcoming project & exam deadline alerts' },
    { key: 'notify_missed' as const, labelAr: 'تذكير لطيف بالمهام المتأجلة', labelEn: 'Gentle reminders for postponed tasks' },
    { key: 'notify_ai' as const, labelAr: 'اقتراحات الذكاء الاصطناعي لتظبيط الجدول', labelEn: 'AI schedule improvement suggestions' },
  ];

  return (
    <ModalWrapper
      title={isAr ? 'تفضيلات التنبيهات' : 'Plan Notification Preferences'}
      subtitle={isAr ? 'اختار التنبيهات المفيدة والمشجعة اللي تحب توصلك.' : 'Choose which helpful reminders you receive.'}
      onClose={onClose}
    >
      <div className="space-y-2.5">
        {rows.map((r) => (
          <label key={r.key} className="flex items-center justify-between p-3.5 rounded-xl bg-[#100C2E] border border-white/10 cursor-pointer hover:border-violet-400/40">
            <span className="text-sm font-semibold text-white flex items-center gap-2">
              <Bell className="w-4 h-4 text-cyan-300" />
              <span>{isAr ? r.labelAr : r.labelEn}</span>
            </span>
            <input
              type="checkbox"
              checked={prefs[r.key] === 1}
              onChange={(e) => setPrefs((prev) => ({ ...prev, [r.key]: e.target.checked ? 1 : 0 }))}
              className="w-4 h-4 accent-[#8B5CF6]"
            />
          </label>
        ))}
      </div>
      <div className="flex justify-end gap-2 pt-2">
        <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl bg-white/10 text-indigo-100 text-xs font-bold cursor-pointer">
          {isAr ? 'إلغاء' : 'Cancel'}
        </button>
        <button type="button" onClick={handleSave} disabled={saving} className="px-5 py-2 rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white text-xs font-bold cursor-pointer">
          {saving ? '...' : isAr ? 'حفظ التفضيلات' : 'Save Preferences'}
        </button>
      </div>
    </ModalWrapper>
  );
};
