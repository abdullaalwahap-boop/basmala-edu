import { computeLevelFromXp } from './levels.ts';
import express from 'express';
import type { Response } from 'express';
import { db } from './db.ts';
import { rateLimit, requireAuth } from './auth.ts';
import type { AuthenticatedRequest } from './auth.ts';
import { asyncHandler } from './http.ts';
import { Type, generateAiContent, isAiConfigured } from './aiProvider.ts';
import { todayIso } from './engine.ts';
import { sanitizeText } from './validation.ts';

export const mindSpaceRouter = express.Router();

// =========================================================================
// DYNAMIC EGYPTIAN ARABIC & ENGLISH WELLBEING CONTENT LIBRARY (ANTI-REPEAT)
// =========================================================================

export interface MindMoodDef {
  key: 'happy' | 'excited' | 'calm' | 'okay' | 'stressed' | 'tired' | 'unsure';
  emoji: string;
  labelAr: string;
  labelEn: string;
  toneAr: string;
  toneEn: string;
  suggestedFeature: 'breathe' | 'brain_break' | 'journal' | 'motivation' | 'calm';
  suggestionTitleAr: string;
  suggestionTitleEn: string;
  suggestionDescAr: string;
  suggestionDescEn: string;
  ctaAr: string;
  ctaEn: string;
}

export const MIND_MOODS: MindMoodDef[] = [
  {
    key: 'happy',
    emoji: '😊',
    labelAr: 'مبسوط',
    labelEn: 'Happy',
    toneAr: 'حلو أوي! يومك فيه طاقة جميلة.',
    toneEn: 'Great to see you smiling today!',
    suggestedFeature: 'brain_break',
    suggestionTitleAr: 'إيه رأيك في لعبة خفيفة؟',
    suggestionTitleEn: 'How about a quick brain game?',
    suggestionDescAr: 'مزاجك رايق دلوقتي — جولة سريعة في Brain Break أو تكتب حاجة حلوة في مفكرتك هتخلي اليوم أحلى.',
    suggestionDescEn: 'Play a short puzzle in Brain Break or jot down a happy moment in your journal.',
    ctaAr: 'جرّب النشاط',
    ctaEn: 'Try Activity',
  },
  {
    key: 'excited',
    emoji: '⚡',
    labelAr: 'متحمس',
    labelEn: 'Excited',
    toneAr: 'طاقة حلوة! يلا نستمتع بيها ببريك ذكي.',
    toneEn: 'Awesome energy! Let’s enjoy a refreshing mini break.',
    suggestedFeature: 'brain_break',
    suggestionTitleAr: 'تحدي سريع يناسب حماسك!',
    suggestionTitleEn: 'A quick light challenge!',
    suggestionDescAr: 'جرب لعبة الذاكرة أو الأنماط في Brain Break لمدة دقيقتين تفتح نفسك أكتر.',
    suggestionDescEn: 'Try a 2-minute Memory or Pattern game in Brain Break.',
    ctaAr: 'يلا نلعب',
    ctaEn: 'Let’s Play',
  },
  {
    key: 'calm',
    emoji: '😌',
    labelAr: 'هادي',
    labelEn: 'Calm',
    toneAr: 'هدوء جميل ومريح.',
    toneEn: 'Peaceful and steady vibes.',
    suggestedFeature: 'journal',
    suggestionTitleAr: 'وقت لطيف تكتب فيه أفكارك',
    suggestionTitleEn: 'A gentle moment for your journal',
    suggestionDescAr: 'ممكن تكتب فكرة بسيطة على بالك في My Journal أو تسمع صوت طبيعي هادي في Calm Corner.',
    suggestionDescEn: 'Write a quick thought in My Journal or unwind with ambient audio in Calm Corner.',
    ctaAr: 'افتح المفكرة',
    ctaEn: 'Open Journal',
  },
  {
    key: 'okay',
    emoji: '🙂',
    labelAr: 'عادي',
    labelEn: 'Okay',
    toneAr: 'يوم هادي ولطيف — خد راحتك.',
    toneEn: 'Steady and chill — take things at your pace.',
    suggestedFeature: 'motivation',
    suggestionTitleAr: 'جرعة طاقة إيجابية سريعة',
    suggestionTitleEn: 'A small positive boost',
    suggestionDescAr: 'شوف رسالة تشجيعية جديدة النهارده أو جرّب لعبة ملاحظة خفيفة تغير المود.',
    suggestionDescEn: 'Check out a fresh Daily Motivation message or try a short observation game.',
    ctaAr: 'شوف الرسالة',
    ctaEn: 'See Motivation',
  },
  {
    key: 'stressed',
    emoji: '😕',
    labelAr: 'متوتر شوية',
    labelEn: 'A bit stressed',
    toneAr: 'عادي جداً تحس كده ساعات، خدها واحدة واحدة.',
    toneEn: 'Totally okay to feel that way — one step at a time.',
    suggestedFeature: 'breathe',
    suggestionTitleAr: 'ناخد دقيقة تنفس بهدوء؟',
    suggestionTitleEn: 'Want to try a calm 1-minute breathing break?',
    suggestionDescAr: 'تمرين تنفس بسيط مع حركة الدائرة بيساعدك تهدى وتفصل دقيقة براحتك.',
    suggestionDescEn: 'A gentle guided breathing circle helps you pause and unwind comfortably.',
    ctaAr: 'جرّب التنفس',
    ctaEn: 'Try Breathing',
  },
  {
    key: 'tired',
    emoji: '😴',
    labelAr: 'مرهق',
    labelEn: 'Tired',
    toneAr: 'حاسس إنك مرهق شوية؟ من حقك تاخد بريك هادي.',
    toneEn: 'Feeling a bit tired? You deserve a gentle break.',
    suggestedFeature: 'calm',
    suggestionTitleAr: 'بريك هادي مع أصوات الطبيعة',
    suggestionTitleEn: 'A quiet pause in Calm Corner',
    suggestionDescAr: 'اختار صوت مطر خفيف أو أمواج البحر في Calm Corner وريح دماغك دقيقتين من غير أي ضغط.',
    suggestionDescEn: 'Listen to soft rain or ocean waves in Calm Corner with zero pressure.',
    ctaAr: 'افتح Calm Corner',
    ctaEn: 'Open Calm Corner',
  },
  {
    key: 'unsure',
    emoji: '🤔',
    labelAr: 'مش عارف أحدد',
    labelEn: 'Not sure',
    toneAr: 'عادي خالص لو مش عارف تحدد إحساسك دلوقتي.',
    toneEn: 'It’s completely fine not to have a clear label right now.',
    suggestedFeature: 'journal',
    suggestionTitleAr: 'تفضفض بكلمتين في مفكرتك؟',
    suggestionTitleEn: 'Write freely in your private journal?',
    suggestionDescAr: 'ممكن تكتب أي حاجة في بالك بحرية وخصوصية تامة، أو تجرب تمرين تنفس هادي.',
    suggestionDescEn: 'Write whatever comes to mind privately, or take a relaxing 1-minute breather.',
    ctaAr: 'جرّب النشاط',
    ctaEn: 'Try Activity',
  },
];

