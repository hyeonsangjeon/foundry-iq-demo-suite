'use client';

import { useEffect, useState } from 'react';
import { getLocale } from '@/lib/i18n';

export function useIgniteLanguage() {
  const [korean, setKorean] = useState(false);
  useEffect(() => {
    setKorean(getLocale() === 'ko');
  }, []);
  return (ko: string, en: string) => (korean ? ko : en);
}

export const FABRIC_IQ_EXCEL_ANNOUNCEMENT =
  'https://techcommunity.microsoft.com/blog/excelblog/a-more-powerful-excel-new-functions-and-copilot-capabilities/4573868';

export const TEXT_LINK =
  'inline-flex items-center gap-1.5 rounded-sm text-sm font-semibold text-sky-800 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 dark:text-sky-300';
