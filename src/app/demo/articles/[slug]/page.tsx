import type { ReactNode } from 'react';

import { notFound } from 'next/navigation';

import { ArticleReader } from '@/components/article-reader';
import { articles, getArticle } from '@/content/articles';
import { env } from '@/env';

import type { Metadata } from 'next';

interface PageProps {
  params: Promise<{ slug: string }>;
}

export function generateStaticParams(): { slug: string }[] {
  return articles.map((article) => ({ slug: article.slug }));
}

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const article = getArticle((await params).slug);
  return article ? { title: article.title, description: article.intro } : {};
}

export default async function ArticlePage({
  params,
}: PageProps): Promise<ReactNode> {
  const article = getArticle((await params).slug);
  if (!article) {
    notFound();
  }
  return (
    <ArticleReader
      article={article}
      sample
      demoMode={env.AI_PROVIDER === 'mock'}
      turnstileSiteKey={env.NEXT_PUBLIC_TURNSTILE_SITE_KEY}
    />
  );
}
