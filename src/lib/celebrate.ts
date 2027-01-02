const SOUND_PREFERENCE_KEY = 'tasks-ui:habit-sound';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  rotation: number;
  spin: number;
  shape: 'rect' | 'circle';
  life: number;
}

const CONFETTI_COLORS = [
  '#E6537A',
  '#8B5CF6',
  '#F2A51A',
  '#F27A2B',
  '#0EA5C6',
  '#A66BF2',
  '#EE6A5B',
  '#1FA37A',
  '#F6D365',
];

let audioContext: AudioContext | null = null;

function canUseStorage(): boolean {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
}

export function isCelebrationSoundMuted(): boolean {
  if (!canUseStorage()) return false;
  try {
    return window.localStorage.getItem(SOUND_PREFERENCE_KEY) === 'muted';
  } catch {
    return false;
  }
}

export function setCelebrationSoundMuted(muted: boolean): void {
  if (!canUseStorage()) return;
  try {
    if (muted) window.localStorage.setItem(SOUND_PREFERENCE_KEY, 'muted');
    else window.localStorage.removeItem(SOUND_PREFERENCE_KEY);
  } catch {
    // Storage can be unavailable in private contexts; the toggle still works for this session.
  }
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtor =
    window.AudioContext ??
    (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtor) return null;
  try {
    if (!audioContext || audioContext.state === 'closed') audioContext = new AudioCtor();
    return audioContext;
  } catch {
    return null;
  }
}

/** A tiny, soft marimba-like chime. Kept quiet so repeat check-ins stay pleasant. */
function playChime(big: boolean): void {
  if (isCelebrationSoundMuted()) return;
  const context = getAudioContext();
  if (!context) return;

  try {
    if (context.state === 'suspended') void context.resume();
    const now = context.currentTime + 0.01;
    const notes = big ? [523.25, 659.25, 783.99, 1046.5] : [659.25, 880];
    notes.forEach((frequency, index) => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      const start = now + index * 0.075;
      const end = start + (big ? 0.42 : 0.3);
      oscillator.type = 'triangle';
      oscillator.frequency.setValueAtTime(frequency, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(big ? 0.075 : 0.055, start + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.0001, end);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start(start);
      oscillator.stop(end + 0.02);
    });
  } catch {
    // Audio is an enhancement; never let it interfere with checking off a habit.
  }
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function spawnParticles(
  count: number,
  originX: number,
  originY: number,
  spread: number,
  upward: number,
): Particle[] {
  return Array.from({ length: count }, () => {
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * spread;
    const speed = 7 + Math.random() * upward;
    return {
      x: originX + (Math.random() - 0.5) * 8,
      y: originY + (Math.random() - 0.5) * 8,
      vx: Math.cos(angle) * speed + (Math.random() - 0.5) * 4,
      vy: Math.sin(angle) * speed,
      size: 5 + Math.random() * 5,
      color: CONFETTI_COLORS[Math.floor(Math.random() * CONFETTI_COLORS.length)] as string,
      rotation: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 0.34,
      shape: Math.random() > 0.72 ? 'circle' : 'rect',
      life: 1,
    };
  });
}

function runConfetti(big: boolean, originX: number, originY: number): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;

  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.dataset.testid = 'habit-confetti';
  canvas.style.cssText =
    'position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:200;';
  document.body.appendChild(canvas);

  const width = window.innerWidth;
  const height = window.innerHeight;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  const initialContext = canvas.getContext('2d');
  if (!initialContext) {
    canvas.remove();
    return;
  }
  const context: CanvasRenderingContext2D = initialContext;
  context.scale(dpr, dpr);

  const particles = big
    ? [
        ...spawnParticles(70, originX, originY, Math.PI * 0.95, 11),
        ...spawnParticles(45, Math.max(24, originX - 190), originY + 20, Math.PI * 0.75, 10),
        ...spawnParticles(45, Math.min(width - 24, originX + 190), originY + 20, Math.PI * 0.75, 10),
      ]
    : spawnParticles(48, originX, originY, Math.PI * 0.9, 10);

  const duration = big ? 1650 : 1150;
  const startedAt = performance.now();
  let previous = startedAt;

  function frame(now: number) {
    const elapsed = now - startedAt;
    const delta = Math.min(32, now - previous) / 16.67;
    previous = now;
    context.clearRect(0, 0, width, height);

    const fadeStart = duration * 0.62;
    for (const particle of particles) {
      particle.vy += 0.24 * delta;
      particle.vx *= 0.992;
      particle.vy *= 0.994;
      particle.x += particle.vx * delta;
      particle.y += particle.vy * delta;
      particle.rotation += particle.spin * delta;
      particle.life = elapsed > fadeStart ? Math.max(0, 1 - (elapsed - fadeStart) / (duration - fadeStart)) : 1;

      context.save();
      context.globalAlpha = particle.life;
      context.translate(particle.x, particle.y);
      context.rotate(particle.rotation);
      context.fillStyle = particle.color;
      if (particle.shape === 'circle') {
        context.beginPath();
        context.arc(0, 0, particle.size * 0.42, 0, Math.PI * 2);
        context.fill();
      } else {
        context.fillRect(-particle.size / 2, -particle.size * 0.3, particle.size, particle.size * 0.62);
      }
      context.restore();
    }

    if (elapsed < duration) {
      requestAnimationFrame(frame);
    } else {
      canvas.remove();
    }
  }

  requestAnimationFrame(frame);
}

export interface CelebrateOptions {
  /** Viewport coordinates of the control that was activated. */
  x?: number;
  y?: number;
  /** A larger burst for milestones (all habits done, a 7-day streak, etc.). */
  big?: boolean;
}

/** Small confetti burst plus a quiet chime to reinforce a habit check-in. */
export function celebrateHabit({ x, y, big = false }: CelebrateOptions = {}): void {
  if (typeof window === 'undefined') return;
  const originX = x ?? window.innerWidth / 2;
  const originY = y ?? Math.min(window.innerHeight * 0.36, 320);
  playChime(big);
  if (prefersReducedMotion()) return;
  runConfetti(big, originX, originY);
}
