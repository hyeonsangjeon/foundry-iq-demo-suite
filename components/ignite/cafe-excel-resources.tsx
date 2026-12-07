'use client';

import { ExternalLink } from 'lucide-react';
import { FABRIC_IQ_EXCEL_ANNOUNCEMENT, TEXT_LINK, useIgniteLanguage } from './ignite-context';

export function CafeExcelResources() {
  const t = useIgniteLanguage();
  return (
    <aside className="mx-auto max-w-6xl border-t border-stroke-divider py-5" aria-label={t('공식 자료', 'Official resources')}>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <a href={FABRIC_IQ_EXCEL_ANNOUNCEMENT} target="_blank" rel="noopener noreferrer" className={TEXT_LINK}>
          {t('Excel 제품팀의 Fabric IQ 소개', 'Fabric IQ from the Excel team')} <ExternalLink size={14} aria-hidden />
        </a>
        <a href="https://learn.microsoft.com/en-us/power-bi/collaborate-share/office-integration/service-connect-excel-power-bi-datasets" target="_blank" rel="noopener noreferrer" className={TEXT_LINK}>
          {t('Excel에서 내 Power BI 모델 연결하기', 'Connect your Power BI model in Excel')} <ExternalLink size={14} aria-hidden />
        </a>
      </div>
    </aside>
  );
}
