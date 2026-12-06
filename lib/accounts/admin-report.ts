/** Numbers for /admin/accounts: the login funnel, who came back, and one account's timeline. */
import type { AccountRecord } from '../types/account';
import { ACCOUNT_STATS } from '../types/account';
import { getAccount, listAccountIds, readStats } from './store';

const DAY = 86_400_000;
const dayMs = (d: string) => Date.parse(`${d}T00:00:00Z`);

/** Did the account have a signed-in visit `n` or more days after the day it was created? */
function returnedAfter(account: AccountRecord, n: number): boolean {
  const start = dayMs(account.createdAt.slice(0, 10));
  return account.activeDays.some((d) => dayMs(d) - start >= n * DAY);
}
/** Has enough time passed for the question to be answerable? */
const oldEnough = (account: AccountRecord, n: number) => Date.now() - Date.parse(account.createdAt) >= n * DAY;

export interface AccountRow {
  id: string;
  email: string;
  createdAt: string;
  lastSeenAt: string;
  reports: number;
  daysActive: number;
}

export async function buildAccountsReport(statDays = 60) {
  const stats = await readStats(statDays);
  const totals: Record<string, number> = Object.fromEntries(ACCOUNT_STATS.map((s) => [s, 0]));
  for (const d of stats) for (const [k, v] of Object.entries(d.counts)) totals[k] = (totals[k] || 0) + v;

  const accounts: AccountRecord[] = [];
  for (const id of await listAccountIds()) {
    const a = await getAccount(id);
    if (a) accounts.push(a);
  }

  // Weekly cohorts (weeks start on Monday, UTC).
  const cohorts = new Map<string, { week: string; created: number; due1: number; ret1: number; due7: number; ret7: number; due30: number; ret30: number }>();
  for (const a of accounts) {
    const created = new Date(a.createdAt);
    const monday = new Date(Date.UTC(created.getUTCFullYear(), created.getUTCMonth(), created.getUTCDate() - ((created.getUTCDay() + 6) % 7)));
    const week = monday.toISOString().slice(0, 10);
    const c = cohorts.get(week) || { week, created: 0, due1: 0, ret1: 0, due7: 0, ret7: 0, due30: 0, ret30: 0 };
    c.created++;
    for (const n of [1, 7, 30] as const) {
      if (oldEnough(a, n)) {
        c[`due${n}`]++;
        if (returnedAfter(a, n)) c[`ret${n}`]++;
      }
    }
    cohorts.set(week, c);
  }

  const rows: AccountRow[] = accounts.map((a) => ({
    id: a.id,
    email: a.email,
    createdAt: a.createdAt,
    lastSeenAt: a.lastSeenAt,
    reports: a.runIds.length,
    daysActive: a.activeDays.length,
  }));

  return {
    statDays,
    totals,
    daily: stats,
    cohorts: [...cohorts.values()].sort((x, y) => (x.week < y.week ? 1 : -1)),
    accounts: rows,
  };
}
