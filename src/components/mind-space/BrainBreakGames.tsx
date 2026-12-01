import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  Gamepad2,
  HelpCircle,
  Puzzle,
  RefreshCw,
  Sparkles,
  Type as TypeIcon,
} from 'lucide-react';
import { Language, MindBrainBreakCatalogItem } from '../../types';
import { playSfx } from '../../utils/soundEngine';

interface BrainBreakGamesProps {
  lang: Language;
  catalog: MindBrainBreakCatalogItem[];
  onCompleteActivity: (payload: {
    featureType: 'brain_break';
    activityKey: string;
    titleAr: string;
    titleEn: string;
    durationSeconds: number;
  }) => Promise<void>;
}

type GameKey = 'memory_match' | 'pattern_next' | 'odd_one_out' | 'word_scramble' | 'logic_riddle';

// ------------------------------------------------------------------
// 1. MEMORY MATCH GAME
// ------------------------------------------------------------------
const MEMORY_SYMBOL_POOL = ['🌙', '⭐', '🌸', '☕', '🎧', '🌿', '🦋', '🔮', '🌈', '🌊', '🌻', '⚡'];

interface MemoryCard {
  uid: number;
  symbol: string;
  matched: boolean;
}

function generateMemoryDeck(difficulty: 'easy' | 'medium'): MemoryCard[] {
  const pairCount = difficulty === 'easy' ? 4 : 6;
  const chosen = [...MEMORY_SYMBOL_POOL].sort(() => Math.random() - 0.5).slice(0, pairCount);
  const deck = [...chosen, ...chosen]
    .sort(() => Math.random() - 0.5)
    .map((symbol, idx) => ({ uid: idx, symbol, matched: false }));
  return deck;
}

// ------------------------------------------------------------------
// 2. PATTERN RECOGNITION GENERATOR
// ------------------------------------------------------------------
interface PatternPuzzle {
  sequence: string[];
  answer: string;
  options: string[];
  hintAr: string;
  hintEn: string;
}

function generatePatternPuzzle(difficulty: 'easy' | 'medium'): PatternPuzzle {
  const numTemplatesEasy = [
    () => {
      const start = Math.floor(Math.random() * 6) + 2;
      const step = Math.floor(Math.random() * 4) + 2;
      const seq = [start, start + step, start + step * 2, start + step * 3].map(String);
      const ans = String(start + step * 4);
      const opts = [ans, String(Number(ans) + 2), String(Number(ans) - 1), String(Number(ans) + step)].sort(
        () => Math.random() - 0.5
      );
      return {
        sequence: seq,
        answer: ans,
        options: Array.from(new Set(opts)),
        hintAr: `بنزود ${step} كل خطوة`,
        hintEn: `Adding ${step} each step`,
      };
    },
    () => {
      const icons = ['🟣', '🔵', '🟡', '🟢'].sort(() => Math.random() - 0.5);
      const seq = [icons[0], icons[1], icons[0], icons[1], icons[0]];
      const ans = icons[1];
      return {
        sequence: seq,
        answer: ans,
        options: [icons[0], icons[1], icons[2], icons[3]].sort(() => Math.random() - 0.5),
        hintAr: 'نمط متكرر كل خطوتين',
        hintEn: 'Alternating two-step rhythm',
      };
    },
  ];

  const numTemplatesMed = [
    () => {
      const start = Math.floor(Math.random() * 3) + 2;
      const seq = [start, start * 2, start * 4, start * 8].map(String);
      const ans = String(start * 16);
      const opts = [ans, String(start * 12), String(start * 14), String(start * 18)].sort(() => Math.random() - 0.5);
      return {
        sequence: seq,
        answer: ans,
        options: Array.from(new Set(opts)),
        hintAr: 'الرقم بيتضاعف ×2 كل مرة',
        hintEn: 'Each number doubles (×2)',
      };
    },
    () => {
      const base = Math.floor(Math.random() * 4) + 1;
      const seq = [base, base + 1, base + 3, base + 6, base + 10].map(String);
      const ans = String(base + 15);
      const opts = [ans, String(base + 14), String(base + 16), String(base + 13)].sort(() => Math.random() - 0.5);
      return {
        sequence: seq,
        answer: ans,
        options: Array.from(new Set(opts)),
        hintAr: 'الزيادة بتزيد +1 كل مرة (+1، +2، +3...)',
        hintEn: 'Increment increases by +1 each step (+1, +2, +3...)',
      };
    },
  ];

  const list = difficulty === 'easy' ? numTemplatesEasy : numTemplatesMed;
  return list[Math.floor(Math.random() * list.length)]();
}

