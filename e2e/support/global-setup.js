const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const clientDir = path.join(__dirname, '..', '..', 'client');

// Builds the client once per run. E2E_SKIP_BUILD=1 reuses client/dist, for
// iterating on the tests themselves without touching client code.
module.exports = () => {
    const built = fs.existsSync(path.join(clientDir, 'dist', 'index.html'));
    if (process.env.E2E_SKIP_BUILD === '1' && built) return;

    const env = { ...process.env };
    // The build has to talk to whichever origin served it: each worker's server
    // has its own port. And no Google client id, so no third-party script loads.
    // Vite gives the process environment precedence over a developer's .env.
    env.VITE_SERVER_URL = '';
    env.VITE_GOOGLE_CLIENT_ID = '';
    execFileSync('npm', ['run', 'build'], {
        cwd: clientDir, env, stdio: ['ignore', 'ignore', 'inherit'], shell: process.platform === 'win32',
    });
};