interface DynamicContentItem {
  key: string;
  category: string;
  categoryAr: string;
  moodFit: string[];
  textAr: string;
  textEn: string;
  subAr?: string;
  subEn?: string;
}

const WELCOME_BANK: DynamicContentItem[] = [
  {
    key: 'wel_1',
    category: 'warm',
    categoryAr: 'ترحيب',
    moodFit: ['all'],
    textAr: 'أهلاً بيك! عامل إيه النهارده؟',
    textEn: 'Hey there! How are you feeling today?',
    subAr: 'مساحتك الهادية عشان تاخد نفس، تفصل شوية، وترجع بطاقة حلوة.',
    subEn: 'Your space to pause, recharge, and feel ready.',
  },
  {
    key: 'wel_2',
    category: 'warm',
    categoryAr: 'ترحيب',
    moodFit: ['all'],
    textAr: 'يلا ناخد وقت صغير لنفسنا.',
    textEn: 'Let’s take a calm little moment for yourself.',
    subAr: 'الراحة جزء مهم من يومك — استمتع ببريك لطيف من غير أي استعجال.',
    subEn: 'Rest is part of a good day — enjoy a gentle break at your own pace.',
  },
  {
    key: 'wel_3',
    category: 'warm',
    categoryAr: 'ترحيب',
    moodFit: ['all'],
    textAr: 'وجودك هنا بداية حلوة!',
    textEn: 'Showing up for a quick breather is already a win!',
    subAr: 'اختار النشاط اللي يناسب مودك دلوقتي: تنفس، لعبة خفيفة، أو مفكرتك الخاصة.',
    subEn: 'Pick whatever fits your vibe right now: breathe, play, or write.',
  },
  {
    key: 'wel_4',
    category: 'warm',
    categoryAr: 'ترحيب',
    moodFit: ['all'],
    textAr: 'جاهز نغيّر المود بحاجة لطيفة؟',
    textEn: 'Ready to refresh your mood with something light?',
    subAr: 'سواء محتاج هدوء أو نشاط سريع، Mind Space موجود عشانك.',
    subEn: 'Whether you want quiet calm or a light brain spark, Mind Space has you covered.',
  },
  {
    key: 'wel_5',
    category: 'warm',
    categoryAr: 'ترحيب',
    moodFit: ['tired', 'stressed'],
    textAr: 'خد بريك هادي.. إنت عملت اللي عليك لحد دلوقتي.',
    textEn: 'Take a peaceful pause — you’ve done well getting this far.',
    subAr: 'مفيش أي ضغط هنا. خد دقيقة تتنفس أو تسمع صوت مريح.',
    subEn: 'Zero pressure here. Breathe easy or listen to a soothing soundscape.',
  },
  {
    key: 'wel_6',
    category: 'warm',
    categoryAr: 'ترحيب',
    moodFit: ['happy', 'excited'],
    textAr: 'نورت مساحتك! طاقتك النهارده تفتح النفس.',
    textEn: 'Welcome back! Great energy in the room today.',
    subAr: 'جرّب تحدي ذهني خفيف أو سجل لحظة حلوة في مفكرتك.',
    subEn: 'Try a quick mental spark or capture a positive note in your journal.',
  },
  {
    key: 'wel_7',
    category: 'warm',
    categoryAr: 'ترحيب',
    moodFit: ['all'],
    textAr: 'اهلاً! دقيقة راحة بتفرق في اليوم كله.',
    textEn: 'Welcome! A tiny break can brighten the whole day.',
    subAr: 'فصلّت من المذاكرة شوية؟ تعال نشحن طاقتك بحاجة بسيطة.',
    subEn: 'Stepping away for a minute? Let’s recharge gently.',
  },
  {
    key: 'wel_8',
    category: 'warm',
    categoryAr: 'ترحيب',
    moodFit: ['calm', 'okay'],
    textAr: 'مساحة رايقة ليك لوحدك.. نبدأ بإيه؟',
    textEn: 'A peaceful space just for you — where shall we start?',
    subAr: 'كل الأدوات هنا مصممة تريح بالك وتديلك طاقة إيجابية لطيفة.',
    subEn: 'Everything here is built to keep your day light and positive.',
  },
];

