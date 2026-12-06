import React, { useEffect, useRef, useState } from 'react';
import { NavLink, Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowUpRight, Menu, X, User, LogOut, LayoutDashboard } from 'lucide-react';
import { LOGO } from '../mock';
import { useAuth } from '../context/AuthContext';
import { subscribeMyEmails, subscribeCmsCollection, subscribeMyRegistrations } from '../lib/awcFirestore';
import { getActiveRegisteredEvents } from '../lib/eventSchedule';
import { useToast } from '../hooks/use-toast';

const links = [
  { to: '/', label: 'Home' },
  { to: '/about', label: 'About' },
  { to: '/activities', label: 'Activities' },
  { to: '/adoption', label: 'Adoption' },
  { to: '/awareness', label: 'Awareness' },
  { to: '/events', label: 'Events' },
  { to: '/queries', label: 'Queries' },
  { to: '/gallery', label: 'Gallery' },
  { to: '/team', label: 'Team' },
  { to: '/join', label: 'Get Involved' },
];

const Navbar = () => {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const location = useLocation();
  const pathnameRef = useRef(location.pathname);
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const { toast } = useToast();
  const [unreadCount, setUnreadCount] = useState(0);
  const [hasNewAwareness, setHasNewAwareness] = useState(false);
  const [hasNewAdoption, setHasNewAdoption] = useState(false);
  const [eventAlertCount, setEventAlertCount] = useState(0);

  useEffect(() => {
    pathnameRef.current = location.pathname;
  }, [location.pathname]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 30);
    window.addEventListener('scroll', onScroll);
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => { setOpen(false); }, [location.pathname]);

  useEffect(() => {
    if (open) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => { document.body.style.overflow = ''; };
  }, [open]);

  useEffect(() => {
    if (!user?.uid || user.role === 'admin') {
      setUnreadCount(0);
      return;
    }

    const seenKey = `awc_seen_email_ids_${user.uid}`;
    let prevKnownIds = null;
    let latestRows = [];

    const computeUnread = (rows) => {
      try {
        const seen = new Set(JSON.parse(localStorage.getItem(seenKey) || '[]'));
        setUnreadCount(rows.filter((r) => !seen.has(r.id)).length);
      } catch {
        setUnreadCount(0);
      }
    };

    const unsub = subscribeMyEmails(user.uid, (rows) => {
      latestRows = rows;
      if (prevKnownIds !== null && pathnameRef.current !== '/dashboard') {
        const newest = rows.find((r) => !prevKnownIds.has(r.id));
        if (newest) {
          toast({
            title: '📩 Message from AWC Admin',
            description: newest.subject || 'Open your Dashboard inbox to view the update.',
          });
        }
      }
      prevKnownIds = new Set(rows.map((r) => r.id));
      computeUnread(rows);
    });

    const onSeen = () => computeUnread(latestRows);
    window.addEventListener('awc-inbox-seen', onSeen);

    return () => {
      unsub();
      window.removeEventListener('awc-inbox-seen', onSeen);
    };
  }, [user?.uid, user?.role, toast]);

  useEffect(() => {
    const seenAwarenessKey = 'awc_seen_awareness_ids';
    let prevKnownIds = null;
    let latestVideos = [];

    const computeAwarenessUnread = (rows) => {
      if (pathnameRef.current === '/awareness') {
        setHasNewAwareness(false);
        return;
      }
      try {
        const stored = localStorage.getItem(seenAwarenessKey);
        if (!stored) {
          localStorage.setItem(seenAwarenessKey, JSON.stringify(rows.map((r) => r.id)));
          setHasNewAwareness(false);
          return;
        }
        const seen = new Set(JSON.parse(stored));
        setHasNewAwareness(rows.some((r) => r?.id && !seen.has(r.id)));
      } catch {
        setHasNewAwareness(false);
      }
    };

    const unsub = subscribeCmsCollection('awareness', (rows) => {
      if (!Array.isArray(rows)) return;
      latestVideos = rows;
      if (prevKnownIds !== null && pathnameRef.current !== '/awareness') {
        const newest = rows.find((r) => r?.id && !prevKnownIds.has(r.id));
        if (newest) {
          toast({
            title: '🎬 New Awareness Video Posted',
            description: `${newest.title || 'New AWC Session'} — Watch it on the Awareness page.`,
          });
        }
      }
      prevKnownIds = new Set(rows.map((r) => r.id));
      computeAwarenessUnread(rows);
    });

    const onAwarenessSeen = () => computeAwarenessUnread(latestVideos);
    window.addEventListener('awc-awareness-seen', onAwarenessSeen);

    return () => {
      unsub();
      window.removeEventListener('awc-awareness-seen', onAwarenessSeen);
    };
  }, [toast]);

  useEffect(() => {
    const seenAdoptionKey = 'awc_seen_adoption_ids';
    let prevKnownIds = null;
    let latestPets = [];

    const computeAdoptionUnread = (rows) => {
      if (pathnameRef.current === '/adoption') {
        setHasNewAdoption(false);
        return;
      }
      try {
        const stored = localStorage.getItem(seenAdoptionKey);
        if (!stored) {
          localStorage.setItem(seenAdoptionKey, JSON.stringify(rows.map((r) => r.id)));
          setHasNewAdoption(false);
          return;
        }
        const seen = new Set(JSON.parse(stored));
        setHasNewAdoption(rows.some((r) => r?.id && !seen.has(r.id)));
      } catch {
        setHasNewAdoption(false);
      }
    };

    const unsub = subscribeCmsCollection('adoptions', (rows) => {
      if (!Array.isArray(rows)) return;
      latestPets = rows;
      if (prevKnownIds !== null && pathnameRef.current !== '/adoption') {
        const newest = rows.find((r) => r?.id && !prevKnownIds.has(r.id));
        if (newest) {
          toast({
            title: '🐾 New Pet Listed for Adoption!',
            description: `${newest.name || 'Rescued Friend'} (${newest.species || 'Pet'}) — Visit the Adoption page to meet & apply.`,
          });
        }
      }
      prevKnownIds = new Set(rows.map((r) => r.id));
      computeAdoptionUnread(rows);
    });

    const onAdoptionSeen = () => computeAdoptionUnread(latestPets);
    window.addEventListener('awc-adoption-seen', onAdoptionSeen);

    return () => {
      unsub();
      window.removeEventListener('awc-adoption-seen', onAdoptionSeen);
    };
  }, [toast]);

  useEffect(() => {
    if (!user?.uid || user.role === 'admin') {
      setEventAlertCount(0);
      return;
    }

    const seenKey = `awc_seen_event_alerts_${user.uid}`;
    const visitedKey = `awc_visited_event_alerts_${user.uid}`;
    let latestRegs = [];
    let latestEvents = [];
    let regsLoaded = false;
    let eventsLoaded = false;

    const getIdSet = (key) => {
      try {
        return new Set(JSON.parse(localStorage.getItem(key) || '[]'));
      } catch {
        return new Set();
      }
    };

    const saveIdSet = (key, idSet) => {
      try {
        localStorage.setItem(key, JSON.stringify(Array.from(idSet).slice(-100)));
      } catch {
        // Ignore storage quota issues
      }
    };

    const evaluateAlerts = () => {
      if (!regsLoaded || !eventsLoaded) return;
      const matched = getActiveRegisteredEvents(latestRegs, latestEvents);
      const happeningOrSoon = matched.filter((item) => item.schedule.isHappeningOrSoon);

      const visitedSet = getIdSet(visitedKey);
      const unseenDotItems = happeningOrSoon.filter((item) => !visitedSet.has(String(item.registration.id)));
      setEventAlertCount(pathnameRef.current === '/events' ? 0 : unseenDotItems.length);

      const seenToastSet = getIdSet(seenKey);
      const firstUnseen = happeningOrSoon.find(
        (item) => !seenToastSet.has(String(item.registration.id))
      );

      if (firstUnseen) {
        const evTitle = firstUnseen.event?.title || firstUnseen.registration.event_title || 'AWC Event';
        const timeLoc = [firstUnseen.event?.date, firstUnseen.event?.time, firstUnseen.event?.location]
          .filter(Boolean)
          .join(' · ');
        const headline =
          firstUnseen.schedule.state === 'today'
            ? `📅 Happening Today: ${evTitle}`
            : firstUnseen.schedule.state === 'tonight_before'
              ? `🌙 Reminder · Tomorrow's Event: ${evTitle}`
              : `📅 Upcoming Event Reminder: ${evTitle}`;
        toast({
          title: headline,
          description: timeLoc || 'You are registered for this drive. Check Events or Dashboard for details.',
        });
        for (const m of happeningOrSoon) {
          seenToastSet.add(String(m.registration.id));
        }
        saveIdSet(seenKey, seenToastSet);
      }
    };

    const onEventsSeen = () => {
      const matched = getActiveRegisteredEvents(latestRegs, latestEvents);
      const visitedSet = getIdSet(visitedKey);
      for (const m of matched) {
        if (m.schedule.isHappeningOrSoon) {
          visitedSet.add(String(m.registration.id));
        }
      }
      saveIdSet(visitedKey, visitedSet);
      setEventAlertCount(0);
    };

    window.addEventListener('awc-events-seen', onEventsSeen);
    const clockTimer = setInterval(() => evaluateAlerts(), 60 * 1000);

    const unsubRegs = subscribeMyRegistrations(user.uid, (rows) => {
      latestRegs = Array.isArray(rows) ? rows : [];
      regsLoaded = true;
      evaluateAlerts();
    });

    const unsubEvents = subscribeCmsCollection('events', (rows) => {
      latestEvents = Array.isArray(rows) ? rows : [];
      eventsLoaded = true;
      evaluateAlerts();
    });

    return () => {
      unsubRegs();
      unsubEvents();
      clearInterval(clockTimer);
      window.removeEventListener('awc-events-seen', onEventsSeen);
    };
  }, [user?.uid, user?.role, toast]);

  const onHome = location.pathname === '/';

  const dashPath = user?.role === 'admin' ? '/admin' : '/dashboard';

  return (
    <>
      <header className="fixed top-3 sm:top-4 left-0 right-0 z-50 flex justify-center px-3 sm:px-4">
        <nav
          className={`flex items-center justify-between lg:justify-start gap-2 md:gap-4 w-full lg:w-auto max-w-full pl-2 pr-2 py-1.5 rounded-full border transition-all duration-500 ${
            scrolled || !onHome
              ? 'bg-[#efe6cf]/95 border-[#1e3a2a]/15 backdrop-blur-md shadow-[0_10px_40px_-20px_rgba(30,58,42,0.35)]'
              : 'bg-[#efe6cf]/90 border-[#1e3a2a]/10 backdrop-blur-md'
          }`}
        >
          <Link to="/" className="flex items-center gap-2 pl-0.5 pr-2 py-0.5 min-w-0">
            <img src={LOGO} alt="AWC" className="w-9 h-9 sm:w-11 sm:h-11 rounded-full object-cover ring-1 ring-[#1e3a2a]/10 shrink-0" />
            <div className="leading-tight min-w-0">
              <div className="font-serif-display text-[14.5px] sm:text-[15px] text-[#1e3a2a] truncate font-semibold sm:font-medium">Animal Welfare Club</div>
              <div className="eyebrow text-[8.5px] sm:text-[9px] text-[#1e3a2a]/60 truncate">PSG COLLEGE OF TECHNOLOGY</div>
            </div>
          </Link>

          <div className="hidden lg:flex items-center gap-0.5">
            {links.map((l) => (
              <NavLink
                key={l.to}
                to={l.to}
                end={l.to === '/'}
                className={({ isActive }) =>
                  `inline-flex items-center gap-1.5 px-2 xl:px-2.5 py-2 rounded-full text-[12.5px] xl:text-[13px] transition-colors whitespace-nowrap shrink-0 ${
                    isActive ? 'text-[#1e3a2a] bg-[#1e3a2a]/8' : 'text-[#1e3a2a]/75 hover:text-[#1e3a2a]'
                  }`
                }
              >
                <span>{l.label}</span>
                {l.to === '/awareness' && hasNewAwareness && (
                  <span
                    aria-label="New awareness video"
                    className="w-2 h-2 rounded-full bg-[#e89670] shrink-0"
                  />
                )}
                {l.to === '/adoption' && hasNewAdoption && (
                  <span
                    aria-label="New pet available for adoption"
                    className="w-2 h-2 rounded-full bg-[#e89670] shrink-0"
                  />
                )}
                {l.to === '/events' && eventAlertCount > 0 && (
                  <span
                    aria-label={`${eventAlertCount} registered event notification`}
                    title={`${eventAlertCount} registered event(s) happening today or soon`}
                    className="w-2 h-2 rounded-full bg-[#e89670] shrink-0"
                  />
                )}
              </NavLink>
            ))}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {user ? (
              <div className="hidden md:flex items-center gap-1">
                <Link to={dashPath} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full text-[13px] text-[#1e3a2a] hover:bg-[#1e3a2a]/8">
                  <LayoutDashboard size={14} /> {user.role === 'admin' ? 'Admin' : 'Dashboard'}
                  {user.role !== 'admin' && unreadCount > 0 && (
                    <span className="ml-0.5 px-1.5 py-0.5 text-[10px] font-bold bg-[#e89670] text-[#1e3a2a] rounded-full">
                      {unreadCount}
                    </span>
                  )}
                </Link>
                <button onClick={() => { logout(); navigate('/'); }} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full text-[13px] text-[#1e3a2a]/75 hover:text-[#1e3a2a]">
                  <LogOut size={14} /> Logout
                </button>
              </div>
            ) : (
              <Link to="/login" className="hidden md:inline-flex items-center gap-1.5 bg-[#1e3a2a] hover:bg-[#284d3a] text-[#efe6cf] px-4 py-2.5 rounded-full text-[13.5px] transition-colors">
                <User size={14} /> Login
              </Link>
            )}

            <button
              aria-label="Menu"
              aria-expanded={open}
              onClick={() => setOpen((v) => !v)}
              className="lg:hidden w-9 h-9 sm:w-10 sm:h-10 rounded-full border border-[#1e3a2a]/20 flex items-center justify-center text-[#1e3a2a] hover:bg-[#1e3a2a]/5 transition-colors cursor-pointer"
            >
              {open ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
        </nav>
      </header>

      {open && (
        <div className="fixed inset-0 z-40 bg-[#efe6cf] pt-20 pb-10 px-6 overflow-y-auto lg:hidden">
          <div className="flex flex-col gap-0.5 max-w-md mx-auto">
            {links.map((l) => (
              <NavLink key={l.to} to={l.to} end={l.to === '/'}
                className={({ isActive }) => `py-3.5 border-b border-[#1e3a2a]/12 font-serif-display text-2xl flex items-center justify-between ${isActive ? 'text-[#1e3a2a] font-semibold' : 'text-[#1e3a2a]/75'}`}>
                <span className="inline-flex items-center gap-2">
                  {l.label}
                  {l.to === '/awareness' && hasNewAwareness && (
                    <span className="w-2.5 h-2.5 rounded-full bg-[#e89670]" />
                  )}
                  {l.to === '/adoption' && hasNewAdoption && (
                    <span className="w-2.5 h-2.5 rounded-full bg-[#e89670]" />
                  )}
                  {l.to === '/events' && eventAlertCount > 0 && (
                    <span className="w-2.5 h-2.5 rounded-full bg-[#e89670]" />
                  )}
                </span>
                <ArrowUpRight size={16} className="opacity-40" />
              </NavLink>
            ))}
            {user ? (
              <div className="pt-4 flex flex-col gap-3">
                <Link to={dashPath} className="w-full inline-flex items-center justify-center gap-2 bg-[#1e3a2a] text-[#efe6cf] px-5 py-3.5 rounded-full text-sm font-semibold">
                  <LayoutDashboard size={16} /> {user.role === 'admin' ? 'Admin Panel' : 'My Dashboard'}
                  {user.role !== 'admin' && unreadCount > 0 && (
                    <span className="px-2 py-0.5 text-[11px] font-bold bg-[#e89670] text-[#1e3a2a] rounded-full">
                      {unreadCount} new
                    </span>
                  )}
                </Link>
                <button onClick={() => { logout(); navigate('/'); }} className="w-full inline-flex items-center justify-center gap-2 border border-[#1e3a2a]/35 text-[#1e3a2a] px-5 py-3 rounded-full text-sm font-medium">
                  <LogOut size={16} /> Logout
                </button>
              </div>
            ) : (
              <Link to="/login" className="mt-6 w-full inline-flex items-center justify-center gap-2 bg-[#1e3a2a] text-[#efe6cf] px-5 py-3.5 rounded-full text-sm font-semibold">
                <User size={16} /> Login / Student Sign Up
              </Link>
            )}
          </div>
        </div>
      )}
    </>
  );
};

export default Navbar;
