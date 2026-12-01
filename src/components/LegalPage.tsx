import React, { useEffect, useState } from 'react';

type LegalKind = 'privacy' | 'terms';

const UPDATED = 'نوفمبر 2026';

const PRIVACY: Array<{ h: string; p: string[] }> = [
  {
    h: 'إحنا مين وبنجمع إيه',
    p: [
      'سمارت إيديو منصة مذاكرة للطلاب. علشان تشتغل بنحفظ بياناتك اللي إنت بتكتبها أو بترفعها: الاسم والبريد الإلكتروني وكلمة السر (بتتخزن مشفّرة ومش بنقدر نشوفها)، والصف والمدرسة والتخصص والمواد، وخطتك الدراسية ومهامك، والملفات والملخصات اللي بترفعها، ونتايج الاختبارات والتقدم والنقاط.',
    ],
  },
  {
    h: 'بنستخدمها في إيه',
    p: [
      'بنستخدم بياناتك بس علشان نشغّل حسابك: نعرض موادك وخطتك وتقاريرك، ونظبط المحتوى على صفك وتخصصك، ونبعتلك رسائل الحساب (زي كود إعادة تعيين كلمة السر) لو الإرسال مفعّل.',
    ],
  },
  {
    h: 'بياناتك مش للبيع',
    p: [
      'إحنا ما بنبيعش بياناتك ولا بنأجّرها ولا بنشاركها مع معلنين. ما فيش إعلانات مبنية على بياناتك.',
    ],
  },
  {
    h: 'الذكاء الاصطناعي',
    p: [
      'لما تستخدم ميزة ذكاء اصطناعي (زي المساعد الذكي أو تلخيص ملف)، النص اللي بتبعته للميزة دي بيتبعت لمزوّد الذكاء الاصطناعي (Google Gemini) علشان يرد عليك. ما تكتبش فيها معلومات حساسة زي أرقام بطاقات أو كلمات سر.',
    ],
  },
  {
    h: 'مين يقدر يشوف بياناتك',
    p: [
      'إنت بس بتشوف ملفاتك وتقاريرك. مالك المنصة بيقدر يدخل على لوحة الإدارة علشان يدير الحسابات ويحل المشاكل. في مركز المذاكرة، اللي بتشاركه علناً (زي رسالة في غرفة) يقدر زمايلك يشوفوه.',
    ],
  },
  {
    h: 'حقوقك',
    p: [
      'تقدر تعدّل بياناتك من الإعدادات، وتطلب نسخة منها أو حذف حسابك وكل بياناتك في أي وقت بالتواصل معانا على البريد الموجود تحت. هنرد في أقرب وقت.',
    ],
  },
  {
    h: 'الأطفال',
    p: ['لو عمرك أقل من 18 سنة، لازم وليّ أمرك يعرف إنك بتستخدم المنصة. ولي الأمر يقدر يطلب حذف الحساب في أي وقت.'],
  },
  {
    h: 'الأمان والتخزين',
    p: [
      'بياناتك محفوظة على سيرفر المنصة وبنحاول نحميها بكلمات سر مشفّرة وجلسات آمنة. مفيش نظام آمن 100%، فاختار كلمة سر قوية ومتشاركهاش.',
    ],
  },
];

