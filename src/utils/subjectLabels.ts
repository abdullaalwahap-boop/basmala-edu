const AR: Record<string, string> = {
  mathematics: 'الرياضيات',
  physics: 'الفيزياء',
  chemistry: 'الكيمياء',
  biology: 'الأحياء',
  arabic: 'اللغة العربية',
  english: 'اللغة الإنجليزية',
  history: 'التاريخ',
  geography: 'الجغرافيا',
  'science & math': 'فريق العلوم والرياضيات',
  safety: 'السلامة المهنية',
  religion: 'التربية الدينية',
  entrepreneurship: 'ريادة الأعمال والابتكار',
  'social studies': 'الدراسات الاجتماعية',
  economics: 'الاقتصاد',
  science: 'العلوم',
  programming_ai: 'البرمجة والذكاء الاصطناعي',
  plc_electrical: 'الكهرباء والتحكم PLC',
  mechatronics: 'الميكاترونيكس',
  networks_telecom: 'الشبكات والاتصالات',
  renewable_energy: 'الطاقة المتجددة',
};

/** Arabic display label for a stored subject key (English keys, specialty group codes). */
export function subjectLabel(name: string | null | undefined, isAr: boolean): string {
  const raw = String(name || '');
  if (!isAr) return raw === 'programming_ai' ? 'Programming & AI' : raw;
  return AR[raw.toLowerCase()] || raw;
}
