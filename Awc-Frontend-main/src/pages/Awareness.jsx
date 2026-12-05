import React, { useEffect, useMemo, useState } from 'react';
import { Play, ExternalLink, Clock, Film, ShieldAlert } from 'lucide-react';
import { awareness as fallbackAwareness } from '../mock';
import { subscribeCmsCollection } from '../lib/awcFirestore';
import { useRescue } from '../context/RescueContext';

function parseVideoSource(rawUrl) {
  const s = String(rawUrl || '').trim();
  if (!s) return { kind: 'none', safeUrl: '' };

  if (s.startsWith('/') && !s.startsWith('//')) {
    return { kind: 'html5', safeUrl: s, externalUrl: s };
  }

  let parsed;
  try {
    parsed = new URL(s);
  } catch {
    return { kind: 'none', safeUrl: '' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { kind: 'none', safeUrl: '' };
  }

  const host = parsed.hostname.toLowerCase();
  const isYtHost =
    host === 'youtu.be' ||
    host === 'youtube.com' ||
    host === 'www.youtube.com' ||
    host === 'm.youtube.com' ||
    host === 'youtube-nocookie.com' ||
    host === 'www.youtube-nocookie.com';

  if (isYtHost) {
    let vidId = '';
    if (host === 'youtu.be') {
      vidId = parsed.pathname.split('/').filter(Boolean)[0] || '';
    } else if (parsed.pathname.startsWith('/shorts/')) {
      vidId = parsed.pathname.split('/')[2] || '';
    } else if (parsed.pathname.startsWith('/embed/')) {
      vidId = parsed.pathname.split('/')[2] || '';
    } else {
      vidId = parsed.searchParams.get('v') || '';
    }

    if (/^[a-zA-Z0-9_-]{6,20}$/.test(vidId)) {
      return {
        kind: 'youtube',
        videoId: vidId,
        embedUrl: `https://www.youtube.com/embed/${vidId}?autoplay=1&rel=0`,
        safeUrl: `https://www.youtube.com/watch?v=${vidId}`,
        defaultThumb: `https://i.ytimg.com/vi/${vidId}/hqdefault.jpg`,
      };
    }
  }

  const lowerPath = parsed.pathname.toLowerCase();
  if (/\.(mp4|webm|ogg|mov|m4v)$/.test(lowerPath)) {
    return {
      kind: 'html5',
      safeUrl: parsed.toString(),
      externalUrl: parsed.toString(),
    };
  }

  return {
    kind: 'external',
    safeUrl: parsed.toString(),
    externalUrl: parsed.toString(),
  };
}

function getSafeImageSrc(rawThumb, fallbackThumb) {
  const s = String(rawThumb || '').trim();
  if (
    s &&
    ((s.startsWith('/') && !s.startsWith('//')) ||
      s.startsWith('https://') ||
      s.startsWith('http://') ||
      /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(s))
  ) {
    return s;
  }
  return fallbackThumb || '/assets/images/rescue_vet.png';
}

function formatDateLabel(iso) {
  if (!iso) return 'AWC Briefing';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'AWC Briefing';
  return d.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
}

const Awareness = () => {
  const [cat, setCat] = useState('All');
  const [items, setItems] = useState(fallbackAwareness);
  const [playingId, setPlayingId] = useState(null);
  const { openRescueModal } = useRescue();

  useEffect(() => {
    const unsub = subscribeCmsCollection('awareness', (rows) => {
      if (Array.isArray(rows) && rows.length > 0) {
        setItems(rows);
        try {
          localStorage.setItem(
            'awc_seen_awareness_ids',
            JSON.stringify(rows.map((r) => r.id))
          );
          window.dispatchEvent(new Event('awc-awareness-seen'));
        } catch {
          // Ignore storage error
        }
      }
    });
    return () => unsub();
  }, []);

  const categories = useMemo(() => {
    const cats = ['All'];
    items.forEach((it) => {
      if (it.category && !cats.includes(it.category)) {
        cats.push(it.category);
      }
    });
    return cats;
  }, [items]);

  const filtered = useMemo(
    () => (cat === 'All' ? items : items.filter((v) => v.category === cat)),
    [cat, items]
  );

  const featured = filtered[0] || null;
  const remaining = filtered.slice(1);

  return (
    <div className="pt-24 sm:pt-32">
      {/* Header */}
      <section className="max-w-6xl mx-auto px-5 sm:px-6 lg:px-10 pt-8 sm:pt-16 pb-8 sm:pb-10">
        <div className="eyebrow hairline text-[#1e3a2a]/60">AWC Awareness Library</div>
        <h1 className="font-serif-display text-[38px] sm:text-[48px] md:text-[84px] leading-[1.02] mt-4 sm:mt-6 text-[#1e3a2a]">
          Animal care &amp;{' '}
          <span className="italic-serif text-[#e89670]">awareness.</span>
        </h1>
        <div className="mt-4 sm:mt-6 flex flex-col md:flex-row md:items-end justify-between gap-4">
          <p className="text-[15px] sm:text-[16px] md:text-[17.5px] leading-relaxed text-[#1e3a2a]/75 max-w-2xl">
            Curated educational videos on stray first aid, canine behaviour, rabies prevention, and compassionate campus coexistence prepared by Animal Welfare Club coordinators and partner vets.
          </p>
          <button
            type="button"
            onClick={openRescueModal}
            className="inline-flex items-center gap-2 self-start md:self-auto px-4 py-2.5 rounded-full bg-[#e89670] hover:bg-[#d8825c] text-[#1e3a2a] text-xs font-semibold transition-colors shrink-0 cursor-pointer"
          >
            <ShieldAlert size={14} /> Report Urgent Rescue
          </button>
        </div>
      </section>

      {/* Category Filter */}
      <section className="max-w-6xl mx-auto px-5 sm:px-6 lg:px-10">
        <div className="flex flex-wrap gap-2 mb-8 sm:mb-10 pb-6 border-b border-[#1e3a2a]/12">
          {categories.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCat(c)}
              className={`px-3.5 sm:px-4 py-1.5 sm:py-2 rounded-full text-[12.5px] sm:text-[13px] border transition-colors cursor-pointer ${
                cat === c
                  ? 'bg-[#1e3a2a] text-[#efe6cf] border-[#1e3a2a]'
                  : 'bg-transparent text-[#1e3a2a] border-[#1e3a2a]/25 hover:bg-[#1e3a2a]/5'
              }`}
            >
              {c}
            </button>
          ))}
        </div>
      </section>

      {/* Lead Featured Awareness Briefing */}
      {featured && (
        <section className="max-w-6xl mx-auto px-5 sm:px-6 lg:px-10 pb-10 sm:pb-14">
          <VideoFeatureCard
            item={featured}
            isPlaying={playingId === featured.id}
            onPlay={() => setPlayingId(featured.id)}
            featured
          />
        </section>
      )}

      {/* Remaining Videos Grid */}
      <section className="max-w-6xl mx-auto px-5 sm:px-6 lg:px-10 pb-20 sm:pb-28">
        {filtered.length === 0 ? (
          <div className="py-16 text-center rounded-3xl bg-[#efe6cf]/60 border border-[#1e3a2a]/15 text-[#1e3a2a]/65 text-sm">
            No awareness videos available in this category yet.
          </div>
        ) : (
          remaining.length > 0 && (
            <>
              <div className="eyebrow text-[#1e3a2a]/55 mb-5">
                More training &amp; campus briefings
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {remaining.map((video) => (
                  <VideoFeatureCard
                    key={video.id}
                    item={video}
                    isPlaying={playingId === video.id}
                    onPlay={() => setPlayingId(video.id)}
                  />
                ))}
              </div>
            </>
          )
        )}
      </section>
    </div>
  );
};

