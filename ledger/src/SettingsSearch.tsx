// The box at the top of Settings (2026-11-26). Settings has grown to about twenty sections, and people
// look for a thing by their own word for it ("bank", "dark", "backup"), which is often not the section's
// title. So each place carries a few everyday words, typing shrinks the page to the places that match, and
// choosing one opens its section and rings it, the way "Show me" links do.
//
// Under the box, "You open most" keeps the sections this device opens most often one tap away, so the
// regulars need no search at all (localStorage `ledger-settings-used`, per device: a count per section).
// Nothing here is sent anywhere.
import { useEffect, useRef, useState } from 'react';
import { goTo, type Go } from './go';
import { COLORWAYS } from './appearance';
import { deviceWord } from './PhoneApp';
import { t, plural, lang } from './i18n';

type Place = { id: string; title: string; why: string; words: string; go: Go };
const fold = (id: string, inner?: string, at?: string): Go => ({ page: 'connections', fold: inner ? [id, inner] : id, at });

// `id` is the section's fold id where it has one; that is also what "You open most" counts.
// Inside the iPhone and iPad app the Apple Pay section also switches on adding a purchase by voice.
const VOICE = !!(window as any).ledgerApp && !(window as any).ledgerApp.mac;
// The device as a phrase ("this iPhone"), the same words Settings uses.
const thisDevice = () => { const d = deviceWord(); return d === 'Mac' ? t('this Mac') : d === 'iPad' ? t('this iPad') : t('this iPhone'); };
// Titles and lines are in the chosen language (choosing another reloads the page). The words before " | " are English;
// after it, Spanish and French, searched only when the page is in one of them, so an English search finds what it always did.
const wordsOf = (p: Place) => (lang() === 'en' ? p.words.split(' | ')[0] : p.words.replace(' | ', ' '));
const PLACES: Place[] = [
  { id: 'language', title: t('Language'), why: t('English, Spanish or French on this device'), words: 'language english spanish french translate translation | idioma español espanol inglés francés traducir langue anglais espagnol français francais traduire', go: { page: 'connections', fold: 'language', at: '[data-go="language"]' } },
  { id: 'look', title: t('Appearance'), why: t('Color themes, holiday scenes, a team or a photo of your own'), words: 'theme background wallpaper scene holiday christmas color color look style skin | tema fondo escena color apariencia aspecto estilo navidad thème fond scène couleur apparence style noël', go: { page: 'connections', at: '[data-go="appearance"]' } },
  { id: 'look-preset', title: t('Preset Color Theme'), why: t('In Appearance: Onyx, Ivory and the other still backdrops, with light or dark'), words: `preset color colorway theme onyx ivory dark light mode night plain ${COLORWAYS.map((c) => c.label.toLowerCase()).join(' ')} | tema oscuro claro modo noche thème couleur sombre clair mode nuit`, go: { page: 'connections', fold: 'look-preset', at: '[data-go="look-preset"]' } },
  { id: 'look-custom', title: t('Custom Color Theme'), why: t('In Appearance: a backdrop from colors you choose'), words: 'custom own color color colors colors blend gradient theme | personalizado colores degradado tema personnalisé couleurs dégradé thème', go: { page: 'connections', fold: 'look-custom' } },
  { id: 'look-scenes', title: t('Holiday and Season Themes'), why: t('In Appearance: moving scenes, with their characters, fireworks, leaves and snow'), words: 'holiday season scene christmas thanksgiving halloween easter winter autumn spring summer snow leaves characters fireworks animation moving still motion | temporada escena fiestas navidad invierno otoño nieve hojas animación movimiento saison scène fêtes noël hiver automne neige feuilles animation mouvement', go: { page: 'connections', fold: 'look-scenes', at: '[data-go="look-scenes"]' } },
  { id: 'look-colors', title: t('Text, Size and Accent'), why: t('In Appearance: display size, typeface, text and accent color, and the fade between pages'), words: 'font typeface text size bigger larger smaller zoom accent fade animation page transition | letra tipografía tamaño texto acento más grande zoom police taille texte accent plus grand', go: { page: 'connections', fold: 'look-colors', at: '[data-go="look-general"]' } },
  { id: 'look-team', title: t("Team Themes"), why: t('In Appearance: your sports team as the look, from its logo'), words: 'team theme sports football basketball baseball college school mascot logo colors colors theme fan | equipo deportes futbol fútbol béisbol escuela logotipo équipe sport football hockey école logo', go: { page: 'connections', fold: 'look-team', at: '[data-go="team-look"]' } },
  { id: 'look-photo', title: t('Your Own Photo'), why: t('In Appearance: a picture of yours as the backdrop'), words: 'photo picture image wallpaper background custom | foto imagen fondo photo image fond', go: { page: 'connections', fold: 'look-photo' } },
  { id: 'password', title: t('Password'), why: t('Change your password, sign out, or give another adult a sign-in'), words: 'login log in sign in signin sign out signout logout security people person spouse partner user users devices | contraseña iniciar sesión cerrar sesión seguridad persona pareja usuario dispositivos mot de passe connexion déconnexion sécurité personne conjoint utilisateur appareils', go: { page: 'connections', fold: 'password', at: '[data-go="password"]' } },
  { id: 'passkeys', title: t('Passkeys'), why: t('Sign in with Face ID, Touch ID or your device PIN'), words: 'face id touch id fingerprint biometric passkey passwordless | llave de acceso huella biométrico clé d\'accès empreinte biométrique', go: { page: 'connections', fold: 'passkeys', at: '[data-go="passkeys"]' } },
  { id: 'bank', title: t('SimpleFIN Sync'), why: t('Connects your bank so purchases arrive by themselves'), words: 'bank banks connect connection sync token simplefin automatic link plaid feed | banco bancos conectar conexión sincronizar automático banque banques connecter connexion synchroniser automatique', go: fold('bank') },
  { id: 'card-credits', title: t('Card credits'), why: t("On Accounts: what's left of a credit card's credits before they run out, and its annual fee"), words: 'card credits credit perks statement annual fee dining travel hotel left expire expires runs out | tarjeta créditos beneficios anualidad cuota anual vence carte crédits avantages frais annuels expire', go: { page: 'accounts', at: '[data-go="card-credits-link"], [data-go~="card"] .more-btn' } },
  { id: 'accounts', title: t('Synced accounts'), why: t('The accounts your bank sends, and what kind each is'), words: 'bank account accounts type checking savings credit card loan mortgage kind | banco cuenta cuentas tipo débito ahorro tarjeta de crédito préstamo hipoteca banque compte comptes type chèques épargne carte de crédit prêt hypothèque', go: fold('accounts') },
  { id: 'budget-month', title: t('Budget month'), why: t('The day of the month your budget resets, such as payday'), words: 'reset day start date payday 15th 20th period cycle month begins calendar | día inicio fecha pago periodo ciclo mes calendario jour début date paie période cycle mois calendrier', go: fold('budget-month') },
  { id: 'currency', title: t('Currency'), why: t('Pounds, euros, dollars: how amounts are written'), words: 'money symbol pound euro dollar yen country international | dinero moneda símbolo peso euro dólar país argent devise monnaie symbole dollar pays', go: fold('currency') },
  { id: 'import', title: t('Import a file'), why: t('A file downloaded from your bank, or a statement to read'), words: 'bank csv upload file statement pdf spreadsheet export apple card history | banco archivo subir estado de cuenta hoja de cálculo historial banque fichier téléverser relevé chiffrier historique', go: fold('import') },
  { id: 'paydays', title: t('Paydays'), why: t('When each paycheck, benefits check or pension arrives'), words: 'paycheck paycheque pay salary wage wages income payday job employer social security pension benefits retired | pago nómina sueldo salario ingresos empleo pensión jubilado paie salaire revenu emploi employeur pension retraité', go: fold('paydays') },
  { id: 'gig', title: t('Side gig'), why: t('Income with no tax taken out, and how it pays'), words: 'side job freelance self-employed self employed tutoring contractor business 1099 gig jobs calendar | ingreso extra trabajo independiente autónomo clases calendario revenu d\'appoint travailleur autonome tutorat calendrier', go: fold('gig') },
  { id: 'rules', title: t('What Ledger has learned'), why: t('Rules for filing purchases and claiming them for tax'), words: 'rule rules category categories automatic filing merchant shop forget remembered | regla reglas categoría categorías automático comercio tienda olvidar règle règles catégorie catégories automatique marchand magasin oublier', go: fold('rules') },
  { id: 'phone-siri', title: t('What you can ask Siri'), why: t('The six things Siri can do with Ledger'), words: 'siri voice ask say speak hey shortcut hands free | siri voz preguntar decir atajo manos libres voix demander dire raccourci mains libres', go: { page: 'connections', fold: 'applepay', at: '[data-go="phone-siri"]' } },
  { id: 'move-here', title: t('Move this Ledger onto {device}', { device: thisDevice() }), why: t('Keep it on {device} instead of a server', { device: thisDevice() }), words: 'move transfer phone iphone ipad mac device app server keep own leave migrate | mover transferir teléfono dispositivo app servidor guardar migrar déplacer transférer téléphone appareil serveur garder migrer', go: fold('move-here') },
  { id: 'problems', title: t('Problem notes'), why: t('What went wrong, kept here, to paste into a report'), words: 'error errors problem problems bug crash broken not working log report trouble | error errores problema problemas falla no funciona registro reporte erreur erreurs problème problèmes bogue plantage ne fonctionne pas journal rapport', go: fold('problems') },
  { id: 'bring-in', title: t('Bring in a Ledger'), why: t('Replace this Ledger with one from a file'), words: 'restore bring in import whole ledger file move replace backup undo | restaurar traer importar archivo reemplazar respaldo deshacer restaurer importer fichier remplacer sauvegarde annuler', go: fold('bring-in') },
  { id: 'export', title: t('Download your data'), why: t('Your transactions or your whole Ledger as a file, and bringing one in'), words: 'backup back up export download csv spreadsheet excel copy save restore move transfer whole ledger file bring in | respaldo exportar descargar hoja de cálculo copia guardar restaurar archivo sauvegarde exporter télécharger chiffrier copie enregistrer restaurer fichier', go: fold('export') },
  { id: 'updates', title: t('Updates'), why: t('Whether a newer version of Ledger is out, and how to update'), words: 'update updating version upgrade new release docker latest how | actualizar actualización versión nueva mise à jour version nouvelle', go: fold('updates', undefined, '[data-go="how-to-update"]') },
  { id: 'erase', title: t('Delete everything'), why: t('Wipe your copy of Ledger for good'), words: 'delete erase wipe remove reset start over close account | borrar eliminar quitar reiniciar empezar de nuevo supprimer effacer retirer réinitialiser recommencer', go: fold('erase') },
  { id: 'family', title: t('Family requests'), why: t('Requests from family for their own copy, and reports they send'), words: 'family share sharing invite request approve copy copies feedback | familia compartir invitar solicitud aprobar copia comentarios famille partager inviter demande approuver copie commentaires', go: fold('family') },
  { id: 'applepay', title: VOICE ? t('Apple Pay and Siri') : t('Apple Pay purchases'), why: VOICE ? t('Add purchases when you tap to pay, or by asking Siri') : t('An iPhone reports each purchase as you tap to pay'), words: 'apple pay iphone shortcut tap wallet phone automatic siri voice speak say | iphone atajo pagar billetera teléfono automático voz raccourci payer portefeuille téléphone automatique voix', go: fold('applepay') },
  { id: 'taxes-on', title: t('Tax section'), why: t('Switch the US tax estimate on or off'), words: 'tax taxes irs off hide country outside united states | impuesto impuestos sat apagar ocultar país impôt impôts arc désactiver masquer pays', go: fold('taxes-on') },
  { id: 'allowance', title: t('Allowances'), why: t('A notebook of what you hold for each child'), words: 'kids children child allowance pocket money chores jars | hijos niños mesada domingo tareas alcancía enfants enfant allocation argent de poche tâches tirelire', go: fold('allowance') },
  { id: 'email', title: t('Summary email'), why: t('A short summary sent on the days you choose'), words: 'email mail gmail summary weekly daily send inbox recipients | correo resumen semanal diario enviar bandeja destinatarios courriel résumé hebdomadaire quotidien envoyer destinataires', go: fold('email') },
  { id: 'alerts', title: t('Email alerts'), why: t('Emails when checking runs low, a bill is due or a budget tips over'), words: 'alert alerts notification notifications notify warn warning low balance reminder reminders pay stub | alerta alertas notificación notificaciones aviso saldo bajo recordatorio recibo de nómina alerte alertes avis solde bas rappel talon de paie', go: fold('alerts') },
  { id: 'stmt-remind', title: t('Statement reminders'), why: t("Reminds you of this year's statements not yet uploaded"), words: 'statement statements reminder reminders remind debt card upload monthly ignore | estado de cuenta recordatorio deuda tarjeta subir mensual relevé relevés rappel dette carte téléverser mensuel', go: fold('stmt-remind') },
  { id: 'tips', title: t('Feature of the week'), why: t('The weekly suggestion in the side menu: switch it off, or bring back the ones you ignored'), words: 'tips suggestions highlight feature week hints ignore | consejos sugerencias función semana ignorar conseils suggestions fonction semaine ignorer', go: fold('tips') },
  { id: 'phone-app', title: t('App Preferences'), why: t('The iPhone or Mac app\'s auto-lock, notifications, and the widget or menu bar figure'), words: 'notifications notify remind reminder bill due banner preferences auto-lock iphone ipad mac menu bar app widget home screen phone ios glance lock face id touch id unlock passcode | notificaciones recordatorio pago preferencias bloqueo pantalla de inicio código widget notifications rappel facture préférences verrouillage écran d\'accueil code', go: fold('phone-app') },
  { id: 'share-someone', title: t('Share with someone'), why: t('Let a partner use this Ledger from their own Apple Account'), words: 'icloud cloud share sharing partner spouse wife husband family invite invitation someone person apple account together | compartir pareja esposa esposo familia invitar persona juntos partager conjoint épouse époux famille inviter personne ensemble', go: { page: 'connections', at: '[data-go="share-someone"]' } },
  { id: 'share-devices', title: t('Your other devices'), why: t('Use and change this Ledger on your other devices, through iCloud or a shared folder'), words: 'icloud cloud apple devices ipad iphone mac sync other device folder server nas shared drive self host | dispositivos sincronizar otro dispositivo carpeta servidor compartida appareils synchroniser autre appareil dossier serveur partagé', go: { page: 'connections', at: '[data-go="share-devices"]' } },
  { id: 'share-backups', title: t('Backups'), why: t('A locked copy in your own iCloud, or in a folder on a drive of your own'), words: 'icloud cloud backup backups back up restore copy folder drive server nas external password file | respaldo respaldos copia restaurar carpeta unidad servidor contraseña archivo sauvegarde sauvegardes copie restaurer dossier disque serveur mot de passe fichier', go: { page: 'connections', at: '[data-go="share-backups"]' } },
  { id: 'ha-sensors', title: t('Home Assistant sensors'), why: t('Let automations react to bills, a low balance or budgets'), words: 'home assistant sensor sensors automation automations ha | sensor sensores automatización automatizaciones capteur capteurs automatisation automatisations', go: fold('ha-sensors') },
  { id: 'ai', title: t('AI and logos'), why: t('Your Anthropic key, which model does what, privacy and logos'), words: 'ai claude anthropic key api cfo recap logo logos model cost privacy private receipts | ia clave modelo costo privacidad logotipos tickets ia clé modèle coût confidentialité logos reçus', go: fold('ai') },
  { id: 'ai-other', title: t('Use a different AI'), why: t('In AI and logos: Grok, ChatGPT, Gemini and others with your own key, or a model on your own computer'), words: 'ai other different grok xai chatgpt openai gpt gemini google mistral openrouter ollama lm studio local model llm own computer | ia otra diferente modelo local computadora propia ia autre différente modèle local ordinateur', go: fold('ai', 'ai-other', '[data-go="ai-other-fold"]') },
  { id: 'sharper-logos', title: t('Sharper logos'), why: t('In AI and logos: proper company logos with your own free Logo.dev key'), words: 'logo logos icon icons picture brand company logodev sharper better clean | logotipo logotipos ícono marca empresa mejor logo icône marque entreprise meilleur', go: fold('ai', 'ai-logos', '[data-go="sharper-logos"]') },
  { id: 'ai-names', title: t('Hide names from the AI'), why: t('In AI and logos: your names, employers, accounts and banks are sent as plain labels'), words: 'privacy private hide names anonymous scrub mask employer bank ai claude | privacidad privado ocultar nombres anónimo empleador banco confidentialité privé masquer noms anonyme employeur banque', go: fold('ai', 'ai-privacy', '[data-go="ai-names-part"]') },
  { id: 'ai-private', title: t('Keep some categories away from Claude'), why: t('In AI and logos: categories the AI never sees'), words: 'privacy private hide secret ai claude categories | privacidad privado ocultar secreto categorías confidentialité privé masquer secret catégories', go: fold('ai', 'ai-privacy', '[data-go="ai-private"]') },
  { id: 'vipkid', title: t('Class calendar'), why: t('Reads your booked classes to work out pay'), words: 'vipkid class classes calendar caldav booked | clase clases calendario reservadas cours calendrier réservés', go: fold('vipkid') },
];
// Everyday words offered before anything is typed, so nobody has to guess what to type.
const STARTERS = [t('Bank'), t('Password'), t('Colors'), t('Paycheck'), t('Email'), t('Backup')];

