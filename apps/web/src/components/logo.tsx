/** The Pandai mark: an anvil with a spark, as in /icon.svg. */
export function LogoMark({ className = 'size-[26px] rounded-[7px]' }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <rect width="64" height="64" fill="#0F2A44" />
      <g transform="translate(0.5 4)">
        <path
          d="M9 26 C14.5 26 17.5 24.5 21 22 H53 V29 H45 C42 29 40.5 31 40.5 34 V38.5 H46 V45 H18 V38.5 H23.5 V34 C23.5 31 22 29 19.5 29 C15 29 11.5 28 9 26 Z"
          fill="#fff"
        />
        <path
          d="M39 9.5 L40.8 15 M46.5 11 L44 16.2 M51 17.5 L46 18.6"
          fill="none"
          stroke="#F5A524"
          strokeWidth={2.8}
          strokeLinecap="round"
        />
      </g>
    </svg>
  )
}

export function Logo() {
  return (
    <span className="flex items-center gap-2.5">
      <LogoMark />
      <span className="text-base font-[650] tracking-[-0.02em]">Pandai</span>
    </span>
  )
}
