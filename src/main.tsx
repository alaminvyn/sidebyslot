import { StrictMode, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowDownRight, ArrowRight, ArrowUpRight, BookOpen, CalendarDays, Check, CircleHelp, Clock3,
  Headphones, Link2, LockKeyhole, Mic, RefreshCw, ScanLine, ShieldCheck, Wallet, X } from 'lucide-react';
import type { Address, Hex } from 'viem';
import { contractAddress, feeProfileStatus, hasConfigError, inspectRequest, prepareRequest, readPublicDecision,
  submitRequest, verifyDeployment, writesEnabled, type Quote, type Tracking } from './clarke';
import { demoSlots, isRequestId, isSlotId, outcomes, scenarios, type Decision, type SlotId, type Verdict } from './domain';
import { browserWallet, connectClarke, EXPLORER, isHash, userRejected, type EnvelopeFees, type WalletProvider } from './wallet';
import './style.css';

const trackingKey = `sidebyslot:clarke:${contractAddress?.toLowerCase() ?? 'preview'}`;
const short = (value: string) => `${value.slice(0, 6)}…${value.slice(-4)}`;
const describe = (error: unknown) => error instanceof Error ? error.message : String(error);
const icons = { morning: Headphones, midday: Mic, afternoon: CircleHelp };
const verdictIcon = { ALLOW: Check, CONFLICT: X, NEEDS_CLARIFICATION: CircleHelp };

function loadTracking(): Tracking | null {
  try {
    const item = JSON.parse(localStorage.getItem(trackingKey) ?? 'null') as Tracking | null;
    if (!item || item.attempted !== true || !isRequestId(item.id) || !isSlotId(item.slot) ||
        typeof item.activity !== 'string' || !/^0x[a-f0-9]{40}$/i.test(item.account) ||
        (item.txId && !isHash(item.txId)) || (item.evmHash && !isHash(item.evmHash))) return null;
    return item;
  } catch { return null; }
}

function Mark() { return <span className="brand-mark" aria-hidden="true"><span /><span /></span>; }

type Inspection = Awaited<ReturnType<typeof inspectRequest>>;
type Startup = { slots: typeof demoSlots; summary?: Inspection; recoveryError?: string };

