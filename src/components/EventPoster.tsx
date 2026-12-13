import { useState, type CSSProperties, type ReactNode } from 'react';
import { Code2, Film, Flower2, Footprints, GraduationCap, HandHeart, Landmark, MapPin, Music2, ShoppingBag, Sparkles, Utensils } from 'lucide-react';
import type { Category, Event } from '../types/database';
import type { Lang } from '../i18n/translations';
import { TRANSLATIONS } from '../i18n/translations';

const art = {
  education: ['#214a87', '#557cce', GraduationCap],
  tech: ['#282076', '#6956ca', Code2],
  culture: ['#632953', '#be6b92', Landmark],
  music: ['#542667', '#ad6cdd', Music2],
  cinema: ['#263661', '#426d9e', Film],
  sport: ['#0f554f', '#388f70', Footprints],
  clubs: ['#79502a', '#b88a48', Flower2],
  markets: ['#7c3c2f', '#c1795b', ShoppingBag],
  volunteering: ['#235348', '#4d9c83', HandHeart],
  food: ['#834221', '#ca8149', Utensils],
  family: ['#7c395e', '#c16b83', Sparkles],
  business: ['#334465', '#6d82ac', Landmark],
  meetups: ['#285275', '#649bb3', Sparkles],
} as const;

function PosterImage({ src, priority }: { src: string; priority: boolean }) {
  const [status, setStatus] = useState<'loading' | 'loaded' | 'failed'>('loading');
  if (status === 'failed') return null;
  return (
    <>
      {status === 'loading' && <span className="poster-skeleton" aria-hidden="true" />}
      <img src={src} alt="" referrerPolicy="no-referrer" decoding="async"
        loading={priority ? 'eager' : 'lazy'} fetchPriority={priority ? 'high' : 'auto'}
        onLoad={() => setStatus('loaded')} onError={() => setStatus('failed')}
        className={'poster-image' + (status === 'loaded' ? ' is-loaded' : '')} />
    </>
  );
}

export function EventPoster({ event, category, className = '', priority = false, children }: {
  event: Pick<Event, 'poster_gradient' | 'poster_url'>;
  category?: Category | null;
  className?: string;
  priority?: boolean;
  children?: ReactNode;
}) {
  const [start, end, Icon] = art[category?.slug as keyof typeof art] ?? ['#303071', '#6765c8', MapPin];
  return (
    <span className={'event-poster ' + className} style={{
      '--poster-start': start,
      '--poster-end': end,
      ...(event.poster_gradient ? { background: event.poster_gradient } : {}),
    } as CSSProperties}>
      <span className="poster-art" aria-hidden="true"><Icon strokeWidth={1.45} /></span>
      {event.poster_url && <PosterImage key={event.poster_url} src={event.poster_url} priority={priority} />}
      {children}
    </span>
  );
}

export function EventPrice({ price, lang }: { price: number; lang: Lang }) {
  return <span className={'event-badge ' + (price === 0 ? 'event-badge-free' : 'event-badge-price')}>
    {price === 0 ? TRANSLATIONS[lang].map.free : price.toLocaleString(lang === 'kz' ? 'kk-KZ' : 'ru-RU') + ' ₸'}
  </span>;
}

export function eventDistance(distance: number, lang: Lang) {
  return distance < 1
    ? Math.round(distance * 1000) + ' м'
    : distance.toLocaleString(lang === 'kz' ? 'kk-KZ' : 'ru-RU', { maximumFractionDigits: 1 }) + ' км';
}
