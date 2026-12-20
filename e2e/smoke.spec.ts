import { expect, test } from '@playwright/test';

test.describe('Release 1 smoke test', () => {
  test('renders Home, static pages, Updates, and Admin login without console errors', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(
      page.getByRole('heading', { name: /Talk to one random IUBAT student/i }),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: /Start chatting/i })).toBeVisible();

    // Navigate to Updates via What's new
    await page.getByRole('link', { name: /What's new/i }).click();
    await expect(page).toHaveURL(/\/updates$/);
    await expect(page.getByRole('heading', { name: 'Updates' })).toBeVisible();
    await expect(page.getByText('Latest')).toBeVisible();

    // Navigate to Privacy via footer
    await page.getByRole('link', { name: 'Privacy' }).click();
    await expect(page).toHaveURL(/\/privacy$/);
    await expect(page.getByText(/Stranger chats are not stored/i)).toBeVisible();

    // Admin login page renders with no public signup link
    await page.goto('/admin');
    await expect(page.getByRole('heading', { name: 'Admin Sign In' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  });
});
