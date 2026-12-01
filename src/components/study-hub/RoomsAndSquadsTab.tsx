import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  Flag,
  Headphones,
  Loader2,
  Lock,
  LogOut,
  MessageSquare,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Send,
  Sparkles,
  Target,
  UserCheck,
  UserPlus,
  Users,
  Wifi,
  X,
} from 'lucide-react';
import { apiRequest, getAuthToken, getLocalizedError } from '../../api';
import { playSfx } from '../../utils/soundEngine';
import { HubRoomItem, HubSquadItem, Language } from '../../types';
import { HubAvatar, STUDY_HUB_MEDIA } from './StudyHubArtwork';

function useHubRealtimeChannel(
  channel: string | null,
  onEvent: (type: string, payload: Record<string, any>) => void
) {
  const [connected, setConnected] = useState(false);
  const [livePeers, setLivePeers] = useState(1);
  const handlerRef = React.useRef(onEvent);
  handlerRef.current = onEvent;

  useEffect(() => {
    if (!channel) {
      setConnected(false);
      return;
    }

    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let unmounted = false;
    let attempt = 0;
    const MAX_ATTEMPTS = 6;

    const clearTimer = () => {
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
    };

    const scheduleReconnect = () => {
      if (unmounted || attempt >= MAX_ATTEMPTS) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      clearTimer();
      const delay = Math.min(30000, 2500 * Math.pow(2, attempt));
      attempt += 1;
      reconnectTimer = window.setTimeout(connect, delay);
    };

    const connect = () => {
      if (unmounted) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      clearTimer();
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const token = getAuthToken();
      ws = new WebSocket(`${protocol}//${window.location.host}/ws/hub`);

      ws.onopen = () => {
        if (unmounted) return;
        attempt = 0;
        if (token) {
          ws?.send(JSON.stringify({ type: 'auth', token }));
        }
        setConnected(true);
        ws?.send(JSON.stringify({ type: 'subscribe', channel }));
      };

      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(String(evt.data || '{}'));
          if (
            (msg.type === 'subscribed' || msg.type === 'ws:presence') &&
            typeof msg.onlineCount === 'number'
          ) {
            setLivePeers(Math.max(1, msg.onlineCount));
            return;
          }
          if (msg.type === 'presence' && typeof msg.payload?.onlineCount === 'number') {
            setLivePeers(Math.max(1, msg.payload.onlineCount));
            return;
          }
          if (msg.type && msg.payload) {
            handlerRef.current(msg.type, msg.payload);
          }
        } catch {
          // ignore malformed frames
        }
      };

      ws.onclose = () => {
        if (unmounted) return;
        setConnected(false);
        scheduleReconnect();
      };

      ws.onerror = () => {
        ws?.close();
      };
    };

    const handleResume = () => {
      if (unmounted) return;
      if (document.hidden || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
      if (!ws || ws.readyState === WebSocket.CLOSED) {
        attempt = 0;
        connect();
      }
    };

    window.addEventListener('online', handleResume);
    document.addEventListener('visibilitychange', handleResume);
    connect();

    return () => {
      unmounted = true;
      clearTimer();
      window.removeEventListener('online', handleResume);
      document.removeEventListener('visibilitychange', handleResume);
      if (ws && ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(JSON.stringify({ type: 'unsubscribe', channel }));
        } catch {
          // ignore
        }
      }
      ws?.close();
    };
  }, [channel]);

  return { connected, livePeers };
}

// =========================================================================
// VIRTUAL STUDY ROOMS TAB (SILENT & GROUP DISCUSSION + LIVE WORKSPACE)
// =========================================================================
interface StudyRoomsTabProps {
  lang: Language;
  currentUserId: number;
  subjectsList: string[];
  initialRoomId?: number | null;
  initialOpenCreate?: boolean;
  onClearInitial?: () => void;
  onOpenProfile: (userId: number) => void;
  onOpenReport: (targetType: string, targetId: number, label: string) => void;
  onOverviewChanged: () => void;
}

