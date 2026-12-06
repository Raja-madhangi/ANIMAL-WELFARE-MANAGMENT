import {
  activities as defaultActivities,
  adoptions as defaultAdoptions,
  announcements as defaultAnnouncements,
  awareness as defaultAwareness,
  events as defaultMockEvents,
  gallery as defaultGallery,
  stats as defaultStats,
  team as defaultTeam,
  testimonials as defaultTestimonials,
} from '../mock';

export type CmsCollectionName =
  | 'activities'
  | 'awareness'
  | 'adoptions'
  | 'gallery'
  | 'team'
  | 'testimonials'
  | 'events'
  | 'announcements';

export type Unsubscribe = () => void;

const DEFAULT_EVENTS_SEED = [
  {
    id: 'e1',
    title: 'Weekly Feeding Round',
    image: '/assets/images/feed_campus.png',
    date: defaultMockEvents[0]?.date || '2026-07-25',
    time: defaultMockEvents[0]?.time || '6:00 AM - 7:30 AM',
    location:
      defaultMockEvents[0]?.location ||
      'PSG Tech Campus (Hostel Quadrangle & South Gate)',
    description:
      defaultMockEvents[0]?.description ||
      'Join our morning feeding volunteers providing nutritious warm meals for over 40 resident campus animals.',
  },
  {
    id: 'e2',
    title: 'Anti-Rabies Vaccination Camp',
    image: '/assets/images/rescue_vet.png',
    date: defaultMockEvents[1]?.date || '2026-08-02',
    time: defaultMockEvents[1]?.time || '9:00 AM - 2:00 PM',
    location:
      defaultMockEvents[1]?.location || 'GreenPaws Clinic & PSG Tech Helpdesk',
    description:
      defaultMockEvents[1]?.description ||
      'Free anti-rabies vaccination, health check-up and deworming drive in partnership with local veterinarians.',
  },
  {
    id: 'e3',
    title: 'Tree Plantation & Green Sanctuary Drive',
    image: '/assets/images/plantation_green.png',
    date: defaultMockEvents[2]?.date || '2026-08-15',
    time: defaultMockEvents[2]?.time || '7:00 AM - 11:30 AM',
    location:
      defaultMockEvents[2]?.location || 'PSG Tech South Gate & Botanical Reserve',
    description:
      defaultMockEvents[2]?.description ||
      'Planting shade saplings along hostel paths to create cooling shelters for campus animals and birds.',
  },
  {
    id: 'e4',
    title: 'Pet Adoption & Rehoming Fair',
    image: '/assets/images/adoption_care.png',
    date: '2026-08-30',
    time: '10:00 AM - 4:00 PM',
    location: 'Open Air Grounds, PSG Tech',
    description:
      'Assisting with adoption dossiers and screening loving forever homes for rescued puppies and kittens.',
  },
];

// Auth token kept strictly in JS memory (server also sets HttpOnly cookie)
let inMemoryToken: string | null = null;

export function setApiAuthToken(token: string | null): void {
  inMemoryToken = token ? String(token) : null;
}

export function getApiAuthHeaders(): Record<string, string> {
  return inMemoryToken ? { Authorization: `Bearer ${inMemoryToken}` } : {};
}

export async function apiFetch<T = any>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...getApiAuthHeaders(),
    ...((options.headers as Record<string, string>) || {}),
  };

  const res = await fetch(`/api${path}`, {
    ...options,
    cache: 'no-store',
    credentials: 'include',
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err: any = new Error(
      data?.detail || data?.message || `Request failed (${res.status})`
    );
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data as T;
}

function cleanStr(val: unknown, maxLen: number): string {
  return String(val ?? '').trim().slice(0, maxLen);
}

// --- LIVE SSE + REACTIVE SUBSCRIPTION MANAGER ---
type ResourceHandler = () => void;
const resourceSubscribers = new Map<string, Set<ResourceHandler>>();
let sharedEventSource: EventSource | null = null;
let lastQueriesSnapshot: any[] = [];

function ensureSseConnected(): void {
  if (typeof window === 'undefined' || sharedEventSource) return;
  try {
    const es = new EventSource('/api/stream');
    es.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg?.type === 'sync' && typeof msg.resource === 'string') {
          notifySubscribers(msg.resource);
        }
      } catch {
        // Ignore heartbeat / malformed event frames
      }
    };
    es.onerror = () => {
      // Browser EventSource automatically reconnects
    };
    sharedEventSource = es;
  } catch {
    // EventSource unavailable
  }
}

