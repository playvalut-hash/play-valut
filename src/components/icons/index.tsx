/**
 * PlayVault SVG icon library.
 *
 * 24px grid, stroke 2.1 (clearer icons, 2026-12-28), currentColor — no emoji anywhere in UI chrome
 * (PRD §7). Every icon used in the app must exist here.
 */

type IconProps = {
  className?: string;
};

function Base({
  className,
  children,
  label,
}: IconProps & { children: React.ReactNode; label: string }) {
  return (
    <svg
      className={className}
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.1}
      strokeLinecap="round"
      strokeLinejoin="round"
      role="img"
      aria-label={label}
    >
      {children}
    </svg>
  );
}

export function HomeIcon({ className }: IconProps) {
  return (
    <Base className={className} label="Home">
      <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
      <polyline points="9 22 9 12 15 12 15 22" />
    </Base>
  );
}

export function ChatIcon({ className }: IconProps) {
  return (
    <Base className={className} label="Chat">
      <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
    </Base>
  );
}

export function WalletIcon({ className }: IconProps) {
  return (
    <Base className={className} label="Wallet">
      <path d="M20 7H4a2 2 0 0 1-2-2 2 2 0 0 1 2-2h16v4" />
      <path d="M20 7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5" />
      <circle cx="16.5" cy="14" r="1" />
    </Base>
  );
}

export function UserIcon({ className }: IconProps) {
  return (
    <Base className={className} label="Menu">
      <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
      <circle cx="12" cy="7" r="4" />
    </Base>
  );
}

export function GamepadIcon({ className }: IconProps) {
  return (
    <Base className={className} label="Games">
      <rect x="2" y="7" width="20" height="11" rx="5.5" />
      <path d="M7 10.5v5" />
      <path d="M4.5 13h5" />
      <line x1="16" y1="11.5" x2="16.01" y2="11.5" />
      <line x1="18.5" y1="14.5" x2="18.51" y2="14.5" />
    </Base>
  );
}

export function BellIcon({ className }: IconProps) {
  return (
    <Base className={className} label="Notifications">
      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
      <path d="M13.7 21a2 2 0 0 1-3.4 0" />
    </Base>
  );
}

export function SearchIcon({ className }: IconProps) {
  return (
    <Base className={className} label="Search">
      <circle cx="11" cy="11" r="7" />
      <line x1="21" y1="21" x2="16.5" y2="16.5" />
    </Base>
  );
}

export function PlusIcon({ className }: IconProps) {
  return (
    <Base className={className} label="Add">
      <line x1="12" y1="5" x2="12" y2="19" />
      <line x1="5" y1="12" x2="19" y2="12" />
    </Base>
  );
}

export function EditIcon({ className }: IconProps) {
  return (
    <Base className={className} label="Edit">
      <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
    </Base>
  );
}

export function TrashIcon({ className }: IconProps) {
  return (
    <Base className={className} label="Delete">
      <polyline points="3 6 5 6 21 6" />
      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
    </Base>
  );
}

export function XIcon({ className }: IconProps) {
  return (
    <Base className={className} label="Close">
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </Base>
  );
}

export function CheckIcon({ className }: IconProps) {
  return (
    <Base className={className} label="Check">
      <polyline points="20 6 9 17 4 12" />
    </Base>
  );
}

export function ChevronDownIcon({ className }: IconProps) {
  return (
    <Base className={className} label="Expand">
      <polyline points="6 9 12 15 18 9" />
    </Base>
  );
}

export function ChevronLeftIcon({ className }: IconProps) {
  return (
    <Base className={className} label="Back">
      <polyline points="15 18 9 12 15 6" />
    </Base>
  );
}

export function ChevronRightIcon({ className }: IconProps) {
  return (
    <Base className={className} label="Next">
      <polyline points="9 18 15 12 9 6" />
    </Base>
  );
}

export function CopyIcon({ className }: IconProps) {
  return (
    <Base className={className} label="Copy">
      <rect x="9" y="9" width="13" height="13" rx="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </Base>
  );
}

export function EyeIcon({ className }: IconProps) {
  return (
    <Base className={className} label="Show">
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
      <circle cx="12" cy="12" r="3" />
    </Base>
  );
}

export function EyeOffIcon({ className }: IconProps) {
  return (
    <Base className={className} label="Hide">
      <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
      <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
      <line x1="1" y1="1" x2="23" y2="23" />
    </Base>
  );
}

export function UploadIcon({ className }: IconProps) {
  return (
    <Base className={className} label="Upload">
      <polyline points="16 16 12 12 8 16" />
      <line x1="12" y1="12" x2="12" y2="21" />
      <path d="M20.39 18.39A5 5 0 0 0 18 9h-1.26A8 8 0 1 0 3 16.3" />
    </Base>
  );
}

