(() => {
  if (document.querySelector('sound-auto-chat')) return;
  const endpoint = new URL('/api/website-chat', document.currentScript.src);
  const host = document.createElement('sound-auto-chat');
  const root = host.attachShadow({mode: 'open'});
  root.innerHTML = `
    <style>
      :host{position:fixed;right:18px;bottom:84px;z-index:9990;font:16px/1.4 system-ui;color:#172439}
      button,input{font:inherit} button{cursor:pointer;border:0;background:#12365c;color:white;border-radius:9px;padding:10px 14px;font-weight:650}
      button:disabled{opacity:.6} a{color:#12365c;font-weight:650} [hidden]{display:none!important}
      section{position:absolute;right:0;bottom:54px;width:min(360px,calc(100vw - 36px));background:white;border:1px solid #c7d3df;border-radius:16px;box-shadow:0 10px 32px #18294038;overflow:hidden}
      header,nav,form{display:flex;align-items:center;gap:8px;padding:10px 12px}
      header{justify-content:space-between;background:#f0f5fa} nav{flex-wrap:wrap;border-top:1px solid #dbe4ec;font-size:14px}
      #messages{padding:12px;max-height:min(260px,35dvh);overflow:auto;overscroll-behavior:contain}
      p{margin:0 0 8px;padding:9px 11px;background:#eef4fa;border-radius:10px;white-space:pre-wrap;overflow-wrap:anywhere}
      p.shopper{margin-left:24px;background:#e0ebf8} input{min-width:0;flex:1;padding:9px;border:1px solid #8698a9;border-radius:7px}
    </style>
    <button id="toggle" type="button" aria-expanded="false" aria-controls="chat">Chat with sales</button>
    <section id="chat" aria-label="Sales chat" hidden>
      <header><strong>Charlotte · AI sales assistant</strong><button id="close" type="button" aria-label="Close sales chat">×</button></header>
      <div id="messages" role="log" aria-label="Conversation"><p>Hi, I’m Charlotte. What are you looking for in your next vehicle?</p></div>
      <nav aria-label="Dealership links">
        <a href="https://www.soundautoandfinance.com/view-inventory">View inventory</a>
        <a href="https://www.soundautoandfinance.com/contact-us">Request a test drive</a>
      </nav>
      <form><input aria-label="Your message" placeholder="Ask about a vehicle…" required maxlength="800" autocomplete="off"><button type="submit">Send</button></form>
    </section>`;
  document.body.append(host);
  const panel = root.querySelector('section');
  const toggle = root.querySelector('#toggle');
  const input = root.querySelector('input');
  const form = root.querySelector('form');
  const send = root.querySelector('[type=submit]');
  const log = root.querySelector('#messages');
  const history = [];
  function setOpen(open) {
    panel.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    (open ? input : toggle).focus();
  }
  function addMessage(text, className) {
    const message = document.createElement('p');
    message.textContent = text;
    message.className = className;
    log.append(message);
    log.scrollTop = log.scrollHeight;
    return message;
  }
  toggle.onclick = () => setOpen(panel.hidden);
  root.querySelector('#close').onclick = () => setOpen(false);
  host.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !panel.hidden) setOpen(false);
  });
  input.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat && !send.disabled) form.requestSubmit(send);
  });
  form.onsubmit = async event => {
    event.preventDefault();
    const body = input.value.trim();
    if (!body || send.disabled) return;
    send.disabled = true;
    input.value = '';
    addMessage(body, 'shopper');
    const response = addMessage('Thinking…', '');
    const message = {direction: 'in', body};
    try {
      const result = await fetch(endpoint, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        credentials: 'omit',
        signal: AbortSignal.timeout(25000),
        body: JSON.stringify({messages: [...history, message]})
      });
      const data = await result.json();
      if (!result.ok) throw Error(data.error);
      response.textContent = data.text;
      history.push(message, {direction: 'out', body: data.text});
      if (history.length > 8) history.splice(0, 2);
    } catch {
      response.textContent = 'Chat is temporarily unavailable. Use Request a test drive to reach the team.';
    } finally {
      log.scrollTop = log.scrollHeight;
      send.disabled = false;
    }
  };
})();
