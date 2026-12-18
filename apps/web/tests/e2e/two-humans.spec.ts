import { expect, test, type Browser, type Page } from "@playwright/test";

/**
 * Acceptance criteria 1, 2 and 6, in a real browser: two people sign up through the UI,
 * share a workspace via an invite link, see each other's messages live, and one of them
 * creates a task in the room.
 */
const run = Date.now().toString(36);

async function newUser(browser: Browser, name: string) {
  const ctx = await browser.newContext({ colorScheme: "dark" });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  return { page, errors, handle: `${name}${run}`.slice(0, 20) };
}

async function signUp(page: Page, handle: string) {
  await page.fill('input[name="username"]', handle);
  await page.fill('input[name="email"]', `${handle}@example.test`);
  await page.fill('input[name="password"]', `correct-horse-${run}`);
  await page.click('button[type="submit"]');
}

test("two humans share a room and chat in real time", async ({ browser }) => {
  const alice = await newUser(browser, "alice");
  const a = alice.page;
  await a.goto("/signup");
  await signUp(a, alice.handle);
  await a.waitForURL(/\/app\/onboarding/);
  await a.fill('input[name="name"]', `Acme ${run}`);
  await a.click('button[type="submit"]');
  await a.waitForURL(/\/app\/w\//);

  await a.click("nav >> text=general");
  await a.waitForURL(/\/r\//);
  const roomUrl = a.url();
  await a.fill('textarea[aria-label="Message"]', "Kickoff: **launch** plan\n\n```ts\nconst answer = 42;\n```");
  await a.keyboard.press("Enter");
  await expect(a.locator(".msg-prose pre").first()).toContainText("const answer = 42");

  // Invite link from the dashboard.
  await a.goto(roomUrl.replace(/\/r\/.*/, ""));
  await a.click("text=Invite people");
  await a.click("text=Create invite link");
  const link = (await a.locator("pre").first().textContent())!.trim();
  expect(link).toContain("/invite/hive_inv_");
  await a.keyboard.press("Escape");
  await a.goto(roomUrl);

  const bob = await newUser(browser, "bob");
  const b = bob.page;
  await b.goto(link);
  await b.click("text=Create an account");
  await signUp(b, bob.handle);
  await b.waitForURL(/\/invite\//);
  await b.click("text=/Join as/");
  await b.waitForURL(/\/app\/w\//);
  await b.goto(roomUrl);
  await expect(b.locator("text=Kickoff:")).toBeVisible();

  // Bob writes; Alice sees it without reloading (Supabase Realtime).
  const line = `I'm in (${run}). Who's bringing the agents?`;
  await b.fill('textarea[aria-label="Message"]', `@${alice.handle} ${line}`);
  await b.keyboard.press("Enter");
  await expect(a.locator(`text=${line}`)).toBeVisible({ timeout: 15_000 });
  await expect(a.locator(`.mention >> text=@${alice.handle}`).first()).toBeVisible();

  // Alice creates a task from the room's side panel; Bob sees it in the task list.
  await a.click('button[aria-label="Tasks"]');
  await a.click("text=New task");
  await a.fill('input[name="title"]', `Draft the launch checklist ${run}`);
  await a.click("text=Create task");
  await expect(a.locator(`text=Draft the launch checklist ${run}`)).toBeVisible();
  await b.click('button[aria-label="Tasks"]');
  await expect(b.locator(`text=Draft the launch checklist ${run}`)).toBeVisible({ timeout: 15_000 });

  expect(alice.errors).toEqual([]);
  expect(bob.errors).toEqual([]);
});
