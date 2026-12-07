'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Database, FileSpreadsheet, PencilLine, Plus, RefreshCw, RotateCcw } from 'lucide-react';
import { TEXT_LINK, useIgniteLanguage } from './ignite-context';
import styles from './cafe-excel-comparison.module.css';

type Translate = ReturnType<typeof useIgniteLanguage>;
type Drink = 'americano' | 'latte' | 'lemonade';
type Branch = 'cityHall' | 'yeoksam';
type Sale = { branch: Branch; drink: Drink; cups: number };

const drinkLabels: Record<Drink, [string, string]> = {
  americano: ['아메리카노', 'Americano'],
  latte: ['카페라테', 'Caffè latte'],
  lemonade: ['레몬에이드', 'Lemonade'],
};
const branchLabels: Record<Branch, [string, string]> = {
  cityHall: ['시청점', 'City Hall'],
  yeoksam: ['역삼점', 'Yeoksam'],
};
const openingSales: Sale[] = [
  { branch: 'cityHall', drink: 'americano', cups: 35 },
  { branch: 'cityHall', drink: 'latte', cups: 50 },
  { branch: 'cityHall', drink: 'lemonade', cups: 12 },
  { branch: 'yeoksam', drink: 'americano', cups: 45 },
  { branch: 'yeoksam', drink: 'latte', cups: 10 },
  { branch: 'yeoksam', drink: 'lemonade', cups: 8 },
];
const additionalLattes = 30;
const updatedSales = openingSales.map(sale => sale.branch === 'yeoksam' && sale.drink === 'latte'
  ? { ...sale, cups: sale.cups + additionalLattes }
  : sale);

function summarize(sales: Sale[]) {
  const byDrink: Record<Drink, number> = { americano: 0, latte: 0, lemonade: 0 };
  let total = 0;
  for (const sale of sales) {
    byDrink[sale.drink] += sale.cups;
    total += sale.cups;
  }
  const ranking = (Object.keys(byDrink) as Drink[])
    .map(drink => ({ drink, cups: byDrink[drink] }))
    .sort((a, b) => b.cups - a.cups);
  return { total, ranking };
}

function FormulaBar({ cell, value }: { cell: string; value: string }) {
  return (
    <div className={styles.formula}>
      <span>{cell}</span><i aria-hidden="true">ƒx</i><code>{value}</code>
    </div>
  );
}

function SalesSheet({ t, sales, updated }: { t: Translate; sales: Sale[]; updated: boolean }) {
  const { total, ranking } = summarize(sales);
  const leader = ranking[0];
  const leaderName = t(...drinkLabels[leader.drink]);
  return (
    <div className={styles.worksheet}>
      <div className={styles.workbookBar}><FileSpreadsheet size={15} aria-hidden="true" /> {t('카페 판매 사본.xlsx', 'Café sales copy.xlsx')}</div>
      <FormulaBar cell="C8" value="=SUM(C2:C7)" />
      <table className={styles.table} aria-label={t('이 파일에 복사한 판매 원본 6행', 'Six sales rows copied into this file')}>
        <thead>
          <tr className={styles.letters} aria-hidden="true"><th></th><th>A</th><th>B</th><th>C</th></tr>
          <tr><td className={styles.rowNum}>1</td><th scope="col">{t('매장', 'Store')}</th><th scope="col">{t('메뉴', 'Drink')}</th><th scope="col">{t('잔 수', 'Cups')}</th></tr>
        </thead>
        <tbody>{sales.map((sale, i) => (
          <tr key={sale.branch + sale.drink}>
            <th scope="row" className={styles.rowNum}>{i + 2}</th><td>{t(...branchLabels[sale.branch])}</td>
            <td>{t(...drinkLabels[sale.drink])}</td><td className={updated && sale.branch === 'yeoksam' && sale.drink === 'latte' ? styles.changed : styles.numeric}>{sale.cups}</td>
          </tr>
        ))}</tbody>
        <tfoot><tr><th scope="row" className={styles.rowNum}>8</th><th colSpan={2}>{t('합계', 'Total')}</th><td className={styles.selected}>{total}</td></tr></tfoot>
      </table>
      <div className={styles.mapping}>
        <p>{t('각 메뉴를 SUMIF로 합산 · 1위', 'Sum each drink with SUMIF · Top')}　<strong>{leaderName} {leader.cups}{t('잔', ' cups')}</strong></p>
        <code>{`=SUMIF(B2:B7,"${leaderName}",C2:C7)`}</code>
      </div>
      <div className={styles.tabbar}><span>{t('판매 원본', 'Sales rows')}</span></div>
    </div>
  );
}

