const { test, expect, PASSWORD } = require('../support/fixtures.js');

test.describe('signing in', () => {
    const field = (page, id) => page.locator(`#${id}`);

    test('registering lands on the home screen, and logging out ends the session', async ({ newPlayer, uniqueName }) => {
        const { page } = await newPlayer({ signedIn: false });
        const username = uniqueName('reg');

        await page.getByRole('button', { name: 'Need an account? Register' }).click();
        await field(page, 'username').fill(username);
        await field(page, 'password').fill(PASSWORD);
        await page.getByRole('button', { name: 'Sign up' }).click();

        await page.waitForURL('**/lobby');
        await page.getByRole('button', { name: 'Account settings' }).click();
        await page.waitForURL('**/profile');
        await page.getByRole('button', { name: 'Log out' }).click();
        await expect(page.getByText('Welcome back')).toBeVisible();
        await expect(page).toHaveURL(/\/$/);

        await page.goto('/lobby');
        await expect(page.getByText('Welcome back')).toBeVisible();

        await field(page, 'username').fill(username);
        await field(page, 'password').fill(PASSWORD);
        await page.getByRole('button', { name: 'Log in', exact: true }).click();
        await page.waitForURL('**/lobby');
        await expect(page.getByText(username, { exact: true })).toBeVisible();
    });

    test('a wrong password is explained', async ({ newPlayer }) => {
        const known = await newPlayer();
        const { page } = await newPlayer({ signedIn: false });
        await field(page, 'username').fill(known.username);
        await field(page, 'password').fill('not-the-password');
        await page.getByRole('button', { name: 'Log in', exact: true }).click();
        await expect(page.getByRole('alert')).toHaveText('Invalid credentials');
    });

    test('an error does not follow you to the other form', async ({ newPlayer }) => {
        const { page } = await newPlayer({ signedIn: false });
        await field(page, 'username').fill('nobody_here');
        await field(page, 'password').fill('whatever');
        await page.getByRole('button', { name: 'Log in', exact: true }).click();
        await expect(page.getByRole('alert')).toBeVisible();
        await page.getByRole('button', { name: 'Need an account? Register' }).click();
        await expect(page.getByText('Create an account')).toBeVisible();
        await expect(page.getByRole('alert')).toHaveCount(0);
    });

    test('a guest can play, then leave the guest identity to sign in', async ({ newPlayer }) => {
        const { page } = await newPlayer({ signedIn: false });
        await page.getByRole('button', { name: 'Play as guest' }).click();
        await page.waitForURL('**/lobby');
        await expect(page.getByText(/^Guest_\d{4}$/)).toBeVisible();
        await page.goto('/profile');
        await expect(page).toHaveURL(/\/lobby$/);
        await page.getByRole('button', { name: 'Sign in' }).click();
        await expect(page.getByText('Welcome back')).toBeVisible();
    });

    test('an invite link survives having to sign in first', async ({ newPlayer }) => {
        const host = await newPlayer();
        const code = await host.createRoom();
        const friend = await newPlayer({ signedIn: false });
        await friend.page.goto(`/game/${code}`);
        await friend.page.getByRole('button', { name: 'Play as guest' }).click();
        await friend.page.waitForURL(`**/game/${code}`);
        await expect(friend.page.getByText('Waiting for players')).toBeVisible();
        await expect(host.page.getByText(/^Guest_\d{4}/)).toBeVisible();
    });
});
