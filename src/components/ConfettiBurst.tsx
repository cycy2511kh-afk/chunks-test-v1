import React, { useEffect, useState } from 'react';

interface Particle {
  id: number;
  tx: string;
  ty: string;
  rot: string;
  color: string;
  size: number;
  delay: number;
}

export type ConfettiVariant = 'purple' | 'indigo';

const PALETTES: Record<ConfettiVariant, string[]> = {
  purple: ['#a855f7', '#6366f1', '#22c55e', '#c084fc', '#e879f9'],
  indigo: ['#6366f1', '#38bdf8', '#818cf8', '#0ea5e9', '#a5b4fc'],
};

export const ConfettiBurst: React.FC<{
  triggerKey: number;
  variant?: ConfettiVariant;
}> = ({ triggerKey, variant = 'purple' }) => {
  const [particles, setParticles] = useState<Particle[]>([]);

  useEffect(() => {
    if (triggerKey <= 0) return;

    const palette = PALETTES[variant];
    const count = variant === 'indigo' ? 14 : 18;
    const baseDist = variant === 'indigo' ? 34 : 42;
    const spreadDist = variant === 'indigo' ? 42 : 58;

    const generated: Particle[] = Array.from({ length: count }, (_, i) => {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.35;
      const distance = baseDist + Math.random() * spreadDist;
      return {
        id: triggerKey * 100 + i,
        tx: `${Math.cos(angle) * distance}px`,
        ty: `${Math.sin(angle) * distance - 18}px`,
        rot: `${(Math.random() - 0.5) * 260}deg`,
        color: palette[i % palette.length],
        size: (variant === 'indigo' ? 4 : 5) + Math.floor(Math.random() * 4),
        delay: Math.floor(Math.random() * 60),
      };
    });

    setParticles(generated);
    const timer = window.setTimeout(() => setParticles([]), 800);
    return () => window.clearTimeout(timer);
  }, [triggerKey, variant]);

  if (particles.length === 0) return null;

  return (
    <div
      aria-hidden="true"
      data-confetti-variant={variant}
      className="pointer-events-none absolute inset-0 overflow-hidden flex items-center justify-center z-20"
    >
      <div className="relative w-0 h-0">
        {particles.map((p) => (
          <span
            key={p.id}
            className="confetti-particle absolute block rounded-[2px]"
            style={
              {
                width: `${p.size}px`,
                height: `${p.size}px`,
                backgroundColor: p.color,
                animationDelay: `${p.delay}ms`,
                '--tx': p.tx,
                '--ty': p.ty,
                '--rot': p.rot,
              } as React.CSSProperties
            }
          />
        ))}
      </div>
    </div>
  );
};