const MOTIVATION_BANK: DynamicContentItem[] = [
  // Encouragement
  { key: 'mot_enc_1', category: 'encouragement', categoryAr: 'تشجيع', moodFit: ['all'], textAr: 'إنت قدها، خدها واحدة واحدة.', textEn: 'You’ve got this — take it one step at a time.' },
  { key: 'mot_enc_2', category: 'encouragement', categoryAr: 'تشجيع', moodFit: ['stressed', 'tired'], textAr: 'مش مطلوب منك تبقى خارق كل يوم، المهم إنك مكمل بطريقتك.', textEn: 'You don’t need to be perfect every day — showing up at your pace matters.' },
  { key: 'mot_enc_3', category: 'encouragement', categoryAr: 'تشجيع', moodFit: ['all'], textAr: 'لسه في فرص كتير لحاجات حلوة النهارده وبكرة!', textEn: 'There are still plenty of bright moments ahead today and tomorrow!' },
  { key: 'mot_enc_4', category: 'encouragement', categoryAr: 'تشجيع', moodFit: ['unsure', 'okay'], textAr: 'إنت أذكى وأقوى مما تتخيل، بس ادي لنفسك فرصة تشوف ده.', textEn: 'You’re more capable than you give yourself credit for.' },
  // Positive energy
  { key: 'mot_pos_1', category: 'positive_energy', categoryAr: 'طاقة إيجابية', moodFit: ['happy', 'excited'], textAr: 'مزاجك الحلو ده نعمة — شاركه في حاجة بتحبها النهارده.', textEn: 'That good mood is gold — carry it into something you enjoy today.' },
  { key: 'mot_pos_2', category: 'positive_energy', categoryAr: 'طاقة إيجابية', moodFit: ['all'], textAr: 'كل يوم جديد بيحمل تفاصيل بسيطة تستاهل الابتسامة.', textEn: 'Every new day carries small details worth smiling about.' },
  { key: 'mot_pos_3', category: 'positive_energy', categoryAr: 'طاقة إيجابية', moodFit: ['okay', 'calm'], textAr: 'الطاقة الحلوة بتيجي لما نعمل حاجة بنحبها ولو لمدة 5 دقايق.', textEn: 'Good energy sparks whenever we make 5 minutes for something we enjoy.' },
  { key: 'mot_pos_4', category: 'positive_energy', categoryAr: 'طاقة إيجابية', moodFit: ['all'], textAr: 'خليك لطيف مع نفسك النهارده زي ما بتكون لطيف مع أقرب صاحب ليك.', textEn: 'Be as kind to yourself today as you would be to a close friend.' },
  // Small achievements
  { key: 'mot_win_1', category: 'small_wins', categoryAr: 'إنجازات صغيرة', moodFit: ['all'], textAr: 'شطّور! كل خطوة صغيرة بتفرق حتى لو حاسس إنها بسيطة.', textEn: 'Nice going! Every small step counts, even when it feels tiny.' },
  { key: 'mot_win_2', category: 'small_wins', categoryAr: 'إنجازات صغيرة', moodFit: ['tired', 'okay'], textAr: 'إنك فتحت صفحة أو حليت سؤال واحد النهارده ده لوحده إنجاز يتحسبلك.', textEn: 'Even reading one page or trying one exercise today is real progress.' },
  { key: 'mot_win_3', category: 'small_wins', categoryAr: 'إنجازات صغيرة', moodFit: ['happy', 'excited'], textAr: 'الإنجازات الكبيرة دايماً بتبدأ بحاجات صغيرة عملناها وإحنا مبسوطين.', textEn: 'Big milestones are built out of small joyful wins.' },
  { key: 'mot_win_4', category: 'small_wins', categoryAr: 'إنجازات صغيرة', moodFit: ['all'], textAr: 'احتفل بتقدمك البسيط النهارده.. إنت ماشي أحسن من امبارح.', textEn: 'Celebrate today’s small progress — you’re moving forward.' },
  // Confidence
  { key: 'mot_cnf_1', category: 'confidence', categoryAr: 'ثقة بالنفس', moodFit: ['stressed', 'unsure'], textAr: 'افتكر الحاجات الصعبة اللي عديت بيها قبل كده وكنت فاكرها مستحيلة — وعدّت!', textEn: 'Remember past challenges you thought were impossible — you made it through!' },
  { key: 'mot_cnf_2', category: 'confidence', categoryAr: 'ثقة بالنفس', moodFit: ['all'], textAr: 'طريقتك في التفكير مميزة، ثق في خطواتك.', textEn: 'Your mind works in its own smart way — trust your pace.' },
  { key: 'mot_cnf_3', category: 'confidence', categoryAr: 'ثقة بالنفس', moodFit: ['calm', 'happy'], textAr: 'كل مرة بتفهم فكرة جديدة، ثقتك بنفسك بتكبر خطوة.', textEn: 'Every new idea you grasp builds quiet confidence.' },
  // Taking breaks
  { key: 'mot_rst_1', category: 'rest', categoryAr: 'الراحة بدون ذنب', moodFit: ['tired', 'stressed'], textAr: 'برافو عليك إنك بتدي لنفسك وقت ترتاح — الراحة مش تضييع وقت.', textEn: 'Well done for giving yourself time to rest — recharging isn’t wasted time.' },
  { key: 'mot_rst_2', category: 'rest', categoryAr: 'الراحة بدون ذنب', moodFit: ['tired'], textAr: 'حتى الموبايل محتاج يتشحن عشان يكمل.. ومخك كمان يستاهل بريك رايق.', textEn: 'Even devices need recharging to run smoothly — your mind deserves a break too.' },
  { key: 'mot_rst_3', category: 'rest', categoryAr: 'الراحة بدون ذنب', moodFit: ['stressed', 'unsure'], textAr: 'خد نفس، افصل دقيقة، والدنيا مش هتطير لو ارتحت شوية.', textEn: 'Take a breath, pause for a minute — nothing goes wrong when you rest.' },
  { key: 'mot_rst_4', category: 'rest', categoryAr: 'الراحة بدون ذنب', moodFit: ['all'], textAr: 'مش لازم تعمل كل حاجة مرة واحدة. قسّم يومك وادي لنفسك نفس.', textEn: 'You don’t have to finish everything in one sitting. Pace yourself kindly.' },
  // Trying again
  { key: 'mot_try_1', category: 'retry', categoryAr: 'المحاولة من جديد', moodFit: ['stressed', 'unsure'], textAr: 'الغلط جزء طبيعي من التعلّم مش نهاية الطريق — جرّب تاني بهدوء.', textEn: 'Mistakes are just part of figuring things out — try again calmly.' },
  { key: 'mot_try_2', category: 'retry', categoryAr: 'المحاولة من جديد', moodFit: ['all'], textAr: 'مفيش حاجة اتأخرت.. دايماً تقدر تبدأ صفحة نضيفة في أي لحظة.', textEn: 'Nothing is too late — you can always start fresh right from this moment.' },
  { key: 'mot_try_3', category: 'retry', categoryAr: 'المحاولة من جديد', moodFit: ['okay', 'tired'], textAr: 'لو محاولة مظبطتش، خد بريك صغير وارجعلها بعين رايقة.', textEn: 'If a try didn’t click, take a breather and come back with fresh eyes.' },
  // Starting something new
  { key: 'mot_new_1', category: 'fresh_start', categoryAr: 'بداية جديدة', moodFit: ['excited', 'okay'], textAr: 'يلا نبدأ بحاجة بسيطة؟ أصغر خطوة هي اللي بتكسر التردد.', textEn: 'Shall we start with something small? One tiny action breaks inertia.' },
  { key: 'mot_new_2', category: 'fresh_start', categoryAr: 'بداية جديدة', moodFit: ['all'], textAr: 'مش لازم الخطة تبقى مثالية عشان تبدأ — ابدأ بالمتاح وهتوضح معاك.', textEn: 'You don’t need a flawless start — begin gently and adjust as you go.' },
  { key: 'mot_new_3', category: 'fresh_start', categoryAr: 'بداية جديدة', moodFit: ['calm', 'happy'], textAr: 'خد نفس، وابدأ من جديد براحتك وبشغف هادي.', textEn: 'Take a calm breath and begin fresh at your own rhythm.' },
  // Appreciating small steps
  { key: 'mot_stp_1', category: 'small_steps', categoryAr: 'الخطوات الصغيرة', moodFit: ['all'], textAr: '10 دقايق تركيز أحسن بكتير من ساعات قلق من البداية.', textEn: 'Ten calm minutes beat hours of worrying about where to start.' },
  { key: 'mot_stp_2', category: 'small_steps', categoryAr: 'الخطوات الصغيرة', moodFit: ['tired', 'stressed'], textAr: 'لو طاقتك النهارده 30% وعملت الـ 30% دول، يبقى إنت اديت 100% من المتاح!', textEn: 'If you have 30% energy today and give those 30%, you gave all you had!' },
  { key: 'mot_stp_3', category: 'small_steps', categoryAr: 'الخطوات الصغيرة', moodFit: ['calm', 'okay'], textAr: 'التراكم اللطيف بتاع كل يوم بيصنع فرق ضخم من غير تعب زيادة.', textEn: 'Gentle daily habits create big change without burnout.' },
  // Friendly reminders
  { key: 'mot_rem_1', category: 'friendly_reminder', categoryAr: 'تذكير لطيف', moodFit: ['all'], textAr: 'تذكير لطيف: اشرب كوباية مية وافرد ضهرك ثانية دلوقتي 💧', textEn: 'Friendly reminder: grab a sip of water and stretch your shoulders for a second.' },
  { key: 'mot_rem_2', category: 'friendly_reminder', categoryAr: 'تذكير لطيف', moodFit: ['tired', 'stressed'], textAr: 'بُص بعيد عن الشاشة 20 ثانية وريح عينك — هتفرق معاك جداً.', textEn: 'Look away from the screen for 20 seconds to give your eyes a rest.' },
  { key: 'mot_rem_3', category: 'friendly_reminder', categoryAr: 'تذكير لطيف', moodFit: ['all'], textAr: 'ابتسم لنفسك شوية.. يومك لسه فيه لحظات حلوة مستنياك.', textEn: 'Give yourself a little smile — good moments are still waiting today.' },
  // Light humor & fun
  { key: 'mot_fun_1', category: 'light_humor', categoryAr: 'روح مرحة', moodFit: ['happy', 'excited', 'okay'], textAr: 'دماغك عملت شغل جامد النهارده.. تستاهل مكافأة كوباية شاي أو عصير ساقع! ☕', textEn: 'Your brain worked hard today — it officially deserves a nice drink break!' },
  { key: 'mot_fun_2', category: 'light_humor', categoryAr: 'روح مرحة', moodFit: ['all'], textAr: 'تفتكر لو المذاكرة كانت لعبة كان مستواك كام دلوقتي؟ أكيد عالي يا بطل ✨', textEn: 'Keep going champion — every break makes the next round sharper!' },
  { key: 'mot_fun_3', category: 'light_humor', categoryAr: 'روح مرحة', moodFit: ['tired', 'unsure'], textAr: 'قاعدة ذهبية: مفيش مشكلة صعبة بتصمد قدام كوباية دافية و5 دقايق هدوء.', textEn: 'Golden rule: no tough problem stays scary after 5 calm minutes.' },
];