function maybeCloseSse(): void {
  let total = 0;
  for (const set of resourceSubscribers.values()) {
    total += set.size;
  }
  if (total === 0 && sharedEventSource) {
    sharedEventSource.close();
    sharedEventSource = null;
  }
}

function notifySubscribers(resource: string): void {
  const handlers = resourceSubscribers.get(resource);
  if (!handlers) return;
  handlers.forEach((fn) => {
    try {
      fn();
    } catch {
      // Ignore individual handler error
    }
  });
}

function subscribeResource<T>(
  resource: string,
  fetcher: () => Promise<T>,
  onData: (data: T) => void,
  fallbackOnError?: T
): Unsubscribe {
  let active = true;
  let inFlight = false;

  const load = async () => {
    if (!active || inFlight) return;
    inFlight = true;
    try {
      const data = await fetcher();
      if (active) onData(data);
    } catch (err: any) {
      if (active && fallbackOnError !== undefined && err?.status !== 401 && err?.status !== 403) {
        onData(fallbackOnError);
      }
    } finally {
      inFlight = false;
    }
  };

  if (!resourceSubscribers.has(resource)) {
    resourceSubscribers.set(resource, new Set());
  }
  resourceSubscribers.get(resource)!.add(load);
  ensureSseConnected();
  void load();

  const pollId = window.setInterval(() => {
    if (document.visibilityState === 'visible') {
      void load();
    }
  }, 20000);

  return () => {
    active = false;
    window.clearInterval(pollId);
    const set = resourceSubscribers.get(resource);
    if (set) {
      set.delete(load);
      if (set.size === 0) resourceSubscribers.delete(resource);
    }
    maybeCloseSse();
  };
}

export async function compressImageToDataUrl(
  file: File,
  maxBytes = 240_000
): Promise<string> {
  const rawDataUrl: string = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });

  if (rawDataUrl.length <= maxBytes) return rawDataUrl;

  const img: HTMLImageElement = await new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Invalid image file'));
    image.src = rawDataUrl;
  });

  let width = img.width || 800;
  let height = img.height || 600;
  for (const maxDim of [960, 640, 420]) {
    let w = width;
    let h = height;
    if (w > maxDim || h > maxDim) {
      const ratio = Math.min(maxDim / w, maxDim / h);
      w = Math.round(w * ratio);
      h = Math.round(h * ratio);
    }
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return rawDataUrl;
    ctx.drawImage(img, 0, 0, w, h);

    for (const q of [0.78, 0.6, 0.45, 0.32, 0.22]) {
      const compressed = canvas.toDataURL('image/jpeg', q);
      if (compressed.length <= maxBytes) return compressed;
    }
  }
  const fallbackCanvas = document.createElement('canvas');
  fallbackCanvas.width = Math.min(width, 320);
  fallbackCanvas.height = Math.round((height / (width || 1)) * Math.min(width, 320)) || 240;
  const fctx = fallbackCanvas.getContext('2d');
  if (fctx) {
    fctx.drawImage(img, 0, 0, fallbackCanvas.width, fallbackCanvas.height);
    return fallbackCanvas.toDataURL('image/jpeg', 0.35);
  }
  return rawDataUrl;
}

// --- STATS ---
export function subscribeStats(onData: (items: any[]) => void): Unsubscribe {
  return subscribeResource(
    'stats',
    async () => {
      const res = await apiFetch<{ value: any[] }>('/content/stats');
      return Array.isArray(res?.value) && res.value.length > 0
        ? res.value
        : defaultStats;
    },
    onData,
    defaultStats
  );
}

export async function saveStats(items: any[]): Promise<void> {
  const cleaned = (Array.isArray(items) ? items : defaultStats)
    .slice(0, 10)
    .map((s) => ({
      value: Number(s?.value) || 0,
      suffix: cleanStr(s?.suffix, 12),
      label: cleanStr(s?.label, 100) || 'Metric',
    }));

  if (cleaned.length === 0) {
    throw new Error('At least one stat item is required.');
  }

  await apiFetch('/content/stats', {
    method: 'PUT',
    body: JSON.stringify({ value: cleaned }),
  });
  notifySubscribers('stats');
}

