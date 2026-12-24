'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { OfflineBoardWorkspace } from '@/components/offline/OfflineBoardWorkspace';

function OfflineBoardInner() {
  const params = useSearchParams();
  const classId = params.get('classId') || undefined;
  const classCode = params.get('classCode') || undefined;
  const back = params.get('back') || undefined;

  return (
    <OfflineBoardWorkspace
      initialClassId={classId}
      initialClassCode={classCode}
      onlineBackHref={back}
    />
  );
}

export default function OfflineBoardPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center bg-[#FBF6EE] text-sm font-bold text-[#0B1A33]">
          Memuat Papan Tulis Offline...
        </div>
      }
    >
      <OfflineBoardInner />
    </Suspense>
  );
}