const TERMS: Array<{ h: string; p: string[] }> = [
  {
    h: 'الموافقة',
    p: ['باستخدامك سمارت إيديو أو إنشاء حساب فيه، إنت بتوافق على الشروط دي وعلى سياسة الخصوصية. لو مش موافق، من فضلك ما تستخدمش المنصة.'],
  },
  {
    h: 'حسابك',
    p: ['إنت مسؤول عن حسابك وكلمة السر. اكتب بيانات صحيحة، وما تشاركش حسابك مع حد، وبلّغنا لو حسيت إن حد دخل عليه.'],
  },
  {
    h: 'الاستخدام المسموح',
    p: [
      'المنصة للمذاكرة والتعلم. ممنوع: رفع محتوى مخالف للقانون أو مسيء، أو محتوى مملوك لغيرك من غير إذن، أو محاولة اختراق المنصة أو إزعاج المستخدمين الآخرين، أو استخدام المنصة بشكل آلي يضغط على الخدمة.',
    ],
  },
  {
    h: 'محتواك',
    p: ['الملفات والملاحظات اللي بترفعها تفضل ملكك. إنت بتديلنا إذن نخزنها ونعرضها ليك ونعالجها (بما فيها بالذكاء الاصطناعي لما تطلب إنت) علشان نقدم الخدمة.'],
  },
  {
    h: 'الذكاء الاصطناعي وحدود المعلومات',
    p: ['إجابات الذكاء الاصطناعي ممكن تحتوي أخطاء. راجعها مع كتابك ومدرسك. التوقعات والنقاط في المنصة للمساعدة في المتابعة وما بتضمنش نتيجة معينة في الامتحان. بيانات مدارس التكنولوجيا التطبيقية مبدئية ومأخوذة من قوائم 2025/2026 وممكن تتغير.'],
  },
  {
    h: 'إيقاف الحساب',
    p: ['ممكن نوقف أو نحذف حساب بيخالف الشروط دي. وإنت تقدر تطلب حذف حسابك في أي وقت.'],
  },
  {
    h: 'عدم الضمان',
    p: ['بنحاول نخلي المنصة شغالة طول الوقت لكن مش بنضمن إنها تكون من غير أخطاء أو انقطاع. خد نسخة من ملفاتك المهمة بنفسك كمان.'],
  },
  {
    h: 'تعديل الشروط',
    p: ['ممكن نعدّل الشروط دي، ولو التعديل مهم هنبلّغك جوه المنصة. استمرارك في الاستخدام معناه موافقتك على النسخة المحدّثة.'],
  },
];

export const LegalLinks: React.FC<{ className?: string; lang?: 'ar' | 'en' }> = ({ className = '', lang = 'ar' }) => (
  <div className={`flex items-center justify-center gap-3 text-xs ${className}`} dir={lang === 'ar' ? 'rtl' : 'ltr'}>
    <a href="/terms" target="_blank" rel="noopener" className="underline underline-offset-2 hover:opacity-80">
      {lang === 'ar' ? 'شروط الاستخدام' : 'Terms of Use'}
    </a>
    <span aria-hidden>·</span>
    <a href="/privacy" target="_blank" rel="noopener" className="underline underline-offset-2 hover:opacity-80">
      {lang === 'ar' ? 'سياسة الخصوصية' : 'Privacy Policy'}
    </a>
  </div>
);

export const LegalPage: React.FC<{ kind: LegalKind }> = ({ kind }) => {
  const [email, setEmail] = useState('');
  useEffect(() => {
    document.title = kind === 'privacy' ? 'سياسة الخصوصية - سمارت إيديو' : 'شروط الاستخدام - سمارت إيديو';
    fetch('/api/auth/config')
      .then((r) => r.json())
      .then((c: { contactEmail?: string }) => setEmail(c.contactEmail || ''))
      .catch(() => setEmail(''));
  }, [kind]);
  const sections = kind === 'privacy' ? PRIVACY : TERMS;
  const title = kind === 'privacy' ? 'سياسة الخصوصية' : 'شروط الاستخدام';
  return (
    <div dir="rtl" lang="ar" className="min-h-screen bg-[#0D0A2B] text-white px-4 py-8 sm:py-12">
      <div className="max-w-2xl mx-auto">
        <a href="/" className="text-xs font-bold text-cyan-300 hover:underline">← الرجوع لسمارت إيديو</a>
        <h1 className="font-display text-3xl font-extrabold mt-4">{title}</h1>
        <p className="text-xs text-indigo-200/70 mt-1">آخر تحديث: {UPDATED}</p>
        <div className="mt-6 space-y-6">
          {sections.map((s, i) => (
            <section key={s.h}>
              <h2 className="text-lg font-extrabold text-cyan-200">{i + 1}. {s.h}</h2>
              {s.p.map((x) => (
                <p key={x} className="mt-2 text-sm leading-7 text-indigo-100">{x}</p>
              ))}
            </section>
          ))}
          <section>
            <h2 className="text-lg font-extrabold text-cyan-200">{sections.length + 1}. للتواصل</h2>
            <p className="mt-2 text-sm leading-7 text-indigo-100">
              لأي سؤال أو طلب حذف بيانات:{' '}
              {email ? (
                <a className="text-cyan-300 underline" href={`mailto:${email}`} dir="ltr">{email}</a>
              ) : (
                <span dir="ltr">[بريد المالك: يتحدد من CONTACT_EMAIL أو OWNER_EMAIL]</span>
              )}
            </p>
          </section>
        </div>
        <div className="mt-10 pt-4 border-t border-white/10">
          <LegalLinks className="text-indigo-200" />
        </div>
      </div>
    </div>
  );
};
