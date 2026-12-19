'use client';

import { useState } from 'react';
import type { ReactNode } from 'react';

import { useToast } from '@/components/modal';

import { RequestList } from './request-list';
import { UserList } from './user-list';

import type { RequestItem, UserItem } from './admin-items';

/**
 * The Account requests page below its title: the requests, then the users.
 * It holds which request is open, so a user's Reset password can open their
 * pending reset request instead of resetting twice.
 */
export function AccountRequests({
  requests,
  users,
  defaultUsd,
  dailyLimit,
}: {
  requests: RequestItem[];
  users: UserItem[];
  defaultUsd: number;
  dailyLimit: number;
}): ReactNode {
  const [openRequest, setOpenRequest] = useState<string | null>(null);
  const [toast, showToast] = useToast();
  return (
    <>
      <RequestList
        requests={requests}
        defaultUsd={defaultUsd}
        openId={openRequest}
        onOpen={setOpenRequest}
      />
      <UserList
        users={users}
        defaultUsd={defaultUsd}
        dailyLimit={dailyLimit}
        onReviewRequest={setOpenRequest}
        onToast={showToast}
      />
      {toast}
    </>
  );
}
