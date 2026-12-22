'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { Icon } from '@/components/icons';
import { PRIMARY, SECONDARY } from '@/components/modal';
import type { IconName } from '@/components/icons';
import type { TeacherCard } from '@/lib/ai/teachers';
import { MAX_SUBJECT_CHARS } from '@/lib/sources/limits';

import {
  domainOf,
  filterItems,
  fullDate,
  KINDS,
  kindOf,
  ORDERS,
  sessionHref,
  shortDate,
  sourceLabel,
  timeOf,
  yearOf,
} from './library-item';
import {
  DeleteDialog,
  NewSessionDialog,
  PreviewDialog,
  RenameDialog,
} from './session-dialogs';

import type { Kind, LibraryItem, Order } from './library-item';

export const PAGE_SIZE = 6;

/** Wait this long after the last key before searching the server. */
const SEARCH_DELAY_MS = 250;
const MAX_SEARCH_CHARS = 100;

type Dialog =
  | { type: 'preview' | 'rename' | 'delete'; slug: string }
  | { type: 'new' }
  | null;

const ROW =
  'grid grid-cols-[minmax(0,1fr)_14%_18%_16%_78px] items-center pr-[22px] pl-[26px] max-[1020px]:grid-cols-[minmax(0,1fr)_14%_17%_17%_78px] max-[1020px]:pr-[15px] max-[1020px]:pl-[18px] max-[820px]:grid-cols-[minmax(0,1fr)_94px_110px_110px_74px]';

const TYPE_COLORS: Record<Kind, string> = {
  url: 'bg-rose-tint text-[#c50665]',
  text: 'bg-[#eeebff] text-[#6949c6]',
  file: 'bg-[#fff1dc] text-[#9a5a00]',
  lesson: 'bg-[#dff6f1] text-[#08796e]',
};

// The colours are kept apart from CONTROL: two border or background
// classes on one element do not override each other by their order in the
// class list, so each state gets exactly one.
const IDLE = 'border-[#d6d5db] bg-white hover:border-[#98969e]';
const PICKED = 'border-[#cb0064] bg-[#fff5f9] text-[#ac0054]';

const CONTROL =
  'flex min-h-12! items-center gap-2.5 rounded-[9px] border px-4 text-[0.9375rem] font-[550] max-[1020px]:px-[13px] max-[640px]:min-h-11 max-[640px]:gap-1.5 max-[640px]:px-[11px] max-[640px]:text-sm';

/**
 * My sessions: search, filter, sort and pages over the owner's sessions, a
 * preview of each, and Rename, Delete and New session in pop-ups. The rows
 * come from the server page; a search also asks the server, which reads the
 * questions and answers.
 */
