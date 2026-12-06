import React, { useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { Navigate } from 'react-router-dom';
import {
  Plus,
  Trash2,
  Edit3,
  Save,
  X,
  LayoutGrid,
  Users,
  Image as ImageIcon,
  MessageSquareQuote,
  Calendar,
  Megaphone,
  ClipboardList,
  BarChart3,
  HelpCircle,
  UserCheck,
  CheckCircle2,
  Search,
  GraduationCap,
  ShieldAlert,
  ExternalLink,
  Cloud,
  KeyRound,
  Mail,
  Lock,
  Eye,
  EyeOff,
  Video,
  Send,
  Bell,
  PawPrint,
} from 'lucide-react';
import { Map as GoogleMap, AdvancedMarker, Pin, InfoWindow } from '@vis.gl/react-google-maps';
import { LOGO } from '../mock';
import { resolvePetImage } from '../lib/petImages';
import { useToast } from '../hooks/use-toast';
import { useMapsConfig } from '../context/MapsContext';
import { PSG_CAMPUS_CENTER } from '../components/LiveLocationDetector';
import {
  apiFetch,
  subscribeAllApplications,
  updateApplicationStatus,
  subscribeStats,
  saveStats,
  subscribeCmsCollection,
  createCmsItem,
  updateCmsItem,
  deleteCmsItem,
  compressImageToDataUrl,
  subscribePublicQueries,
  getQueryPrivateContact,
  replyToQuery,
  deleteQuery,
  subscribeAllRegistrations,
  updateRegistrationStatus,
  deleteRegistration,
  sendRegistrationReminder,
  sendEventBulkReminder,
  getAdminEmailStatus,
  saveAdminEmailSettings,
  disconnectAdminEmailSettings,
  subscribeAllUsers,
  deleteUserProfile,
  subscribeAllRescues,
  updateRescueStatus,
  subscribeAllAdoptionRequests,
  updateAdoptionRequestStatus,
  sendAdoptionRequestReminder,
  deleteAdoptionRequest,
} from '../lib/awcFirestore';

const tabs = [
  { key: 'stats', label: 'Stats', icon: <BarChart3 size={16} /> },
  { key: 'rescues', label: 'Rescue Dispatches', icon: <ShieldAlert size={16} /> },
  { key: 'adoptions', label: 'Pet Adoption', icon: <PawPrint size={16} /> },
  { key: 'activities', label: 'Activities', icon: <LayoutGrid size={16} /> },
  { key: 'queries', label: 'Queries & Reports', icon: <HelpCircle size={16} /> },
  { key: 'registrations', label: 'Event Registrations', icon: <UserCheck size={16} /> },
  { key: 'users', label: 'Registered Students', icon: <GraduationCap size={16} /> },
  { key: 'gallery', label: 'Gallery', icon: <ImageIcon size={16} /> },
  { key: 'team', label: 'Team', icon: <Users size={16} /> },
  { key: 'testimonials', label: 'Testimonials', icon: <MessageSquareQuote size={16} /> },
  { key: 'events', label: 'Events', icon: <Calendar size={16} /> },
  { key: 'awareness', label: 'Awareness', icon: <Video size={16} /> },
  { key: 'announcements', label: 'Announcements', icon: <Megaphone size={16} /> },
  { key: 'applications', label: 'Applications', icon: <ClipboardList size={16} /> },
  { key: 'account', label: 'Email & Password', icon: <KeyRound size={16} /> },
];

const playChime = () => {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();

    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(587.33, ctx.currentTime);
    gain1.gain.setValueAtTime(0.1, ctx.currentTime);
    gain1.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 1.2);
    osc1.connect(gain1);
    gain1.connect(ctx.destination);

    const osc2 = ctx.createOscillator();
    const gain2 = ctx.createGain();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(880, ctx.currentTime + 0.15);
    gain2.gain.setValueAtTime(0.1, ctx.currentTime + 0.15);
    gain2.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 1.5);
    osc2.connect(gain2);
    gain2.connect(ctx.destination);

    osc1.start();
    osc1.stop(ctx.currentTime + 1.2);
    osc2.start(ctx.currentTime + 0.15);
    osc2.stop(ctx.currentTime + 1.5);
  } catch (e) {
    console.log('Audio feedback blocked or unsupported', e);
  }
};