// ------------------------------------------------------------------
// 3. ODD ONE OUT GENERATOR
// ------------------------------------------------------------------
const ODD_PAIRS = [
  { main: '🌙', odd: '🌛' },
  { main: '🟣', odd: '🔮' },
  { main: '😊', odd: '😌' },
  { main: '🍀', odd: '🌿' },
  { main: '⭐', odd: '🌟' },
  { main: '🔵', odd: '🟦' },
  { main: '🌸', odd: '🌺' },
  { main: '☀️', odd: '🌤️' },
];

interface OddGrid {
  cells: string[];
  oddIndex: number;
  cols: number;
}

function generateOddGrid(difficulty: 'easy' | 'medium'): OddGrid {
  const cols = difficulty === 'easy' ? 4 : 5;
  const total = cols * cols;
  const pair = ODD_PAIRS[Math.floor(Math.random() * ODD_PAIRS.length)];
  const oddIndex = Math.floor(Math.random() * total);
  const cells = Array.from({ length: total }, (_, idx) => (idx === oddIndex ? pair.odd : pair.main));
  return { cells, oddIndex, cols };
}

// ------------------------------------------------------------------
// 4. POSITIVE WORD SCRAMBLE POOL
// ------------------------------------------------------------------
const SCRAMBLE_WORDS = [
  { wordAr: 'سلام', wordEn: 'CALM', hintAr: 'إحساس هادي ومريح للقلب', hintEn: 'Peaceful feeling' },
  { wordAr: 'أمل', wordEn: 'HOPE', hintAr: 'نظرة إيجابية لبكرة', hintEn: 'Looking forward brightly' },
  { wordAr: 'إنجاز', wordEn: 'SPARK', hintAr: 'حاجة حلوة خلصتها بطاقتك', hintEn: 'A bright little burst' },
  { wordAr: 'نجاح', wordEn: 'SMILE', hintAr: 'بتبدأ بخطوة صغيرة وبتفرّحنا', hintEn: 'Brings good vibes' },
  { wordAr: 'راحة', wordEn: 'RELAX', hintAr: 'وقت لطيف لنفسك بعد التعب', hintEn: 'Taking a calm break' },
  { wordAr: 'بهجة', wordEn: 'JOY', hintAr: 'فرحة بسيطة في يومك', hintEn: 'Warm happiness' },
  { wordAr: 'تفاؤل', wordEn: 'FOCUS', hintAr: 'طاقة حلوة بتخليك مكمل', hintEn: 'Steady clarity' },
];

