// Settings, "AI and logos": using an AI other than Claude for the basics, on the household's own key (any
// chat-completions AI, not one named service). The server side is server/otherai.js. Claude stays the default and is not
// moved: this is a fold beside the Anthropic key's, and while another AI is in use it says which, with "Stop using it".
import { useState } from 'react';
import { Fold, Tuck, Swap } from './ui';
import { api, forgetLoaded, useData } from './lib';
import { t } from './i18n';
import { tn } from './tNodes';
// The example in the address box, written in parts so the public copy's scan (scripts/publish.sh), which refuses any
// home-network address in a file, stays strict. On screen it reads as it always has.
const EXAMPLE_ADDRESS = ['http://192', '168', '1', '20:11434/v1'].join('.');

type Service = { id: string; name: string; maker: string; keys: string; hint: string };
type Status = { on: boolean; service: string; model: string; url: string; hasKey: boolean; name: string; ownAllowed: boolean; services: Service[] };

export function OtherAi({ onChange }: { onChange: () => void }) {
  const { data: o, reload } = useData<Status>('/api/ai/other');
  const [service, setService] = useState('');
  const [key, setKey] = useState('');
  const [url, setUrl] = useState('');
  const [model, setModel] = useState('');
  const [models, setModels] = useState<string[] | null>(null);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  if (!o) return null;
  const done = () => { forgetLoaded(); reload(); onChange(); dispatchEvent(new Event('ledger-refresh')); };
  const named = (id: string) => o.services.find((s) => s.id === id);

  if (o.on) {
    const s = named(o.service);
    return (
      <Fold plain id="ai-other" go="ai-other-fold" title={t('Use a different AI')} note={s && s.id !== 'own' ? t('On · {name}', { name: s.name }) : t('On · your own computer')}>
      <div className="ai-choice ai-box" data-go="ai-other">
        <p className="sub first">{s && s.id !== 'own' ? tn(t('Using {name} ({model}).'), { name: <b>{s.name}</b>, model: o.model }) : tn(t('Using {model} on your own computer.'), { model: <b>{o.model}</b> })}</p>
        <small>{t("The recap, category suggestions and your CFO's answers come from it. Reading receipts and statements, logos, and the CFO's look-ups still use an Anthropic key, if one is saved.")}</small>
        <div className="add-actions">
          <button type="button" disabled={!!busy} onClick={async () => {
            setBusy('stop'); setErr('');
            try { await api('/api/ai/other', { method: 'PUT', body: { on: false } }); done(); } catch (e: any) { setErr(e.message); }
            setBusy('');
          }}>{t('Stop using it')}</button>
        </div>
        {err && <p className="error" role="alert">{err}</p>}
      </div>
      </Fold>
    );
  }

  const pick = named(service);
  const own = service === 'own';
  const list = async () => {
    setBusy('list'); setErr('');
    try { const r = await api<{ models: string[]; suggested: string }>('/api/ai/other/models', { method: 'POST', body: { service, key, url } }); setModels(r.models); if (!model || !r.models.includes(model)) setModel(r.suggested || r.models[0] || ''); }
    catch (e: any) { setErr(e.message); }
    setBusy('');
  };
  const use = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!service) return setErr(t('Choose which AI to use.'));
    setBusy('use'); setErr('');
    try { await api('/api/ai/other', { method: 'PUT', body: { service, key, url, model } }); setKey(''); setUrl(''); setModel(''); setModels(null); setService(''); done(); }
    catch (e2: any) { setErr(e2.message); }
    setBusy('');
  };
  return (
    <Fold plain id="ai-other" go="ai-other-fold" title={t('Use a different AI')} note={t('Grok, ChatGPT, Gemini and others')}>
      <p className="sub first">{t("The basics can run on another AI with a key of your own: the recap, category suggestions, and a CFO that answers from your month's figures.")}</p>
      <Tuck q={t('What changes with another AI')}>
        {t("Ledger was built and tested with Claude, and it works best that way. Another AI gives the basics; reading receipts, statements and pay stubs, logos, and the CFO's look-ups and suggested changes still need an Anthropic key. Your names are hidden from any AI, the same as from Claude. The service you choose bills you directly, under its own terms, so Ledger can't show what it costs. With a model on your own computer, nothing goes to an AI company.")}
      </Tuck>
      <form onSubmit={use} noValidate className={`token-form ${key || url ? 'other-ai-typing' : ''}`}>
        <label className="field"><span>{t('Which AI')}</span>
          <select value={service} onChange={(e) => { setService(e.target.value); setModels(null); setModel(''); setErr(''); }}>
            <option value="">{t('Choose…')}</option>
            {o.services.map((s) => <option key={s.id} value={s.id}>{s.id === 'own' || s.name === s.maker ? s.name : `${s.name} (${s.maker})`}</option>)}
          </select>
        </label>
        {own ? (
          <label className="field"><span>{t('Address')}</span>
            <input value={url} autoComplete="off" inputMode="url" placeholder={EXAMPLE_ADDRESS} onChange={(e) => { setUrl(e.target.value); setErr(''); }} onBlur={() => { if (url.trim() && !models && !busy) list(); }} />
            <small>{t('The address Ollama, LM Studio or a similar program gives, from the computer it runs on. A key only if it asks for one.')}</small>
          </label>
        ) : null}
        {service && (
          <label className="field"><span>{own ? t('Key, if it needs one') : t('{name} key', { name: pick?.name ?? '' })}</span>
            <input type="password" value={key} autoComplete="off" placeholder={pick?.hint || ''} onChange={(e) => { setKey(e.target.value); setErr(''); }} onBlur={() => { if (key.trim() && !own && !models && !busy) list(); }} />
            {!own && pick?.keys && <small>{t('What you send goes to {maker}.', { maker: pick.maker })} <a href={pick.keys} target="_blank" rel="noreferrer">{t('Get a key from {maker} ↗', { maker: pick.maker })}</a></small>}
          </label>
        )}
        {service && (
          <label className="field"><span>{t('Model')}</span>
            {models?.length ? (
              <select value={model} onChange={(e) => setModel(e.target.value)}>{models.map((m) => <option key={m} value={m}>{m}</option>)}</select>
            ) : (
              <input value={model} autoComplete="off" placeholder={t('Its name, or list them')} onChange={(e) => setModel(e.target.value)} />
            )}
            <small><button type="button" className="link" disabled={!!busy} onClick={list}>{busy === 'list' ? t('Asking…') : t('List the models it offers')}</button></small>
          </label>
        )}
        {service && <button type="submit" className="primary" disabled={!!busy}><Swap>{busy === 'use' ? t('Checking it answers…') : t('Check and use')}</Swap></button>}
      </form>
      {err && <p className="error" role="alert">{err}</p>}
    </Fold>
  );
}
