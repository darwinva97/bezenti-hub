# Browser agent (Chrome extension)

A side-panel agent that operates the current tab with a Bezenti Hub Access key, or with any
OpenAI- or Anthropic-compatible provider. Plain JavaScript, no build step.

## Load it

1. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick this
   folder.
2. Open the extension's **Options**. Choose the API, paste the base URL and the key, and **Save**.
   Chrome asks for access to that site only.
   - Hub, Anthropic: `<hub>/api/ai/anthropic`
   - Hub, OpenAI: `<hub>/api/ai/openai/v1`

   Both URLs, and the key, are in the Hub under Settings → Access keys → Other clients.

3. Click **Fetch models** and pick one. With an Access key, the list holds only what the key may use.
4. Click the extension's icon to open the side panel, describe a task, and **Run**. When the task
   moves to another site, the panel asks before the agent touches it. **Stop** ends a task.

## The key

It stays in this browser's extension storage (`chrome.storage.local`, never synced). It is sent
only to the base URL, in a header, and never reaches the pages the agent operates. Changing the base
URL to another site deletes it, and **Forget key** deletes it at once. To cut off every copy of an
Access key, revoke it in the Hub: the next request fails and the agent stops.

## Tests

`vp test run apps/browser-extension/src/provider.test.js` covers both wire shapes.
