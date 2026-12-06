import React, { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { Link, Navigate } from 'react-router-dom';
import { CalendarDays, MegaphoneIcon, ClipboardList, User, Mail, HelpCircle, ShieldAlert, PawPrint, Bell } from 'lucide-react';
import { LOGO } from '../mock';
import {
  subscribeMyApplications,
  subscribeCmsCollection,
  subscribeMyRegistrations,
  subscribeMyQueries,
  subscribeMyRescues,
  subscribeMyEmails,
  subscribeMyAdoptionRequests,
} from '../lib/awcFirestore';
import { getActiveRegisteredEvents } from '../lib/eventSchedule';
import { useToast } from '../hooks/use-toast';

const YEAR_OPTIONS = ['1st Year', '2nd Year', '3rd Year', '4th Year', '5th Year', 'PG / Research'];

const Dashboard = () => {
  const { user, loading, updateStudentProfile } = useAuth();
  const { toast } = useToast();
  const [apps, setApps] = useState([]);
  const [announcements, setAnnouncements] = useState([]);
  const [emails, setEmails] = useState([]);
  const [myRegistrations, setMyRegistrations] = useState([]);
  const [eventsList, setEventsList] = useState([]);
  const [myQueries, setMyQueries] = useState([]);
  const [myRescues, setMyRescues] = useState([]);
  const [myAdoptions, setMyAdoptions] = useState([]);
  const [activeEmail, setActiveEmail] = useState(null);
  const [editingProfile, setEditingProfile] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState('');
  const [profileSaved, setProfileSaved] = useState(false);
  const [profileForm, setProfileForm] = useState({
    name: '',
    register_no: '',
    department: '',
    year: '1st Year',
    phone: '',
  });

  useEffect(() => {
    if (user && !editingProfile) {
      setProfileForm({
        name: user.name || '',
        register_no: user.register_no || '',
        department: user.department || '',
        year: user.year || '1st Year',
        phone: user.phone || '',
      });
    }
  }, [user, editingProfile]);

  useEffect(() => {
    if (!user?.uid) return;

    let initialLoad = true;
    const seenKey = `awc_seen_email_ids_${user.uid}`;
    const getSeenSet = () => {
      try {
        return new Set(JSON.parse(localStorage.getItem(seenKey) || '[]'));
      } catch {
        return new Set();
      }
    };

    const unsubs = [
      subscribeMyApplications(user.uid, setApps),
      subscribeCmsCollection('announcements', setAnnouncements),
      subscribeCmsCollection('events', setEventsList),
      subscribeMyRegistrations(user.uid, (rows) => {
        setMyRegistrations(rows);
        window.dispatchEvent(new Event('awc-events-seen'));
      }),
      subscribeMyQueries(user.uid, setMyQueries),
      subscribeMyRescues(user.uid, setMyRescues),
      subscribeMyAdoptionRequests(user.uid, setMyAdoptions),
      subscribeMyEmails(user.uid, (rows) => {
        const seen = getSeenSet();
        if (!initialLoad && rows.length > 0) {
          const newest = rows[0];
          if (newest?.id && !seen.has(newest.id)) {
            toast({
              title: '📩 New Message from AWC Admin',
              description: newest.subject || 'Check your AWC Official Communications inbox below.',
            });
          }
        }
        initialLoad = false;
        setEmails(rows);
        setActiveEmail((prev) => {
          if (!rows.length) return null;
          if (!prev) return rows[0];
          return rows.find((r) => r.id === prev.id) || rows[0];
        });
        try {
          localStorage.setItem(seenKey, JSON.stringify(rows.map((r) => r.id)));
          window.dispatchEvent(new Event('awc-inbox-seen'));
        } catch {
          // Ignore storage quota errors
        }
      }),
    ];

    return () => unsubs.forEach((fn) => fn());
  }, [user?.uid, toast]);

  if (loading) return <div className="pt-40 text-center text-[#1e3a2a]/60">Loading…</div>;
  if (!user) return <Navigate to="/login" state={{ from: '/dashboard' }} replace />;
  if (user.role === 'admin') return <Navigate to="/admin" replace />;

  const startEditingProfile = () => {
    setProfileForm({
      name: user.name || '',
      register_no: user.register_no || '',
      department: user.department || '',
      year: user.year || '1st Year',
      phone: user.phone || '',
    });
    setProfileError('');
    setProfileSaved(false);
    setEditingProfile(true);
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    if (!profileForm.name.trim()) {
      setProfileError('Name cannot be empty.');
      return;
    }
    setSavingProfile(true);
    setProfileError('');
    try {
      await updateStudentProfile(profileForm);
      setEditingProfile(false);
      setProfileSaved(true);
    } catch {
      setProfileError('Could not save profile. Please try again.');
    } finally {
      setSavingProfile(false);
    }
  };

  const activeRegisteredEvents = getActiveRegisteredEvents(myRegistrations, eventsList);
  const upcomingRegisteredAlerts = activeRegisteredEvents.filter(
    (item) => item.schedule.isHappeningOrSoon
  );

  return (
    <div className="pt-24 sm:pt-32 pb-16 sm:pb-24">
      <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-10">
        <div className="flex items-center gap-3.5 sm:gap-4 mb-2">
          <img src={LOGO} alt="" className="w-12 h-12 sm:w-14 sm:h-14 rounded-full shrink-0" />
          <div className="min-w-0">
            <div className="eyebrow text-[#1e3a2a]/55">My dashboard</div>
            <h1 className="font-serif-display text-3xl sm:text-4xl md:text-5xl text-[#1e3a2a] truncate">Hello, <span className="italic-serif text-[#e89670]">{(user.name || 'Member').split(' ')[0]}</span>.</h1>
          </div>
        </div>

        {upcomingRegisteredAlerts.length > 0 && (
          <div className="mt-6 rounded-2xl bg-[#1e3a2a] text-[#efe6cf] p-4 sm:p-5 border border-[#e89670]/45 shadow-sm">
            <div className="flex items-center gap-2 text-[#e89670] text-xs font-bold uppercase tracking-wider mb-3">
              <Bell size={14} />
              <span>Your Registered Event Notifications ({upcomingRegisteredAlerts.length})</span>
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              {upcomingRegisteredAlerts.map(({ registration, event, schedule }) => (
                <div
                  key={registration.id}
                  className="rounded-xl bg-[#efe6cf]/10 border border-[#efe6cf]/15 p-3.5 flex flex-col justify-between gap-2"
                >
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-[#e89670] text-[#1e3a2a]">
                        {schedule.label}
                      </span>
                      <span className="text-[11px] font-mono text-[#efe6cf]/75">
                        Pass: {registration.id}
                      </span>
                    </div>
                    <div className="font-serif-display text-lg text-[#efe6cf] mt-1.5">
                      {event?.title || registration.event_title}
                    </div>
                    <div className="text-xs text-[#efe6cf]/80 mt-1">
                      {[event?.date, event?.time, event?.location].filter(Boolean).join(' · ') || 'Schedule confirmed — check Events page'}
                    </div>
                  </div>
                  <div className="pt-1 flex items-center justify-between gap-2">
                    <span className="text-[11px] text-[#efe6cf]/70">
                      Report 10 mins early with College ID
                    </span>
                    <Link
                      to={`/events?id=${encodeURIComponent(event?.id || registration.event_id)}`}
                      className="text-[11px] font-semibold text-[#e89670] hover:underline shrink-0"
                    >
                      View Event →
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4 mt-7 sm:mt-10">
          <StatCard icon={<CalendarDays size={18} />} label="Registered events" value={myRegistrations.length} />
          <StatCard icon={<PawPrint size={18} />} label="Pet adoptions" value={myAdoptions.length} />
          <StatCard icon={<HelpCircle size={18} />} label="My queries" value={myQueries.length} />
          <StatCard icon={<ClipboardList size={18} />} label="Club applications" value={apps.length} />
          <StatCard icon={<MegaphoneIcon size={18} />} label="Announcements" value={announcements.length} />
        </div>

        <div className="grid lg:grid-cols-3 gap-6 mt-8">
          <Panel title="Student Profile" className="lg:col-span-1">
            {editingProfile ? (
              <form onSubmit={handleSaveProfile} className="space-y-3">
                <EditRow label="Name">
                  <input
                    type="text"
                    required
                    maxLength={120}
                    value={profileForm.name}
                    onChange={(e) => setProfileForm((p) => ({ ...p, name: e.target.value }))}
                    placeholder="Full Name"
                    className="w-full px-3 py-1.5 rounded-lg bg-white/80 border border-[#1e3a2a]/20 text-[13px] text-[#1e3a2a] focus:outline-none focus:border-[#1e3a2a]"
                  />
                </EditRow>
                <EditRow label="Roll No">
                  <input
                    type="text"
                    maxLength={40}
                    value={profileForm.register_no}
                    onChange={(e) => setProfileForm((p) => ({ ...p, register_no: e.target.value }))}
                    placeholder="e.g. 23Z201"
                    className="w-full px-3 py-1.5 rounded-lg bg-white/80 border border-[#1e3a2a]/20 text-[13px] text-[#1e3a2a] uppercase focus:outline-none focus:border-[#1e3a2a]"
                  />
                </EditRow>
                <EditRow label="Department">
                  <input
                    type="text"
                    maxLength={140}
                    value={profileForm.department}
                    onChange={(e) => setProfileForm((p) => ({ ...p, department: e.target.value }))}
                    placeholder="e.g. B.E. CSE"
                    className="w-full px-3 py-1.5 rounded-lg bg-white/80 border border-[#1e3a2a]/20 text-[13px] text-[#1e3a2a] focus:outline-none focus:border-[#1e3a2a]"
                  />
                </EditRow>
                <EditRow label="Year">
                  <select
                    value={profileForm.year}
                    onChange={(e) => setProfileForm((p) => ({ ...p, year: e.target.value }))}
                    className="w-full px-3 py-1.5 rounded-lg bg-white/80 border border-[#1e3a2a]/20 text-[13px] text-[#1e3a2a] focus:outline-none focus:border-[#1e3a2a]"
                  >
                    {YEAR_OPTIONS.map((yr) => (
                      <option key={yr} value={yr}>{yr}</option>
                    ))}
                  </select>
                </EditRow>
                <Row k="Email" v={user.email} />
                <EditRow label="Phone">
                  <input
                    type="tel"
                    maxLength={30}
                    value={profileForm.phone}
                    onChange={(e) => setProfileForm((p) => ({ ...p, phone: e.target.value }))}
                    placeholder="e.g. 9876543210"
                    className="w-full px-3 py-1.5 rounded-lg bg-white/80 border border-[#1e3a2a]/20 text-[13px] text-[#1e3a2a] focus:outline-none focus:border-[#1e3a2a]"
                  />
                </EditRow>
                <Row k="Membership" v={user.role === 'admin' ? 'Coordinator' : 'Student Volunteer'} />
                {profileError && (
                  <div className="text-xs text-red-700 bg-red-100/80 px-3 py-2 rounded-lg">
                    {profileError}
                  </div>
                )}
                <div className="pt-4 mt-2 border-t border-[#1e3a2a]/10">
                  <button
                    type="submit"
                    disabled={savingProfile}
                    className="w-full text-xs font-semibold text-center py-2.5 px-4 rounded-full bg-[#e89670] text-[#1e3a2a] hover:bg-[#d8825c] disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    {savingProfile ? 'Saving…' : 'Save'}
                  </button>
                </div>
              </form>
            ) : (
              <>
                <Row icon={<User size={14} />} k="Name" v={user.name} />
                <Row k="Roll No" v={user.register_no || '—'} />
                <Row k="Department" v={user.department || '—'} />
                <Row k="Year" v={user.year || '—'} />
                <Row k="Email" v={user.email} />
                <Row k="Phone" v={user.phone || '—'} />
                <Row k="Membership" v={user.role === 'admin' ? 'Coordinator' : 'Student Volunteer'} />
                {profileSaved && (
                  <div className="mt-3 text-xs text-[#1e3a2a] bg-[#1e3a2a]/10 px-3 py-2 rounded-lg text-center">
                    Profile saved.
                  </div>
                )}
                <div className="pt-4 mt-2 border-t border-[#1e3a2a]/10">
                  <button
                    type="button"
                    onClick={startEditingProfile}
                    className="w-full text-xs font-semibold text-center py-2.5 px-4 rounded-full bg-[#1e3a2a] text-[#efe6cf] hover:bg-[#284d3a] transition-colors cursor-pointer"
                  >
                    Edit Profile
                  </button>
                </div>
              </>
            )}
          </Panel>

          {/* My Registered Events */}
          <Panel title="My Registered Events & Drives" className="lg:col-span-2">
            {myRegistrations.length === 0 ? (
              <div className="p-6 text-center">
                <Empty text="You haven't registered for any specific events yet." />
                <Link to="/events" className="inline-flex items-center gap-2 bg-[#1e3a2a] text-[#efe6cf] px-5 py-2.5 rounded-full text-[13px] mt-2">
                  Browse Events & Register
                </Link>
              </div>
            ) : (
              <div className="space-y-3">
                {myRegistrations.map((r) => {
                  const matchedInfo = activeRegisteredEvents.find((item) => item.registration.id === r.id);
                  const liveEv = matchedInfo?.event;
                  const sched = matchedInfo?.schedule;
                  return (
                    <div key={r.id} className="p-4 rounded-xl bg-[#e8dfc4]/60 border border-[#1e3a2a]/10 flex flex-col md:flex-row md:items-center justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <div className="font-serif-display text-lg text-[#1e3a2a]">{liveEv?.title || r.event_title}</div>
                          {r.status !== 'cancelled' && sched?.isHappeningOrSoon && (
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-[#e89670] text-[#1e3a2a]">
                              {sched.label}
                            </span>
                          )}
                        </div>
                        {(liveEv?.date || liveEv?.time || liveEv?.location) && (
                          <div className="text-[12px] text-[#1e3a2a]/85 font-medium mt-1">
                            {[liveEv.date, liveEv.time, liveEv.location].filter(Boolean).join(' · ')}
                          </div>
                        )}
                        <div className="text-[12px] text-[#1e3a2a]/70 mt-1">
                          Registered on: {new Date(r.created_at).toLocaleDateString()} · ID: <span className="font-mono">{r.id}</span>
                          {r.reminder_sent_at && (
                            <span className="ml-2 text-[#1e3a2a] font-medium">
                              · Reminder sent {new Date(r.reminder_sent_at).toLocaleDateString()}
                            </span>
                          )}
                        </div>
                        {r.answers && (
                          <div className="mt-2 text-xs text-[#1e3a2a]/80 bg-white/50 p-2.5 rounded-lg space-y-1">
                            {r.answers.notes && <div><strong>Notes:</strong> {r.answers.notes}</div>}
                            {r.answers.preferred_slot && <div><strong>Slot:</strong> {r.answers.preferred_slot}</div>}
                            {r.answers.campus_zone && <div><strong>Area:</strong> {r.answers.campus_zone}</div>}
                          </div>
                        )}
                      </div>
                      <div className="flex-shrink-0 self-start md:self-center">
                        <span className="px-3 py-1 rounded-full text-xs font-semibold bg-[#1e3a2a] text-[#efe6cf] uppercase">
                          {r.status || 'Confirmed'}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Panel>

          {/* My Pet Adoption Applications */}
          <Panel title="My Pet Adoption Applications" className="lg:col-span-2">
            {myAdoptions.length === 0 ? (
              <div className="p-6 text-center">
                <Empty text="You haven't applied to adopt a companion yet." />
                <Link to="/adoption" className="inline-flex items-center gap-2 bg-[#1e3a2a] text-[#efe6cf] px-5 py-2.5 rounded-full text-[13px] mt-2">
                  Meet Adoptable Pets →
                </Link>
              </div>
            ) : (
              <div className="space-y-3">
                {myAdoptions.map((req) => (
                  <div key={req.id} className="p-4 rounded-xl bg-[#e8dfc4]/60 border border-[#1e3a2a]/10 space-y-2">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="font-serif-display text-lg text-[#1e3a2a]">
                          {req.pet_name} <span className="text-xs font-sans text-[#1e3a2a]/65">({req.pet_species})</span>
                        </div>
                        <div className="text-[12px] text-[#1e3a2a]/70 mt-0.5">
                          Applied on {req.created_at ? new Date(req.created_at).toLocaleDateString() : 'Recent'} · {req.residence_type}
                        </div>
                      </div>
                      <span
                        className={`px-3 py-1 rounded-full text-[11px] font-semibold uppercase ${
                          req.status === 'approved'
                            ? 'bg-emerald-100 text-emerald-900'
                            : req.status === 'meetup_scheduled'
                              ? 'bg-blue-100 text-blue-900'
                              : req.status === 'rejected'
                                ? 'bg-red-100 text-red-700'
                                : 'bg-[#e89670]/25 text-[#1e3a2a]'
                        }`}
                      >
                        {String(req.status || 'pending').replace(/_/g, ' ')}
                      </span>
                    </div>
                    {req.admin_reply && (
                      <div className="p-3 bg-white/75 rounded-lg text-xs border border-[#1e3a2a]/15 text-[#1e3a2a]">
                        <span className="font-semibold">Adoption Desk Update:</span>
                        <p className="mt-1 whitespace-pre-line text-[#1e3a2a]/85">{req.admin_reply}</p>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Panel>

          {/* My Queries */}
          <Panel title="My Activity Queries & Responses" className="lg:col-span-2">
            {myQueries.length === 0 ? (
              <div className="p-6 text-center">
                <Empty text="You haven't raised any activity queries or incident reports." />
                <Link to="/queries" className="inline-flex items-center gap-2 bg-[#1e3a2a] text-[#efe6cf] px-5 py-2.5 rounded-full text-[13px] mt-2">
                  Ask a Query or Report
                </Link>
              </div>
            ) : (
              <div className="space-y-3">
                {myQueries.map((q) => (
                  <div key={q.id} className="p-4 rounded-xl bg-[#e8dfc4]/60 border border-[#1e3a2a]/10">
                    <div className="flex justify-between items-start gap-2">
                      <div>
                        <span className="text-[11px] font-semibold text-[#e89670] uppercase">{q.activity_title}</span>
                        <div className="font-serif-display text-base text-[#1e3a2a] mt-0.5">{q.subject}</div>
                        <p className="text-xs text-[#1e3a2a]/75 mt-1">{q.description}</p>
                      </div>
                      <span className={`text-[11px] px-2.5 py-0.5 rounded-full font-semibold ${
                        q.status === 'resolved' ? 'bg-green-100 text-green-800' : 'bg-orange-100 text-orange-800'
                      }`}>
                        {q.status}
                      </span>
                    </div>
                    {q.reply && (
                      <div className="mt-3 p-3 bg-white/70 rounded-lg text-xs border-l-3 border-[#1e3a2a]">
                        <span className="font-semibold text-[#1e3a2a]">AWC Coordinator Response:</span>
                        <p className="text-[#1e3a2a]/80 mt-1">{q.reply}</p>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Panel>

          {/* My Rescue Reports */}
          <Panel title="My Emergency Rescue Reports" className="lg:col-span-2">
            {myRescues.length === 0 ? (
              <Empty text="You haven't submitted any Save Animal rescue reports yet." />
            ) : (
              <div className="space-y-3">
                {myRescues.map((r) => (
                  <div key={r.id} className="p-4 rounded-xl bg-[#e8dfc4]/60 border border-[#1e3a2a]/10">
                    <div className="flex flex-wrap justify-between items-start gap-2">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono text-[11px] font-bold bg-[#1e3a2a] text-[#efe6cf] px-2 py-0.5 rounded-full">
                            {r.ticket_id}
                          </span>
                          <span className="text-sm font-semibold text-[#1e3a2a]">
                            {r.animal_type} · {r.urgency}
                          </span>
                        </div>
                        <p className="text-xs text-[#1e3a2a]/75 mt-1">
                          <strong>Location:</strong> {r.location}
                        </p>
                      </div>
                      <span
                        className={`text-[11px] px-2.5 py-0.5 rounded-full font-semibold ${
                          r.status === 'Rescued'
                            ? 'bg-green-100 text-green-800'
                            : r.status === 'Dispatched'
                              ? 'bg-blue-100 text-blue-800'
                              : r.status === 'Closed'
                                ? 'bg-gray-200 text-gray-700'
                                : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {r.status || 'Pending Rescue'}
                      </span>
                    </div>
                    {r.admin_reply && (
                      <div className="mt-3 p-3 bg-white/75 rounded-lg text-xs border-l-3 border-[#e89670]">
                        <span className="font-semibold text-[#1e3a2a] inline-flex items-center gap-1">
                          <ShieldAlert size={12} className="text-[#e89670]" /> Admin Rescue Update:
                        </span>
                        <p className="text-[#1e3a2a]/85 mt-1 whitespace-pre-line">{r.admin_reply}</p>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Panel>

          <Panel title="Announcements" className="lg:col-span-1">
            {announcements.length === 0 && <Empty text="Nothing pinned." />}
            <div className="space-y-4">
              {announcements.map((a) => (
                <div key={a.id} className="pb-3 border-b border-[#1e3a2a]/10 last:border-none">
                  <div className="eyebrow text-[#e89670]">{a.date}</div>
                  <div className="font-serif-display text-lg text-[#1e3a2a] mt-1">{a.title}</div>
                  <p className="text-[13.5px] text-[#1e3a2a]/70 mt-1">{a.body}</p>
                </div>
              ))}
            </div>
          </Panel>

          <Panel title="AWC Official Communications & Inbox" className="lg:col-span-3 mt-4">
            {emails.length === 0 ? (
              <div className="py-8 text-center text-[#1e3a2a]/60">
                <Mail size={32} className="mx-auto text-[#1e3a2a]/25 mb-2" />
                <p className="text-[13.5px]">No letters or official approval notices received yet. When the admin updates your status, you'll receive your real-time notification here!</p>
              </div>
            ) : (
              <div className="grid md:grid-cols-3 gap-5 sm:gap-6">
                <div className="md:col-span-1 border-b md:border-b-0 md:border-r border-[#1e3a2a]/10 pb-4 md:pb-0 md:pr-4 space-y-2">
                  <div className="eyebrow text-[#1e3a2a]/55 mb-2">My Letters ({emails.length})</div>
                  <div className="space-y-2 max-h-[260px] md:max-h-[350px] overflow-y-auto">
                    {emails.map((e) => {
                      const isSelected = activeEmail?.id === e.id;
                      return (
                        <button
                          key={e.id}
                          onClick={() => setActiveEmail(e)}
                          className={`w-full text-left p-3.5 rounded-xl border transition-all flex flex-col gap-1 ${
                            isSelected
                              ? 'bg-[#1e3a2a] text-[#efe6cf] border-[#1e3a2a]'
                              : 'bg-[#e8dfc4]/50 border-[#1e3a2a]/10 text-[#1e3a2a] hover:bg-[#e8dfc4]'
                          }`}
                        >
                          <div className="flex justify-between items-center w-full gap-2">
                            <span className="text-[10px] font-bold tracking-wider text-[#e89670]">
                              {e.smtp_delivered ? 'EMAILED + INBOX' : 'OFFICIAL NOTICE'}
                            </span>
                            <span className="text-[10px] opacity-60">
                              {new Date(e.timestamp).toLocaleDateString([], { month: 'short', day: 'numeric' })}
                            </span>
                          </div>
                          <div className="font-serif-display text-sm truncate w-full">{e.subject}</div>
                          <div className="text-[11px] opacity-75 truncate w-full">To: {e.to}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="md:col-span-2 min-w-0">
                  {activeEmail ? (
                    <div className="bg-white rounded-xl border border-[#1e3a2a]/10 p-4 sm:p-5 shadow-sm">
                      <div className="border-b border-gray-100 pb-3 mb-4 space-y-1 text-xs text-gray-500 break-words">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div><strong>From:</strong> PSG Tech Animal Welfare Club</div>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                              activeEmail.smtp_delivered
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-[#efe6cf] text-[#1e3a2a]/75'
                            }`}
                          >
                            {activeEmail.smtp_delivered ? 'Delivered to Email & Inbox' : 'Saved in Dashboard Inbox'}
                          </span>
                        </div>
                        <div><strong>To:</strong> {activeEmail.to}</div>
                        <div><strong>Subject:</strong> {activeEmail.subject}</div>
                        <div><strong>Timestamp:</strong> {new Date(activeEmail.timestamp).toLocaleString()}</div>
                      </div>
                      <div className="bg-[#efe6cf]/20 p-3 sm:p-4 rounded-lg overflow-x-auto overflow-y-auto max-h-[350px]">
                        <p className="text-[13.5px] text-[#1e3a2a]/85 whitespace-pre-line leading-relaxed">
                          {activeEmail.body || activeEmail.subject}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="h-full border border-dashed border-[#1e3a2a]/20 rounded-xl p-6 sm:p-8 flex flex-col items-center justify-center text-center text-[#1e3a2a]/60 min-h-[200px]">
                      <Mail size={24} className="opacity-45 mb-2" />
                      <p className="text-[13px]">Select a communication from the list to view the official letter.</p>
                    </div>
                  )}
                </div>
              </div>
            )}
          </Panel>
        </div>
      </section>
    </div>
  );
};

const StatCard = ({ icon, label, value }) => (
  <div className="p-3.5 sm:p-5 rounded-2xl bg-[#efe6cf] border border-[#1e3a2a]/10 flex items-center gap-3 sm:gap-4">
    <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl bg-[#1e3a2a] text-[#efe6cf] flex items-center justify-center shrink-0">{icon}</div>
    <div className="min-w-0">
      <div className="font-serif-display text-2xl sm:text-3xl text-[#1e3a2a]">{value}</div>
      <div className="eyebrow text-[#1e3a2a]/55 text-[9.5px] sm:text-[10.5px] truncate">{label}</div>
    </div>
  </div>
);

const Panel = ({ title, children, className='' }) => (
  <div className={`bg-[#efe6cf] rounded-2xl border border-[#1e3a2a]/10 p-4 sm:p-6 min-w-0 ${className}`}>
    <div className="eyebrow text-[#1e3a2a]/55 mb-4">{title}</div>
    {children}
  </div>
);

const Row = ({ icon, k, v }) => (
  <div className="flex items-start justify-between gap-3 py-2 border-b border-[#1e3a2a]/10 last:border-none">
    <div className="text-[12.5px] sm:text-[13px] text-[#1e3a2a]/60 flex items-center gap-1.5 shrink-0">{icon}{k}</div>
    <div className="text-[13px] sm:text-[13.5px] text-[#1e3a2a] text-right break-all">{v}</div>
  </div>
);

const EditRow = ({ label, children }) => (
  <div className="space-y-1">
    <label className="block text-[11.5px] font-medium text-[#1e3a2a]/65">{label}</label>
    {children}
  </div>
);

const Empty = ({ text }) => <div className="text-[13px] text-[#1e3a2a]/55 py-4">{text}</div>;

const StatusPill = ({ status }) => {
  const colors = { pending: 'bg-[#e89670]/20 text-[#c46f4a]', approved: 'bg-[#1e3a2a]/15 text-[#1e3a2a]', rejected: 'bg-red-100 text-red-700' };
  return <span className={`px-2.5 py-1 rounded-full text-[11px] font-medium ${colors[status] || colors.pending}`}>{status}</span>;
};

export default Dashboard;
