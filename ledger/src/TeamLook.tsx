// Settings, Appearance, "Team Theme" (src/team.ts): find a team by name or upload its logo, see it,
// and use it as the look on this device. Also the logo that stands at the foot of the side menu.
import { useEffect, useState } from 'react';
import { api, useData } from './lib';
import { TEAM_FONTS, activeTeam, chooseTeamLogo, forgetKept, keptTeams, readTeam, removeTeam, saveTeam, teamLogo, teamTone, useKept, type FoundTeam, type TeamMeta } from './team';

type Found = FoundTeam;

export function TeamLook({ inUse, use, standard }: { inUse: boolean; use: () => void; standard: () => void }) {
  const [team, setTeam] = useState<TeamMeta | null>(readTeam);
  const [q, setQ] = useState('');
  const [found, setFound] = useState<Found[] | null>(null);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const search = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(''); setBusy('search');
    try { setFound((await api(`/api/team/search?q=${encodeURIComponent(q.trim())}`)).teams); } catch (e: any) { setErr(e.message); setFound(null); }
    setBusy('');
  };
  const take = async (blob: Blob, name: string, known?: { team?: string; second?: string; light?: Blob | null }) => { const m = await chooseTeamLogo(blob, name, known); setTeam(m); setFound(null); setQ(''); use(); };
  // A team's own website: its name, its colours and the logos it uses, read by the server (server/team.js).
  const [siteUrl, setSiteUrl] = useState('');
  const [site, setSite] = useState<{ name: string; site: string; color: string; alt: string; logos: { type: string; data: string }[] } | null>(null);
  const readSite = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(''); setBusy('site'); setSite(null);
    try { setSite(await api(`/api/team/site?url=${encodeURIComponent(siteUrl.trim())}`)); } catch (e: any) { setErr(e.message); }
    setBusy('');
  };
  const pickSite = async (l: { type: string; data: string }) => {
    if (!site) return;
    setErr(''); setBusy(l.data.slice(0, 40));
    try { await take(new Blob([Uint8Array.from(atob(l.data), (ch) => ch.charCodeAt(0))], { type: l.type }), site.name, { team: site.color, second: site.alt }); setSite(null); setSiteUrl(''); }
    catch (e: any) { setErr(e.message); }
    setBusy('');
  };
  // Its colours alone, for a logo already chosen.
  const useSiteColours = () => { if (site?.color) { change({ team: site.color, second: site.alt || '' }); } };
  const [kept, setKept] = useState(keptTeams);
  useEffect(() => { const again = () => { setKept(keptTeams()); setTeam(readTeam()); }; addEventListener('ledger-team', again); return () => removeEventListener('ledger-team', again); }, []);
  // Reading the name off the logo is offered only where the AI features are ready, and only when pressed.
  const { data: ai } = useData<{ ready: boolean }>('/api/cfo');
  const [naming, setNaming] = useState(false);
  const readName = async () => {
    setErr(''); setNaming(true);
    try { const r = await api('/api/team/read-name', { method: 'POST', body: { image: teamLogo() } }); if (r.name) change({ name: r.name }); else setErr("No name could be read from that logo. Type it in the box."); }
    catch (e: any) { setErr(e.message); }
    setNaming(false);
  };
  const pick = async (f: Found) => {
    setErr(''); setBusy(f.logo);
    try {
      // The version drawn for dark pages and the ordinary one are both kept, so the look works light or dark.
      const fetchOne = async (src: string) => { const r = await api(`/api/team/logo?src=${encodeURIComponent(src)}`); return new Blob([Uint8Array.from(atob(r.data), (ch) => ch.charCodeAt(0))], { type: r.type }); };
      const plain = await fetchOne(f.logo);
      let dark: Blob | null = null;
      if (f.dark) { try { dark = await fetchOne(f.dark); } catch { /* the ordinary one serves both */ } }
      await take(dark || plain, f.name, { team: f.color, second: f.alt, light: dark ? plain : null });
    } catch (e: any) { setErr(e.message); }
    setBusy('');
  };
  const upload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; e.target.value = '';
    if (!file) return;
    setErr(''); setBusy('upload');
    // A file's name says nothing useful ("images", "IMG_2041"), so an uploaded logo starts with no name: it is typed, or read from the logo.
    try { await take(file, ''); } catch (e: any) { setErr(e.message); }
    setBusy('');
  };
  const change = (c: Partial<TeamMeta>) => { if (!team) return; const m = { ...team, ...c }; setTeam(m); saveTeam(m); if (inUse) use(); };
  const tone = team ? teamTone(team, document.documentElement.dataset.scheme === 'light' && inUse) : null;
  return (
    <div className="look-row look-team" data-go="team-look">
      <small>Dress Ledger in your team's colours. Find a college or professional team by name, or upload a logo (your school's, say): Ledger takes the colours from the logo, lays it large and soft behind the page, and on a computer stands it at the foot of the side menu. It is kept on this device only.</small>
      {team && tone && (
        <div className={`team-preview ${tone.light ? 'light' : ''}`} style={{ background: `linear-gradient(160deg, ${tone.colors.join(', ')})` }}>
          <img src={teamLogo()} alt="" />
          <span><b>{team.name || 'Your team'}</b><small>{inUse ? 'In use on this device' : 'Not in use'}</small></span>
        </div>
      )}
      {kept.length > 1 && (
        <div className="team-kept" data-go="team-kept">
          <small>Your teams (tap one to switch)</small>
          <div>
            {kept.map((k) => (
              <span key={k.logo} className={k.current && inUse ? 'on' : ''}>
                <button type="button" title={k.name || 'A team'} aria-label={`Use ${k.name || 'this team'}`} onClick={() => { const m = useKept(k.logo); if (m) { setTeam(m); use(); } }}><img src={k.logo} alt="" /></button>
                {!(k.current) && <button type="button" className="team-kept-x" aria-label={`Forget ${k.name || 'this team'}`} onClick={() => forgetKept(k.logo)}>×</button>}
              </span>
            ))}
          </div>
        </div>
      )}
      {team && (
        <>
          <div className="team-name-row">
            <label className="field grow"><span>Team name</span><input type="text" value={team.name} maxLength={60} placeholder="Type your team's name" onChange={(e) => change({ name: e.target.value })} /></label>
            {ai?.ready && <button type="button" disabled={naming} onClick={readName} title="Sends this logo to the AI you have set up, to read the name written on it">{naming ? 'Reading…' : 'Read it from the logo'}</button>}
          </div>
          <div className="team-colours">
            <label>Team colour<input type="color" value={team.team} onChange={(e) => change({ team: e.target.value })} /></label>
            <label>Second colour<input type="color" value={team.second || team.team} onChange={(e) => change({ second: e.target.value })} /></label>
            {team.second && <button type="button" className="link" onClick={() => change({ second: '' })}>No second colour</button>}
          </div>
          <label className="look-slider">How strongly the logo shows behind the page<input type="range" min={0} max={60} step={1} value={team.wash} onChange={(e) => change({ wash: Number(e.target.value) })} /><span>{team.wash === 0 ? 'Not at all' : `${team.wash}%`}</span></label>
          <label className="look-slider">The logo behind the page
            <select value={team.shape} onChange={(e) => change({ shape: e.target.value as TeamMeta['shape'] })}><option value="colour">In its own colours</option><option value="pale">As a pale outline of its shape</option></select>
          </label>
          <small>The look is light or dark as chosen under "Light or dark, colours and typeface" below, or as this device is set.</small>
          <label className="check"><input type="checkbox" checked={team.banner} onChange={(e) => change({ banner: e.target.checked })} /> Write the team's name across the top of the dashboard (on a computer)</label>
          {team.banner && (
            <label className="look-slider">Lettering for the name
              <select value={team.font} onChange={(e) => change({ font: e.target.value })}>{TEAM_FONTS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}</select>
              <span className="team-name-try" style={TEAM_FONTS.find((f) => f.id === team.font)?.css as React.CSSProperties}>{team.name || 'Your team'}</span>
            </label>
          )}
          <label className="check"><input type="checkbox" checked={team.corner} onChange={(e) => change({ corner: e.target.checked })} /> Show the logo at the foot of the side menu (on a computer)</label>
          <div className="add-actions">
            {!inUse && <button type="button" className="primary" onClick={use}>Use it again</button>}
            {inUse && <button type="button" onClick={standard}>Back to the standard look</button>}
            <button type="button" onClick={() => { removeTeam(); setTeam(null); if (inUse) standard(); }}>Remove the team</button>
          </div>
        </>
      )}
      <form className="token-form" onSubmit={search} noValidate>
        <label className="field grow"><span>{team ? 'Find a different team' : 'Find your team'}</span><input type="text" value={q} maxLength={80} placeholder="Razorbacks, Kansas City Royals…" onChange={(e) => { setQ(e.target.value); setErr(''); }} /></label>
        <button type="submit" className="primary" disabled={busy !== '' || q.trim().length < 2}>{busy === 'search' ? 'Looking…' : 'Find'}</button>
      </form>
      {found && (found.length === 0 ? <small>No team found by that name. Try its city, school or nickname ("Arkansas", "Razorbacks", "Royals"), or upload a logo.</small> : (
        <>
          <small>Choose your team.</small>
          <div className="team-found">
            {found.map((f) => (
              <button type="button" key={f.logo} disabled={busy !== ''} onClick={() => pick(f)}>
                <img src={f.logo} loading="lazy" referrerPolicy="no-referrer" alt="" />
                <b>{f.name}</b>
                <small>{busy === f.logo ? 'Fetching its logo…' : f.league}</small>
              </button>
            ))}
          </div>
        </>
      ))}
      <form className="token-form" onSubmit={readSite} noValidate data-go="team-site">
        <label className="field grow"><span>Or use your team's or school's website</span><input type="text" inputMode="url" autoCapitalize="none" spellCheck={false} value={siteUrl} maxLength={300} placeholder="yourschool.org/athletics" onChange={(e) => { setSiteUrl(e.target.value); setErr(''); }} /></label>
        <button type="submit" disabled={busy !== '' || siteUrl.trim().length < 4}>{busy === 'site' ? 'Reading it…' : 'Read the site'}</button>
      </form>
      {site && (
        <div className="team-site">
          <b>{site.name}</b>
          {site.color
            ? <small>Its colours: <i style={{ background: site.color }} />{site.alt && <i style={{ background: site.alt }} />} {team && <button type="button" className="link" onClick={useSiteColours}>Use just these colours with my current logo</button>}</small>
            : <small>No colours could be read from the site, so they will be taken from the logo.</small>}
          {site.logos.length === 0 ? <small>No logo was found on that page. Upload one instead; the colours above can still be used.</small> : (
            <>
              <small>Choose the logo to use.</small>
              <div className="team-found">
                {site.logos.map((l, n) => (
                  <button type="button" key={n} disabled={busy !== ''} onClick={() => pickSite(l)}><img src={`data:${l.type};base64,${l.data}`} alt="" /><small>{busy === l.data.slice(0, 40) ? 'Preparing…' : site.site}</small></button>
                ))}
              </div>
            </>
          )}
        </div>
      )}
      <div className="add-actions">
        <label className={`button ${busy === 'upload' ? 'busy' : ''}`}>{busy === 'upload' ? 'Preparing…' : 'Upload a logo instead'}<input type="file" accept="image/png,image/webp,image/jpeg,image/gif,image/svg+xml" disabled={busy !== ''} onChange={upload} hidden /></label>
      </div>
      {err && <small className="bad" role="alert">{err}</small>}
      <small>Ledger looks your team up in a list of college and professional teams that its server keeps, so what you type goes nowhere else. The logos shown, and the one you choose, are loaded from the sports site the list came from (ESPN, or TheSportsDB for a team the list doesn't have). The logo is then kept in this browser, with the last few teams you chose. A website you give is read once by your Ledger's server, which that site sees as an ordinary visit. A logo you upload is sent nowhere, unless you press "Read it from the logo", which sends that logo to your AI to read its name. A plain or shaded box behind an uploaded logo is removed for you; a logo with a see-through background still works best. Team names and logos belong to their teams.</small>
    </div>
  );
}

/** The team in use on this device, kept up to date as the look changes. */
export function useTeam(): TeamMeta | null {
  const [team, setTeam] = useState<TeamMeta | null>(activeTeam);
  useEffect(() => {
    const again = () => setTeam(activeTeam());
    addEventListener('ledger-team', again); addEventListener('ledger-look', again);
    return () => { removeEventListener('ledger-team', again); removeEventListener('ledger-look', again); };
  }, []);
  return team;
}

/** The team's name across the top of the dashboard, in the lettering chosen. A computer only. */
export function TeamName() {
  const team = useTeam();
  if (!team || !team.banner || !team.name) return null;
  return <div className="team-name" aria-hidden="true" style={TEAM_FONTS.find((f) => f.id === team.font)?.css as React.CSSProperties}>{team.name}</div>;
}

/** The team's logo at the foot of the side menu, with nothing behind it. A computer only. */
export function TeamMark() {
  const team = useTeam();
  if (!team || !team.corner) return null;
  return <div className="team-mark" aria-hidden="true"><img src={teamLogo()} alt="" /></div>;
}
