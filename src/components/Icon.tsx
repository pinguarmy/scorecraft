import type { ReactNode } from 'react';

const paths = {
  play: <path d="m9 5 11 7-11 7Z" fill="currentColor" stroke="none" />,
  pause: <path d="M8 5v14M16 5v14" strokeWidth="4" />,
  stop: <rect x="6" y="6" width="12" height="12" rx="1" fill="currentColor" stroke="none" />,
  upload: <path d="M12 16V3m-5 5 5-5 5 5M4 16v5h16v-5" />,
  file: <path d="M6 3h8l4 4v14H6Z M14 3v5h4M9 12h6M9 16h6" />,
  back: <path d="m14 6-6 6 6 6M5 5v14" />,
  forward: <path d="m10 6 6 6-6 6M19 5v14" />,
  pen: <path d="m4 16 11-11 4 4L8 20H4ZM13 7l4 4" />,
  close: <path d="m6 6 12 12M6 18 18 6" />,
  undo: <path d="M8 7H3V2m0 5a9 9 0 1 1-1 9" />,
} satisfies Record<string, ReactNode>;

export function Icon({ name, size = 18 }: { name: keyof typeof paths; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  );
}
