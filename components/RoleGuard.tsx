'use client';

import * as React from 'react';
import type { UserRole } from '@/lib/types';

export function RoleGuard({
  role,
  allowed,
  fallback = null,
  children,
}: {
  role: UserRole;
  allowed: UserRole[];
  fallback?: React.ReactNode;
  children: React.ReactNode;
}) {
  if (!allowed.includes(role)) {
    return <>{fallback}</>;
  }
  return <>{children}</>;
}