export interface DailySuggestionDef {
  key: string;
  feature: 'breathe' | 'brain_break' | 'journal' | 'motivation' | 'calm';
  moodFit: string[];
  textAr: string;
  textEn: string;
  subAr: string;
  subEn: string;
  ctaAr: string;
  ctaEn: string;
}

const DAILY_SUGGESTIONS: DailySuggestionDef[] = [
  {
    key: 'sug_breathe_1',
    feature: 'breathe',
    moodFit: ['stressed', 'tired', 'unsure'],
    textAr: 'جرّب تمرين تنفس بسيط لمدة دقيقة.',
    textEn: 'Try a gentle 1-minute breathing pause.',
    subAr: 'امشي مع حركة الدائرة براحتك وهدي إيقاع يومك.',
    subEn: 'Follow the calm breathing circle at your own pace.',
    ctaAr: 'ابدأ التنفس',
    ctaEn: 'Start Breathing',
  },
  {
    key: 'sug_brain_memory',
    feature: 'brain_break',
    moodFit: ['happy', 'excited', 'okay'],
    textAr: 'إيه رأيك في تحدي ذاكرة سريع؟',
    textEn: 'How about a quick Memory Match challenge?',
    subAr: 'لعبة قصيرة وممتعة تنشط ذهنك في دقيقتين.',
    subEn: 'A light, fun game to spark your mind in two minutes.',
    ctaAr: 'يلا نلعب',
    ctaEn: 'Play Now',
  },
  {
    key: 'sug_journal_1',
    feature: 'journal',
    moodFit: ['calm', 'happy', 'unsure'],
    textAr: 'اكتب حاجة حلوة حصلتلك النهارده.',
    textEn: 'Write down one nice thing that happened today.',
    subAr: 'مفكرتك الخاصة مفتوحة ليك وبخصوصية كاملة.',
    subEn: 'Your private journal is open whenever you feel like writing.',
    ctaAr: 'افتح المفكرة',
    ctaEn: 'Open Journal',
  },
  {
    key: 'sug_calm_1',
    feature: 'calm',
    moodFit: ['tired', 'calm', 'stressed'],
    textAr: 'اختار صوت هادي وخد بريك رايق.',
    textEn: 'Pick a calming sound and take a quiet break.',
    subAr: 'مطر خفيف أو أمواج بحر في Calm Corner.',
    subEn: 'Gentle rain or soft ocean waves in Calm Corner.',
    ctaAr: 'اسمع الآن',
    ctaEn: 'Listen Now',
  },
  {
    key: 'sug_brain_pattern',
    feature: 'brain_break',
    moodFit: ['excited', 'okay', 'happy'],
    textAr: 'جرّب لعبة الأنماط أو طلع المختلف!',
    textEn: 'Try a quick Pattern or Observation puzzle!',
    subAr: 'تغيير مود لطيف وبريك خفيف من الروتين.',
    subEn: 'A refreshing mini break from your study routine.',
    ctaAr: 'جرّب اللعبة',
    ctaEn: 'Try Puzzle',
  },
  {
    key: 'sug_mot_1',
    feature: 'motivation',
    moodFit: ['okay', 'tired', 'unsure'],
    textAr: 'اقرأ رسالة تشجيعية جديدة تشحن يومك.',
    textEn: 'Read a fresh positive message to lift your day.',
    subAr: 'كلام مصري قريب منك بدون أي ضغط.',
    subEn: 'Warm, friendly encouragement without pressure.',
    ctaAr: 'شوف الرسائل',
    ctaEn: 'View Messages',
  },
];

