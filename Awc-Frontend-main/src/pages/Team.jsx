import React, { useState, useEffect } from 'react';
import { team as fallbackTeam } from '../mock';
import { subscribeCmsCollection } from '../lib/awcFirestore';

const avatarColors = ['#e89670', '#1e3a2a', '#6b8e5a', '#c67b5c', '#3a5e48', '#a86c48', '#4a6d5a'];

const MemberCard = ({ m, i, big = false }) => (
  <div className={`p-5 sm:p-7 md:p-8 bg-[#efe6cf] rounded-2xl border border-[#1e3a2a]/10 ${big ? 'md:col-span-2' : ''}`}>
    <div className={`rounded-xl overflow-hidden flex items-center justify-center font-serif-display text-[#efe6cf] text-[48px] sm:text-[64px] md:text-[80px] ${big ? 'aspect-[16/9] sm:aspect-[16/7] min-h-[150px]' : 'aspect-square'}`} style={{ background: m.image ? 'transparent' : avatarColors[i % avatarColors.length] }}>
      {m.image ? (
        <img src={m.image} alt={m.name} className="w-full h-full object-cover hover:scale-105 transition-transform duration-700" referrerPolicy="no-referrer" />
      ) : (
        m.initials || (m.name ? m.name.split(' ').map(n => n[0]).join('') : 'AWC')
      )}
    </div>
    <div className="eyebrow text-[#1e3a2a]/55 mt-4 sm:mt-6">{m.role}</div>
    <h3 className="font-serif-display text-2xl sm:text-3xl mt-1.5 sm:mt-2 text-[#1e3a2a]">{m.name}</h3>
    <div className="mt-1 text-[13.5px] sm:text-[14px] text-[#1e3a2a]/70">{m.dept}</div>
    {m.bio && <p className="mt-3 sm:mt-4 text-[14px] sm:text-[14.5px] leading-relaxed text-[#1e3a2a]/75">{m.bio}</p>}
  </div>
);

const isFacultyFlag = (val) =>
  val === true || ['true', 'yes', '1'].includes(String(val ?? '').trim().toLowerCase());

const Team = () => {
  const [faculties, setFaculties] = useState([fallbackTeam.faculty]);
  const [members, setMembers] = useState(fallbackTeam.members);

  useEffect(() => {
    const unsub = subscribeCmsCollection('team', (rows) => {
      if (rows && rows.length > 0) {
        const facs = rows.filter((m) => isFacultyFlag(m.is_faculty));
        const mems = rows.filter((m) => !isFacultyFlag(m.is_faculty));
        if (facs.length > 0) setFaculties(facs);
        if (mems.length > 0) setMembers(mems);
      }
    });
    return () => unsub();
  }, []);

  return (
    <div className="pt-24 sm:pt-32">
      <section className="max-w-6xl mx-auto px-5 sm:px-6 lg:px-10 pt-8 sm:pt-16 pb-10 sm:pb-16">
        <div className="eyebrow hairline text-[#1e3a2a]/60">The people</div>
        <h1 className="font-serif-display text-[38px] sm:text-[46px] md:text-[84px] leading-[1.02] mt-4 sm:mt-6 text-[#1e3a2a] max-w-4xl">
          Ordinary students. <span className="italic-serif text-[#e89670]">Extraordinary hearts.</span>
        </h1>
      </section>

      <section className="max-w-6xl mx-auto px-5 sm:px-6 lg:px-10 pb-10 sm:pb-14">
        <div className="eyebrow text-[#1e3a2a]/55 mb-4 sm:mb-6">Faculty coordinator</div>
        <div className="grid md:grid-cols-2 gap-5 sm:gap-6">
          {faculties.map((fac, idx) => (
            <MemberCard key={fac.id || fac.name || idx} m={fac} i={idx} big />
          ))}
        </div>
      </section>

      <section className="max-w-7xl mx-auto px-5 sm:px-6 lg:px-10 pb-20 sm:pb-28">
        <div className="eyebrow text-[#1e3a2a]/55 mb-4 sm:mb-6">Core team · 2025–26</div>
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-5 sm:gap-6">
          {members.map((m, i) => (
            <MemberCard key={m.id || m.name || i} m={m} i={i + 1} />
          ))}
        </div>
      </section>
    </div>
  );
};

export default Team;