// --- CMS COLLECTIONS ---
function getCmsFallback(coll: CmsCollectionName): any[] {
  if (coll === 'activities') return defaultActivities;
  if (coll === 'awareness') return defaultAwareness;
  if (coll === 'adoptions') return defaultAdoptions;
  if (coll === 'gallery') return defaultGallery;
  if (coll === 'events') return DEFAULT_EVENTS_SEED;
  if (coll === 'announcements') return defaultAnnouncements;
  if (coll === 'testimonials') {
    return defaultTestimonials.map((t, i) => ({ ...t, id: `tm_${i + 1}` }));
  }
  if (coll === 'team') {
    return [
      { ...defaultTeam.faculty, id: 'tm0', is_faculty: true },
      ...defaultTeam.members.map((m, i) => ({
        ...m,
        id: `tm${i + 1}`,
        is_faculty: false,
      })),
    ];
  }
  return [];
}

export function subscribeCmsCollection(
  coll: CmsCollectionName,
  onData: (items: any[]) => void
): Unsubscribe {
  return subscribeResource(
    coll,
    async () => {
      const rows = await apiFetch<any[]>(`/${coll}`);
      return Array.isArray(rows) ? rows : getCmsFallback(coll);
    },
    onData,
    getCmsFallback(coll)
  );
}

export async function createCmsItem(
  coll: CmsCollectionName,
  raw: Record<string, any>
): Promise<string> {
  const created = await apiFetch<{ id: string }>(`/${coll}`, {
    method: 'POST',
    body: JSON.stringify(raw),
  });
  notifySubscribers(coll);
  if (coll === 'awareness' || coll === 'adoptions') {
    notifySubscribers('emails');
  }
  return created.id;
}