const JOURNAL_PROMPTS: Array<{ key: string; textAr: string; textEn: string }> = [
  { key: 'jp_1', textAr: 'إيه أحلى حاجة حصلتلك النهارده؟', textEn: 'What was the nicest part of your day?' },
  { key: 'jp_2', textAr: 'في حاجة نفسك تحققها قريب؟', textEn: 'Is there something you’re excited to reach soon?' },
  { key: 'jp_3', textAr: 'إيه حاجة بسيطة فرّحتك الأسبوع ده؟', textEn: 'What small thing made you smile this week?' },
  { key: 'jp_4', textAr: 'اكتب أي حاجة على بالك بحرية.', textEn: 'Write freely whatever is on your mind.' },
  { key: 'jp_5', textAr: 'لو هتدي لنفسك رسالة لطيفة النهارده، هتقولها إيه؟', textEn: 'If you left yourself a kind note today, what would it say?' },
  { key: 'jp_6', textAr: 'إيه أكتر حاجة بتخليك تحس بالراحة بعد يوم طويل؟', textEn: 'What helps you unwind best after a long day?' },
];

export const BRAIN_BREAK_CATALOG = [
  {
    key: 'memory_match',
    titleAr: 'تحدي الذاكرة السريعة',
    titleEn: 'Quick Memory Match',
    descAr: 'افتح الكروت وجمّع الأزواج المتشابهة في أقل عدد خطوات.',
    descEn: 'Flip cards and match pairs with calm visual focus.',
    durationLabelAr: '1-2 دقيقة',
    durationLabelEn: '1-2 min',
  },
  {
    key: 'pattern_next',
    titleAr: 'كمّل النمط الذكي',
    titleEn: 'Pattern Recognition',
    descAr: 'اكتشف القاعدة اللطيفة وكمل الشكل أو الرقم الناقص.',
    descEn: 'Spot the rhythm and pick what comes next.',
    durationLabelAr: '1 دقيقة',
    durationLabelEn: '1 min',
  },
  {
    key: 'odd_one_out',
    titleAr: 'قوة الملاحظة (طلّع المختلف)',
    titleEn: 'Quick Observation',
    descAr: 'ركز ثواني وطلّع الرمز أو اللون المختلف وسط الشبكة.',
    descEn: 'Spot the one slightly different item in the grid.',
    durationLabelAr: '30 ثانية',
    durationLabelEn: '30 sec',
  },
  {
    key: 'word_scramble',
    titleAr: 'رتّب الكلمة اللطيفة',
    titleEn: 'Positive Word Scramble',
    descAr: 'رتّب الحروف المتلخبطة عشان تكوّن كلمة إيجابية جميلة.',
    descEn: 'Unscramble the letters to uncover an uplifting word.',
    durationLabelAr: '1 دقيقة',
    durationLabelEn: '1 min',
  },
  {
    key: 'logic_riddle',
    titleAr: 'ألغاز خفيفة للتسلية',
    titleEn: 'Light Logic Sparks',
    descAr: 'أسئلة منطق خفيفة ومسلية بدون أي توتر أو درجات.',
    descEn: 'Playful brain teasers with instant friendly feedback.',
    durationLabelAr: '1 دقيقة',
    durationLabelEn: '1 min',
  },
];

export const AMBIENT_SOUNDS_CATALOG = [
  {
    key: 'rain',
    nameAr: 'مطر هادي',
    nameEn: 'Soft Rain',
    descAr: 'زخات مطر ناعمة مريحة للأعصاب.',
    descEn: 'Gentle steady rain droplets.',
  },
  {
    key: 'ocean',
    nameAr: 'أمواج البحر',
    nameEn: 'Ocean Waves',
    descAr: 'صوت موج هادي يروح ويرجع براحة.',
    descEn: 'Slow rhythmic coastal waves.',
  },
  {
    key: 'forest',
    nameAr: 'أجواء الغابة',
    nameEn: 'Forest Ambience',
    descAr: 'حفيف شجر لطيف مع نغمات طبيعة هادية.',
    descEn: 'Soft rustling leaves & nature chirps.',
  },
  {
    key: 'wind',
    nameAr: 'نسيم هادي',
    nameEn: 'Soft Wind',
    descAr: 'نسمة هواء دافية تصفّي الذهن.',
    descEn: 'Warm gentle evening breeze.',
  },
  {
    key: 'night_cosmos',
    nameAr: 'سكون الليل الفضائي',
    nameEn: 'Cosmic Night Calm',
    descAr: 'نغمة هادية مستوحاة من سكون السما.',
    descEn: 'Soft ambient celestial drone.',
  },
  {
    key: 'lofi_chimes',
    nameAr: 'أجراس استرخاء ناعمة',
    nameEn: 'Gentle Wind Chimes',
    descAr: 'رنات خفيفة هادية لبريك سريع.',
    descEn: 'Warm harmonic soft chimes.',
  },
];

// =========================================================================
// ANTI-REPEAT ROTATION HELPERS
// =========================================================================

function getOrCreateMindPreferences(userId: number) {
  db.prepare('INSERT OR IGNORE INTO mind_space_preferences (user_id) VALUES (?)').run(userId);
  return db.prepare('SELECT * FROM mind_space_preferences WHERE user_id = ?').get(userId) as {
    user_id: number;
    allow_ai_journal_personalization: number;
    preferred_ambient_sound: string;
    preferred_volume: number;
    weekly_target: number;
  };
}

function getRecentlyShownKeys(userId: number, contentKind: string, limit = 15): string[] {
  const rows = db
    .prepare(
      'SELECT message_key FROM mind_space_content_history WHERE user_id = ? AND content_kind = ? ORDER BY id DESC LIMIT ?'
    )
    .all(userId, contentKind, limit) as Array<{ message_key: string }>;
  return rows.map((r) => r.message_key);
}