function VideoFeatureCard({ item, isPlaying, onPlay, featured = false }) {
  const source = parseVideoSource(item.video_url);
  const poster = getSafeImageSrc(item.thumbnail, source.defaultThumb);

  const playerBlock = (
    <div
      className={`relative overflow-hidden bg-[#1e3a2a]/10 border border-[#1e3a2a]/12 ${
        featured ? 'rounded-2xl aspect-video' : 'rounded-2xl aspect-video mb-4'
      }`}
    >
      {isPlaying && source.kind === 'youtube' ? (
        <iframe
          src={source.embedUrl}
          title={item.title || 'AWC Awareness Video'}
          className="w-full h-full border-0"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
        />
      ) : isPlaying && source.kind === 'html5' ? (
        <video
          src={source.safeUrl}
          poster={poster}
          controls
          autoPlay
          playsInline
          className="w-full h-full object-cover bg-black"
        />
      ) : (
        <div className="relative w-full h-full group">
          <img
            src={poster}
            alt={item.title || 'AWC Awareness Video'}
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-700"
            loading="lazy"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#0f2419]/80 via-[#0f2419]/20 to-transparent" />

          {source.kind === 'youtube' || source.kind === 'html5' ? (
            <button
              type="button"
              onClick={onPlay}
              aria-label={`Play ${item.title || 'awareness video'}`}
              className="absolute inset-0 flex items-center justify-center cursor-pointer"
            >
              <span className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-[#efe6cf] text-[#1e3a2a] flex items-center justify-center shadow-xl group-hover:scale-110 transition-transform">
                <Play size={22} className="ml-0.5 fill-[#1e3a2a]" />
              </span>
            </button>
          ) : source.safeUrl ? (
            <a
              href={source.safeUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Open ${item.title || 'awareness video'}`}
              className="absolute inset-0 flex items-center justify-center"
            >
              <span className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-[#efe6cf] text-[#1e3a2a] flex items-center justify-center shadow-xl group-hover:scale-110 transition-transform">
                <ExternalLink size={20} />
              </span>
            </a>
          ) : null}

          <div className="absolute bottom-3 left-3.5 right-3.5 flex items-center justify-between text-[11px] text-[#efe6cf]/90 pointer-events-none">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Film size={12} className="text-[#e89670]" />
              {item.category || 'Awareness'}
            </span>
            {item.duration && (
              <span className="inline-flex items-center gap-1 font-mono bg-[#0f2419]/75 px-2 py-0.5 rounded-md">
                <Clock size={11} /> {item.duration}
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );

  if (featured) {
    return (
      <article className="bg-[#efe6cf]/85 rounded-3xl border border-[#1e3a2a]/15 p-5 sm:p-7 md:p-8 shadow-sm">
        <div className="grid lg:grid-cols-12 gap-6 lg:gap-8 items-center">
          <div className="lg:col-span-7">{playerBlock}</div>
          <div className="lg:col-span-5 flex flex-col justify-between space-y-4">
            <div>
              <div className="text-[11px] uppercase tracking-widest text-[#1e3a2a]/60 font-semibold">
                Featured Briefing · {item.category || 'Awareness'}
                {item.duration ? ` · ${item.duration}` : ''}
              </div>
              <h2 className="font-serif-display text-2xl sm:text-3xl md:text-4xl text-[#1e3a2a] leading-tight mt-2.5">
                {item.title}
              </h2>
              <p className="mt-3 text-[15px] leading-relaxed text-[#1e3a2a]/80">
                {item.description}
              </p>
            </div>

            <div className="pt-4 border-t border-[#1e3a2a]/12 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                {(source.kind === 'youtube' || source.kind === 'html5') && !isPlaying && (
                  <button
                    type="button"
                    onClick={onPlay}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#1e3a2a] hover:bg-[#284d3a] text-[#efe6cf] text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <Play size={13} className="fill-current" /> Watch Session
                  </button>
                )}
                {source.safeUrl && (
                  <a
                    href={source.safeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-[#1e3a2a]/25 text-[#1e3a2a] hover:bg-[#1e3a2a]/5 text-xs font-medium transition-colors"
                  >
                    Open Source <ExternalLink size={12} />
                  </a>
                )}
              </div>
              <span className="text-[11px] text-[#1e3a2a]/55 font-mono">
                {formatDateLabel(item.created_at)}
              </span>
            </div>
          </div>
        </div>
      </article>
    );
  }

  return (
    <article className="bg-[#efe6cf]/80 hover:bg-[#efe6cf] transition-all rounded-2xl sm:rounded-3xl border border-[#1e3a2a]/15 p-4 sm:p-5 flex flex-col justify-between shadow-sm hover:shadow-md">
      <div>
        {playerBlock}
        <div className="text-[11px] uppercase tracking-widest text-[#1e3a2a]/60 font-semibold mb-2">
          {item.category || 'Awareness'}
          {item.duration ? ` · ${item.duration}` : ''}
        </div>
        <h3 className="font-serif-display text-xl text-[#1e3a2a] leading-snug">
          {item.title}
        </h3>
        <p className="mt-2 text-[14px] text-[#1e3a2a]/75 leading-relaxed">
          {item.description}
        </p>
      </div>

      <div className="mt-5 pt-3.5 border-t border-[#1e3a2a]/10 flex items-center justify-between text-xs">
        {source.kind === 'youtube' || source.kind === 'html5' ? (
          <button
            type="button"
            onClick={onPlay}
            className="inline-flex items-center gap-1.5 font-semibold text-[#1e3a2a] hover:text-[#e89670] transition-colors cursor-pointer"
          >
            <Play size={13} className="fill-current" />
            {isPlaying ? 'Playing now' : 'Watch Video'}
          </button>
        ) : (
          <span className="text-[#1e3a2a]/55">Briefing</span>
        )}
        {source.safeUrl && (
          <a
            href={source.safeUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[#1e3a2a]/65 hover:text-[#1e3a2a]"
          >
            Source <ExternalLink size={11} />
          </a>
        )}
      </div>
    </article>
  );
}

export default Awareness;
