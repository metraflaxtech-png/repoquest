// Error monitoring and light performance tracing for the hosted demo only. The Pages staging step adds this
// file and its script tag, so the source page, the CLI and generated worlds never load it.
(() => {
  'use strict';
  const script = document.currentScript;
  const SDK = new URL('./vendor/sentry-browser-11.30.0.min.js', script.src).href;
  const RELEASE = 'repoquest@' + (script.dataset.release || 'unknown');
  const EXTENSION = /^(?:chrome|moz|safari|safari-web|ms-browser)-extension:\/\//i;
  const early = [], notes = [], sent = new Set();
  let sdk = null, loading = false, phase = 'landing', repo = null;
  const remember = item => { if (early.length < 20) early.push(item); };
  const onError = event => remember({error: event.error || new Error(event.message || 'Script error'), at: Date.now()});
  const onRejection = event => remember({error: event.reason, at: Date.now()});
  addEventListener('error', onError);
  addEventListener('unhandledrejection', onRejection);

  const strip = value => {
    if (typeof value !== 'string') return value;
    try { const url = new URL(value, location.href); url.search = ''; url.hash = ''; return url.href; }
    catch { return value.split(/[?#]/)[0]; }
  };
  const extensionOnly = event => {
    const frames = (event.exception?.values || []).flatMap(value => value.stacktrace?.frames || []);
    return frames.length > 0 && frames.every(frame => EXTENSION.test(frame.filename || frame.abs_path || ''));
  };
  function beforeSend(event) {
    if (extensionOnly(event)) return null;
    if (event.request?.url) event.request.url = strip(event.request.url);
    if (event.request) { delete event.request.query_string; delete event.request.headers; }
    for (const value of event.exception?.values || [])
      for (const frame of value.stacktrace?.frames || []) {
        if (frame.filename) frame.filename = strip(frame.filename);
        if (frame.abs_path) frame.abs_path = strip(frame.abs_path);
      }
    for (const crumb of event.breadcrumbs || [])
      if (crumb.data) for (const key of ['url', 'from', 'to']) if (crumb.data[key]) crumb.data[key] = strip(crumb.data[key]);
    event.tags = {...event.tags, load_phase: phase, ...(repo ? {repo} : {})};
    return event;
  }
  function context(scope) {
    scope.setTag('load_phase', phase);
    if (repo) scope.setTag('repo', repo);
    return scope;
  }
  function ready() {
    sdk = window.Sentry;
    sdk.init({
      dsn: 'https://bd17d9321b3c1fa008398b3f36f3ad10@o4512694046031872.ingest.us.sentry.io/4512694318858240',
      environment: 'production', release: RELEASE, sendDefaultPii: false, tracesSampleRate: selftest ? 1 : 0.1,
      // Classic transactions, so the page can scrub URLs in one place before a trace leaves.
      traceLifecycle: 'static',
      integrations: defaults => [...defaults.filter(i => i.name !== 'BrowserSession'), sdk.browserTracingIntegration()],
      beforeSend, beforeSendTransaction(event) {
        // Same rule as error reports: no query strings, fragments or request headers leave the page.
        const clean = holder => {
          if (!holder) return;
          for (const key of ['url', 'url.full', 'http.url', 'code.file.path']) if (typeof holder[key] === 'string') holder[key] = strip(holder[key]);
        };
        if (event.request) { clean(event.request); delete event.request.query_string; delete event.request.headers; }
        clean(event.contexts?.trace?.data);
        for (const span of event.spans || []) {
          clean(span.data);
          if (typeof span.description === 'string' && /^https?:[/][/]/.test(span.description)) span.description = strip(span.description);
        }
        for (const crumb of event.breadcrumbs || []) clean(crumb.data);
        return event;
      },
      beforeBreadcrumb(crumb) {
        if (crumb.data?.url) crumb.data.url = strip(crumb.data.url);
        return crumb;
      },
    });
    removeEventListener('error', onError);
    removeEventListener('unhandledrejection', onRejection);
    for (const item of early.splice(0)) sdk.withScope(scope => { context(scope); scope.setExtra('captured_at', new Date(item.at).toISOString()); sdk.captureException(item.error); });
    for (const note of notes.splice(0)) sdk.captureMessage(note, 'warning');
    // A trace that started before the SDK loaded carries no tags yet; label it with the page as it is now.
    readContext();
    sdk.getIsolationScope().setTag('load_phase', phase);
    if (repo) sdk.getIsolationScope().setTag('repo', repo);
  }
  function load() {
    if (loading) return;
    loading = true;
    const tag = document.createElement('script');
    tag.src = SDK; tag.crossOrigin = 'anonymous';
    tag.onload = () => { try { ready(); } catch {} };
    document.head.append(tag);
  }

  // Context: the repository being mapped and the current build step.
  const phases = {tree: 'tree', rank: 'select', fetch: 'fetch', build: 'render'};
  const steps = [...document.querySelectorAll('#scan-steps li')];
  const names = ['tree', 'rank', 'fetch', 'build'];
  function readContext() {
    const current = steps.findIndex(step => step.hasAttribute('aria-current'));
    if (current >= 0) phase = phases[names[current]];
    const value = document.getElementById('repository')?.value.trim() || new URLSearchParams(location.search).get('repo') || '';
    const match = /(?:github\.com\/)?([A-Za-z0-9-]{1,39})\/([A-Za-z0-9_.-]{1,100}?)(?:\.git)?(?:[/#?].*)?$/.exec(value.trim());
    if (match) repo = match[1] + '/' + match[2];
  }
  function note(kind, message) {
    if (sent.has(kind)) return;
    sent.add(kind);
    readContext();
    if (sdk) sdk.withScope(scope => { context(scope); sdk.captureMessage(message, 'warning'); });
    else notes.push(message);
  }
  function checkMessages() {
    const readout = document.getElementById('readout')?.textContent || '';
    const status = document.getElementById('status')?.textContent || '';
    if (/time budget ended|time budget omitted|omitted at the file time limit/.test(readout)) note('time-budget', 'Browser scan fell back on the time budget');
    if (/^GitHub limited /.test(status) || /HTTP 429\b/.test(status)) note('rate-limit', 'GitHub API returned 403/429 (rate limited)');
    else if (/^GitHub refused this request/.test(status)) note('rate-limit', 'GitHub API returned 403');
    readContext();
  }

  const play = document.getElementById('play'), showcase = document.getElementById('showcase');
  const rendered = () => (play && !play.hidden && play.querySelector('canvas')) ||
    (showcase && !showcase.hidden && !showcase.hasAttribute('aria-busy'));
  let selftest = new URLSearchParams(location.search).get('sentry-selftest') === '1', tested = false;
  function check() {
    checkMessages();
    if (!rendered()) return;
    if (phase === 'landing') phase = 'render';
    schedule();
    if (selftest && !tested) { tested = true; setTimeout(() => { throw new Error('RepoQuest Sentry self-test'); }, 0); }
  }
  // Watch only the few nodes that change when a map renders or a scan reports a problem,
  // so the landing preview's animation frames never run monitoring code.
  const watcher = new MutationObserver(check);
  const watch = (node, options) => { if (node) watcher.observe(node, options); };
  watch(showcase, {attributes: true, attributeFilter: ['aria-busy', 'hidden']});
  watch(play, {attributes: true, attributeFilter: ['hidden'], childList: true, subtree: true});
  watch(document.getElementById('status'), {childList: true, characterData: true, subtree: true});
  watch(document.getElementById('readout'), {childList: true, characterData: true, subtree: true});
  watch(document.getElementById('scan-steps'), {subtree: true, attributes: true, attributeFilter: ['aria-current']});
  check();
  // The map has rendered: fetch the SDK a few seconds after the page has loaded, when the main thread is idle,
  // so monitoring never competes with the first paint. A 2 second idle timeout bounds the wait.
  let scheduled = false;
  function schedule() {
    if (scheduled || loading) return;
    scheduled = true;
    const idle = () => 'requestIdleCallback' in window ? requestIdleCallback(load, {timeout: 2000}) : setTimeout(load, 0);
    const later = () => setTimeout(idle, 3000);
    if (document.readyState === 'complete') later(); else addEventListener('load', later, {once: true});
  }
  // Fallback when no map renders: wait for idle time, but never before 4 seconds.
  setTimeout(() => 'requestIdleCallback' in window ? requestIdleCallback(load, {timeout: 2000}) : load(), 4000);
})();