function recordShownContent(
  userId: number,
  contentKind: string,
  item: { key: string; category?: string; textAr: string; textEn: string }
): void {
  db.prepare(
    'INSERT INTO mind_space_content_history (user_id, content_kind, message_key, category, text_ar, text_en) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(userId, contentKind, item.key, item.category || 'general', item.textAr, item.textEn);
}

function pickFreshFromBank<T extends { key: string; moodFit: string[] }>(
  userId: number,
  contentKind: string,
  bank: T[],
  moodKey?: string | null,
  categoryFilter?: string | null,
  extraExcludeKeys: string[] = [],
  historyWindow = 16
): T {
  const recentKeys = new Set([...getRecentlyShownKeys(userId, contentKind, historyWindow), ...extraExcludeKeys]);

  let pool = bank.filter((item) => {
    if (categoryFilter && categoryFilter !== 'all' && 'category' in item) {
      if ((item as unknown as { category: string }).category !== categoryFilter) return false;
    }
    return true;
  });
  if (pool.length === 0) pool = bank;

  // Prefer unseen items matching optional mood
  let candidates = pool.filter((item) => !recentKeys.has(item.key));
  if (candidates.length === 0) {
    // Graceful reset when all messages in bank were seen: avoid at least the immediate last 2
    const lastTwo = new Set([...getRecentlyShownKeys(userId, contentKind, 2), ...extraExcludeKeys.slice(-2)]);
    candidates = pool.filter((item) => !lastTwo.has(item.key));
  }
  if (candidates.length === 0) candidates = pool;

  if (moodKey) {
    const moodMatched = candidates.filter((c) => c.moodFit.includes(moodKey));
    if (moodMatched.length > 0) {
      candidates = moodMatched;
    }
  }

  // Spread across categories by avoiding last shown category when possible
  const lastShown = db
    .prepare('SELECT category FROM mind_space_content_history WHERE user_id = ? AND content_kind = ? ORDER BY id DESC LIMIT 1')
    .get(userId, contentKind) as { category: string } | undefined;
  if (lastShown && candidates.length > 1 && 'category' in candidates[0]) {
    const diffCategory = candidates.filter(
      (c) => (c as unknown as { category: string }).category !== lastShown.category
    );
    if (diffCategory.length > 0) candidates = diffCategory;
  }

  const pickIdx = Math.floor(Math.random() * candidates.length);
  return candidates[pickIdx];
}

async function tryGenerateAiMotivation(
  moodKey: string | null,
  category: string | null,
  recentTexts: string[]
): Promise<{ textAr: string; textEn: string; category: string; categoryAr: string } | null> {
  if (!isAiConfigured()) return null;

  try {
    const moodHint = moodKey ? `Current optional student mood: "${moodKey}".` : 'Student mood not specified.';
    const catHint = category && category !== 'all' ? `Category focus: "${category}".` : 'Any positive everyday category.';

    const prompt = `Generate ONE short, warm, authentic Egyptian Arabic motivational/wellbeing note for a student taking a short study break in SmartEdu Mind Space.
Rules:
- Natural warm Egyptian Arabic (عامية مصرية لطيفة ومشجعة، بدون فصحى جامدة أو مبالغة).
- 1 to 2 short sentences max (under 110 characters).
- Never pressure productivity, never guilt-trip resting, never make medical/psychological diagnoses, never invent personal details.
- ${moodHint}
- ${catHint}
- Must NOT resemble any of these recent messages: ${recentTexts.slice(0, 8).join(' | ')}`;

    const res = await generateAiContent({
      contents: prompt,
      timeoutMs: 7000,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          textAr: { type: Type.STRING },
          textEn: { type: Type.STRING },
          categoryAr: { type: Type.STRING },
        },
        required: ['textAr', 'textEn', 'categoryAr'],
      },
    });

    const parsed = JSON.parse(res.text || '{}') as { textAr?: string; textEn?: string; categoryAr?: string };
    const cleanAr = sanitizeText(parsed.textAr || '', 160);
    const cleanEn = sanitizeText(parsed.textEn || '', 160);
    if (!cleanAr || cleanAr.length < 8) return null;
    if (recentTexts.some((r) => r.trim() === cleanAr.trim())) return null;

    return {
      textAr: cleanAr,
      textEn: cleanEn || 'Take a calm breath — you’re doing great.',
      category: category && category !== 'all' ? category : 'ai_fresh',
      categoryAr: sanitizeText(parsed.categoryAr || 'طاقة إيجابية', 40) || 'طاقة إيجابية',
    };
  } catch {
    return null;
  }
}

// =========================================================================
// PROFILE BAR HELPER (REUSES REAL USER/QUEST PROGRESS WITHOUT DUPLICATING LOGIC)
// =========================================================================

function getProfileHeaderStats(userId: number) {
  const user = db.prepare('SELECT full_name FROM users WHERE id = ?').get(userId) as { full_name: string } | undefined;
  const qProf = db.prepare('SELECT selected_character, total_xp, gems FROM quest_profiles WHERE user_id = ?').get(userId) as
    | { selected_character: string; total_xp: number; gems: number }
    | undefined;
  const totalXp = Number(qProf?.total_xp || 0);
  const { level, xpIntoLevel: rem, xpNeededForNext: needed } = computeLevelFromXp(totalXp);
  return {
    fullName: user?.full_name || 'Student',
    selectedCharacter: qProf?.selected_character || 'explorer',
    level,
    xpIntoLevel: rem,
    xpNeededForNext: needed,
    gems: Number(qProf?.gems || 0),
  };
}

// =========================================================================
// ENDPOINTS: OVERVIEW, MOOD, MOTIVATION, JOURNAL, ACTIVITIES, PREFERENCES
// =========================================================================