function ModelSheet({ t, sales }: { t: Translate; sales: Sale[] }) {
  const [selectedDrink, setSelectedDrink] = useState<Drink | null>(null);
  const { ranking, total } = summarize(sales);
  const index = ranking.findIndex(entry => entry.drink === selectedDrink);
  const stores = sales.filter(sale => sale.drink === selectedDrink);
  return (
    <div className={styles.worksheet}>
      <div className={styles.workbookBar}><Database size={15} aria-hidden="true" /> {t('카페 판매 모델 · 연결 피벗', 'Café sales model · Connected PivotTable')}</div>
      <FormulaBar cell={index === -1 ? 'B5' : 'B' + (index + 2)} value={index === -1 ? String(total) : String(ranking[index].cups)} />
      <table className={styles.table} aria-label={t('메뉴별 판매 잔 수 피벗 테이블', 'PivotTable of cups sold by drink')}>
        <thead>
          <tr className={styles.letters} aria-hidden="true"><th></th><th>A</th><th>B</th></tr>
          <tr><td className={styles.rowNum}>1</td><th scope="col">{t('메뉴', 'Drink')}</th><th scope="col">{t('판매 잔 수 ↓', 'Cups sold ↓')}</th></tr>
        </thead>
        <tbody>{ranking.map(({ drink, cups }, i) => (
          <tr key={drink}>
            <th scope="row" className={styles.rowNum}>{i + 2}</th>
            <td><button type="button" className={styles.menuButton} onClick={() => setSelectedDrink(drink)}
              aria-pressed={selectedDrink === drink} aria-controls="cafe-store-detail">{t(...drinkLabels[drink])}</button></td>
            <td className={drink === selectedDrink ? styles.selected : styles.numeric}>{cups}</td>
          </tr>
        ))}</tbody>
        <tfoot><tr><th scope="row" className={styles.rowNum}>5</th><th>{t('총합계', 'Grand total')}</th><td className={selectedDrink === null ? styles.selected : styles.numeric}>{total}</td></tr></tfoot>
      </table>
      <div className={styles.drill} id="cafe-store-detail" aria-live="polite">
        {selectedDrink
          ? <><strong>{t(...drinkLabels[selectedDrink])}</strong>　{stores.map(sale => t(...branchLabels[sale.branch]) + ' ' + sale.cups + t('잔', ' cups')).join(' + ')}</>
          : t('메뉴를 누르면 두 매장의 판매 내역이 보입니다.', 'Select a drink to see the two store totals.')}
      </div>
      <div className={styles.mapping}>
        <p>{t('피벗의 행', 'Pivot rows')}　<strong>{t('메뉴', 'Drink')}</strong></p>
        <p>{t('값', 'Values')}　<strong>{t('판매 잔 수', 'Cups sold')}</strong>　{t(' · Power BI 모델에서 수량을 합산한 값', ' · Sum of quantities in the Power BI model')}</p>
      </div>
      <div className={styles.tabbar}><span>{t('메뉴별 피벗', 'Sales by drink')}</span></div>
    </div>
  );
}