export const StudyRoomsTab: React.FC<StudyRoomsTabProps> = ({
  lang,
  currentUserId,
  subjectsList,
  initialRoomId = null,
  initialOpenCreate = false,
  onClearInitial,
  onOpenProfile,
  onOpenReport,
  onOverviewChanged,
}) => {
  const isAr = lang === 'ar';
  const [rooms, setRooms] = useState<HubRoomItem[]>([]);
  const [typeFilter, setTypeFilter] = useState<'all' | 'silent' | 'discussion'>('all');
  const [streamFilter, setStreamFilter] = useState<'all' | 'science_bio' | 'science_math' | 'literary' | 'applied_tech'>('all');
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const [showCreate, setShowCreate] = useState(initialOpenCreate);
  const [roomType, setRoomType] = useState<'silent' | 'discussion'>('silent');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [subjectName, setSubjectName] = useState(subjectsList[0] || 'Physics');
  const [topicName, setTopicName] = useState('');
  const [accessType, setAccessType] = useState<'public' | 'restricted'>('public');
  const [participantLimit, setParticipantLimit] = useState(15);
  const [durationMinutes, setDurationMinutes] = useState(45);
  const [initialGoal, setInitialGoal] = useState('');
  const [creating, setCreating] = useState(false);

  const [selectedRoomId, setSelectedRoomId] = useState<number | null>(initialRoomId);
  const [roomDetail, setRoomDetail] = useState<any>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const [newGoalTitle, setNewGoalTitle] = useState('');
  const [msgText, setMsgText] = useState('');
  const [msgType, setMsgType] = useState<'discussion' | 'question' | 'note'>('discussion');
  const [msgUrl, setMsgUrl] = useState('');
  const [secondsLeft, setSecondsLeft] = useState(45 * 60);

  const loadRooms = useCallback(async () => {
    try {
      setLoading(true);
      const res = await apiRequest<{ rooms: HubRoomItem[] }>(`/api/study-hub/rooms?type=${typeFilter}`);
      setRooms(res.rooms || []);
    } catch (e) {
      setErr(getLocalizedError(e, lang));
    } finally {
      setLoading(false);
    }
  }, [typeFilter, lang]);

  const loadRoomDetail = useCallback(
    async (roomId: number) => {
      try {
        setDetailLoading(true);
        const res = await apiRequest<any>(`/api/study-hub/rooms/${roomId}`);
        setRoomDetail(res);
        setSecondsLeft((Number(res.room?.duration_minutes) || 45) * 60);
      } catch (e) {
        setErr(getLocalizedError(e, lang));
      } finally {
        setDetailLoading(false);
      }
    },
    [lang]
  );

  useEffect(() => {
    loadRooms();
  }, [loadRooms]);

  useEffect(() => {
    if (initialRoomId) {
      setSelectedRoomId(initialRoomId);
      onClearInitial?.();
    }
  }, [initialRoomId, onClearInitial]);

  useEffect(() => {
    if (initialOpenCreate) {
      setShowCreate(true);
      onClearInitial?.();
    }
  }, [initialOpenCreate, onClearInitial]);

  useEffect(() => {
    if (selectedRoomId) {
      loadRoomDetail(selectedRoomId);
    } else {
      setRoomDetail(null);
    }
  }, [selectedRoomId, loadRoomDetail]);

  // Live WebSocket subscription when inside a study room
  const handleRoomWsEvent = useCallback(
    (type: string, payload: Record<string, any>) => {
      if (!selectedRoomId) return;
      if (type === 'room:message' && payload.message) {
        if (Number(payload.message.user_id) !== currentUserId) {
          playSfx('message');
        }
        setRoomDetail((prev: any) => {
          if (!prev) return prev;
          const exists = (prev.messages || []).some((m: any) => Number(m.id) === Number(payload.message.id));
          if (exists) return prev;
          return { ...prev, messages: [...(prev.messages || []), payload.message] };
        });
      } else if (type === 'room:goal_added' && payload.goal) {
        setRoomDetail((prev: any) => {
          if (!prev) return prev;
          const exists = (prev.goals || []).some((g: any) => Number(g.id) === Number(payload.goal.id));
          if (exists) return prev;
          return { ...prev, goals: [...(prev.goals || []), payload.goal] };
        });
      } else if (type === 'room:goal_toggled') {
        setRoomDetail((prev: any) => {
          if (!prev) return prev;
          return {
            ...prev,
            goals: (prev.goals || []).map((g: any) =>
              Number(g.id) === Number(payload.goalId)
                ? {
                    ...g,
                    completed_count: payload.completed_count ?? g.completed_count,
                    my_completed: Number(payload.userId) === currentUserId ? (payload.completed ? 1 : 0) : g.my_completed,
                  }
                : g
            ),
          };
        });
      } else if (type === 'room:timer') {
        if (payload.action === 'reset') {
          setSecondsLeft((Number(payload.durationMinutes) || 45) * 60);
        }
        setRoomDetail((prev: any) =>
          prev ? { ...prev, room: { ...prev.room, timer_running: payload.timerRunning ? 1 : 0 } } : prev
        );
      } else if (type === 'room:participants') {
        loadRoomDetail(selectedRoomId);
      }
    },
    [selectedRoomId, currentUserId, loadRoomDetail]
  );

  const { connected: roomWsConnected, livePeers: roomLivePeers } = useHubRealtimeChannel(
    selectedRoomId ? `room:${selectedRoomId}` : null,
    handleRoomWsEvent
  );

  // Live 1-second session countdown when room timer is active
  useEffect(() => {
    if (!roomDetail?.room?.timer_running) return;
    const interval = window.setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(interval);
  }, [roomDetail?.room?.timer_running]);

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setErr(null);
    try {
      const res = await apiRequest<{ roomId: number }>('/api/study-hub/rooms', {
        method: 'POST',
        body: JSON.stringify({
          roomType,
          name,
          description,
          subjectName,
          topicName,
          accessType,
          participantLimit,
          durationMinutes,
          initialGoal,
        }),
      });
      setShowCreate(false);
      setName('');
      setDescription('');
      setTopicName('');
      setInitialGoal('');
      await loadRooms();
      onOverviewChanged();
      setSelectedRoomId(res.roomId);
    } catch (e2) {
      setErr(getLocalizedError(e2, lang));
    } finally {
      setCreating(false);
    }
  };

  const handleJoinRoom = async (roomId: number) => {
    setErr(null);
    try {
      await apiRequest<{ status: string }>(`/api/study-hub/rooms/${roomId}/join`, { method: 'POST' });
      await loadRooms();
      if (selectedRoomId === roomId) {
        await loadRoomDetail(roomId);
      } else {
        setSelectedRoomId(roomId);
      }
      onOverviewChanged();
    } catch (e) {
      setErr(getLocalizedError(e, lang));
    }
  };

  const handleLeaveRoom = async (roomId: number) => {
    try {
      await apiRequest(`/api/study-hub/rooms/${roomId}/leave`, { method: 'POST' });
      await loadRoomDetail(roomId);
      await loadRooms();
      onOverviewChanged();
    } catch (e) {
      setErr(getLocalizedError(e, lang));
    }
  };

  const handleApproveRequest = async (roomId: number, targetUserId: number, approve: boolean) => {
    try {
      await apiRequest(`/api/study-hub/rooms/${roomId}/approve`, {
        method: 'POST',
        body: JSON.stringify({ targetUserId, approve }),
      });
      await loadRoomDetail(roomId);
    } catch (e) {
      setErr(getLocalizedError(e, lang));
    }
  };

  const handleAddGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRoomId || !newGoalTitle.trim()) return;
    try {
      await apiRequest(`/api/study-hub/rooms/${selectedRoomId}/goals`, {
        method: 'POST',
        body: JSON.stringify({ title: newGoalTitle.trim() }),
      });
      setNewGoalTitle('');
      await loadRoomDetail(selectedRoomId);
    } catch (e2) {
      setErr(getLocalizedError(e2, lang));
    }
  };

  const handleToggleGoal = async (goalId: number) => {
    if (!selectedRoomId) return;
    try {
      await apiRequest(`/api/study-hub/rooms/${selectedRoomId}/goals/${goalId}/toggle`, {
        method: 'PATCH',
      });
      playSfx('success');
      await loadRoomDetail(selectedRoomId);
      onOverviewChanged();
    } catch (e) {
      playSfx('error');
      setErr(getLocalizedError(e, lang));
    }
  };

  const handleTimer = async (action: 'start' | 'pause' | 'reset') => {
    if (!selectedRoomId) return;
    try {
      const res = await apiRequest<{ timerRunning: boolean }>(`/api/study-hub/rooms/${selectedRoomId}/timer`, {
        method: 'POST',
        body: JSON.stringify({ action }),
      });
      playSfx(action === 'start' ? 'focusBell' : 'toggleOff');
      if (action === 'reset') {
        setSecondsLeft((Number(roomDetail?.room?.duration_minutes) || 45) * 60);
      }
      setRoomDetail((prev: any) =>
        prev ? { ...prev, room: { ...prev.room, timer_running: res.timerRunning ? 1 : 0 } } : prev
      );
    } catch (e) {
      playSfx('error');
      setErr(getLocalizedError(e, lang));
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRoomId || !msgText.trim()) return;
    setErr(null);
    try {
      await apiRequest(`/api/study-hub/rooms/${selectedRoomId}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          content: msgText.trim(),
          messageType: msgType,
          resourceUrl: msgUrl.trim(),
        }),
      });
      playSfx('message');
      setMsgText('');
      setMsgUrl('');
      await loadRoomDetail(selectedRoomId);
    } catch (e2) {
      playSfx('error');
      setErr(getLocalizedError(e2, lang));
    }
  };

  const formatMMSS = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  // LIVE ROOM WORKSPACE VIEW
  if (selectedRoomId && roomDetail) {
    const r = roomDetail.room;
    const isSilent = r.room_type === 'silent';
    const isJoined = roomDetail.myStatus === 'joined';
    const isPending = roomDetail.myStatus === 'pending';
    const isHost = Number(r.creator_user_id) === currentUserId;

    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setSelectedRoomId(null)}
            className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold text-white inline-flex items-center gap-2 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{isAr ? 'العودة إلى غرف المذاكرة' : 'Back to Study Rooms'}</span>
          </button>

          <div className="flex items-center gap-2">
            {!isJoined && !isPending && (
              <button
                type="button"
                onClick={() => handleJoinRoom(r.id)}
                className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-xs font-bold text-white inline-flex items-center gap-1.5 cursor-pointer"
              >
                <UserPlus className="w-4 h-4" />
                <span>
                  {r.access_type === 'restricted'
                    ? isAr
                      ? 'طلب انضمام للغرفة'
                      : 'Request Access'
                    : isAr
                    ? 'انضم للغرفة الآن'
                    : 'Join Room'}
                </span>
              </button>
            )}
            {isPending && (
              <span className="px-3.5 py-2 rounded-xl bg-amber-500/20 border border-amber-400/35 text-xs font-bold text-amber-200">
                {isAr ? 'طلبك بانتظار موافقة منشئ الغرفة' : 'Join request pending host approval'}
              </span>
            )}
            {isJoined && (
              <button
                type="button"
                onClick={() => handleLeaveRoom(r.id)}
                className="px-3.5 py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/30 text-xs font-bold text-rose-200 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>{isAr ? 'مغادرة الغرفة' : 'Leave Room'}</span>
              </button>
            )}
          </div>
        </div>

        {err && (
          <div className="p-3 rounded-2xl bg-rose-500/20 border border-rose-400/40 text-xs text-rose-100">{err}</div>
        )}

        {/* Room Banner + Timer */}
        <div className="relative overflow-hidden rounded-3xl border border-violet-300/30 bg-[#171242]">
          <div className="relative h-48 sm:h-52">
            <img
              src={isSilent ? STUDY_HUB_MEDIA.silentRoom : STUDY_HUB_MEDIA.discussionRoom}
              alt={r.name}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#120D35] via-[#120D35]/70 to-[#120D35]/20" />
            <div className="absolute inset-0 p-5 sm:p-6 flex flex-col justify-between">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-cyan-300">
                  {isSilent ? <Headphones className="w-4 h-4" /> : <MessageSquare className="w-4 h-4" />}
                  <span>
                    {isSilent
                      ? isAr
                        ? 'غرفة مذاكرة صامتة'
                        : 'Silent Focus Room'
                      : isAr
                      ? 'غرفة نقاش جماعي'
                      : 'Group Discussion Room'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{r.subject_name}</span>
                  {r.topic_name && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-indigo-200">{r.topic_name}</span>
                    </>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <span
                    className={`px-2.5 py-1 rounded-full text-[11px] font-bold inline-flex items-center gap-1.5 border ${
                      roomWsConnected
                        ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                        : 'bg-white/10 border-white/15 text-indigo-200'
                    }`}
                  >
                    <Wifi className="w-3 h-3" />
                    <span>
                      {roomWsConnected
                        ? isAr
                          ? `بث مباشر · ${roomLivePeers} متصل الآن`
                          : `Live Sync · ${roomLivePeers} active`
                        : isAr
                        ? 'جاري الاتصال...'
                        : 'Connecting...'}
                    </span>
                  </span>
                  <span className="px-3 py-1 rounded-full bg-black/45 border border-white/15 text-xs font-bold text-emerald-300 tabular-nums">
                    {roomDetail.participants.length} / {r.participant_limit} {isAr ? 'طالب' : 'students'}
                  </span>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <div>
                  <h2 className="font-display text-xl sm:text-2xl font-extrabold text-white">{r.name}</h2>
                  {r.description && <p className="text-xs sm:text-sm text-indigo-100/90 mt-1">{r.description}</p>}
                </div>

                <div className="flex items-center gap-3 bg-[#100C31]/90 border border-cyan-300/35 rounded-2xl px-4 py-2.5 shrink-0">
                  <div className="text-start">
                    <div className="text-[10px] text-cyan-200/80">
                      {isAr ? 'مؤقت الجلسة الجماعي' : 'Shared Focus Timer'}
                    </div>
                    <div className="font-display text-2xl font-black text-white tabular-nums">
                      {formatMMSS(secondsLeft)}
                    </div>
                  </div>
                  {isJoined && (
                    <div className="flex items-center gap-1.5">
                      {r.timer_running ? (
                        <button
                          type="button"
                          onClick={() => handleTimer('pause')}
                          title={isAr ? 'إيقاف مؤقت' : 'Pause'}
                          className="p-2 rounded-xl bg-amber-500/25 hover:bg-amber-500/40 text-amber-200 cursor-pointer"
                        >
                          <Pause className="w-4 h-4" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleTimer('start')}
                          title={isAr ? 'بدء المؤقت' : 'Start'}
                          className="p-2 rounded-xl bg-emerald-500/25 hover:bg-emerald-500/40 text-emerald-200 cursor-pointer"
                        >
                          <Play className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleTimer('reset')}
                        title={isAr ? 'إعادة ضبط' : 'Reset'}
                        className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                      >
                        <RotateCcw className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
          <div className="px-5 py-2.5 bg-[#120D35] border-t border-white/10 text-[11px] text-indigo-200/80 flex items-center justify-between gap-2">
            <span>
              {isAr
                ? 'ملاحظة: مؤقت الغرفة ينظم وقت التركيز الجماعي فقط، بينما يقاس التقدم بإتمام أهدافك وفهمك الفعلي.'
                : 'Timer tracks shared session focus time only; actual mastery comes from completing goals and understanding.'}
            </span>
          </div>
        </div>

        {/* Pending Host Requests (if restricted room host) */}
        {isHost && roomDetail.pendingRequests?.length > 0 && (
          <div className="rounded-3xl bg-amber-500/10 border border-amber-400/30 p-4 space-y-3">
            <div className="text-xs font-extrabold text-amber-200 flex items-center gap-2">
              <Lock className="w-4 h-4" />
              <span>{isAr ? 'طلبات الانضمام المعلقة' : 'Pending Join Requests'}</span>
            </div>
            <div className="flex flex-wrap gap-2.5">
              {roomDetail.pendingRequests.map((reqUser: any) => (
                <div
                  key={reqUser.user_id}
                  className="px-3 py-2 rounded-2xl bg-[#191445] border border-white/15 flex items-center gap-2.5"
                >
                  <HubAvatar avatarId={reqUser.avatar_id} name={reqUser.display_name} size="xs" />
                  <span className="text-xs font-bold text-white">{reqUser.display_name}</span>
                  <button
                    type="button"
                    onClick={() => handleApproveRequest(r.id, reqUser.user_id, true)}
                    className="px-2.5 py-1 rounded-lg bg-emerald-500/25 text-emerald-200 text-[11px] font-bold cursor-pointer"
                  >
                    {isAr ? 'قبول' : 'Approve'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleApproveRequest(r.id, reqUser.user_id, false)}
                    className="px-2.5 py-1 rounded-lg bg-rose-500/20 text-rose-200 text-[11px] font-bold cursor-pointer"
                  >
                    {isAr ? 'رفض' : 'Decline'}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Participants + Shared Goals */}
          <div className="lg:col-span-5 space-y-5">
            {/* Participants */}
            <div className="rounded-3xl bg-[#191445]/95 border border-violet-300/20 p-5 space-y-3">
              <h3 className="font-display text-sm font-extrabold text-white flex items-center gap-2">
                <Users className="w-4 h-4 text-cyan-300" />
                <span>{isAr ? 'المشاركون في الغرفة' : 'Participants'}</span>
              </h3>
              <div className="flex flex-wrap gap-2.5">
                {roomDetail.participants.map((p: any) => (
                  <button
                    key={p.user_id}
                    type="button"
                    onClick={() => onOpenProfile(p.user_id)}
                    className="px-3 py-1.5 rounded-2xl bg-white/5 hover:bg-white/10 border border-white/10 flex items-center gap-2 cursor-pointer"
                  >
                    <HubAvatar avatarId={p.avatar_id} name={p.display_name} size="xs" crown={p.role === 'host'} />
                    <span className="text-xs font-semibold text-white">{p.display_name}</span>
                    {p.role === 'host' && (
                      <span className="text-[10px] text-amber-300 font-bold">
                        {isAr ? 'منشئ' : 'Host'}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </div>

            {/* Shared Goals */}
            <div className="rounded-3xl bg-[#191445]/95 border border-violet-300/20 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-extrabold text-white flex items-center gap-2">
                  <Target className="w-4 h-4 text-emerald-400" />
                  <span>{isAr ? 'أهداف الجلسة المشتركة' : 'Shared Study Goals'}</span>
                </h3>
                <span className="text-[11px] text-indigo-300 tabular-nums">
                  {roomDetail.goals.filter((g: any) => g.my_completed).length}/{roomDetail.goals.length}
                </span>
              </div>

              <div className="space-y-2">
                {roomDetail.goals.map((g: any) => (
                  <div
                    key={g.id}
                    className="p-3 rounded-2xl bg-[#110C33] border border-white/10 flex items-center justify-between gap-2"
                  >
                    <button
                      type="button"
                      disabled={!isJoined}
                      onClick={() => handleToggleGoal(g.id)}
                      className="flex items-center gap-2.5 text-start flex-1 cursor-pointer disabled:opacity-60"
                    >
                      <span
                        className={`w-5 h-5 rounded-lg flex items-center justify-center border shrink-0 ${
                          g.my_completed
                            ? 'bg-emerald-500 border-emerald-400 text-white'
                            : 'border-white/30 bg-white/5'
                        }`}
                      >
                        {g.my_completed ? <Check className="w-3.5 h-3.5" /> : null}
                      </span>
                      <span className={`text-xs ${g.my_completed ? 'line-through text-indigo-300/60' : 'text-white'}`}>
                        {g.title}
                      </span>
                    </button>
                    <span className="text-[11px] text-cyan-300 tabular-nums shrink-0">
                      {g.completed_count} {isAr ? 'أنجزوه' : 'done'}
                    </span>
                  </div>
                ))}
              </div>

              {isJoined && (
                <form onSubmit={handleAddGoal} className="flex gap-2 pt-1">
                  <input
                    type="text"
                    value={newGoalTitle}
                    onChange={(e) => setNewGoalTitle(e.target.value)}
                    placeholder={isAr ? 'أضف هدفاً مشتركاً للجلسة...' : 'Add a shared session goal...'}
                    className="flex-1 px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
                  />
                  <button
                    type="submit"
                    className="px-3.5 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-xs font-bold text-white cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </form>
              )}
            </div>
          </div>

          {/* Right: Moderated Discussion / Study Notes Stream */}
          <div className="lg:col-span-7 rounded-3xl bg-[#191445]/95 border border-violet-300/20 p-5 flex flex-col justify-between space-y-4 min-h-[380px]">
            <div>
              <div className="flex items-center justify-between border-b border-white/10 pb-3 mb-3">
                <h3 className="font-display text-sm font-extrabold text-white flex items-center gap-2">
                  <MessageSquare className="w-4 h-4 text-violet-300" />
                  <span>
                    {isSilent
                      ? isAr
                        ? 'ملاحظات الغرفة والأسئلة السريعة (وضع هادئ)'
                        : 'Silent Room Check-ins & Notes'
                      : isAr
                      ? 'ساحة النقاش والأسئلة والمصادر'
                      : 'Group Discussion & Shared Links'}
                  </span>
                </h3>
                <span className="text-[11px] text-indigo-300">
                  {isAr ? 'محتوى خاضع للرقابة التعليمية' : 'Moderated educational stream'}
                </span>
              </div>

              <div className="space-y-2.5 max-h-[340px] overflow-y-auto pe-1">
                {roomDetail.messages.length === 0 ? (
                  <p className="text-xs text-indigo-200/75 py-8 text-center">
                    {isAr ? 'ابدأ بمشاركة هدفك أو ملاحظة تعليمية مفيدة مع الغرفة.' : 'Share your study goal or question with the room.'}
                  </p>
                ) : (
                  roomDetail.messages.map((m: any) => (
                    <div key={m.id} className="p-3 rounded-2xl bg-[#110C33] border border-white/10 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onOpenProfile(m.user_id)}
                          className="flex items-center gap-2 text-start cursor-pointer hover:opacity-85"
                        >
                          <HubAvatar avatarId={m.avatar_id} name={m.display_name} size="xs" />
                          <span className="text-xs font-bold text-white">{m.display_name}</span>
                          <span className="text-[10px] text-cyan-300">· {m.message_type}</span>
                        </button>
                        {Number(m.user_id) !== currentUserId && (
                          <button
                            type="button"
                            onClick={() => onOpenReport('room_message', m.id, m.display_name)}
                            className="p-1 text-indigo-300/70 hover:text-amber-300 cursor-pointer"
                            title={isAr ? 'إبلاغ' : 'Report'}
                          >
                            <Flag className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      <p className="text-xs text-indigo-100 leading-relaxed">{m.content}</p>
                      {m.resource_url && (
                        <a
                          href={m.resource_url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] text-cyan-300 hover:underline"
                        >
                          <ExternalLink className="w-3 h-3" />
                          <span>{m.resource_url}</span>
                        </a>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>

            {isJoined ? (
              <form onSubmit={handleSendMessage} className="space-y-2 pt-3 border-t border-white/10">
                <div className="flex flex-wrap gap-2">
                  <select
                    value={msgType}
                    onChange={(e) => setMsgType(e.target.value as any)}
                    className="px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
                  >
                    <option value="discussion">{isAr ? 'نقاش' : 'Discussion'}</option>
                    <option value="question">{isAr ? 'سؤال' : 'Question'}</option>
                    <option value="note">{isAr ? 'ملاحظة' : 'Note'}</option>
                  </select>
                  <input
                    type="text"
                    value={msgText}
                    onChange={(e) => setMsgText(e.target.value)}
                    placeholder={isAr ? 'اكتب سؤالاً أو ملاحظة دراسية...' : 'Write a study note or question...'}
                    className="flex-1 min-w-[180px] px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
                  />
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-xs font-bold text-white inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{isAr ? 'إرسال' : 'Send'}</span>
                  </button>
                </div>
                <input
                  type="url"
                  value={msgUrl}
                  onChange={(e) => setMsgUrl(e.target.value)}
                  placeholder={isAr ? 'رابط مرجع تعليمي معتمد (اختياري https://...)' : 'Optional study link (https://...)'}
                  className="w-full px-3 py-1.5 rounded-xl bg-[#100C31] border border-white/10 text-[11px] text-white"
                />
              </form>
            ) : (
              <div className="p-3 rounded-2xl bg-white/5 border border-white/10 text-xs text-indigo-200 text-center">
                {isAr ? 'انضم إلى الغرفة للمشاركة في الأهداف المشتركة والنقاش.' : 'Join this room to share goals and participate in discussion.'}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ROOMS DIRECTORY VIEW
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              ['all', isAr ? 'جميع الغرف' : 'All Rooms'],
              ['silent', isAr ? 'غرف مذاكرة صامتة' : 'Silent Rooms'],
              ['discussion', isAr ? 'غرف نقاش جماعي' : 'Discussion Rooms'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTypeFilter(id)}
              className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                typeFilter === id
                  ? 'bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white'
                  : 'bg-[#191445] text-indigo-200 border border-white/10 hover:bg-white/10'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#06B6D4] text-xs font-extrabold text-white inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          <span>{isAr ? 'إنشاء غرفة مذاكرة' : 'Create Study Room'}</span>
        </button>
      </div>

      {/* Thanawiya & Track Stream Filter Chips */}
      <div className="flex flex-wrap items-center gap-1.5">
        {(
          [
            ['all', isAr ? 'كل الشعب والمسارات' : 'All Streams'],
            ['science_bio', isAr ? 'علمي علوم' : 'Science (Bio)'],
            ['science_math', isAr ? 'علمي رياضة' : 'Science (Math)'],
            ['literary', isAr ? 'أدبي' : 'Literary'],
            ['applied_tech', isAr ? 'تكنولوجيا تطبيقية' : 'Applied Tech'],
          ] as const
        ).map(([sid, slabel]) => (
          <button
            key={sid}
            type="button"
            onClick={() => setStreamFilter(sid)}
            className={`px-3 py-1 rounded-full text-[11px] font-bold border cursor-pointer transition-colors ${
              streamFilter === sid
                ? 'bg-cyan-500/25 border-cyan-300 text-cyan-100'
                : 'bg-[#15103D] border-white/10 text-indigo-200/80 hover:text-white'
            }`}
          >
            {slabel}
          </button>
        ))}
      </div>

      {err && <div className="p-3 rounded-2xl bg-rose-500/20 border border-rose-400/40 text-xs text-rose-100">{err}</div>}

      {showCreate && (
        <form
          onSubmit={handleCreateRoom}
          className="rounded-3xl bg-[#191445]/95 border border-violet-300/30 p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-extrabold text-white">
              {isAr ? 'إنشاء غرفة مذاكرة جديدة' : 'Create a New Study Room'}
            </h3>
            <button type="button" onClick={() => setShowCreate(false)} className="text-indigo-200 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <select
              value={roomType}
              onChange={(e) => setRoomType(e.target.value as any)}
              className="px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
            >
              <option value="silent">{isAr ? 'غرفة مذاكرة صامتة' : 'Silent Focus Room'}</option>
              <option value="discussion">{isAr ? 'غرفة نقاش جماعي' : 'Group Discussion Room'}</option>
            </select>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={isAr ? 'اسم الغرفة (مثال: جلسة تركيز فيزياء)' : 'Room name...'}
              className="sm:col-span-2 px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
              required
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <select
              value={subjectName}
              onChange={(e) => setSubjectName(e.target.value)}
              className="px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
            >
              {Array.from(new Set([...subjectsList, 'Physics', 'Mathematics', 'Chemistry', 'Biology', 'General'])).map(
                (s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                )
              )}
            </select>
            <input
              type="text"
              value={topicName}
              onChange={(e) => setTopicName(e.target.value)}
              placeholder={isAr ? 'الدرس أو الموضوع' : 'Topic'}
              className="px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
            />
            <select
              value={accessType}
              onChange={(e) => setAccessType(e.target.value as any)}
              className="px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
            >
              <option value="public">{isAr ? 'مفتوحة للجميع' : 'Public Access'}</option>
              <option value="restricted">{isAr ? 'بطلب وموافقة' : 'Approval Required'}</option>
            </select>
            <div className="flex gap-2">
              <input
                type="number"
                min={15}
                max={120}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
                className="w-1/2 px-2.5 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
                title={isAr ? 'المدة بالدقائق' : 'Duration (mins)'}
              />
              <input
                type="number"
                min={2}
                max={50}
                value={participantLimit}
                onChange={(e) => setParticipantLimit(Number(e.target.value))}
                className="w-1/2 px-2.5 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
                title={isAr ? 'الحد الأقصى' : 'Max students'}
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={isAr ? 'وصف قصير لهدف الغرفة...' : 'Short room description...'}
              className="px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
            />
            <input
              type="text"
              value={initialGoal}
              onChange={(e) => setInitialGoal(e.target.value)}
              placeholder={isAr ? 'الهدف الأول للجلسة (اختياري)' : 'Initial shared goal (optional)'}
              className="px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={creating}
              className="px-5 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-xs font-bold text-white cursor-pointer"
            >
              {creating ? '...' : isAr ? 'إنشاء وفتح الغرفة' : 'Create & Enter Room'}
            </button>
          </div>
        </form>
      )}

      {loading || detailLoading ? (
        <div className="py-12 flex items-center justify-center">
          <Loader2 className="w-5 h-5 animate-spin text-violet-300" />
        </div>
      ) : rooms.length === 0 ? (
        <div className="rounded-3xl bg-[#191445]/85 border border-dashed border-violet-300/30 p-8 text-center space-y-3">
          <Headphones className="w-8 h-8 text-cyan-300 mx-auto" />
          <h3 className="font-display text-sm font-extrabold text-white">
            {isAr ? 'لا توجد غرف مذاكرة حتى الآن' : 'No study rooms yet'}
          </h3>
          <p className="text-xs text-indigo-200/80 max-w-md mx-auto">
            {isAr
              ? 'ابدأ أول غرفة مذاكرة صامتة أو نقاش جماعي وادعُ أصدقاءك للمذاكرة معاً.'
              : 'Create the first silent or group discussion study room and invite your friends to study together.'}
          </p>
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#06B6D4] text-xs font-extrabold text-white cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{isAr ? 'إنشاء غرفة مذاكرة' : 'Create Study Room'}</span>
          </button>
        </div>
      ) : (() => {
        const filteredRooms = rooms.filter((rm) => {
          if (streamFilter === 'all') return true;
          const hay = `${rm.subject_name || ''} ${rm.name || ''} ${rm.topic_name || ''} ${rm.description || ''}`.toLowerCase();
          if (streamFilter === 'science_bio') return /bio|chem|phys|أحياء|كيمياء|فيزياء|جيولوجيا|علوم/i.test(hay);
          if (streamFilter === 'science_math') return /math|calc|phys|chem|رياض|تفاضل|جبر|ميكانيكا|فيزياء|كيمياء/i.test(hay);
          if (streamFilter === 'literary') return /hist|geog|psych|arab|lit|تاريخ|جغرافيا|فلسف|نفس|أدب|عربي/i.test(hay);
          if (streamFilter === 'applied_tech') return /plc|embed|mecha|net|tech|برمجة|تحكم|شبكات|صناع|تطبيقية/i.test(hay);
          return true;
        });
        if (filteredRooms.length === 0) {
          return (
            <div className="rounded-3xl bg-[#191445]/85 border border-dashed border-cyan-300/30 p-7 text-center space-y-2.5">
              <p className="text-xs sm:text-sm font-bold text-indigo-100">
                {isAr
                  ? 'لا توجد غرف حالياً لهذه الشعبة — تقدر تنشئ أول غرفة لشعبتك الآن!'
                  : 'No rooms match this stream yet — create the first one for your stream!'}
              </p>
              <button
                type="button"
                onClick={() => setShowCreate(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#06B6D4] text-xs font-extrabold text-white cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{isAr ? 'إنشاء غرفة لشعبتي' : 'Create Stream Room'}</span>
              </button>
            </div>
          );
        }
        return (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {filteredRooms.map((rm) => {
              const isSilent = rm.room_type === 'silent';
              return (
                <div
                  key={rm.id}
                  className="rounded-3xl bg-[#191445]/95 border border-violet-300/25 overflow-hidden flex flex-col justify-between shadow-lg hover:border-cyan-300/45 transition-all"
                >
                <div className="relative h-40">
                  <img
                    src={isSilent ? STUDY_HUB_MEDIA.silentRoom : STUDY_HUB_MEDIA.discussionRoom}
                    alt={rm.name}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#191445] via-[#191445]/50 to-transparent" />
                  <div className="absolute top-3 start-3 end-3 flex items-center justify-between gap-2">
                    <span className="px-3 py-1 rounded-full bg-[#120D35]/85 border border-white/15 text-[11px] font-bold text-cyan-300 inline-flex items-center gap-1.5">
                      {isSilent ? <Headphones className="w-3.5 h-3.5" /> : <MessageSquare className="w-3.5 h-3.5" />}
                      <span>{isSilent ? (isAr ? 'مذاكرة صامتة' : 'Silent Room') : isAr ? 'نقاش جماعي' : 'Discussion'}</span>
                    </span>
                    <span className="px-2.5 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/35 text-[11px] font-bold text-emerald-300 tabular-nums">
                      {rm.participant_count} / {rm.participant_limit} {isAr ? 'طالب' : 'online'}
                    </span>
                  </div>
                </div>

                <div className="p-5 space-y-3 flex-1 flex flex-col justify-between">
                  <div className="space-y-1.5">
                    <div className="text-[11px] text-indigo-300 flex items-center gap-2">
                      <span>{rm.subject_name}</span>
                      {rm.topic_name && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{rm.topic_name}</span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Clock className="w-3 h-3" /> {rm.duration_minutes}m
                      </span>
                    </div>
                    <h3 className="font-display text-base font-extrabold text-white">{rm.name}</h3>
                    {rm.description && <p className="text-xs text-indigo-100/80 line-clamp-2">{rm.description}</p>}
                  </div>

                  <div className="pt-3 border-t border-white/10 flex items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => onOpenProfile(rm.creator_user_id)}
                      className="flex items-center gap-2 text-start cursor-pointer"
                    >
                      <HubAvatar avatarId={rm.creator_avatar} name={rm.creator_name} size="xs" />
                      <span className="text-xs text-indigo-200">{rm.creator_name}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        rm.my_status === 'joined' ? setSelectedRoomId(rm.id) : handleJoinRoom(rm.id)
                      }
                      className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] hover:opacity-95 text-xs font-extrabold text-white whitespace-nowrap cursor-pointer"
                    >
                      {rm.my_status === 'joined'
                        ? isAr
                          ? 'دخول الغرفة'
                          : 'Enter Room'
                        : rm.my_status === 'pending'
                        ? isAr
                          ? 'بانتظار الموافقة'
                          : 'Pending'
                        : rm.access_type === 'restricted'
                        ? isAr
                          ? 'طلب انضمام'
                          : 'Request Join'
                        : isAr
                        ? 'انضم الآن'
                        : 'Join Now'}
                    </button>
                  </div>
                </div>
              </div>
              );
            })}
          </div>
        );
      })()}
    </div>
  );
};

// =========================================================================
// STUDY SQUADS & WORKSPACE TAB
// =========================================================================
interface StudySquadsTabProps {
  lang: Language;
  currentUserId: number;
  subjectsList: string[];
  initialSquadId?: number | null;
  onClearInitial?: () => void;
  onOpenProfile: (userId: number) => void;
  onOpenReport: (targetType: string, targetId: number, label: string) => void;
  onOverviewChanged: () => void;
}

export const StudySquadsTab: React.FC<StudySquadsTabProps> = ({
  lang,
  currentUserId,
  subjectsList,
  initialSquadId = null,
  onClearInitial,
  onOpenProfile,
  onOpenReport,
  onOverviewChanged,
}) => {
  const isAr = lang === 'ar';
  const [squads, setSquads] = useState<HubSquadItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const [selectedSquadId, setSelectedSquadId] = useState<number | null>(initialSquadId);
  const [detail, setDetail] = useState<any>(null);

  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [goalsText, setGoalsText] = useState('');
  const [subjectsText, setSubjectsText] = useState(subjectsList.slice(0, 2).join(', ') || 'Physics, Mathematics');
  const [style, setStyle] = useState('balanced');
  const [accessType, setAccessType] = useState<'open' | 'approval'>('open');
  const [creating, setCreating] = useState(false);

  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [msgText, setMsgText] = useState('');

  const loadSquads = useCallback(async () => {
    try {
      setLoading(true);
      const res = await apiRequest<{ squads: HubSquadItem[] }>('/api/study-hub/squads');
      setSquads(res.squads || []);
    } catch (e) {
      setErr(getLocalizedError(e, lang));
    } finally {
      setLoading(false);
    }
  }, [lang]);

  const loadSquadDetail = useCallback(
    async (squadId: number) => {
      try {
        const res = await apiRequest<any>(`/api/study-hub/squads/${squadId}`);
        setDetail(res);
      } catch (e) {
        setErr(getLocalizedError(e, lang));
      }
    },
    [lang]
  );

  useEffect(() => {
    loadSquads();
  }, [loadSquads]);

  useEffect(() => {
    if (initialSquadId) {
      setSelectedSquadId(initialSquadId);
      onClearInitial?.();
    }
  }, [initialSquadId, onClearInitial]);

  useEffect(() => {
    if (selectedSquadId) {
      loadSquadDetail(selectedSquadId);
    } else {
      setDetail(null);
    }
  }, [selectedSquadId, loadSquadDetail]);

  const handleSquadWsEvent = useCallback(
    (type: string, payload: Record<string, any>) => {
      if (!selectedSquadId) return;
      if (type === 'squad:message' && payload.message) {
        setDetail((prev: any) => {
          if (!prev) return prev;
          const exists = (prev.messages || []).some((m: any) => Number(m.id) === Number(payload.message.id));
          if (exists) return prev;
          return { ...prev, messages: [...(prev.messages || []), payload.message] };
        });
      } else if (type === 'squad:task_added' && payload.task) {
        setDetail((prev: any) => {
          if (!prev) return prev;
          const exists = (prev.tasks || []).some((t: any) => Number(t.id) === Number(payload.task.id));
          if (exists) return prev;
          return { ...prev, tasks: [payload.task, ...(prev.tasks || [])] };
        });
      } else if (type === 'squad:task_toggled') {
        setDetail((prev: any) => {
          if (!prev) return prev;
          return {
            ...prev,
            tasks: (prev.tasks || []).map((t: any) =>
              Number(t.id) === Number(payload.taskId) ? { ...t, is_completed: payload.is_completed } : t
            ),
          };
        });
      }
    },
    [selectedSquadId]
  );

  const { connected: squadWsConnected, livePeers: squadLivePeers } = useHubRealtimeChannel(
    selectedSquadId ? `squad:${selectedSquadId}` : null,
    handleSquadWsEvent
  );

  const handleCreateSquad = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setErr(null);
    try {
      const res = await apiRequest<{ squadId: number }>('/api/study-hub/squads', {
        method: 'POST',
        body: JSON.stringify({
          name,
          description,
          goalsText,
          collaborationStyle: style,
          accessType,
          subjects: subjectsText.split(',').map((s) => s.trim()).filter(Boolean),
        }),
      });
      setShowCreate(false);
      setName('');
      setDescription('');
      setGoalsText('');
      await loadSquads();
      onOverviewChanged();
      setSelectedSquadId(res.squadId);
    } catch (e2) {
      setErr(getLocalizedError(e2, lang));
    } finally {
      setCreating(false);
    }
  };

  const handleJoinSquad = async (squadId: number) => {
    try {
      await apiRequest(`/api/study-hub/squads/${squadId}/join`, { method: 'POST' });
      await loadSquads();
      setSelectedSquadId(squadId);
      onOverviewChanged();
    } catch (e) {
      setErr(getLocalizedError(e, lang));
    }
  };

  const handleLeaveSquad = async (squadId: number) => {
    try {
      await apiRequest(`/api/study-hub/squads/${squadId}/leave`, { method: 'POST' });
      await loadSquadDetail(squadId);
      await loadSquads();
      onOverviewChanged();
    } catch (e) {
      setErr(getLocalizedError(e, lang));
    }
  };

  const handleAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSquadId || !newTaskTitle.trim()) return;
    try {
      await apiRequest(`/api/study-hub/squads/${selectedSquadId}/tasks`, {
        method: 'POST',
        body: JSON.stringify({ title: newTaskTitle.trim(), subjectName: detail?.squad?.subjects?.[0] || 'General' }),
      });
      setNewTaskTitle('');
      await loadSquadDetail(selectedSquadId);
    } catch (e2) {
      setErr(getLocalizedError(e2, lang));
    }
  };

  const handleToggleTask = async (taskId: number) => {
    if (!selectedSquadId) return;
    try {
      await apiRequest(`/api/study-hub/squads/${selectedSquadId}/tasks/${taskId}`, {
        method: 'PATCH',
      });
      await loadSquadDetail(selectedSquadId);
    } catch (e) {
      setErr(getLocalizedError(e, lang));
    }
  };

  const handleSendMsg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSquadId || !msgText.trim()) return;
    try {
      await apiRequest(`/api/study-hub/squads/${selectedSquadId}/messages`, {
        method: 'POST',
        body: JSON.stringify({ content: msgText.trim() }),
      });
      setMsgText('');
      await loadSquadDetail(selectedSquadId);
    } catch (e2) {
      setErr(getLocalizedError(e2, lang));
    }
  };

  // SQUAD WORKSPACE VIEW
  if (selectedSquadId && detail) {
    const sq = detail.squad;
    const isJoined = detail.myStatus === 'joined';
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setSelectedSquadId(null)}
            className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold text-white inline-flex items-center gap-2 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{isAr ? 'العودة إلى اكتشاف الفرق' : 'Back to Study Squads'}</span>
          </button>

          {isJoined ? (
            <button
              type="button"
              onClick={() => handleLeaveSquad(sq.id)}
              className="px-3.5 py-2 rounded-xl bg-rose-500/20 text-rose-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>{isAr ? 'مغادرة الفريق' : 'Leave Squad'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => handleJoinSquad(sq.id)}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-xs font-bold text-white cursor-pointer"
            >
              {isAr ? 'انضم إلى الفريق' : 'Join Squad'}
            </button>
          )}
        </div>

        {err && <div className="p-3 rounded-2xl bg-rose-500/20 border border-rose-400/40 text-xs text-rose-100">{err}</div>}

        <div className="rounded-3xl bg-gradient-to-r from-[#261B66] to-[#191445] border border-violet-300/30 p-6 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-xl font-extrabold text-white">{sq.name}</h2>
              <div className="text-xs text-cyan-300 mt-0.5">{(sq.subjects || []).join(' · ')}</div>
            </div>
            <div className="flex items-center gap-2">
              <span
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold inline-flex items-center gap-1.5 border ${
                  squadWsConnected
                    ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                    : 'bg-white/10 border-white/15 text-indigo-200'
                }`}
              >
                <Wifi className="w-3 h-3" />
                <span>
                  {squadWsConnected
                    ? isAr
                      ? `تزامن فوري · ${squadLivePeers} متصل`
                      : `Live Sync · ${squadLivePeers} online`
                    : isAr
                    ? 'جاري الاتصال...'
                    : 'Connecting...'}
                </span>
              </span>
              <span className="px-3 py-1 rounded-full bg-white/10 text-xs font-bold text-indigo-100 tabular-nums">
                {detail.members.length} / {sq.participant_limit} {isAr ? 'أعضاء' : 'members'}
              </span>
            </div>
          </div>
          {sq.description && <p className="text-xs sm:text-sm text-indigo-100/90">{sq.description}</p>}
          {sq.goals_text && (
            <div className="text-xs text-amber-200/90 pt-1">
              {isAr ? 'الهدف المشترك:' : 'Shared Goal:'} {sq.goals_text}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Members & Shared Tasks */}
          <div className="lg:col-span-5 space-y-5">
            <div className="rounded-3xl bg-[#191445]/95 border border-violet-300/20 p-5 space-y-3">
              <h3 className="font-display text-sm font-extrabold text-white">
                {isAr ? 'أعضاء الفريق' : 'Squad Members'}
              </h3>
              <div className="flex flex-wrap gap-2">
                {detail.members.map((m: any) => (
                  <button
                    key={m.user_id}
                    type="button"
                    onClick={() => onOpenProfile(m.user_id)}
                    className="px-3 py-1.5 rounded-2xl bg-white/5 hover:bg-white/10 border border-white/10 flex items-center gap-2 cursor-pointer"
                  >
                    <HubAvatar avatarId={m.avatar_id} name={m.display_name} size="xs" crown={m.role === 'owner'} />
                    <span className="text-xs font-semibold text-white">{m.display_name}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-3xl bg-[#191445]/95 border border-violet-300/20 p-5 space-y-3">
              <h3 className="font-display text-sm font-extrabold text-white flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                <span>{isAr ? 'مهام المذاكرة المشتركة' : 'Shared Study Tasks'}</span>
              </h3>
              <div className="space-y-2">
                {detail.tasks.map((t: any) => (
                  <button
                    key={t.id}
                    type="button"
                    disabled={!isJoined}
                    onClick={() => handleToggleTask(t.id)}
                    className="w-full p-3 rounded-2xl bg-[#110C33] border border-white/10 flex items-center gap-2.5 text-start cursor-pointer"
                  >
                    <span
                      className={`w-5 h-5 rounded-lg flex items-center justify-center border shrink-0 ${
                        t.is_completed
                          ? 'bg-emerald-500 border-emerald-400 text-white'
                          : 'border-white/30 bg-white/5'
                      }`}
                    >
                      {t.is_completed ? <Check className="w-3.5 h-3.5" /> : null}
                    </span>
                    <span className={`text-xs ${t.is_completed ? 'line-through text-indigo-300/60' : 'text-white'}`}>
                      {t.title}
                    </span>
                  </button>
                ))}
              </div>
              {isJoined && (
                <form onSubmit={handleAddTask} className="flex gap-2">
                  <input
                    type="text"
                    value={newTaskTitle}
                    onChange={(e) => setNewTaskTitle(e.target.value)}
                    placeholder={isAr ? 'أضف مهمة مشتركة للفريق...' : 'Add shared squad task...'}
                    className="flex-1 px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
                  />
                  <button type="submit" className="px-3.5 py-2 rounded-xl bg-violet-600 text-xs font-bold text-white cursor-pointer">
                    <Plus className="w-4 h-4" />
                  </button>
                </form>
              )}
            </div>
          </div>

          {/* Squad Group Chat */}
          <div className="lg:col-span-7 rounded-3xl bg-[#191445]/95 border border-violet-300/20 p-5 flex flex-col justify-between space-y-4 min-h-[360px]">
            <div className="space-y-3">
              <h3 className="font-display text-sm font-extrabold text-white border-b border-white/10 pb-2.5">
                {isAr ? 'نقاش الفريق الدراسي' : 'Squad Study Discussion'}
              </h3>
              <div className="space-y-2.5 max-h-[320px] overflow-y-auto">
                {detail.messages.map((m: any) => (
                  <div key={m.id} className="p-3 rounded-2xl bg-[#110C33] border border-white/10 space-y-1">
                    <div className="flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() => onOpenProfile(m.user_id)}
                        className="flex items-center gap-2 cursor-pointer"
                      >
                        <HubAvatar avatarId={m.avatar_id} name={m.display_name} size="xs" />
                        <span className="text-xs font-bold text-white">{m.display_name}</span>
                      </button>
                      {Number(m.user_id) !== currentUserId && (
                        <button
                          type="button"
                          onClick={() => onOpenReport('squad_message', m.id, m.display_name)}
                          className="text-indigo-300/70 hover:text-amber-300 cursor-pointer"
                        >
                          <Flag className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    <p className="text-xs text-indigo-100">{m.content}</p>
                  </div>
                ))}
              </div>
            </div>

            {isJoined && (
              <form onSubmit={handleSendMsg} className="flex gap-2 pt-3 border-t border-white/10">
                <input
                  type="text"
                  value={msgText}
                  onChange={(e) => setMsgText(e.target.value)}
                  placeholder={isAr ? 'شارك رسالة مع فريقك...' : 'Message your squad...'}
                  className="flex-1 px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
                />
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-xs font-bold text-white inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{isAr ? 'إرسال' : 'Send'}</span>
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    );
  }

  // SQUADS DISCOVERY VIEW
  return (
    <div className="space-y-5">
      <div className="rounded-3xl bg-[#191445]/90 border border-violet-300/25 p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="font-display text-lg font-extrabold text-white flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-cyan-300" />
            <span>{isAr ? 'ابحث عن فريقك الدراسي المناسب' : 'Find Your Study Squad'}</span>
          </h2>
          <p className="text-xs text-indigo-200/85">
            {isAr
              ? 'يتم ترتيب الفرق وفق تطابق المواد الدراسية والأهداف وأسلوب التعاون دون كشف جدولك الشخصي.'
              : 'Squads are ranked by shared subjects, goals, and collaboration style without exposing private schedules.'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#06B6D4] text-xs font-extrabold text-white inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          <span>{isAr ? 'إنشاء فريق دراسي' : 'Create Squad'}</span>
        </button>
      </div>

      {err && <div className="p-3 rounded-2xl bg-rose-500/20 border border-rose-400/40 text-xs text-rose-100">{err}</div>}

      {showCreate && (
        <form onSubmit={handleCreateSquad} className="rounded-3xl bg-[#191445]/95 border border-violet-300/30 p-5 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={isAr ? 'اسم الفريق الدراسي' : 'Squad name'}
              className="px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
              required
            />
            <input
              type="text"
              value={subjectsText}
              onChange={(e) => setSubjectsText(e.target.value)}
              placeholder={isAr ? 'المواد (مثال: Physics, Math)' : 'Subjects (comma-separated)'}
              className="px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
            />
          </div>
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={isAr ? 'وصف الفريق وأهدافه...' : 'Squad description...'}
            className="w-full px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
          />
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              value={goalsText}
              onChange={(e) => setGoalsText(e.target.value)}
              placeholder={isAr ? 'الهدف الأسبوعي للفريق' : 'Weekly squad goal'}
              className="px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
            />
            <select
              value={style}
              onChange={(e) => setStyle(e.target.value)}
              className="px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
            >
              <option value="balanced">{isAr ? 'أسلوب متوازن' : 'Balanced Collaboration'}</option>
              <option value="deep_focus">{isAr ? 'تركيز عميق' : 'Deep Focus'}</option>
              <option value="discussion">{isAr ? 'نقاش وحل تمارين' : 'Active Discussion'}</option>
            </select>
            <select
              value={accessType}
              onChange={(e) => setAccessType(e.target.value as any)}
              className="px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
            >
              <option value="open">{isAr ? 'انضمام مباشر' : 'Open Join'}</option>
              <option value="approval">{isAr ? 'يتطلب موافقة' : 'Approval Required'}</option>
            </select>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowCreate(false)} className="px-4 py-2 rounded-xl bg-white/10 text-xs text-white cursor-pointer">
              {isAr ? 'إلغاء' : 'Cancel'}
            </button>
            <button type="submit" disabled={creating} className="px-5 py-2 rounded-xl bg-violet-600 text-xs font-bold text-white cursor-pointer">
              {creating ? '...' : isAr ? 'إنشاء الفريق' : 'Create Squad'}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="py-12 flex justify-center">
          <Loader2 className="w-5 h-5 animate-spin text-violet-300" />
        </div>
      ) : squads.length === 0 ? (
        <div className="rounded-3xl bg-[#191445]/85 border border-dashed border-violet-300/30 p-8 text-center space-y-3">
          <Users className="w-8 h-8 text-violet-300 mx-auto" />
          <h3 className="font-display text-sm font-extrabold text-white">
            {isAr ? 'لا توجد فرق دراسية بعد' : 'No study squads yet'}
          </h3>
          <p className="text-xs text-indigo-200/80 max-w-md mx-auto">
            {isAr
              ? 'أنشئ فريقك الدراسي الأول وشارك المهام والنقاشات مع أصدقائك الحقيقيين.'
              : 'Create the first study squad to collaborate on shared tasks and discussions with friends.'}
          </p>
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#06B6D4] text-xs font-extrabold text-white cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{isAr ? 'إنشاء فريق دراسي' : 'Create Squad'}</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {squads.map((sq) => (
            <div
              key={sq.id}
              className="rounded-3xl bg-[#191445]/95 border border-violet-300/25 p-5 flex flex-col justify-between space-y-4 hover:border-cyan-300/50 transition-all"
            >
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-cyan-300 tabular-nums">
                    {isAr ? `توافق ${sq.matchScore || 70}%` : `${sq.matchScore || 70}% Match`}
                  </span>
                  <span className="text-[11px] text-indigo-200 tabular-nums">
                    {sq.member_count} / {sq.participant_limit} {isAr ? 'أعضاء' : 'members'}
                  </span>
                </div>
                <h3 className="font-display text-base font-extrabold text-white">{sq.name}</h3>
                <div className="text-[11px] text-violet-200">{sq.subjects.join(' · ')}</div>
                <p className="text-xs text-indigo-100/80 line-clamp-2">{sq.description}</p>
                {sq.availability_hint && (
                  <div className="text-[11px] text-indigo-300/80 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5" />
                    <span>{sq.availability_hint}</span>
                  </div>
                )}
              </div>

              <div className="pt-3 border-t border-white/10 flex items-center justify-between gap-2">
                <div className="flex -space-x-2 rtl:space-x-reverse">
                  {sq.members.slice(0, 4).map((m) => (
                    <HubAvatar key={m.user_id} avatarId={m.avatar_id} name={m.display_name} size="xs" />
                  ))}
                </div>

                {sq.my_status === 'joined' ? (
                  <button
                    type="button"
                    onClick={() => setSelectedSquadId(sq.id)}
                    className="px-4 py-2 rounded-xl bg-emerald-500/25 border border-emerald-400/35 text-emerald-200 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <UserCheck className="w-3.5 h-3.5" />
                    <span>{isAr ? 'عرض الفريق' : 'Open Workspace'}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleJoinSquad(sq.id)}
                    className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white text-xs font-extrabold cursor-pointer"
                  >
                    {sq.my_status === 'pending'
                      ? isAr
                        ? 'قيد المراجعة'
                        : 'Pending'
                      : isAr
                      ? 'انضم للفريق'
                      : 'Join Squad'}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
