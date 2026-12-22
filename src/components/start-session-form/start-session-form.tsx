'use client';

import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';

import { useRouter } from 'next/navigation';

import {
  fileHint,
  FilePicker,
  UploadError,
  uploadForm,
  useFileDrop,
} from '@/components/file-picker';
import { Icon } from '@/components/icons';
import { Modal, PRIMARY, SECONDARY } from '@/components/modal';
import { getArticle } from '@/content/articles';
import {
  fileProblem,
  MAX_DOCUMENT_CHARS,
  MAX_FILE_BYTES,
  MAX_PASTE_CHARS,
  MIN_DOCUMENT_CHARS,
} from '@/lib/sources/limits';

function count(value: number): string {
  return value.toLocaleString('en-US');
}

type Mode = 'url' | 'text' | 'file';

/** The sample: the refunds article of the made-up Fernhill help center. */
const SAMPLE_TEXT = (getArticle('refunds-credit-notes')?.paragraphs ?? []).join(
  '\n\n',
);

const TEXT_BUTTON =
  'cursor-pointer font-[550] underline underline-offset-[3px] hover:text-rose-ink';

/**
 * Starts a session from a web page, pasted text or an uploaded file (a PDF
 * or an image), then opens it. A page that cannot be read offers the paste
 * box; a read in progress can be cancelled. A file dropped anywhere on the
 * form opens the File tab with it.
 */