// ------------------------------------------------------------------
// 5. LIGHT LOGIC RIDDLES POOL
// ------------------------------------------------------------------
const RIDDLES_POOL = [
  {
    qAr: 'كل ما تاخد منه بيكبر، وكل ما تسيبه بيصغر.. إيه هو؟',
    qEn: 'The more you take away from it, the bigger it gets. What is it?',
    optionsAr: ['الحفرة', 'الكتاب', 'القمر', 'الساعة'],
    optionsEn: ['A hole', 'A book', 'The moon', 'A clock'],
    answerIdx: 0,
  },
  {
    qAr: 'حاجة عندها مدن بس من غير بيوت، وجبال بس من غير شجر، ومية من غير سمك.. إيه هي؟',
    qEn: 'I have cities but no houses, mountains without trees, and water without fish. What am I?',
    optionsAr: ['الصحراء', 'الخريطة', 'السحابة', 'المراية'],
    optionsEn: ['A desert', 'A map', 'A cloud', 'A mirror'],
    answerIdx: 1,
  },
  {
    qAr: 'ما هو الشيء الذي يمشي ويقف وليس له أرجل؟',
    qEn: 'What runs all day without legs?',
    optionsAr: ['الساعة', 'القطار', 'الطيارة', 'الهواء'],
    optionsEn: ['A clock', 'A train', 'A plane', 'Air'],
    answerIdx: 0,
  },
  {
    qAr: 'إيه الحاجة اللي بتشوفها في الدقيقة مرتين، وفي القرن مرة واحدة، ومبتشوفهاش في الساعة خالص؟',
    qEn: 'What occurs once in a minute, twice in a moment, and never in a thousand years?',
    optionsAr: ['حرف القاف (ق)', 'الثانية', 'الشمس', 'النجمة'],
    optionsEn: ['The letter M', 'A second', 'The sun', 'A star'],
    answerIdx: 0,
  },
  {
    qAr: 'له أسنان كتير بس عمره ما بيعض.. إيه هو؟',
    qEn: 'It has many teeth, yet it never bites. What is it?',
    optionsAr: ['المفتاح', 'المشط', 'الشباك', 'المنشار الخشبي'],
    optionsEn: ['A key', 'A comb', 'A window', 'A pencil'],
    answerIdx: 1,
  },
];

