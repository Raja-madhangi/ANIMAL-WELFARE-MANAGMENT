import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  CheckCircle2,
  Heart,
  MapPin,
  PawPrint,
  ShieldCheck,
  Stethoscope,
  X,
  ArrowRight,
  Mail,
} from 'lucide-react';
import { adoptions as fallbackAdoptions } from '../mock';
import {
  subscribeCmsCollection,
  createAdoptionRequest,
} from '../lib/awcFirestore';
import { resolvePetImage } from '../lib/petImages';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../hooks/use-toast';

const SPECIES_FILTERS = ['All', 'Dog', 'Cat', 'Other'];

const RESIDENCE_OPTIONS = [
  'Day Scholar (Family Home)',
  'Hostel (with Family Home Pickup Plan)',
  'Independent Apartment (Owner Approved)',
];

const CONSENT_OPTIONS = [
  'Yes, full household & family consent',
  'Hostel student adopting for family home with parents’ consent',
  'Currently confirming with landlord / family',
];

const Adoption = () => {
  const { user } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();

  const [pets, setPets] = useState(fallbackAdoptions);
  const [speciesFilter, setSpeciesFilter] = useState('All');
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const [selectedPet, setSelectedPet] = useState(null);
  const [imgErrors, setImgErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [submittedResult, setSubmittedResult] = useState(null);

  const [form, setForm] = useState({
    applicant_name: user?.name || '',
    register_no: user?.register_no || '',
    department: user?.department || '',
    year: user?.year || '2nd Year',
    email: user?.email || '',
    phone: user?.phone || '',
    residence_type: RESIDENCE_OPTIONS[0],
    family_consent: CONSENT_OPTIONS[0],
    pet_experience: 'First-time pet parent (ready to learn & follow vet care)',
    preferred_meetup_date: '',
    reason: '',
  });

  useEffect(() => {
    if (user) {
      setForm((prev) => ({
        ...prev,
        applicant_name: prev.applicant_name || user.name || '',
        register_no: prev.register_no || user.register_no || '',
        department: prev.department || user.department || '',
        year: prev.year || user.year || '2nd Year',
        email: prev.email || user.email || '',
        phone: prev.phone || user.phone || '',
      }));
    }
  }, [user]);

  useEffect(() => {
    const unsub = subscribeCmsCollection('adoptions', (rows) => {
      if (Array.isArray(rows) && rows.length > 0) {
        setPets(rows);
        try {
          localStorage.setItem(
            'awc_seen_adoption_ids',
            JSON.stringify(rows.map((r) => r.id))
          );
          window.dispatchEvent(new Event('awc-adoption-seen'));
        } catch {
          // Ignore storage quota errors
        }
      }
    });
    return () => unsub();
  }, []);

  const filteredPets = useMemo(() => {
    return pets.filter((p) => {
      const sp = String(p.species || 'Other').toLowerCase();
      if (speciesFilter === 'Dog' && !sp.includes('dog') && !sp.includes('pup')) {
        return false;
      }
      if (speciesFilter === 'Cat' && !sp.includes('cat') && !sp.includes('kit')) {
        return false;
      }
      if (
        speciesFilter === 'Other' &&
        (sp.includes('dog') || sp.includes('pup') || sp.includes('cat') || sp.includes('kit'))
      ) {
        return false;
      }
      if (onlyAvailable && String(p.status || 'Available').toLowerCase() === 'adopted') {
        return false;
      }
      return true;
    });
  }, [pets, speciesFilter, onlyAvailable]);

  const availableCount = useMemo(
    () => pets.filter((p) => String(p.status || 'Available').toLowerCase() !== 'adopted').length,
    [pets]
  );

  const openAdoptModal = (pet) => {
    if (!user) {
      toast({
        title: 'Sign In Required',
        description: 'Please sign in with your student account to apply to adopt a companion.',
      });
      navigate('/login', { state: { from: '/adoption' } });
      return;
    }
    setSubmittedResult(null);
    setSelectedPet(pet);
  };

  const handleApplySubmit = async (e) => {
    e.preventDefault();
    if (!selectedPet) return;
    if (!user?.uid) {
      navigate('/login', { state: { from: '/adoption' } });
      return;
    }

    setSubmitting(true);
    try {
      const res = await createAdoptionRequest(user.uid, {
        pet_id: selectedPet.id,
        applicant_name: form.applicant_name.trim(),
        register_no: form.register_no.trim().toUpperCase(),
        department: form.department.trim(),
        year: form.year.trim(),
        email: form.email.trim().toLowerCase(),
        phone: form.phone.trim(),
        residence_type: form.residence_type,
        family_consent: form.family_consent,
        pet_experience: form.pet_experience.trim(),
        preferred_meetup_date: form.preferred_meetup_date.trim(),
        reason: form.reason.trim(),
      });

      setSubmittedResult(res);
      toast({
        title: `Application Sent for ${selectedPet.name}!`,
        description: res.email_sent
          ? `Confirmation delivered to ${res.email} (and saved in your Dashboard Inbox).`
          : `Saved in your Student Dashboard Inbox. Connect Club Gmail in Admin Panel to also email ${res.email}.`,
      });
    } catch (err) {
      toast({
        title: 'Could not submit application',
        description: err?.message || 'Please check your details and try again.',
        variant: 'destructive',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="pt-24 sm:pt-32 pb-20 sm:pb-28 bg-[#efe6cf] min-h-screen overflow-x-hidden">
      {/* Header */}
      <section className="max-w-6xl mx-auto px-5 sm:px-6 lg:px-10 pt-8 sm:pt-14 pb-8 sm:pb-10">
        <div className="eyebrow hairline text-[#1e3a2a]/60">AWC Rehoming Sanctuary</div>
        <h1 className="font-serif-display text-[38px] sm:text-[52px] md:text-[84px] leading-[1.02] mt-4 sm:mt-6 text-[#1e3a2a] max-w-4xl">
          Adopt a rescued <span className="italic-serif text-[#e89670]">friend.</span>
        </h1>
        <div className="mt-5 sm:mt-7 flex flex-col md:flex-row md:items-end justify-between gap-5">
          <p className="text-[15.5px] sm:text-[17px] leading-relaxed text-[#1e3a2a]/78 max-w-2xl">
            Every dog and cat listed here was rescued from Coimbatore streets or our campus, treated with partner veterinarians, vaccinated, and fostered with love until ready for a forever home.
          </p>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <div className="px-4 py-2.5 rounded-2xl bg-[#e8dfc4]/80 border border-[#1e3a2a]/15 text-xs text-[#1e3a2a]">
              <strong className="font-serif-display text-lg mr-1">{availableCount}</strong>
              companions waiting · Adoption Desk: <span className="font-mono">+91 94422 12345</span>
            </div>
          </div>
        </div>
      </section>

      {/* Filters & Status Bar */}
      <section className="max-w-6xl mx-auto px-5 sm:px-6 lg:px-10 mb-8 sm:mb-10">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-[#1e3a2a]/15">
          <div className="flex flex-wrap items-center gap-2">
            {SPECIES_FILTERS.map((sp) => (
              <button
                key={sp}
                type="button"
                onClick={() => setSpeciesFilter(sp)}
                className={`px-4 py-2 rounded-full text-xs sm:text-[13px] font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  speciesFilter === sp
                    ? 'bg-[#1e3a2a] text-[#efe6cf] border-[#1e3a2a]'
                    : 'bg-transparent text-[#1e3a2a] border-[#1e3a2a]/25 hover:bg-[#1e3a2a]/5'
                }`}
              >
                {sp === 'All' ? 'All Pets' : `${sp}s`}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setOnlyAvailable((v) => !v)}
            className={`self-start sm:self-auto px-4 py-2 rounded-full text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              onlyAvailable
                ? 'bg-[#1e3a2a] text-[#efe6cf] border-[#1e3a2a]'
                : 'bg-[#fbf8f0] text-[#1e3a2a] border-[#1e3a2a]/20 hover:border-[#1e3a2a]/40'
            }`}
          >
            {onlyAvailable ? '✓ Showing Available Only' : 'Show Available Only'}
          </button>
        </div>
      </section>

      {/* Pet Cards Grid */}
      <section className="max-w-6xl mx-auto px-5 sm:px-6 lg:px-10">
        {filteredPets.length === 0 ? (
          <div className="py-16 text-center rounded-3xl bg-[#fbf8f0] border border-[#1e3a2a]/15 text-[#1e3a2a]/70 text-sm px-6">
            No pets match the selected filter right now. Check back soon or explore our weekly feeding &amp; foster drives.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 sm:gap-8">
            {filteredPets.map((pet) => {
              const isAdopted = String(pet.status || 'Available').toLowerCase() === 'adopted';
              const isPending = String(pet.status || '').toLowerCase() === 'pending review';
              const src = resolvePetImage(pet);
              const hasImgErr = !!imgErrors[pet.id];

              return (
                <article
                  key={pet.id}
                  className="bg-[#fbf8f0] rounded-3xl border border-[#1e3a2a]/15 overflow-hidden shadow-sm flex flex-col justify-between min-w-0"
                >
                  <div>
                    <div className="relative aspect-[4/3] bg-[#e8dfc4] overflow-hidden">
                      {!hasImgErr ? (
                        <img
                          src={src}
                          alt={`${pet.name} — ${pet.breed || pet.species}`}
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setImgErrors((prev) => ({ ...prev, [pet.id]: true }))
                          }
                          className={`w-full h-full object-cover transition-transform duration-700 hover:scale-105 ${
                            isAdopted ? 'grayscale-[40%] opacity-85' : ''
                          }`}
                        />
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center text-[#1e3a2a]/45 gap-2">
                          <PawPrint size={36} />
                          <span className="text-xs font-medium">{pet.name}</span>
                        </div>
                      )}

                      <div className="absolute top-4 left-4">
                        <span
                          className={`px-3 py-1 rounded-full text-[11px] font-semibold tracking-wide ${
                            isAdopted
                              ? 'bg-[#1e3a2a] text-[#efe6cf]'
                              : isPending
                                ? 'bg-amber-100 text-amber-950 border border-amber-300'
                                : 'bg-[#efe6cf]/95 text-[#1e3a2a] border border-[#1e3a2a]/20'
                          }`}
                        >
                          {pet.status || 'Available'}
                        </span>
                      </div>
                    </div>

                    <div className="p-6 sm:p-7 space-y-3.5">
                      <div>
                        <div className="text-xs uppercase tracking-widest text-[#1e3a2a]/60 font-medium">
                          {pet.species || 'Companion'} · {pet.age || 'Young'} · {pet.gender || 'Mixed'}
                        </div>
                        <div className="flex items-baseline justify-between gap-3 mt-1.5">
                          <h2 className="font-serif-display text-3xl text-[#1e3a2a]">{pet.name}</h2>
                          <span className="text-xs text-[#1e3a2a]/65 font-medium truncate">
                            {pet.breed || 'Indie'}
                          </span>
                        </div>
                      </div>

                      <p className="text-[14.5px] leading-relaxed text-[#1e3a2a]/80">
                        {pet.temperament}
                      </p>

                      <div className="pt-3 border-t border-[#1e3a2a]/10 space-y-2 text-xs text-[#1e3a2a]/75">
                        <div className="flex items-start gap-2">
                          <Stethoscope size={14} className="text-[#e89670] shrink-0 mt-0.5" />
                          <span>
                            <strong>Medical:</strong> {pet.vaccinated || 'Vaccinated'}
                            {pet.sterilized ? ` · Sterilization: ${pet.sterilized}` : ''}
                          </span>
                        </div>
                        {pet.health_notes && (
                          <div className="flex items-start gap-2">
                            <ShieldCheck size={14} className="text-[#1e3a2a]/70 shrink-0 mt-0.5" />
                            <span>{pet.health_notes}</span>
                          </div>
                        )}
                        <div className="flex items-start gap-2">
                          <MapPin size={14} className="text-[#1e3a2a]/70 shrink-0 mt-0.5" />
                          <span>{pet.location || 'PSG Tech Campus Foster Zone'}</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="px-6 sm:px-7 pb-6 sm:pb-7 pt-2 flex items-center justify-between gap-3">
                    {isAdopted ? (
                      <div className="w-full py-3 rounded-full bg-[#e8dfc4] text-[#1e3a2a]/75 text-center text-xs font-semibold">
                        ✓ Adopted into a Forever Home
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => openAdoptModal(pet)}
                        className="w-full inline-flex items-center justify-center gap-2 bg-[#1e3a2a] hover:bg-[#284d3a] text-[#efe6cf] py-3 px-5 rounded-full text-xs sm:text-[13px] font-semibold transition-colors cursor-pointer"
                      >
                        <Heart size={14} /> Apply to Adopt {pet.name}
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Responsible Adoption Process Strip */}
      <section className="max-w-6xl mx-auto px-5 sm:px-6 lg:px-10 mt-14 sm:mt-20">
        <div className="rounded-3xl bg-[#1e3a2a] text-[#efe6cf] p-7 sm:p-10 grid md:grid-cols-3 gap-6 sm:gap-8">
          <div>
            <div className="eyebrow text-[#e89670]">01 · Application &amp; Confirmation</div>
            <h3 className="font-serif-display text-2xl mt-2">Apply &amp; Get Emailed</h3>
            <p className="text-xs sm:text-[13.5px] text-[#efe6cf]/78 mt-2 leading-relaxed">
              Submit your living arrangement and family consent details. Confirmation is emailed to your Gmail and logged in your Student Dashboard immediately.
            </p>
          </div>
          <div>
            <div className="eyebrow text-[#e89670]">02 · Campus Meet &amp; Greet</div>
            <h3 className="font-serif-display text-2xl mt-2">Meet With Coordinators</h3>
            <p className="text-xs sm:text-[13.5px] text-[#efe6cf]/78 mt-2 leading-relaxed">
              Our student adoption desk schedules a calm on-campus interaction so you can bond with your companion and review vet records.
            </p>
          </div>
          <div>
            <div className="eyebrow text-[#e89670]">03 · Zero Fee &amp; Vet Guidance</div>
            <h3 className="font-serif-display text-2xl mt-2">Lifetime AWC Support</h3>
            <p className="text-xs sm:text-[13.5px] text-[#efe6cf]/78 mt-2 leading-relaxed">
              All AWC adoptions are 100% free of adoption fees. We connect you with partner clinics like GreenPaws for booster vaccinations and care tips.
            </p>
          </div>
        </div>
      </section>

      {/* Apply to Adopt Modal */}
      {selectedPet && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="adopt-modal-title"
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
        >
          <div className="bg-[#fbf8f0] border border-[#1e3a2a]/20 rounded-3xl max-w-2xl w-full max-h-[90vh] overflow-y-auto shadow-2xl my-auto">
            <div className="sticky top-0 z-10 bg-[#1e3a2a] text-[#efe6cf] px-6 py-4 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="text-[10.5px] uppercase tracking-widest text-[#e89670] font-semibold">
                  Pet Adoption Application
                </div>
                <h2 id="adopt-modal-title" className="font-serif-display text-2xl truncate">
                  Apply to Adopt {selectedPet.name} ({selectedPet.species})
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close application modal"
                onClick={() => setSelectedPet(null)}
                className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-6 sm:p-7">
              {submittedResult ? (
                <div className="text-center py-6 space-y-4">
                  <div className="w-14 h-14 rounded-full bg-emerald-100 text-emerald-800 flex items-center justify-center mx-auto border border-emerald-200">
                    <CheckCircle2 size={30} />
                  </div>
                  <h3 className="font-serif-display text-2xl sm:text-3xl text-[#1e3a2a]">
                    Adoption Request Submitted!
                  </h3>
                  <p className="text-xs sm:text-sm text-[#1e3a2a]/80 max-w-md mx-auto leading-relaxed">
                    Your application for <strong>{submittedResult.pet_name}</strong> (ID:{' '}
                    <span className="font-mono font-semibold">{submittedResult.id}</span>) has been sent to our AWC Adoption Desk.
                  </p>
                  <div
                    className={`p-3.5 rounded-2xl text-xs max-w-md mx-auto flex items-start gap-2 text-left border ${
                      submittedResult.email_sent
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                        : 'bg-amber-50 border-amber-200 text-amber-950'
                    }`}
                  >
                    <Mail size={15} className="shrink-0 mt-0.5" />
                    <div>
                      {submittedResult.email_sent ? (
                        <>
                          <strong>Confirmation sent to Gmail:</strong> Check{' '}
                          <span className="font-mono">{submittedResult.email}</span> and your Student Dashboard Inbox. You will also be emailed when a meetup is scheduled or approved.
                        </>
                      ) : (
                        <>
                          <strong>Saved to Student Dashboard Inbox:</strong> Your notice is saved in your Dashboard Inbox.{' '}
                          {submittedResult.email_error ||
                            'Ask the AWC Admin to connect Club Gmail in Admin Panel → Email & Password so emails deliver directly to Gmail.'}
                        </>
                      )}
                    </div>
                  </div>
                  <div className="pt-3 flex flex-wrap justify-center gap-3">
                    <button
                      type="button"
                      onClick={() => setSelectedPet(null)}
                      className="px-5 py-2.5 rounded-full border border-[#1e3a2a]/25 text-[#1e3a2a] text-xs font-semibold hover:bg-[#efe6cf] cursor-pointer"
                    >
                      Back to Pets
                    </button>
                    <Link
                      to="/dashboard"
                      className="px-5 py-2.5 rounded-full bg-[#1e3a2a] text-[#efe6cf] text-xs font-semibold hover:bg-[#284d3a]"
                    >
                      Track in My Dashboard →
                    </Link>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleApplySubmit} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#1e3a2a]/75 mb-1">
                        Full Name *
                      </label>
                      <input
                        required
                        type="text"
                        value={form.applicant_name}
                        onChange={(e) =>
                          setForm((p) => ({ ...p, applicant_name: e.target.value }))
                        }
                        className="w-full h-10 px-3 rounded-xl bg-white border border-[#1e3a2a]/20 text-sm text-[#1e3a2a]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#1e3a2a]/75 mb-1">
                        Register / Roll No *
                      </label>
                      <input
                        required
                        type="text"
                        value={form.register_no}
                        onChange={(e) =>
                          setForm((p) => ({ ...p, register_no: e.target.value }))
                        }
                        className="w-full h-10 px-3 rounded-xl bg-white border border-[#1e3a2a]/20 text-sm uppercase text-[#1e3a2a]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#1e3a2a]/75 mb-1">
                        Gmail / Notification Email *
                      </label>
                      <input
                        required
                        type="email"
                        value={form.email}
                        onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
                        placeholder="you@gmail.com"
                        className="w-full h-10 px-3 rounded-xl bg-white border border-[#1e3a2a]/20 text-sm text-[#1e3a2a]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#1e3a2a]/75 mb-1">
                        Phone / WhatsApp Number *
                      </label>
                      <input
                        required
                        type="tel"
                        value={form.phone}
                        onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
                        className="w-full h-10 px-3 rounded-xl bg-white border border-[#1e3a2a]/20 text-sm text-[#1e3a2a]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#1e3a2a]/75 mb-1">
                        Department *
                      </label>
                      <input
                        required
                        type="text"
                        value={form.department}
                        onChange={(e) =>
                          setForm((p) => ({ ...p, department: e.target.value }))
                        }
                        className="w-full h-10 px-3 rounded-xl bg-white border border-[#1e3a2a]/20 text-sm text-[#1e3a2a]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#1e3a2a]/75 mb-1">
                        Preferred Meet &amp; Greet Date
                      </label>
                      <input
                        type="date"
                        value={form.preferred_meetup_date}
                        onChange={(e) =>
                          setForm((p) => ({ ...p, preferred_meetup_date: e.target.value }))
                        }
                        className="w-full h-10 px-3 rounded-xl bg-white border border-[#1e3a2a]/20 text-sm text-[#1e3a2a]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#1e3a2a]/75 mb-1">
                        Living Arrangement *
                      </label>
                      <select
                        value={form.residence_type}
                        onChange={(e) =>
                          setForm((p) => ({ ...p, residence_type: e.target.value }))
                        }
                        className="w-full h-10 px-3 rounded-xl bg-white border border-[#1e3a2a]/20 text-xs text-[#1e3a2a]"
                      >
                        {RESIDENCE_OPTIONS.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#1e3a2a]/75 mb-1">
                        Family / Landlord Consent *
                      </label>
                      <select
                        value={form.family_consent}
                        onChange={(e) =>
                          setForm((p) => ({ ...p, family_consent: e.target.value }))
                        }
                        className="w-full h-10 px-3 rounded-xl bg-white border border-[#1e3a2a]/20 text-xs text-[#1e3a2a]"
                      >
                        {CONSENT_OPTIONS.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#1e3a2a]/75 mb-1">
                      Prior Pet Care Experience
                    </label>
                    <input
                      type="text"
                      value={form.pet_experience}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, pet_experience: e.target.value }))
                      }
                      className="w-full h-10 px-3 rounded-xl bg-white border border-[#1e3a2a]/20 text-sm text-[#1e3a2a]"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#1e3a2a]/75 mb-1">
                      Why do you want to adopt {selectedPet.name} &amp; how will you care for them? *
                    </label>
                    <textarea
                      required
                      rows={3}
                      value={form.reason}
                      onChange={(e) => setForm((p) => ({ ...p, reason: e.target.value }))}
                      placeholder="Share details about daily meals, home space, vet care, and who will care for the pet during college hours..."
                      className="w-full p-3 rounded-xl bg-white border border-[#1e3a2a]/20 text-sm text-[#1e3a2a]"
                    />
                  </div>

                  <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
                    <span className="text-[11px] text-[#1e3a2a]/65">
                      Confirmation &amp; meetup notifications will be sent to {form.email || 'your email'}.
                    </span>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="inline-flex items-center gap-2 bg-[#1e3a2a] hover:bg-[#284d3a] disabled:opacity-60 text-[#efe6cf] px-6 py-3 rounded-full text-xs sm:text-sm font-semibold cursor-pointer"
                    >
                      {submitting ? (
                        'Submitting Application…'
                      ) : (
                        <>
                          Submit Adoption Application <ArrowRight size={15} />
                        </>
                      )}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Adoption;
