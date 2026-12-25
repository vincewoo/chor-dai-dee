const { fork } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

const root = path.join(__dirname, '..', '..');

const freePort = () => new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, () => {
        const { port } = probe.address();
        probe.close(() => resolve(port));
    });
});

/** Boots the production server over the built client, with a throwaway database. */
async function startServer() {
    const port = await freePort();
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cdd-e2e-'));
    const log = fs.createWriteStream(path.join(dataDir, 'server.log'));
    const child = fork(path.join(root, 'server', 'index.js'), [], {
        cwd: path.join(root, 'server'),
        execArgv: ['--require', path.join(__dirname, 'server-preload.js')],
        env: {
            ...process.env,
            NODE_ENV: 'production',
            PORT: String(port),
            DATABASE_PATH: path.join(dataDir, 'database.sqlite'),
            GAMELOG_PATH: path.join(dataDir, 'gamelog.sqlite'),
            GAMELOG_ENABLED: '1',
            CLIENT_DIST_DIR: path.join(root, 'client', 'dist'),
            IDLE_SHUTDOWN_MINUTES: '0',
        },
        stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    });
    child.stdout.pipe(log);
    child.stderr.pipe(log);

    const pending = new Map();
    let nextId = 0;
    child.on('message', ({ id, result, error }) => {
        const { resolve, reject } = pending.get(id);
        pending.delete(id);
        if (error) reject(new Error(error));
        else resolve(result);
    });
    const call = (name) => (...args) => new Promise((resolve, reject) => {
        const id = ++nextId;
        pending.set(id, { resolve, reject });
        child.send({ id, name, args });
    });

    const url = `http://localhost:${port}`;
    const readLog = () => fs.readFileSync(path.join(dataDir, 'server.log'), 'utf8');
    const deadline = Date.now() + 30_000;
    for (;;) {
        if (child.exitCode !== null) throw new Error(`Server exited while starting:\n${readLog()}`);
        const up = await fetch(`${url}/api/rooms/joinable`).then(r => r.ok, () => false);
        if (up) break;
        if (Date.now() > deadline) throw new Error(`Server did not start:\n${readLog()}`);
        await new Promise(r => setTimeout(r, 100));
    }

    return {
        url,
        log: readLog,
        reset: call('reset'),
        /** Next rounds' hands: one array per round of up to four seats of 'QH'-style cards. */
        rigDeals: call('rigDeals'),
        setBots: call('setBots'),
        roomIds: call('roomIds'),
        describeRoom: call('describeRoom'),
        setScores: call('setScores'),
        dropConnection: call('dropConnection'),
        async stop() {
            const exited = new Promise(resolve => child.once('exit', resolve));
            child.kill();
            await exited;
            fs.rmSync(dataDir, { recursive: true, force: true });
        },
    };
}

module.exports = { startServer };