export function DownloadIcon({ className }: IconProps) {
  return (
    <Base className={className} label="Download">
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="7 10 12 15 17 10" />
      <line x1="12" y1="15" x2="12" y2="3" />
    </Base>
  );
}

export function ImageIcon({ className }: IconProps) {
  return (
    <Base className={className} label="Image">
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <circle cx="8.5" cy="8.5" r="1.5" />
      <polyline points="21 15 16 10 5 21" />
    </Base>
  );
}

export function SendIcon({ className }: IconProps) {
  return (
    <Base className={className} label="Send">
      <line x1="22" y1="2" x2="11" y2="13" />
      <polygon points="22 2 15 22 11 13 2 9 22 2" />
    </Base>
  );
}

export function TagIcon({ className }: IconProps) {
  return (
    <Base className={className} label="Tag">
      <path d="M20.59 13.41 11 3H4v7l9.59 9.59a2 2 0 0 0 2.82 0l4.18-4.18a2 2 0 0 0 0-2.83z" />
      <line x1="7" y1="7" x2="7.01" y2="7" />
    </Base>
  );
}

export function NoteIcon({ className }: IconProps) {
  return (
    <Base className={className} label="Note">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
      <line x1="16" y1="13" x2="8" y2="13" />
      <line x1="16" y1="17" x2="8" y2="17" />
    </Base>
  );
}

export function LogoutIcon({ className }: IconProps) {
  return (
    <Base className={className} label="Log out">
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <polyline points="16 17 21 12 16 7" />
      <line x1="21" y1="12" x2="9" y2="12" />
    </Base>
  );
}

export function ShieldIcon({ className }: IconProps) {
  return (
    <Base className={className} label="Admin">
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
    </Base>
  );
}

export function UsersIcon({ className }: IconProps) {
  return (
    <Base className={className} label="Agents">
      <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </Base>
  );
}

export function CardIcon({ className }: IconProps) {
  return (
    <Base className={className} label="Payment method">
      <rect x="1" y="4" width="22" height="16" rx="2" />
      <line x1="1" y1="10" x2="23" y2="10" />
    </Base>
  );
}

export function LinkIcon({ className }: IconProps) {
  return (
    <Base className={className} label="Open link">
      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
    </Base>
  );
}

export function SparklesIcon({ className }: IconProps) {
  return (
    <Base className={className} label="Rewards">
      <path d="M12 3l1.88 5.76a2 2 0 0 0 1.36 1.36L21 12l-5.76 1.88a2 2 0 0 0-1.36 1.36L12 21l-1.88-5.76a2 2 0 0 0-1.36-1.36L3 12l5.76-1.88a2 2 0 0 0 1.36-1.36L12 3z" />
    </Base>
  );
}

export function ClockIcon({ className }: IconProps) {
  return (
    <Base className={className} label="Pending">
      <circle cx="12" cy="12" r="9" />
      <polyline points="12 7 12 12 15.5 14" />
    </Base>
  );
}

export function ArrowRightIcon({ className }: IconProps) {
  return (
    <Base className={className} label="Continue">
      <line x1="5" y1="12" x2="19" y2="12" />
      <polyline points="12 5 19 12 12 19" />
    </Base>
  );
}

export function TrophyIcon({ className }: IconProps) {
  return (
    <Base className={className} label="Leaderboard">
      <path d="M7 4h10v5a5 5 0 0 1-10 0z" />
      <path d="M7 6H4v1a4 4 0 0 0 4 4M17 6h3v1a4 4 0 0 1-4 4M12 14v4M8 21h8M9.5 18h5" />
    </Base>
  );
}

export function FlameIcon({ className }: IconProps) {
  return (
    <Base className={className} label="Hot games">
      <path d="M12 22a7 7 0 0 0 7-7c0-4-3-6-4-9-1 2-2 3-3 3 0-3-1-5-3-7 0 5-4 7-4 13a7 7 0 0 0 7 7z" />
      <path d="M12 22a3 3 0 0 0 3-3c0-2-3-4-3-4s-3 2-3 4a3 3 0 0 0 3 3z" />
    </Base>
  );
}

export function WheelIcon({ className }: IconProps) {
  return (
    <Base className={className} label="Spin and win">
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="2" />
      <path d="M12 3v7M12 14v7M3 12h7M14 12h7M5.6 5.6l5 5M13.4 13.4l5 5M18.4 5.6l-5 5M10.6 13.4l-5 5" />
    </Base>
  );
}

export function StarIcon({ className }: IconProps) {
  return (
    <Base className={className} label="Review">
      <path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3l-5.6 2.9 1.1-6.2L3 9.6l6.2-.9z" />
    </Base>
  );
}

export function ChartIcon({ className }: IconProps) {
  return (
    <Base className={className} label="Trending">
      <polyline points="3 17 9 11 13 15 21 7" />
      <polyline points="15 7 21 7 21 13" />
    </Base>
  );
}

