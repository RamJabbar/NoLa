'use client';

import Link from 'next/link';
import { ArrowRight, BookOpen, GraduationCap, Mic, Newspaper, QrCode } from 'lucide-react';
import { useI18n } from '@/components/I18nProvider';

export default function WorkspacePage() {
  const { messages: m } = useI18n();
  const studyLinks = [
    { href: '/app/dictionary', label: m.nav.dictionary, icon: BookOpen },
    { href: '/app/speaking', label: m.nav.speaking, icon: Mic },
    { href: '/app/mading', label: m.nav.mading, icon: Newspaper },
  ];

  return (
    <div className="mx-auto max-w-5xl px-5 py-8 sm:px-10 sm:py-14">
      <h1 className="font-editorial text-4xl sm:text-5xl">{m.landing.workspace}</h1>
      <div className="mt-7 grid gap-3 sm:grid-cols-2">
        <Link href="/app/teacher" className="nola-btn-primary !justify-start !px-5 !py-4">
          <GraduationCap aria-hidden="true" size={21} />
          {m.landing.startAsTeacher}
          <ArrowRight aria-hidden="true" size={18} className="ml-auto shrink-0" />
        </Link>
        <Link href="/app/join" className="nola-btn-secondary !justify-start !px-5 !py-4">
          <QrCode aria-hidden="true" size={21} />
          {m.landing.joinAsStudent}
          <ArrowRight aria-hidden="true" size={18} className="ml-auto shrink-0" />
        </Link>
      </div>

      <h2 className="font-editorial mb-3 mt-10 text-2xl">{m.landing.selfStudy}</h2>
      <ul className="divide-y divide-nola-border border-y border-nola-border">
        {studyLinks.map(({ href, label, icon: Icon }) => (
          <li key={href}>
            <Link href={href} className="flex min-h-14 items-center gap-3 py-3 font-semibold hover:text-nola-primary">
              <Icon aria-hidden="true" size={19} />
              {label}
              <ArrowRight aria-hidden="true" size={17} className="ml-auto shrink-0" />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
