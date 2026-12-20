import iubatLogo from '../Iubat-logo.png';

interface LogoBadgeProps {
  size?: 'sm' | 'md';
}

export function LogoBadge({ size = 'md' }: LogoBadgeProps) {
  const box = size === 'sm' ? 'h-9 w-9 rounded-xl p-1' : 'h-12 w-12 rounded-2xl p-1.5';
  return (
    <div className={`flex shrink-0 items-center justify-center bg-white shadow-sm ${box}`}>
      <img src={iubatLogo} alt="IUBAT logo" className="h-full w-full object-contain" />
    </div>
  );
}
