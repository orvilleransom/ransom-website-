const el = id => document.getElementById(id);
const button = el('share'), statusText = el('message'), select = el('owner');
const picker = el('nativePicker');
async function send(message) {
  try { return await chrome.runtime.sendMessage(message) }
  catch { return {error:'unavailable'} }
}
function setBusy(busy) {
  picker.disabled = button.disabled = select.disabled = busy;
}

// The native picker works even when no Drip Cat website is open.
picker.onclick = async event => {
  if (!event.isTrusted || picker.disabled) return;
  setBusy(true);
  el('pickerMessage').textContent = '';
  const result = await send({type:'nativePicker'});
  if (result?.ok) {
    window.close();
    return;
  }
  setBusy(false);
  el('pickerMessage').textContent = 'Couldn’t open the tab picker. Try again or reload the extension.';
  picker.focus();
};

async function start() {
  const info = await send({type:'inspect'});
  if (!info?.ok) return;
  const {origin,tab,owners=[],shared} = info;
  if (!shared && !owners.length) return;
  el('host').textContent = origin.replace(/^https:\/\//,'');
  if (!shared) {
    for (const item of owners) select.add(new Option(item.label,item.doc));
    el('chooser').hidden = owners.length < 2;
  }
  statusText.textContent = shared
    ? 'Drip Cat can switch to this tab, scroll and find text.'
    : 'Share this public tab with Drip Cat to switch here, scroll or find text. He sees the site name. Sharing ends after 30 minutes, navigation or closing either tab.';
  button.textContent = shared ? 'Stop sharing' : 'Share this tab';
  el('sharing').hidden = button.hidden = false;
  button.onclick = async () => {
    if (button.disabled) return;
    setBusy(true);
    const result = await send({type:shared?'stop':'share',tab,origin,doc:select.value});
    setBusy(false);
    if (!result?.ok) {
      if (result?.error==='unavailable') {
        statusText.textContent = 'Couldn’t connect. Try again.';
        return;
      }
      button.hidden = el('chooser').hidden = true;
      statusText.textContent = 'This connection changed. Reopen Drip Cat Tabs on the page you want to share.';
      return;
    }
    button.hidden = el('chooser').hidden = true;
    statusText.textContent = shared ? 'Sharing stopped.' : 'Shared. Switch back to Drip Cat.';
  };
}
start();