function App() {
  const [tracking, setTracking] = useState(loadTracking);
  const currentTracking = useRef(tracking);
  const initialTracking = useRef(tracking);
  const initialRead = useRef<Promise<Startup> | null>(null);
  const [restoring, setRestoring] = useState(Boolean(contractAddress && (tracking?.evmHash || tracking?.txId)));
  const [slots, setSlots] = useState(demoSlots);
  const [slotId, setSlotId] = useState<SlotId>(tracking?.slot ?? 'morning');
  const [activity, setActivity] = useState(tracking?.activity ?? scenarios.morning.activity);
  const [account, setAccount] = useState<Address | null>(null);
  const [provider, setProvider] = useState<WalletProvider | null>(null);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [feeReview, setFeeReview] = useState<{ fees: EnvelopeFees; confirm: (approved: boolean) => void } | null>(null);
  const [terminal, setTerminal] = useState(false);
  const [preview, setPreview] = useState<Verdict | null>(null);
  const [decision, setDecision] = useState<Decision | null>(null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const [notice, setNotice] = useState('');
  const [status, setStatus] = useState('');
  const [online, setOnline] = useState(false);
  const [lookup, setLookup] = useState('');
  const [manualHash, setManualHash] = useState('');
  const slot = slots.find((item) => item.id === slotId) ?? demoSlots[0];
  const scenario = scenarios[slotId];
  const activityBytes = new TextEncoder().encode(activity).length;
  const live = contractAddress !== null;

  useEffect(() => {
    if (!contractAddress) return;
    const address = contractAddress;
    const saved = initialTracking.current;
    let active = true;
    // Restore an existing request once. A pending request remains manually refreshable.
    initialRead.current ??= verifyDeployment(address).then(async (slots): Promise<Startup> => {
      if (!saved?.txId && !saved?.evmHash) return { slots };
      try { return { slots, summary: await inspectRequest(address, saved) }; }
      catch (error) { return { slots, recoveryError: describe(error) }; }
    });
    initialRead.current.then(({ slots, summary, recoveryError }) => {
      if (!active) return;
      setSlots(slots);
      setOnline(true);
      if (saved && currentTracking.current === saved) {
        if (summary) applyInspection(saved, summary);
        if (recoveryError) setNotice(recoveryError);
      }
    }).catch((error: unknown) => {
      if (active) setNotice(describe(error));
    }).finally(() => {
      if (active) setRestoring(false);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!provider?.on) return;
    const changed = () => { setQuote(null); setAccount(null); setNotice('Wallet changed. Reconnect to prepare a new request.'); };
    for (const event of ['accountsChanged', 'chainChanged', 'disconnect']) provider.on(event, changed);
    return () => { for (const event of ['accountsChanged', 'chainChanged', 'disconnect']) provider.removeListener?.(event, changed); };
  }, [provider]);

  async function run(action: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setNotice('');
    try { await action(); }
    catch (error) { setNotice(describe(error)); }
    finally { setBusy(false); inFlight.current = false; }
  }

  function saveTracked(item: Tracking) {
    localStorage.setItem(trackingKey, JSON.stringify(item));
    currentTracking.current = item;
    setTracking(item);
  }

  function clearTracking() {
    localStorage.removeItem(trackingKey);
    currentTracking.current = null;
    setTracking(null);
    setTerminal(false);
    setStatus('');
    setManualHash('');
  }

  function startAnotherRequest() {
    clearTracking();
    const next = slots.find((item) => !item.booking);
    if (next) choose(next.id);
  }

  function choose(id: SlotId) {
    setSlotId(id);
    setActivity(scenarios[id].activity);
    setPreview(null);
    setDecision(null);
    setQuote(null);
  }

  const connect = () => run(async () => {
    const wallet = browserWallet();
    const connected = await connectClarke(wallet);
    setProvider(wallet);
    setAccount(connected);
    setQuote(null);
  });

  const prepare = () => run(async () => {
    if (!contractAddress || !account || !writesEnabled || currentTracking.current) return;
    const id = account.slice(2).toLowerCase() + Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) => x.toString(16).padStart(2, '0')).join('');
    const prepared = await prepareRequest(contractAddress, { id, slot: slotId, activity, account });
    setOnline(true);
    setQuote(prepared);
  });

  async function refresh(item: Tracking) {
    if (!contractAddress) return;
    applyInspection(item, await inspectRequest(contractAddress, item));
  }

  function applyInspection(item: Tracking, summary: Inspection) {
    if (summary.txId && item.txId !== summary.txId) saveTracked({ ...item, txId: summary.txId });
    setStatus(summary.status);
    if (summary.decision && summary.slots) {
      setDecision(summary.decision);
      setSlots(summary.slots);
      setTerminal(true);
    }
    if (summary.failed) setTerminal(true);
  }

  const sign = () => run(async () => {
    if (!provider || !quote || currentTracking.current) return;
    const prepared = quote;
    setQuote(null);
    setStatus('Waiting for wallet');
    try {
      const item = await submitRequest(prepared, provider, saveTracked, (fees) =>
        new Promise<boolean>((confirm) => setFeeReview({ fees, confirm })));
      await refresh(item);
    } catch (error) {
      if (userRejected(error) && !(currentTracking.current as Tracking | null)?.evmHash) clearTracking();
      throw error;
    } finally { setFeeReview(null); }
  });

  const recover = () => run(async () => {
    if (!currentTracking.current || !isHash(manualHash)) return;
    await refresh({ ...currentTracking.current, evmHash: manualHash as Hex }).then(() => {
      if (currentTracking.current) saveTracked({ ...currentTracking.current, evmHash: manualHash as Hex });
    });
  });

  const displayed = decision?.verdict ?? preview;
  const OutcomeIcon = displayed ? verdictIcon[displayed] : ShieldCheck;
  const isDefaultActivity = activity === scenario.activity;
  const morningVerified = slots.some((item) => item.id === 'morning' && item.booking);
  const sendAllowed = online && writesEnabled && !!account && (slotId === 'morning' || morningVerified) && !slot.booking && activityBytes <= 600 && activity.trim().length >= 12;

  return <div className="shell">
    <header className="topbar">
      <a className="brand" href="./" aria-label="SideBySlot home"><Mark />SideBy<span>Slot</span></a>
      <div className="top-actions">
        <span className={`network ${live && online ? 'online' : ''}`}><i />{live ? 'Clarke testnet' : 'Local preview'}</span>
        <button className="wallet-button" type="button" onClick={connect} disabled={busy}>
          <Wallet size={16} />{account ? short(account) : 'Connect wallet'}
        </button>
      </div>
    </header>

    <main>
      <section className="hero" aria-labelledby="main-title">
        <div className="hero-copy">
          <p className="hero-label"><CalendarDays size={16} /> SHARED ROOM DESK</p>
          <h1 id="main-title">Can these plans<br className="hero-break" /> share a room?</h1>
          <p>Match a second activity to an existing booking. GenLayer validators interpret the room’s quiet-use rule before a seat is assigned.</p>
          <a href="#request" className="hero-link">Check a booking <ArrowDownRight size={16} /></a>
        </div>
        <div className="room-art" aria-hidden="true">
          <div className="art-grid" />
          <div className="floorplan"><div className="plan-room occupied-room"><BookOpen size={31} /><span>Current booking</span></div>
            <div className="plan-room open-room"><span className="plus-seat">+</span><span>Second booking</span></div>
            <span className="room-divider" />
          </div>
          <div className="art-caption"><span className="art-dot" /> THE MAP ROOM <span className="art-capacity">Two bookings max</span></div>
        </div>
      </section>

      {hasConfigError && <p className="alert" role="alert">The configured contract address is invalid. Live actions are disabled.</p>}
      <div className="workspace" id="request">
        <section className="panel request-panel" aria-labelledby="request-title">
          <div className="section-heading">
            <div><h2 id="request-title">Check a booking</h2><p>Choose a demo slot and describe the second activity.</p></div>
            <span className="header-icon"><CalendarDays size={20} /></span>
          </div>
          <fieldset className="slot-set" disabled={busy || !!quote || (!!tracking && !terminal)}>
            <legend>Room slots <span>Demo day · local time</span></legend>
            <div className="slots">
              {slots.map((item) => {
                const Icon = icons[item.id];
                return <label className={`slot ${item.id === slotId ? 'selected' : ''}`} key={item.id}>
                  <input type="radio" name="slot" checked={item.id === slotId} onChange={() => choose(item.id)} />
                  <span className="slot-top"><Icon size={16} /><span className="slot-radio" /></span>
                  <strong>{item.time}</strong><span>{item.title}</span>
                  {item.booking && <small>Second seat booked</small>}
                </label>;
              })}
            </div>
          </fieldset>

          <div className="incumbent"><BookOpen size={16} /><div><strong>Current booking</strong><p>{slot.incumbent}</p></div></div>
          <div className="form-heading"><label htmlFor="activity">Second activity</label><button className="plain" type="button" disabled={busy || !!quote || (!!tracking && !terminal)} onClick={() => choose(slotId)}>Restore example</button></div>
          <textarea id="activity" rows={3} value={activity} maxLength={600} disabled={busy || !!quote || (!!tracking && !terminal)}
            onChange={(event) => { setActivity(event.target.value); setPreview(null); setDecision(null); }} aria-describedby="input-hint" />
          <div className="input-hint" id="input-hint"><span>Describe sound, conversation, or equipment. Use public demo text.</span><span>{activityBytes}/600 bytes</span></div>

          {quote && <div className="quote"><strong>Wallet review</strong><span>Clarke · {quote.total} GEN quoted maximum deposit</span>
            <span>From {short(quote.request.account)} to {short(quote.address)}</span><small>Unused fees can be refunded. Reference fee inputs are {feeProfileStatus}.</small>
          </div>}
          {feeReview && <div className="quote" role="status">
            <strong>Final transaction fee review</strong>
            <span>Protocol deposit: {feeReview.fees.protocol} GEN</span>
            <span>EVM gas ceiling: {feeReview.fees.gas} GEN</span>
            <span>Maximum for this envelope: {feeReview.fees.maximum} GEN</span>
            <div className="form-actions">
              <button className="primary" type="button" onClick={() => { feeReview.confirm(true); setFeeReview(null); }}>Open wallet confirmation <ArrowRight size={18} /></button>
              <button className="secondary" type="button" onClick={() => { feeReview.confirm(false); setFeeReview(null); }}>Cancel wallet request</button>
            </div>
          </div>}
          <div className="form-actions">
            {!live && <button className="primary" type="button" disabled={!isDefaultActivity} onClick={() => setPreview(scenario.verdict)}>Preview scenario <ArrowRight size={18} /></button>}
            {!live && !isDefaultActivity && <p className="action-note">Local preview runs the three supplied examples. Custom activities require a live contract.</p>}
            {live && !quote && !tracking && <button className="primary" type="button" disabled={busy || !sendAllowed} onClick={prepare}>Prepare wallet request <ArrowRight size={18} /></button>}
            {quote && <><button className="primary" type="button" disabled={busy} onClick={sign}>Review wallet transaction <ArrowRight size={18} /></button><button className="secondary" disabled={busy} onClick={() => setQuote(null)}>Cancel quote</button></>}
            {live && !writesEnabled && <p className="action-note"><LockKeyhole size={14} /> Read-only deployment review</p>}
            {live && writesEnabled && slotId !== 'morning' && !morningVerified && <p className="action-note">Finalize the compatible morning booking before running this case.</p>}
            {live && writesEnabled && !account && !tracking && <p className="action-note">Connect an authorized reviewer wallet to request a booking.</p>}
            {tracking && !terminal && <button className="secondary" disabled={busy || restoring} onClick={() => run(() => refresh(tracking))}><RefreshCw size={15} /> {restoring ? 'Checking saved request' : 'Refresh transaction'}</button>}
            {tracking && terminal && <button className="secondary" disabled={busy} onClick={startAnotherRequest}>Start another request</button>}
          </div>
          {tracking && <div className="tracked">
            <span>Request <code>{tracking.id}</code></span>
            {tracking.evmHash && <a href={`${EXPLORER}/tx/${tracking.evmHash}`} target="_blank" rel="noreferrer">Wallet transaction <ArrowUpRight size={13} /></a>}
            {tracking.txId && <span>Protocol ID <code>{tracking.txId}</code></span>}
            {!tracking.evmHash && !tracking.txId && <div className="recover">
              <label htmlFor="recover-hash">Recover a wallet transaction</label>
              <input id="recover-hash" placeholder="0x transaction hash" value={manualHash} onChange={(event) => setManualHash(event.target.value)} />
              <button className="secondary" disabled={busy || !isHash(manualHash)} onClick={recover}>Recover</button>
            </div>}
          </div>}
          {(notice || status) && <p className={notice ? 'alert' : 'status-line'} role={notice ? 'alert' : 'status'}>{notice || status}</p>}
        </section>

        <aside className="panel result-panel" aria-labelledby="result-title">
          <div className="section-heading"><div><h2 id="result-title">Decision</h2><p>Only a compatible request can book the second seat.</p></div><span className="header-icon"><ScanLine size={20} /></span></div>
          <div className={`outcome ${displayed?.toLowerCase() ?? 'waiting'}`} aria-live="polite">
            <span className="outcome-icon"><OutcomeIcon size={24} /></span>
            <h3>{displayed ? outcomes[displayed].title : 'Awaiting a request'}</h3>
            <p>{displayed ? outcomes[displayed].detail : 'Choose a slot and check whether the activity fits the current booking.'}</p>
            {preview && !decision && <span className="outcome-tag">Illustrative result · no transaction</span>}
            {decision && <span className="outcome-tag">Finalized Clarke state</span>}
          </div>
          {decision && <dl className="decision-meta"><div><dt>Slot</dt><dd>{decision.slot}</dd></div><div><dt>Request ID</dt><dd><code>{decision.id}</code></dd></div><div><dt>Booking</dt><dd>{decision.booking ? 'Assigned' : 'Not assigned'}</dd></div></dl>}
          <div className="rule"><div className="rule-title"><ShieldCheck size={17} /><strong>Quiet-use policy</strong></div><p>Silent activities and headphones are allowed. Audible speech or media conflict with the existing booking.</p></div>
          <div className="rule review-rule"><div className="rule-title"><Link2 size={17} /><strong>Independent review</strong></div><p>Validators review the same on-chain text and compare their decisions under the room policy.</p></div>
          {live && <form className="lookup" onSubmit={(event) => {
            event.preventDefault();
            void run(async () => { if (contractAddress) {
              const result = await readPublicDecision(contractAddress, lookup.trim());
              setDecision(result);
              setPreview(null);
            } });
          }}>
            <label htmlFor="lookup">Find a finalized decision</label>
            <input id="lookup" value={lookup} onChange={(event) => setLookup(event.target.value)} placeholder="72-character request ID" />
            <button className="secondary" disabled={busy || !isRequestId(lookup.trim())}>Read from Clarke</button>
          </form>}
        </aside>
      </div>
    </main>
    <footer><span className="footer-brand"><Mark /> SideBySlot</span><span><Clock3 size={14} /> Fictional demo room</span><span>Built on GenLayer</span></footer>
  </div>;
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