mindSpaceRouter.get('/mind-space-hub/overview', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const prefs = getOrCreateMindPreferences(userId);

  const latestMoodRow = db
    .prepare('SELECT * FROM mind_space_mood_entries WHERE user_id = ? ORDER BY id DESC LIMIT 1')
    .get(userId) as { id: number; mood_key: string; note: string; created_at: string } | undefined;

  const moodHistory = db
    .prepare('SELECT * FROM mind_space_mood_entries WHERE user_id = ? ORDER BY id DESC LIMIT 15')
    .all(userId);

  const activeMoodKey = latestMoodRow?.mood_key || null;
  const moodDef = activeMoodKey ? MIND_MOODS.find((m) => m.key === activeMoodKey) || null : null;

  // Dynamic rotation on every visit for welcome, daily suggestion, motivation, and journal prompt
  const welcomePick = pickFreshFromBank(userId, 'welcome', WELCOME_BANK, activeMoodKey, null, [], 5);
  recordShownContent(userId, 'welcome', welcomePick);

  const suggestionPick = pickFreshFromBank(userId, 'daily_suggestion', DAILY_SUGGESTIONS, activeMoodKey, null, [], 4);
  recordShownContent(userId, 'daily_suggestion', suggestionPick);

  const motivationPick = pickFreshFromBank(userId, 'motivation', MOTIVATION_BANK, activeMoodKey, null, [], 18);
  recordShownContent(userId, 'motivation', motivationPick);

  // Rotate journal prompts order based on recent prompt history
  const recentPromptKeys = new Set(getRecentlyShownKeys(userId, 'journal_prompt', 3));
  const sortedPrompts = [
    ...JOURNAL_PROMPTS.filter((p) => !recentPromptKeys.has(p.key)),
    ...JOURNAL_PROMPTS.filter((p) => recentPromptKeys.has(p.key)),
  ];
  if (sortedPrompts[0]) {
    recordShownContent(userId, 'journal_prompt', sortedPrompts[0]);
  }

  // Rotate Brain Break games order slightly based on last completed activity
  const lastBrainAct = db
    .prepare("SELECT activity_key FROM mind_space_activity_completions WHERE user_id = ? AND feature_type = 'brain_break' ORDER BY id DESC LIMIT 1")
    .get(userId) as { activity_key: string } | undefined;
  const rotatedBrainGames = lastBrainAct
    ? [
        ...BRAIN_BREAK_CATALOG.filter((g) => g.key !== lastBrainAct.activity_key),
        ...BRAIN_BREAK_CATALOG.filter((g) => g.key === lastBrainAct.activity_key),
      ]
    : BRAIN_BREAK_CATALOG;

  // Recent activities (NEVER exposes private journal text or private mood notes)
  const recentActivities = db
    .prepare(
      'SELECT id, feature_type, activity_key, title_ar, title_en, duration_seconds, created_at FROM mind_space_activity_completions WHERE user_id = ? ORDER BY id DESC LIMIT 8'
    )
    .all(userId);

  const completedThisWeek = (
    db
      .prepare(
        "SELECT COUNT(*) as c FROM mind_space_activity_completions WHERE user_id = ? AND date(created_at) >= date('now', '-6 days')"
      )
      .get(userId) as { c: number }
  ).c;

  const journalCount = (
    db.prepare('SELECT COUNT(*) as c FROM mind_space_journal_entries WHERE user_id = ?').get(userId) as { c: number }
  ).c;

  res.json({
    profileBar: getProfileHeaderStats(userId),
    welcome: welcomePick,
    dailySuggestion: suggestionPick,
    featuredMotivation: motivationPick,
    moodsCatalog: MIND_MOODS,
    mood: {
      latest: latestMoodRow || null,
      suggestion: moodDef,
      history: moodHistory,
    },
    recentActivities,
    weeklyGoal: {
      completedThisWeek,
      target: Number(prefs.weekly_target || 3),
    },
    journalCount,
    journalPrompts: sortedPrompts,
    brainBreakCatalog: rotatedBrainGames,
    ambientSounds: AMBIENT_SOUNDS_CATALOG,
    preferences: prefs,
    aiConfigured: isAiConfigured(),
  });
});

mindSpaceRouter.post('/mind-space-hub/mood', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const moodKey = sanitizeText(req.body?.moodKey, 30);
  const note = sanitizeText(req.body?.note || '', 300);

  const moodDef = MIND_MOODS.find((m) => m.key === moodKey);
  if (!moodDef) {
    res.status(400).json({ error: 'Invalid mood option.', errorAr: 'الاختيار غير صالح.' });
    return;
  }

  const tx = db.transaction(() => {
    const info = db
      .prepare('INSERT INTO mind_space_mood_entries (user_id, mood_key, note) VALUES (?, ?, ?)')
      .run(userId, moodKey, note);

    db.prepare(
      'INSERT INTO mind_space_activity_completions (user_id, feature_type, activity_key, title_ar, title_en, details) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(userId, 'mood', moodKey, `سجلت مزاجك (${moodDef.labelAr})`, `Checked in mood (${moodDef.labelEn})`, '');

    return Number(info.lastInsertRowid);
  });

  const entryId = tx();
  const entry = db.prepare('SELECT * FROM mind_space_mood_entries WHERE id = ?').get(entryId);
  const history = db
    .prepare('SELECT * FROM mind_space_mood_entries WHERE user_id = ? ORDER BY id DESC LIMIT 15')
    .all(userId);
  const completedThisWeek = (
    db
      .prepare(
        "SELECT COUNT(*) as c FROM mind_space_activity_completions WHERE user_id = ? AND date(created_at) >= date('now', '-6 days')"
      )
      .get(userId) as { c: number }
  ).c;
  const recentActivities = db
    .prepare(
      'SELECT id, feature_type, activity_key, title_ar, title_en, duration_seconds, created_at FROM mind_space_activity_completions WHERE user_id = ? ORDER BY id DESC LIMIT 8'
    )
    .all(userId);

  res.status(201).json({
    entry,
    suggestion: moodDef,
    history,
    recentActivities,
    completedThisWeek,
  });
});

mindSpaceRouter.delete('/mind-space-hub/mood/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const entryId = Number(req.params.id);
  const existing = db.prepare('SELECT id FROM mind_space_mood_entries WHERE id = ? AND user_id = ?').get(entryId, userId);
  if (!existing) {
    res.status(404).json({ error: 'Mood entry not found.', errorAr: 'السجل غير موجود.' });
    return;
  }
  db.prepare('DELETE FROM mind_space_mood_entries WHERE id = ? AND user_id = ?').run(entryId, userId);
  const history = db
    .prepare('SELECT * FROM mind_space_mood_entries WHERE user_id = ? ORDER BY id DESC LIMIT 15')
    .all(userId);
  res.json({ ok: true, history });
});