export function SessionLibrary({
  items: serverItems,
  savedFirst = false,
  canLearn = false,
  teachers = [],
  maxSubjectChars = MAX_SUBJECT_CHARS,
}: {
  items: LibraryItem[];
  /** The teachers a learner can pick, for a new lesson. */
  teachers?: TeacherCard[];
  /** Open on the Saved filter, e.g. from the account menu. */
  savedFirst?: boolean;
  /** A signed-in account: New session offers a lesson. */
  canLearn?: boolean;
  /** The longest lesson subject this person can type. */
  maxSubjectChars?: number;
}): ReactNode {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<Kind | 'all'>('all');
  const [order, setOrder] = useState<Order>('Newest first');
  const [page, setPage] = useState(0);
  const [savedOnly, setSavedOnly] = useState(savedFirst);
  // Bookmarks clicked here, before the server list catches up.
  const [marks, setMarks] = useState<Record<string, boolean>>({});
  // Rows whose bookmark request is still running. A click on that row is
  // ignored until it ends, so two requests for one row cannot cross.
  const saving = useRef(new Set<string>());
  const [found, setFound] = useState<{ query: string; slugs: Set<string> }>();
  const [menu, setMenu] = useState<{ slug: string; button: HTMLElement }>();
  const [dialog, setDialog] = useState<Dialog>(null);
  const [toast, setToast] = useState('');
  const toolbar = useRef<HTMLDivElement>(null);
  // Where focus goes when a Rename or Delete opened from a row's menu
  // closes: the menu item that opened it is gone by then. A deleted row's
  // button goes away too, so focus goes to the search field.
  const returnTo = useRef<{ button: HTMLElement; deleted: boolean } | null>(
    null,
  );
  useEffect(() => {
    const target = returnTo.current;
    if (dialog !== null || target === null) {
      return;
    }
    returnTo.current = null;
    if (!target.deleted && target.button.isConnected) {
      target.button.focus();
    } else {
      toolbar.current?.querySelector('input')?.focus();
    }
  }, [dialog]);

  const items = serverItems.map((item) =>
    item.slug in marks
      ? { ...item, favorite: marks[item.slug] === true }
      : item,
  );
  const savedCount = items.filter((item) => item.favorite).length;
  const search = query.trim().slice(0, MAX_SEARCH_CHARS);
  const closeMenu = useCallback(() => setMenu(undefined), []);

  useEffect(() => {
    if (search === '') {
      return undefined;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void fetch(`/api/sessions?q=${encodeURIComponent(search)}`, {
        signal: controller.signal,
      })
        .then(async (response) =>
          response.ok ? ((await response.json()) as { slugs: string[] }) : null,
        )
        .then((payload) => {
          if (payload) {
            setFound({ query: search, slugs: new Set(payload.slugs) });
          }
        })
        // The local match still works; the server search only adds rows.
        .catch(() => undefined);
    }, SEARCH_DELAY_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [search]);

  useEffect(() => {
    if (toast === '') {
      return undefined;
    }
    const timer = setTimeout(() => setToast(''), 2800);
    return () => clearTimeout(timer);
  }, [toast]);

  const matches = filterItems(items, {
    kind,
    query: search,
    order,
    serverMatches: found?.query === search ? found.slugs : null,
    savedOnly,
  });
  const pages = Math.ceil(matches.length / PAGE_SIZE);
  const current = Math.max(0, Math.min(page, pages - 1));
  const shown = matches.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE);
  const filtered = search !== '' || kind !== 'all' || savedOnly;

  function clearFilters(): void {
    setQuery('');
    setKind('all');
    setOrder('Newest first');
    setSavedOnly(false);
    setPage(0);
  }

  async function toggleFavorite(item: LibraryItem): Promise<void> {
    if (saving.current.has(item.slug)) {
      return;
    }
    saving.current.add(item.slug);
    const favorite = !item.favorite;
    setMarks((value) => ({ ...value, [item.slug]: favorite }));
    const response = await fetch(`/api/sessions/${item.slug}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ favorite }),
    })
      .catch(() => null)
      .finally(() => saving.current.delete(item.slug));
    if (response?.ok) {
      setToast(favorite ? 'Saved to favorites' : 'Removed from favorites');
      router.refresh();
    } else if (response?.status === 404) {
      // Deleted in another tab, or expired: the fresh list drops the row.
      setMarks((value) => ({ ...value, [item.slug]: false }));
      setToast('That session no longer exists.');
      router.refresh();
    } else {
      setMarks((value) => ({ ...value, [item.slug]: !favorite }));
      setToast('Could not save that change. Try again.');
    }
  }

  function finish(message: string): void {
    setDialog(null);
    setToast(message);
    router.refresh();
  }

  const open =
    dialog && 'slug' in dialog
      ? items.find((item) => item.slug === dialog.slug)
      : undefined;

  return (
    <section aria-label='Session library'>
      <div
        ref={toolbar}
        className='mb-6 flex scroll-mt-4 gap-3 max-[1020px]:gap-[9px] max-[820px]:grid max-[820px]:grid-cols-[auto_1fr_auto] max-[820px]:gap-3 max-[640px]:mb-4 max-[640px]:grid-cols-2 max-[640px]:gap-2.5'
      >
        <label
          className={`${CONTROL} ${IDLE} min-w-0 flex-1 cursor-text gap-3! text-dim focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-rose max-[820px]:col-span-full max-[640px]:col-span-1`}
        >
          <Icon name='search' />
          <input
            type='search'
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setPage(0);
            }}
            maxLength={MAX_SEARCH_CHARS}
            placeholder='Search sessions'
            aria-label='Search sessions'
            className='w-full min-w-0 border-0 bg-transparent p-0 text-base font-normal text-night outline-none placeholder:text-[#757481] max-[640px]:placeholder:text-sm'
          />
        </label>
        <Picker
          icon='filter'
          label='Filter by type'
          text={kind === 'all' ? 'All types' : kindOf(kind).label}
          active={kind !== 'all'}
          value={kind}
          options={[
            { value: 'all', label: 'All types' },
            ...KINDS.map((entry) => ({
              value: entry.kind,
              label: entry.label,
            })),
          ]}
          onChange={(value) => {
            setKind(value as Kind | 'all');
            setPage(0);
          }}
        />
        <Picker
          icon='sort'
          label='Sort sessions'
          text={order}
          active={false}
          value={order}
          options={ORDERS.map((value) => ({ value, label: value }))}
          onChange={(value) => {
            setOrder(value as Order);
            setPage(0);
          }}
        />
        <button
          type='button'
          onClick={() => setDialog({ type: 'new' })}
          className={`${PRIMARY} min-h-12! whitespace-nowrap max-[1020px]:px-[13px] max-[640px]:col-start-2 max-[640px]:row-start-1 max-[640px]:min-h-11 max-[640px]:px-[11px] max-[640px]:text-sm`}
        >
          <Icon name='plus' />
          New session
        </button>
      </div>

      <div
        role='group'
        aria-label='Show sessions'
        className='mb-3.5 flex gap-1'
      >
        {[
          { value: false, label: 'All sessions' },
          { value: true, label: 'Saved' },
        ].map(({ value, label }) => (
          <button
            key={label}
            type='button'
            aria-pressed={savedOnly === value}
            onClick={() => {
              setSavedOnly(value);
              setPage(0);
            }}
            className='inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-[9px] px-4 text-[0.9375rem] font-medium whitespace-nowrap text-[#51505b] hover:bg-[#f7f6f9] aria-pressed:bg-night aria-pressed:font-semibold aria-pressed:text-white max-[640px]:px-3 max-[640px]:text-sm'
          >
            {value && <Icon name='bookmark' size={17} />}
            {label}
            {value && (
              <span className='inline-grid h-[22px] min-w-[22px] place-items-center rounded-[14px] bg-[#ffe2ef] px-[7px] text-[0.8125rem] leading-none font-semibold text-[#ac0752]'>
                {savedCount}
              </span>
            )}
          </button>
        ))}
      </div>

      <div className='overflow-hidden rounded-[14px] border border-line'>
        <div
          aria-hidden='true'
          className={`${ROW} min-h-[47px] border-b border-line bg-[#f8f8fa] text-xs font-[650] tracking-[0.09em] text-[#60606c] uppercase max-[820px]:tracking-[0.045em] max-[640px]:hidden`}
        >
          <span>Session</span>
          <span>Questions</span>
          <span>Created</span>
          <span>Expires</span>
        </div>
        {shown.length > 0 ? (
          shown.map((item) => (
            <Row
              key={item.slug}
              item={item}
              menuOpen={menu?.slug === item.slug}
              onPreview={() => setDialog({ type: 'preview', slug: item.slug })}
              onFavorite={() => void toggleFavorite(item)}
              onMenu={(button) =>
                setMenu((value) =>
                  value?.slug === item.slug
                    ? undefined
                    : { slug: item.slug, button },
                )
              }
            />
          ))
        ) : (
          <div className='px-[18px] py-[62px] text-center'>
            <h2 className='mb-3.5 font-display text-2xl font-bold'>
              {savedOnly && savedCount === 0
                ? 'No saved sessions yet'
                : items.length > 0
                  ? 'No matching sessions'
                  : 'No saved sessions'}
            </h2>
            {savedOnly && savedCount === 0 && (
              <p className='mb-5 text-[#5c5b67]'>
                Use the bookmark on a session to save it here.
              </p>
            )}
            {items.length > 0 ? (
              <button
                type='button'
                onClick={clearFilters}
                className={SECONDARY}
              >
                Clear filters
              </button>
            ) : (
              <button
                type='button'
                onClick={() => setDialog({ type: 'new' })}
                className={SECONDARY}
              >
                New session
              </button>
            )}
          </div>
        )}
      </div>

      <div className='mx-0.5 my-4 flex items-center justify-between text-sm text-dim'>
        <span role='status'>
          {countLine(matches.length, current, pages, filtered)}
        </span>
        {pages > 1 && (
          <nav aria-label='Pages' className='flex gap-1.5'>
            {Array.from({ length: pages }, (_, index) => (
              <button
                key={index}
                type='button'
                aria-label={`Page ${index + 1}`}
                aria-current={index === current ? 'page' : undefined}
                onClick={() => {
                  setPage(index);
                  toolbar.current?.scrollIntoView({ block: 'start' });
                }}
                className='h-9 w-9 cursor-pointer rounded-lg text-[0.9375rem] font-[550] hover:bg-[#ecebf0] hover:text-night aria-[current=page]:bg-night aria-[current=page]:text-white'
              >
                {index + 1}
              </button>
            ))}
          </nav>
        )}
      </div>

      {menu && (
        <RowMenu
          item={items.find((item) => item.slug === menu.slug)}
          button={menu.button}
          onClose={closeMenu}
          onRename={() => {
            returnTo.current = { button: menu.button, deleted: false };
            setDialog({ type: 'rename', slug: menu.slug });
          }}
          onDelete={() => {
            returnTo.current = { button: menu.button, deleted: false };
            setDialog({ type: 'delete', slug: menu.slug });
          }}
        />
      )}

      {dialog?.type === 'new' && (
        <NewSessionDialog
          canLearn={canLearn}
          teachers={teachers}
          maxSubjectChars={maxSubjectChars}
          onClose={() => setDialog(null)}
        />
      )}
      {open && dialog?.type === 'preview' && (
        <PreviewDialog
          item={open}
          onRename={() => setDialog({ type: 'rename', slug: open.slug })}
          onClose={() => setDialog(null)}
        />
      )}
      {open && dialog?.type === 'rename' && (
        <RenameDialog
          item={open}
          onDone={() => finish('Session renamed')}
          onClose={() => setDialog(null)}
        />
      )}
      {open && dialog?.type === 'delete' && (
        <DeleteDialog
          item={open}
          onDone={() => {
            if (returnTo.current) {
              returnTo.current.deleted = true;
            }
            finish('Session deleted');
          }}
          onClose={() => setDialog(null)}
        />
      )}

      <div
        role='status'
        className='fixed bottom-6 z-50 left-1/2 w-max max-w-[95%] -translate-x-1/2 rounded-[10px] bg-night px-5 py-3 text-[0.9375rem] text-white empty:hidden'
      >
        {toast}
      </div>
    </section>
  );
}

function countLine(
  total: number,
  page: number,
  pages: number,
  filtered: boolean,
): string {
  const range =
    pages > 1
      ? `${page * PAGE_SIZE + 1}–${Math.min(total, (page + 1) * PAGE_SIZE)} of `
      : '';
  return `${range}${total}${filtered ? ' matching' : ''} ${total === 1 ? 'session' : 'sessions'}`;
}

/** A styled box over a native <select>, which stays on top and invisible. */
function Picker({
  icon,
  label,
  text,
  active,
  value,
  options,
  onChange,
}: {
  icon: IconName;
  label: string;
  text: string;
  active: boolean;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
}): ReactNode {
  return (
    <label
      className={`${CONTROL} relative min-w-0 whitespace-nowrap focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-rose max-[820px]:w-max max-[820px]:justify-between max-[640px]:w-full ${
        active ? PICKED : IDLE
      }`}
    >
      <Icon name={icon} />
      <span className='max-[640px]:flex-1 max-[640px]:overflow-hidden max-[640px]:text-ellipsis'>
        {text}
      </span>
      <Icon name='down' size={16} />
      <select
        aria-label={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className='absolute inset-0 w-full cursor-pointer opacity-0'
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function Row({
  item,
  menuOpen,
  onPreview,
  onFavorite,
  onMenu,
}: {
  item: LibraryItem;
  menuOpen: boolean;
  onPreview: () => void;
  onFavorite: () => void;
  onMenu: (button: HTMLElement) => void;
}): ReactNode {
  const { source, questions, createdAt, expiresAt } = item;
  const info = kindOf(source.kind);
  return (
    <article
      className={`${ROW} relative min-h-[98px] transition-colors not-first:border-t not-first:border-line hover:bg-[#fbfafc] focus-within:bg-[#fbfafc] max-[640px]:grid-cols-[1fr_auto_1fr] max-[640px]:grid-rows-[auto_auto] max-[640px]:gap-x-2 max-[640px]:px-[15px] max-[640px]:pb-[17px] max-[400px]:px-3`}
    >
      <div className='flex min-w-0 items-center gap-[17px] py-[18px] pr-[15px] max-[1020px]:gap-3 max-[640px]:col-span-full max-[640px]:row-start-1 max-[640px]:gap-[11px] max-[640px]:pt-[18px] max-[640px]:pr-[76px] max-[640px]:pb-3'>
        <span
          className={`grid h-12 w-12 flex-none place-items-center rounded-xl max-[1020px]:h-[42px] max-[1020px]:w-[42px] max-[640px]:h-10 max-[640px]:w-[38px] max-[640px]:rounded-[9px] ${TYPE_COLORS[source.kind]}`}
        >
          <Icon
            name={info.icon}
            size={25}
            className='max-[640px]:h-[21px] max-[640px]:w-[21px]'
          />
        </span>
        <div className='min-w-0'>
          <button
            type='button'
            onClick={onPreview}
            className='block max-w-full cursor-pointer overflow-hidden text-left font-display text-[1.3125rem] leading-[1.3] font-bold tracking-[-0.025em] text-ellipsis whitespace-nowrap after:absolute after:inset-0 after:content-[""] hover:text-rose-ink focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-[3px] focus-visible:after:outline-rose max-[1020px]:text-[1.1875rem] max-[820px]:whitespace-normal max-[820px]:[overflow-wrap:anywhere]'
          >
            <span className='max-[820px]:line-clamp-3'>{item.name}</span>
          </button>
          <div className='mt-[5px] flex items-center gap-[9px] text-sm text-dim max-[640px]:mt-[3px] max-[640px]:gap-[7px] max-[640px]:text-[0.8125rem]'>
            <span className='flex-none'>{info.label}</span>
            <i
              aria-hidden='true'
              className='h-[3px] w-[3px] flex-none rounded-full bg-[#88858f]'
            />
            {source.kind === 'url' ? (
              <a
                href={source.url}
                target='_blank'
                rel='noopener noreferrer'
                title={source.url}
                className='relative z-[1] inline-flex min-w-0 items-center gap-1 overflow-hidden whitespace-nowrap hover:text-[#b2005b] hover:underline'
              >
                <span className='overflow-hidden text-ellipsis'>
                  {domainOf(source.url)}
                </span>
                <Icon name='link' size={14} />
                <span className='sr-only'>(opens in a new tab)</span>
              </a>
            ) : (
              <span className='overflow-hidden text-ellipsis whitespace-nowrap'>
                {sourceLabel(item)}
              </span>
            )}
          </div>
        </div>
      </div>

      <div className='flex items-center gap-2 text-[0.9375rem] font-[550] whitespace-nowrap text-[#393840] tabular-nums max-[640px]:gap-1 max-[640px]:text-sm max-[400px]:text-[0.8125rem]'>
        <Icon
          name='question'
          size={17}
          className='text-[#6c6a73] max-[400px]:hidden'
        />
        <span className='sr-only'>Questions: </span>
        {questions}
        <span className='hidden max-[640px]:inline'>
          {questions === 1 ? 'question' : 'questions'}
        </span>
      </div>

      <div
        title={`Created ${fullDate(createdAt)}`}
        className='text-[0.9375rem] text-[#393840] tabular-nums max-[820px]:text-sm max-[640px]:whitespace-nowrap max-[400px]:text-[0.8125rem] max-[350px]:hidden'
      >
        <span className='sr-only'>Created </span>
        {shortDate(createdAt)}
        <span className='max-[640px]:hidden'>, {yearOf(createdAt)}</span>
        <small className='mt-0.5 block text-sm text-dim max-[640px]:hidden'>
          {timeOf(createdAt)} UTC
        </small>
      </div>

      <div
        title={`Expires ${fullDate(expiresAt)}`}
        className='text-[0.9375rem] text-[#393840] tabular-nums max-[820px]:text-sm max-[640px]:text-right max-[640px]:whitespace-nowrap max-[640px]:text-[#625f6b] max-[400px]:text-[0.8125rem] max-[350px]:col-span-2'
      >
        <span className='sr-only max-[640px]:not-sr-only'>Expires </span>
        {shortDate(expiresAt)}
        <span className='max-[640px]:hidden'>, {yearOf(expiresAt)}</span>
      </div>

      <div className='relative z-[1] flex items-center justify-end gap-1.5 max-[640px]:absolute max-[640px]:top-[15px] max-[640px]:right-1.5'>
        <button
          type='button'
          aria-label={`Save ${item.name}`}
          aria-pressed={item.favorite}
          title={item.favorite ? 'Remove from saved' : 'Save session'}
          onClick={onFavorite}
          className='grid h-9 w-9 cursor-pointer place-items-center rounded-lg text-[#6a6873] hover:bg-[#fff3f9] hover:text-[#c90060] aria-pressed:text-[#c90060] [&[aria-pressed=true]_svg]:fill-current'
        >
          <Icon name='bookmark' size={19} />
        </button>
        <button
          type='button'
          aria-label={`Actions for ${item.name}`}
          aria-expanded={menuOpen}
          onClick={(event) => onMenu(event.currentTarget)}
          className='grid h-9 w-9 cursor-pointer place-items-center rounded-lg hover:bg-[#ecebf0] hover:text-night aria-expanded:bg-[#ecebf0]'
        >
          <Icon name='dots' size={21} />
        </button>
      </div>
    </article>
  );
}

const MENU_ITEM =
  'flex w-full cursor-pointer items-center gap-[9px] rounded-[7px] px-[13px] py-[11px] text-left text-[0.9375rem] font-medium hover:bg-[#f6f5f8]';

/** Open, Rename and Delete for one row, placed under its "…" button. */
function RowMenu({
  item,
  button,
  onClose,
  onRename,
  onDelete,
}: {
  item: LibraryItem | undefined;
  button: HTMLElement;
  onClose: () => void;
  onRename: () => void;
  onDelete: () => void;
}): ReactNode {
  const ref = useRef<HTMLDivElement>(null);
  const box = button.getBoundingClientRect();
  // About the menu's height: open it upward when there is no room below.
  const above = box.bottom + 160 > window.innerHeight;

  useEffect(() => {
    ref.current
      ?.querySelector<HTMLElement>('a, button')
      ?.focus({ preventScroll: true });
    function onPointerDown(event: PointerEvent): void {
      const target = event.target as Node;
      if (!ref.current?.contains(target) && !button.contains(target)) {
        onClose();
      }
    }
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        button.focus();
        onClose();
      }
    }
    function onFocusIn(event: FocusEvent): void {
      const target = event.target as Node;
      if (target !== button && !ref.current?.contains(target)) {
        onClose();
      }
    }
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('focusin', onFocusIn);
    window.addEventListener('scroll', onClose);
    window.addEventListener('resize', onClose);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('focusin', onFocusIn);
      window.removeEventListener('scroll', onClose);
      window.removeEventListener('resize', onClose);
    };
  }, [button, onClose]);

  if (!item) {
    return null;
  }
  return (
    <div
      ref={ref}
      className='fixed z-50 min-w-[185px] rounded-xl border border-line bg-white p-1.5 shadow-[0_8px_24px_#16141d15,0_2px_5px_#16141d09]'
      style={{
        right: Math.max(6, window.innerWidth - box.right),
        ...(above
          ? { bottom: window.innerHeight - box.top + 5 }
          : { top: box.bottom + 5 }),
      }}
    >
      <Link href={sessionHref(item)} onClick={onClose} className={MENU_ITEM}>
        <Icon name='question' size={17} />
        Open session
      </Link>
      <button
        type='button'
        onClick={() => {
          onClose();
          onRename();
        }}
        className={MENU_ITEM}
      >
        <Icon name='edit' size={17} />
        Rename
      </button>
      <button
        type='button'
        onClick={() => {
          onClose();
          onDelete();
        }}
        className={`${MENU_ITEM} text-danger`}
      >
        <Icon name='delete' size={17} />
        Delete
      </button>
    </div>
  );
}
