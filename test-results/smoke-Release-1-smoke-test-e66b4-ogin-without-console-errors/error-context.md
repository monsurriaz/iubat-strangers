# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: smoke.spec.ts >> Release 1 smoke test >> renders Home, static pages, Updates, and Admin login without console errors
- Location: e2e/smoke.spec.ts:4:3

# Error details

```
Error: page.goto: net::ERR_CONNECTION_REFUSED at http://127.0.0.1:4009/
Call log:
  - navigating to "http://127.0.0.1:4009/", waiting until "load"

```

# Test source

```ts
  1  | import { expect, test } from '@playwright/test';
  2  | 
  3  | test.describe('Release 1 smoke test', () => {
  4  |   test('renders Home, static pages, Updates, and Admin login without console errors', async ({
  5  |     page,
  6  |   }) => {
> 7  |     await page.goto('/');
     |                ^ Error: page.goto: net::ERR_CONNECTION_REFUSED at http://127.0.0.1:4009/
  8  |     await expect(
  9  |       page.getByRole('heading', { name: /Talk to one random IUBAT student/i }),
  10 |     ).toBeVisible();
  11 |     await expect(page.getByRole('button', { name: /Start chatting/i })).toBeVisible();
  12 | 
  13 |     // Navigate to Updates via What's new
  14 |     await page.getByRole('link', { name: /What's new/i }).click();
  15 |     await expect(page).toHaveURL(/\/updates$/);
  16 |     await expect(page.getByRole('heading', { name: 'Updates' })).toBeVisible();
  17 |     await expect(page.getByText('Latest')).toBeVisible();
  18 | 
  19 |     // Navigate to Privacy via footer
  20 |     await page.getByRole('link', { name: 'Privacy' }).click();
  21 |     await expect(page).toHaveURL(/\/privacy$/);
  22 |     await expect(page.getByText(/Stranger chats are not stored/i)).toBeVisible();
  23 | 
  24 |     // Admin login page renders with no public signup link
  25 |     await page.goto('/admin');
  26 |     await expect(page.getByRole('heading', { name: 'Admin Sign In' })).toBeVisible();
  27 |     await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  28 |   });
  29 | });
  30 | 
```