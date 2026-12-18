import { useId } from "react";

/** Pilot mark: an aircraft climbing, on the brand gradient. */
export function Logo({ size = 40, className }: { size?: number; className?: string }) {
  const uid = useId().replace(/:/g, "");
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 128 128"
      width={size}
      height={size}
      className={className}
      role="img"
      aria-label="Pilot"
    >
      <defs>
        <linearGradient id={`${uid}g`} x1="14" y1="8" x2="114" y2="124" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#5cf7cf" />
          <stop offset="1" stopColor="#22c7ea" />
        </linearGradient>
        <linearGradient id={`${uid}s`} x1="0" y1="0" x2="0" y2="128" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#fff" stopOpacity=".35" />
          <stop offset=".5" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect width="128" height="128" rx="32" fill={`url(#${uid}g)`} />
      <rect width="128" height="128" rx="32" fill={`url(#${uid}s)`} />
      <g transform="translate(64 64) rotate(40) scale(.9) translate(-64 -64)">
        <path d="M64 16 L98 96 L64 80 L30 96 Z" fill="#06151c" stroke="#06151c" strokeWidth="6" strokeLinejoin="round" />
        <path d="M64 30 V74" stroke="#4fe9d0" strokeWidth="5" strokeLinecap="round" opacity=".9" />
        <circle cx="64" cy="104" r="4.5" fill="#06151c" />
        <circle cx="64" cy="115" r="3.2" fill="#06151c" opacity=".75" />
        <circle cx="64" cy="124" r="2.2" fill="#06151c" opacity=".5" />
      </g>
    </svg>
  );
}
