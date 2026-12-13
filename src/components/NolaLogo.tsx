'use client';

export function NolaLogo({
  light = false,
  className = '',
}: {
  light?: boolean;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex shrink-0 items-center ${
        light ? 'rounded-full bg-white px-3.5 py-1.5 shadow-sm' : ''
      } ${className}`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/nola-logo.png"
        alt="NoLa"
        width={110}
        height={40}
        className="h-8 w-auto select-none object-contain sm:h-9"
      />
    </span>
  );
}
