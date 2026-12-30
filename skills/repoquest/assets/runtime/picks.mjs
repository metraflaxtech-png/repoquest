// A local index: nothing contacts GitHub until the visitor chooses a world.
const FAMOUS_REPOS=Object.freeze([
  'pallets/click','psf/requests','expressjs/express','BurntSushi/ripgrep',
  'spf13/cobra','pallets/flask','jqlang/jq','vitejs/vite',
  'facebook/react','vuejs/core','sveltejs/svelte','django/django',
  'fastapi/fastapi','pytest-dev/pytest','astral-sh/ruff','evanw/esbuild',
  'gohugoio/hugo','charmbracelet/bubbletea','lodash/lodash','prettier/prettier',
]);
// The example and React's canonical GitHub name also have share cards.
const SHARE_REPOS=Object.freeze([...FAMOUS_REPOS,'vercel/next.js','react/react']);

export { FAMOUS_REPOS, SHARE_REPOS };