const AdminPanel = () => {
  const { user, loading } = useAuth();
  const [tab, setTab] = useState('stats');
  const [apps, setApps] = useState([]);
  const [rescues, setRescues] = useState([]);
  const [adoptionReqs, setAdoptionReqs] = useState([]);
  const prevPendingIdsRef = useRef(null);
  const prevPendingRescueIdsRef = useRef(null);
  const prevPendingAdoptionIdsRef = useRef(null);
  const { toast } = useToast();

  useEffect(() => {
    if (!user || user.role !== 'admin') return;

    const unsubApps = subscribeAllApplications((list) => {
      setApps(list);
      const pendingIds = list.filter((a) => a.status === 'pending').map((a) => a.id);
      if (prevPendingIdsRef.current !== null) {
        const newPendingCount = pendingIds.filter(
          (id) => !prevPendingIdsRef.current.includes(id)
        ).length;
        if (newPendingCount > 0) {
          playChime();
          toast({
            title: '🔔 New Application Received!',
            description: 'A student submitted a volunteer form. Check "Applications" to review.',
          });
        }
      }
      prevPendingIdsRef.current = pendingIds;
    });

    const unsubRescues = subscribeAllRescues((list) => {
      setRescues(list);
      const pendingIds = list
        .filter((r) => (r.status || 'Pending Rescue') === 'Pending Rescue')
        .map((r) => r.id);
      if (prevPendingRescueIdsRef.current !== null) {
        const newCount = pendingIds.filter(
          (id) => !prevPendingRescueIdsRef.current.includes(id)
        ).length;
        if (newCount > 0) {
          playChime();
          toast({
            title: '🚨 New Emergency Rescue Request!',
            description: 'A student submitted a Save Animal rescue ticket. Check "Rescue Dispatches".',
          });
        }
      }
      prevPendingRescueIdsRef.current = pendingIds;
    });

    const unsubAdoptions = subscribeAllAdoptionRequests((list) => {
      setAdoptionReqs(list);
      const pendingIds = list
        .filter((r) => (r.status || 'pending') === 'pending')
        .map((r) => r.id);
      if (prevPendingAdoptionIdsRef.current !== null) {
        const newCount = pendingIds.filter(
          (id) => !prevPendingAdoptionIdsRef.current.includes(id)
        ).length;
        if (newCount > 0) {
          playChime();
          toast({
            title: '🐾 New Pet Adoption Request!',
            description: 'A student submitted a pet adoption application. Check "Pet Adoption" to review.',
          });
        }
      }
      prevPendingAdoptionIdsRef.current = pendingIds;
    });

    return () => {
      unsubApps();
      unsubRescues();
      unsubAdoptions();
    };
  }, [user, toast]);

  if (loading) return <div className="pt-40 text-center text-[#1e3a2a]/60">Loading…</div>;
  if (!user) return <Navigate to="/login" state={{ from: '/admin' }} replace />;
  if (user.role !== 'admin') return <Navigate to="/dashboard" replace />;

  const pendingAppsCount = apps.filter((a) => a.status === 'pending').length;
  const pendingRescuesCount = rescues.filter(
    (r) => (r.status || 'Pending Rescue') === 'Pending Rescue'
  ).length;
  const pendingAdoptionsCount = adoptionReqs.filter(
    (r) => (r.status || 'pending') === 'pending'
  ).length;

  return (
    <div className="pt-24 sm:pt-32 pb-16 sm:pb-24">
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-6 sm:mb-8">
          <div className="flex items-center gap-3.5 sm:gap-4">
            <img src={LOGO} alt="" className="w-12 h-12 sm:w-14 sm:h-14 rounded-full shrink-0" />
            <div className="min-w-0">
              <div className="eyebrow text-[#1e3a2a]/55">Admin panel</div>
              <h1 className="font-serif-display text-3xl sm:text-4xl md:text-5xl text-[#1e3a2a]">
                Content <span className="italic-serif text-[#e89670]">control.</span>
              </h1>
            </div>
          </div>

          <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-emerald-100/80 border border-emerald-300 text-emerald-900 text-xs font-semibold">
            <Cloud size={14} className="text-emerald-700" />
            Live Multi-Device Sync Active
          </div>
        </div>

        {pendingRescuesCount > 0 && (
          <div className="mb-4 p-4 bg-red-500/10 border border-red-500/30 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
            <div className="flex items-center gap-3">
              <span className="relative flex h-3 w-3 shrink-0">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-600 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-3 w-3 bg-red-600"></span>
              </span>
              <div className="text-xs sm:text-sm text-[#1e3a2a] font-medium">
                You have <strong className="text-red-700">{pendingRescuesCount} pending rescue dispatch(es)</strong> needing immediate attention!
              </div>
            </div>
            <button
              onClick={() => setTab('rescues')}
              className="text-xs font-semibold uppercase tracking-wider text-red-700 hover:underline self-start sm:self-auto shrink-0 cursor-pointer"
            >
              View Rescue Dispatches →
            </button>
          </div>
        )}

        {pendingAdoptionsCount > 0 && (
          <div className="mb-4 p-4 bg-[#efe6cf] border border-[#e89670]/45 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
            <div className="flex items-center gap-3">
              <PawPrint size={18} className="text-[#e89670] shrink-0" />
              <div className="text-xs sm:text-sm text-[#1e3a2a] font-medium">
                You have <strong className="text-[#c46f4a]">{pendingAdoptionsCount} new pet adoption request(s)</strong> awaiting coordinator review!
              </div>
            </div>
            <button
              onClick={() => setTab('adoptions')}
              className="text-xs font-semibold uppercase tracking-wider text-[#1e3a2a] hover:underline self-start sm:self-auto shrink-0 cursor-pointer"
            >
              Review Adoptions →
            </button>
          </div>
        )}

        {pendingAppsCount > 0 && (
          <div className="mb-6 p-4 bg-[#e89670]/10 border border-[#e89670]/30 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
            <div className="flex items-center gap-3">
              <span className="inline-flex rounded-full h-3 w-3 bg-[#e89670] shrink-0" />
              <div className="text-xs sm:text-sm text-[#1e3a2a] font-medium">
                You have <strong className="text-[#e89670]">{pendingAppsCount} pending student application(s)</strong> waiting for your approval!
              </div>
            </div>
            <button
              onClick={() => setTab('applications')}
              className="text-xs font-semibold uppercase tracking-wider text-[#e89670] hover:underline self-start sm:self-auto shrink-0 cursor-pointer"
            >
              Review Now →
            </button>
          </div>
        )}

        <div className="flex sm:flex-wrap overflow-x-auto sm:overflow-visible no-scrollbar gap-2 mb-6 sm:mb-8 pb-2 sm:pb-0 -mx-4 px-4 sm:mx-0 sm:px-0">
          {tabs.map((t) => {
            const badgeCount =
              t.key === 'applications'
                ? pendingAppsCount
                : t.key === 'rescues'
                  ? pendingRescuesCount
                  : t.key === 'adoptions'
                    ? pendingAdoptionsCount
                    : 0;
            return (
              <button
                key={t.key}
                onClick={() => setTab(t.key)}
                className={`inline-flex items-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-full text-[12.5px] sm:text-[13px] border transition-colors shrink-0 cursor-pointer ${
                  tab === t.key
                    ? 'bg-[#1e3a2a] text-[#efe6cf] border-[#1e3a2a]'
                    : 'bg-[#efe6cf] text-[#1e3a2a] border-[#1e3a2a]/20 hover:bg-[#e8dfc4]'
                }`}
              >
                {t.icon}
                <span className="whitespace-nowrap">{t.label}</span>
                {badgeCount > 0 && (
                  <span className={`ml-1 px-1.5 py-0.5 text-[10px] font-bold text-white rounded-full ${t.key === 'rescues' ? 'bg-red-600' : 'bg-[#e89670]'}`}>
                    {badgeCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {tab === 'stats' && <StatsEditor />}
        {tab === 'rescues' && <RescuesAdmin />}
        {tab === 'adoptions' && (
          <AdoptionsAdmin requests={adoptionReqs} onOpenEmailSetup={() => setTab('account')} />
        )}
        {tab === 'activities' && <CollectionEditor coll="activities" fields={activityFields} />}
        {tab === 'queries' && <QueriesAdmin />}
        {tab === 'registrations' && <EventRegistrationsAdmin onOpenEmailSetup={() => setTab('account')} />}
        {tab === 'users' && <RegisteredStudentsAdmin />}
        {tab === 'gallery' && <CollectionEditor coll="gallery" fields={galleryFields} />}
        {tab === 'team' && <CollectionEditor coll="team" fields={teamFields} />}
        {tab === 'testimonials' && <CollectionEditor coll="testimonials" fields={testimonialFields} />}
        {tab === 'events' && (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl bg-[#e8dfc4] border border-[#1e3a2a]/15 text-xs text-[#1e3a2a] leading-relaxed">
              <strong>Automatic Night-Before Student Reminders:</strong> Registered students receive a <strong>one-time</strong> reminder on the night before their event (from 6:00 PM IST, e.g. Monday night for a Tuesday event). Set dates as <span className="font-mono">YYYY-MM-DD</span> or weekday names like <span className="font-mono">Tuesday</span>.
            </div>
            <CollectionEditor coll="events" fields={eventFields} />
          </div>
        )}
        {tab === 'awareness' && <CollectionEditor coll="awareness" fields={awarenessFields} />}
        {tab === 'announcements' && <CollectionEditor coll="announcements" fields={announcementFields} />}
        {tab === 'applications' && <ApplicationsList apps={apps} />}
        {tab === 'account' && <AdminAccountSettings user={user} />}
      </section>
    </div>
  );
};

const activityFields = [
  { k: 'num', l: 'Number', ph: '01' },
  { k: 'tag', l: 'Tag', ph: 'Daily · Campus-wide' },
  { k: 'title', l: 'Title', ph: 'Campus Feeding' },
  { k: 'image', l: 'Image URL', ph: 'https://...' },
  { k: 'description', l: 'Description', ph: '...', textarea: true },
];
const galleryFields = [
  { k: 'image', l: 'Image URL or Upload', ph: '/assets/images/rescue_vet.png or https://...' },
  { k: 'caption', l: 'Caption', ph: 'AWC team at Humane Animal Society partnership drive' },
  { k: 'category', l: 'Category', ph: 'Events / Rescue / Dogs' },
  { k: 'description', l: 'Description / Archive notes', ph: 'Details of treatment and campus care...', textarea: true },
];
const teamFields = [
  { k: 'image', l: 'Photo (URL or Upload)', ph: 'https://...' },
  { k: 'initials', l: 'Initials (Fallback)', ph: 'RK' },
  { k: 'role', l: 'Role', ph: 'Secretary' },
  { k: 'name', l: 'Name', ph: 'Ananya K.' },
  { k: 'dept', l: 'Dept.', ph: 'CSE · Final Year' },
  { k: 'bio', l: 'Bio', ph: 'optional', textarea: true },
  { k: 'is_faculty', l: 'Faculty? (true/false)', ph: 'false' },
];

const testimonialFields = [
  { k: 'quote', l: 'Quote', textarea: true },
  { k: 'name', l: 'Name' },
  { k: 'role', l: 'Role/Affiliation' },
];
const eventFields = [
  { k: 'title', l: 'Title' },
  { k: 'image', l: 'Image URL', ph: 'https://...' },
  { k: 'date', l: 'Date (YYYY-MM-DD)' },
  { k: 'time', l: 'Time' },
  { k: 'location', l: 'Location' },
  { k: 'description', l: 'Description', textarea: true },
];
const announcementFields = [
  { k: 'title', l: 'Title' },
  { k: 'date', l: 'Date (YYYY-MM-DD)' },
  { k: 'body', l: 'Body', textarea: true },
];
const awarenessFields = [
  { k: 'title', l: 'Video Title', ph: 'Emergency Pet & Stray First Aid Basics' },
  { k: 'category', l: 'Category', ph: 'First Aid / Rabies Awareness / Campus Care' },
  { k: 'video_url', l: 'Video URL (YouTube or MP4)', ph: 'https://www.youtube.com/watch?v=... or https://.../video.mp4' },
  { k: 'thumbnail', l: 'Thumbnail Image (URL or Upload)', ph: '/assets/images/rescue_vet.png or upload image' },
  { k: 'duration', l: 'Duration', ph: '4 min' },
  { k: 'description', l: 'Description', ph: 'Brief explanation of what students will learn...', textarea: true },
];
const adoptionFields = [
  { k: 'name', l: 'Pet Name', ph: 'Milo' },
  { k: 'species', l: 'Species (Dog / Cat / Other)', ph: 'Dog' },
  { k: 'breed', l: 'Breed / Type', ph: 'Indian Pariah (Indie)' },
  { k: 'age', l: 'Age', ph: '5 Months' },
  { k: 'gender', l: 'Gender', ph: 'Male / Female' },
  { k: 'vaccinated', l: 'Vaccination Status', ph: 'Yes (DHPPi & Anti-Rabies)' },
  { k: 'sterilized', l: 'Sterilization / Neuter Status', ph: 'Yes / Scheduled at 6 months' },
  { k: 'status', l: 'Availability (Available / Pending Review / Adopted)', ph: 'Available' },
  { k: 'location', l: 'Campus / Foster Location', ph: 'AWC Campus Foster Zone, PSG Tech' },
  { k: 'image', l: 'Pet Photo (URL or Upload)', ph: 'Upload photo or paste URL' },
  { k: 'temperament', l: 'Temperament & Personality', ph: 'Playful, gentle with students...', textarea: true },
  { k: 'health_notes', l: 'Medical / Vet Notes', ph: 'Dewormed, vet-cleared...', textarea: true },
];

const StatsEditor = () => {
  const { toast } = useToast();
  const [stats, setStats] = useState([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const unsub = subscribeStats(setStats);
    return () => unsub();
  }, []);

  const update = (i, k, v) =>
    setStats(stats.map((s, idx) => (idx === i ? { ...s, [k]: k === 'value' ? Number(v) : v } : s)));

  const save = async () => {
    setSaving(true);
    try {
      await saveStats(stats);
      toast({
        title: 'Stats saved to Cloud!',
        description: 'Updated numbers are now live across all computers and phones.',
      });
    } catch (err) {
      toast({
        title: 'Save failed',
        description: err?.message || 'Could not update stats.',
        variant: 'destructive',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-[#efe6cf] rounded-2xl border border-[#1e3a2a]/10 p-6">
      <div className="grid md:grid-cols-2 gap-4">
        {stats.map((s, i) => (
          <div key={i} className="p-4 rounded-xl bg-white/50 border border-[#1e3a2a]/10">
            <div className="grid grid-cols-3 gap-2">
              <FieldInput label="Value" value={s.value} onChange={(v) => update(i, 'value', v)} />
              <FieldInput label="Suffix" value={s.suffix} onChange={(v) => update(i, 'suffix', v)} />
              <div className="col-span-3">
                <FieldInput label="Label" value={s.label} onChange={(v) => update(i, 'label', v)} />
              </div>
            </div>
          </div>
        ))}
      </div>
      <button
        onClick={save}
        disabled={saving}
        className="mt-4 inline-flex items-center gap-2 bg-[#1e3a2a] text-[#efe6cf] px-5 py-2.5 rounded-full text-[13px] disabled:opacity-60 cursor-pointer"
      >
        <Save size={14} /> {saving ? 'Saving…' : 'Save stats'}
      </button>
    </div>
  );
};

const CollectionEditor = ({ coll, fields }) => {
  const { toast } = useToast();
  const [items, setItems] = useState([]);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({});
  const [deletingId, setDeletingId] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setEditing(null);
    setForm({});
    setDeletingId(null);
    const unsub = subscribeCmsCollection(coll, (rows) => {
      setItems(rows);
    });
    return () => unsub();
  }, [coll]);

  const startNew = () => {
    setEditing('new');
    setForm({});
  };
  const startEdit = (it) => {
    setEditing(it.id);
    setForm({ ...it });
  };
  const cancel = () => {
    setEditing(null);
    setForm({});
  };

  const save = async () => {
    setSaving(true);
    try {
      const payload = { ...form };
      if ('is_faculty' in payload && typeof payload.is_faculty === 'string') {
        payload.is_faculty = ['true', 'yes', '1'].includes(payload.is_faculty.trim().toLowerCase());
      }
      if (editing === 'new') {
        await createCmsItem(coll, payload);
      } else {
        await updateCmsItem(coll, editing, payload);
      }
      toast({
        title:
          coll === 'awareness' && editing === 'new'
            ? 'Awareness video published & students notified!'
            : coll === 'adoptions' && editing === 'new'
              ? 'Pet listed for adoption & students notified!'
              : 'Synced to all devices!',
        description:
          coll === 'awareness' && editing === 'new'
            ? 'Live on the Awareness page, and student alerts + dashboard inbox notices have been sent.'
            : coll === 'adoptions' && editing === 'new'
              ? 'Live on the Pet Adoption page, and registered students have been notified via Gmail & Dashboard Inbox.'
              : `Updated ${coll} live across the website.`,
      });
      cancel();
    } catch (e) {
      toast({
        title: 'Save failed',
        description: e?.message || 'Try again',
        variant: 'destructive',
      });
    } finally {
      setSaving(false);
    }
  };

  const remove = async (id) => {
    try {
      await deleteCmsItem(coll, id);
      toast({ title: 'Deleted successfully across all devices' });
      setDeletingId(null);
    } catch (e) {
      toast({
        title: 'Delete failed',
        description: e?.message || 'Try again',
        variant: 'destructive',
      });
    }
  };

  return (
    <div>
      {coll === 'awareness' && (
        <div className="mb-4 p-3.5 rounded-2xl bg-[#efe6cf] border border-[#1e3a2a]/15 text-xs text-[#1e3a2a]/80">
          Publishing a new <strong>Awareness</strong> video adds it to the Awareness page immediately and automatically sends notifications to all registered students.
        </div>
      )}
      {coll === 'adoptions' && (
        <div className="mb-4 p-3.5 rounded-2xl bg-[#efe6cf] border border-[#1e3a2a]/15 text-xs text-[#1e3a2a]/80">
          Posting a new <strong>Pet for Adoption</strong> publishes it immediately on the Adoption page and notifies all registered students via <strong>Gmail + Dashboard Inbox</strong>.
        </div>
      )}
      <div className="flex justify-between items-center mb-4">
        <div className="eyebrow text-[#1e3a2a]/55">{items.length} items</div>
        <button
          onClick={startNew}
          className="inline-flex items-center gap-1.5 bg-[#1e3a2a] text-[#efe6cf] px-4 py-2 rounded-full text-[13px] cursor-pointer"
        >
          <Plus size={14} /> New
        </button>
      </div>

      {editing && (
        <div className="bg-[#efe6cf] rounded-2xl border border-[#1e3a2a]/10 p-6 mb-6">
          <div className="grid md:grid-cols-2 gap-4">
            {fields.map((f) => (
              <div key={f.k} className={f.textarea ? 'md:col-span-2' : ''}>
                <FieldInput
                  fieldKey={f.k}
                  label={f.l}
                  value={form[f.k] ?? ''}
                  onChange={(v) => setForm((prev) => ({ ...prev, [f.k]: v }))}
                  textarea={f.textarea}
                  placeholder={f.ph}
                />
              </div>
            ))}
          </div>
          <div className="flex gap-2 mt-4">
            <button
              onClick={save}
              disabled={saving}
              className="inline-flex items-center gap-1.5 bg-[#1e3a2a] text-[#efe6cf] px-5 py-2.5 rounded-full text-[13px] disabled:opacity-60 cursor-pointer"
            >
              <Save size={14} /> {saving ? 'Saving…' : 'Save'}
            </button>
            <button
              onClick={cancel}
              className="inline-flex items-center gap-1.5 border border-[#1e3a2a]/30 text-[#1e3a2a] px-5 py-2.5 rounded-full text-[13px] cursor-pointer"
            >
              <X size={14} /> Cancel
            </button>
          </div>
        </div>
      )}

      <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
        {items.map((it) => {
          const thumbSrc = coll === 'adoptions' ? resolvePetImage(it) : it.image || it.thumbnail;
          return (
          <div key={it.id} className="bg-[#efe6cf] rounded-2xl border border-[#1e3a2a]/10 p-5">
            {thumbSrc && (
              <img src={thumbSrc} alt="" className="w-full h-40 object-cover rounded-lg mb-3" />
            )}
            <div className="flex items-center justify-between gap-2">
              <div className="font-serif-display text-xl text-[#1e3a2a] truncate">
                {it.title || it.name || it.caption || it.quote?.slice(0, 40)}
              </div>
              {coll === 'adoptions' && it.status && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#1e3a2a]/10 text-[#1e3a2a] shrink-0">
                  {it.status}
                </span>
              )}
            </div>
            <div className="text-[12.5px] text-[#1e3a2a]/60 mt-1 line-clamp-2">
              {coll === 'adoptions'
                ? `${it.species || 'Pet'} · ${it.age || 'Young'} · ${it.temperament || ''}`
                : it.description || it.body || it.role || it.dept || it.category}
            </div>

            {deletingId === it.id ? (
              <div className="flex gap-1.5 mt-4 items-center bg-red-50/50 p-2 rounded-xl border border-red-100">
                <span className="text-[11px] text-red-700 font-semibold mr-1">Confirm delete?</span>
                <button
                  onClick={() => remove(it.id)}
                  className="bg-red-600 text-[#efe6cf] px-3 py-1 rounded-full text-[11px] hover:bg-red-700 transition-colors cursor-pointer"
                >
                  Yes
                </button>
                <button
                  onClick={() => setDeletingId(null)}
                  className="bg-white border border-[#1e3a2a]/20 px-3 py-1 rounded-full text-[11px] text-[#1e3a2a] hover:bg-gray-50 transition-colors cursor-pointer"
                >
                  No
                </button>
              </div>
            ) : (
              <div className="flex gap-2 mt-4">
                <button
                  onClick={() => startEdit(it)}
                  className="inline-flex items-center gap-1 border border-[#1e3a2a]/25 px-3 py-1.5 rounded-full text-[12px] text-[#1e3a2a] cursor-pointer"
                >
                  <Edit3 size={12} /> Edit
                </button>
                <button
                  onClick={() => setDeletingId(it.id)}
                  className="inline-flex items-center gap-1 border border-red-300 text-red-600 px-3 py-1.5 rounded-full text-[12px] cursor-pointer"
                >
                  <Trash2 size={12} /> Delete
                </button>
              </div>
            )}
          </div>
          );
        })}
      </div>
    </div>
  );
};

const ApplicationsList = ({ apps }) => {
  const [actionLoading, setActionLoading] = useState({});
  const { toast } = useToast();

  const setStatus = async (appItem, s) => {
    if (actionLoading[appItem.id]) return;
    setActionLoading((prev) => ({ ...prev, [appItem.id]: true }));
    try {
      await updateApplicationStatus(appItem, s);
      toast({
        title: `Marked application ${s}!`,
        description: 'Official decision letter has been delivered to the student dashboard.',
      });
    } catch (err) {
      toast({
        title: 'Failed to update status',
        description: err?.message || 'Try again',
        variant: 'destructive',
      });
    } finally {
      setActionLoading((prev) => ({ ...prev, [appItem.id]: false }));
    }
  };

  return (
    <div className="space-y-3">
      {apps.length === 0 && <div className="text-[#1e3a2a]/60 text-[14px]">No applications yet.</div>}
      {apps.map((a) => {
        const isLoading = !!actionLoading[a.id];
        return (
          <div key={a.id} className="bg-[#efe6cf] rounded-2xl border border-[#1e3a2a]/10 p-4 sm:p-5">
            <div className="flex flex-col sm:flex-row sm:flex-wrap justify-between gap-3">
              <div className="min-w-0">
                <div className="font-serif-display text-xl text-[#1e3a2a]">{a.full_name}</div>
                <div className="text-[13px] text-[#1e3a2a]/70">
                  {a.department} · {a.year} · {a.register_no}
                </div>
                <div className="text-[13px] text-[#1e3a2a]/70 mt-1 break-all">
                  {a.email} · {a.phone}
                </div>
                <div className="text-[13px] text-[#1e3a2a]/70 mt-1">
                  Interests: {(a.interests || []).join(', ')}
                </div>
                {a.reason && <p className="text-[13.5px] text-[#1e3a2a]/80 mt-2 max-w-xl">“{a.reason}”</p>}
              </div>
              <div className="flex flex-row sm:flex-col gap-2 items-center sm:items-end justify-between sm:justify-start pt-2 sm:pt-0 border-t sm:border-t-0 border-[#1e3a2a]/10">
                <span
                  className={`px-3 py-1 rounded-full text-[11px] font-semibold ${
                    a.status === 'approved'
                      ? 'bg-[#1e3a2a]/15 text-[#1e3a2a]'
                      : a.status === 'rejected'
                        ? 'bg-red-100 text-red-700'
                        : 'bg-[#e89670]/20 text-[#c46f4a]'
                  }`}
                >
                  {(a.status || 'pending').toUpperCase()}
                </span>
                <div className="flex gap-1.5">
                  <button
                    disabled={a.status === 'approved' || isLoading}
                    onClick={() => setStatus(a, 'approved')}
                    className={`text-[11px] px-3.5 py-1.5 rounded-full font-semibold transition-all cursor-pointer ${
                      a.status === 'approved'
                        ? 'bg-[#1e3a2a] text-[#efe6cf]/60 cursor-not-allowed opacity-60'
                        : isLoading
                          ? 'bg-[#1e3a2a]/40 text-[#efe6cf]/70 cursor-wait'
                          : 'bg-[#1e3a2a] text-[#efe6cf] hover:bg-[#284d3a] active:scale-95 shadow-sm'
                    }`}
                  >
                    {a.status === 'approved' ? '✓ Approved' : isLoading ? 'Processing...' : 'Approve'}
                  </button>
                  <button
                    disabled={a.status === 'rejected' || isLoading}
                    onClick={() => setStatus(a, 'rejected')}
                    className={`text-[11px] px-3.5 py-1.5 rounded-full font-semibold transition-all border cursor-pointer ${
                      a.status === 'rejected'
                        ? 'border-red-200 text-red-400 cursor-not-allowed opacity-60'
                        : isLoading
                          ? 'border-gray-200 text-gray-400 cursor-wait'
                          : 'border-red-300 text-red-600 hover:bg-red-50 active:scale-95 shadow-sm'
                    }`}
                  >
                    {a.status === 'rejected' ? '✗ Rejected' : 'Reject'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
};

const FieldInput = ({ fieldKey, label, value, onChange, textarea, placeholder }) => {
  const { toast } = useToast();
  const fileInputRef = useRef(null);
  const isImageField = fieldKey
    ? ['image', 'photo_url', 'logo', 'thumbnail'].includes(fieldKey)
    : label.toLowerCase().includes('image') ||
      label.toLowerCase().includes('photo') ||
      label.toLowerCase().includes('logo') ||
      label.toLowerCase().includes('thumbnail');

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 15 * 1024 * 1024) {
      toast({
        title: 'File too large',
        description: 'Please select an image under 15MB.',
        variant: 'destructive',
      });
      return;
    }
    try {
      const compressed = await compressImageToDataUrl(file);
      onChange(compressed);
    } catch {
      toast({
        title: 'Upload failed',
        description: 'Could not read image file.',
        variant: 'destructive',
      });
    } finally {
      e.target.value = '';
    }
  };

  const isBase64 = typeof value === 'string' && value.startsWith('data:image');

  return (
    <div className="block">
      <div className="eyebrow text-[#1e3a2a]/60 mb-1.5 flex justify-between items-center">
        <span>{label}</span>
      </div>
      {textarea ? (
        <textarea
          rows={3}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className="w-full px-3 py-2 rounded-lg bg-white/60 border border-[#1e3a2a]/15 text-[14px] text-[#1e3a2a] focus:outline-none focus:ring-2 focus:ring-[#1e3a2a]/25"
        />
      ) : (
        <div className="space-y-2">
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              value={isBase64 ? '[Embedded Image Uploaded]' : value}
              onChange={(e) => onChange(e.target.value)}
              placeholder={placeholder}
              disabled={isBase64}
              className="w-full h-10 px-3 rounded-lg bg-white/60 border border-[#1e3a2a]/15 text-[14px] text-[#1e3a2a] focus:outline-none focus:ring-2 focus:ring-[#1e3a2a]/25 disabled:bg-[#1e3a2a]/5 disabled:text-[#1e3a2a]/60"
            />

            {isImageField && (
              <>
                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={handleFileChange}
                  accept="image/*"
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (isBase64 || value) {
                      onChange('');
                    } else {
                      fileInputRef.current?.click();
                    }
                  }}
                  className={`px-4 h-10 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all border shrink-0 cursor-pointer ${
                    isBase64 || value
                      ? 'bg-red-50 text-red-600 border-red-200 hover:bg-red-100'
                      : 'bg-[#1e3a2a] text-[#efe6cf] border-[#1e3a2a] hover:bg-[#284d3a]'
                  }`}
                >
                  {isBase64 || value ? 'Clear Image' : 'Upload File'}
                </button>
              </>
            )}
          </div>

          {isImageField && value && (
            <div className="flex items-center gap-3 p-2 bg-white/40 border border-[#1e3a2a]/5 rounded-xl">
              <img
                src={value}
                alt="Preview"
                className="w-16 h-16 rounded-lg object-cover border border-[#1e3a2a]/15"
                onError={(e) => {
                  e.target.style.display = 'none';
                }}
              />
              <div className="text-xs text-[#1e3a2a]/70">
                <span className="font-semibold block text-[#1e3a2a]">Image Preview</span>
                {isBase64 ? 'Compressed & ready for cloud sync' : 'Linked image URL'}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

const QueriesAdmin = () => {
  const [queries, setQueries] = useState([]);
  const [privateContacts, setPrivateContacts] = useState({});
  const [loading, setLoading] = useState(true);
  const [filterStatus, setFilterStatus] = useState('all');
  const [replies, setReplies] = useState({});
  const [savingId, setSavingId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const { toast } = useToast();

  useEffect(() => {
    const unsub = subscribePublicQueries((rows) => {
      setQueries(rows);
      setLoading(false);
      setReplies((prev) => {
        const next = { ...prev };
        rows.forEach((q) => {
          if (next[q.id] === undefined) next[q.id] = q.reply || '';
        });
        return next;
      });
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    queries.forEach((q) => {
      if (privateContacts[q.id] === undefined) {
        getQueryPrivateContact(q.id).then((priv) => {
          setPrivateContacts((prev) => ({
            ...prev,
            [q.id]: priv || null,
          }));
        });
      }
    });
  }, [queries, privateContacts]);

  const handleReplyChange = (id, text) => {
    setReplies((prev) => ({ ...prev, [id]: text }));
  };

  const handleUpdate = async (queryItem, status) => {
    setSavingId(queryItem.id);
    try {
      const privEmail = privateContacts[queryItem.id]?.email;
      await replyToQuery(queryItem, replies[queryItem.id] || '', status, privEmail);
      toast({
        title: 'Query Updated & Message Sent',
        description: `Status updated to ${status.replace('_', ' ')} and a notification was sent to the student.`,
      });
    } catch (err) {
      toast({
        title: 'Update failed',
        description: err?.message || 'Could not update query',
        variant: 'destructive',
      });
    } finally {
      setSavingId(null);
    }
  };

  const handleDelete = async (id) => {
    try {
      await deleteQuery(id);
      toast({ title: 'Query deleted' });
      setDeletingId(null);
    } catch (err) {
      toast({
        title: 'Delete failed',
        description: err?.message || 'Could not delete query',
        variant: 'destructive',
      });
    }
  };

  const filtered = queries.filter((q) => {
    if (filterStatus === 'all') return true;
    return q.status === filterStatus;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-[#efe6cf] p-6 rounded-2xl border border-[#1e3a2a]/10">
        <div>
          <h2 className="font-serif-display text-2xl text-[#1e3a2a]">Student Queries & Activity Reports</h2>
          <p className="text-xs text-[#1e3a2a]/70 mt-1">
            Review student questions and incident reports submitted from activities, and post coordinator replies.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          {['all', 'pending', 'in_progress', 'resolved'].map((st) => (
            <button
              key={st}
              onClick={() => setFilterStatus(st)}
              className={`px-3 py-1.5 rounded-full text-xs font-medium capitalize border transition-all cursor-pointer ${
                filterStatus === st
                  ? 'bg-[#1e3a2a] text-[#efe6cf] border-[#1e3a2a]'
                  : 'bg-white/70 text-[#1e3a2a] border-[#1e3a2a]/15 hover:bg-white'
              }`}
            >
              {st.replace('_', ' ')}
            </button>
          ))}
        </div>
      </div>

      {loading && <div className="text-center py-10 text-xs text-[#1e3a2a]/50">Loading queries…</div>}

      {!loading && filtered.length === 0 && (
        <div className="text-center py-12 bg-[#efe6cf]/50 rounded-2xl border border-[#1e3a2a]/10 text-sm text-[#1e3a2a]/60">
          No queries matching this filter.
        </div>
      )}

      <div className="space-y-4">
        {filtered.map((q) => {
          const priv = privateContacts[q.id];
          const coords = priv?.coordinates || q.coordinates;
          return (
            <div key={q.id} className="bg-[#efe6cf] rounded-2xl border border-[#1e3a2a]/15 p-6 space-y-4 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-3 py-1 rounded-full text-xs font-semibold bg-[#1e3a2a] text-[#efe6cf]">
                    {q.activity_title}
                  </span>
                  <span className="text-xs text-[#1e3a2a]/65 font-medium">{q.query_type}</span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                      q.urgency === 'critical' || q.urgency === 'high'
                        ? 'bg-[#e89670] text-white'
                        : 'bg-gray-200 text-gray-800'
                    }`}
                  >
                    {q.urgency}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span
                    className={`px-3 py-1 rounded-full text-xs font-semibold capitalize ${
                      q.status === 'resolved'
                        ? 'bg-green-100 text-green-800'
                        : q.status === 'in_progress'
                          ? 'bg-orange-100 text-orange-800'
                          : 'bg-yellow-100 text-yellow-800'
                    }`}
                  >
                    {q.status.replace('_', ' ')}
                  </span>
                  {deletingId === q.id ? (
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => handleDelete(q.id)}
                        className="px-2.5 py-1 bg-red-600 text-white rounded-full text-[11px] font-semibold cursor-pointer"
                      >
                        Confirm
                      </button>
                      <button
                        onClick={() => setDeletingId(null)}
                        className="px-2 py-1 bg-white border border-[#1e3a2a]/20 rounded-full text-[11px] cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => setDeletingId(q.id)}
                      className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                      title="Delete query"
                    >
                      <Trash2 size={15} />
                    </button>
                  )}
                </div>
              </div>

              <div>
                <h3 className="font-serif-display text-xl text-[#1e3a2a]">{q.subject}</h3>
                <p className="text-sm text-[#1e3a2a]/80 mt-1.5 whitespace-pre-line leading-relaxed">
                  {q.description}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs text-[#1e3a2a]/70 bg-white/50 p-3 rounded-xl border border-[#1e3a2a]/10">
                <div>
                  <strong>By:</strong> {q.name} ({priv?.email || q.email || 'Verified member'})
                </div>
                <div>
                  <strong>Phone:</strong> {priv?.phone || q.phone || '—'}
                </div>
                <div>
                  <strong>Location:</strong> {q.location || 'PSG Tech Campus'}
                  {coords?.lat != null && coords?.lng != null && (
                    <a
                      href={`https://www.google.com/maps/search/?api=1&query=${coords.lat},${coords.lng}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="ml-2 inline-flex items-center gap-1 text-[#e89670] hover:underline font-semibold"
                    >
                      GPS Pin <ExternalLink size={10} />
                    </a>
                  )}
                </div>
              </div>

              <div className="pt-2 border-t border-[#1e3a2a]/10 space-y-2">
                <label className="text-xs font-semibold uppercase tracking-wider text-[#1e3a2a]/70 block">
                  Official AWC Response / Update to Student:
                </label>
                <textarea
                  rows={2}
                  value={replies[q.id] || ''}
                  onChange={(e) => handleReplyChange(q.id, e.target.value)}
                  placeholder="Type reply to address query, explain schedule, or update rescue status..."
                  className="w-full p-3 rounded-xl bg-white border border-[#1e3a2a]/20 text-xs text-[#1e3a2a] focus:outline-none focus:ring-1 focus:ring-[#1e3a2a]"
                />
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <span className="text-[11px] text-[#1e3a2a]/55">
                    {q.replied_at ? `Last updated: ${new Date(q.replied_at).toLocaleString()}` : 'Not yet responded'}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      disabled={savingId === q.id}
                      onClick={() => handleUpdate(q, 'in_progress')}
                      className="px-3.5 py-1.5 rounded-full text-xs font-medium border border-[#1e3a2a]/25 text-[#1e3a2a] hover:bg-[#1e3a2a]/10 transition-colors cursor-pointer"
                    >
                      Mark In Progress
                    </button>
                    <button
                      disabled={savingId === q.id}
                      onClick={() => handleUpdate(q, 'resolved')}
                      className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-semibold bg-[#1e3a2a] text-[#efe6cf] hover:bg-[#284d3a] transition-colors cursor-pointer"
                    >
                      <CheckCircle2 size={13} /> {savingId === q.id ? 'Saving…' : 'Save & Message Student'}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

const EventRegistrationsAdmin = ({ onOpenEmailSetup }) => {
  const [registrations, setRegistrations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filterEvent, setFilterEvent] = useState('All');
  const [deletingId, setDeletingId] = useState(null);
  const [remindingId, setRemindingId] = useState(null);
  const [bulkMessage, setBulkMessage] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [emailStatus, setEmailStatus] = useState(null);
  const { toast } = useToast();

  useEffect(() => {
    const unsub = subscribeAllRegistrations((rows) => {
      setRegistrations(rows);
      setLoading(false);
    });
    getAdminEmailStatus()
      .then((st) => setEmailStatus(st))
      .catch(() => {});
    return () => unsub();
  }, []);

  const handleStatusChange = async (reg, newStatus) => {
    try {
      await updateRegistrationStatus(reg, newStatus);
      toast({
        title: 'Registration Updated & Student Notified',
        description: `Status set to ${newStatus} and a message was sent to ${reg.name}.`,
      });
    } catch (err) {
      toast({
        title: 'Failed to update registration',
        description: err?.message || 'Try again',
        variant: 'destructive',
      });
    }
  };

  const handleDelete = async (id) => {
    try {
      await deleteRegistration(id);
      toast({ title: 'Registration removed' });
      setDeletingId(null);
    } catch (err) {
      toast({
        title: 'Failed to delete registration',
        description: err?.message || 'Try again',
        variant: 'destructive',
      });
    }
  };

  const handleRemindOne = async (reg) => {
    setRemindingId(reg.id);
    try {
      const res = await sendRegistrationReminder(reg.id, bulkMessage.trim());
      if (res.smtp_delivered) {
        toast({
          title: 'Reminder Sent to Gmail!',
          description: `Real Gmail reminder delivered to ${res.to} (and saved to Dashboard Inbox).`,
        });
      } else {
        toast({
          title: res.smtp_configured ? 'Gmail Delivery Failed — Saved to Inbox' : 'Saved to Website Inbox Only',
          description:
            res.smtp_error ||
            `Saved to ${reg.name}'s website Inbox. Connect Club Gmail in Email & Password to send directly to ${reg.email}.`,
          variant: res.smtp_configured ? 'destructive' : 'default',
        });
      }
    } catch (err) {
      toast({
        title: 'Reminder failed',
        description: err?.message || 'Could not send reminder.',
        variant: 'destructive',
      });
    } finally {
      setRemindingId(null);
    }
  };

  const handleBulkRemind = async () => {
    setBulkBusy(true);
    try {
      const res = await sendEventBulkReminder({
        event_title: filterEvent,
        message: bulkMessage.trim(),
      });
      if (res.emails_delivered > 0) {
        toast({
          title: `Sent ${res.emails_delivered} Gmail Reminder(s)!`,
          description: `Real Gmail reminders emailed to ${res.emails_delivered}/${res.total} confirmed student(s).`,
        });
      } else {
        toast({
          title: res.smtp_configured ? 'Gmail Delivery Issue — Saved to Inbox' : `Saved ${res.total} Website Inbox Reminder(s)`,
          description:
            res.smtp_error ||
            'Saved in students’ Website Dashboard Inbox. Connect Club Gmail in Email & Password to deliver to real Gmail.',
          variant: res.smtp_configured ? 'destructive' : 'default',
        });
      }
      setBulkMessage('');
    } catch (err) {
      toast({
        title: 'Could not send reminders',
        description: err?.message || 'Try again',
        variant: 'destructive',
      });
    } finally {
      setBulkBusy(false);
    }
  };

  const uniqueEvents = Array.from(new Set(registrations.map((r) => r.event_title)));

  const filtered =
    filterEvent === 'All'
      ? registrations
      : registrations.filter((r) => r.event_title === filterEvent);

  const confirmedFilteredCount = filtered.filter((r) => r.status !== 'cancelled').length;
  const isReminded = (r) =>
    Boolean(r?.reminder_sent_at || r?.auto_reminder_sent_at || (Number(r?.reminder_count) || 0) > 0);
  const pendingReminderCount = filtered.filter(
    (r) => r.status !== 'cancelled' && !isReminded(r)
  ).length;

  return (
    <div className="space-y-6">
      {emailStatus && !emailStatus.configured && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-300 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-amber-950 leading-relaxed">
            <strong>Club Gmail is not connected yet:</strong> Reminders right now appear only inside the website Dashboard Inbox. Connect your Gmail + 16-char Google App Password to deliver reminders directly to students&apos; real Gmail inboxes.
          </div>
          {onOpenEmailSetup && (
            <button
              type="button"
              onClick={onOpenEmailSetup}
              className="px-4 py-2 rounded-full bg-[#1e3a2a] text-[#efe6cf] text-xs font-semibold hover:bg-[#284d3a] transition-colors shrink-0 cursor-pointer self-start sm:self-auto"
            >
              Connect Gmail Now →
            </button>
          )}
        </div>
      )}

      {emailStatus?.configured && (
        <div className="px-4 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex flex-wrap items-center justify-between gap-2">
          <span>
            <strong>Real Gmail Delivery Active:</strong> Reminders email directly from{' '}
            <span className="font-mono font-semibold">{emailStatus.senderEmail}</span>
          </span>
          {onOpenEmailSetup && (
            <button
              type="button"
              onClick={onOpenEmailSetup}
              className="text-[11px] font-semibold underline hover:text-emerald-700 cursor-pointer"
            >
              Manage Gmail Settings
            </button>
          )}
        </div>
      )}

      <div className="bg-[#efe6cf] p-6 rounded-2xl border border-[#1e3a2a]/10 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="font-serif-display text-2xl text-[#1e3a2a]">Event-Specific Registrations</h2>
            <p className="text-xs text-[#1e3a2a]/70 mt-1">
              One-time reminders go automatically on the night before the event (from 6:00 PM IST), strictly to confirmed registered students.
            </p>
          </div>
          <div>
            <select
              value={filterEvent}
              onChange={(e) => setFilterEvent(e.target.value)}
              className="px-3.5 py-2 rounded-xl bg-white/80 border border-[#1e3a2a]/20 text-xs font-medium text-[#1e3a2a] focus:outline-none"
            >
              <option value="All">All Events ({registrations.length})</option>
              {uniqueEvents.map((ev) => (
                <option key={ev} value={ev}>
                  {ev}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Bulk Gmail Event Reminder Bar */}
        {confirmedFilteredCount > 0 && (
          <div className="pt-4 border-t border-[#1e3a2a]/10 flex flex-col md:flex-row gap-3 items-stretch md:items-center">
            <input
              type="text"
              maxLength={400}
              value={bulkMessage}
              onChange={(e) => setBulkMessage(e.target.value)}
              disabled={pendingReminderCount === 0}
              placeholder={
                pendingReminderCount === 0
                  ? 'All registered students have already received their 1-time reminder'
                  : 'Optional reminder note (e.g. Report at Main Block Gate by 5:50 AM with College ID)…'
              }
              className="flex-1 h-10 px-3.5 rounded-xl bg-white/90 border border-[#1e3a2a]/20 text-xs text-[#1e3a2a] disabled:opacity-60 focus:outline-none focus:ring-1 focus:ring-[#1e3a2a]"
            />
            <button
              type="button"
              disabled={bulkBusy || pendingReminderCount === 0}
              onClick={handleBulkRemind}
              className="inline-flex items-center justify-center gap-2 px-5 h-10 rounded-full bg-[#1e3a2a] hover:bg-[#284d3a] disabled:opacity-55 text-[#efe6cf] text-xs font-semibold transition-colors shrink-0 cursor-pointer"
            >
              <Bell size={14} />
              {bulkBusy
                ? 'Sending Reminders…'
                : pendingReminderCount === 0
                  ? '✓ One-Time Reminder Sent to All'
                  : `Send 1-Time Reminder (${pendingReminderCount} Student${pendingReminderCount > 1 ? 's' : ''})`}
            </button>
          </div>
        )}
      </div>

      {loading && <div className="text-center py-10 text-xs text-[#1e3a2a]/50">Loading registrations…</div>}

      {!loading && filtered.length === 0 && (
        <div className="text-center py-12 bg-[#efe6cf]/50 rounded-2xl border border-[#1e3a2a]/10 text-sm text-[#1e3a2a]/60">
          No registrations recorded for this event yet.
        </div>
      )}

      <div className="space-y-4">
        {filtered.map((reg) => (
          <div key={reg.id} className="bg-[#efe6cf] rounded-2xl border border-[#1e3a2a]/15 p-6 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1e3a2a]/10 pb-3">
              <div>
                <span className="text-xs font-bold uppercase tracking-wider text-[#e89670]">{reg.event_title}</span>
                <div className="font-serif-display text-xl text-[#1e3a2a]">{reg.name}</div>
                <div className="text-xs text-[#1e3a2a]/70">
                  {reg.department} · {reg.year} · Reg No:{' '}
                  <span className="font-mono font-semibold">{reg.register_no || '—'}</span>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {reg.status !== 'cancelled' && (
                  isReminded(reg) ? (
                    <span
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-900 border border-emerald-200"
                      title="One-time reminder already delivered"
                    >
                      <CheckCircle2 size={13} /> Reminder Sent (1/1)
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={remindingId === reg.id}
                      onClick={() => handleRemindOne(reg)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-[#e89670] hover:bg-[#d8825c] disabled:opacity-60 text-[#1e3a2a] transition-colors cursor-pointer"
                      title="Send 1-time reminder to this registered student"
                    >
                      <Bell size={13} />
                      {remindingId === reg.id ? 'Sending…' : 'Send Reminder'}
                    </button>
                  )
                )}
                <select
                  value={reg.status || 'confirmed'}
                  onChange={(e) => handleStatusChange(reg, e.target.value)}
                  className="px-3 py-1.5 rounded-full text-xs font-semibold bg-[#1e3a2a] text-[#efe6cf] uppercase cursor-pointer focus:outline-none"
                >
                  <option value="confirmed">CONFIRMED</option>
                  <option value="cancelled">CANCELLED</option>
                </select>
                {deletingId === reg.id ? (
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => handleDelete(reg.id)}
                      className="px-2.5 py-1 bg-red-600 text-white rounded-full text-[11px] font-semibold cursor-pointer"
                    >
                      Confirm
                    </button>
                    <button
                      onClick={() => setDeletingId(null)}
                      className="px-2 py-1 bg-white border border-[#1e3a2a]/20 rounded-full text-[11px] cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    onClick={() => setDeletingId(reg.id)}
                    className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                    title="Remove registration"
                  >
                    <Trash2 size={15} />
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs bg-white/60 p-3.5 rounded-xl border border-[#1e3a2a]/10 text-[#1e3a2a]">
              <div>
                <strong>Email:</strong> {reg.email}
              </div>
              <div>
                <strong>Phone:</strong> {reg.phone || '—'}
              </div>
              <div>
                <strong>Registered:</strong>{' '}
                {reg.created_at ? new Date(reg.created_at).toLocaleDateString() : 'Recent'}
                {reg.confirmation_smtp ? (
                  <span className="ml-2 inline-block px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-900 text-[10px] font-semibold">
                    ✓ Emailed to Gmail
                  </span>
                ) : (
                  <span className="ml-2 inline-block px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[10px] font-semibold" title={reg.confirmation_smtp_error || 'Saved in Dashboard Inbox'}>
                    Inbox Only
                  </span>
                )}
                {reg.reminder_sent_at && (
                  <span className="ml-2 inline-block px-2 py-0.5 rounded-full bg-[#1e3a2a]/10 text-[#1e3a2a] text-[10px] font-semibold">
                    Reminded {new Date(reg.reminder_sent_at).toLocaleDateString()}
                  </span>
                )}
              </div>
            </div>

            {reg.answers && Object.keys(reg.answers).length > 0 && (
              <div className="bg-[#e8dfc4]/60 p-4 rounded-xl border border-[#1e3a2a]/10 text-xs space-y-1.5">
                <div className="font-bold text-[#1e3a2a] text-[11.5px] uppercase tracking-wider pb-1">
                  Event-Specific Questionnaire Responses:
                </div>
                {Object.entries(reg.answers).map(([key, val]) => (
                  <div key={key} className="flex flex-wrap gap-2 text-[#1e3a2a]">
                    <span className="font-semibold capitalize text-[#1e3a2a]/70">{key.replace(/_/g, ' ')}:</span>
                    <span>{Array.isArray(val) ? val.join(', ') : String(val)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};

const RegisteredStudentsAdmin = () => {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [deletingId, setDeletingId] = useState(null);
  const { toast } = useToast();

  useEffect(() => {
    const unsub = subscribeAllUsers((rows) => {
      setUsers(rows);
      setLoading(false);
    });
    return () => unsub();
  }, []);

  const handleDeleteUser = async (id, name) => {
    try {
      await deleteUserProfile(id);
      toast({
        title: 'Student Removed',
        description: `${name} has been removed from registered profiles.`,
      });
      setDeletingId(null);
    } catch (err) {
      toast({
        title: 'Error',
        description: err?.message || 'Could not remove student account',
        variant: 'destructive',
      });
    }
  };

  const filtered = users.filter((u) => {
    const q = search.toLowerCase();
    return (
      (u.name && u.name.toLowerCase().includes(q)) ||
      (u.register_no && u.register_no.toLowerCase().includes(q)) ||
      (u.department && u.department.toLowerCase().includes(q)) ||
      (u.email && u.email.toLowerCase().includes(q))
    );
  });

  return (
    <div className="space-y-6">
      <div className="bg-[#efe6cf] p-6 rounded-2xl border border-[#1e3a2a]/10 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="font-serif-display text-2xl text-[#1e3a2a]">Registered Student Members</h2>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-[#1e3a2a] text-[#efe6cf]">
              {users.length} Members
            </span>
          </div>
          <p className="text-xs text-[#1e3a2a]/70 mt-1">
            Live directory of students registered across campus computers and phones.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#1e3a2a]/40" />
            <input
              type="text"
              placeholder="Search name, roll no, dept…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9 pr-3.5 py-2 rounded-xl bg-white/80 border border-[#1e3a2a]/20 text-xs text-[#1e3a2a] placeholder-[#1e3a2a]/40 focus:outline-none focus:ring-2 focus:ring-[#1e3a2a]/20 w-64"
            />
          </div>
        </div>
      </div>

      {loading && <div className="text-center py-12 text-xs text-[#1e3a2a]/50">Loading student profiles…</div>}

      {!loading && filtered.length === 0 && (
        <div className="text-center py-12 bg-[#efe6cf]/50 rounded-2xl border border-[#1e3a2a]/10 text-sm text-[#1e3a2a]/60">
          {search ? `No student accounts matched "${search}".` : 'No registered students found yet.'}
        </div>
      )}

      <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filtered.map((st) => (
          <div
            key={st.id}
            className="bg-[#efe6cf] rounded-2xl border border-[#1e3a2a]/15 p-5 shadow-sm flex flex-col justify-between hover:shadow-md transition-all"
          >
            <div>
              <div className="flex items-start justify-between gap-2 border-b border-[#1e3a2a]/10 pb-3 mb-3">
                <div>
                  <h3 className="font-serif-display text-lg text-[#1e3a2a] leading-tight">{st.name}</h3>
                  <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                    <span className="px-2 py-0.5 bg-[#1e3a2a] text-[#efe6cf] font-mono text-[11px] font-bold rounded-md">
                      {st.register_no || 'PSG TECH'}
                    </span>
                    <span className="text-[11px] text-[#1e3a2a]/60 font-medium">{st.year || 'Member'}</span>
                  </div>
                </div>
                <div className="shrink-0">
                  <span className="px-2 py-0.5 rounded-full text-[10px] uppercase font-semibold bg-[#e89670]/20 text-[#c46f4a]">
                    {st.role || 'Volunteer'}
                  </span>
                </div>
              </div>

              <div className="space-y-1.5 text-xs text-[#1e3a2a]/80">
                <div className="flex items-center gap-2">
                  <span className="text-[#1e3a2a]/50 font-semibold w-12">Dept:</span>
                  <span className="font-medium truncate" title={st.department}>
                    {st.department}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[#1e3a2a]/50 font-semibold w-12">Email:</span>
                  <span className="truncate" title={st.email}>
                    {st.email}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[#1e3a2a]/50 font-semibold w-12">Phone:</span>
                  <span>{st.phone || '—'}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[#1e3a2a]/50 font-semibold w-12">Joined:</span>
                  <span className="text-[11px] text-[#1e3a2a]/60">
                    {st.created_at ? new Date(st.created_at).toLocaleDateString() : 'Active Member'}
                  </span>
                </div>
              </div>
            </div>

            <div className="mt-4 pt-3 border-t border-[#1e3a2a]/10 flex items-center justify-between">
              <span className="text-[10px] text-[#1e3a2a]/40 font-mono">UID: {st.id.slice(0, 10)}…</span>
              {deletingId === st.id ? (
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] text-red-600 font-semibold">Confirm?</span>
                  <button
                    onClick={() => handleDeleteUser(st.id, st.name)}
                    className="px-2.5 py-1 bg-red-600 text-white rounded-lg text-xs font-semibold hover:bg-red-700 cursor-pointer"
                  >
                    Yes
                  </button>
                  <button
                    onClick={() => setDeletingId(null)}
                    className="px-2 py-1 bg-white border border-[#1e3a2a]/20 text-[#1e3a2a] rounded-lg text-xs cursor-pointer"
                  >
                    No
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => setDeletingId(st.id)}
                  className="inline-flex items-center gap-1 text-xs text-red-600 hover:text-red-700 p-1.5 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                  title="Remove student member"
                >
                  <Trash2 size={13} /> Remove
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

const AdminAccountSettings = ({ user }) => {
  const { changeAdminEmail, changeAdminPassword } = useAuth();
  const { toast } = useToast();

  // Change Email state
  const [newEmail, setNewEmail] = useState('');
  const [emailCurrPassword, setEmailCurrPassword] = useState('');
  const [showEmailPass, setShowEmailPass] = useState(false);
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailError, setEmailError] = useState('');
  const [emailSuccess, setEmailSuccess] = useState('');

  // Change Password state
  const [currPassword, setCurrPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassFields, setShowPassFields] = useState(false);
  const [passBusy, setPassBusy] = useState(false);
  const [passError, setPassError] = useState('');
  const [passSuccess, setPassSuccess] = useState('');

  // Real Gmail / SMTP Delivery status, direct setup & test state
  const [smtpStatus, setSmtpStatus] = useState(null);
  const [senderGmail, setSenderGmail] = useState('');
  const [appPassword, setAppPassword] = useState('');
  const [showAppPass, setShowAppPass] = useState(false);
  const [showAdvancedSmtp, setShowAdvancedSmtp] = useState(false);
  const [smtpHost, setSmtpHost] = useState('smtp.gmail.com');
  const [smtpPort, setSmtpPort] = useState('465');
  const [testRecipient, setTestRecipient] = useState('');
  const [connectBusy, setConnectBusy] = useState(false);
  const [connectResult, setConnectResult] = useState(null);
  const [testBusy, setTestBusy] = useState(false);
  const [testResult, setTestResult] = useState(null);

  useEffect(() => {
    let active = true;
    getAdminEmailStatus()
      .then((res) => {
        if (!active) return;
        setSmtpStatus(res);
        if (res.senderEmail) {
          setSenderGmail(res.senderEmail);
          setTestRecipient((prev) => prev || res.senderEmail);
        }
        if (res.host) setSmtpHost(res.host);
        if (res.port) setSmtpPort(String(res.port));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const handleConnectGmail = async (e) => {
    e.preventDefault();
    setConnectResult(null);
    setConnectBusy(true);
    try {
      const res = await saveAdminEmailSettings({
        smtp_user: senderGmail.trim(),
        smtp_pass: appPassword.trim(),
        smtp_host: smtpHost.trim() || 'smtp.gmail.com',
        smtp_port: Number(smtpPort) || 465,
        test_to: (testRecipient || senderGmail).trim(),
      });
      setSmtpStatus({
        configured: true,
        source: res.source,
        host: res.host,
        port: res.port,
        secure: res.port === 465,
        senderEmail: res.senderEmail,
        updatedAt: res.updatedAt,
      });
      setAppPassword('');
      setConnectResult({
        ok: true,
        message: `Connected ${res.senderEmail}! Live verification email sent to ${res.testedTo}.`,
      });
      toast({
        title: 'Club Gmail Connected & Verified!',
        description: `Test email sent to ${res.testedTo}. Event reminders and alerts will now go directly to student Gmail.`,
      });
    } catch (err) {
      setConnectResult({
        ok: false,
        message: err?.message || 'Could not connect Gmail SMTP.',
      });
    } finally {
      setConnectBusy(false);
    }
  };

  const handleDisconnectGmail = async () => {
    setConnectBusy(true);
    setConnectResult(null);
    try {
      const res = await disconnectAdminEmailSettings();
      setSmtpStatus(res);
      setAppPassword('');
      toast({ title: 'Disconnected saved Club Gmail settings.' });
    } catch (err) {
      toast({
        title: 'Error',
        description: err?.message || 'Could not clear settings.',
        variant: 'destructive',
      });
    } finally {
      setConnectBusy(false);
    }
  };

  const handleSendTestEmail = async (e) => {
    e.preventDefault();
    setTestResult(null);
    setTestBusy(true);
    try {
      const res = await apiFetch('/admin/email-test', {
        method: 'POST',
        body: JSON.stringify({ to_email: testRecipient || senderGmail || user?.email }),
      });
      setTestResult({
        ok: true,
        message: `Real test email delivered to ${res.to}! Check the Gmail inbox (and Spam/Promotions folder).`,
      });
      toast({
        title: 'Test Email Delivered!',
        description: `Sent to ${res.to}`,
      });
    } catch (err) {
      setTestResult({
        ok: false,
        message: err?.message || 'Could not deliver test email.',
      });
    } finally {
      setTestBusy(false);
    }
  };

  const handleEmailSubmit = async (e) => {
    e.preventDefault();
    setEmailError('');
    setEmailSuccess('');
    setEmailBusy(true);
    try {
      const res = await changeAdminEmail(newEmail, emailCurrPassword);
      setNewEmail('');
      setEmailCurrPassword('');
      setEmailSuccess(`Admin email updated to ${res.newEmail}. Use this email next time you sign in.`);
      toast({
        title: 'Admin Email Updated!',
        description: `You can now sign in with ${res.newEmail}.`,
      });
    } catch (err) {
      setEmailError(err?.message || 'Could not update email address.');
    } finally {
      setEmailBusy(false);
    }
  };

  const handlePasswordSubmit = async (e) => {
    e.preventDefault();
    setPassError('');
    setPassSuccess('');

    if (newPassword.length < 6) {
      setPassError('New password must be at least 6 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPassError('New password and confirmation do not match.');
      return;
    }

    setPassBusy(true);
    try {
      await changeAdminPassword(currPassword, newPassword);
      setCurrPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPassSuccess('Password updated! Use your new password next time you sign in.');
      toast({
        title: 'Admin Password Updated',
        description: 'Your new password is active immediately across all devices.',
      });
    } catch (err) {
      setPassError(err?.message || 'Could not update password.');
    } finally {
      setPassBusy(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto grid md:grid-cols-2 gap-6">
      {/* Change Email ID */}
      <form
        onSubmit={handleEmailSubmit}
        className="bg-[#efe6cf] rounded-2xl border border-[#1e3a2a]/15 p-6 space-y-4 shadow-sm"
      >
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-[#1e3a2a] text-[#efe6cf] flex items-center justify-center shrink-0">
            <Mail size={18} />
          </div>
          <div>
            <h2 className="font-serif-display text-xl text-[#1e3a2a]">Change Admin Email ID</h2>
            <p className="text-xs text-[#1e3a2a]/65">Current: <span className="font-mono font-semibold">{user.email}</span></p>
          </div>
        </div>

        <div>
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#1e3a2a]/70 mb-1">
            New Email Address *
          </label>
          <input
            required
            type="email"
            placeholder="new-admin@psgtech.ac.in"
            value={newEmail}
            onChange={(e) => setNewEmail(e.target.value)}
            className="w-full h-10 px-3 rounded-xl bg-white border border-[#1e3a2a]/20 text-sm text-[#1e3a2a] focus:outline-none focus:ring-1 focus:ring-[#1e3a2a]"
          />
        </div>

        <div>
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#1e3a2a]/70 mb-1">
            Current Password *
          </label>
          <div className="relative">
            <input
              required
              type={showEmailPass ? 'text' : 'password'}
              placeholder="Confirm current password"
              value={emailCurrPassword}
              onChange={(e) => setEmailCurrPassword(e.target.value)}
              className="w-full h-10 pl-3 pr-10 rounded-xl bg-white border border-[#1e3a2a]/20 text-sm text-[#1e3a2a] focus:outline-none focus:ring-1 focus:ring-[#1e3a2a]"
            />
            <button
              type="button"
              onClick={() => setShowEmailPass((v) => !v)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-[#1e3a2a]/50 hover:text-[#1e3a2a] cursor-pointer"
              aria-label="Toggle password visibility"
            >
              {showEmailPass ? <EyeOff size={15} /> : <Eye size={15} />}
            </button>
          </div>
        </div>

        {emailError && (
          <div className="p-3 rounded-xl bg-red-100/80 border border-red-300 text-red-800 text-xs">
            {emailError}
          </div>
        )}

        {emailSuccess && (
          <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-950 text-xs">
            {emailSuccess}
          </div>
        )}

        <button
          type="submit"
          disabled={emailBusy}
          className="w-full inline-flex items-center justify-center gap-2 bg-[#1e3a2a] hover:bg-[#284d3a] disabled:opacity-60 text-[#efe6cf] px-5 py-2.5 rounded-full text-xs font-semibold transition-colors cursor-pointer"
        >
          <Save size={14} /> {emailBusy ? 'Updating Email…' : 'Update Email ID'}
        </button>
      </form>

      {/* Change Password */}
      <form
        onSubmit={handlePasswordSubmit}
        className="bg-[#efe6cf] rounded-2xl border border-[#1e3a2a]/15 p-6 space-y-4 shadow-sm"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-[#e89670]/30 text-[#1e3a2a] flex items-center justify-center shrink-0">
              <Lock size={18} />
            </div>
            <div>
              <h2 className="font-serif-display text-xl text-[#1e3a2a]">Change Admin Password</h2>
              <p className="text-xs text-[#1e3a2a]/65">Minimum 6 characters</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowPassFields((v) => !v)}
            className="text-[11px] font-semibold text-[#1e3a2a]/70 hover:text-[#1e3a2a] inline-flex items-center gap-1 cursor-pointer"
          >
            {showPassFields ? <EyeOff size={14} /> : <Eye size={14} />}
            {showPassFields ? 'Hide' : 'Show'}
          </button>
        </div>

        <div>
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#1e3a2a]/70 mb-1">
            Current Password *
          </label>
          <input
            required
            type={showPassFields ? 'text' : 'password'}
            placeholder="Enter current password"
            value={currPassword}
            onChange={(e) => setCurrPassword(e.target.value)}
            className="w-full h-10 px-3 rounded-xl bg-white border border-[#1e3a2a]/20 text-sm text-[#1e3a2a] focus:outline-none focus:ring-1 focus:ring-[#1e3a2a]"
          />
        </div>

        <div>
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#1e3a2a]/70 mb-1">
            New Password *
          </label>
          <input
            required
            minLength={6}
            type={showPassFields ? 'text' : 'password'}
            placeholder="At least 6 characters"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className="w-full h-10 px-3 rounded-xl bg-white border border-[#1e3a2a]/20 text-sm text-[#1e3a2a] focus:outline-none focus:ring-1 focus:ring-[#1e3a2a]"
          />
        </div>

        <div>
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#1e3a2a]/70 mb-1">
            Confirm New Password *
          </label>
          <input
            required
            minLength={6}
            type={showPassFields ? 'text' : 'password'}
            placeholder="Re-enter new password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            className="w-full h-10 px-3 rounded-xl bg-white border border-[#1e3a2a]/20 text-sm text-[#1e3a2a] focus:outline-none focus:ring-1 focus:ring-[#1e3a2a]"
          />
        </div>

        {passError && (
          <div className="p-3 rounded-xl bg-red-100/80 border border-red-300 text-red-800 text-xs">
            {passError}
          </div>
        )}

        {passSuccess && (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs">
            {passSuccess}
          </div>
        )}

        <button
          type="submit"
          disabled={passBusy}
          className="w-full inline-flex items-center justify-center gap-2 bg-[#e89670] hover:bg-[#d8825c] disabled:opacity-60 text-[#1e3a2a] px-5 py-2.5 rounded-full text-xs font-semibold transition-colors cursor-pointer"
        >
          <Save size={14} /> {passBusy ? 'Updating…' : 'Save New Password'}
        </button>
      </form>

      {/* Real Gmail Delivery Setup (Direct Admin Config — No Secrets or Firebase Needed) */}
      <div className="md:col-span-2 bg-[#efe6cf] rounded-2xl border border-[#1e3a2a]/15 p-6 space-y-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-[#1e3a2a] text-[#efe6cf] flex items-center justify-center shrink-0">
              <Send size={17} />
            </div>
            <div>
              <h2 className="font-serif-display text-xl text-[#1e3a2a]">Real Gmail Delivery (Student Inbox + Gmail)</h2>
              <p className="text-xs text-[#1e3a2a]/65">
                Connect your Gmail once here to send real emails on Event Registrations, Reminders, Sign Up, Password Resets & Approvals.
              </p>
            </div>
          </div>
          {smtpStatus && (
            <span
              className={`px-3 py-1 rounded-full text-[11px] font-semibold ${
                smtpStatus.configured
                  ? 'bg-emerald-100 text-emerald-900 border border-emerald-300'
                  : 'bg-amber-100 text-amber-900 border border-amber-300'
              }`}
            >
              {smtpStatus.configured
                ? `Connected · ${smtpStatus.senderEmail}`
                : 'Not Connected Yet · Website Inbox Only'}
            </span>
          )}
        </div>

        <div className="grid md:grid-cols-2 gap-4">
          <form onSubmit={handleConnectGmail} className="bg-white/80 rounded-xl border border-[#1e3a2a]/15 p-4 space-y-3">
            <div className="font-semibold text-xs text-[#1e3a2a]">1. Connect Club / Personal Gmail</div>

            <div>
              <label className="block text-[10.5px] font-semibold uppercase tracking-wider text-[#1e3a2a]/70 mb-1">
                Sender Gmail Address *
              </label>
              <input
                required
                type="email"
                placeholder="yourclub@gmail.com"
                value={senderGmail}
                onChange={(e) => setSenderGmail(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-white border border-[#1e3a2a]/20 text-sm text-[#1e3a2a] focus:outline-none focus:ring-1 focus:ring-[#1e3a2a]"
              />
            </div>

            <div>
              <label className="block text-[10.5px] font-semibold uppercase tracking-wider text-[#1e3a2a]/70 mb-1">
                16-Character Google App Password {smtpStatus?.configured ? '(leave blank to keep current)' : '*'}
              </label>
              <div className="relative">
                <input
                  required={!smtpStatus?.configured}
                  type={showAppPass ? 'text' : 'password'}
                  placeholder="abcd efgh ijkl mnop"
                  value={appPassword}
                  onChange={(e) => setAppPassword(e.target.value)}
                  className="w-full h-10 pl-3 pr-10 rounded-xl bg-white border border-[#1e3a2a]/20 text-sm text-[#1e3a2a] focus:outline-none focus:ring-1 focus:ring-[#1e3a2a]"
                />
                <button
                  type="button"
                  onClick={() => setShowAppPass((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#1e3a2a]/50 hover:text-[#1e3a2a] cursor-pointer"
                  aria-label="Toggle App Password visibility"
                >
                  {showAppPass ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowAdvancedSmtp((v) => !v)}
              className="text-[11px] font-semibold text-[#1e3a2a]/65 hover:text-[#1e3a2a] underline cursor-pointer"
            >
              {showAdvancedSmtp ? 'Hide custom SMTP host/port' : 'Using college/custom SMTP? Show host & port'}
            </button>

            {showAdvancedSmtp && (
              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2">
                  <input
                    type="text"
                    placeholder="smtp.gmail.com"
                    value={smtpHost}
                    onChange={(e) => setSmtpHost(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-lg bg-white border border-[#1e3a2a]/20 text-xs text-[#1e3a2a]"
                  />
                </div>
                <input
                  type="number"
                  placeholder="465"
                  value={smtpPort}
                  onChange={(e) => setSmtpPort(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg bg-white border border-[#1e3a2a]/20 text-xs text-[#1e3a2a]"
                />
              </div>
            )}

            {connectResult && (
              <div
                className={`p-3 rounded-xl text-xs border leading-relaxed ${
                  connectResult.ok
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                    : 'bg-red-100/80 border-red-300 text-red-800'
                }`}
              >
                {connectResult.message}
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <button
                type="submit"
                disabled={connectBusy}
                className="flex-1 inline-flex items-center justify-center gap-2 bg-[#1e3a2a] hover:bg-[#284d3a] disabled:opacity-60 text-[#efe6cf] px-4 py-2.5 rounded-full text-xs font-semibold transition-colors cursor-pointer"
              >
                <CheckCircle2 size={14} /> {connectBusy ? 'Verifying & Sending Test…' : 'Verify & Connect Gmail'}
              </button>
              {smtpStatus?.source === 'admin_panel' && (
                <button
                  type="button"
                  disabled={connectBusy}
                  onClick={handleDisconnectGmail}
                  className="px-3.5 py-2.5 rounded-full border border-red-300 text-red-700 hover:bg-red-50 text-xs font-semibold cursor-pointer"
                >
                  Disconnect
                </button>
              )}
            </div>
          </form>

          <form onSubmit={handleSendTestEmail} className="bg-white/80 rounded-xl border border-[#1e3a2a]/15 p-4 space-y-3 flex flex-col justify-between">
            <div className="space-y-2.5">
              <div className="font-semibold text-xs text-[#1e3a2a]">2. Send a Live Test Email to Your Gmail</div>
              <div>
                <label className="block text-[10.5px] font-semibold uppercase tracking-wider text-[#1e3a2a]/70 mb-1">
                  Recipient Gmail Address *
                </label>
                <input
                  required
                  type="email"
                  placeholder="rajamadhangi764@gmail.com"
                  value={testRecipient}
                  onChange={(e) => setTestRecipient(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-white border border-[#1e3a2a]/20 text-sm text-[#1e3a2a] focus:outline-none focus:ring-1 focus:ring-[#1e3a2a]"
                />
              </div>
              <div className="text-[11px] text-[#1e3a2a]/65">
                Tip: Make sure any students registering on the Events page enter their real <span className="font-mono">@gmail.com</span> address so their confirmation and reminder arrive in Gmail.
              </div>
            </div>

            {testResult && (
              <div
                className={`p-3 rounded-xl text-xs border leading-relaxed ${
                  testResult.ok
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                    : 'bg-red-100/80 border-red-300 text-red-800'
                }`}
              >
                {testResult.message}
              </div>
            )}

            <button
              type="submit"
              disabled={testBusy}
              className="w-full inline-flex items-center justify-center gap-2 bg-[#e89670] hover:bg-[#d8825c] disabled:opacity-60 text-[#1e3a2a] px-4 py-2.5 rounded-full text-xs font-semibold transition-colors cursor-pointer"
            >
              <Send size={13} /> {testBusy ? 'Sending Test Email…' : 'Send Test Email to Gmail'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};

const RescuesAdmin = () => {
  const [rescues, setRescues] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedRescue, setSelectedRescue] = useState(null);
  const [rescueReplies, setRescueReplies] = useState({});
  const [savingId, setSavingId] = useState(null);
  const { hasMapsKey } = useMapsConfig();
  const { toast } = useToast();

  useEffect(() => {
    const unsub = subscribeAllRescues((rows) => {
      setRescues(rows);
      setLoading(false);
      setRescueReplies((prev) => {
        const next = { ...prev };
        rows.forEach((r) => {
          if (next[r.id] === undefined) next[r.id] = r.admin_reply || '';
        });
        return next;
      });
    });
    return () => unsub();
  }, []);

  const handleSaveRescue = async (rescueItem, newStatus) => {
    if (rescueItem.status === 'Rescued' || rescueItem.status === 'Closed') {
      return;
    }
    setSavingId(rescueItem.id);
    try {
      const replyText = rescueReplies[rescueItem.id] ?? rescueItem.admin_reply ?? '';
      await updateRescueStatus(rescueItem, newStatus, replyText);
      toast({
        title: 'Rescue Updated & Message Sent',
        description: `Ticket ${rescueItem.ticket_id} marked "${newStatus}" and message sent to the student.`,
      });
    } catch (err) {
      toast({
        title: 'Update failed',
        description: err?.message || 'Could not update rescue dispatch',
        variant: 'destructive',
      });
    } finally {
      setSavingId(null);
    }
  };

  const geoRescues = rescues.filter((r) => r.coordinates?.lat != null && r.coordinates?.lng != null);
  const mapCenter = geoRescues[0]?.coordinates || PSG_CAMPUS_CENTER;

  return (
    <div className="space-y-6">
      <div className="bg-[#efe6cf] p-5 sm:p-6 rounded-2xl border border-[#1e3a2a]/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-serif-display text-2xl text-[#1e3a2a]">Emergency Rescue Dispatches & Live GPS Pins</h2>
          <p className="text-xs text-[#1e3a2a]/70 mt-1">
            Real-time rescue tickets reported via Save Animal, synced live across every coordinator computer.
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-900 self-start sm:self-auto">
          Live Feed ({rescues.length})
        </span>
      </div>

      {hasMapsKey && (
        <div className="rounded-2xl overflow-hidden border border-[#1e3a2a]/15 bg-[#e8dfc4] h-64 sm:h-80 w-full">
          <GoogleMap
            defaultCenter={mapCenter}
            defaultZoom={15}
            mapId="DEMO_MAP_ID"
            mapTypeId="roadmap"
            mapTypeControl={false}
            streetViewControl={false}
            gestureHandling="greedy"
            internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
            style={{ width: '100%', height: '100%' }}
          >
            {geoRescues.map((r) => (
              <AdvancedMarker
                key={r.id}
                position={{ lat: r.coordinates.lat, lng: r.coordinates.lng }}
                title={`${r.ticket_id}: ${r.animal_type} (${r.urgency})`}
                onClick={() => setSelectedRescue(r)}
              >
                <Pin
                  background={r.urgency === 'Critical' ? '#dc2626' : '#e89670'}
                  borderColor="#1e3a2a"
                  glyphColor="#ffffff"
                />
              </AdvancedMarker>
            ))}
            {selectedRescue && selectedRescue.coordinates && (
              <InfoWindow
                position={{ lat: selectedRescue.coordinates.lat, lng: selectedRescue.coordinates.lng }}
                onCloseClick={() => setSelectedRescue(null)}
              >
                <div className="text-xs text-[#1e3a2a] max-w-[210px] space-y-1">
                  <div className="font-bold">
                    {selectedRescue.ticket_id} · {selectedRescue.animal_type}
                  </div>
                  <div className="text-[11px] opacity-80">{selectedRescue.location}</div>
                  <div className="text-[11px] font-semibold">Contact: {selectedRescue.contact_number || '—'}</div>
                </div>
              </InfoWindow>
            )}
          </GoogleMap>
        </div>
      )}

      {loading && <div className="text-center py-8 text-xs text-[#1e3a2a]/55">Loading rescue tickets…</div>}

      {!loading && rescues.length === 0 && (
        <div className="text-center py-12 bg-[#efe6cf]/50 rounded-2xl border border-[#1e3a2a]/10 text-sm text-[#1e3a2a]/65">
          No emergency rescue tickets reported yet.
        </div>
      )}

      <div className="space-y-4">
        {rescues.map((r) => {
          const isLocked = r.status === 'Rescued' || r.status === 'Closed';
          return (
          <div key={r.id} className="bg-[#efe6cf] rounded-2xl border border-[#1e3a2a]/15 p-5 space-y-3 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs font-bold bg-[#1e3a2a] text-[#efe6cf] px-2.5 py-1 rounded-full">
                  {r.ticket_id}
                </span>
                <span className="text-sm font-bold text-[#1e3a2a]">{r.animal_type}</span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                    r.urgency === 'Critical'
                      ? 'bg-red-600 text-white'
                      : r.urgency === 'High'
                        ? 'bg-[#e89670] text-[#1e3a2a]'
                        : 'bg-amber-100 text-amber-900'
                  }`}
                >
                  {r.urgency}
                </span>
              </div>
              <div className="flex items-center gap-2">
                {isLocked && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#1e3a2a]/10 text-[#1e3a2a]/75">
                    <Lock size={11} /> Finalized
                  </span>
                )}
                <select
                  value={r.status || 'Pending Rescue'}
                  disabled={isLocked || savingId === r.id}
                  onChange={(e) => handleSaveRescue(r, e.target.value)}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold border border-[#1e3a2a]/20 text-[#1e3a2a] focus:outline-none ${
                    isLocked
                      ? 'bg-[#e8dfc4] opacity-65 cursor-not-allowed'
                      : 'bg-white cursor-pointer disabled:opacity-60'
                  }`}
                >
                  <option value="Pending Rescue">Pending Rescue</option>
                  <option value="Dispatched">Dispatched (Volunteer En Route)</option>
                  <option value="Rescued">Rescued / Treated</option>
                  <option value="Closed">Closed</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs text-[#1e3a2a]/80 bg-white/60 p-3 rounded-xl border border-[#1e3a2a]/10">
              <div>
                <strong>Location:</strong> {r.location}
              </div>
              <div>
                <strong>Contact:</strong> {r.reporter_name} · {r.contact_number}
              </div>
              <div>
                <strong>GPS:</strong>{' '}
                {r.coordinates?.lat != null ? (
                  <a
                    href={`https://www.google.com/maps/search/?api=1&query=${r.coordinates.lat},${r.coordinates.lng}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[#e89670] hover:underline font-semibold"
                  >
                    {r.coordinates.lat.toFixed(5)}, {r.coordinates.lng.toFixed(5)} <ExternalLink size={10} />
                  </a>
                ) : (
                  'Not attached'
                )}
              </div>
            </div>

            {r.photo_url && (
              <div className="pt-1">
                <img
                  src={r.photo_url}
                  alt={`Rescue ${r.ticket_id}`}
                  className="w-full max-w-xs h-40 object-cover rounded-xl border border-[#1e3a2a]/15"
                />
              </div>
            )}

            {r.notes && <p className="text-xs text-[#1e3a2a]/75">{r.notes}</p>}

            <div className="pt-2 border-t border-[#1e3a2a]/10 space-y-2">
              <label className="text-[11px] font-semibold uppercase tracking-wider text-[#1e3a2a]/70 block">
                Message / Update to Student:
              </label>
              <textarea
                rows={2}
                disabled={isLocked || savingId === r.id}
                value={rescueReplies[r.id] || ''}
                onChange={(e) => setRescueReplies((prev) => ({ ...prev, [r.id]: e.target.value }))}
                placeholder={
                  isLocked
                    ? `Report is ${r.status === 'Rescued' ? 'Rescued / Treated' : 'Closed'} and locked.`
                    : 'Type an update message for the student who reported this rescue (e.g. Volunteers are 5 mins away)...'
                }
                className="w-full p-2.5 rounded-xl bg-white border border-[#1e3a2a]/20 text-xs text-[#1e3a2a] focus:outline-none focus:ring-1 focus:ring-[#1e3a2a] disabled:bg-[#e8dfc4]/60 disabled:text-[#1e3a2a]/60 disabled:cursor-not-allowed"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-[#1e3a2a]/55">
                  {isLocked
                    ? `This report was marked ${r.status === 'Rescued' ? 'Rescued / Treated' : 'Closed'} and is now locked.`
                    : r.replied_at
                      ? `Last update sent: ${new Date(r.replied_at).toLocaleString()}`
                      : 'Changing status or saving automatically messages the student.'}
                </span>
                <button
                  type="button"
                  disabled={isLocked || savingId === r.id}
                  onClick={() => handleSaveRescue(r, r.status || 'Pending Rescue')}
                  className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                    isLocked
                      ? 'bg-[#1e3a2a]/20 text-[#1e3a2a]/55 cursor-not-allowed'
                      : 'bg-[#1e3a2a] text-[#efe6cf] hover:bg-[#284d3a] disabled:opacity-60 cursor-pointer'
                  }`}
                >
                  {isLocked ? (
                    <>
                      <Lock size={13} /> {r.status === 'Rescued' ? 'Treated · Locked' : 'Closed · Locked'}
                    </>
                  ) : (
                    <>
                      <CheckCircle2 size={13} /> {savingId === r.id ? 'Sending…' : 'Send Update to Student'}
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
          );
        })}
      </div>
    </div>
  );
};

const AdoptionsAdmin = ({ requests, onOpenEmailSetup }) => {
  const [subTab, setSubTab] = useState('requests');
  const [replies, setReplies] = useState({});
  const [busyId, setBusyId] = useState(null);
  const [remindingId, setRemindingId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const [emailStatus, setEmailStatus] = useState(null);
  const { toast } = useToast();

  useEffect(() => {
    getAdminEmailStatus().then(setEmailStatus).catch(() => {});
  }, []);

  useEffect(() => {
    setReplies((prev) => {
      const next = { ...prev };
      requests.forEach((r) => {
        if (next[r.id] === undefined) next[r.id] = r.admin_reply || '';
      });
      return next;
    });
  }, [requests]);

  const handleStatusUpdate = async (reqItem, status) => {
    setBusyId(reqItem.id);
    try {
      const reply = replies[reqItem.id] ?? reqItem.admin_reply ?? '';
      const res = await updateAdoptionRequestStatus(reqItem.id, status, reply);
      if (res.smtp_delivered) {
        toast({
          title: `Adoption ${status.replace(/_/g, ' ')} & Gmail Sent!`,
          description: `Update delivered to ${reqItem.email} and student's Dashboard Inbox.`,
        });
      } else {
        toast({
          title: `Adoption marked ${status.replace(/_/g, ' ')}`,
          description:
            res.smtp_error ||
            `Saved to ${reqItem.applicant_name}'s Dashboard Inbox. Connect Club Gmail in Email & Password to email directly.`,
          variant: res.smtp_configured ? 'destructive' : 'default',
        });
      }
    } catch (err) {
      toast({
        title: 'Update failed',
        description: err?.message || 'Could not update adoption request.',
        variant: 'destructive',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleRemind = async (reqItem) => {
    setRemindingId(reqItem.id);
    try {
      const res = await sendAdoptionRequestReminder(
        reqItem.id,
        replies[reqItem.id] || ''
      );
      toast({
        title: res.smtp_delivered ? 'Adoption Reminder Emailed!' : 'Saved Reminder to Dashboard Inbox',
        description: res.smtp_delivered
          ? `Delivered directly to ${res.to}.`
          : res.smtp_error || 'Connect Club Gmail in Email & Password to send directly to Gmail.',
        variant: res.smtp_configured && !res.smtp_delivered ? 'destructive' : 'default',
      });
    } catch (err) {
      toast({
        title: 'Reminder failed',
        description: err?.message || 'Could not send adoption reminder.',
        variant: 'destructive',
      });
    } finally {
      setRemindingId(null);
    }
  };

  const handleDeleteReq = async (id) => {
    try {
      await deleteAdoptionRequest(id);
      toast({ title: 'Adoption request removed' });
      setDeletingId(null);
    } catch (err) {
      toast({
        title: 'Delete failed',
        description: err?.message || 'Try again',
        variant: 'destructive',
      });
    }
  };

  return (
    <div className="space-y-6">
      {emailStatus && !emailStatus.configured && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-300 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-amber-950 leading-relaxed">
            <strong>Club Gmail is not connected yet:</strong> Pet adoption alerts &amp; meetup notifications save to Dashboard Inbox until you connect Gmail + 16-char Google App Password.
          </div>
          {onOpenEmailSetup && (
            <button
              type="button"
              onClick={onOpenEmailSetup}
              className="px-4 py-2 rounded-full bg-[#1e3a2a] text-[#efe6cf] text-xs font-semibold hover:bg-[#284d3a] shrink-0 cursor-pointer self-start sm:self-auto"
            >
              Connect Gmail Now →
            </button>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 bg-[#efe6cf] p-5 rounded-2xl border border-[#1e3a2a]/10">
        <div>
          <h2 className="font-serif-display text-2xl text-[#1e3a2a]">Pet Adoption Desk</h2>
          <p className="text-xs text-[#1e3a2a]/70 mt-1">
            Review student adoption applications with Gmail notifications, or post new rescued pets for adoption.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab('requests')}
            className={`px-4 py-2 rounded-full text-xs font-semibold border cursor-pointer ${
              subTab === 'requests'
                ? 'bg-[#1e3a2a] text-[#efe6cf] border-[#1e3a2a]'
                : 'bg-white text-[#1e3a2a] border-[#1e3a2a]/20'
            }`}
          >
            Adoption Requests ({requests.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('pets')}
            className={`px-4 py-2 rounded-full text-xs font-semibold border cursor-pointer ${
              subTab === 'pets'
                ? 'bg-[#1e3a2a] text-[#efe6cf] border-[#1e3a2a]'
                : 'bg-white text-[#1e3a2a] border-[#1e3a2a]/20'
            }`}
          >
            Manage Adoptable Pets
          </button>
        </div>
      </div>

      {subTab === 'pets' ? (
        <CollectionEditor coll="adoptions" fields={adoptionFields} />
      ) : requests.length === 0 ? (
        <div className="text-center py-12 bg-[#efe6cf]/50 rounded-2xl border border-[#1e3a2a]/10 text-sm text-[#1e3a2a]/65">
          No adoption applications submitted yet. Students can apply from the Adoption page.
        </div>
      ) : (
        <div className="space-y-4">
          {requests.map((reqItem) => {
            const busy = busyId === reqItem.id;
            return (
              <div
                key={reqItem.id}
                className="bg-[#efe6cf] rounded-2xl border border-[#1e3a2a]/15 p-5 sm:p-6 space-y-4 shadow-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#1e3a2a]/10 pb-3">
                  <div>
                    <div className="text-xs font-bold uppercase tracking-wider text-[#e89670]">
                      Pet: {reqItem.pet_name} ({reqItem.pet_species})
                    </div>
                    <h3 className="font-serif-display text-xl text-[#1e3a2a] mt-0.5">
                      {reqItem.applicant_name}
                    </h3>
                    <div className="text-xs text-[#1e3a2a]/70">
                      {reqItem.department} · {reqItem.year} · Roll No:{' '}
                      <span className="font-mono font-semibold">{reqItem.register_no}</span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`px-3 py-1 rounded-full text-[11px] font-semibold uppercase ${
                        reqItem.status === 'approved'
                          ? 'bg-emerald-100 text-emerald-900'
                          : reqItem.status === 'meetup_scheduled'
                            ? 'bg-blue-100 text-blue-900'
                            : reqItem.status === 'rejected'
                              ? 'bg-red-100 text-red-700'
                              : 'bg-amber-100 text-amber-900'
                      }`}
                    >
                      {String(reqItem.status || 'pending').replace(/_/g, ' ')}
                    </span>
                    <button
                      type="button"
                      disabled={remindingId === reqItem.id}
                      onClick={() => handleRemind(reqItem)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-[#e89670] hover:bg-[#d8825c] text-[#1e3a2a] cursor-pointer"
                    >
                      <Bell size={12} /> {remindingId === reqItem.id ? 'Sending…' : 'Send Reminder'}
                    </button>
                    {deletingId === reqItem.id ? (
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => handleDeleteReq(reqItem.id)}
                          className="px-2.5 py-1 bg-red-600 text-white rounded-full text-[11px] font-semibold cursor-pointer"
                        >
                          Confirm
                        </button>
                        <button
                          onClick={() => setDeletingId(null)}
                          className="px-2 py-1 bg-white border border-[#1e3a2a]/20 rounded-full text-[11px] cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        onClick={() => setDeletingId(reqItem.id)}
                        className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg cursor-pointer"
                        title="Delete adoption request"
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs bg-white/60 p-3.5 rounded-xl border border-[#1e3a2a]/10 text-[#1e3a2a]">
                  <div>
                    <strong>Email:</strong> {reqItem.email}
                  </div>
                  <div>
                    <strong>Phone:</strong> {reqItem.phone}
                  </div>
                  <div>
                    <strong>Setup:</strong> {reqItem.residence_type}
                  </div>
                  <div>
                    <strong>Consent:</strong> {reqItem.family_consent}
                  </div>
                  <div>
                    <strong>Preferred Meetup:</strong> {reqItem.preferred_meetup_date || 'Flexible'}
                  </div>
                  <div>
                    <strong>Experience:</strong> {reqItem.pet_experience || '—'}
                  </div>
                </div>

                <div className="text-xs text-[#1e3a2a]/85 bg-[#e8dfc4]/60 p-3.5 rounded-xl border border-[#1e3a2a]/10">
                  <strong>Care Plan:</strong> {reqItem.reason}
                </div>

                <div className="space-y-2">
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#1e3a2a]/70">
                    Meetup Date / Coordinator Note (Sent to Student Gmail &amp; Dashboard):
                  </label>
                  <textarea
                    rows={2}
                    value={replies[reqItem.id] || ''}
                    onChange={(e) =>
                      setReplies((prev) => ({ ...prev, [reqItem.id]: e.target.value }))
                    }
                    placeholder="e.g. Meet us at South Gate Care Zone this Saturday at 10:30 AM to meet Milo..."
                    className="w-full p-3 rounded-xl bg-white border border-[#1e3a2a]/20 text-xs text-[#1e3a2a]"
                  />
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleStatusUpdate(reqItem, 'meetup_scheduled')}
                      className="px-4 py-1.5 rounded-full text-xs font-semibold bg-blue-700 hover:bg-blue-800 text-white cursor-pointer disabled:opacity-60"
                    >
                      {busy ? 'Saving…' : 'Schedule Meetup & Email'}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleStatusUpdate(reqItem, 'approved')}
                      className="px-4 py-1.5 rounded-full text-xs font-semibold bg-[#1e3a2a] hover:bg-[#284d3a] text-[#efe6cf] cursor-pointer disabled:opacity-60"
                    >
                      Approve &amp; Mark Adopted
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleStatusUpdate(reqItem, 'rejected')}
                      className="px-4 py-1.5 rounded-full text-xs font-semibold border border-red-300 text-red-700 hover:bg-red-50 cursor-pointer disabled:opacity-60"
                    >
                      Reject
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default AdminPanel;

