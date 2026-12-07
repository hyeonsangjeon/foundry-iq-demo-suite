import type { Metadata } from 'next';
import { CafeExcelComparison } from '@/components/ignite/cafe-excel-comparison';
import { CafeExcelResources } from '@/components/ignite/cafe-excel-resources';

export const metadata: Metadata = { title: 'Café sales in Excel | Fabric IQ | Microsoft Ignite 2026' };

export default function FabricExcelPage() {
  return (
    <>
      <CafeExcelComparison />
      <CafeExcelResources />
    </>
  );
}