export function CafeExcelComparison() {
  const t = useIgniteLanguage();
  const [modelChanged, setModelChanged] = useState(false);
  const [fileUpdated, setFileUpdated] = useState(false);
  const [pivotUpdated, setPivotUpdated] = useState(false);
  const [resetVersion, setResetVersion] = useState(0);
  const fileRows = fileUpdated ? updatedSales : openingSales;
  const pivotRows = pivotUpdated ? updatedSales : openingSales;
  const file = summarize(fileRows);
  const pivot = summarize(pivotRows);
  const status = !modelChanged
    ? t('같은 6행으로 시작해 두 합계가 같습니다.', 'Both start with the same six rows and the same total.')
    : fileUpdated && pivotUpdated
      ? t('새 판매를 양쪽에 반영해 두 합계가 다시 같습니다.', 'Both now include the new sales and the totals match again.')
      : !fileUpdated && !pivotUpdated
        ? t('모델에 30잔이 추가됐습니다. 아래에서 피벗을 새로 고치거나 파일의 수량을 바꿔 보세요.', 'The model has 30 more cups. Refresh the pivot or edit the local cell below.')
        : pivotUpdated
          ? t('피벗은 새 모델 값을 읽었습니다. 파일의 C6에는 아직 10잔이 있습니다.', 'The pivot has read the new model values. The file still has 10 cups in C6.')
          : t('파일의 합계가 즉시 바뀌었습니다. 피벗도 새로 고치면 모델의 최신 값을 읽습니다.', 'The file recalculated immediately. Refresh the pivot to read the latest model values.');

  function reset() {
    setModelChanged(false);
    setFileUpdated(false);
    setPivotUpdated(false);
    setResetVersion(value => value + 1);
  }

  return (
    <div className="mx-auto max-w-6xl space-y-5 pb-3">
      <nav aria-label={t('현재 위치', 'Breadcrumb')}><Link href="/ignite-2026" className={TEXT_LINK}><ArrowLeft size={16} aria-hidden="true" /> Ignite 2026</Link></nav>
      <header className="space-y-2">
        <p className="text-sm font-semibold text-emerald-800 dark:text-emerald-300">{t('Fabric IQ × Excel · 카페 모의 실습', 'Fabric IQ × Excel · Café simulation')}</p>
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{t('두 매장에서 가장 많이 팔린 음료는?', 'What sold best across our two cafés?')}</h1>
        <p className="max-w-4xl text-sm leading-relaxed text-fg-muted sm:text-base">{t(
          '시트는 이 파일에 복사한 판매량을 더합니다. 연결 피벗은 새로 고칠 때마다 Power BI 모델에서 메뉴별 판매량을 다시 읽습니다. 역삼점 판매가 늘면 어느 쪽에서 1위가 먼저 바뀔까요?',
          'The worksheet adds up the sales copied into this file. When you refresh the connected PivotTable, it reads sales by drink from the Power BI model. If Yeoksam sells more lattes, where will you see the new bestseller first?',
        )}</p>
      </header>

      <div className={styles.controls}>
        <div>
          <p className="text-sm font-semibold">{t('역삼점 카페라테가 30잔 더 팔렸다면?', 'What if Yeoksam sells 30 more lattes?')}</p>
          <p className="mt-1 text-xs text-fg-muted">{t('예시 데이터만 바뀝니다. 실제 서비스 호출은 없습니다.', 'Changes sample data only. No live service calls.')}</p>
        </div>
        <div className={styles.actions}>
          <button type="button" className={styles.add} disabled={modelChanged} onClick={() => setModelChanged(true)}>
            <Plus size={16} aria-hidden="true" />{modelChanged ? t('모델에 30잔 추가됨', '30 cups added to model') : t('역삼점 카페라테 30잔 추가', 'Add 30 Yeoksam lattes')}
          </button>
          <button type="button" className={styles.reset} disabled={!modelChanged} onClick={reset}><RotateCcw size={14} aria-hidden="true" />{t('처음으로', 'Reset')}</button>
        </div>
      </div>

      <p className={styles.live} role="status">{status}</p>
      <div className={styles.comparison}>
        <section className={styles.side} aria-labelledby="cafe-local">
          <div className={styles.summary}>
            <div className={styles.method}><FileSpreadsheet size={19} aria-hidden="true" /><h2 id="cafe-local">{t('Excel 시트 합계', 'Excel sheet sum')}</h2></div>
            <p className={styles.origin}>{t('이 파일에 복사한 6행', 'Six rows copied into this file')}</p>
            <p className={styles.quantity}><small>{t('총', 'Total')}</small> <strong>{file.total}</strong> {t('잔', 'cups')}</p>
            <p className={styles.winner}>{t('1위', 'Top')}　{t(...drinkLabels[file.ranking[0].drink])} {file.ranking[0].cups}{t('잔', ' cups')}</p>
            <p className={styles.state}>{fileUpdated ? t('C6 수정됨 · 합계 재계산', 'C6 edited · sum recalculated') : modelChanged ? t('복사본 유지 · C6은 10잔', 'Local copy · C6 still has 10') : t('복사한 시트 기준', 'Using copied cell values')}</p>
            <button type="button" className={styles.edit} disabled={!modelChanged || fileUpdated} onClick={() => setFileUpdated(true)}>
              <PencilLine size={14} aria-hidden="true" />{t('C6에 40 입력', 'Enter 40 in C6')}
            </button>
          </div>
          <div className={styles.localGrid}><SalesSheet t={t} sales={fileRows} updated={fileUpdated} /></div>
        </section>
        <section className={styles.side} aria-labelledby="cafe-model">
          <div className={styles.summary}>
            <div className={styles.method}><Database size={19} aria-hidden="true" /><h2 id="cafe-model">{t('Power BI 연결 피벗', 'Power BI–connected PivotTable')}</h2></div>
            <p className={styles.origin}>{t('Power BI 모델 · 판매 잔 수', 'Power BI model · Cups sold')}</p>
            <p className={styles.quantity}><small>{t('총', 'Total')}</small> <strong>{pivot.total}</strong> {t('잔', 'cups')}</p>
            <p className={styles.winner}>{t('1위', 'Top')}　{t(...drinkLabels[pivot.ranking[0].drink])} {pivot.ranking[0].cups}{t('잔', ' cups')}</p>
            <p className={styles.state}>{modelChanged && !pivotUpdated ? t('새로 고침 필요', 'Refresh needed') : pivotUpdated ? t('새로 고침 완료 · 최신 모델 값', 'Refreshed · latest model values') : t('모델 값과 일치', 'Matches current model')}</p>
            <button type="button" className={styles.refresh} disabled={!modelChanged || pivotUpdated} onClick={() => setPivotUpdated(true)}>
              <RefreshCw size={14} aria-hidden="true" />{t('피벗 새로 고침', 'Refresh PivotTable')}
            </button>
          </div>
          <div className={styles.modelGrid}><ModelSheet key={resetVersion} t={t} sales={pivotRows} /></div>
        </section>
      </div>
      <p className="text-sm leading-relaxed text-fg-muted">{t(
        '실제 Excel에서도 같은 6행으로 확인했습니다. Power BI에 연결된 피벗을 새로 고치자 총판매량이 160잔에서 190잔으로 늘고, 카페라테가 90잔으로 1위가 됐습니다.',
        'We tested the same six rows in Excel. After we refreshed the Power BI–connected PivotTable, the total rose from 160 to 190 cups and the latte took first place with 90.',
      )}</p>
    </div>
  );
}
