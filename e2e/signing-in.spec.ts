import { expect, test, type Farmer } from './fixtures';

/** The end of the address in a "reset your password" email. */
const recoveryHash = async (farmer: Farmer) => {
  const session = await farmer.seed({ profiles: [{ id: farmer.id, first_name: 'Asha', last_name: 'Das' }] });
  return `#${new URLSearchParams({ access_token: session.access_token, expires_at: String(session.expires_at), expires_in: '3600', refresh_token: session.refresh_token, token_type: 'bearer', type: 'recovery' })}`;
};

test('a visitor logs in and gets to the page they asked for', async ({ farmer, page }) => {
  await farmer.start('/dashboard');
  await page.evaluate(() => localStorage.clear());

  await page.goto('/dashboard/tasks');
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel('Email').fill('nobody@example.com');
  await page.getByLabel('Password', { exact: true }).fill('secret-1');
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByText('Incorrect email or password.').first()).toBeVisible();

  await page.getByLabel('Email').fill(farmer.email);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Tasks' })).toBeVisible();
});

test('asking for a password link sends one that leads to the right page', async ({ farmer, page }) => {
  await page.goto('/login');
  await page.getByRole('link', { name: 'Forgot password?' }).click();
  // The login page stays until the next one has loaded, and has an "Email" of its own.
  await expect(page.getByRole('heading', { name: 'Forgot your password?' })).toBeVisible();
  await page.getByLabel('Email').fill(farmer.email);
  await page.getByRole('button', { name: 'Send the link' }).click();
  await expect(page.getByText('Check your email')).toBeVisible();

  const sent = (await (await page.request.get('/__rows', { params: { user: 'anon', table: '_recovery' } })).json()) as { email: string; redirect_to: string }[];
  expect(sent.filter((mail) => mail.email === farmer.email).map((mail) => new URL(mail.redirect_to).pathname)).toEqual(['/reset-password']);
});

// An address that is not on Supabase's list of redirect URLs sends people to the home page instead.
for (const landing of ['/reset-password', '/']) {
  test(`the link in the email leads to a new password (opened at ${landing})`, async ({ farmer, page }) => {
    await page.goto(landing + (await recoveryHash(farmer)));
    await expect(page.getByRole('heading', { name: 'Choose a new password' })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Choose a new password' })).toBeVisible();

    await page.getByLabel('New password').fill('monsoon-26');
    await page.getByLabel('Confirm Password').fill('monsoon-27');
    await page.getByRole('button', { name: 'Save new password' }).click();
    await expect(page.getByText('Passwords do not match')).toBeVisible();
    await page.getByLabel('Confirm Password').fill('monsoon-26');
    await page.getByRole('button', { name: 'Save new password' }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    expect(await farmer.rows('_passwords')).toEqual([{ password: 'monsoon-26' }]);

    // The link was for one change: going back must not offer another.
    await page.goto('/reset-password');
    await expect(page.getByText('This link no longer works')).toBeVisible();
  });
}

test('an expired link says so and offers a new one', async ({ page }) => {
  await page.goto('/reset-password#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired');
  await expect(page.getByText('This link no longer works')).toBeVisible();
  await page.getByRole('link', { name: 'Send a new link' }).click();
  await expect(page).toHaveURL(/\/forgot-password$/);
});

test('being signed in is not enough to set a new password without the current one', async ({ farmer, page }) => {
  await farmer.start('/reset-password');
  await expect(page.getByText('This link no longer works')).toBeVisible();
  await expect(page.getByLabel('New password')).toHaveCount(0);
});
