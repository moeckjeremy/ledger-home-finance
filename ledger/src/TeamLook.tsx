// Settings, Appearance, "Team Themes" (src/team.ts): find a team by name or upload its logo, see it,
// and use it as the look on this device. Also the logo that stands at the foot of the side menu.
import { useEffect, useState } from 'react';
import { api, useData } from './lib';
import { at } from './base';
import { Fold, Swap } from './ui';
import { t } from './i18n';
import { TEAM_FONTS, activeTeam, chooseTeamLogo, forgetKept, hasSecondLogo, keptTeams, readTeam, removeTeam, saveTeam, setSecondLogo, teamLogo, teamLogos, teamTone, useKept, type FoundTeam, type TeamMeta } from './team';

type Found = FoundTeam;

export function TeamLook({ inUse, use, standard, scheme }: { inUse: boolean; use: () => void; standard: () => void; scheme?: React.ReactNode }) {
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
  const take = async (blob: Blob, name: string, known?: { team?: string; second?: string; light?: Blob | null; mark2?: Blob | null; mark2Light?: Blob | null }) => { const m = await chooseTeamLogo(blob, name, known); setTeam(m); setFound(null); setQ(''); setPicking(false); setWay('name'); use(); };
  // A team's own website: its name, its colors and the logos it uses, read by the server (server/team.js).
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
  // A second logo chosen by hand, for a team that came from an upload or a website (or to replace the list's).
  const addSecond = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; e.target.value = '';
    if (!file) return;
    setErr(''); setBusy('second');
    try { await setSecondLogo(file); setTeam(readTeam()); if (inUse) use(); } catch (e: any) { setErr(e.message); }
    setBusy('');
  };
  const dropSecond = async () => { await setSecondLogo(null); setTeam(readTeam()); if (inUse) use(); };
  // Its colors alone, for a logo already chosen.
  const useSiteColors = () => { if (site?.color) { change({ team: site.color, second: site.alt || '' }); } };
  const [kept, setKept] = useState(keptTeams);
  useEffect(() => { const again = () => { setKept(keptTeams()); setTeam(readTeam()); }; addEventListener('ledger-team', again); return () => removeEventListener('ledger-team', again); }, []);
  // Reading the name off the logo is offered only where the AI features are ready, and only when pressed.
  const { data: ai } = useData<{ ready: boolean }>('/api/cfo');
  const [naming, setNaming] = useState(false);
  const readName = async () => {
    setErr(''); setNaming(true);
    try { const r = await api('/api/team/read-name', { method: 'POST', body: { image: teamLogo() } }); if (r.name) change({ name: r.name }); else setErr(t('No name could be read from that logo. Type it in the box.')); }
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
      // A second mark, where the team has one (a mascot beside a monogram): the version for dark pages, and the one for light.
      let mark2: Blob | null = null, mark2Light: Blob | null = null;
      if (f.second) { try { mark2 = await fetchOne(f.second); } catch { /* one logo is enough */ } }
      if (mark2 && f.secondLight) { try { mark2Light = await fetchOne(f.secondLight); } catch { /* the one serves both */ } }
      await take(dark || plain, f.name, { team: f.color, second: f.alt, light: dark ? plain : null, mark2, mark2Light });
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
  // The section shows one thing at a time: the ways to pick a team, or the team chosen with its adjustments folded away.
  const [picking, setPicking] = useState(false);
  const [way, setWay] = useState<'name' | 'site'>('name');
  const choosing = !team || picking;
  const FILES = 'image/png,image/webp,image/jpeg,image/gif,image/svg+xml';
  const two = hasSecondLogo();
  const logosAs = team?.solo ? 'solo' : team?.swap ? 'swap' : 'both';
  const font = TEAM_FONTS.find((f) => f.id === team?.font);
  return (
    <div className="look-row look-team" data-go="team-look">
      {team && tone && (
        <div className={`team-preview ${tone.light ? 'light' : ''}`} style={{ background: `linear-gradient(160deg, ${tone.colors.join(', ')})` }}>
          <img src={teamLogos().main} alt="" />
          {two && <img src={teamLogos().second} alt="" />}
          <span><b>{team.name || t('Your team')}</b><small>{inUse ? t('In use on this device') : t('Not in use')}</small></span>
        </div>
      )}
      {team && !picking && (
        <div className="add-actions">
          {!inUse && <button type="button" className="primary" onClick={use}>{t('Use it again')}</button>}
          <button type="button" data-go="team-change" onClick={() => { setPicking(true); setErr(''); }}>{t('Change team')}</button>
          {inUse && <button type="button" onClick={standard}>{t('Back to the standard look')}</button>}
        </div>
      )}
      {kept.length > 1 && (
        <div className="team-kept" data-go="team-kept">
          <small>{t('Your teams (tap one to switch)')}</small>
          <div>
            {kept.map((k) => (
              <span key={k.logo} className={k.current && inUse ? 'on' : ''}>
                <button type="button" title={k.name || t('A team')} aria-label={k.name ? t('Use {team}', { team: k.name }) : t('Use this team')} onClick={() => { const m = useKept(k.logo); if (m) { setTeam(m); setPicking(false); use(); } }}><img src={k.logo} alt="" /></button>
                {!(k.current) && <button type="button" className="team-kept-x" aria-label={k.name ? t('Forget {team}', { team: k.name }) : t('Forget this team')} onClick={() => forgetKept(k.logo)}>×</button>}
              </span>
            ))}
          </div>
        </div>
      )}
      {choosing && (
        <div className="team-pick" data-go="team-pick">
          {!team && <small>{t("Dress Ledger in your team's colors: its logo large and soft behind the page, and on a computer at the foot of the side menu. Kept on this device only.")}</small>}
          {way === 'name' ? (
            <form className="token-form" onSubmit={search} noValidate>
              <label className="field grow"><span>{team ? t('Find a different team') : t('Find your team')}</span><input type="text" value={q} maxLength={80} placeholder="Razorbacks, Kansas City Royals…" onChange={(e) => { setQ(e.target.value); setErr(''); }} /></label>
              <button type="submit" className="primary" disabled={busy !== '' || q.trim().length < 2}><Swap>{busy === 'search' ? t('Looking…') : t('Find')}</Swap></button>
            </form>
          ) : (
            <form className="token-form" onSubmit={readSite} noValidate data-go="team-site">
              <label className="field grow"><span>{t("Your team's or school's website")}</span><input type="text" inputMode="url" autoCapitalize="none" spellCheck={false} value={siteUrl} maxLength={300} placeholder="yourschool.org/athletics" onChange={(e) => { setSiteUrl(e.target.value); setErr(''); }} /></label>
              <button type="submit" className="primary" disabled={busy !== '' || siteUrl.trim().length < 4}><Swap>{busy === 'site' ? t('Reading it…') : t('Read the site')}</Swap></button>
            </form>
          )}
          {way === 'name' && found && (found.length === 0 ? <small>{t('No team found by that name. Try its city, school or nickname ("Arkansas", "Razorbacks", "Royals"), or use its website or a logo of your own.')}</small> : (
            <>
              <small>{t('Choose your team.')}</small>
              <div className="team-found">
                {found.map((f) => (
                  <button type="button" key={f.logo} disabled={busy !== ''} onClick={() => pick(f)}>
                    <img src={at(`/api/team/logo?raw=1&src=${encodeURIComponent(f.logo)}`)} alt="" />
                    <b>{f.name}</b>
                    <small>{busy === f.logo ? t('Fetching its logo…') : f.league}</small>
                  </button>
                ))}
              </div>
            </>
          ))}
          {way === 'site' && site && (
            <div className="team-site">
              <b>{site.name}</b>
              {site.color
                ? <small>{t('Its colors:')} <i style={{ background: site.color }} />{site.alt && <i style={{ background: site.alt }} />} {team && <button type="button" className="link" onClick={() => { useSiteColors(); setPicking(false); }}>{t('Use just these colors with my current logo')}</button>}</small>
                : <small>{t('No colors could be read from the site, so they will be taken from the logo.')}</small>}
              {site.logos.length === 0 ? <small>{t('No logo was found on that page. Upload one instead; the colors above can still be used.')}</small> : (
                <>
                  <small>{t('Choose the logo to use.')}</small>
                  <div className="team-found">
                    {site.logos.map((l, n) => (
                      <button type="button" key={n} disabled={busy !== ''} onClick={() => pickSite(l)}><img src={`data:${l.type};base64,${l.data}`} alt="" /><small>{busy === l.data.slice(0, 40) ? t('Preparing…') : site.site}</small></button>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
          <div className="team-ways">
            <span>{t('Or:')}</span>
            {way === 'name'
              ? <button type="button" className="link" data-go="team-by-site" onClick={() => { setWay('site'); setErr(''); }}>{t('use its website')}</button>
              : <button type="button" className="link" onClick={() => { setWay('name'); setErr(''); }}>{t('find it by name')}</button>}
            <label className="link" data-go="team-upload">{busy === 'upload' ? t('preparing…') : t('upload a logo')}<input type="file" accept={FILES} disabled={busy !== ''} onChange={upload} hidden /></label>
            {team && <button type="button" className="link" onClick={() => { setPicking(false); setFound(null); setSite(null); setErr(''); }}>{team.name ? t('keep {team}', { team: team.name }) : t('keep this team')}</button>}
          </div>
          <details className="team-fine">
            <summary>{t('What this sends, and where the logo is kept')}</summary>
            <small>{t("Ledger looks your team up in a list of college and professional teams that its server keeps, so what you type goes nowhere else. The logos shown, and the one you choose, are fetched by your Ledger's server from the sports site the list came from (ESPN, or TheSportsDB for a team the list doesn't have), so that site never sees this device. The logo is then kept in this browser, with the last few teams you chose. A website you give is read once by your Ledger's server, which that site sees as an ordinary visit. A logo you upload is sent nowhere, unless you press \"Read it from the logo\", which sends that logo to your AI to read its name. A plain or shaded box behind an uploaded logo is removed for you; a logo with a see-through background still works best. Team names and logos belong to their teams.")}</small>
          </details>
        </div>
      )}
      {err && <small className="bad" role="alert">{err}</small>}
      {team && !picking && (
        <div className="team-own" data-go="team-own" style={{ '--team-c': team.team } as React.CSSProperties}>
          <div className="team-own-head">
            <b>{team.name ? t('Make {team} your own', { team: team.name }) : t('Make your team your own')}</b>
            <span className="team-own-dots" aria-hidden="true"><i style={{ background: team.team }} />{team.second && <i style={{ background: team.second }} />}</span>
          </div>
        <div className="team-folds">
          <Fold plain id="team-logos" title={t('Logos')} about={t("Edit how your team's logos appear in the app if more than one is found")} note={t('{logos}; {wash}', { logos: two ? (logosAs === 'solo' ? t('One of two in use') : logosAs === 'swap' ? t('Two, swapped') : t('Two')) : t('One'), wash: team.wash === 0 ? t('hidden behind the page') : t('{n}% behind the page', { n: team.wash }) })}>
            <div className="team-two" data-go="team-two">
              {two ? (
                <>
                  <label className="look-slider">{t('This team has two logos')}
                    <select value={logosAs} onChange={(e) => change({ swap: e.target.value === 'swap', solo: e.target.value === 'solo' })}>
                      <option value="both">{t('First small, second large and faint')}</option>
                      <option value="swap">{t('Second small, first large and faint')}</option>
                      <option value="solo">{t('The first one everywhere')}</option>
                    </select>
                  </label>
                  <small>{t("Small is the side menu and the + button on a phone; large and faint is behind the page and in the phone's menu.")}</small>
                  <div className="add-actions">
                    <label className={`button ${busy === 'second' ? 'busy' : ''}`}>{busy === 'second' ? t('Preparing…') : t('Use a different second logo')}<input type="file" accept={FILES} disabled={busy !== ''} onChange={addSecond} hidden /></label>
                    <button type="button" onClick={dropSecond}>{t('Remove the second logo')}</button>
                  </div>
                </>
              ) : (
                <div className="add-actions">
                  <label className={`button ${busy === 'second' ? 'busy' : ''}`}>{busy === 'second' ? t('Preparing…') : t('Add a second logo')}<input type="file" accept={FILES} disabled={busy !== ''} onChange={addSecond} hidden /></label>
                  <small>{t('A mascot beside a monogram, say. It is used large and faint behind the page; the first logo keeps the small spots.')}</small>
                </div>
              )}
            </div>
            <label className="look-slider">{t('How strongly the logo shows behind the page')}<input type="range" min={0} max={60} step={1} value={team.wash} onChange={(e) => change({ wash: Number(e.target.value) })} /><span>{team.wash === 0 ? t('Not at all') : `${team.wash}%`}</span></label>
            <label className="look-slider">{t('The logo behind the page')}
              <select value={team.shape} onChange={(e) => change({ shape: e.target.value as TeamMeta['shape'] })}><option value="color">{t('In its own colors')}</option><option value="pale">{t('As a pale outline of its shape')}</option></select>
            </label>
            <label className="check"><input type="checkbox" checked={team.corner} onChange={(e) => change({ corner: e.target.checked })} /> {t('Show the logo at the foot of the side menu (on a computer)')}</label>
          </Fold>
          <Fold plain id="team-colors" title={t('Colors')} about={t("Edit how your team's colors appear in the app")} note={team.second ? t('Two colors') : t('One color')}>
            <div className="team-colors">
              <label>{t('Team color')}<input type="color" value={team.team} onChange={(e) => change({ team: e.target.value })} /></label>
              <label>{t('Second color')}<input type="color" value={team.second || team.team} onChange={(e) => change({ second: e.target.value })} /></label>
              {team.second && <button type="button" className="link" onClick={() => change({ second: '' })}>{t('No second color')}</button>}
            </div>
            {scheme}
          </Fold>
          <Fold plain id="team-name" title={t('Name')} about={t('Edit how the team name appears on your dashboard')} note={team.name ? (team.banner ? t('{team}, across the dashboard', { team: team.name }) : t('{team}, not shown on the dashboard', { team: team.name })) : t('Not typed yet')}>
            <div className="team-name-row">
              <label className="field grow"><span>{t('Team name')}</span><input type="text" value={team.name} maxLength={60} placeholder={t("Type your team's name")} onChange={(e) => change({ name: e.target.value })} /></label>
              {ai?.ready && <button type="button" disabled={naming} onClick={readName} title={t('Sends this logo to the AI you have set up, to read the name written on it')}>{naming ? t('Reading…') : t('Read it from the logo')}</button>}
            </div>
            <label className="check"><input type="checkbox" checked={team.banner} onChange={(e) => change({ banner: e.target.checked })} /> {t("Write the team's name across the top of the dashboard (on a computer)")}</label>
            {team.banner && (
              <label className="look-slider">{t('Lettering for the name')}
                <select value={team.font} onChange={(e) => change({ font: e.target.value })}>{TEAM_FONTS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}</select>
                <span className="team-name-try" style={font?.css as React.CSSProperties}>{team.name || t('Your team')}</span>
              </label>
            )}
          </Fold>
        </div>
          <p className="team-own-foot"><button type="button" className="link danger" onClick={() => { removeTeam(); setTeam(null); if (inUse) standard(); }}>{t('Remove this team')}</button></p>
        </div>
      )}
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
