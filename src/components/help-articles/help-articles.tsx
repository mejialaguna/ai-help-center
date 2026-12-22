'use client';

import { useState } from 'react';
import type { ReactNode } from 'react';

import Link from 'next/link';

import { Icon } from '@/components/icons';
import { SECONDARY, useToast } from '@/components/modal';
import type { Article } from '@/content/articles';

import { useBookmarks } from './bookmarks';
import { BookmarkButton, CategoryBadge, SECTIONS } from './category';

// The colours are kept apart from CONTROL: two border or background
// classes on one element do not override each other by their order in the
// class list, so each state gets exactly one.
const IDLE = 'border-[#d6d5db] bg-white hover:border-[#98969e]';
const PICKED = 'border-[#cb0064] bg-[#fff5f9] text-[#ac0054]';

const CONTROL =
  'flex min-h-12 items-center gap-2.5 rounded-[9px] border px-4 text-[0.9375rem] font-[550] max-[640px]:min-h-11 max-[640px]:gap-1.5 max-[640px]:px-[11px] max-[640px]:text-sm';

function matches(article: Article, words: string[]): boolean {
  const text = [
    article.section,
    article.title,
    article.intro,
    ...(article.suggestions ?? []),
    ...article.paragraphs,
  ]
    .join(' ')
    .toLowerCase();
  return words.every((word) => text.includes(word));
}

/**
 * The demo help articles as cards: a search over their text, a category
 * filter, and bookmarks kept in this browser with a Saved filter.
 */
export function HelpArticles({ articles }: { articles: Article[] }): ReactNode {
  const [query, setQuery] = useState('');
  const [section, setSection] = useState('all');
  const [savedOnly, setSavedOnly] = useState(false);
  const bookmarks = useBookmarks();
  const [toast, showToast] = useToast();

  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const shown = articles.filter(
    (article) =>
      (!savedOnly || bookmarks.isSaved(article.slug)) &&
      (section === 'all' || article.section === section) &&
      matches(article, words),
  );
  const savedCount = articles.filter((article) =>
    bookmarks.isSaved(article.slug),
  ).length;
  const noBookmarks = savedOnly && savedCount === 0;

  function clear(): void {
    setQuery('');
    setSection('all');
    setSavedOnly(false);
  }

  return (
    <>
      <div className='mb-6 flex items-center gap-3 max-[820px]:grid max-[820px]:grid-cols-[1fr_auto] max-[820px]:gap-2.5 max-[700px]:mb-[17px]'>
        <label
          className={`${CONTROL} ${IDLE} min-w-0 flex-1 cursor-text gap-3! text-dim focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-rose max-[820px]:col-span-full`}
        >
          <Icon name='search' />
          <input
            type='search'
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            maxLength={100}
            placeholder='Search help articles'
            aria-label='Search help articles'
            className='w-full min-w-0 border-0 bg-transparent p-0 text-base font-normal text-night outline-none placeholder:text-[#757481] max-[640px]:placeholder:text-sm'
          />
        </label>
        <label
          className={`${CONTROL} relative min-w-0 whitespace-nowrap focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-rose max-[820px]:w-full ${
            section === 'all' ? IDLE : PICKED
          }`}
        >
          <Icon name='filter' className='max-[365px]:hidden' />
          <span className='max-[820px]:flex-1'>
            {section === 'all' ? 'All categories' : section}
          </span>
          <Icon name='down' size={16} />
          <select
            aria-label='Filter by category'
            value={section}
            onChange={(event) => setSection(event.target.value)}
            className='absolute inset-0 w-full cursor-pointer opacity-0'
          >
            <option value='all'>All categories</option>
            {SECTIONS.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <button
          type='button'
          aria-pressed={savedOnly}
          onClick={() => setSavedOnly((value) => !value)}
          className={`${CONTROL} min-w-[112px] cursor-pointer justify-center max-[700px]:min-w-[94px] [&[aria-pressed=true]_svg]:fill-current ${
            savedOnly ? PICKED : IDLE
          }`}
        >
          <Icon name='bookmark' />
          Saved
          {savedCount > 0 && (
            <span className='min-w-[21px] rounded-xl bg-[#f1eff3] px-1.5 py-0.5 text-[0.8125rem] text-[#474551]'>
              {savedCount}
            </span>
          )}
        </button>
      </div>

      <section
        aria-label='Help articles'
        className='grid grid-cols-2 gap-5 max-[990px]:gap-4 max-[700px]:grid-cols-1 max-[700px]:gap-3.5'
      >
        {shown.length > 0 ? (
          shown.map((article) => (
            <div
              key={article.slug}
              className='relative rounded-[15px] border border-[#dfdee5] px-[26px] pt-6 pb-[26px] transition-[border-color,box-shadow] focus-within:border-[#bdbbc7] focus-within:shadow-[0_5px_18px_#21152f0a] hover:border-[#bdbbc7] hover:shadow-[0_5px_18px_#21152f0a] max-[990px]:p-[21px] max-[700px]:px-[19px] max-[700px]:py-[18px]'
            >
              <div className='flex items-center justify-between gap-3'>
                <CategoryBadge section={article.section} />
                <BookmarkButton
                  title={article.title}
                  saved={bookmarks.isSaved(article.slug)}
                  onToggle={() =>
                    showToast(
                      bookmarks.toggle(article.slug)
                        ? 'Article saved in this browser'
                        : 'Bookmark removed',
                    )
                  }
                />
              </div>
              <h2 className='mt-[19px] mb-[9px] font-display text-[1.5625rem] leading-[1.18] font-bold tracking-[-0.035em] max-[990px]:text-[1.4375rem] max-[700px]:mt-3.5 max-[700px]:mb-[7px] max-[700px]:text-[1.375rem]'>
                <Link
                  href={`/demo/articles/${article.slug}`}
                  className='after:absolute after:inset-0 after:rounded-[15px] after:content-[""] focus-visible:outline-none focus-visible:after:outline-[3px] focus-visible:after:outline-offset-[3px] focus-visible:after:outline-rose'
                >
                  {article.title}
                </Link>
              </h2>
              <p className='max-w-[50ch] leading-[1.55] text-[#5c5b67] max-[700px]:text-[0.9375rem]'>
                {article.intro}
              </p>
              {article.suggestions?.[0] && (
                <p className='mt-4 flex items-start gap-2 text-sm font-medium text-rose-ink'>
                  <Icon name='question' size={17} />
                  {article.suggestions[0]}
                </p>
              )}
            </div>
          ))
        ) : (
          <div className='col-span-full rounded-[14px] border border-line px-[18px] py-[62px] text-center'>
            <h2 className='mb-3.5 font-display text-2xl font-bold'>
              {noBookmarks ? 'No saved articles yet' : 'No matching articles'}
            </h2>
            <p className='mb-5 text-[#5c5b67]'>
              {noBookmarks
                ? 'Use the bookmark on an article to save it here.'
                : 'Try another search or clear your filters.'}
            </p>
            <button type='button' onClick={clear} className={SECONDARY}>
              Show all articles
            </button>
          </div>
        )}
      </section>
      <p role='status' className='sr-only'>
        {shown.length} {shown.length === 1 ? 'article' : 'articles'}
      </p>
      {toast}
    </>
  );
}