export const BrainBreakGames: React.FC<BrainBreakGamesProps> = ({ lang, catalog, onCompleteActivity }) => {
  const isAr = lang === 'ar';
  const [selectedGame, setSelectedGame] = useState<GameKey>(
    (catalog[0]?.key as GameKey) || 'memory_match'
  );
  const [difficulty, setDifficulty] = useState<'easy' | 'medium'>('easy');
  const [roundNonce, setRoundNonce] = useState(1);

  // Shared encouraging feedback
  const [feedback, setFeedback] = useState<{ ok: boolean; msg: string } | null>(null);
  const [roundStartMs, setRoundStartMs] = useState<number>(Date.now());

  // Memory state
  const [memoryDeck, setMemoryDeck] = useState<MemoryCard[]>(() => generateMemoryDeck('easy'));
  const [flippedIndices, setFlippedIndices] = useState<number[]>([]);
  const [memoryMoves, setMemoryMoves] = useState(0);
  const [memoryWon, setMemoryWon] = useState(false);

  // Pattern state
  const patternPuzzle = useMemo(() => generatePatternPuzzle(difficulty), [difficulty, roundNonce]);
  const [patternSolved, setPatternSolved] = useState(false);

  // Odd one out state
  const oddGrid = useMemo(() => generateOddGrid(difficulty), [difficulty, roundNonce]);
  const [oddSolved, setOddSolved] = useState(false);

  // Word scramble state
  const scrambleItem = useMemo(
    () => SCRAMBLE_WORDS[(roundNonce + (difficulty === 'medium' ? 2 : 0)) % SCRAMBLE_WORDS.length],
    [difficulty, roundNonce]
  );
  const targetWord = isAr ? scrambleItem.wordAr : scrambleItem.wordEn;
  const scrambledLetters = useMemo(() => {
    const chars = targetWord.split('');
    const shuffled = [...chars].sort(() => Math.random() - 0.5);
    if (shuffled.join('') === targetWord && chars.length > 1) {
      [shuffled[0], shuffled[chars.length - 1]] = [shuffled[chars.length - 1], shuffled[0]];
    }
    return shuffled;
  }, [targetWord, roundNonce]);
  const [pickedIndices, setPickedIndices] = useState<number[]>([]);
  const [scrambleWon, setScrambleWon] = useState(false);

  // Logic riddle state
  const riddleItem = useMemo(() => RIDDLES_POOL[roundNonce % RIDDLES_POOL.length], [roundNonce]);
  const [riddleSolved, setRiddleSolved] = useState(false);

  const resetRound = (nextGame: GameKey = selectedGame, nextDiff: 'easy' | 'medium' = difficulty) => {
    setRoundNonce((n) => n + 1);
    setFeedback(null);
    setRoundStartMs(Date.now());
    setMemoryDeck(generateMemoryDeck(nextDiff));
    setFlippedIndices([]);
    setMemoryMoves(0);
    setMemoryWon(false);
    setPatternSolved(false);
    setOddSolved(false);
    setPickedIndices([]);
    setScrambleWon(false);
    setRiddleSolved(false);
    setSelectedGame(nextGame);
    setDifficulty(nextDiff);
  };

  const logGameDone = async (gameKey: GameKey, titleAr: string, titleEn: string) => {
    const secs = Math.max(10, Math.round((Date.now() - roundStartMs) / 1000));
    try {
      await onCompleteActivity({
        featureType: 'brain_break',
        activityKey: gameKey,
        titleAr,
        titleEn,
        durationSeconds: secs,
      });
    } catch {
      // ignore non-blocking activity log failure
    }
  };

  // Handlers
  const handleCardFlip = (idx: number) => {
    if (memoryWon || flippedIndices.includes(idx) || memoryDeck[idx].matched || flippedIndices.length >= 2) return;
    playSfx('flip');
    const nextFlipped = [...flippedIndices, idx];
    setFlippedIndices(nextFlipped);

    if (nextFlipped.length === 2) {
      setMemoryMoves((m) => m + 1);
      const [a, b] = nextFlipped;
      if (memoryDeck[a].symbol === memoryDeck[b].symbol) {
        const updated = memoryDeck.map((c, i) => (i === a || i === b ? { ...c, matched: true } : c));
        setMemoryDeck(updated);
        setFlippedIndices([]);
        if (updated.every((c) => c.matched)) {
          setMemoryWon(true);
          playSfx('xp');
          setFeedback({
            ok: true,
            msg: isAr ? 'برافو عليك! جمعت كل الكروت بتركيز رايق' : 'Awesome! You matched all pairs cleanly',
          });
          void logGameDone('memory_match', 'لعبت جولة تحدي الذاكرة', 'Completed Quick Memory Match');
        } else {
          playSfx('correct');
        }
      } else {
        window.setTimeout(() => setFlippedIndices([]), 650);
      }
    }
  };

  const handlePatternChoice = (opt: string) => {
    if (patternSolved) return;
    if (opt === patternPuzzle.answer) {
      setPatternSolved(true);
      playSfx('xp');
      setFeedback({
        ok: true,
        msg: isAr ? 'برافو عليك، إجابة صح! ملاحظة ممتازة.' : 'Spot on! Great pattern recognition.',
      });
      void logGameDone('pattern_next', 'أكملت تحدي الأنماط', 'Solved Pattern Recognition break');
    } else {
      playSfx('wrong');
      setFeedback({
        ok: false,
        msg: isAr
          ? `حلوة المحاولة! تلميح لطيف: ${patternPuzzle.hintAr}`
          : `Nice try! Hint: ${patternPuzzle.hintEn}`,
      });
    }
  };

  const handleOddPick = (idx: number) => {
    if (oddSolved) return;
    if (idx === oddGrid.oddIndex) {
      setOddSolved(true);
      playSfx('xp');
      setFeedback({
        ok: true,
        msg: isAr ? 'عينك لقطتها بسرعة! برافو عليك' : 'Sharp eyes! You spotted it right away',
      });
      void logGameDone('odd_one_out', 'كسبت تحدي قوة الملاحظة', 'Completed Quick Observation game');
    } else {
      playSfx('wrong');
      setFeedback({
        ok: false,
        msg: isAr ? 'قريبة جداً! بص على الصفوف بهدوء وجرّب تاني.' : 'Almost! Scan calmly and try again.',
      });
    }
  };

  const handleScramblePick = (charIdx: number) => {
    if (scrambleWon || pickedIndices.includes(charIdx)) return;
    playSfx('tap');
    const next = [...pickedIndices, charIdx];
    setPickedIndices(next);
    if (next.length === scrambledLetters.length) {
      const built = next.map((i) => scrambledLetters[i]).join('');
      if (built === targetWord) {
        setScrambleWon(true);
        playSfx('xp');
        setFeedback({
          ok: true,
          msg: isAr ? `شطور! الكلمة هي "${targetWord}" 🎉` : `Nice! The word is "${targetWord}" 🎉`,
        });
        void logGameDone('word_scramble', 'رتّبت كلمة إيجابية', 'Solved Positive Word Scramble');
      } else {
        playSfx('wrong');
        setFeedback({
          ok: false,
          msg: isAr ? 'حلوة المحاولة! امسح وجرّب ترتيب تاني.' : 'Good try! Clear and try another order.',
        });
      }
    }
  };

  const handleRiddlePick = (idx: number) => {
    if (riddleSolved) return;
    if (idx === riddleItem.answerIdx) {
      setRiddleSolved(true);
      playSfx('xp');
      setFeedback({
        ok: true,
        msg: isAr ? 'برافو عليك، إجابة صح! لغز ظريف.' : 'Spot on! Fun little brain spark.',
      });
      void logGameDone('logic_riddle', 'حليت لغز خفيف في Brain Break', 'Solved Light Logic Spark');
    } else {
      playSfx('wrong');
      setFeedback({
        ok: false,
        msg: isAr ? 'حلوة المحاولة! فكر فيها ببساطة وجرّب اختيار تاني.' : 'Nice try! Think playfully and pick another.',
      });
    }
  };

  const nextGameSwitch = () => {
    const order: GameKey[] = ['memory_match', 'pattern_next', 'odd_one_out', 'word_scramble', 'logic_riddle'];
    const nextIdx = (order.indexOf(selectedGame) + 1) % order.length;
    resetRound(order[nextIdx], difficulty);
  };

  const gameIcons: Record<GameKey, React.ComponentType<{ className?: string }>> = {
    memory_match: Puzzle,
    pattern_next: Sparkles,
    odd_one_out: Eye,
    word_scramble: TypeIcon,
    logic_riddle: HelpCircle,
  };

  return (
    <div className="space-y-5">
      {/* Game Selector Tabs */}
      <div className="rounded-3xl bg-[#161142]/90 border border-violet-300/25 p-5 shadow-2xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-white/10">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-fuchsia-500/30 to-indigo-500/30 border border-fuchsia-300/40 flex items-center justify-center">
              <Gamepad2 className="w-5 h-5 text-fuchsia-200" />
            </div>
            <div>
              <h2 className="font-display text-xl font-extrabold text-white">
                {isAr ? 'Brain Break · استراحات وألعاب ذهنية خفيفة' : 'Brain Break · Light Mind Games'}
              </h2>
              <p className="text-xs text-indigo-200/80">
                {isAr
                  ? 'ألعاب سريعة تنشط ذهنك وتغيّر المود من غير درجات أو توتر.'
                  : 'Short refreshing puzzles with zero pressure and playful feedback.'}
              </p>
            </div>
          </div>

          {/* Difficulty Toggle */}
          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#0E0A2C] border border-white/10">
            <button
              type="button"
              onClick={() => resetRound(selectedGame, 'easy')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                difficulty === 'easy' ? 'bg-violet-600 text-white' : 'text-indigo-200 hover:text-white'
              }`}
            >
              {isAr ? 'خفيف' : 'Light'}
            </button>
            <button
              type="button"
              onClick={() => resetRound(selectedGame, 'medium')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                difficulty === 'medium' ? 'bg-violet-600 text-white' : 'text-indigo-200 hover:text-white'
              }`}
            >
              {isAr ? 'أكتر تشويق' : 'Playful+'}
            </button>
          </div>
        </div>

        {/* 5 Activity Picker Buttons */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          {catalog.map((g) => {
            const k = g.key as GameKey;
            const Icon = gameIcons[k] || Gamepad2;
            const active = selectedGame === k;
            return (
              <button
                key={g.key}
                type="button"
                onClick={() => resetRound(k, difficulty)}
                className={`p-3 rounded-2xl border text-start transition-all cursor-pointer ${
                  active
                    ? 'bg-gradient-to-br from-violet-600/45 to-indigo-600/40 border-violet-300 text-white shadow-lg'
                    : 'bg-[#100C33]/85 border-white/10 text-indigo-100 hover:border-violet-300/40'
                }`}
              >
                <Icon className="w-4 h-4 text-cyan-300 mb-1.5" />
                <div className="text-xs font-extrabold leading-tight line-clamp-2">
                  {isAr ? g.titleAr : g.titleEn}
                </div>
                <div className="text-[10.5px] text-indigo-200/75 mt-1">
                  {isAr ? g.durationLabelAr : g.durationLabelEn}
                </div>
              </button>
            );
          })}
        </div>

        {/* Active Game Stage */}
        <div className="p-5 sm:p-6 rounded-2xl bg-[#0F0B2F]/90 border border-white/10 space-y-5">
          {selectedGame === 'memory_match' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between text-xs text-indigo-200">
                <span className="font-bold">
                  {isAr ? 'اقلب كارتين متشابهين مع بعض!' : 'Flip matching symbol pairs!'}
                </span>
                <span className="font-mono tabular-nums">
                  {isAr ? `الخطوات: ${memoryMoves}` : `Moves: ${memoryMoves}`}
                </span>
              </div>
              <div
                className={`grid gap-2.5 max-w-md mx-auto ${
                  difficulty === 'easy' ? 'grid-cols-4' : 'grid-cols-4'
                }`}
              >
                {memoryDeck.map((card, idx) => {
                  const isOpen = card.matched || flippedIndices.includes(idx);
                  return (
                    <button
                      key={`${roundNonce}-${card.uid}`}
                      type="button"
                      onClick={() => handleCardFlip(idx)}
                      className={`h-16 sm:h-20 rounded-2xl border text-2xl font-bold flex items-center justify-center transition-all cursor-pointer ${
                        card.matched
                          ? 'bg-emerald-500/20 border-emerald-400/50 scale-95'
                          : isOpen
                            ? 'bg-violet-600/40 border-violet-300'
                            : 'bg-[#1D1652] border-violet-300/25 hover:border-cyan-300/60'
                      }`}
                    >
                      {isOpen ? card.symbol : '✦'}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {selectedGame === 'pattern_next' && (
            <div className="space-y-5 text-center">
              <div className="text-sm font-bold text-indigo-100">
                {isAr ? 'إيه العنصر الناقص اللي يكمل النمط؟' : 'What comes next in the sequence?'}
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2.5" dir="ltr">
                {patternPuzzle.sequence.map((item, i) => (
                  <div
                    key={i}
                    className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-[#1C1650] border border-violet-300/30 flex items-center justify-center text-lg font-extrabold text-white tabular-nums"
                  >
                    {item}
                  </div>
                ))}
                <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-cyan-500/20 border-2 border-dashed border-cyan-300 flex items-center justify-center text-lg font-extrabold text-cyan-200">
                  {patternSolved ? patternPuzzle.answer : '?'}
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                {patternPuzzle.options.map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => handlePatternChoice(opt)}
                    className={`px-5 py-2.5 rounded-xl border text-sm font-extrabold cursor-pointer transition-colors ${
                      patternSolved && opt === patternPuzzle.answer
                        ? 'bg-emerald-600 border-emerald-300 text-white'
                        : 'bg-[#1A144A] border-white/15 hover:border-violet-300 text-white'
                    }`}
                  >
                    {opt}
                  </button>
                ))}
              </div>
            </div>
          )}

          {selectedGame === 'odd_one_out' && (
            <div className="space-y-4 text-center">
              <div className="text-sm font-bold text-indigo-100">
                {isAr ? 'طلّع الرمز المختلف وسط الشبكة!' : 'Spot the single different symbol!'}
              </div>
              <div
                className="grid gap-2 mx-auto"
                style={{
                  gridTemplateColumns: `repeat(${oddGrid.cols}, minmax(0, 1fr))`,
                  maxWidth: difficulty === 'easy' ? '260px' : '310px',
                }}
              >
                {oddGrid.cells.map((cell, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleOddPick(idx)}
                    className={`aspect-square rounded-xl border text-xl flex items-center justify-center cursor-pointer transition-transform active:scale-95 ${
                      oddSolved && idx === oddGrid.oddIndex
                        ? 'bg-emerald-500/30 border-emerald-300 ring-2 ring-emerald-300'
                        : 'bg-[#1A144A] border-white/10 hover:border-cyan-300/50'
                    }`}
                  >
                    {cell}
                  </button>
                ))}
              </div>
            </div>
          )}

          {selectedGame === 'word_scramble' && (
            <div className="space-y-5 text-center">
              <div>
                <div className="text-sm font-extrabold text-white">
                  {isAr ? 'رتّب الحروف عشان تكوّن كلمة حلوة' : 'Arrange the letters to build an uplifting word'}
                </div>
                <div className="text-xs text-cyan-200/85 mt-1">
                  {isAr ? `تلميح: ${scrambleItem.hintAr}` : `Hint: ${scrambleItem.hintEn}`}
                </div>
              </div>

              <div className="min-h-[48px] flex items-center justify-center gap-2">
                {pickedIndices.length === 0 ? (
                  <span className="text-xs text-indigo-300/60">
                    {isAr ? 'اضغط على الحروف بالترتيب...' : 'Tap the letters in order...'}
                  </span>
                ) : (
                  pickedIndices.map((idx, pos) => (
                    <span
                      key={pos}
                      className="w-10 h-10 rounded-xl bg-violet-600/45 border border-violet-300 flex items-center justify-center text-base font-extrabold text-white"
                    >
                      {scrambledLetters[idx]}
                    </span>
                  ))
                )}
              </div>

              <div className="flex flex-wrap items-center justify-center gap-2">
                {scrambledLetters.map((ch, idx) => {
                  const used = pickedIndices.includes(idx);
                  return (
                    <button
                      key={idx}
                      type="button"
                      disabled={used || scrambleWon}
                      onClick={() => handleScramblePick(idx)}
                      className={`w-11 h-11 rounded-xl border text-base font-extrabold cursor-pointer ${
                        used
                          ? 'opacity-30 bg-white/5 border-white/10'
                          : 'bg-[#1D1652] border-cyan-300/35 hover:border-cyan-300 text-white'
                      }`}
                    >
                      {ch}
                    </button>
                  );
                })}
              </div>

              {pickedIndices.length > 0 && !scrambleWon && (
                <button
                  type="button"
                  onClick={() => {
                    setPickedIndices([]);
                    setFeedback(null);
                  }}
                  className="text-xs font-semibold text-indigo-200 hover:text-white underline cursor-pointer"
                >
                  {isAr ? 'مسح الاختيارات' : 'Clear letters'}
                </button>
              )}
            </div>
          )}

          {selectedGame === 'logic_riddle' && (
            <div className="space-y-4 max-w-xl mx-auto">
              <div className="text-base sm:text-lg font-extrabold text-white text-center leading-relaxed">
                {isAr ? riddleItem.qAr : riddleItem.qEn}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {(isAr ? riddleItem.optionsAr : riddleItem.optionsEn).map((opt, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleRiddlePick(idx)}
                    className={`p-3.5 rounded-2xl border text-sm font-bold cursor-pointer transition-colors ${
                      riddleSolved && idx === riddleItem.answerIdx
                        ? 'bg-emerald-600/30 border-emerald-300 text-emerald-100'
                        : 'bg-[#191347] border-white/15 hover:border-violet-300 text-white'
                    }`}
                  >
                    {opt}
                  </button>
                ))}
              </div>
            </div>
          )}

          {feedback && (
            <div
              className={`p-3.5 rounded-2xl border text-xs sm:text-sm font-bold flex items-center justify-center gap-2 text-center ${
                feedback.ok
                  ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-100'
                  : 'bg-amber-500/15 border-amber-400/35 text-amber-100'
              }`}
            >
              {feedback.ok && <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />}
              <span>{feedback.msg}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => resetRound(selectedGame, difficulty)}
              className="px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-xs font-bold text-white inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{isAr ? 'جولة جديدة' : 'Play New Round'}</span>
            </button>
            <button
              type="button"
              onClick={nextGameSwitch}
              className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold text-indigo-100 cursor-pointer"
            >
              {isAr ? 'نشاط تاني →' : 'Try Next Game →'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
