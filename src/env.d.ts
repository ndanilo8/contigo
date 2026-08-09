/// <reference path="../.astro/types.d.ts" />
/// <reference types="astro/client" />

import type { Partner } from './lib/auth';
import type { couple as coupleTable } from './db/schema';

type Couple = typeof coupleTable.$inferSelect;

declare global {
  namespace App {
    interface Locals {
      /** Best-effort client IP (trusts CF-Connecting-IP behind the tunnel, else clientAddress). */
      clientIp: string;
      /** The authenticated partner for this request, or null if unauthenticated. */
      partner: Partner | null;
      /** Both partner rows, for convenience. Empty pre-setup. */
      partners: Partner[];
      /** The couple row, or null pre-setup. */
      couple: Couple | null;
    }
  }
}