export function StartSessionForm({
  maxFileBytes = MAX_FILE_BYTES,
  maxTextChars = MAX_DOCUMENT_CHARS,
}: {
  /** The largest file this person can upload. */
  maxFileBytes?: number | undefined;
  /** The most characters of their pasted text the AI reads. */
  maxTextChars?: number | undefined;
}): ReactNode {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>('url');
  const [url, setUrl] = useState('');
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmSample, setConfirmSample] = useState(false);
  const controllerRef = useRef<AbortController | null>(null);
  const urlRef = useRef<HTMLInputElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const fileSubmitRef = useRef<HTMLButtonElement>(null);
  const pickerRef = useRef<HTMLDivElement>(null);

  useEffect(() => () => controllerRef.current?.abort(), []);

  function takeFile(next: File): void {
    const fromOtherTab = mode !== 'file';
    setMode('file');
    const problem = fileProblem(next, maxFileBytes);
    // A refused file leaves the one attached before, and says so.
    setError(problem && file ? `${problem} We kept ${file.name}.` : problem);
    if (!problem) {
      setFile(next);
    }
    if (fromOtherTab) {
      // A file dropped on another tab: the field that had focus goes away
      // with it. After the render, focus goes to Open file, or to the file
      // button when the file was refused (Open file is then disabled).
      setTimeout(() =>
        (problem
          ? pickerRef.current?.querySelector('button')
          : fileSubmitRef.current
        )?.focus(),
      );
    }
  }
  const drop = useFileDrop(takeFile, busy);

  function choose(next: Mode, focus = false): void {
    setMode(next);
    setError(null);
    if (focus) {
      // After the field for this mode is on the page.
      setTimeout(() =>
        (next === 'url' ? urlRef.current : textRef.current)?.focus(),
      );
    }
  }

  function fillSample(): void {
    setConfirmSample(false);
    setMode('text');
    setText(SAMPLE_TEXT);
    setError(null);
    setTimeout(() => textRef.current?.focus());
  }

  function cancel(): void {
    controllerRef.current?.abort();
    controllerRef.current = null;
    setBusy(false);
    // The Cancel button goes away. After the render, the submit button is
    // enabled again and can take focus.
    setTimeout(() =>
      (mode === 'file' ? fileSubmitRef.current : urlRef.current)?.focus(),
    );
  }

  async function start(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (busy || controllerRef.current) return;
    const controller = new AbortController();
    controllerRef.current = controller;
    setBusy(true);
    setError(null);
    try {
      let init: RequestInit;
      if (mode === 'file') {
        if (!file) {
          setError('Choose a PDF or an image first.');
          controllerRef.current = null;
          setBusy(false);
          return;
        }
        init = {
          method: 'POST',
          body: await uploadForm({ type: 'file' }, file, controller.signal),
        };
      } else {
        init = {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(
            mode === 'url' ? { type: 'url', url } : { type: 'text', text },
          ),
        };
      }
      const response = await fetch('/api/sessions', {
        ...init,
        signal: controller.signal,
      });
      const payload = (await response.json().catch(() => null)) as {
        slug?: string;
        error?: string;
      } | null;
      if (controller.signal.aborted) return;
      if (!response.ok || !payload?.slug) {
        setError(payload?.error ?? 'Something went wrong. Try again.');
        controllerRef.current = null;
        setBusy(false);
        return;
      }
      router.push(`/help/${payload.slug}`);
    } catch (caught) {
      if (!controller.signal.aborted) {
        setError(
          caught instanceof UploadError
            ? caught.message
            : 'The request failed. Check your connection and try again.',
        );
        controllerRef.current = null;
        setBusy(false);
      }
    }
  }

  return (
    <>
      <form
        onSubmit={(event) => void start(event)}
        aria-busy={busy}
        {...drop.handlers}
        className={`@container rounded-2xl border bg-white shadow-[0_6px_24px_#21132709] ${
          drop.dragging ? 'border-rose ring-3 ring-[#dc006e22]' : 'border-line'
        }`}
      >
        <div className='flex items-center justify-between gap-2.5 border-b border-line px-[26px] max-[640px]:px-[15px] max-[380px]:gap-[3px] max-[380px]:px-2.5'>
          <div
            role='group'
            aria-label='Choose a source'
            className='flex gap-7 max-[640px]:gap-4 max-[380px]:gap-[9px]'
          >
            {(
              [
                { value: 'url', label: 'Web page', icon: 'web' },
                { value: 'text', label: 'Paste text', icon: 'text' },
                { value: 'file', label: 'File', icon: 'file' },
              ] as const
            ).map(({ value, label, icon }) => (
              <button
                key={value}
                type='button'
                aria-pressed={mode === value}
                disabled={busy}
                onClick={() => choose(value)}
                className='group relative inline-flex min-h-[61px] cursor-pointer items-center gap-[9px] px-px whitespace-nowrap text-[#5d5a68] hover:text-rose-ink aria-pressed:font-[650] aria-pressed:text-night aria-pressed:after:absolute aria-pressed:after:inset-x-0 aria-pressed:after:-bottom-px aria-pressed:after:h-[3px] aria-pressed:after:bg-rose aria-pressed:after:content-[""] max-[640px]:min-h-[52px] max-[640px]:gap-1.5 max-[640px]:text-sm max-[380px]:text-[0.8125rem]'
              >
                <Icon
                  name={icon}
                  className='group-aria-pressed:text-rose max-[640px]:h-4 max-[640px]:w-4 max-[480px]:hidden'
                />
                {label}
              </button>
            ))}
          </div>
          <button
            type='button'
            disabled={busy}
            onClick={() =>
              text.trim() ? setConfirmSample(true) : fillSample()
            }
            className='min-h-10 cursor-pointer text-sm font-[550] text-[#55515f] underline decoration-[#bdbbc3] underline-offset-4 hover:text-rose-ink max-[640px]:text-[0.8125rem]'
          >
            Use a sample
          </button>
        </div>

        <div className='px-[26px] pt-[23px] pb-6 max-[820px]:p-5 max-[640px]:px-[15px] max-[640px]:py-[18px]'>
          {mode === 'url' ? (
            <>
              <label
                htmlFor='source-url'
                className='block text-[0.96875rem] leading-[1.4] font-semibold'
              >
                Web page address
              </label>
              <div className='mt-2.5 grid grid-cols-1 gap-3 @min-[42rem]:grid-cols-[minmax(0,1fr)_auto]'>
                <div
                  className={`flex h-[54px] min-w-0 flex-1 items-center gap-3 rounded-[10px] border px-4 text-[#75727f] focus-within:border-rose focus-within:shadow-[0_0_0_3px_#dc006e12] max-[640px]:h-12 max-[640px]:gap-2 max-[640px]:px-3 ${
                    error ? 'border-danger' : 'border-[#8f8d99]'
                  }`}
                >
                  <Icon name='chain' />
                  <input
                    readOnly={busy}
                    ref={urlRef}
                    id='source-url'
                    type='url'
                    inputMode='url'
                    autoComplete='off'
                    autoCapitalize='off'
                    spellCheck={false}
                    value={url}
                    onChange={(event) => {
                      setUrl(event.target.value);
                      setError(null);
                    }}
                    required
                    maxLength={2048}
                    aria-invalid={error !== null}
                    aria-describedby='source-url-tip'
                    placeholder='https://example.com/help/refunds'
                    className='h-full min-w-0 flex-1 border-0 bg-transparent p-0 text-base text-night outline-hidden placeholder:text-[#787582]'
                  />
                </div>
                <button
                  type='submit'
                  disabled={busy}
                  className={`${PRIMARY} min-h-[54px]! whitespace-nowrap max-[640px]:min-h-12`}
                >
                  {busy ? 'Reading…' : 'Open page'}
                </button>
              </div>
              <p
                id='source-url-tip'
                className='mt-3 text-sm leading-[1.55] text-dim max-[380px]:text-[0.8125rem]'
              >
                We read the page once and keep its main text. For pages that
                need a login or JavaScript,{' '}
                <button
                  type='button'
                  disabled={busy}
                  onClick={() => choose('text', true)}
                  className={TEXT_BUTTON}
                >
                  paste the text instead
                </button>
                .
              </p>
            </>
          ) : mode === 'file' ? (
            <>
              <p
                id='source-file-label'
                className='block text-[0.96875rem] leading-[1.4] font-semibold'
              >
                Your file
              </p>
              <div
                className={`mt-2.5 rounded-[10px] border border-dashed px-5 py-6 text-center max-[640px]:px-3.5 max-[640px]:py-5 ${
                  drop.dragging
                    ? 'border-rose bg-[#fff6fb]'
                    : error
                      ? 'border-danger'
                      : 'border-[#8f8d99]'
                }`}
              >
                <p className='mb-3.5 text-[0.9375rem] text-[#53515d]'>
                  Drag a PDF or an image here, or
                </p>
                <div ref={pickerRef} className='flex justify-center'>
                  <FilePicker
                    id='source-file'
                    file={file}
                    onFile={takeFile}
                    onRemove={() => {
                      setFile(null);
                      setError(null);
                    }}
                    disabled={busy}
                    describedBy='source-file-label source-file-tip'
                  />
                </div>
              </div>
              <p
                id='source-file-tip'
                className='mt-2 text-sm leading-[1.55] text-dim'
              >
                {fileHint(maxFileBytes)} We keep the file with the session. A
                PDF is read for free. An image is read by the AI once, and that
                uses one of today&rsquo;s AI requests.
              </p>
              <div className='mt-3.5 flex justify-end'>
                <button
                  ref={fileSubmitRef}
                  type='submit'
                  disabled={busy || !file}
                  className={PRIMARY}
                >
                  {busy ? 'Reading…' : 'Open file'}
                </button>
              </div>
            </>
          ) : (
            <>
              <div className='flex items-center justify-between gap-3.5'>
                <label
                  htmlFor='source-text'
                  className='block text-[0.96875rem] leading-[1.4] font-semibold'
                >
                  Your text
                </label>
                <span
                  id='source-text-count'
                  className='text-sm text-dim tabular-nums max-[380px]:text-[0.8125rem]'
                >
                  {count(text.length)} / {count(maxTextChars)}
                </span>
              </div>
              <textarea
                readOnly={busy}
                ref={textRef}
                id='source-text'
                value={text}
                onChange={(event) => {
                  setText(event.target.value);
                  setError(null);
                }}
                required
                minLength={MIN_DOCUMENT_CHARS}
                // Above the AI limit on purpose: the server cuts the extra and
                // the page warns. A browser cut at the AI limit would be
                // silent.
                maxLength={MAX_PASTE_CHARS}
                aria-invalid={error !== null}
                aria-describedby='source-text-count source-text-tip'
                rows={4}
                placeholder='Paste an article, a policy or a README…'
                className={`mt-2.5 block w-full resize-y rounded-[10px] border px-4 py-3 text-base leading-[1.55] outline-hidden placeholder:text-[#787582] focus:border-rose focus:shadow-[0_0_0_3px_#dc006e12] ${
                  error ? 'border-danger' : 'border-[#8f8d99]'
                }`}
              />
              <p
                id='source-text-tip'
                className='mt-2 text-sm leading-[1.55] text-dim'
              >
                A blank line starts a new paragraph.
              </p>
              {text.length > maxTextChars && (
                <p
                  role='status'
                  className='mt-3 border-l-[3px] border-rose pl-3 text-sm leading-[1.55] text-[#53515d]'
                >
                  This text is longer than the {count(maxTextChars)}
                  -character limit. The AI reads only about the first{' '}
                  {count(maxTextChars)} characters. To use a later part, paste
                  only that part.
                </p>
              )}
              <div className='mt-3.5 flex items-center justify-between gap-3.5'>
                <button
                  type='button'
                  disabled={busy}
                  onClick={() => {
                    setText('');
                    setError(null);
                    textRef.current?.focus();
                  }}
                  className={`${TEXT_BUTTON} text-sm text-dim`}
                >
                  Clear text
                </button>
                <button type='submit' disabled={busy} className={PRIMARY}>
                  {busy ? 'Reading…' : 'Open text'}
                </button>
              </div>
            </>
          )}

          {error && (
            <p
              role='alert'
              className='mt-3.5 rounded-[9px] bg-[#fff2f2] px-3.5 py-[11px] text-sm leading-[1.55] text-[#992b33]'
            >
              {error}
              {mode === 'url' && (
                <>
                  {' '}
                  <button
                    type='button'
                    disabled={busy}
                    onClick={() => choose('text', true)}
                    className={TEXT_BUTTON}
                  >
                    Paste text instead
                  </button>
                </>
              )}
            </p>
          )}
          {busy && mode !== 'text' && (
            <p
              role='status'
              className='mt-3.5 rounded-[9px] bg-[#f6f5fa] px-3.5 py-[11px] text-sm leading-[1.55] text-dim'
            >
              {mode === 'url' ? 'Reading the page…' : 'Reading the file…'}{' '}
              <button type='button' onClick={cancel} className={TEXT_BUTTON}>
                Cancel
              </button>
            </p>
          )}
        </div>
      </form>

      {confirmSample && (
        <Modal
          title='Replace your draft?'
          onClose={() => setConfirmSample(false)}
        >
          <p className='leading-[1.65] text-[#53515d]'>
            The sample text will replace what you typed.
          </p>
          <div className='mt-6 flex flex-wrap justify-end gap-2.5'>
            <button
              type='button'
              onClick={() => setConfirmSample(false)}
              className={SECONDARY}
            >
              Cancel
            </button>
            <button type='button' onClick={fillSample} className={PRIMARY}>
              Use sample
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