export function MedalIcon({ className }: IconProps) {
  return (
    <Base className={className} label="Player level">
      <circle cx="12" cy="15" r="6" />
      <path d="M8.5 10 5 3h5l2 4 2-4h5l-3.5 7" />
      <path d="m12 12.5.9 1.7 1.9.3-1.4 1.3.3 1.9-1.7-.9-1.7.9.3-1.9-1.4-1.3 1.9-.3z" />
    </Base>
  );
}

export function SmileIcon({ className }: IconProps) {
  return (
    <Base className={className} label="Emoji">
      <circle cx="12" cy="12" r="9" />
      <path d="M8 14s1.5 2 4 2 4-2 4-2M9 9.5h.01M15 9.5h.01" />
    </Base>
  );
}

export function LockIcon({ className }: IconProps) {
  return (
    <Base className={className} label="Secure">
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </Base>
  );
}

export function PhoneIcon({ className }: IconProps) {
  return (
    <Base className={className} label="App">
      <rect x="6" y="2" width="12" height="20" rx="3" />
      <path d="M11 18h2" />
    </Base>
  );
}

export function ShareIcon({ className }: IconProps) {
  return (
    <Base className={className} label="Share">
      <path d="M12 15V3" />
      <polyline points="7 8 12 3 17 8" />
      <path d="M5 12H4a2 2 0 0 0-2 2v5a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-5a2 2 0 0 0-2-2h-1" />
    </Base>
  );
}

export function PlusSquareIcon({ className }: IconProps) {
  return (
    <Base className={className} label="Add to Home Screen">
      <rect x="3" y="3" width="18" height="18" rx="4" />
      <line x1="12" y1="8" x2="12" y2="16" />
      <line x1="8" y1="12" x2="16" y2="12" />
    </Base>
  );
}

export function HeadsetIcon({ className }: IconProps) {
  return (
    <Base className={className} label="Support">
      <path d="M4 14v-2a8 8 0 0 1 16 0v2" />
      <rect x="2.5" y="13" width="4.5" height="6.5" rx="2" />
      <rect x="17" y="13" width="4.5" height="6.5" rx="2" />
      <path d="M19.5 19.5c0 1.5-2 2.5-5 2.5" />
    </Base>
  );
}

/** Brand glyphs for the floating contact buttons (filled, currentColor). */
export function WhatsAppIcon({ className }: IconProps) {
  return (
    <svg
      className={className}
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="currentColor"
      role="img"
      aria-label="WhatsApp"
    >
      <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm5.4 14.1c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .2-3.4-.7-2.9-1.2-4.7-4.1-4.9-4.3-.1-.2-1.1-1.5-1.1-2.9s.7-2 1-2.3c.2-.3.5-.3.7-.3h.5c.2 0 .4 0 .6.5l.9 2.1c.1.2.1.4 0 .6l-.4.6-.4.5c-.1.1-.3.3-.1.6.2.3.8 1.4 1.8 2.2 1.2 1.1 2.3 1.5 2.6 1.6.3.1.5.1.7-.1l1-1.2c.2-.3.4-.2.7-.1l2.1 1c.3.2.5.3.6.4 0 .1 0 .7-.2 1.2z" />
    </svg>
  );
}

export function FacebookIcon({ className }: IconProps) {
  return (
    <svg
      className={className}
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="currentColor"
      role="img"
      aria-label="Facebook"
    >
      <path d="M14.5 21v-7h2.4l.4-3h-2.8V9.1c0-.9.3-1.5 1.6-1.5h1.3V4.9c-.3 0-1.1-.1-2-.1-2 0-3.4 1.2-3.4 3.5V11H9.5v3H12v7h2.5z" />
    </svg>
  );
}

export function TelegramIcon({ className }: IconProps) {
  return (
    <svg
      className={className}
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="currentColor"
      role="img"
      aria-label="Telegram"
    >
      <path d="M21.9 4.4 19 19.1c-.2 1-.8 1.2-1.6.8l-4.5-3.3-2.2 2.1c-.2.2-.4.4-.9.4l.3-4.6 8.4-7.6c.4-.3-.1-.5-.6-.2L7.6 13.2 3.1 11.8c-1-.3-1-1 .2-1.4l17.5-6.7c.8-.3 1.5.2 1.1.7z" />
    </svg>
  );
}

export function VolumeIcon({ className }: IconProps) {
  return (
    <Base className={className} label="Sound on">
      <path d="M11 5 6 9H3v6h3l5 4z" />
      <path d="M15.5 8.5a5 5 0 0 1 0 7" />
      <path d="M18.4 5.6a9 9 0 0 1 0 12.8" />
    </Base>
  );
}

export function VolumeOffIcon({ className }: IconProps) {
  return (
    <Base className={className} label="Sound off">
      <path d="M11 5 6 9H3v6h3l5 4z" />
      <path d="m16 9 6 6" />
      <path d="m22 9-6 6" />
    </Base>
  );
}