export async function updateCmsItem(
  coll: CmsCollectionName,
  id: string,
  raw: Record<string, any>
): Promise<void> {
  await apiFetch(`/${coll}/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(raw),
  });
  notifySubscribers(coll);
  if (coll === 'events') {
    notifySubscribers('event_registrations');
    notifySubscribers('emails');
  }
}

export async function deleteCmsItem(
  coll: CmsCollectionName,
  id: string
): Promise<void> {
  await apiFetch(`/${coll}/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  notifySubscribers(coll);
}

// --- QUERIES ---
export function subscribePublicQueries(onData: (rows: any[]) => void): Unsubscribe {
  return subscribeResource(
    'queries',
    async () => {
      const rows = await apiFetch<any[]>('/queries');
      lastQueriesSnapshot = Array.isArray(rows) ? rows : [];
      return lastQueriesSnapshot;
    },
    onData,
    []
  );
}

export function subscribeMyQueries(
  _uid: string,
  onData: (rows: any[]) => void
): Unsubscribe {
  return subscribeResource(
    'queries',
    async () => {
      const rows = await apiFetch<any[]>('/queries/mine');
      return Array.isArray(rows) ? rows : [];
    },
    onData,
    []
  );
}

export async function createQueryWithPrivateContact(
  _uid: string,
  input: Record<string, any>
): Promise<any> {
  const saved = await apiFetch('/queries', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  notifySubscribers('queries');
  return saved;
}

export async function replyToQuery(
  queryOrId: string | Record<string, any>,
  reply: string,
  status: 'pending' | 'in_progress' | 'resolved',
  _recipientEmail?: string
): Promise<void> {
  const id = typeof queryOrId === 'string' ? queryOrId : queryOrId?.id;
  await apiFetch(`/queries/${encodeURIComponent(id)}/reply`, {
    method: 'PUT',
    body: JSON.stringify({ reply, status }),
  });
  notifySubscribers('queries');
  notifySubscribers('emails');
}

export async function deleteQuery(id: string): Promise<void> {
  await apiFetch(`/queries/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  notifySubscribers('queries');
}

export async function getQueryPrivateContact(id: string): Promise<{
  email?: string;
  phone?: string;
  coordinates?: { lat: number; lng: number } | null;
} | null> {
  const match = lastQueriesSnapshot.find((q) => q.id === id);
  if (!match) return null;
  return {
    email: match.email || '',
    phone: match.phone || '',
    coordinates: match.coordinates || null,
  };
}

// --- RESCUES ---
export function subscribeAllRescues(onData: (rows: any[]) => void): Unsubscribe {
  return subscribeResource(
    'rescues',
    async () => {
      const rows = await apiFetch<any[]>('/rescues');
      return Array.isArray(rows) ? rows : [];
    },
    onData,
    []
  );
}

export function subscribeMyRescues(
  _uid: string,
  onData: (rows: any[]) => void
): Unsubscribe {
  return subscribeResource(
    'rescues',
    async () => {
      const rows = await apiFetch<any[]>('/rescues/mine');
      return Array.isArray(rows) ? rows : [];
    },
    onData,
    []
  );
}

export async function createRescueTicket(
  _uid: string,
  input: Record<string, any>
): Promise<any> {
  const contact = cleanStr(input.contact_number, 40);
  if (contact.length < 4) {
    throw new Error('Please enter a valid contact phone number.');
  }
  const saved = await apiFetch('/rescues', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  notifySubscribers('rescues');
  return saved;
}

export async function updateRescueStatus(
  rescueOrId: string | Record<string, any>,
  status: 'Pending Rescue' | 'Dispatched' | 'Rescued' | 'Closed',
  adminReply?: string
): Promise<void> {
  const id = typeof rescueOrId === 'string' ? rescueOrId : rescueOrId?.id;
  await apiFetch(`/rescues/${encodeURIComponent(id)}/status`, {
    method: 'PUT',
    body: JSON.stringify({
      status,
      ...(adminReply !== undefined ? { admin_reply: adminReply } : {}),
    }),
  });
  notifySubscribers('rescues');
  notifySubscribers('emails');
}

// --- APPLICATIONS & NOTICES ---
export function subscribeAllApplications(onData: (rows: any[]) => void): Unsubscribe {
  return subscribeResource(
    'applications',
    async () => {
      const rows = await apiFetch<any[]>('/applications');
      return Array.isArray(rows) ? rows : [];
    },
    onData,
    []
  );
}

export function subscribeMyApplications(
  _uid: string,
  onData: (rows: any[]) => void
): Unsubscribe {
  return subscribeResource(
    'applications',
    async () => {
      const rows = await apiFetch<any[]>('/applications/mine');
      return Array.isArray(rows) ? rows : [];
    },
    onData,
    []
  );
}

export async function createVolunteerApplication(
  _uid: string,
  input: Record<string, any>
): Promise<string> {
  const saved = await apiFetch<{ id: string }>('/applications', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  notifySubscribers('applications');
  return saved.id;
}

export async function updateApplicationStatus(
  appItem: any,
  status: 'approved' | 'rejected'
): Promise<void> {
  await apiFetch(`/applications/${encodeURIComponent(appItem.id)}/status`, {
    method: 'PUT',
    body: JSON.stringify({ status }),
  });
  notifySubscribers('applications');
  notifySubscribers('emails');
}

// --- EVENT REGISTRATIONS ---
export function subscribeAllRegistrations(onData: (rows: any[]) => void): Unsubscribe {
  return subscribeResource(
    'event_registrations',
    async () => {
      const rows = await apiFetch<any[]>('/event-registrations');
      return Array.isArray(rows) ? rows : [];
    },
    onData,
    []
  );
}

export function subscribeMyRegistrations(
  _uid: string,
  onData: (rows: any[]) => void
): Unsubscribe {
  return subscribeResource(
    'event_registrations',
    async () => {
      const rows = await apiFetch<any[]>('/event-registrations/mine');
      return Array.isArray(rows) ? rows : [];
    },
    onData,
    []
  );
}

export async function createEventRegistration(
  _uid: string,
  input: Record<string, any>
): Promise<any> {
  const saved = await apiFetch('/event-registrations', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  notifySubscribers('event_registrations');
  return saved;
}

export async function updateRegistrationStatus(
  regItem: Record<string, any>,
  status: 'confirmed' | 'cancelled'
): Promise<void> {
  await apiFetch(`/event-registrations/${encodeURIComponent(regItem.id)}/status`, {
    method: 'PUT',
    body: JSON.stringify({ status }),
  });
  notifySubscribers('event_registrations');
  notifySubscribers('emails');
}

export async function deleteRegistration(id: string): Promise<void> {
  await apiFetch(`/event-registrations/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  notifySubscribers('event_registrations');
}

export async function sendRegistrationReminder(
  id: string,
  message = ''
): Promise<{
  success: boolean;
  to: string;
  smtp_delivered: boolean;
  smtp_configured: boolean;
  smtp_error?: string;
  reminder_sent_at: string;
}> {
  const res = await apiFetch(`/event-registrations/${encodeURIComponent(id)}/remind`, {
    method: 'POST',
    body: JSON.stringify({ message }),
  });
  notifySubscribers('event_registrations');
  notifySubscribers('emails');
  return res;
}

export async function sendEventBulkReminder(params: {
  event_title?: string;
  event_id?: string;
  message?: string;
}): Promise<{
  success: boolean;
  total: number;
  emails_delivered: number;
  smtp_configured: boolean;
  smtp_error?: string;
}> {
  const res = await apiFetch('/events/remind', {
    method: 'POST',
    body: JSON.stringify(params),
  });
  notifySubscribers('event_registrations');
  notifySubscribers('emails');
  return res;
}

export async function getAdminEmailStatus(): Promise<{
  configured: boolean;
  source: 'env' | 'admin_panel' | 'none';
  host: string;
  port: number;
  secure: boolean;
  senderEmail: string;
  updatedAt?: string;
}> {
  return apiFetch('/admin/email-status');
}

export async function saveAdminEmailSettings(payload: {
  smtp_user: string;
  smtp_pass: string;
  smtp_host?: string;
  smtp_port?: number;
  test_to?: string;
}): Promise<{
  success: boolean;
  configured: boolean;
  source: 'admin_panel';
  senderEmail: string;
  host: string;
  port: number;
  testedTo: string;
  messageId?: string;
  updatedAt?: string;
}> {
  return apiFetch('/admin/email-settings', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function disconnectAdminEmailSettings(): Promise<{
  success: boolean;
  configured: boolean;
  source: 'env' | 'admin_panel' | 'none';
  senderEmail: string;
}> {
  return apiFetch('/admin/email-settings', {
    method: 'DELETE',
  });
}

// --- PET ADOPTION REQUESTS ---
export function subscribeAllAdoptionRequests(onData: (rows: any[]) => void): Unsubscribe {
  return subscribeResource(
    'adoption_requests',
    async () => {
      const rows = await apiFetch<any[]>('/adoption-requests');
      return Array.isArray(rows) ? rows : [];
    },
    onData,
    []
  );
}

export function subscribeMyAdoptionRequests(
  _uid: string,
  onData: (rows: any[]) => void
): Unsubscribe {
  return subscribeResource(
    'adoption_requests',
    async () => {
      const rows = await apiFetch<any[]>('/adoption-requests/mine');
      return Array.isArray(rows) ? rows : [];
    },
    onData,
    []
  );
}

export async function createAdoptionRequest(
  _uid: string,
  input: Record<string, any>
): Promise<any> {
  const saved = await apiFetch('/adoption-requests', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  notifySubscribers('adoption_requests');
  notifySubscribers('emails');
  return saved;
}

export async function updateAdoptionRequestStatus(
  id: string,
  status: 'pending' | 'meetup_scheduled' | 'approved' | 'rejected',
  adminReply?: string
): Promise<any> {
  const res = await apiFetch(`/adoption-requests/${encodeURIComponent(id)}/status`, {
    method: 'PUT',
    body: JSON.stringify({
      status,
      ...(adminReply !== undefined ? { admin_reply: adminReply } : {}),
    }),
  });
  notifySubscribers('adoption_requests');
  notifySubscribers('adoptions');
  notifySubscribers('emails');
  return res;
}

export async function sendAdoptionRequestReminder(
  id: string,
  message = ''
): Promise<{
  success: boolean;
  to: string;
  smtp_delivered: boolean;
  smtp_configured: boolean;
  smtp_error?: string;
  reminder_sent_at: string;
}> {
  const res = await apiFetch(`/adoption-requests/${encodeURIComponent(id)}/remind`, {
    method: 'POST',
    body: JSON.stringify({ message }),
  });
  notifySubscribers('adoption_requests');
  notifySubscribers('emails');
  return res;
}

export async function deleteAdoptionRequest(id: string): Promise<void> {
  await apiFetch(`/adoption-requests/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  notifySubscribers('adoption_requests');
}

// --- USERS & EMAILS ---
export function subscribeAllUsers(onData: (rows: any[]) => void): Unsubscribe {
  return subscribeResource(
    'users',
    async () => {
      const rows = await apiFetch<any[]>('/users');
      return Array.isArray(rows) ? rows : [];
    },
    onData,
    []
  );
}

export async function deleteUserProfile(id: string): Promise<void> {
  await apiFetch(`/users/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  notifySubscribers('users');
}

export function subscribeMyEmails(
  _uid: string,
  onData: (rows: any[]) => void
): Unsubscribe {
  return subscribeResource(
    'emails',
    async () => {
      const rows = await apiFetch<any[]>('/emails');
      return Array.isArray(rows) ? rows : [];
    },
    onData,
    []
  );
}
