export function Logo() {
  return (
    <span className="flex items-center gap-2.5">
      <span className="flex size-[26px] items-center justify-center rounded-[7px] bg-primary">
        <svg
          viewBox="0 0 24 24"
          className="size-3.5"
          fill="none"
          stroke="#fff"
          strokeWidth={2.4}
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="M6 5h12M6 19h12M12 5v14" />
        </svg>
      </span>
      <span className="text-base font-[650] tracking-[-0.02em]">Fabrikasi</span>
    </span>
  )
}