const there = (p: Place) => {
  const f = p.go.fold ? (Array.isArray(p.go.fold) ? p.go.fold[0] : p.go.fold) : '';
  // An inner section of Appearance or AI is there whenever its parent is.
  // iCloud backup is only for a Ledger kept inside one of the apps.
  if (p.id === 'phone-siri' && !(VOICE && Number((window as any).ledgerApp?.build) >= 160)) return false;
  if (p.id.startsWith('look-')) return !!document.querySelector('[data-go="appearance"]');
  return !!document.querySelector(f ? `[data-fold="${f}"]` : p.go.at || 'x-none');
};
const readUsed = (): Record<string, number> => { try { const v = JSON.parse(localStorage.getItem('ledger-settings-used') || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; } };
const norm = (s: string) => s.toLowerCase().replace(/colour/g, 'color').trim();

/** The text with the typed word marked where it appears. */
function Marked({ text, q }: { text: string; q: string }) {
  const i = q ? text.toLowerCase().indexOf(q.toLowerCase()) : -1;
  return i < 0 ? <>{text}</> : <>{text.slice(0, i)}<mark>{text.slice(i, i + q.length)}</mark>{text.slice(i + q.length)}</>;
}

/** The places in Settings that match what was typed, best first, for the search that covers everything. It
 *  can't tell which sections this copy has (that is only known on the Settings page itself). */
export function searchSettings(q: string): Place[] {
  const term = norm(q);
  if (!term) return [];
  const score = (p: Place) => term.split(/\s+/).reduce((a, t0) => {
    const t = t0.length > 3 && t0.endsWith('s') ? t0.slice(0, -1) : t0;
    const title = norm(p.title), words = norm(wordsOf(p)), why = norm(p.why);
    const one = title.startsWith(t) ? 4 : title.includes(t) ? 3 : words.includes(t) ? 2 : why.includes(t) ? 1 : 0;
    return one && a >= 0 ? a + one : -1;
  }, 0);
  return PLACES.map((p) => ({ p, s: score(p) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).map((x) => x.p);
}

export function SettingsSearch() {
  const [q, setQ] = useState('');
  const [used, setUsed] = useState(readUsed);
  const [focused, setFocused] = useState(false);
  const [, redraw] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const bump = (id: string) => {
    const next = { ...readUsed() }; next[id] = (next[id] || 0) + 1;
    try { localStorage.setItem('ledger-settings-used', JSON.stringify(next)); } catch { /* private window: lasts until reload */ }
    setUsed(next);
  };
  // While something is typed, the rest of Settings steps aside (it stays loaded, so nothing typed there is lost).
  useEffect(() => { box.current?.parentElement?.classList.toggle('searching', !!q.trim()); }, [q]);
  useEffect(() => {
    const page = box.current?.parentElement;
    if (!page) return;
    // A section opened by hand counts toward "You open most". The count is taken as the click passes, while
    // the heading still says whether it was shut.
    const on = (e: Event) => {
      const head = (e.target as HTMLElement).closest?.('.fold-head');
      const id = head?.closest('[data-fold]')?.getAttribute('data-fold');
      if (head && id && head.getAttribute('aria-expanded') === 'false' && PLACES.some((p) => p.id === id)) bump(id);
    };
    page.addEventListener('click', on);
    // Which sections this copy has is only known once the page has drawn them.
    const t = setTimeout(() => redraw((n) => n + 1), 600);
    return () => { page.removeEventListener('click', on); clearTimeout(t); page.classList.remove('searching'); };
  }, []);

  const term = norm(q);
  const places = PLACES.filter(there);
  const hits = !term ? [] : places
    .map((p) => {
      const title = norm(p.title), why = norm(p.why), words = norm(wordsOf(p)).split(' ');
      // "colors" should find "color", "banks" should find "bank".
      const one = (t: string) => (title.startsWith(t) ? 4 : title.includes(t) ? 3 : words.some((w) => w.startsWith(t)) || norm(wordsOf(p)).includes(t) ? 2 : why.includes(t) ? 1 : 0);
      const score = Math.max(one(term), term.length > 3 && term.endsWith('s') ? one(term.slice(0, -1)) : 0);
      return { p, score };
    })
    .filter((x) => x.score > 0).sort((a, b) => b.score - a.score).map((x) => x.p);
  const most = places.filter((p) => (used[p.id] || 0) >= 2).sort((a, b) => used[b.id] - used[a.id]).slice(0, 4);
  // The box lets go of the typing first: Safari's engine keeps a focused box in view, and would scroll back up to it
  // straight after the jump lands.
  const open = (p: Place) => { (document.activeElement as HTMLElement | null)?.blur?.(); setQ(''); bump(p.id); setTimeout(() => goTo(p.go), 30); };

  return (
    <div className="settings-search" ref={box}>
      <label className="settings-search-box">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
        <input type="search" value={q} placeholder={t('What do you want to change?')} aria-label={t('Search settings')} autoComplete="off" enterKeyHint="search"
          onChange={(e) => setQ(e.target.value)} onFocus={() => setFocused(true)} onBlur={() => setTimeout(() => setFocused(false), 200)}
          onKeyDown={(e) => { if (e.key === 'Escape') setQ(''); if (e.key === 'Enter' && hits[0]) { (e.target as HTMLInputElement).blur(); open(hits[0]); } }} />
        {q && <button type="button" className="link" aria-label={t('Clear the search')} onClick={() => setQ('')}>{t('Clear')}</button>}
      </label>
      {!term && most.length > 0 && (
        <div className="settings-chips"><small>{t('You open most')}</small>
          {most.map((p) => <button key={p.id} type="button" className="chip" onClick={() => open(p)}>{p.title}</button>)}
          <button type="button" className="link settings-forget" onClick={() => { try { localStorage.removeItem('ledger-settings-used'); } catch { /* nothing kept */ } setUsed({}); }}>{t('Forget these')}</button>
        </div>
      )}
      {!term && (focused || most.length === 0) && (
        <div className="settings-chips"><small>{t('People often look for')}</small>
          {STARTERS.map((w) => <button key={w} type="button" className="chip" onMouseDown={(e) => e.preventDefault()} onClick={() => setQ(w.toLowerCase())}>{w}</button>)}
        </div>
      )}
      {term && (
        <div className="settings-hits" role="list">
          <small>{hits.length === 0 ? t('Nothing in Settings matches that.') : plural(hits.length, '{n} place', '{n} places')}</small>
          {hits.map((p) => (
            <button key={p.id} type="button" role="listitem" className="settings-hit" onClick={() => open(p)}>
              <span className="grow"><b><Marked text={p.title} q={q.trim()} /></b><small><Marked text={p.why} q={q.trim()} /></small></span><span aria-hidden="true">›</span>
            </button>
          ))}
          {hits.length === 0 && <p className="sub">{t('Try another word, or clear the box to see every section. Budgets, bills, debts and taxes are changed on their own pages, not here.')}</p>}
        </div>
      )}
    </div>
  );
}
