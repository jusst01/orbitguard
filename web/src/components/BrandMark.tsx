interface BrandMarkProps {
  className?: string;
}

export function BrandMark({ className = "h-7 w-7" }: BrandMarkProps) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Outer calibrated orbital track */}
      <circle
        cx="16"
        cy="16"
        r="13"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeOpacity="0.35"
        strokeDasharray="3 3"
      />
      {/* Shielded inner meridian */}
      <path
        d="M16 4.5L25 8.5V15.4C25 21.1 21.2 25.8 16 27.5C10.8 25.8 7 21.1 7 15.4V8.5L16 4.5Z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      {/* Dual-oracle convergence arc + median point */}
      <path
        d="M11 16.5C12.3 13.8 14.1 12.5 16 12.5C17.9 12.5 19.7 13.8 21 16.5"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      <circle cx="16" cy="17.5" r="2.2" fill="currentColor" />
    </svg>
  );
}