mindSpaceRouter.post(
  '/mind-space-hub/motivation/next',
  requireAuth,
  rateLimit('mind_motivation', 40, 60_000),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const userId = req.user!.id;
    const category = sanitizeText(req.body?.category || 'all', 40) || 'all';
    const moodKey = req.body?.moodKey ? sanitizeText(req.body.moodKey, 30) : null;
    const excludeKeys = Array.isArray(req.body?.excludeKeys)
      ? req.body.excludeKeys.map((k: unknown) => sanitizeText(String(k), 60)).filter(Boolean)
      : [];
    const useAi = Boolean(req.body?.useAi);

    const recentRows = db
      .prepare("SELECT text_ar FROM mind_space_content_history WHERE user_id = ? AND content_kind = 'motivation' ORDER BY id DESC LIMIT 12")
      .all(userId) as Array<{ text_ar: string }>;
    const recentTexts = recentRows.map((r) => r.text_ar);

    if (useAi && isAiConfigured()) {
      const aiMsg = await tryGenerateAiMotivation(moodKey, category, recentTexts);
      if (aiMsg) {
        const aiItem = {
          key: `ai_mot_${Date.now()}`,
          category: aiMsg.category,
          categoryAr: aiMsg.categoryAr,
          moodFit: [moodKey || 'all'],
          textAr: aiMsg.textAr,
          textEn: aiMsg.textEn,
        };
        recordShownContent(userId, 'motivation', aiItem);
        res.json({ message: aiItem, source: 'ai' });
        return;
      }
    }

    const picked = pickFreshFromBank(userId, 'motivation', MOTIVATION_BANK, moodKey, category, excludeKeys, 20);
    recordShownContent(userId, 'motivation', picked);
    res.json({ message: picked, source: 'library' });
  })
);

mindSpaceRouter.get('/mind-space-hub/journal', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const limit = Math.min(50, Math.max(5, Number(req.query.limit) || 30));
  const entries = db
    .prepare('SELECT * FROM mind_space_journal_entries WHERE user_id = ? ORDER BY entry_date DESC, id DESC LIMIT ?')
    .all(userId, limit);
  res.json({ entries, prompts: JOURNAL_PROMPTS });
});

mindSpaceRouter.post('/mind-space-hub/journal', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const content = sanitizeText(req.body?.content, 6000);
  if (!content) {
    res.status(400).json({ error: 'Please write something before saving.', errorAr: 'اكتب أي فكرة بسيطة قبل الحفظ.' });
    return;
  }
  const title = sanitizeText(req.body?.title || '', 150);
  const promptUsed = sanitizeText(req.body?.promptUsed || '', 200);
  const entryDate = sanitizeText(req.body?.entryDate || todayIso(), 15) || todayIso();

  const info = db
    .prepare('INSERT INTO mind_space_journal_entries (user_id, title, prompt_used, content, entry_date) VALUES (?, ?, ?, ?, ?)')
    .run(userId, title, promptUsed, content, entryDate);

  // Privacy-safe activity marker: logs ONLY that a private reflection was written, NEVER its content
  db.prepare(
    'INSERT INTO mind_space_activity_completions (user_id, feature_type, activity_key, title_ar, title_en, details) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(userId, 'journal', 'private_entry', 'كتبت في مفكرتك الخاصة', 'Wrote a private journal entry', '');

  const entry = db.prepare('SELECT * FROM mind_space_journal_entries WHERE id = ?').get(Number(info.lastInsertRowid));
  res.status(201).json({ entry });
});

mindSpaceRouter.patch('/mind-space-hub/journal/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT id FROM mind_space_journal_entries WHERE id = ? AND user_id = ?').get(id, userId);
  if (!existing) {
    res.status(404).json({ error: 'Journal entry not found.', errorAr: 'التدوينة غير موجودة.' });
    return;
  }

  const content = sanitizeText(req.body?.content, 6000);
  if (!content) {
    res.status(400).json({ error: 'Journal content cannot be empty.', errorAr: 'محتوى التدوينة مينفعش يكون فاضي.' });
    return;
  }
  const title = sanitizeText(req.body?.title || '', 150);

  db.prepare("UPDATE mind_space_journal_entries SET title = ?, content = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?").run(
    title,
    content,
    id,
    userId
  );

  const entry = db.prepare('SELECT * FROM mind_space_journal_entries WHERE id = ?').get(id);
  res.json({ entry });
});

mindSpaceRouter.delete('/mind-space-hub/journal/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT id FROM mind_space_journal_entries WHERE id = ? AND user_id = ?').get(id, userId);
  if (!existing) {
    res.status(404).json({ error: 'Journal entry not found.', errorAr: 'التدوينة غير موجودة.' });
    return;
  }
  db.prepare('DELETE FROM mind_space_journal_entries WHERE id = ? AND user_id = ?').run(id, userId);
  res.json({ ok: true });
});

mindSpaceRouter.post('/mind-space-hub/activities/complete', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const featureType = sanitizeText(req.body?.featureType, 30);
  const validTypes = ['breathe', 'brain_break', 'motivation', 'calm', 'mood'];
  if (!validTypes.includes(featureType)) {
    res.status(400).json({ error: 'Invalid activity type.', errorAr: 'نوع النشاط غير صالح.' });
    return;
  }

  const activityKey = sanitizeText(req.body?.activityKey || featureType, 60);
  const titleAr = sanitizeText(req.body?.titleAr || 'أتممت نشاط استرخاء', 160);
  const titleEn = sanitizeText(req.body?.titleEn || 'Completed a Mind Space break', 160);
  const durationSeconds = Math.max(0, Math.min(3600, Number(req.body?.durationSeconds) || 0));

  db.prepare(
    'INSERT INTO mind_space_activity_completions (user_id, feature_type, activity_key, title_ar, title_en, duration_seconds) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(userId, featureType, activityKey, titleAr, titleEn, durationSeconds);

  const recentActivities = db
    .prepare(
      'SELECT id, feature_type, activity_key, title_ar, title_en, duration_seconds, created_at FROM mind_space_activity_completions WHERE user_id = ? ORDER BY id DESC LIMIT 8'
    )
    .all(userId);

  const completedThisWeek = (
    db
      .prepare(
        "SELECT COUNT(*) as c FROM mind_space_activity_completions WHERE user_id = ? AND date(created_at) >= date('now', '-6 days')"
      )
      .get(userId) as { c: number }
  ).c;

  res.status(201).json({ ok: true, recentActivities, completedThisWeek });
});

mindSpaceRouter.patch('/mind-space-hub/preferences', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  getOrCreateMindPreferences(userId);

  const sound = sanitizeText(req.body?.preferredAmbientSound || 'rain', 40);
  const vol = Math.max(0, Math.min(1, Number(req.body?.preferredVolume ?? 0.6)));
  const allowAiJournal = req.body?.allowAiJournalPersonalization ? 1 : 0;

  db.prepare(`
    UPDATE mind_space_preferences
    SET preferred_ambient_sound = ?,
        preferred_volume = ?,
        allow_ai_journal_personalization = ?,
        updated_at = datetime('now')
    WHERE user_id = ?
  `).run(sound, vol, allowAiJournal, userId);

  const prefs = db.prepare('SELECT * FROM mind_space_preferences WHERE user_id = ?').get(userId);
  res.json({ preferences: prefs });
});
