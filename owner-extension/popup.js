const el = id => document.getElementById(id);
const button = el('share'), statusText = el('message'), select = el('owner');
const errors = {
  missing:'Open Drip Cat at ransommccauley.com, reload it, then try again on the tab you want to share.',
  blocked:'Open a public HTTPS page you want to share, then click Drip Cat Tabs there.',
  expired:'The tab changed. Reopen Drip Cat Tabs to share the new page.',
  unavailable:'Couldn’t connect. Reload both pages and try again.'
};
async function send(message) {
  try { return await chrome.runtime.sendMessage(message) }
  catch { return {error:'unavailable'} }
}
function showError(error) {
  button.hidden = el('chooser').hidden = true;
  statusText.textContent = errors[error] || errors.unavailable;
}
async function start() {
  const info = await send({type:'inspect'});
  if (!info?.ok) return showError(info?.error);
  const {origin,tab,owners,shared} = info;
  el('host').textContent = origin;
  for (const item of owners) select.add(new Option(item.label,item.doc));
  el('chooser').hidden = shared || owners.length < 2;
  statusText.textContent = shared
    ? 'This tab is shared with Drip Cat. You can stop at any time.'
    : 'Drip Cat gets the site name and can switch here, scroll or find text. Only share a public page. Sharing ends after 30 minutes, navigation or closing either tab.';
  button.textContent = shared ? 'Stop sharing' : 'Share this tab';
  button.hidden = false;
  button.onclick = async () => {
    if (button.disabled) return;
    button.disabled = true;
    const result = await send({type:shared?'stop':'share',tab,origin,doc:select.value});
    if (!result?.ok) return showError(result?.error);
    button.hidden = el('chooser').hidden = true;
    statusText.textContent = shared ? 'Sharing stopped.' : 'Shared. Switch back to Drip Cat.';
  };
}
start();
